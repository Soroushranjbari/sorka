// FormaDock — Platform Admin Command Center API.
// Every endpoint requires a valid Bearer session with durable admin role
// (`acct.role === 'admin'`) OR explicit `ADMIN_EMAILS` allow-list membership.
//
// Endpoints:
//   GET  /api/admin/dashboard       -> KPIs, MRR/ARR, retention radar, storage/push/session stats, health
//   GET  /api/admin/coaches         -> enriched directory of all coaches/gyms
//   GET  /api/admin/coach           -> deep single-coach detail (?email= or ?id=)
//   POST /api/admin/create-coach    -> directly provision a coach or gym account
//   POST /api/admin/grant           -> grant/extend any paid plan ({ email|id, planId, days, reason? })
//   POST /api/admin/suspend         -> freeze/restore write access ({ email|id, suspended, reason? })
//   POST /api/admin/role            -> promote/demote admin role ({ email|id, role })
//   POST /api/admin/coach-note      -> save internal admin note ({ email|id, note })
//   POST /api/admin/revoke-sessions -> invalidate all active sessions of a coach ({ email|id })
//   GET  /api/admin/coupons         -> list all promo/activation coupons
//   POST /api/admin/coupons         -> create 1..50 coupons ({ planId, durationDays, maxUses, count, code?, expiresInDays? })
//   POST /api/admin/coupon-toggle   -> enable/disable a coupon ({ code, isActive })
//   GET  /api/admin/orders          -> list shop checkout orders + manual billing requests
//   POST /api/admin/payment-resolve -> approve/reject a manual payment request ({ id, action, days?, reason? })
//   GET  /api/admin/orgs            -> list all multi-branch gyms & clubs
//   GET  /api/admin/audit           -> platform admin audit trail
//   GET  /api/admin/announcement    -> get platform banner config
//   POST /api/admin/announcement    -> set/clear platform banner ({ enabled, title, message, tone })

import { kv, BACKEND, isPostgres, isD1 } from '../lib/db.mjs';
import {
  store, j, bearerOf, sessionOf, accountById, accessOf, newId, getOrg,
  normEmail, hashPassword, createOrg, EMAIL_RE, TRIAL_DAYS
} from '../lib/saas.mjs';
import { PLANS, planOf, countSeats, normCoupon, grantSub, adminEmails } from '../lib/billing.mjs';
import { killSessionsExcept, ensureWorkspace } from '../lib/auth-shared.mjs';
import { readJsonCapped, tooLarge, badJson, rateLimit, ipOf, tooMany, secure, withLock } from '../lib/guard.mjs';

const ADMIN_MAX_BYTES = 64_000;
const AUDIT_LIMIT = 250;
const COUPON_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MONTHLY_EUR = {
  trial: 0, gym_trial: 0,
  basic: 5, professional: 14, elite: 24,
  club: 45, gym_studio: 35, gym_chain: 85, gym_enterprise: 170
};

const monthKey = () => new Date().toISOString().slice(0, 7);

const isAdmin = (acct, email) => {
  if (acct?.role === 'admin') return true;
  const admins = adminEmails();
  return admins.length > 0 && admins.includes(String(email || '').toLowerCase());
};

async function requireAdmin(req, st) {
  const s = await sessionOf(st, bearerOf(req));
  if (!s) return { err: j(401, { ok: false, error: 'unauthorized' }) };
  const acct = await accountById(st, s.coachId);
  if (!acct) return { err: j(401, { ok: false, error: 'unauthorized' }) };
  if (!isAdmin(acct, s.email)) return { err: j(403, { ok: false, error: 'forbidden' }) };
  return { acct, session: s };
}

async function readSmall(req) {
  const { data, tooLarge: big, bad } = await readJsonCapped(req, ADMIN_MAX_BYTES);
  if (big) return { err: tooLarge(ADMIN_MAX_BYTES) };
  if (bad) return { err: badJson() };
  return { data: data || {} };
}

async function coachByRef(st, ref) {
  const email = String(ref?.email || '').trim().toLowerCase();
  if (email) return st.get(`acct:${email}`, { type: 'json' });
  if (ref?.id) {
    const ptr = await st.get(`acct-by-id:${String(ref.id)}`, { type: 'json' });
    if (ptr && ptr.email) return st.get(`acct:${String(ptr.email).toLowerCase()}`, { type: 'json' });
  }
  return null;
}

async function logAudit(st, adminEmail, action, target, detail = '') {
  try {
    await withLock('admin-audit', async () => {
      const list = (await st.get('admin:audit', { type: 'json' })) || [];
      list.unshift({
        id: newId('aud'),
        at: Date.now(),
        admin: String(adminEmail || '').toLowerCase(),
        action: String(action || '').slice(0, 48),
        target: String(target || '').slice(0, 120),
        detail: String(detail || '').slice(0, 180)
      });
      await st.setJSON('admin:audit', list.slice(0, AUDIT_LIMIT));
    });
  } catch {}
}

/** Load and enrich every registered coach/gym account with workspace, media, push & session telemetry. */
async function loadCoaches(st) {
  const idx = (await st.get('index:coaches', { type: 'json' })) || [];
  const mk = monthKey();
  const coaches = [];
  for (const id of idx.slice(0, 5000)) {
    try {
      const ptr = await st.get(`acct-by-id:${id}`, { type: 'json' });
      if (!ptr || !ptr.email) continue;
      const a = await st.get(`acct:${String(ptr.email).toLowerCase()}`, { type: 'json' });
      if (!a) continue;

      let seats = null;
      let workspaceCode = null;
      let lastSyncAt = null;
      let workoutsCount = 0;
      if (a.workspaceId) {
        try {
          const m = await st.get(`ws-meta:${a.workspaceId}`, { type: 'json' });
          if (m) {
            if (m.data) {
              seats = countSeats(m.data);
              const w = m.data.workouts;
              workoutsCount = Array.isArray(w) ? w.length : (w && typeof w === 'object' ? Object.keys(w).length : 0);
            }
            workspaceCode = m.code || null;
            lastSyncAt = m.updatedAt || null;
          }
          if (!workspaceCode) {
            const ws = await st.get(`ws:${a.workspaceId}`, { type: 'json' });
            if (ws && ws.code) workspaceCode = ws.code;
          }
        } catch {}
      }

      let mediaBytes = 0;
      let mediaFiles = 0;
      if (workspaceCode) {
        try {
          const mi = await st.get(`media-idx:${workspaceCode}`, { type: 'json' });
          if (mi) {
            mediaBytes = Number(mi.bytes) || 0;
            mediaFiles = Array.isArray(mi.list) ? mi.list.length : 0;
          }
        } catch {}
      }

      let aiUsed = 0;
      try {
        const u = await st.get(`ai-usage:${a.id}:${mk}`, { type: 'json' });
        aiUsed = Number(u?.count || u || 0) || 0;
      } catch {}

      let activeSessions = 0;
      try {
        const si = (await st.get(`sess-idx:${a.id}`, { type: 'json' })) || [];
        activeSessions = Array.isArray(si) ? si.length : 0;
      } catch {}

      let pushDevices = 0;
      try {
        const ps = (await st.get(`push-sub:${a.id}`, { type: 'json' })) || [];
        pushDevices = Array.isArray(ps) ? ps.length : 0;
      } catch {}

      let orgPtr = null;
      try {
        orgPtr = await st.get(`org-by-coach:${a.id}`, { type: 'json' });
        if (!orgPtr && a.email) orgPtr = await st.get(`org-by-email:${String(a.email).toLowerCase()}`, { type: 'json' });
      } catch {}

      const access = accessOf(a);
      const endsAt = a.sub_ends_at || a.trialEndsAt || null;
      const daysLeft = endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 86400000)) : null;
      const pl = planOf(a);

      coaches.push({
        id: a.id,
        email: a.email,
        name: a.name || '',
        plan: a.plan || 'trial',
        role: a.role || 'coach',
        isOrg: !!(a.isOrg || (a.plan && a.plan.startsWith('gym_')) || a.plan === 'club'),
        orgId: orgPtr?.orgId || null,
        orgRole: orgPtr?.role || null,
        workspaceId: a.workspaceId || null,
        workspaceCode,
        access,
        suspended: a.sub_status === 'suspended',
        subEndsAt: endsAt,
        daysLeft,
        provider: a.sub?.provider || null,
        tracking: a.sub?.tracking || null,
        seats,
        maxSeats: pl.maxClients,
        maxStorageMB: pl.maxStorageMB || 250,
        mediaBytes,
        mediaFiles,
        workoutsCount,
        aiUsed,
        activeSessions,
        pushDevices,
        country: a.country || '',
        adminNote: a.adminNote || '',
        lastLoginAt: a.lastLoginAt || null,
        lastSyncAt,
        createdAt: a.createdAt || null
      });
    } catch {}
  }
  return coaches;
}

/** Collect unique organizations discovered via coach membership pointers. */
async function loadOrgs(st, coaches) {
  const seen = new Set();
  const orgs = [];
  for (const c of coaches) {
    if (!c.orgId || seen.has(c.orgId)) continue;
    seen.add(c.orgId);
    try {
      const org = await getOrg(st, c.orgId);
      if (!org) continue;
      const owner = coaches.find((x) => x.id === org.ownerCoachId);
      orgs.push({
        id: org.id,
        name: org.name,
        plan: org.plan || owner?.plan || 'gym_studio',
        status: org.status || 'active',
        ownerCoachId: org.ownerCoachId,
        ownerEmail: org.ownerEmail || owner?.email || '',
        ownerName: owner?.name || '',
        branchesCount: (org.branches || []).length,
        branches: org.branches || [],
        staffCount: (org.staff || []).length,
        staff: org.staff || [],
        machinesCount: (org.machines || []).length,
        machines: org.machines || [],
        seats: owner?.seats ?? null,
        maxSeats: owner?.maxSeats ?? null,
        audit: (org.audit || []).slice(-15).reverse(),
        createdAt: org.createdAt || null
      });
    } catch {}
  }
  orgs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return orgs;
}

/** Load shop orders (`shop-orders` KV) and manual billing requests (`index:payments`). */
async function loadOrders(st, coaches) {
  const ordersKv = kv('shop-orders');
  const refs = new Set();
  try {
    const allIdx = (await ordersKv.get('index:orders', { type: 'json' })) || [];
    for (const r of allIdx.slice(0, 2000)) refs.add(r);
  } catch {}
  for (const c of coaches) {
    if (!c.email) continue;
    try {
      const idx = (await ordersKv.get(`idx:${String(c.email).toLowerCase()}`, { type: 'json' })) || [];
      for (const r of idx.slice(0, 50)) refs.add(r);
    } catch {}
  }
  const shopOrders = [];
  for (const ref of refs) {
    try {
      const o = await ordersKv.get(`order:${ref}`, { type: 'json' });
      if (o) shopOrders.push(o);
    } catch {}
  }
  shopOrders.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const byId = new Map(coaches.map((c) => [c.id, c]));
  const payIds = (await st.get('index:payments', { type: 'json' })) || [];
  const manualRequests = [];
  for (const id of payIds.slice(0, 300)) {
    try {
      const p = await st.get(`pay:${id}`, { type: 'json' });
      if (!p) continue;
      const coach = byId.get(p.coachId);
      manualRequests.push({
        ...p,
        coachEmail: coach?.email || p.coachEmail || '',
        coachName: coach?.name || p.coachName || ''
      });
    } catch {}
  }
  manualRequests.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return { shopOrders, manualRequests };
}

/** Load all issued coupons from `index:coupons`. */
async function loadCoupons(st) {
  const idx = (await st.get('index:coupons', { type: 'json' })) || [];
  const seen = new Set();
  const coupons = [];
  for (const code of idx.slice(0, 2000)) {
    if (!code || seen.has(code)) continue;
    seen.add(code);
    try {
      const c = await st.get(`coupon:${code}`, { type: 'json' });
      if (c) coupons.push(c);
    } catch {}
  }
  coupons.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return coupons;
}

function summarizeOrders(shopOrders) {
  let eurTotal = 0;
  let usdTotal = 0;
  let eurPaidCount = 0;
  let usdPaidCount = 0;
  const cycles = { '1m': 0, '3m': 0, '6m': 0, '12m': 0 };
  const sources = {};
  const countries = {};
  for (const o of shopOrders) {
    if (!o) continue;
    const amt = Number(o.amount) || 0;
    if ((o.currency || 'EUR').toUpperCase() === 'USD') {
      usdTotal += amt;
      usdPaidCount++;
    } else {
      eurTotal += amt;
      eurPaidCount++;
    }
    const cyc = cycles[o.cycle] !== undefined ? o.cycle : '1m';
    cycles[cyc]++;
    const src = o.attribution?.utm_source || 'direct';
    sources[src] = (sources[src] || 0) + 1;
    if (o.country) countries[o.country] = (countries[o.country] || 0) + 1;
  }
  return { totalOrders: shopOrders.length, eurTotal, usdTotal, eurPaidCount, usdPaidCount, cycles, sources, countries };
}

function runtimeStatus() {
  const dbKind = isD1() ? 'Cloudflare D1' : (isPostgres() ? 'PostgreSQL' : `SQLite (${BACKEND})`);
  return {
    db: dbKind,
    nodeVersion: typeof process !== 'undefined' ? process.version : 'worker',
    uptimeSec: typeof process !== 'undefined' && typeof process.uptime === 'function' ? Math.round(process.uptime()) : 0,
    aiConfigured: !!(process.env.AI_API_KEY || process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || '').trim(),
    mailConfigured: !!(process.env.RESEND_API_KEY || '').trim(),
    stravaLive: !!(process.env.STRAVA_CLIENT_ID || '').trim(),
    pushConfigured: !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
    demoCheckout: process.env.NODE_ENV !== 'production' || /^(1|true|yes)$/i.test(process.env.ALLOW_DEMO_CHECKOUT || '')
  };
}

async function getDashboard(st) {
  const coaches = await loadCoaches(st);
  const orgs = await loadOrgs(st, coaches);
  const { shopOrders, manualRequests } = await loadOrders(st, coaches);
  const coupons = await loadCoupons(st);
  const audit = (await st.get('admin:audit', { type: 'json' })) || [];
  const announcement = (await st.get('platform:announcement', { type: 'json' })) || { enabled: false, title: '', message: '', tone: 'info' };

  const now = Date.now();
  const d7 = now - 7 * 86400000;
  const d30 = now - 30 * 86400000;
  const planCounts = {};
  let activePaid = 0;
  let trials = 0;
  let expired = 0;
  let suspended = 0;
  let admins = 0;
  let totalAthletes = 0;
  let totalAiUsed = 0;
  let totalMediaBytes = 0;
  let totalMediaFiles = 0;
  let totalPushDevices = 0;
  let totalActiveSessions = 0;
  let mrrEur = 0;
  let signups7d = 0;
  let signups30d = 0;
  const expiringSoon = [];
  const nearCapCoaches = [];

  let supportStaffCount = 0;
  for (const c of coaches) {
    planCounts[c.plan] = (planCounts[c.plan] || 0) + 1;
    if (c.role === 'admin') admins++;
    if (c.role === 'support') supportStaffCount++;
    if (typeof c.seats === 'number') totalAthletes += c.seats;
    totalAiUsed += c.aiUsed || 0;
    totalMediaBytes += c.mediaBytes || 0;
    totalMediaFiles += c.mediaFiles || 0;
    totalPushDevices += c.pushDevices || 0;
    totalActiveSessions += c.activeSessions || 0;
    if (c.createdAt && c.createdAt >= d7) signups7d++;
    if (c.createdAt && c.createdAt >= d30) signups30d++;

    const stName = c.suspended ? 'suspended' : (c.access?.status || 'trial');
    if (stName === 'suspended') suspended++;
    else if (stName === 'active') {
      activePaid++;
      mrrEur += MONTHLY_EUR[c.plan] || 0;
    } else if (stName === 'trial') trials++;
    else expired++;

    if (!c.suspended && (stName === 'active' || stName === 'trial') && c.daysLeft != null && c.daysLeft <= 7) {
      expiringSoon.push({ email: c.email, name: c.name, plan: c.plan, daysLeft: c.daysLeft, status: stName });
    }
    if (typeof c.seats === 'number' && c.maxSeats > 0 && (c.seats / c.maxSeats) >= 0.8) {
      nearCapCoaches.push({ email: c.email, name: c.name, plan: c.plan, seats: c.seats, maxSeats: c.maxSeats });
    }
  }
  expiringSoon.sort((a, b) => a.daysLeft - b.daysLeft);

  let activeCoupons = 0;
  let totalRedemptions = 0;
  for (const cp of coupons) {
    if (cp.isActive !== false && (!cp.expiresAt || cp.expiresAt > now) && (cp.usedCount || 0) < (cp.maxUses || 1)) {
      activeCoupons++;
    }
    totalRedemptions += Number(cp.usedCount) || 0;
  }

  const orderSummary = summarizeOrders(shopOrders);
  const pendingManualRequests = manualRequests.filter((m) => m.status === 'pending').length;

  let openSupportTickets = 0, unassignedSupportTickets = 0, csatSum = 0, ratedSupportTickets = 0;
  try {
    const supIdx = (await st.get('index:support', { type: 'json' })) || [];
    for (const id of supIdx.slice(0, 500)) {
      const tk = await st.get(`ticket:${id}`, { type: 'json' });
      if (!tk) continue;
      if (tk.csat && tk.csat.rating >= 1 && tk.csat.rating <= 5) {
        ratedSupportTickets++;
        csatSum += tk.csat.rating;
      }
      if (tk.status === 'resolved' || tk.status === 'closed') continue;
      openSupportTickets++;
      if (!tk.assignedTo) unassignedSupportTickets++;
    }
  } catch {}
  const avgSupportCsat = ratedSupportTickets > 0 ? Math.round((csatSum / ratedSupportTickets) * 10) / 10 : null;

  return j(200, {
    ok: true,
    kpis: {
      totalCoaches: coaches.length,
      activePaid,
      trials,
      expired,
      suspended,
      admins,
      supportStaffCount,
      openSupportTickets,
      unassignedSupportTickets,
      avgSupportCsat,
      ratedSupportTickets,
      totalAthletes,
      totalOrgs: orgs.length,
      totalBranches: orgs.reduce((s, o) => s + o.branchesCount, 0),
      totalMachines: orgs.reduce((s, o) => s + o.machinesCount, 0),
      totalAiUsed,
      totalMediaMB: Math.round((totalMediaBytes / (1024 * 1024)) * 100) / 100,
      totalMediaFiles,
      totalPushDevices,
      totalActiveSessions,
      mrrEur,
      arrEur: mrrEur * 12,
      signups7d,
      signups30d,
      totalCoupons: coupons.length,
      activeCoupons,
      totalRedemptions,
      manualRequests: manualRequests.length,
      pendingManualRequests,
      expiringCount: expiringSoon.length,
      ...orderSummary
    },
    planCounts,
    plans: Object.values(PLANS),
    expiringSoon: expiringSoon.slice(0, 10),
    nearCapCoaches: nearCapCoaches.slice(0, 10),
    runtime: runtimeStatus(),
    announcement,
    recentOrders: shopOrders.slice(0, 8),
    recentAudit: audit.slice(0, 12)
  });
}

async function getCoachDetail(req, st) {
  const url = new URL(req.url);
  const email = String(url.searchParams.get('email') || '').trim().toLowerCase();
  const id = String(url.searchParams.get('id') || '').trim();
  const a = await coachByRef(st, { email, id });
  if (!a) return j(404, { ok: false, error: 'coach-not-found' });

  let wsSummary = { code: null, rev: 0, clientsActive: 0, clientsArchived: 0, workouts: 0, nutrition: 0, updatedAt: null, mediaMB: 0, mediaFiles: 0 };
  if (a.workspaceId) {
    try {
      const m = await st.get(`ws-meta:${a.workspaceId}`, { type: 'json' });
      const ws = await st.get(`ws:${a.workspaceId}`, { type: 'json' });
      const code = m?.code || ws?.code || null;
      const data = m?.data || {};
      const clients = Array.isArray(data.clients) ? data.clients : [];
      let mediaMB = 0, mediaFiles = 0;
      if (code) {
        const mi = await st.get(`media-idx:${code}`, { type: 'json' });
        if (mi) {
          mediaMB = Math.round(((Number(mi.bytes) || 0) / (1024 * 1024)) * 100) / 100;
          mediaFiles = Array.isArray(mi.list) ? mi.list.length : 0;
        }
      }
      wsSummary = {
        code,
        rev: m?.rev || 0,
        clientsActive: clients.filter((c) => c && c.status !== 'Archived').length,
        clientsArchived: clients.filter((c) => c && c.status === 'Archived').length,
        workouts: Array.isArray(data.workouts) ? data.workouts.length : (data.workouts && typeof data.workouts === 'object' ? Object.keys(data.workouts).length : 0),
        nutrition: Array.isArray(data.nutrition) ? data.nutrition.length : (data.nutrition && typeof data.nutrition === 'object' ? Object.keys(data.nutrition).length : 0),
        updatedAt: m?.updatedAt || null,
        mediaMB,
        mediaFiles
      };
    } catch {}
  }

  let aiUsed = 0, activeSessions = 0, pushDevices = 0;
  try { const u = await st.get(`ai-usage:${a.id}:${monthKey()}`, { type: 'json' }); aiUsed = Number(u?.count || u || 0) || 0; } catch {}
  try { const si = (await st.get(`sess-idx:${a.id}`, { type: 'json' })) || []; activeSessions = Array.isArray(si) ? si.length : 0; } catch {}
  try { const ps = (await st.get(`push-sub:${a.id}`, { type: 'json' })) || []; pushDevices = Array.isArray(ps) ? ps.length : 0; } catch {}

  let org = null;
  try {
    const ptr = (await st.get(`org-by-coach:${a.id}`, { type: 'json' })) || (await st.get(`org-by-email:${a.email}`, { type: 'json' }));
    if (ptr?.orgId) org = await getOrg(st, ptr.orgId);
  } catch {}

  const ordersKv = kv('shop-orders');
  const coachOrders = [];
  try {
    const idx = (await ordersKv.get(`idx:${a.email}`, { type: 'json' })) || [];
    for (const ref of idx.slice(0, 20)) {
      const o = await ordersKv.get(`order:${ref}`, { type: 'json' });
      if (o) coachOrders.push(o);
    }
  } catch {}

  const access = accessOf(a);
  const endsAt = a.sub_ends_at || a.trialEndsAt || null;
  return j(200, {
    ok: true,
    coach: {
      id: a.id,
      email: a.email,
      name: a.name || '',
      plan: a.plan || 'trial',
      role: a.role || 'coach',
      access,
      suspended: a.sub_status === 'suspended',
      subEndsAt: endsAt,
      daysLeft: endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 86400000)) : null,
      sub: a.sub || null,
      maxSeats: planOf(a).maxClients,
      aiUsed,
      activeSessions,
      pushDevices,
      country: a.country || '',
      address: a.address || '',
      adminNote: a.adminNote || '',
      lastLoginAt: a.lastLoginAt || null,
      createdAt: a.createdAt || null
    },
    workspace: wsSummary,
    org: org ? { id: org.id, name: org.name, plan: org.plan, branches: (org.branches || []).length, staff: (org.staff || []).length, machines: (org.machines || []).length } : null,
    orders: coachOrders
  });
}

async function postCreateCoach(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const email = normEmail(body.email);
  const name = String(body.name || '').trim().slice(0, 80);
  const password = String(body.password || '');
  const planId = String(body.planId || 'trial');
  const isOrg = !!body.isOrg || (planId.startsWith('gym_') || planId === 'club');
  const gymName = String(body.gymName || '').trim().slice(0, 80);
  const days = Math.max(1, Math.min(3650, Number(body.days) || 30));
  const role = ['coach', 'support', 'admin'].includes(body.role) ? body.role : 'coach';

  if (!EMAIL_RE.test(email)) return j(400, { ok: false, error: 'bad-email' });
  if (name.length < 2) return j(400, { ok: false, error: 'bad-name' });
  if (password.length < 8) return j(400, { ok: false, error: 'weak-password' });
  if (!PLANS[planId]) return j(400, { ok: false, error: 'bad-plan' });

  const out = await withLock(`acct:${email}`, async () => {
    if (await st.get(`acct:${email}`, { type: 'json' })) {
      return { err: j(409, { ok: false, error: 'email-taken' }) };
    }
    const now = Date.now();
    const acct = {
      id: newId('coach'),
      email,
      name,
      pass: hashPassword(password),
      plan: planId,
      workspaceId: null,
      role,
      sub: null,
      trialEndsAt: now + TRIAL_DAYS * 86400000,
      createdAt: now,
      isOrg
    };
    if (planId !== 'trial' && planId !== 'gym_trial') {
      grantSub(acct, { planId, days, provider: 'admin', tracking: `created-by:${admin.email}` });
      acct.sub_status = 'active';
    }
    await st.setJSON(`acct:${email}`, acct);
    await st.setJSON(`acct-by-id:${acct.id}`, { email });
    const ws = await ensureWorkspace(st, acct);
    if (isOrg) {
      await createOrg(st, {
        ownerCoachId: acct.id,
        ownerEmail: acct.email,
        ownerName: acct.name,
        name: gymName || `${name} (HQ)`,
        primaryBranchName: 'Main Branch (HQ)',
        planId: acct.plan
      });
    }
    return { acct, ws };
  });
  if (out.err) return out.err;
  await logAudit(st, admin.email, 'coach.create', email, `${planId}${planId !== 'trial' && planId !== 'gym_trial' ? ` · ${days}d` : ''}${isOrg ? ' · ORG' : ''}`);
  return j(200, { ok: true, coach: { id: out.acct.id, email, name, plan: out.acct.plan, workspaceCode: out.ws?.code } });
}

async function postGrant(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const target = await coachByRef(st, body);
  if (!target) return j(404, { ok: false, error: 'coach-not-found' });
  const planId = String(body.planId || '');
  if (!PLANS[planId] || planId === 'trial' || planId === 'gym_trial') {
    return j(400, { ok: false, error: 'bad-plan' });
  }
  const days = Math.max(1, Math.min(3650, Number(body.days) || 30));
  grantSub(target, { planId, days, provider: 'admin', tracking: `by:${admin.email}` });
  target.sub_status = 'active';
  await st.setJSON(`acct:${target.email}`, target);
  await logAudit(st, admin.email, 'coach.grant', target.email, `${planId} · ${days}d${body.reason ? ' · ' + body.reason : ''}`);
  return j(200, {
    ok: true,
    coach: { email: target.email, plan: target.plan },
    subEndsAt: target.sub_ends_at,
    daysLeft: Math.max(0, Math.ceil((target.sub_ends_at - Date.now()) / 86400000))
  });
}

async function postSuspend(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const target = await coachByRef(st, body);
  if (!target) return j(404, { ok: false, error: 'coach-not-found' });
  if (target.role === 'admin') return j(400, { ok: false, error: 'cannot-suspend-admin' });
  const suspended = !!body.suspended;
  if (suspended) {
    target.sub_status = 'suspended';
  } else if (target.sub && target.sub.status === 'active') {
    target.sub_status = 'active';
  } else if (target.sub_status === 'suspended') {
    delete target.sub_status;
  }
  await st.setJSON(`acct:${target.email}`, target);
  await logAudit(st, admin.email, suspended ? 'coach.suspend' : 'coach.restore', target.email, body.reason || '');
  return j(200, { ok: true, coach: { email: target.email }, suspended, access: accessOf(target) });
}

async function postRole(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const target = await coachByRef(st, body);
  if (!target) return j(404, { ok: false, error: 'coach-not-found' });
  const nextRole = ['admin', 'support', 'coach'].includes(body.role) ? body.role : 'coach';
  if (target.email === admin.email && nextRole !== 'admin') {
    return j(400, { ok: false, error: 'cannot-demote-self' });
  }
  if (nextRole !== 'admin' && adminEmails().includes(String(target.email).toLowerCase())) {
    return j(400, { ok: false, error: 'env-admin-locked' });
  }
  target.role = nextRole;
  await st.setJSON(`acct:${target.email}`, target);
  await logAudit(st, admin.email, 'coach.role', target.email, `role=${nextRole}`);
  return j(200, { ok: true, email: target.email, role: nextRole });
}

async function postCoachNote(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const target = await coachByRef(st, body);
  if (!target) return j(404, { ok: false, error: 'coach-not-found' });
  target.adminNote = String(body.note || '').trim().slice(0, 600);
  await st.setJSON(`acct:${target.email}`, target);
  await logAudit(st, admin.email, 'coach.note', target.email, target.adminNote ? 'Updated internal note' : 'Cleared note');
  return j(200, { ok: true, email: target.email, adminNote: target.adminNote });
}

async function postRevokeSessions(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const target = await coachByRef(st, body);
  if (!target) return j(404, { ok: false, error: 'coach-not-found' });
  await killSessionsExcept(st, target.id, null);
  await logAudit(st, admin.email, 'coach.revoke_sessions', target.email, 'All device sessions terminated');
  return j(200, { ok: true, email: target.email });
}

async function postPaymentResolve(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const payId = String(body.id || '').trim();
  const action = body.action === 'reject' ? 'reject' : 'approve';
  if (!payId) return j(400, { ok: false, error: 'bad-id' });
  return withLock(`pay:${payId}`, async () => {
    const pay = await st.get(`pay:${payId}`, { type: 'json' });
    if (!pay) return j(404, { ok: false, error: 'payment-not-found' });
    if (pay.status !== 'pending') return j(409, { ok: false, error: 'already-resolved', status: pay.status });
    const target = await coachByRef(st, { id: pay.coachId, email: pay.coachEmail });
    if (action === 'approve') {
      if (!target) return j(404, { ok: false, error: 'coach-not-found' });
      const days = Math.max(1, Math.min(3650, Number(body.days) || 30));
      grantSub(target, { planId: pay.planId, days, provider: 'manual', tracking: pay.id });
      target.sub_status = 'active';
      await st.setJSON(`acct:${target.email}`, target);
      pay.status = 'approved';
      pay.resolvedAt = Date.now();
      pay.resolvedBy = admin.email;
      await st.setJSON(`pay:${payId}`, pay);
      await logAudit(st, admin.email, 'payment.approve', target.email, `${pay.id} · ${pay.planId} (${days}d)`);
    } else {
      pay.status = 'rejected';
      pay.resolvedAt = Date.now();
      pay.resolvedBy = admin.email;
      pay.reason = String(body.reason || '').slice(0, 140);
      await st.setJSON(`pay:${payId}`, pay);
      await logAudit(st, admin.email, 'payment.reject', target?.email || pay.coachId, pay.id);
    }
    return j(200, { ok: true, payment: pay });
  });
}

async function postCoupons(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const planId = String(body.planId || '');
  if (!PLANS[planId] || planId === 'trial' || planId === 'gym_trial') {
    return j(400, { ok: false, error: 'bad-plan' });
  }
  const durationDays = Math.max(1, Math.min(3650, Number(body.durationDays) || 30));
  const maxUses = Math.max(1, Math.min(1000, Number(body.maxUses) || 1));
  const expiresInDays = Number(body.expiresInDays) || 0;
  const count = Math.max(1, Math.min(50, Number(body.count) || 1));
  const gen = () => {
    let s = '';
    for (let i = 0; i < 10; i++) s += COUPON_CHARS[Math.floor(Math.random() * COUPON_CHARS.length)];
    return `${planId.slice(0, 3).toUpperCase()}-${s}`;
  };

  return withLock('coupons', async () => {
    const codes = [];
    for (let i = 0; i < count; i++) {
      const code = normCoupon(body.code && i === 0 && count === 1 ? body.code : gen());
      if (code.length < 4 || !/^[A-Z0-9-]{4,32}$/.test(code)) return j(400, { ok: false, error: 'bad-code' });
      if (codes.includes(code)) return j(400, { ok: false, error: 'duplicate-code', code });
      if (await st.get(`coupon:${code}`, { type: 'json' })) return j(409, { ok: false, error: 'code-exists', code });
      codes.push(code);
    }
    const idx = (await st.get('index:coupons', { type: 'json' })) || [];
    const created = [];
    for (const code of codes) {
      const rec = {
        code,
        planId,
        durationDays,
        maxUses,
        usedCount: 0,
        isActive: true,
        expiresAt: expiresInDays > 0 ? Date.now() + expiresInDays * 86400000 : null,
        createdAt: Date.now(),
        issuedBy: `admin:${admin.email}`
      };
      await st.setJSON(`coupon:${code}`, rec);
      idx.unshift(code);
      created.push(rec);
    }
    await st.setJSON('index:coupons', idx.slice(0, 2000));
    await logAudit(st, admin.email, 'coupon.create', codes.length === 1 ? codes[0] : `${codes.length} codes`, `${planId} · ${durationDays}d · uses=${maxUses}`);
    return j(200, { ok: true, coupons: created });
  });
}

async function postCouponToggle(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const code = normCoupon(body.code);
  if (!code) return j(400, { ok: false, error: 'bad-code' });
  return withLock('coupons', async () => {
    const rec = await st.get(`coupon:${code}`, { type: 'json' });
    if (!rec) return j(404, { ok: false, error: 'coupon-not-found' });
    rec.isActive = !!body.isActive;
    await st.setJSON(`coupon:${code}`, rec);
    await logAudit(st, admin.email, rec.isActive ? 'coupon.enable' : 'coupon.disable', code);
    return j(200, { ok: true, coupon: rec });
  });
}

async function postAnnouncement(req, st, admin) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const tone = ['info', 'warn', 'promo'].includes(body.tone) ? body.tone : 'info';
  const rec = {
    enabled: !!body.enabled,
    title: String(body.title || '').trim().slice(0, 120),
    message: String(body.message || '').trim().slice(0, 400),
    tone,
    updatedAt: Date.now(),
    by: admin.email
  };
  await st.setJSON('platform:announcement', rec);
  await logAudit(st, admin.email, rec.enabled ? 'system.announcement_on' : 'system.announcement_off', rec.title || '(cleared)');
  return j(200, { ok: true, announcement: rec });
}

export default async (req) => {
  const st = store();
  const url = new URL(req.url);
  const segs = url.pathname.split('/').filter(Boolean);
  const action = (segs[2] || '').toLowerCase();

  if (req.method === 'POST') {
    const r = rateLimit(`admin:${action}:${ipOf(req)}`, 40, 60_000);
    if (!r.ok) return tooMany(r.retryAfter);
  }

  try {
    const auth = await requireAdmin(req, st);
    if (auth.err) return secure(auth.err);
    const { acct: admin } = auth;

    if (req.method === 'GET' && (action === '' || action === 'dashboard')) return secure(await getDashboard(st));
    if (req.method === 'GET' && action === 'coaches') return secure(j(200, { ok: true, coaches: await loadCoaches(st) }));
    if (req.method === 'GET' && action === 'coach') return secure(await getCoachDetail(req, st));
    if (req.method === 'GET' && action === 'coupons') return secure(j(200, { ok: true, coupons: await loadCoupons(st) }));
    if (req.method === 'GET' && action === 'orders') {
      const coaches = await loadCoaches(st);
      const { shopOrders, manualRequests } = await loadOrders(st, coaches);
      return secure(j(200, { ok: true, summary: summarizeOrders(shopOrders), orders: shopOrders, manualRequests }));
    }
    if (req.method === 'GET' && action === 'orgs') {
      const coaches = await loadCoaches(st);
      return secure(j(200, { ok: true, orgs: await loadOrgs(st, coaches) }));
    }
    if (req.method === 'GET' && action === 'audit') {
      const audit = (await st.get('admin:audit', { type: 'json' })) || [];
      return secure(j(200, { ok: true, audit }));
    }
    if (req.method === 'GET' && action === 'announcement') {
      const announcement = (await st.get('platform:announcement', { type: 'json' })) || { enabled: false, title: '', message: '', tone: 'info' };
      return secure(j(200, { ok: true, announcement }));
    }

    if (req.method === 'POST' && action === 'create-coach') return secure(await postCreateCoach(req, st, admin));
    if (req.method === 'POST' && action === 'grant') return secure(await postGrant(req, st, admin));
    if (req.method === 'POST' && action === 'suspend') return secure(await postSuspend(req, st, admin));
    if (req.method === 'POST' && action === 'role') return secure(await postRole(req, st, admin));
    if (req.method === 'POST' && action === 'coach-note') return secure(await postCoachNote(req, st, admin));
    if (req.method === 'POST' && action === 'revoke-sessions') return secure(await postRevokeSessions(req, st, admin));
    if (req.method === 'POST' && action === 'payment-resolve') return secure(await postPaymentResolve(req, st, admin));
    if (req.method === 'POST' && action === 'coupons') return secure(await postCoupons(req, st, admin));
    if (req.method === 'POST' && action === 'coupon-toggle') return secure(await postCouponToggle(req, st, admin));
    if (req.method === 'POST' && action === 'announcement') return secure(await postAnnouncement(req, st, admin));

    return secure(j(404, { ok: false, error: 'not-found' }));
  } catch (e) {
    return secure(j(500, { ok: false, error: 'server-error' }));
  }
};
