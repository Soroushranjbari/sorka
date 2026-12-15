// CoachMint — route + static-exposure smoke test (no network, no real backend).
//
// This test exists because of two production bugs that unit tests could not
// catch:
//   1. shop/api/*.mjs lived OUTSIDE the deployed functions directory (the old
//      Netlify layout), so the host never bundled them and every shop checkout
//      404'd. The same filter now guards the Vercel `includeFiles` bundle in
//      api/[...path].mjs: a handler the adapter imports MUST live under
//      backend/**, otherwise the deployed function dies with
//      ERR_MODULE_NOT_FOUND.
//   2. publish = "." served db/schema.sql (every password hash), data/*.json
//      and data/prod-secrets.txt to anyone who asked for them.
//
// It boots the real standalone server on a random port with a temp SQLite
// database and asserts the API contracts + the static deny-list.
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(), 'coachos-routes-'));
const PORT = 8100 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.error('  FAIL', name, extra === undefined ? '' : `(got ${JSON.stringify(extra)})`); }
};

const child = spawn(process.execPath, ['server.mjs'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(PORT), HOST: '127.0.0.1',
    SQLITE_PATH: join(dir, 'kv-test.sqlite.db'),
    // NODE_ENV=test keeps /api/health from reporting any db host — the test
    // suite runs against a real (possibly production) .env, so pin it.
    NODE_ENV: 'test',
    // Hermetic: the suite tests the SQLITE backend. A developer .env with a
    // live DATABASE_URL would otherwise flip server.mjs to Postgres (and, if
    // that DB is unreachable, fail ~30 tests with server-error). Empty string
    // beats the .env loader too — env.mjs skips keys already defined.
    DATABASE_URL: '', POSTGRES_URL: '', PGURL: '',
    // Same for the AI key: without this the nutri tests would hit the real
    // OpenRouter upstream (slow, non-hermetic, burns quota).
    AI_API_KEY: '', OPENROUTER_API_KEY: '',
    // The shop account proxy is server-to-server — point it back at this server
    // so the login/session round-trip is exercised for real.
    COACH_OS_URL: BASE,
    // A real (test) API key makes /shop/api/checkout issue the coupon INTO this
    // server's KV instead of demo-minting an unregistered code — required for
    // the purchase → signup → active-plan e2e below.
    ADMIN_API_KEY: 'test-admin-key-0123456789abcdef',
    ADMIN_EMAILS: 'cmd-admin@example.com'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverErr = '';
child.stderr.on('data', (b) => { serverErr += b.toString(); });

async function waitReady() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

const j = async (path, opts) => {
  const r = await fetch(BASE + path, opts);
  let d = null;
  try { d = await r.json(); } catch {}
  return { status: r.status, d, headers: r.headers };
};

try {
  if (!await waitReady()) throw new Error(`server did not start. stderr:\n${serverErr}`);

  console.log('== API routing ==');
  const health = await j('/api/health');
  ok('GET /api/health -> 200 ok', health.status === 200 && health.d?.ok === true, health.d);
  ok('health reports the sqlite backend', health.d?.backend === 'sqlite', health.d?.backend);
  ok('health leaks no db host', !health.d?.postgresHost, health.d?.postgresHost);

  const badLogin = await j('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({})
  });
  ok('POST /api/auth/login (empty) -> 400', badLogin.status === 400, badLogin.status);

  const noAuth = await j('/api/billing/me');
  ok('GET /api/billing/me (no token) -> 401', noAuth.status === 401, noAuth.status);

  // AI assistant endpoints: auth comes before everything (no key needed to 401)
  const aiQ = await j('/api/ai/quota');
  ok('GET /api/ai/quota (no token) -> 401', aiQ.status === 401, aiQ.status);
  const aiD = await j('/api/ai/draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  ok('POST /api/ai/draft (no token) -> 401', aiD.status === 401, aiD.status);

  // v18.48 — Nutrition Assistant endpoint (student auth = workspace code)
  const nutriBad = await j('/api/ai/nutri', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) });
  ok('POST /api/ai/nutri (empty) -> 400', nutriBad.status === 400, nutriBad.status);
  const nutriNoWs = await j('/api/ai/nutri', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'ZZZZZZ99', client: 'X', message: 'hi' }) });
  ok('POST /api/ai/nutri (unknown code) -> 404', nutriNoWs.status === 404, nutriNoWs.status);

  const badCode = await j('/api/data?code=nope!');
  ok('GET /api/data?code=<invalid> -> 400', badCode.status === 400, badCode.status);

  const missing = await j('/api/billing/does-not-exist', { method: 'POST' });
  ok('unknown billing action -> 404', missing.status === 404, missing.status);

  // Regression: GET /% made decodeURIComponent throw inside the async request
  // handler — an unhandled rejection that killed the whole Node process.
  const malformed = await j('/%');
  ok('GET /% (malformed encoding) -> 400, server alive', malformed.status === 400, malformed.status);
  const stillAlive = await j('/api/health');
  ok('server survives malformed request', stillAlive.status === 200, stillAlive.status);

  console.log('== shop API routing (regression: was never deployed) ==');
  const signup = await j('/api/auth/signup', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `test${Date.now()}@shop.dev`, name: 'Shop Tester', password: 'Str0ngPass!' })
  });
  ok('signup -> 200 with token + workspace code', signup.status === 200 && !!signup.d?.token && !!signup.d?.workspace?.code, signup.d);

  const ws = signup.d?.workspace?.code;
  const accountLogin = await j('/shop/api/account/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: signup.d?.coach?.email, password: 'Str0ngPass!' })
  });
  ok('POST /shop/api/account/login -> 200', accountLogin.status === 200 && accountLogin.d?.ok === true, accountLogin.d);

  const acctBad = await j('/shop/api/account/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'nobody@nowhere.dev', password: 'wrong-password' })
  });
  ok('shop account login (bad creds) -> 401', acctBad.status === 401, acctBad.status);

  // Shop-side SIGNUP (the checkout success form + account page "Create
  // account"): the proxy must forward to /api/auth/signup and hand back a
  // working session. Regression guard: this route only exists since the shop
  // had no signup at all and every buyer was forced into the app to register.
  const shopSignup = await j('/shop/api/account/signup', {
    method: 'POST',
    // Distinct buyer IPs: signup is rate-limited 5/min PER IP, and this suite
    // performs several signups from 127.0.0.1 — without this the last ones
    // would 429 and make the suite order-dependent.
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
    body: JSON.stringify({ email: `su${Date.now()}@shop.dev`, name: 'Shop Signup', password: 'Str0ngPass!' })
  });
  ok('POST /shop/api/account/signup -> 200 with token', shopSignup.status === 200 && !!shopSignup.d?.token && shopSignup.d?.coach?.email, shopSignup.d);
  ok('shop signup starts as trial (no coupon sent)', shopSignup.d?.billing?.status === 'trial', shopSignup.d?.billing);
  const shopDup = await j('/shop/api/account/signup', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.12' },
    body: JSON.stringify({ email: shopSignup.d?.coach?.email, name: 'Duplicate', password: 'Str0ngPass!' })
  });
  ok('shop signup duplicate email -> 409', shopDup.status === 409, shopDup.status);
  const shopWeak = await j('/shop/api/account/signup', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.13' },
    body: JSON.stringify({ email: `weak${Date.now()}@shop.dev`, name: 'Weak', password: 'short' })
  });
  ok('shop signup weak password -> 400 weak-password', shopWeak.status === 400 && shopWeak.d?.error === 'weak-password', shopWeak.d);
  // The token from the shop signup must be a REAL app session (the checkout
  // page stores it as the app's co-auth, so "Open the app" must land signed in).
  const shopMe = await j('/api/auth/me', { headers: { authorization: `Bearer ${shopSignup.d?.token}` } });
  ok('shop signup token works on /api/auth/me', shopMe.status === 200 && shopMe.d?.ok === true, shopMe.status);

  // FULL purchase → signup e2e: buy on the shop, create the account through the
  // shop WITH the issued code — the plan must be ACTIVE on first login (the
  // 14-day trial must never start). This is the exact flow the checkout
  // success page performs.
  console.log('== shop purchase → signup with code (e2e) ==');
  const buyerEmail = `buy${Date.now()}@shop.dev`;
  const buy = await j('/shop/api/checkout', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ planId: 'basic', email: buyerEmail, name: 'Buyer One', phone: '09123456789' })
  });
  ok('shop checkout issues a REAL coupon (not demo)', buy.status === 200 && buy.d?.ok === true && !!buy.d?.coupons?.[0] && buy.d?.demo === false, buy.d);
  const buySignup = await j('/shop/api/account/signup', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.14' },
    body: JSON.stringify({ email: buyerEmail, name: 'Buyer One', password: 'Str0ngPass!', coupon: buy.d?.coupons?.[0] })
  });
  ok('shop signup + code -> redeemed:true', buySignup.status === 200 && buySignup.d?.redeemed === true, buySignup.d);
  ok('plan is ACTIVE basic on first login (no trial)', buySignup.d?.billing?.status === 'active' && buySignup.d?.billing?.plan === 'basic', buySignup.d?.billing);
  const buyMe = await j('/api/billing/me', { headers: { authorization: `Bearer ${buySignup.d?.token}` } });
  ok('/api/billing/me confirms active basic', buyMe.status === 200 && buyMe.d?.billing?.status === 'active' && buyMe.d?.billing?.plan === 'basic', buyMe.d?.billing);
  // A second signup with the SAME (now used-up) code must still create the
  // account — the code failure must never block registration.
  const usedCode = await j('/shop/api/account/signup', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.15' },
    body: JSON.stringify({ email: `second${Date.now()}@shop.dev`, name: 'Second User', password: 'Str0ngPass!', coupon: buy.d?.coupons?.[0] })
  });
  ok('signup with a used-up code still creates the account', usedCode.status === 200 && usedCode.d?.ok === true && usedCode.d?.redeemError === 'code-used-up', usedCode.d);

  // LOGIN = email + password ONLY. A coupon in the login body must be IGNORED
  // (no redemption, no redeemed flag) and the code must stay redeemable —
  // renewal codes go through Settings → Account (/api/billing/redeem).
  console.log('== login contract: email + password only ==');
  const renewBuy = await j('/shop/api/checkout', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ planId: 'basic', email: `renew${Date.now()}@shop.dev`, name: 'Renew Buyer', phone: '09123456789' })
  });
  const renewCode = renewBuy.d?.coupons?.[0];
  ok('renewal coupon issued', renewBuy.status === 200 && !!renewCode, renewBuy.d);
  const loginWithCoupon = await j('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: signup.d?.coach?.email, password: 'Str0ngPass!', coupon: renewCode })
  });
  ok('login with coupon in body -> 200, NO redemption', loginWithCoupon.status === 200 && loginWithCoupon.d?.ok === true && loginWithCoupon.d?.redeemed === undefined && loginWithCoupon.d?.redeemError === undefined, loginWithCoupon.d);
  const redeemAfter = await j('/api/billing/redeem', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${loginWithCoupon.d?.token}` },
    body: JSON.stringify({ code: renewCode })
  });
  ok('the code was NOT burned at login — redeemable afterwards', redeemAfter.status === 200 && redeemAfter.d?.ok === true && redeemAfter.d?.billing?.status === 'active', redeemAfter.d);

  const acctSessionNoToken = await j('/shop/api/account/session');
  ok('GET /shop/api/account/session (no token) -> 401', acctSessionNoToken.status === 401, acctSessionNoToken.status);

  // Data path still works end-to-end for a signed-in coach.
  const put = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: 0, data: { v: 13, CLIENTS: [{ id: 1, name: 'A', status: 'Active' }] } })
  });
  ok('PUT /api/data (coach) -> 200', put.status === 200 && put.d?.ok === true, put.d);
  const get = await j(`/api/data?code=${ws}&rev=${put.d?.rev}`);
  ok('GET /api/data?rev=<current> -> unchanged', get.d?.unchanged === true, get.d);

  console.log('== payload validation + quota (v18.9 hardening) ==');
  // Malformed payloads used to be stored verbatim; countSeats(CLIENTS:"x")
  // silently counted 0 seats and BYPASSED the plan quota.
  const badShape = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: put.d?.rev, data: { v: 13, CLIENTS: 'x' } })
  });
  ok('PUT with CLIENTS:"x" -> 400 bad-payload', badShape.status === 400 && badShape.d?.error === 'bad-payload', badShape.d);
  const badClient = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: put.d?.rev, data: { v: 13, CLIENTS: [{ name: 'no-id' }] } })
  });
  ok('PUT with a client missing id -> 400 bad-payload', badClient.status === 400 && badClient.d?.error === 'bad-payload', badClient.d);
  const badDB = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: put.d?.rev, data: { v: 13, DB: [] } })
  });
  ok('PUT with DB as array -> 400 bad-payload', badDB.status === 400 && badDB.d?.error === 'bad-payload', badDB.d);
  const badChal = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: put.d?.rev, data: { v: 13, CHALLENGES: 'x' } })
  });
  ok('PUT with CHALLENGES:"x" -> 400 bad-payload (v18.39)', badChal.status === 400 && badChal.d?.error === 'bad-payload', badChal.d);

  // Trial plan caps at 5 seats. The quota check used to run ONLY for
  // authenticated PUTs — an anonymous student device holding the code could
  // push a 6-client payload straight past the cap. Now the OWNER's plan is
  // enforced for every writer.
  const six = { v: 13, CLIENTS: [1, 2, 3, 4, 5, 6].map((i) => ({ id: i, name: 'C' + i, status: 'Active' })) };
  const coachOver = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: put.d?.rev, data: six })
  });
  ok('coach PUT 6 clients on trial -> 402 quota-exceeded', coachOver.status === 402 && coachOver.d?.error === 'quota-exceeded', coachOver.d);
  const anonOver = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rev: put.d?.rev, data: six })
  });
  ok('anonymous PUT 6 clients -> 402 too (owner plan enforced)', anonOver.status === 402 && anonOver.d?.error === 'quota-exceeded', anonOver.d);
  // Shrinking is always allowed — even below the cap while over it.
  const shrink = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: put.d?.rev, data: { v: 13, CLIENTS: [{ id: 1, name: 'A', status: 'Active' }] } })
  });
  ok('PUT shrinking back to 1 client -> 200', shrink.status === 200 && shrink.d?.ok === true, shrink.d);

  console.log('== nutrition assistant (v18.48) ==');
  // The new payload arrays must pass validation (they ride the workspace blob).
  const nutriPut = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: shrink.d?.rev, data: { v: 13, CLIENTS: [{ id: 1, name: 'A', status: 'Active' }], NLOGS: [{ id: 1, client: 'A', d: '2026-09-24', meal: 'Lunch', items: [], kcal: 0, p: 0, c: 0, f: 0 }], NCHAT: [], NINS: [], NRULES: [{ id: 'r1', metric: 'protein', op: 'below', thr: 85, days: 3, sev: 'warn', on: true }] } })
  });
  ok('PUT with NLOGS/NCHAT/NINS/NRULES arrays -> 200', nutriPut.status === 200 && nutriPut.d?.ok === true, nutriPut.d);
  // Safety guard runs BEFORE the AI-key check: a medical topic gets the referral
  // reply even on a server with no AI key configured.
  const nutriSafety = await j('/api/ai/nutri', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: ws, client: 'A', message: 'I think I have an eating disorder, what should I eat?', lang: 'en' })
  });
  ok('nutri safety guard -> 200 referral (no AI key needed)', nutriSafety.status === 200 && nutriSafety.d?.safety === true && /doctor|dietitian/i.test(nutriSafety.d?.reply || ''), nutriSafety.d);
  const nutriSafetyFa = await j('/api/ai/nutri', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: ws, client: 'A', message: 'باردار هستم چه بخورم؟', lang: 'fa' })
  });
  ok('nutri safety guard (Persian) -> 200 referral', nutriSafetyFa.status === 200 && nutriSafetyFa.d?.safety === true, nutriSafetyFa.d);
  const nutriNoClient = await j('/api/ai/nutri', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: ws, client: 'Nobody', message: 'hi' })
  });
  ok('nutri unknown client -> 404', nutriNoClient.status === 404, nutriNoClient.status);
  // Without an AI key the normal path is a clean 503 (the client falls back to
  // its deterministic engine) — never a 500.
  const nutriNoKey = await j('/api/ai/nutri', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: ws, client: 'A', message: 'what should I eat?' })
  });
  ok('nutri normal path without AI key -> 503 ai-not-configured', nutriNoKey.status === 503 && nutriNoKey.d?.error === 'ai-not-configured', nutriNoKey.d);

  console.log('== password change + session control (v18.9) ==');
  const pwEmail = signup.d?.coach?.email;
  // Second session (another "device") for the same coach.
  const login2 = await j('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pwEmail, password: 'Str0ngPass!' })
  });
  ok('second device login -> 200', login2.status === 200 && !!login2.d?.token, login2.status);
  const wrongCur = await j('/api/auth/password', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ current: 'WrongPass!1', password: 'NewStr0ngPass!' })
  });
  ok('password change with wrong current -> 403', wrongCur.status === 403 && wrongCur.d?.error === 'wrong-password', wrongCur.d);
  const weakPw = await j('/api/auth/password', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ current: 'Str0ngPass!', password: 'short' })
  });
  ok('password change with weak new -> 400', weakPw.status === 400 && weakPw.d?.error === 'weak-password', weakPw.d);
  const pwChange = await j('/api/auth/password', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ current: 'Str0ngPass!', password: 'NewStr0ngPass!' })
  });
  ok('password change -> 200', pwChange.status === 200 && pwChange.d?.ok === true, pwChange.d);
  const meAfterPw = await j('/api/auth/me', { headers: { authorization: `Bearer ${signup.d?.token}` } });
  ok('current session survives password change', meAfterPw.status === 200 && meAfterPw.d?.ok === true, meAfterPw.status);
  const meOther = await j('/api/auth/me', { headers: { authorization: `Bearer ${login2.d?.token}` } });
  ok('OTHER device session revoked by password change', meOther.status === 401, meOther.status);
  const loginOld = await j('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pwEmail, password: 'Str0ngPass!' })
  });
  ok('login with OLD password after change -> 401', loginOld.status === 401, loginOld.status);
  const loginNew = await j('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pwEmail, password: 'NewStr0ngPass!' })
  });
  ok('login with NEW password -> 200', loginNew.status === 200 && !!loginNew.d?.token, loginNew.status);
  // logout-others: sign in a third device, then revoke everything but caller.
  const login3 = await j('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: pwEmail, password: 'NewStr0ngPass!' })
  });
  const logoutOthers = await j('/api/auth/logout-others', {
    method: 'POST', headers: { authorization: `Bearer ${loginNew.d?.token}` }
  });
  ok('logout-others -> 200', logoutOthers.status === 200 && logoutOthers.d?.ok === true, logoutOthers.d);
  const meThird = await j('/api/auth/me', { headers: { authorization: `Bearer ${login3.d?.token}` } });
  ok('other device revoked by logout-others', meThird.status === 401, meThird.status);
  const meSelf = await j('/api/auth/me', { headers: { authorization: `Bearer ${loginNew.d?.token}` } });
  ok('caller session survives logout-others', meSelf.status === 200, meSelf.status);
  const noTokPw = await j('/api/auth/password', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ current: 'x', password: 'y' })
  });
  ok('password change without token -> 401', noTokPw.status === 401, noTokPw.status);

  console.log('== printable export /api/export/pdf (v18.38) ==');
  // The export renders the STORED workspace payload server-side: exercise
  // indexes must resolve through the generated EX_EN table, foods through the
  // payload FOODS, and the QR must carry the per-client join code.
  const expCur = await j(`/api/data?code=${ws}`);
  const expData = {
    v: 13, ownerName: 'Export Coach',
    CLIENTS: [{ id: 1, name: 'Ali Export', code: 'ABCD1234', status: 'Active', goal: 'Muscle Gain', freq: '4x / week', dayStreak: 7, pts: 120 }],
    DB: { 1: { workouts: [{ id: 'w1', name: 'Push A', day: 'Monday', dur: '60 min', status: 'assigned', exercises: [{ ex: 0, sets: 4, reps: 8, kg: 80, rest: 120 }] }], sessions: [], stats: { done: 3, missed: 0 }, measures: [] } },
    NPLANS: [{ id: 'n1', name: 'Bulk Plan', client: 'Ali Export', arch: false, train: { kcal: 3000, p: 180, c: 400, f: 85 }, rest: { kcal: 2500, p: 160, c: 300, f: 70 }, days: [{ type: 'train', meals: [{ time: 'Breakfast', name: 'Meal 1', foods: [{ fi: 0, g: 200 }] }] }, { type: 'rest', meals: [] }, { type: 'rest', meals: [] }, { type: 'rest', meals: [] }, { type: 'rest', meals: [] }, { type: 'rest', meals: [] }, { type: 'rest', meals: [] }] }],
    FOODS: [{ n: 'Chicken Breast', kcal: 165 }]
  };
  const expPut = await j(`/api/data?code=${ws}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.d?.token}` },
    body: JSON.stringify({ rev: expCur.d?.rev, data: expData })
  });
  ok('PUT export fixture -> 200', expPut.status === 200, expPut.d);
  const expWeek = await fetch(`${BASE}/api/export/pdf?code=${ws}&client=1&kind=week&lang=fa`);
  const expHtml = await expWeek.text();
  ok('GET /api/export/pdf -> 200 html', expWeek.status === 200 && /text\/html/.test(expWeek.headers.get('content-type') || ''), expWeek.status);
  ok('export page is CoachMint-branded', expHtml.includes('COACH') && expHtml.includes('MINT'), '');
  ok('export renders the FA exercise name', expHtml.includes('پرس سینه هالتر'), '');
  const expWeekEn = await fetch(`${BASE}/api/export/pdf?code=${ws}&client=1&kind=week&lang=en`);
  const expHtmlEn = await expWeekEn.text();
  ok('export resolves exercise index 0 (EN)', expWeekEn.status === 200 && expHtmlEn.includes('Barbell Bench Press'), '');
  ok('export carries the join QR + per-client code', expHtml.includes('<svg') && expHtml.includes(`${ws}-ABCD1234`), '');
  ok('export shows gamification chips', expHtml.includes('⭐') && expHtml.includes('۷'), '');
  const expNut = await fetch(`${BASE}/api/export/pdf?code=${ws}&client=1&kind=nutrition&lang=en`);
  const expNutHtml = await expNut.text();
  ok('export kind=nutrition -> 200 with plan + food', expNut.status === 200 && expNutHtml.includes('Bulk Plan') && expNutHtml.includes('Chicken Breast'), expNut.status);
  const expBad = await fetch(`${BASE}/api/export/pdf?code=nope!`);
  ok('export with invalid code -> 400', expBad.status === 400, expBad.status);
  const expMiss = await fetch(`${BASE}/api/export/pdf?code=ZZZZZZ99`);
  ok('export with unknown code -> 404', expMiss.status === 404, expMiss.status);

  console.log('== strava activity provider & oauth ==');
  const strCfg0 = await j('/api/strava/config');
  ok('GET /api/strava/config -> 200', strCfg0.status === 200 && strCfg0.d?.ok === true, strCfg0.d);
  ok('strava defaults to simulator mode', strCfg0.d?.simulator === true, strCfg0.d);

  const strAuth = await j('/api/strava/auth');
  ok('GET /api/strava/auth -> simulator redirect', strAuth.status === 200 && strAuth.d?.mode === 'simulator' && strAuth.d?.url?.includes('mock_strava_sandbox_token'), strAuth.d);

  const strStat0 = await j('/api/strava/status');
  ok('GET /api/strava/status initially disconnected', strStat0.status === 200 && strStat0.d?.connected === false, strStat0.d);

  const strCb = await fetch(`${BASE}/api/strava/callback?code=mock_strava_sandbox_token`);
  ok('GET /api/strava/callback -> connects athlete', strCb.status === 200, strCb.status);

  const strStat1 = await j('/api/strava/status');
  ok('GET /api/strava/status now connected with athlete profile', strStat1.status === 200 && strStat1.d?.connected === true && strStat1.d?.athleteName === 'Daniel Okoye', strStat1.d);

  const strSync = await j('/api/strava/sync', { method: 'POST' });
  ok('POST /api/strava/sync imports normalized activities', strSync.status === 200 && strSync.d?.ok === true && Array.isArray(strSync.d?.activities) && strSync.d?.count >= 1, strSync.d);
  ok('activity carries CoachMint normalized km/min/elev/rpe/splits', strSync.d?.activities?.[0]?.km > 0 && strSync.d?.activities?.[0]?.min > 0, strSync.d?.activities?.[0]);

  const strDisc = await j('/api/strava/disconnect', { method: 'POST' });
  ok('POST /api/strava/disconnect -> disconnected', strDisc.status === 200 && strDisc.d?.connected === false, strDisc.d);

  const strStat2 = await j('/api/strava/status');
  ok('GET /api/strava/status confirmed disconnected', strStat2.status === 200 && strStat2.d?.connected === false, strStat2.d);

  // multi-athlete strava isolation
  const ath1Cb = await fetch(BASE + '/api/strava/callback?code=mock_strava_sandbox_token&state=101');
  ok('GET /api/strava/callback?state=101 connects Athlete #101', ath1Cb.status === 200, ath1Cb.status);
  const ath1Stat = await j('/api/strava/status?cid=101');
  ok('Athlete #101 is connected', ath1Stat.d?.connected === true && String(ath1Stat.d?.cid) === '101', ath1Stat.d);

  const ath2Stat0 = await j('/api/strava/status?cid=102');
  ok('Athlete #102 is initially disconnected', ath2Stat0.d?.connected === false, ath2Stat0.d);

  const ath2Cb = await fetch(BASE + '/api/strava/callback?code=mock_strava_sandbox_token&state=102');
  ok('GET /api/strava/callback?state=102 connects Athlete #102', ath2Cb.status === 200, ath2Cb.status);
  const ath2Stat1 = await j('/api/strava/status?cid=102');
  ok('Athlete #102 is now connected independently', ath2Stat1.d?.connected === true && String(ath2Stat1.d?.cid) === '102', ath2Stat1.d);

  const ath1Sync = await j('/api/strava/sync', { method: 'POST', body: JSON.stringify({ cid: 101 }) });
  ok('Athlete #101 sync returns activities with cid=101', ath1Sync.d?.ok === true && ath1Sync.d?.activities?.[0]?.cid === 101, ath1Sync.d);

  const ath1Disc = await j('/api/strava/disconnect', { method: 'POST', body: JSON.stringify({ cid: 101 }) });
  ok('Athlete #101 disconnected', ath1Disc.d?.connected === false, ath1Disc.d);

  const ath2Stat2 = await j('/api/strava/status?cid=102');
  ok('Athlete #102 remains connected after Athlete #101 disconnect', ath2Stat2.d?.connected === true, ath2Stat2.d);
  await j('/api/strava/disconnect', { method: 'POST', body: JSON.stringify({ cid: 102 }) });

  /* v18.19 — REGRESSION GUARD: /api/strava/* existed in server.mjs only.
     The Vercel adapter (api/[...path].mjs) never imported the handler, so in
     production every Strava call 404'd while the local suite stayed green
     (the client swallows the error). Every handler MUST be reachable through
     both entry points, and every endpoint app.js/shop calls must exist.
     Static check: no server, no network — pure source comparison. */
  console.log('== routing parity: server.mjs <-> Vercel adapter ==');
  const adapterSrc = readFileSync(new URL('../api/[...path].mjs', import.meta.url), 'utf8');
  const serverSrc = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  for (const [label, src] of [['adapter', adapterSrc], ['server', serverSrc]]) {
    for (const ns of ['auth', 'billing', 'admin', 'support', 'data', 'ai', 'push', 'export', 'media', 'chat', 'health', 'strava', 'checkout', 'account', 'org']) {
      /* Literal substring match: no regex escaping to get wrong. */
      ok(`${label} routes ${ns}`, src.includes(ns), ns);
    }
  }
  ok('adapter imports the strava handler file', /from '\.\.\/backend\/handlers\/strava\.mjs'/.test(adapterSrc), 'import');
  ok('adapter dispatches /api/strava/*', /inner\.startsWith\('strava\/'\)/.test(adapterSrc), 'dispatch');
  ok('adapter imports the org handler file', /from '\.\.\/backend\/handlers\/org\.mjs'/.test(adapterSrc), 'import');
  ok('adapter dispatches /api/org/*', /inner\.startsWith\('org\/'\)/.test(adapterSrc), 'dispatch');
  ok('adapter imports the admin handler file', /from '\.\.\/backend\/handlers\/admin\.mjs'/.test(adapterSrc), 'import');
  ok('adapter dispatches /api/admin/*', /inner\.startsWith\('admin\/'\)/.test(adapterSrc), 'dispatch');
  ok('adapter imports the support handler file', /from '\.\.\/backend\/handlers\/support\.mjs'/.test(adapterSrc), 'import');
  ok('adapter dispatches /api/support/*', /inner\.startsWith\('support\/'\)/.test(adapterSrc), 'dispatch');
  /* Every handler lives under backend/ (the adapter's includeFiles bundle). */
  ok('all imported handlers live under backend/handlers/', !/from '\.\.\/(?!backend\/handlers\/)[^']+\.mjs'/.test(adapterSrc), 'outside backend/');

  /* No client-broken endpoint: every /api/... path app.js or the shop pages
     fetch must be one the server + adapter actually dispatch. */
  const KNOWN = ['/api/auth/', '/api/billing/', '/api/admin/', '/api/support/', '/api/data', '/api/ai/', '/api/push/',
    '/api/export/', '/api/media', '/api/chat/', '/api/health', '/api/strava/', '/api/org/',
    '/shop/api/checkout', '/shop/api/account/'];
  for (const f of ['../client/app.js', '../admin.html', '../support.html', '../shop/support-widget.js', '../shop/account.html', '../shop/checkout.html']) {
    let src = '';
    try { src = readFileSync(new URL(f, import.meta.url), 'utf8'); } catch { continue; }
    const missing = new Set();
    for (const m of src.matchAll(/['`"](\/(?:api|shop\/api)\/[A-Za-z0-9_\-/]*)/g)) {
      const p = m[1];
      if (!KNOWN.some((k) => p === k || p.startsWith(k))) missing.add(p);
    }
    ok(`every endpoint fetched by ${f} is routed`, missing.size === 0, [...missing]);
  }

  console.log('== static exposure (regression: secrets were downloadable) ==');
  // The exact-case list below once passed while GET /.ENV returned the whole
  // .env: a case-INSENSITIVE filesystem (Windows/macOS) folds the name AFTER
  // the deny-list matched. Every entry is now duplicated in another case.
  for (const p of ['/data/prod-secrets.txt', '/data/prod-admin-pass.txt', '/data/kv-prod.json',
                   '/backend/lib/db.mjs', '/scripts/create-admin.mjs', '/data/sqlite.db',
                   '/server.mjs', '/package.json', '/vercel.json', '/.env', '/DEPLOY.md', '/SELFHOST.md',
                   '/.kilo/worktrees/deep-lark/data/prod-secrets.txt',
                   '/.kilo/worktrees/deep-lark/data/prod-admin-pass.txt',
                   '/.kilo/worktrees/deep-lark/db/schema.sql',
                   '/.kilo/worktrees/deep-lark/data/kv-prod.json',
                   // case-variant bypasses (were 200 with the real bytes)
                   '/.ENV', '/.Env', '/.env.', '/DATA/sqlite.db', '/Data/prod-secrets.txt',
                   '/BACKEND/lib/db.mjs', '/Scripts/create-admin.mjs', '/.Git/config',
                   // api/ and design/ were simply missing from the deny-list
                   '/api/%5B...path%5D.mjs', '/design/coach-roster.html', '/skills-lock.json']) {
    const r = await fetch(BASE + p);
    ok(`blocked ${p} -> 404`, r.status === 404, r.status);
  }
  const shell = await fetch(`${BASE}/`);
  ok('GET / -> 200 shop landing', shell.status === 200, shell.status);
  ok('GET / has no-cache header', /no-cache|max-age=0/.test(shell.headers.get('cache-control') || ''), shell.headers.get('cache-control'));
  ok('GET / has a CSP header', !!shell.headers.get('content-security-policy'));
  const appShell = await fetch(`${BASE}/app`);
  ok('GET /app -> 200 app shell', appShell.status === 200, appShell.status);
  const adminShell = await fetch(`${BASE}/admin`);
  ok('GET /admin -> 200 command center', adminShell.status === 200, adminShell.status);
  ok('GET /admin has CSP header', !!adminShell.headers.get('content-security-policy'));

  console.log('== admin command center API ==');
  const admUnauth = await j('/api/admin/dashboard');
  ok('GET /api/admin/dashboard (no token) -> 401', admUnauth.status === 401, admUnauth.status);
  const admNonAdmin = await j('/api/admin/dashboard', { headers: { authorization: `Bearer ${shopSignup.d?.token}` } });
  ok('GET /api/admin/dashboard (non-admin) -> 403', admNonAdmin.status === 403, admNonAdmin.status);
  const admSignup = await j('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
    body: JSON.stringify({ email: 'cmd-admin@example.com', password: 'admin-password-1234', name: 'Command Admin' })
  });
  ok('signup admin test user -> 200', admSignup.status === 200 && admSignup.d?.coach?.role === 'admin', admSignup);
  const admTok = admSignup.d?.token || '';
  const admDash = await j('/api/admin/dashboard', { headers: { authorization: `Bearer ${admTok}` } });
  ok('GET /api/admin/dashboard (admin) -> 200 with kpis', admDash.status === 200 && admDash.d?.kpis?.totalCoaches >= 1, admDash.d);
  const admGrant = await j('/api/admin/grant', {
    method: 'POST',
    headers: { authorization: `Bearer ${admTok}` },
    body: JSON.stringify({ email: 'cmd-admin@example.com', planId: 'elite', days: 90, reason: 'QA test' })
  });
  ok('POST /api/admin/grant (elite 90d) -> 200', admGrant.status === 200 && admGrant.d?.coach?.plan === 'elite', admGrant.d);
  const admBatch = await j('/api/admin/coupons', {
    method: 'POST',
    headers: { authorization: `Bearer ${admTok}` },
    body: JSON.stringify({ planId: 'gym_studio', durationDays: 180, count: 3, maxUses: 2 })
  });
  ok('POST /api/admin/coupons (batch 3) -> 200', admBatch.status === 200 && admBatch.d?.coupons?.length === 3, admBatch.d);
  const firstCp = admBatch.d?.coupons?.[0]?.code;
  const admToggle = await j('/api/admin/coupon-toggle', {
    method: 'POST',
    headers: { authorization: `Bearer ${admTok}` },
    body: JSON.stringify({ code: firstCp, isActive: false })
  });
  ok('POST /api/admin/coupon-toggle -> disables coupon', admToggle.status === 200 && admToggle.d?.coupon?.isActive === false, admToggle.d);
  const admAnn = await j('/api/admin/announcement', {
    method: 'POST',
    headers: { authorization: `Bearer ${admTok}` },
    body: JSON.stringify({ enabled: true, tone: 'promo', title: 'QA Banner', message: 'All systems nominal' })
  });
  ok('POST /api/admin/announcement -> 200', admAnn.status === 200 && admAnn.d?.announcement?.enabled === true, admAnn.d);
  const billMeAnn = await j('/api/billing/me', { headers: { authorization: `Bearer ${shopSignup.d?.token}` } });
  ok('GET /api/billing/me surfaces enabled platform announcement', billMeAnn.status === 200 && billMeAnn.d?.announcement?.title === 'QA Banner', billMeAnn.d);
  const admCreateCoach = await j('/api/admin/create-coach', {
    method: 'POST',
    headers: { authorization: `Bearer ${admTok}` },
    body: JSON.stringify({ email: 'vip-studio@example.com', name: 'VIP Studio', password: 'vip-password-1234', planId: 'gym_studio', days: 60, gymName: 'VIP Studio HQ' })
  });
  ok('POST /api/admin/create-coach -> provisions coach + org', admCreateCoach.status === 200 && admCreateCoach.d?.coach?.plan === 'gym_studio', admCreateCoach.d);
  const admNote = await j('/api/admin/coach-note', {
    method: 'POST',
    headers: { authorization: `Bearer ${admTok}` },
    body: JSON.stringify({ email: 'vip-studio@example.com', note: 'Priority VIP onboarding' })
  });
  ok('POST /api/admin/coach-note -> 200', admNote.status === 200 && admNote.d?.adminNote === 'Priority VIP onboarding', admNote.d);
  const manReq = await j('/api/billing/request', {
    method: 'POST',
    headers: { authorization: `Bearer ${shopSignup.d?.token}` },
    body: JSON.stringify({ planId: 'professional' })
  });
  ok('POST /api/billing/request -> creates pending request', manReq.status === 200 && manReq.d?.payment?.status === 'pending', manReq.d);
  const manApprove = await j('/api/admin/payment-resolve', {
    method: 'POST',
    headers: { authorization: `Bearer ${admTok}` },
    body: JSON.stringify({ id: manReq.d?.payment?.id, action: 'approve', days: 30 })
  });
  ok('POST /api/admin/payment-resolve -> approves & activates plan', manApprove.status === 200 && manApprove.d?.payment?.status === 'approved', manApprove.d);
  const admAudit = await j('/api/admin/audit', { headers: { authorization: `Bearer ${admTok}` } });
  ok('GET /api/admin/audit -> records actions', admAudit.status === 200 && admAudit.d?.audit?.length >= 6, admAudit.d);

  console.log('== support AI, tickets & multi-agent RBAC ==');
  const supPage = await fetch(`${BASE}/support`);
  ok('GET /support -> 200 support center', supPage.status === 200, supPage.status);
  ok('GET /support has CSP header', !!supPage.headers.get('content-security-policy'));
  const supAsk = await j('/api/support/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Which Solo Coach plan supports 50+ clients?', lang: 'en' })
  });
  ok('POST /api/support/ask -> returns grounded KB/AI answer', supAsk.status === 200 && supAsk.d?.ok === true && /Elite|24/i.test(supAsk.d?.answer || ''), supAsk.d);
  const supGuestTk = await j('/api/support/ticket', {
    method: 'POST',
    body: JSON.stringify({ name: 'Visitor', email: 'visitor@gym.io', subject: 'Payment code question', message: 'Where do I enter my code?', origin: 'shop' })
  });
  ok('POST /api/support/ticket (guest) -> creates SUP ticket + token', supGuestTk.status === 200 && /^SUP-\d+/.test(supGuestTk.d?.ticket?.code || '') && !!supGuestTk.d?.trackingToken, supGuestTk.d);
  const supGuestTrack = await j(`/api/support/my-tickets?code=${encodeURIComponent(supGuestTk.d?.ticket?.code)}&token=${encodeURIComponent(supGuestTk.d?.trackingToken)}`);
  ok('GET /api/support/my-tickets (guest code+token) -> 200', supGuestTrack.status === 200 && supGuestTrack.d?.tickets?.[0]?.code === supGuestTk.d?.ticket?.code, supGuestTrack.d);
  const supCoach403 = await j('/api/support/staff/tickets', { headers: { authorization: `Bearer ${shopSignup.d?.token}` } });
  ok('GET /api/support/staff/tickets (regular coach) -> 403', supCoach403.status === 403, supCoach403.status);
  const supAgentCreate = await j('/api/admin/create-coach', {
    method: 'POST',
    headers: { authorization: `Bearer ${admTok}` },
    body: JSON.stringify({ email: 'agent1@formadock.dev', name: 'Agent Hana', password: 'agent-password-1234', role: 'support', planId: 'trial' })
  });
  ok('POST /api/admin/create-coach (role=support) -> 200', supAgentCreate.status === 200, supAgentCreate.d);
  const supAgentLogin = await j('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'agent1@formadock.dev', password: 'agent-password-1234' })
  });
  const agentTok = supAgentLogin.d?.token || '';
  ok('support employee login -> role=support', supAgentLogin.status === 200 && supAgentLogin.d?.coach?.role === 'support', supAgentLogin.d);
  const agentAdmin403 = await j('/api/admin/dashboard', { headers: { authorization: `Bearer ${agentTok}` } });
  ok('support employee CANNOT access /api/admin/dashboard -> 403', agentAdmin403.status === 403, agentAdmin403.status);
  const agentQueue = await j('/api/support/staff/tickets', { headers: { authorization: `Bearer ${agentTok}` } });
  ok('support employee CAN access /api/support/staff/tickets -> 200', agentQueue.status === 200 && agentQueue.d?.tickets?.length >= 1, agentQueue.d);
  const tkId = supGuestTk.d?.ticket?.id;
  await j('/api/support/staff/reply', {
    method: 'POST',
    headers: { authorization: `Bearer ${agentTok}` },
    body: JSON.stringify({ id: tkId, message: 'Internal check: visitor checkout ok', internal: true })
  });
  const agentPubRep = await j('/api/support/staff/reply', {
    method: 'POST',
    headers: { authorization: `Bearer ${agentTok}` },
    body: JSON.stringify({ id: tkId, message: 'Go to Settings -> Account -> Redeem', internal: false })
  });
  ok('support employee public reply -> sets waiting_user', agentPubRep.status === 200 && agentPubRep.d?.ticket?.status === 'waiting_user', agentPubRep.d);
  const guestViewAfter = await j(`/api/support/my-tickets?code=${encodeURIComponent(supGuestTk.d?.ticket?.code)}&token=${encodeURIComponent(supGuestTk.d?.trackingToken)}`);
  const gMsgs = guestViewAfter.d?.tickets?.[0]?.messages || [];
  ok('customer sees public reply & NEVER sees internal note', gMsgs.some((m) => m.body.includes('Redeem')) && !gMsgs.some((m) => m.body.includes('Internal check')), gMsgs);

  console.log('== Iran Wallet, Seat Packs & Client 30d Pass ==');
  const irCoach = await j('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'IR Coach', email: `ircoach_${Date.now()}@example.com`, password: 'Str0ngPass!1' })
  });
  ok('IR coach signup -> 200', irCoach.status === 200 && !!irCoach.d?.token, irCoach.d);
  const irTok = irCoach.d?.token;
  const irWs = irCoach.d?.workspace?.code;
  const irPut = await j(`/api/data?code=${irWs}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${irTok}` },
    body: JSON.stringify({ rev: 0, data: { v: 13, CLIENTS: [{ id: 101, name: 'Ali IR', status: 'Active', passExpiresAt: Date.now() + 999 * 86400000 }] } })
  });
  ok('PUT /api/data with forged passExpiresAt -> 200', irPut.status === 200, irPut.d);
  const irGet1 = await j(`/api/data?code=${irWs}`, { headers: { authorization: `Bearer ${irTok}` } });
  ok('Anti-tampering stripped forged passExpiresAt on PUT', !irGet1.d?.data?.CLIENTS?.[0]?.passExpiresAt, irGet1.d?.data?.CLIENTS?.[0]);

  const noBalAct = await j('/api/billing/client-activate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${irTok}` },
    body: JSON.stringify({ clientId: 101, method: 'auto' })
  });
  ok('client-activate with empty wallet/credits -> 402 insufficient-balance', noBalAct.status === 402 && noBalAct.d?.error === 'insufficient-balance', noBalAct.d);

  const topupRes = await j('/api/billing/wallet-topup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${irTok}` },
    body: JSON.stringify({ kind: 'topup', amountToman: 500000 })
  });
  ok('wallet-topup 500k Toman -> 200', topupRes.status === 200 && topupRes.d?.wallet?.balanceToman === 500000, topupRes.d);

  const packRes = await j('/api/billing/wallet-topup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${irTok}` },
    body: JSON.stringify({ kind: 'pack', itemId: 'pack_5' })
  });
  ok('wallet-topup pack_5 -> 200 & +5 seatCredits', packRes.status === 200 && packRes.d?.wallet?.seatCredits === 5, packRes.d);

  const passRes = await j('/api/billing/wallet-topup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${irTok}` },
    body: JSON.stringify({ kind: 'pass', itemId: 'pass_3m' })
  });
  ok('wallet-topup pass_3m -> 200 & plan=pass_3m', passRes.status === 200 && passRes.d?.billing?.plan === 'pass_3m', passRes.d);

  const actCredit = await j('/api/billing/client-activate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${irTok}` },
    body: JSON.stringify({ clientId: 101, method: 'credit' })
  });
  ok('client-activate via credit -> 200 & 4 credits left', actCredit.status === 200 && actCredit.d?.wallet?.seatCredits === 4 && actCredit.d?.client?.passExpiresAt > Date.now(), actCredit.d);

  const actWallet = await j('/api/billing/client-activate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${irTok}` },
    body: JSON.stringify({ clientId: 101, method: 'wallet' })
  });
  ok('client-activate via wallet -> 200 & 300k Toman left', actWallet.status === 200 && actWallet.d?.wallet?.balanceToman === 300000, actWallet.d);

  const sw = await fetch(`${BASE}/sw.js`);
  ok('GET /sw.js -> 200', sw.status === 200, sw.status);
} catch (e) {
  fail++;
  console.error('FAIL: harness error —', e.message);
} finally {
  child.kill();
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
}

console.log(`ROUTES: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
