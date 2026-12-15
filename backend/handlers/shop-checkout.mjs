// CoachMint — Shop checkout API (server-side, keeps ADMIN_API_KEY secret).
// The shop frontend (shop/checkout.html) calls /shop/api/checkout; this module
// verifies the (demo) payment and forwards to the CoachMint issue-coupon API.
//
// PRODUCTION: replace simulatePayment() with your gateway flow:
//   1. POST /shop/api/checkout  -> create order, return gateway redirect URL
//   2. gateway callback/verify  -> confirm payment server-side
//   3. THEN call issueCoupon()  -> store code with the order, email it
// Never trust the browser for "payment succeeded".
//
// NOTE (v16.2): this file used to live in shop/api/ — outside the deployed
// functions directory — so it was never deployed and every purchase 404'd.
// It now lives in backend/handlers and keeps the public path /shop/api/checkout
// via `export const config` below (server.mjs maps it for self-hosting).
import { createHash } from 'node:crypto';
import { kv } from '../lib/db.mjs';
import { readJsonCapped, tooLarge, badJson, rateLimit, ipOf, tooMany, secure, withLock } from '../lib/guard.mjs';
import { couponMail } from '../lib/mail.mjs';
import { store } from '../lib/saas.mjs';
import { normCoupon } from '../lib/billing.mjs';

const COACH_OS_URL = (process.env.COACH_OS_URL || '').replace(/\/+$/, '');
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || '';
const CYCLE_DAYS = { '1m': 30, '3m': 90, '6m': 180, '12m': 365 };
const PASS_DAYS = { pass_3m: 90, pass_6m: 180, pass_12m: 365 };
const PRICES = {
  basic:          { '1m': 5,   '3m': 14,  '6m': 26,  '12m': 50 },
  professional:   { '1m': 14,  '3m': 38,  '6m': 72,  '12m': 140 },
  elite:          { '1m': 24,  '3m': 65,  '6m': 125, '12m': 240 },
  pass_3m:        { '1m': 500000,  '3m': 500000,  '6m': 500000,  '12m': 500000 },
  pass_6m:        { '1m': 900000,  '3m': 900000,  '6m': 900000,  '12m': 900000 },
  pass_12m:       { '1m': 1500000, '3m': 1500000, '6m': 1500000, '12m': 1500000 },
  club:           { '1m': 45,  '3m': 122, '6m': 234, '12m': 450 },
  gym_studio:     { '1m': 35,  '3m': 95,  '6m': 180, '12m': 350 },
  gym_chain:      { '1m': 85,  '3m': 230, '6m': 440, '12m': 850 },
  gym_enterprise: { '1m': 170, '3m': 460, '6m': 880, '12m': 1700 }
};
/* Checkout bodies are tiny (plan id + contact fields) — 16 KB is generous. */
const MAX_BYTES = 16_000;
/* Order registry — every purchase is recorded here so support/accounting can
   reconcile payments, and the buyer's account page can list their purchases. */
const orders = kv('shop-orders');

/** Demo payment — always succeeds. Swap for ZarinPal/… verification.
 *  ref is derived deterministically from email+plan+seq so retries of the same
 *  order map to the same payment reference (and thus the same coupon), while a
 *  REPEAT purchase (renewal) gets a fresh reference and a fresh code. */
function simulatePayment({ planId, cycle = '1m', email, name, phone, seq }) {
  if (!PRICES[planId] || !PRICES[planId][cycle]) return { ok: false, error: 'bad-plan' };
  if (String(name || '').trim().length < 3) return { ok: false, error: 'bad-name' };
  if (!/^\+?\d{10,13}$/.test(String(phone || '').replace(/[\s-]/g, ''))) return { ok: false, error: 'bad-phone' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || ''))) return { ok: false, error: 'bad-email' };
  const key = cycle === '1m' ? `${email}:${planId}` : `${email}:${planId}:${cycle}`;
  const base = createHash('sha256').update(key).digest('hex').slice(0, 12).toUpperCase();
  // seq 0 keeps the historical ref format; renewals append -1, -2, …
  const ref = seq > 0 ? `DEMO-${base}-${seq}` : `DEMO-${base}`;
  return { ok: true, ref };
}

/** Deterministic, retry-safe coupon code derived from the payment reference:
 *  the same order always maps to the same code (duplicates -> 409, harmless). */
function codeFor(ref, planId) {
  const h = createHash('sha256').update(`${ref}:${planId}:${ADMIN_API_KEY}`).digest('hex').toUpperCase();
  const C = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += C[parseInt(h[i * 2] + h[i * 2 + 1], 16) % C.length];
  return `${planId.slice(0, 3).toUpperCase()}-${s}`;
}

async function issueCoupon(planId, code, durationDays = 30) {
  if (COACH_OS_URL && ADMIN_API_KEY) {
    try {
      const r = await fetch(`${COACH_OS_URL}/api/billing/issue-coupon`, {
        method: 'POST',
        headers: { 'x-api-key': ADMIN_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ planId, durationDays, maxUses: 1, count: 1, code })
      });
      const d = await r.json().catch(() => null);
      if (r.status === 409 && d && d.error === 'code-exists') {
        return { ok: true, coupons: [code] }; // retry of the same order — fine
      }
      if (r.ok && d && d.ok) return d;
    } catch (e) {
      // Upstream failed or unreachable, fall back to in-process store below
    }
  }

  // Standalone / in-process fallback: mint directly into KV so the code is 100% valid and redeemable
  const cleanCode = normCoupon(code);
  const st = store();
  return withLock('coupons', async () => {
    const existing = await st.get(`coupon:${cleanCode}`, { type: 'json' });
    if (!existing) {
      await st.setJSON(`coupon:${cleanCode}`, {
        code: cleanCode,
        planId,
        durationDays,
        maxUses: 1,
        usedCount: 0,
        isActive: true,
        expiresAt: null,
        createdAt: Date.now(),
        issuedBy: 'shop-checkout'
      });
      try {
        const a = (await st.get('index:coupons', { type: 'json' })) || [];
        if (!a.includes(cleanCode)) {
          a.unshift(cleanCode);
          await st.setJSON('index:coupons', a.slice(0, 2000));
        }
      } catch {}
    }
    return { ok: true, coupons: [cleanCode], demo: false };
  });
}

// Every response carries the standard security headers (shop-account.mjs
// server.mjs wraps its calls in secure() too and adds these headers once at the
// HTTP edge alongside the static files, but a handler should never depend on the
// platform doing it — so every JSON response here carries them itself.
const j = (status, obj) => secure(new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
}));

export default async (req) => {
  if (req.method !== 'POST') return j(405, { ok: false, error: 'method not allowed' });
  if (process.env.NODE_ENV === 'production' && !/^(1|true|yes)$/i.test(process.env.ALLOW_DEMO_CHECKOUT || '')) {
    return j(503, { ok: false, error: 'payment-gateway-not-configured' });
  }
  // Order creation is a public endpoint (the buyer is not signed in yet) — cap it.
  const lim = rateLimit(`shopcheckout:${ipOf(req)}`, 20, 60_000);
  if (!lim.ok) return tooMany(lim.retryAfter);
  const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BYTES);
  if (big) return tooLarge(MAX_BYTES);
  if (bad) return badJson();
  const planId = String(body?.planId || '');
  const cycle = CYCLE_DAYS[body?.cycle] ? body.cycle : '1m';
  const durationDays = CYCLE_DAYS[cycle];
  const email = String(body?.email || '').trim().toLowerCase();
  // Purchase sequence per email+plan: a repeat purchase (renewal) must mint a
  // FRESH reference (and thus a fresh single-use code) — the deterministic ref
  // of the first purchase would otherwise hand back the same code, which is
  // already redeemed and could never be activated again. Every ref for this
  // email+plan shares the DEMO-<base> prefix (renewals get -N suffixes), so
  // counting prefixed refs needs no per-order reads and still works if an
  // order record was ever lost. Concurrent/duplicate submissions of the SAME
  // purchase all scan before any of them records an order, so they share one
  // ref and the 409 retry path stays intact.
  let seq = 0;
  try {
    const key = cycle === '1m' ? `${email}:${planId}` : `${email}:${planId}:${cycle}`;
    const base = createHash('sha256').update(key).digest('hex').slice(0, 12).toUpperCase();
    const idx = (await orders.get(`idx:${email}`, { type: 'json' })) || [];
    for (const ref of idx.slice(0, 200)) {
      if (ref === `DEMO-${base}` || ref.startsWith(`DEMO-${base}-`)) seq++;
    }
  } catch {}
  const pay = simulatePayment({ planId, cycle, email, name: body?.name, phone: body?.phone, seq });
  if (!pay.ok) return j(400, { ok: false, error: pay.error });
  const effectiveDays = PASS_DAYS[planId] || durationDays;
  const out = await issueCoupon(planId, codeFor(pay.ref, planId), effectiveDays);
  if (!out.ok) return j(502, { ok: false, error: out.error });
  // Purchase confirmation with the activation code — the buyer keeps the code
  // even if they close the tab. Real email only when RESEND_API_KEY is set
  // (demo orders stay silent); sendMail never throws so checkout is unaffected.
  if (!out.demo) {
    const planLabel = {
      basic: 'Basic',
      professional: 'Professional',
      elite: 'Elite',
      pass_3m: '3-Month Coach Pass',
      pass_6m: '6-Month Coach Pass',
      pass_12m: '1-Year Coach Pass',
      club: 'Club',
      gym_studio: 'Gym Studio',
      gym_chain: 'Gym Chain',
      gym_enterprise: 'Enterprise'
    }[planId] || planId;
    couponMail(body?.name, email, out.coupons[0], planLabel, COACH_OS_URL).catch(() => {});
  }
  // Record the order (buyer specs + coupon + UTM attribution) for the account page & support.
  try {
    const rawAttr = body?.attribution && typeof body.attribution === 'object' ? body.attribution : null;
    let attribution = null;
    if (rawAttr) {
      const cleanAttr = {};
      for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'ttclid', 'referrer', 'landing']) {
        const v = typeof rawAttr[k] === 'string' ? rawAttr[k].trim().slice(0, 120) : '';
        if (v) cleanAttr[k] = v;
      }
      if (Object.keys(cleanAttr).length) attribution = cleanAttr;
    }
    const currency = (PASS_DAYS[planId] || body?.currency === 'IRT') ? 'IRT' : (body?.currency === 'USD' ? 'USD' : 'EUR');
    const order = {
      ref: pay.ref, email,
      name: String(body?.name || '').trim().slice(0, 80),
      phone: String(body?.phone || '').replace(/[^\d+]/g, '').slice(0, 16),
      country: String(body?.country || '').trim().slice(0, 80),
      address: String(body?.address || '').trim().slice(0, 200),
      postalCode: String(body?.postalCode || '').trim().slice(0, 24),
      planId, cycle, amount: PRICES[planId][cycle], currency,
      coupon: out.coupons[0], durationDays, status: out.demo ? 'demo' : 'paid',
      demo: !!out.demo, ...(attribution ? { attribution } : {}), createdAt: Date.now()
    };
    await orders.setJSON(`order:${pay.ref}`, order);
    const idx = (await orders.get(`idx:${email}`, { type: 'json' })) || [];
    if (!idx.includes(pay.ref)) idx.unshift(pay.ref);
    await orders.setJSON(`idx:${email}`, idx.slice(0, 200));
    const allIdx = (await orders.get('index:orders', { type: 'json' })) || [];
    if (!allIdx.includes(pay.ref)) allIdx.unshift(pay.ref);
    await orders.setJSON('index:orders', allIdx.slice(0, 2000));
  } catch (e) { console.error('[shop] order save failed:', e.message); }
  return j(200, { ok: true, coupons: out.coupons, demo: !!out.demo, ref: pay.ref });
};

export const config = { path: '/shop/api/checkout' };
