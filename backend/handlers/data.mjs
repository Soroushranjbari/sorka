// CoachMint — Phase 1 Workspace Data API (tenant-isolated).
//   GET /api/data?code=XXXX            -> {ok, rev, data|null, exists, owned, mine, legacy?}
//   PUT /api/data?code=XXXX {rev,data} -> {ok, rev, mine}
// Auth OPTIONAL (Bearer coach-token): students sync by code alone, but only
// for workspaces that already exist; anonymous creation is rejected (403).
// A coach token auto-binds an anonymous workspace on first authenticated
// write; a different coach can never write a foreign workspace (403).
import {
  store, legacyBlobs, j, normCode, bearerOf, sessionOf, accountById,
  ownerOf, accessOf, CODE_RE, newId, getOrgByCoach
} from '../lib/saas.mjs';
import { planOf, countSeats } from '../lib/billing.mjs';
import { readJsonCapped, tooLarge, badJson, secure, withLock, rateLimit, ipOf, tooMany } from '../lib/guard.mjs';
import { kvDown } from '../lib/db.mjs';
import { pushToAccount, pushEnabled } from './push.mjs';

/* v18.22 — push the OWNER when a student device adds client→coach messages
   (plain messages, check-ins, form checks). Cheap diff: compare the incoming
   MSGS ids against the stored payload's; every unseen id from a 'client'
   author is one notification (batched into a single push per PUT). */
function clientMsgDiff(oldData, newData) {
  try {
    const oldIds = new Set(((oldData && Array.isArray(oldData.MSGS)) ? oldData.MSGS : []).map((m) => String(m && m.id)));
    const msgs = (newData && Array.isArray(newData.MSGS)) ? newData.MSGS : [];
    const fresh = msgs.filter((m) => m && m.from === 'client' && !oldIds.has(String(m.id)));
    if (!fresh.length) return null;
    const last = fresh[fresh.length - 1];
    const checkin = fresh.some((m) => m.type === 'checkin');
    /* v18.56 — an intake (health questionnaire) submission gets its own title:
       it is a MEDICAL-deliverable, not just another chat message. */
    const intake = fresh.some((m) => m.type === 'intake');
    return {
      title: intake ? '📋 Intake form submitted' : (checkin ? '📋 New check-in' : '💬 New message'),
      body: `${last.client}: ${String(last.body || '').slice(0, 80)}`,
      tag: 'msg', url: '/?view=messages'
    };
  } catch { return null; }
}

/* v18.48 — a student device just LOGGED FOOD: one real-time push to the owner
   (fire-and-forget). Water entries are skipped — hydration is not alert-worthy. */
function nLogDiff(oldData, newData) {
  try {
    const oldIds = new Set(((oldData && Array.isArray(oldData.NLOGS)) ? oldData.NLOGS : []).map((l) => String(l && l.id)));
    const logs = (newData && Array.isArray(newData.NLOGS)) ? newData.NLOGS : [];
    const fresh = logs.filter((l) => l && l.client && l.type !== 'water' && !oldIds.has(String(l.id)));
    if (!fresh.length) return null;
    const last = fresh[fresh.length - 1];
    return {
      title: '🥗 New food log',
      body: `${last.client}: ${last.meal || 'Meal'} · ~${last.kcal || 0} kcal · P${last.p || 0}g`.slice(0, 80),
      tag: 'nlog', url: '/?view=nutrition'
    };
  } catch { return null; }
}

/* Workspace payload cap (default 5 MB — hundreds of clients with workouts,
   notes and measurements fit comfortably). Override with DATA_MAX_BYTES. */
const DATA_MAX_BYTES = Number(process.env.DATA_MAX_BYTES) || 5_000_000;

/* Minimal payload shape validation. The workspace blob is stored verbatim and
   countSeats() reads data.CLIENTS — a malformed payload (CLIENTS:"x") used to
   silently count 0 seats and BYPASS the plan quota. Array-typed fields must be
   arrays, DB must be a plain object, and every client needs an id (the whole
   merge/tenant model keys on it). */
const ARRAY_FIELDS = ['CLIENTS', 'EVENTS', 'MSGS', 'NOTES', 'TEMPLATES', 'FILES', 'BUILDER',
  'NPLANS', 'MTPL', 'PTPL', 'NHIST', 'ACTIVITY', 'NOTIFS', 'FOODS', 'PACKS', 'MSGTPL', 'CEXS', 'FORMS', 'CHALLENGES',
  'NLOGS', 'NCHAT', 'NINS', 'NRULES'];
function validatePayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'bad-payload';
  for (const k of ARRAY_FIELDS) {
    if (data[k] !== undefined && !Array.isArray(data[k])) return 'bad-payload';
  }
  if (data.DB !== undefined && (typeof data.DB !== 'object' || data.DB === null || Array.isArray(data.DB))) return 'bad-payload';
  if (Array.isArray(data.CLIENTS) && data.CLIENTS.some((c) => !c || typeof c !== 'object' || c.id == null)) return 'bad-payload';
  return null;
}

/* The workspace OWNER's account — quota/subscription are properties of the
   workspace's owner, not of whoever happens to hold a Bearer token (students
   sync anonymously by design). */
async function ownerAccount(st, ws) {
  if (!ws || !ws.owner) return null;
  const id = String(ws.owner).replace(/^coach:/, '');
  try {
    const ptr = await st.get(`acct-by-id:${id}`, { type: 'json' });
    if (ptr && ptr.email) return await st.get(`acct:${ptr.email}`, { type: 'json' });
  } catch {}
  return null;
}

const legacyStore = () => legacyBlobs();

async function resolveWs(st, code) {
  try {
    const ptr = await st.get(`ws-by-code:${code}`, { type: 'json' });
    if (ptr && ptr.wid) {
      const ws = await st.get(`ws:${ptr.wid}`, { type: 'json' });
      if (ws) return { ws };
    }
  } catch {}
  try {
    const leg = await legacyStore().get(code, { type: 'json' });
    if (leg) return { ws: null, legacy: leg };
  } catch {}
  return { ws: null, legacy: null };
}

async function coachOf(st, req) {
  try {
    const s = await sessionOf(st, bearerOf(req));
    if (!s) return null;
    return (await accountById(st, s.coachId)) || null;
  } catch { return null }
}

async function metaOf(st, ws) {
  try { return (await st.get(`ws-meta:${ws.id}`, { type: 'json' })) || null; }
  catch { return null }
}

/* v18.104 — O(1) polling.
   The `?rev=` fast path below used to read `ws-meta:<id>`, which holds
   {rev, DATA} — so every 7-second poll JSON.parse'd the ENTIRE workspace
   (127 KB in the demo, up to DATA_MAX_BYTES = 5 MB). The REPLY was small; the
   READ was not, and on SQLite better-sqlite3 runs that parse synchronously on
   the Node event loop. A tiny sibling key now carries just the revision, so a
   poll that finds no change never touches the payload at all: O(payload) -> O(1).
   The full blob is read only when the client is genuinely behind, and `ws-rev`
   is backfilled from `ws-meta` on that path — so workspaces written before this
   change self-heal after one such read. The wire protocol is unchanged, so no
   client edit is needed. */
const revKeyOf = (wsId) => `ws-rev:${wsId}`;
async function revOf(st, key) {
  try {
    const r = await st.get(key, { type: 'json' });
    return r && r.rev != null ? (+r.rev || 0) : null;
  } catch { return null; }
}
async function setRev(st, key, rev) {
  /* Best effort: if this write fails, polling still works — it just costs a
     parse again until the key is written successfully. */
  try { await st.setJSON(key, { rev }); } catch {}
}

async function handleGet(st, req, code) {
  const { ws, legacy } = await resolveWs(st, code);
  if (!ws && !legacy) {
    return j(200, { ok: true, rev: 0, data: null, exists: false, owned: false, mine: false });
  }
  /* Cheap poll: ?rev=N returns {unchanged:true} (no payload) when the caller
     already has the current revision. */
  const want = Number(new URL(req.url).searchParams.get('rev')) || 0;
  if (ws) {
    const rkey = revKeyOf(ws.id);
    let rev = await revOf(st, rkey);
    let m = null;
    if (rev == null) {
      /* cold path: written before v18.104 (or a direct ws-meta write) — pay the
         parse once, backfill the tiny key, and every later poll is O(1). */
      m = await metaOf(st, ws);
      rev = (m && m.rev) || 0;
      await setRev(st, rkey, rev);
    }
    if (want && rev === want) return j(200, { ok: true, rev, unchanged: true });
    if (!m) m = await metaOf(st, ws); // genuinely behind (or first load) — full read
    const coach = await coachOf(st, req);
    let isOrgMember = false;
    if (coach && ws.owner && ws.owner !== ownerOf(coach)) {
      const ownerCoachId = String(ws.owner).replace(/^coach:/, '');
      const orgData = await getOrgByCoach(st, coach.id, coach.email);
      if (orgData && orgData.org && (orgData.org.ownerCoachId === ownerCoachId || (orgData.org.staff || []).some((s) => s.coachId === ownerCoachId))) {
        isOrgMember = true;
      }
    }
    return j(200, {
      ok: true, rev: (m && m.rev) || rev, data: (m && m.data) || null,
      exists: true, owned: !!ws.owner,
      mine: !!(coach && ws.owner && (ws.owner === ownerOf(coach) || isOrgMember))
    });
  }
  if (want && (legacy.rev || 0) === want) return j(200, { ok: true, rev: legacy.rev || 0, unchanged: true });
  return j(200, { ok: true, rev: legacy.rev || 0, data: legacy.data || null, exists: true, owned: false, mine: false, legacy: true });
}

async function handlePut(st, req, code) {
  // Serialize all writes per workspace code. The rev comparison below is
  // optimistic concurrency — two concurrent PUTs carrying the same rev must
  // not BOTH pass the check (lost update), and two racing "create" paths
  // must not both build a workspace for one code. The per-code lock gives
  // both guarantees within an instance (multi-instance deployments still
  // rely on the KV store's last-write-wins semantics).
  return withLock(`data:${code}`, () => handlePutLocked(st, req, code));
}

async function handlePutLocked(st, req, code) {
  const { data: body, tooLarge: big, bad } = await readJsonCapped(req, DATA_MAX_BYTES);
  if (big) return tooLarge(DATA_MAX_BYTES);
  if (bad) return badJson();
  const data = body && body.data;
  if (!data || typeof data !== 'object') return j(400, { ok: false, error: 'missing data' });
  const shapeErr = validatePayload(data);
  if (shapeErr) return j(400, { ok: false, error: shapeErr });
  const want = Number(body.rev) || 0;
  const coach = await coachOf(st, req);
  const now = Date.now();
  const found = await resolveWs(st, code);
  let ws = found.ws || null;
  const legacy = found.legacy || null;

  // Case 1: brand-new code — only an authenticated coach may create it.
  if (!ws && !legacy) {
    if (!coach) return j(403, { ok: false, error: 'not-claimed' });
    ws = { id: newId('ws'), owner: ownerOf(coach), code, plan: coach.plan || 'trial',
      status: 'trial', createdAt: now, claimedAt: now };
    await st.setJSON(`ws:${ws.id}`, ws);
    await st.setJSON(`ws-by-code:${code}`, { wid: ws.id });
    if (!coach.workspaceId) {
      coach.workspaceId = ws.id;
      await st.setJSON(`acct:${coach.email}`, coach);
    }
    await st.setJSON(`ws-meta:${ws.id}`, { rev: now, data, owner: ws.owner, code, updatedAt: now });
    await setRev(st, revKeyOf(ws.id), now); /* v18.104 — keep the O(1) poll key fresh */
    return j(200, { ok: true, rev: now, mine: true });
  }

  // Case 2: managed workspace (code pointer exists).
  if (ws) {
    let isOrgMember = false;
    if (ws.owner && coach && ws.owner !== ownerOf(coach)) {
      const ownerCoachId = String(ws.owner).replace(/^coach:/, '');
      const orgData = await getOrgByCoach(st, coach.id, coach.email);
      if (orgData && orgData.org && (orgData.org.ownerCoachId === ownerCoachId || (orgData.org.staff || []).some((s) => s.coachId === ownerCoachId))) {
        isOrgMember = true;
      } else {
        return j(403, { ok: false, error: 'foreign' });
      }
    }
    // Phase-2 server quota — enforced against the WORKSPACE OWNER's plan for
    // EVERY writer. It used to run only for authenticated PUTs, so a student
    // device holding just the code could push a payload past the plan cap
    // (or keep growing a suspended coach's workspace). Shrinking is always
    // allowed: an expired/suspended coach can still archive clients.
    const ownerAcc = await ownerAccount(st, ws);
    if (ownerAcc) {
      const access = accessOf(ownerAcc);
      const incoming = countSeats(data);
      const current = await metaOf(st, ws).then((m) => countSeats(m && m.data));
      if (access.status === 'expired' || access.status === 'suspended') {
        if (incoming >= current) {
          return j(402, { ok: false, error: access.status === 'suspended' ? 'sub-suspended' : 'sub-expired' });
        }
      }
      const plan = planOf(ownerAcc);
      if (incoming > plan.maxClients && incoming >= current) {
        return j(402, { ok: false, error: 'quota-exceeded', max: plan.maxClients, used: incoming });
      }
    }
    const cur = await metaOf(st, ws);
    const curRev = (cur && cur.rev) || 0;
    if (want !== curRev) return j(409, { ok: false, rev: curRev });
    // Preserve server-authoritative client 30-day pass fields so clients/coaches
    // cannot forge passExpiresAt via PUT /api/data.
    if (Array.isArray(data.CLIENTS)) {
      const prevMap = new Map();
      if (cur && cur.data && Array.isArray(cur.data.CLIENTS)) {
        for (const pc of cur.data.CLIENTS) {
          if (pc && pc.id != null) prevMap.set(String(pc.id), pc);
        }
      }
      for (const nc of data.CLIENTS) {
        if (!nc || nc.id == null) continue;
        const prev = prevMap.get(String(nc.id));
        if (prev && prev.passExpiresAt != null) {
          nc.passExpiresAt = prev.passExpiresAt;
          nc.passStatus = prev.passStatus || 'active';
        } else {
          delete nc.passExpiresAt;
          delete nc.passStatus;
        }
      }
    }
    if (coach && !ws.owner) {
      ws.owner = ownerOf(coach);
      ws.claimedAt = now;
      await st.setJSON(`ws:${ws.id}`, ws);
      if (!coach.workspaceId) {
        coach.workspaceId = ws.id;
        await st.setJSON(`acct:${coach.email}`, coach);
      }
    }
    const rev = Date.now();
    await st.setJSON(`ws-meta:${ws.id}`, { rev, data, owner: ws.owner || null, code, updatedAt: rev });
    await setRev(st, revKeyOf(ws.id), rev); /* v18.104 */
    /* v18.22 — a student device just wrote client→coach messages: notify the
       owner's devices (fire-and-forget; never blocks or fails the PUT). */
    if (!coach && ws.owner && pushEnabled()) {
      const note = clientMsgDiff(cur && cur.data, data) || nLogDiff(cur && cur.data, data);
      if (note) {
        const ownerId = String(ws.owner).replace(/^coach:/, '');
        pushToAccount(st, ownerId, note).catch(() => {});
      }
    }
    return j(200, { ok: true, rev, mine: !!(coach && ws.owner && (ws.owner === ownerOf(coach) || isOrgMember)) });
  }

  // Case 3: legacy-only blob (pre-Phase-1 code, never claimed).
  if (coach) {
    ws = { id: newId('ws'), owner: ownerOf(coach), code, plan: coach.plan || 'trial',
      status: 'trial', createdAt: now, claimedAt: now };
    await st.setJSON(`ws:${ws.id}`, ws);
    await st.setJSON(`ws-by-code:${code}`, { wid: ws.id });
    if (!coach.workspaceId) {
      coach.workspaceId = ws.id;
      await st.setJSON(`acct:${coach.email}`, coach);
    }
    const rev = Date.now();
    await st.setJSON(`ws-meta:${ws.id}`, { rev, data, owner: ws.owner, code, updatedAt: rev });
    await setRev(st, revKeyOf(ws.id), rev); /* v18.104 */
    return j(200, { ok: true, rev, mine: true, imported: true });
  }
  // Anonymous student sync to a legacy code (backward compatible).
  const curRev = (legacy && legacy.rev) || 0;
  if (want !== curRev) return j(409, { ok: false, rev: curRev });
  const rev = Date.now();
  await legacyStore().setJSON(code, { rev, data });
  return j(200, { ok: true, rev });
}

export default async (req) => {
  const st = store();
  const url = new URL(req.url);
  const code = normCode(url.searchParams.get('code'));
  if (!CODE_RE.test(code)) return secure(j(400, { ok: false, error: 'bad code' }));
  /* v18.107 — the KV circuit is open (bad DATABASE_URL): say so instead of
     handing back {rev:0, exists:false}, which a client would read as "your
     workspace vanished". cloudFetch returns null on !r.ok and cloudPull bails
     without touching state, so a DB outage never corrupts local data. */
  if (kvDown()) return secure(j(503, { ok: false, error: 'storage-unavailable' }));
  /* v18.107 — /api/data was the ONE endpoint with no rate limit, yet it is the
     hot path every device hits every 7 s. Caps are deliberately generous so a
     shared NAT (gym/school) never trips them: a client polls ~9×/min and pushes
     only after an edit, so 600 GET/min ≈ 70 devices, and 300 PUT/min is ~4× the
     900 ms debounce. They still stop a flood that would parse megabytes/second. */
  const lim = rateLimit(`${req.method === 'PUT' ? 'data-put' : 'data-get'}:${ipOf(req)}`,
    req.method === 'PUT' ? 300 : 600, 60_000);
  if (!lim.ok) return tooMany(lim.retryAfter);
  if (req.method === 'GET') return secure(await handleGet(st, req, code));
  if (req.method === 'PUT') return secure(await handlePut(st, req, code));
  return secure(j(405, { ok: false, error: 'method not allowed' }));
};

export const config = { path: '/api/data' };
