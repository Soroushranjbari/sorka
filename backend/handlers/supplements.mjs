// FormaDock — Supplement Studio Backend API Handler
// Portable Request -> Response handler across Node, Vercel, and Cloudflare Workers.
// Enforces server-side RBAC, multi-tenant isolation, input validation, audit logging,
// and transactional integrity across SQLite, PostgreSQL, and D1.
import { timingSafeEqual } from 'node:crypto';
import {
  store, j, normCode, bearerOf, sessionOf, accountById,
  ownerOf, accessOf, CODE_RE, newId, getOrgByCoach
} from '../lib/saas.mjs';
import { sqlClient, kvDown } from '../lib/db.mjs';
import { ensureSupplementSchema } from '../lib/supplements-db.mjs';
import {
  TIMING_OPTIONS, PLAN_STATUSES, LOG_STATUSES, ALLOWED_TRANSITIONS,
  safeJsonParse, validatePlanForSubmission, analyzeStack, comparePlanVersions,
  buildScheduleSlots, computeAnalytics, analyzeAdherencePatterns
} from '../lib/supplements-engine.mjs';
import { readJsonCapped, tooLarge, badJson, rateLimit, ipOf, tooMany, secure } from '../lib/guard.mjs';

const MAX_BODY_BYTES = 128_000;
const MAX_LABEL_BYTES = 2_200_000;
const LABEL_DATA_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

const cleanStr = (v, max = 500) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const cleanArr = (v, maxItems = 40, maxLen = 160) =>
  (Array.isArray(v) ? v : []).map((x) => cleanStr(x, maxLen)).filter(Boolean).slice(0, maxItems);

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length || !ba.length) return false;
  return timingSafeEqual(ba, bb);
}

async function resolveWorkspaceByCode(st, code) {
  const norm = normCode(code);
  if (!CODE_RE.test(norm)) return null;
  const ptr = await st.get(`ws-by-code:${norm}`, { type: 'json' });
  if (!ptr || !ptr.wid) return null;
  const ws = await st.get(`ws:${ptr.wid}`, { type: 'json' });
  if (!ws) return null;
  const meta = await st.get(`ws-meta:${ws.id}`, { type: 'json' });
  return { ws, meta };
}

async function resolveActor(req, st) {
  const url = new URL(req.url);
  const token = bearerOf(req);
  const reqWsCode = req.headers.get('x-workspace-code') || url.searchParams.get('code') || '';
  const reqStudentCode = String(req.headers.get('x-student-code') || url.searchParams.get('studentCode') || '').trim().toUpperCase();

  if (token) {
    const sess = await sessionOf(st, token);
    if (!sess) return { err: j(401, { ok: false, error: 'unauthorized' }) };
    const acct = await accountById(st, sess.coachId);
    if (!acct) return { err: j(401, { ok: false, error: 'unauthorized' }) };

    let ws = null;
    let meta = null;
    if (reqWsCode) {
      const resolved = await resolveWorkspaceByCode(st, reqWsCode);
      if (!resolved) return { err: j(404, { ok: false, error: 'workspace-not-found' }) };
      ws = resolved.ws;
      meta = resolved.meta;
      if (ws.owner && ws.owner !== ownerOf(acct)) {
        const ownerCoachId = String(ws.owner).replace(/^coach:/, '');
        const orgData = await getOrgByCoach(st, acct.id, acct.email);
        const sameOrg = !!(orgData && orgData.org && (
          orgData.org.ownerCoachId === ownerCoachId ||
          (orgData.org.staff || []).some((s) => s.coachId === ownerCoachId)
        ));
        if (!sameOrg) return { err: j(403, { ok: false, error: 'forbidden' }) };
      }
    } else if (acct.workspaceId) {
      ws = await st.get(`ws:${acct.workspaceId}`, { type: 'json' });
      if (ws) meta = await st.get(`ws-meta:${ws.id}`, { type: 'json' });
    }

    if (!ws) return { err: j(400, { ok: false, error: 'workspace-required' }) };

    return {
      actor: {
        role: 'coach',
        coachId: acct.id,
        coachName: acct.name || acct.email,
        acct,
        access: accessOf(acct),
        workspaceId: ws.id,
        wsCode: ws.code || '',
        clients: Array.isArray(meta?.data?.CLIENTS) ? meta.data.CLIENTS : [],
        events: Array.isArray(meta?.data?.EVENTS) ? meta.data.EVENTS : [],
        dbMap: meta?.data?.DB && typeof meta.data.DB === 'object' ? meta.data.DB : {}
      }
    };
  }

  if (reqWsCode && reqStudentCode) {
    const resolved = await resolveWorkspaceByCode(st, reqWsCode);
    if (!resolved) return { err: j(401, { ok: false, error: 'unauthorized' }) };
    const { ws, meta } = resolved;
    const clients = Array.isArray(meta?.data?.CLIENTS) ? meta.data.CLIENTS : [];
    const matched = clients.find((c) => c && c.code && safeEqual(String(c.code).trim().toUpperCase(), reqStudentCode));
    if (!matched) return { err: j(401, { ok: false, error: 'unauthorized' }) };
    return {
      actor: {
        role: 'student',
        studentId: String(matched.id),
        studentName: matched.name || 'Student',
        client: matched,
        workspaceId: ws.id,
        wsCode: ws.code || '',
        clients: [matched],
        events: (Array.isArray(meta?.data?.EVENTS) ? meta.data.EVENTS : []).filter((e) => e && e.client === matched.name),
        dbMap: { [matched.id]: (meta?.data?.DB || {})[matched.id] || {} }
      }
    };
  }

  return { err: j(401, { ok: false, error: 'unauthorized' }) };
}

async function writeAudit(db, { workspaceId, actorRole, actorId, action, entityType, entityId, detail = {} }) {
  await db.run(
    `INSERT INTO supplement_audit_logs (id, workspace_id, actor_role, actor_id, action, entity_type, entity_id, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId('saud'), workspaceId, actorRole, actorId, action, entityType, String(entityId || ''), JSON.stringify(detail), new Date().toISOString()]
  );
}

async function loadLibraryMaps(db, workspaceId) {
  const [categories, ingredients, brands, products, prodIngs, rules, sources] = await Promise.all([
    db.all(`SELECT * FROM supplement_categories ORDER BY sort_order ASC`),
    db.all(`SELECT * FROM supplement_ingredients WHERE workspace_id IS NULL OR workspace_id = ? ORDER BY is_favorite DESC, name ASC`, [workspaceId]),
    db.all(`SELECT * FROM supplement_brands WHERE workspace_id IS NULL OR workspace_id = ? ORDER BY name ASC`, [workspaceId]),
    db.all(`SELECT * FROM supplement_products WHERE workspace_id IS NULL OR workspace_id = ? ORDER BY is_favorite DESC, name ASC`, [workspaceId]),
    db.all(`SELECT * FROM product_ingredients`),
    db.all(`SELECT * FROM supplement_safety_rules WHERE workspace_id IS NULL OR workspace_id = ? ORDER BY is_active DESC, rule_date DESC`, [workspaceId]),
    db.all(`SELECT * FROM supplement_sources WHERE workspace_id IS NULL OR workspace_id = ? ORDER BY published_date DESC`, [workspaceId])
  ]);
  const ingredientsById = new Map(ingredients.map((i) => [i.id, i]));
  const productsById = new Map(products.map((p) => [p.id, p]));
  const productIngredientsByProductId = new Map();
  for (const pi of prodIngs) {
    if (!productIngredientsByProductId.has(pi.product_id)) productIngredientsByProductId.set(pi.product_id, []);
    productIngredientsByProductId.get(pi.product_id).push(pi);
  }
  return { categories, ingredients, brands, products, prodIngs, rules, sources, ingredientsById, productsById, productIngredientsByProductId };
}

function formatIngredient(row) {
  return {
    ...row,
    alternative_names: safeJsonParse(row.alternative_names_json, []),
    common_purposes: safeJsonParse(row.common_purposes_json, []),
    evidence_references: safeJsonParse(row.evidence_references_json, []),
    interactions: safeJsonParse(row.interactions_json, []),
    contraindications: safeJsonParse(row.contraindications_json, []),
    allergens: safeJsonParse(row.allergens_json, []),
    is_verified_reference: !!row.is_verified_reference,
    is_favorite: !!row.is_favorite
  };
}

function formatProduct(row, prodIngs = []) {
  return {
    ...row,
    allergens: safeJsonParse(row.allergens_json, []),
    is_verified_reference: !!row.is_verified_reference,
    is_favorite: !!row.is_favorite,
    commerce_enabled: !!row.commerce_enabled,
    ingredients: prodIngs
  };
}

function formatStudentSafety(row) {
  if (!row) return null;
  return {
    ...row,
    allergies: safeJsonParse(row.allergies_json, []),
    medications: safeJsonParse(row.medications_json, []),
    health_disclosures: safeJsonParse(row.health_disclosures_json, []),
    contraindications: safeJsonParse(row.contraindications_json, []),
    adverse_reactions: safeJsonParse(row.adverse_reactions_json, [])
  };
}

function sanitizePlanForStudent(plan, items) {
  return {
    ...plan,
    coach_notes: '', // internal coach-only notes never leak if marked private; instructions are visible
    items: (items || []).map((it) => ({ ...it, coach_notes: '' }))
  };
}

async function runPlanStackCheck(db, actor, plan, items, libMaps) {
  const safetyRow = await db.get(
    `SELECT * FROM supplement_student_safety WHERE workspace_id = ? AND student_id = ? LIMIT 1`,
    [actor.workspaceId, String(plan.student_id)]
  );
  const studentClient = (actor.clients || []).find((c) => String(c.id) === String(plan.student_id));
  const analysis = analyzeStack({
    items,
    ingredientsById: libMaps.ingredientsById,
    productsById: libMaps.productsById,
    productIngredientsByProductId: libMaps.productIngredientsByProductId,
    rules: libMaps.rules,
    studentSafety: safetyRow,
    studentIntake: studentClient?.intake || null
  });
  return { analysis, safetyRow };
}

async function syncSchedulesForPlan(tx, plan, items) {
  await tx.run(`DELETE FROM supplement_schedules WHERE plan_id = ? AND workspace_id = ?`, [plan.id, plan.workspace_id]);
  const activeStatuses = new Set(['Coach Approved', 'Student Acknowledged', 'Active', 'Under Review']);
  if (!activeStatuses.has(plan.status)) return;
  const now = new Date().toISOString();
  const targetVer = Number(plan.published_version || plan.active_version || 1);
  for (const it of items) {
    if (Number(it.version) !== targetVer) continue;
    const tr = safeJsonParse(it.training_day_schedule_json, {});
    const rs = safeJsonParse(it.rest_day_schedule_json, {});
    const freq = String(it.frequency || 'Daily').toLowerCase();
    if (!freq.includes('rest days only') && tr.enabled !== false) {
      await tx.run(
        `INSERT INTO supplement_schedules (id, workspace_id, plan_id, plan_item_id, student_id, day_type, timing, scheduled_time, reminder_enabled, reminder_offset_min, timezone, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 'training', ?, ?, ?, ?, ?, 1, ?)`,
        [newId('ssch'), plan.workspace_id, plan.id, it.id, String(plan.student_id), tr.timing || it.timing, tr.time || it.custom_time || '', tr.reminder === false ? 0 : 1, Number(tr.offset_min) || 0, plan.timezone || 'UTC', now]
      );
    }
    if (!freq.includes('training days only') && rs.enabled !== false) {
      await tx.run(
        `INSERT INTO supplement_schedules (id, workspace_id, plan_id, plan_item_id, student_id, day_type, timing, scheduled_time, reminder_enabled, reminder_offset_min, timezone, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 'rest', ?, ?, ?, ?, ?, 1, ?)`,
        [newId('ssch'), plan.workspace_id, plan.id, it.id, String(plan.student_id), rs.timing || it.timing, rs.time || it.custom_time || '', rs.reminder === false ? 0 : 1, Number(rs.offset_min) || 0, plan.timezone || 'UTC', now]
      );
    }
  }
}

async function tryVisionLabelScan(dataUrl) {
  const aiKey = (process.env.AI_API_KEY || process.env.OPENROUTER_API_KEY || '').trim();
  if (!aiKey) return null;
  const aiBase = (process.env.AI_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const model = (process.env.AI_VISION_MODELS || 'openrouter/free').split(',')[0].trim();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    const res = await fetch(`${aiBase}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${aiKey}` },
      body: JSON.stringify({
        model,
        max_tokens: 1200,
        messages: [
          {
            role: 'system',
            content: 'Extract supplement facts from the product label image as STRICT JSON: {"product_name":"","brand":"","serving_size":"","ingredients":[{"name":"","amount":"","unit":""}],"allergens":[],"warnings":"","manufacturer":""}. Output JSON only.'
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Extract the supplement label facts conservatively. Leave unknown fields empty.' },
              { type: 'image_url', image_url: { url: dataUrl } }
            ]
          }
        ]
      })
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    const txt = json?.choices?.[0]?.message?.content || '';
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) return null;
    return { raw: txt.slice(0, 4000), parsed: JSON.parse(m[0]) };
  } catch {
    return null;
  }
}

export default async function handleSupplements(req) {
  const ip = ipOf(req);
  const lim = rateLimit(`supp:${ip}`, 240, 60_000);
  if (!lim.ok) return secure(tooMany(lim.retryAfter));
  if (kvDown()) return secure(j(503, { ok: false, error: 'storage-unavailable' }));

  try {
    await ensureSupplementSchema();
    const st = store();
    const auth = await resolveActor(req, st);
    if (auth.err) return secure(auth.err);
    const { actor } = auth;
    const db = sqlClient();

    const url = new URL(req.url);
    const sub = url.pathname.replace(/^\/api\/supplements\/?/, '').replace(/\/+$/, '');
    const parts = sub ? sub.split('/').filter(Boolean) : [];
    const method = req.method.toUpperCase();

    // 1. GET /api/supplements/bootstrap
    if (method === 'GET' && parts[0] === 'bootstrap') {
      const lib = await loadLibraryMaps(db, actor.workspaceId);
      const isCoach = actor.role === 'coach';

      const plans = isCoach
        ? await db.all(`SELECT * FROM supplement_plans WHERE workspace_id = ? ORDER BY updated_at DESC`, [actor.workspaceId])
        : await db.all(
            `SELECT * FROM supplement_plans WHERE workspace_id = ? AND student_id = ? AND status NOT IN ('Draft','Pending Safety Review') ORDER BY updated_at DESC`,
            [actor.workspaceId, actor.studentId]
          );

      const planIds = plans.map((p) => p.id);
      const allItems = planIds.length
        ? await db.all(`SELECT * FROM supplement_plan_items WHERE workspace_id = ? ORDER BY sort_order ASC`, [actor.workspaceId])
        : [];
      const itemsByPlan = new Map();
      for (const it of allItems) {
        if (!itemsByPlan.has(it.plan_id)) itemsByPlan.set(it.plan_id, []);
        itemsByPlan.get(it.plan_id).push(it);
      }

      const logs = isCoach
        ? await db.all(`SELECT * FROM supplement_logs WHERE workspace_id = ? ORDER BY scheduled_date DESC, updated_at DESC LIMIT 500`, [actor.workspaceId])
        : await db.all(`SELECT * FROM supplement_logs WHERE workspace_id = ? AND student_id = ? ORDER BY scheduled_date DESC LIMIT 200`, [actor.workspaceId, actor.studentId]);

      const feedback = isCoach
        ? await db.all(`SELECT * FROM supplement_feedback WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 250`, [actor.workspaceId])
        : await db.all(`SELECT * FROM supplement_feedback WHERE workspace_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 100`, [actor.workspaceId, actor.studentId]);

      const reviews = isCoach
        ? await db.all(`SELECT * FROM supplement_reviews WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200`, [actor.workspaceId])
        : await db.all(`SELECT * FROM supplement_reviews WHERE workspace_id = ? AND student_id = ? AND status = 'pending'`, [actor.workspaceId, actor.studentId]);

      const stacks = isCoach
        ? await db.all(`SELECT * FROM supplement_stacks WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 150`, [actor.workspaceId])
        : [];

      const versions = isCoach
        ? await db.all(`SELECT id, workspace_id, plan_id, version, status, editor_id, editor_name, change_summary, diff_json, published_at, created_at FROM supplement_versions WHERE workspace_id = ? ORDER BY version DESC`, [actor.workspaceId])
        : [];

      const safetyProfiles = isCoach
        ? (await db.all(`SELECT * FROM supplement_student_safety WHERE workspace_id = ?`, [actor.workspaceId])).map(formatStudentSafety)
        : (await db.all(`SELECT id, workspace_id, student_id, allergies_json, safety_status, last_reviewed_at, updated_at FROM supplement_student_safety WHERE workspace_id = ? AND student_id = ?`, [actor.workspaceId, actor.studentId])).map(formatStudentSafety);

      const journals = isCoach
        ? await db.all(`SELECT * FROM supplement_experiment_journals WHERE workspace_id = ? ORDER BY updated_at DESC`, [actor.workspaceId])
        : [];

      const labels = isCoach
        ? await db.all(`SELECT id, workspace_id, product_id, media_id, raw_ocr_text, extracted_json, is_verified, verified_by_coach_id, verified_at, created_at FROM product_labels WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50`, [actor.workspaceId])
        : [];

      const notifications = await db.all(
        `SELECT * FROM supplement_notifications WHERE workspace_id = ? AND recipient_role = ? AND (? = '' OR recipient_id = ? OR recipient_id = '*') ORDER BY created_at DESC LIMIT 60`,
        [actor.workspaceId, actor.role, isCoach ? '' : actor.studentId, isCoach ? actor.coachId : actor.studentId]
      );

      const settings = await db.get(`SELECT * FROM supplement_settings WHERE workspace_id = ?`, [actor.workspaceId]) || {
        workspace_id: actor.workspaceId,
        default_timezone: 'UTC',
        default_reminder_enabled: 1,
        default_reminder_offset_min: 0,
        require_safety_ack: 1,
        data_retention_days: 365,
        commerce_metadata_enabled: 0
      };

      const hydratedPlans = plans.map((p) => {
        const pItems = (itemsByPlan.get(p.id) || []).filter((it) => Number(it.version) === Number(p.active_version) || Number(it.version) === Number(p.published_version));
        return isCoach ? { ...p, items: pItems } : sanitizePlanForStudent(p, pItems);
      });

      return secure(j(200, {
        ok: true,
        role: actor.role,
        categories: lib.categories,
        ingredients: lib.ingredients.map(formatIngredient),
        brands: lib.brands,
        products: lib.products.map((p) => formatProduct(p, lib.productIngredientsByProductId.get(p.id) || [])),
        safetyRules: isCoach ? lib.rules : [],
        sources: lib.sources,
        plans: hydratedPlans,
        logs,
        feedback,
        reviews,
        stacks,
        versions,
        safetyProfiles,
        journals,
        labels,
        notifications,
        settings
      }));
    }

    // 2. GET /api/supplements/library
    if (method === 'GET' && parts[0] === 'library') {
      const lib = await loadLibraryMaps(db, actor.workspaceId);
      const q = cleanStr(url.searchParams.get('q') || '', 120).toLowerCase();
      const cat = cleanStr(url.searchParams.get('category') || '', 60);
      const status = cleanStr(url.searchParams.get('status') || 'active', 30);
      const favOnly = url.searchParams.get('favorites') === '1';
      const sort = cleanStr(url.searchParams.get('sort') || 'name', 30);
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);

      let ings = lib.ingredients.map(formatIngredient).filter((i) => {
        if (status !== 'all' && i.status !== status) return false;
        if (cat && i.category_id !== cat) return false;
        if (favOnly && !i.is_favorite) return false;
        if (q) {
          const hay = [i.name, ...(i.alternative_names || []), i.description, ...(i.common_purposes || [])].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (sort === 'recent') ings.sort((a, b) => String(b.last_used_at || '').localeCompare(String(a.last_used_at || '')));
      else if (sort === 'evidence') ings.sort((a, b) => String(a.evidence_level).localeCompare(String(b.evidence_level)));

      let prods = lib.products.map((p) => formatProduct(p, lib.productIngredientsByProductId.get(p.id) || [])).filter((p) => {
        if (status !== 'all' && p.status !== status) return false;
        if (cat && p.category_id !== cat) return false;
        if (favOnly && !p.is_favorite) return false;
        if (q) {
          const hay = [p.name, p.description, p.label_reference].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      return secure(j(200, {
        ok: true,
        categories: lib.categories,
        totalIngredients: ings.length,
        totalProducts: prods.length,
        ingredients: ings.slice(offset, offset + limit),
        products: prods.slice(offset, offset + limit)
      }));
    }

    // 3. Ingredients CRUD (Coach only for mutations)
    if (parts[0] === 'ingredients') {
      const id = parts[1];
      if (method === 'GET' && id) {
        const row = await db.get(`SELECT * FROM supplement_ingredients WHERE id = ? AND (workspace_id IS NULL OR workspace_id = ?)`, [id, actor.workspaceId]);
        if (!row) return secure(j(404, { ok: false, error: 'not-found' }));
        const linkedProducts = await db.all(
          `SELECT p.*, pi.amount_per_serving, pi.unit as comp_unit FROM product_ingredients pi
           JOIN supplement_products p ON p.id = pi.product_id
           WHERE pi.ingredient_id = ? AND (p.workspace_id IS NULL OR p.workspace_id = ?)`,
          [id, actor.workspaceId]
        );
        return secure(j(200, { ok: true, ingredient: formatIngredient(row), linkedProducts }));
      }
      if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));

      if (method === 'POST' && !id) {
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const name = cleanStr(body?.name, 140);
        const categoryId = cleanStr(body?.category_id || 'cat_other', 60);
        if (name.length < 2) return secure(j(400, { ok: false, error: 'bad-name' }));
        const catOk = await db.get(`SELECT id FROM supplement_categories WHERE id = ?`, [categoryId]);
        if (!catOk) return secure(j(400, { ok: false, error: 'bad-category' }));

        const newIngId = newId('ing');
        const now = new Date().toISOString();
        await db.run(
          `INSERT INTO supplement_ingredients (
            id, workspace_id, category_id, name, alternative_names_json, description,
            common_purposes_json, evidence_level, evidence_references_json, safety_considerations,
            interactions_json, contraindications_json, allergens_json, required_label_info,
            default_unit, is_verified_reference, created_by_coach_id, status, is_favorite,
            last_used_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', 0, ?, ?, ?)`,
          [
            newIngId, actor.workspaceId, categoryId, name,
            JSON.stringify(cleanArr(body?.alternative_names)),
            cleanStr(body?.description, 1500),
            JSON.stringify(cleanArr(body?.common_purposes)),
            cleanStr(body?.evidence_level || 'user_entered', 40),
            JSON.stringify(cleanArr(body?.evidence_references)),
            cleanStr(body?.safety_considerations, 1500),
            JSON.stringify(cleanArr(body?.interactions)),
            JSON.stringify(cleanArr(body?.contraindications)),
            JSON.stringify(cleanArr(body?.allergens)),
            cleanStr(body?.required_label_info, 500),
            cleanStr(body?.default_unit || 'g', 20),
            actor.coachId, now, now, now
          ]
        );
        await writeAudit(db, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'ingredient.create', entityType: 'ingredient', entityId: newIngId, detail: { name } });
        const created = await db.get(`SELECT * FROM supplement_ingredients WHERE id = ?`, [newIngId]);
        return secure(j(201, { ok: true, ingredient: formatIngredient(created) }));
      }

      if (method === 'PUT' && id) {
        const existing = await db.get(`SELECT * FROM supplement_ingredients WHERE id = ?`, [id]);
        if (!existing) return secure(j(404, { ok: false, error: 'not-found' }));
        if (existing.is_verified_reference || existing.workspace_id !== actor.workspaceId) {
          return secure(j(403, { ok: false, error: 'cannot-edit-reference-entry' }));
        }
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const name = cleanStr(body?.name ?? existing.name, 140);
        if (name.length < 2) return secure(j(400, { ok: false, error: 'bad-name' }));
        const now = new Date().toISOString();
        await db.run(
          `UPDATE supplement_ingredients SET
            category_id = ?, name = ?, alternative_names_json = ?, description = ?,
            common_purposes_json = ?, evidence_level = ?, evidence_references_json = ?,
            safety_considerations = ?, interactions_json = ?, contraindications_json = ?,
            allergens_json = ?, required_label_info = ?, default_unit = ?, updated_at = ?
           WHERE id = ? AND workspace_id = ?`,
          [
            cleanStr(body?.category_id ?? existing.category_id, 60), name,
            JSON.stringify(body?.alternative_names !== undefined ? cleanArr(body.alternative_names) : safeJsonParse(existing.alternative_names_json, [])),
            cleanStr(body?.description ?? existing.description, 1500),
            JSON.stringify(body?.common_purposes !== undefined ? cleanArr(body.common_purposes) : safeJsonParse(existing.common_purposes_json, [])),
            cleanStr(body?.evidence_level ?? existing.evidence_level, 40),
            JSON.stringify(body?.evidence_references !== undefined ? cleanArr(body.evidence_references) : safeJsonParse(existing.evidence_references_json, [])),
            cleanStr(body?.safety_considerations ?? existing.safety_considerations, 1500),
            JSON.stringify(body?.interactions !== undefined ? cleanArr(body.interactions) : safeJsonParse(existing.interactions_json, [])),
            JSON.stringify(body?.contraindications !== undefined ? cleanArr(body.contraindications) : safeJsonParse(existing.contraindications_json, [])),
            JSON.stringify(body?.allergens !== undefined ? cleanArr(body.allergens) : safeJsonParse(existing.allergens_json, [])),
            cleanStr(body?.required_label_info ?? existing.required_label_info, 500),
            cleanStr(body?.default_unit ?? existing.default_unit, 20),
            now, id, actor.workspaceId
          ]
        );
        const updated = await db.get(`SELECT * FROM supplement_ingredients WHERE id = ?`, [id]);
        await writeAudit(db, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'ingredient.update', entityType: 'ingredient', entityId: id });
        return secure(j(200, { ok: true, ingredient: formatIngredient(updated) }));
      }

      if (method === 'POST' && id && parts[2] === 'archive') {
        const existing = await db.get(`SELECT * FROM supplement_ingredients WHERE id = ?`, [id]);
        if (!existing || existing.workspace_id !== actor.workspaceId) return secure(j(403, { ok: false, error: 'cannot-archive-reference-entry' }));
        const nextStatus = existing.status === 'archived' ? 'active' : 'archived';
        await db.run(`UPDATE supplement_ingredients SET status = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`, [nextStatus, new Date().toISOString(), id, actor.workspaceId]);
        return secure(j(200, { ok: true, status: nextStatus }));
      }

      if (method === 'POST' && id && parts[2] === 'favorite') {
        const existing = await db.get(`SELECT * FROM supplement_ingredients WHERE id = ? AND (workspace_id IS NULL OR workspace_id = ?)`, [id, actor.workspaceId]);
        if (!existing) return secure(j(404, { ok: false, error: 'not-found' }));
        const nextFav = existing.is_favorite ? 0 : 1;
        await db.run(`UPDATE supplement_ingredients SET is_favorite = ? WHERE id = ?`, [nextFav, id]);
        return secure(j(200, { ok: true, is_favorite: !!nextFav }));
      }
    }

    // 4. Products CRUD (Coach only for mutations)
    if (parts[0] === 'products') {
      if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
      const id = parts[1];

      if (method === 'POST' && !id) {
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const name = cleanStr(body?.name, 160);
        if (name.length < 2) return secure(j(400, { ok: false, error: 'bad-name' }));
        const prodId = newId('prod');
        const now = new Date().toISOString();

        const created = await db.transaction(async (tx) => {
          let brandId = cleanStr(body?.brand_id || '', 80) || null;
          if (!brandId && cleanStr(body?.brand_name || '', 120)) {
            brandId = newId('brand');
            await tx.run(
              `INSERT INTO supplement_brands (id, workspace_id, name, website, country, vendor_reference_id, created_at)
               VALUES (?, ?, ?, '', '', NULL, ?)`,
              [brandId, actor.workspaceId, cleanStr(body.brand_name, 120), now]
            );
          }
          await tx.run(
            `INSERT INTO supplement_products (
              id, workspace_id, brand_id, category_id, name, form, serving_size_label,
              serving_amount, serving_unit, description, allergens_json, warnings, label_reference,
              is_verified_reference, created_by_coach_id, status, is_favorite, last_used_at,
              catalog_product_id, vendor_reference_id, commerce_enabled, external_product_reference,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', 0, ?, ?, ?, 0, ?, ?, ?)`,
            [
              prodId, actor.workspaceId, brandId, cleanStr(body?.category_id || 'cat_other', 60), name,
              cleanStr(body?.form || 'powder', 40), cleanStr(body?.serving_size_label || '1 serving', 80),
              Number(body?.serving_amount) > 0 ? Number(body.serving_amount) : 1,
              cleanStr(body?.serving_unit || 'serving', 30),
              cleanStr(body?.description, 1500),
              JSON.stringify(cleanArr(body?.allergens)),
              cleanStr(body?.warnings, 1000),
              cleanStr(body?.label_reference, 300),
              actor.coachId, now,
              cleanStr(body?.catalog_product_id || '', 80) || null,
              cleanStr(body?.vendor_reference_id || '', 80) || null,
              cleanStr(body?.external_product_reference || '', 120) || null,
              now, now
            ]
          );
          const comps = Array.isArray(body?.ingredients) ? body.ingredients : [];
          for (const comp of comps) {
            if (!comp?.ingredient_id) continue;
            await tx.run(
              `INSERT INTO product_ingredients (id, product_id, ingredient_id, amount_per_serving, unit, is_proprietary_blend, notes)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                newId('pi'), prodId, cleanStr(comp.ingredient_id, 80),
                comp.amount_per_serving != null && comp.amount_per_serving !== '' ? Number(comp.amount_per_serving) : null,
                cleanStr(comp.unit || 'mg', 20), comp.is_proprietary_blend ? 1 : 0, cleanStr(comp.notes, 200)
              ]
            );
          }
          await writeAudit(tx, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'product.create', entityType: 'product', entityId: prodId, detail: { name } });
          return tx.get(`SELECT * FROM supplement_products WHERE id = ?`, [prodId]);
        });
        const compRows = await db.all(`SELECT * FROM product_ingredients WHERE product_id = ?`, [prodId]);
        return secure(j(201, { ok: true, product: formatProduct(created, compRows) }));
      }

      if (method === 'PUT' && id) {
        const existing = await db.get(`SELECT * FROM supplement_products WHERE id = ?`, [id]);
        if (!existing || existing.workspace_id !== actor.workspaceId || existing.is_verified_reference) {
          return secure(j(403, { ok: false, error: 'cannot-edit-reference-entry' }));
        }
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const now = new Date().toISOString();
        await db.transaction(async (tx) => {
          await tx.run(
            `UPDATE supplement_products SET
              category_id = ?, name = ?, form = ?, serving_size_label = ?, serving_amount = ?,
              serving_unit = ?, description = ?, allergens_json = ?, warnings = ?, label_reference = ?, updated_at = ?
             WHERE id = ? AND workspace_id = ?`,
            [
              cleanStr(body?.category_id ?? existing.category_id, 60),
              cleanStr(body?.name ?? existing.name, 160),
              cleanStr(body?.form ?? existing.form, 40),
              cleanStr(body?.serving_size_label ?? existing.serving_size_label, 80),
              Number(body?.serving_amount) > 0 ? Number(body.serving_amount) : existing.serving_amount,
              cleanStr(body?.serving_unit ?? existing.serving_unit, 30),
              cleanStr(body?.description ?? existing.description, 1500),
              JSON.stringify(body?.allergens !== undefined ? cleanArr(body.allergens) : safeJsonParse(existing.allergens_json, [])),
              cleanStr(body?.warnings ?? existing.warnings, 1000),
              cleanStr(body?.label_reference ?? existing.label_reference, 300),
              now, id, actor.workspaceId
            ]
          );
          if (Array.isArray(body?.ingredients)) {
            await tx.run(`DELETE FROM product_ingredients WHERE product_id = ?`, [id]);
            for (const comp of body.ingredients) {
              if (!comp?.ingredient_id) continue;
              await tx.run(
                `INSERT INTO product_ingredients (id, product_id, ingredient_id, amount_per_serving, unit, is_proprietary_blend, notes)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                  newId('pi'), id, cleanStr(comp.ingredient_id, 80),
                  comp.amount_per_serving != null && comp.amount_per_serving !== '' ? Number(comp.amount_per_serving) : null,
                  cleanStr(comp.unit || 'mg', 20), comp.is_proprietary_blend ? 1 : 0, cleanStr(comp.notes, 200)
                ]
              );
            }
          }
        });
        const updated = await db.get(`SELECT * FROM supplement_products WHERE id = ?`, [id]);
        const compRows = await db.all(`SELECT * FROM product_ingredients WHERE product_id = ?`, [id]);
        return secure(j(200, { ok: true, product: formatProduct(updated, compRows) }));
      }

      if (method === 'POST' && id && parts[2] === 'archive') {
        const existing = await db.get(`SELECT * FROM supplement_products WHERE id = ?`, [id]);
        if (!existing || existing.workspace_id !== actor.workspaceId) return secure(j(403, { ok: false, error: 'cannot-archive-reference-entry' }));
        const nextStatus = existing.status === 'archived' ? 'active' : 'archived';
        await db.run(`UPDATE supplement_products SET status = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`, [nextStatus, new Date().toISOString(), id, actor.workspaceId]);
        return secure(j(200, { ok: true, status: nextStatus }));
      }
    }

    // 5. Smart Label Scanner (Coach only)
    if (parts[0] === 'label-scan') {
      if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
      if (method === 'POST' && !parts[1]) {
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_LABEL_BYTES);
        if (big) return secure(tooLarge(MAX_LABEL_BYTES));
        if (bad) return secure(badJson());
        const imageData = String(body?.imageData || '');
        if (imageData && !LABEL_DATA_RE.test(imageData)) {
          return secure(j(400, { ok: false, error: 'invalid-image-format' }));
        }
        const ocrRes = imageData ? await tryVisionLabelScan(imageData) : null;
        const fallbackDraft = {
          product_name: cleanStr(body?.product_name || '', 140),
          brand: cleanStr(body?.brand || '', 120),
          serving_size: cleanStr(body?.serving_size || '', 80),
          ingredients: Array.isArray(body?.ingredients) ? body.ingredients.slice(0, 30) : [],
          allergens: cleanArr(body?.allergens),
          warnings: cleanStr(body?.warnings || '', 600),
          manufacturer: cleanStr(body?.manufacturer || '', 140),
          unverified_notice: 'Extracted label fields are UNVERIFIED draft suggestions and must be confirmed by the coach before saving.'
        };
        const extracted = ocrRes?.parsed ? { ...fallbackDraft, ...ocrRes.parsed, unverified_notice: fallbackDraft.unverified_notice } : fallbackDraft;
        const labelId = newId('lbl');
        const now = new Date().toISOString();
        await db.run(
          `INSERT INTO product_labels (id, workspace_id, product_id, media_id, raw_ocr_text, extracted_json, is_verified, verified_by_coach_id, verified_at, created_by_coach_id, created_at)
           VALUES (?, ?, ?, NULL, ?, ?, 0, NULL, NULL, ?, ?)`,
          [labelId, actor.workspaceId, cleanStr(body?.product_id || '', 80) || null, cleanStr(ocrRes?.raw || body?.raw_ocr_text || '', 4000), JSON.stringify(extracted), actor.coachId, now]
        );
        await writeAudit(db, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'label.scan', entityType: 'product_label', entityId: labelId, detail: { ocrUsed: !!ocrRes } });
        return secure(j(201, { ok: true, id: labelId, is_verified: false, ocrUsed: !!ocrRes, extracted }));
      }
      if (method === 'POST' && parts[1] && parts[2] === 'verify') {
        const labelId = parts[1];
        const existing = await db.get(`SELECT * FROM product_labels WHERE id = ? AND workspace_id = ?`, [labelId, actor.workspaceId]);
        if (!existing) return secure(j(404, { ok: false, error: 'not-found' }));
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const now = new Date().toISOString();
        const confirmed = body?.extracted && typeof body.extracted === 'object' ? body.extracted : safeJsonParse(existing.extracted_json, {});
        await db.run(
          `UPDATE product_labels SET extracted_json = ?, is_verified = 1, verified_by_coach_id = ?, verified_at = ? WHERE id = ? AND workspace_id = ?`,
          [JSON.stringify(confirmed), actor.coachId, now, labelId, actor.workspaceId]
        );
        await writeAudit(db, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'label.verify', entityType: 'product_label', entityId: labelId });
        return secure(j(200, { ok: true, id: labelId, is_verified: true, verified_at: now }));
      }
    }

    // 6. Supplement Plans CRUD + Lifecycle + Versioning + Diff
    if (parts[0] === 'plans') {
      const planId = parts[1];

      if (method === 'GET' && !planId) {
        const studentFilter = cleanStr(url.searchParams.get('studentId') || '', 60);
        const statusFilter = cleanStr(url.searchParams.get('status') || '', 40);
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 100));
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);

        let rows;
        if (actor.role === 'student') {
          rows = await db.all(
            `SELECT * FROM supplement_plans WHERE workspace_id = ? AND student_id = ? AND status NOT IN ('Draft','Pending Safety Review') ORDER BY updated_at DESC`,
            [actor.workspaceId, actor.studentId]
          );
        } else {
          rows = await db.all(`SELECT * FROM supplement_plans WHERE workspace_id = ? ORDER BY updated_at DESC`, [actor.workspaceId]);
          if (studentFilter) rows = rows.filter((p) => String(p.student_id) === studentFilter);
        }
        if (statusFilter && statusFilter !== 'All') rows = rows.filter((p) => p.status === statusFilter);
        const total = rows.length;
        const page = rows.slice(offset, offset + limit);
        const items = await db.all(`SELECT * FROM supplement_plan_items WHERE workspace_id = ? ORDER BY sort_order ASC`, [actor.workspaceId]);
        const hydrated = page.map((p) => {
          const pItems = items.filter((it) => it.plan_id === p.id && Number(it.version) === Number(p.active_version));
          return actor.role === 'student' ? sanitizePlanForStudent(p, pItems) : { ...p, items: pItems };
        });
        return secure(j(200, { ok: true, total, plans: hydrated }));
      }

      if (method === 'GET' && planId && !parts[2]) {
        const plan = await db.get(`SELECT * FROM supplement_plans WHERE id = ? AND workspace_id = ?`, [planId, actor.workspaceId]);
        if (!plan) return secure(j(404, { ok: false, error: 'not-found' }));
        if (actor.role === 'student' && (String(plan.student_id) !== actor.studentId || ['Draft', 'Pending Safety Review'].includes(plan.status))) {
          return secure(j(403, { ok: false, error: 'forbidden' }));
        }
        const items = await db.all(`SELECT * FROM supplement_plan_items WHERE plan_id = ? AND version = ? ORDER BY sort_order ASC`, [planId, plan.active_version]);
        const versions = await db.all(`SELECT * FROM supplement_versions WHERE plan_id = ? ORDER BY version DESC`, [planId]);
        const reviews = await db.all(`SELECT * FROM supplement_reviews WHERE plan_id = ? ORDER BY created_at DESC`, [planId]);
        return secure(j(200, {
          ok: true,
          plan: actor.role === 'student' ? sanitizePlanForStudent(plan, items) : { ...plan, items },
          versions: actor.role === 'student' ? [] : versions,
          reviews
        }));
      }

      if (method === 'GET' && planId && parts[2] === 'history') {
        if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
        const plan = await db.get(`SELECT * FROM supplement_plans WHERE id = ? AND workspace_id = ?`, [planId, actor.workspaceId]);
        if (!plan) return secure(j(404, { ok: false, error: 'not-found' }));
        const versions = await db.all(`SELECT * FROM supplement_versions WHERE plan_id = ? AND workspace_id = ? ORDER BY version DESC`, [planId, actor.workspaceId]);
        return secure(j(200, { ok: true, versions }));
      }

      if (method === 'GET' && planId && parts[2] === 'compare') {
        if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
        const v1 = Number(url.searchParams.get('v1'));
        const v2 = Number(url.searchParams.get('v2'));
        const verA = await db.get(`SELECT * FROM supplement_versions WHERE plan_id = ? AND workspace_id = ? AND version = ?`, [planId, actor.workspaceId, v1]);
        const verB = await db.get(`SELECT * FROM supplement_versions WHERE plan_id = ? AND workspace_id = ? AND version = ?`, [planId, actor.workspaceId, v2]);
        if (!verA || !verB) return secure(j(404, { ok: false, error: 'version-not-found' }));
        const diff = comparePlanVersions(safeJsonParse(verA.snapshot_json, {}), safeJsonParse(verB.snapshot_json, {}));
        return secure(j(200, { ok: true, v1, v2, diff }));
      }

      if (method === 'POST' && !planId) {
        if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());

        const studentId = cleanStr(body?.student_id, 60);
        const title = cleanStr(body?.title, 160);
        if (!studentId || !title) return secure(j(400, { ok: false, error: 'missing-required-fields' }));
        const validStudent = actor.clients.some((c) => String(c.id) === studentId);
        if (!validStudent) return secure(j(404, { ok: false, error: 'student-not-found' }));

        const newPlanId = newId('splan');
        const now = new Date().toISOString();
        const itemsIn = Array.isArray(body?.items) ? body.items : [];
        const libMaps = await loadLibraryMaps(db, actor.workspaceId);

        const result = await db.transaction(async (tx) => {
          await tx.run(
            `INSERT INTO supplement_plans (
              id, workspace_id, student_id, coach_id, title, goal, status, active_version,
              published_version, timezone, start_date, end_date, duration_days,
              training_sync_enabled, coach_notes, safety_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'Draft', 1, 0, ?, ?, ?, ?, ?, ?, 'clear', ?, ?)`,
            [
              newPlanId, actor.workspaceId, studentId, actor.coachId, title,
              cleanStr(body?.goal || '', 160),
              cleanStr(body?.timezone || 'UTC', 60),
              cleanStr(body?.start_date || now.slice(0, 10), 20),
              cleanStr(body?.end_date || '', 20),
              Math.max(1, Number(body?.duration_days) || 28),
              body?.training_sync_enabled === false ? 0 : 1,
              cleanStr(body?.coach_notes || '', 2000),
              now, now
            ]
          );

          const insertedItems = [];
          for (let idx = 0; idx < itemsIn.length; idx++) {
            const it = itemsIn[idx];
            if (!it || !cleanStr(it.display_name, 160)) continue;
            const itemId = newId('sitem');
            const timing = TIMING_OPTIONS.includes(it.timing) ? it.timing : 'Morning';
            const rowVals = [
              itemId, newPlanId, actor.workspaceId, 1,
              it.item_type === 'product' ? 'product' : 'ingredient',
              it.ingredient_id ? cleanStr(it.ingredient_id, 80) : null,
              it.product_id ? cleanStr(it.product_id, 80) : null,
              cleanStr(it.display_name, 160),
              Number(it.serving_amount) > 0 ? Number(it.serving_amount) : 1,
              it.amount_value != null && it.amount_value !== '' ? Number(it.amount_value) : null,
              cleanStr(it.unit || 'g', 20),
              cleanStr(it.frequency || 'Daily', 60),
              timing,
              cleanStr(it.custom_time || '', 30),
              it.duration_days ? Number(it.duration_days) : null,
              cleanStr(it.start_date || '', 20),
              cleanStr(it.end_date || '', 20),
              JSON.stringify(it.training_day_schedule || {}),
              JSON.stringify(it.rest_day_schedule || {}),
              cleanStr(it.instructions || '', 1000),
              cleanStr(it.coach_notes || '', 1000),
              cleanStr(it.label_reference || '', 300),
              'pending', idx, now, now
            ];
            await tx.run(
              `INSERT INTO supplement_plan_items (
                id, plan_id, workspace_id, version, item_type, ingredient_id, product_id,
                display_name, serving_amount, amount_value, unit, frequency, timing,
                custom_time, duration_days, start_date, end_date,
                training_day_schedule_json, rest_day_schedule_json, instructions,
                coach_notes, label_reference, safety_review_status, sort_order, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              rowVals
            );
            insertedItems.push({
              id: itemId, plan_id: newPlanId, workspace_id: actor.workspaceId, version: 1,
              item_type: rowVals[4], ingredient_id: rowVals[5], product_id: rowVals[6],
              display_name: rowVals[7], serving_amount: rowVals[8], amount_value: rowVals[9],
              unit: rowVals[10], frequency: rowVals[11], timing: rowVals[12], custom_time: rowVals[13],
              duration_days: rowVals[14], start_date: rowVals[15], end_date: rowVals[16],
              training_day_schedule_json: rowVals[17], rest_day_schedule_json: rowVals[18],
              instructions: rowVals[19], coach_notes: rowVals[20], label_reference: rowVals[21],
              safety_review_status: 'pending', sort_order: idx
            });
          }

          const planRow = await tx.get(`SELECT * FROM supplement_plans WHERE id = ?`, [newPlanId]);
          const { analysis } = await runPlanStackCheck(tx, actor, planRow, insertedItems, libMaps);
          await tx.run(`UPDATE supplement_plans SET safety_status = ? WHERE id = ?`, [analysis.safetyStatus, newPlanId]);
          await tx.run(
            `INSERT INTO supplement_stacks (id, workspace_id, plan_id, student_id, version, highest_severity, findings_json, totals_json, disclaimer, created_at)
             VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
            [newId('sstk'), actor.workspaceId, newPlanId, studentId, analysis.highestSeverity, JSON.stringify(analysis.findings), JSON.stringify(analysis.totals), analysis.disclaimer, now]
          );
          await tx.run(
            `INSERT INTO supplement_versions (id, workspace_id, plan_id, version, status, editor_id, editor_name, change_summary, diff_json, snapshot_json, published_at, created_at)
             VALUES (?, ?, ?, 1, 'Draft', ?, ?, 'Initial draft created', '{}', ?, NULL, ?)`,
            [newId('sver'), actor.workspaceId, newPlanId, actor.coachId, actor.coachName, JSON.stringify({ plan: planRow, items: insertedItems }), now]
          );
          await writeAudit(tx, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'plan.create', entityType: 'plan', entityId: newPlanId, detail: { title, studentId } });
          return { plan: { ...planRow, safety_status: analysis.safetyStatus, items: insertedItems }, analysis };
        });

        return secure(j(201, { ok: true, plan: result.plan, stackAnalysis: result.analysis }));
      }

      if (method === 'PUT' && planId && !parts[2]) {
        if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
        const existing = await db.get(`SELECT * FROM supplement_plans WHERE id = ? AND workspace_id = ?`, [planId, actor.workspaceId]);
        if (!existing) return secure(j(404, { ok: false, error: 'not-found' }));
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());

        const now = new Date().toISOString();
        const libMaps = await loadLibraryMaps(db, actor.workspaceId);
        const prevItems = await db.all(`SELECT * FROM supplement_plan_items WHERE plan_id = ? AND version = ? ORDER BY sort_order ASC`, [planId, existing.active_version]);
        const wasPublished = Number(existing.published_version) > 0 || existing.status !== 'Draft';
        const nextVersion = wasPublished ? Number(existing.active_version) + 1 : Number(existing.active_version);
        const nextStatus = wasPublished ? 'Pending Safety Review' : existing.status;

        const out = await db.transaction(async (tx) => {
          const nextTitle = cleanStr(body?.title ?? existing.title, 160);
          const nextGoal = cleanStr(body?.goal ?? existing.goal, 160);
          const nextTz = cleanStr(body?.timezone ?? existing.timezone, 60);
          const nextStart = cleanStr(body?.start_date ?? existing.start_date, 20);
          const nextEnd = cleanStr(body?.end_date ?? existing.end_date, 20);
          const nextDur = Math.max(1, Number(body?.duration_days ?? existing.duration_days) || 28);
          const nextSync = body?.training_sync_enabled !== undefined ? (body.training_sync_enabled ? 1 : 0) : existing.training_sync_enabled;
          const nextNotes = cleanStr(body?.coach_notes ?? existing.coach_notes, 2000);

          await tx.run(
            `UPDATE supplement_plans SET
              title = ?, goal = ?, status = ?, active_version = ?, timezone = ?,
              start_date = ?, end_date = ?, duration_days = ?, training_sync_enabled = ?,
              coach_notes = ?, updated_at = ?
             WHERE id = ? AND workspace_id = ?`,
            [nextTitle, nextGoal, nextStatus, nextVersion, nextTz, nextStart, nextEnd, nextDur, nextSync, nextNotes, now, planId, actor.workspaceId]
          );

          if (!wasPublished) {
            await tx.run(`DELETE FROM supplement_plan_items WHERE plan_id = ? AND version = ?`, [planId, nextVersion]);
          }
          const itemsIn = Array.isArray(body?.items) ? body.items : prevItems;
          const nextItems = [];
          for (let idx = 0; idx < itemsIn.length; idx++) {
            const it = itemsIn[idx];
            if (!it || !cleanStr(it.display_name, 160)) continue;
            const itemId = newId('sitem');
            const timing = TIMING_OPTIONS.includes(it.timing) ? it.timing : 'Morning';
            const trJson = typeof it.training_day_schedule_json === 'string' ? it.training_day_schedule_json : JSON.stringify(it.training_day_schedule || {});
            const rsJson = typeof it.rest_day_schedule_json === 'string' ? it.rest_day_schedule_json : JSON.stringify(it.rest_day_schedule || {});
            await tx.run(
              `INSERT INTO supplement_plan_items (
                id, plan_id, workspace_id, version, item_type, ingredient_id, product_id,
                display_name, serving_amount, amount_value, unit, frequency, timing,
                custom_time, duration_days, start_date, end_date,
                training_day_schedule_json, rest_day_schedule_json, instructions,
                coach_notes, label_reference, safety_review_status, sort_order, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                itemId, planId, actor.workspaceId, nextVersion,
                it.item_type === 'product' ? 'product' : 'ingredient',
                it.ingredient_id ? cleanStr(it.ingredient_id, 80) : null,
                it.product_id ? cleanStr(it.product_id, 80) : null,
                cleanStr(it.display_name, 160),
                Number(it.serving_amount) > 0 ? Number(it.serving_amount) : 1,
                it.amount_value != null && it.amount_value !== '' ? Number(it.amount_value) : null,
                cleanStr(it.unit || 'g', 20),
                cleanStr(it.frequency || 'Daily', 60),
                timing,
                cleanStr(it.custom_time || '', 30),
                it.duration_days ? Number(it.duration_days) : null,
                cleanStr(it.start_date || '', 20),
                cleanStr(it.end_date || '', 20),
                trJson, rsJson,
                cleanStr(it.instructions || '', 1000),
                cleanStr(it.coach_notes || '', 1000),
                cleanStr(it.label_reference || '', 300),
                cleanStr(it.safety_review_status || 'pending', 30),
                idx, now, now
              ]
            );
            nextItems.push({
              id: itemId, plan_id: planId, workspace_id: actor.workspaceId, version: nextVersion,
              item_type: it.item_type === 'product' ? 'product' : 'ingredient',
              ingredient_id: it.ingredient_id || null, product_id: it.product_id || null,
              display_name: cleanStr(it.display_name, 160),
              serving_amount: Number(it.serving_amount) > 0 ? Number(it.serving_amount) : 1,
              amount_value: it.amount_value != null && it.amount_value !== '' ? Number(it.amount_value) : null,
              unit: cleanStr(it.unit || 'g', 20), frequency: cleanStr(it.frequency || 'Daily', 60),
              timing, custom_time: cleanStr(it.custom_time || '', 30),
              duration_days: it.duration_days ? Number(it.duration_days) : null,
              start_date: cleanStr(it.start_date || '', 20), end_date: cleanStr(it.end_date || '', 20),
              training_day_schedule_json: trJson, rest_day_schedule_json: rsJson,
              instructions: cleanStr(it.instructions || '', 1000), coach_notes: cleanStr(it.coach_notes || '', 1000),
              label_reference: cleanStr(it.label_reference || '', 300), sort_order: idx
            });
          }

          const updatedPlan = await tx.get(`SELECT * FROM supplement_plans WHERE id = ?`, [planId]);
          const { analysis } = await runPlanStackCheck(tx, actor, updatedPlan, nextItems, libMaps);
          await tx.run(`UPDATE supplement_plans SET safety_status = ? WHERE id = ?`, [analysis.safetyStatus, planId]);
          await tx.run(
            `INSERT INTO supplement_stacks (id, workspace_id, plan_id, student_id, version, highest_severity, findings_json, totals_json, disclaimer, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [newId('sstk'), actor.workspaceId, planId, updatedPlan.student_id, nextVersion, analysis.highestSeverity, JSON.stringify(analysis.findings), JSON.stringify(analysis.totals), analysis.disclaimer, now]
          );

          const diff = comparePlanVersions({ plan: existing, items: prevItems }, { plan: updatedPlan, items: nextItems });
          const changeSummary = cleanStr(body?.change_summary || (wasPublished ? `Version ${nextVersion} created for review` : 'Draft updated'), 300);
          await tx.run(
            `INSERT INTO supplement_versions (id, workspace_id, plan_id, version, status, editor_id, editor_name, change_summary, diff_json, snapshot_json, published_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
             ON CONFLICT(plan_id, version) DO UPDATE SET
               status = excluded.status, editor_id = excluded.editor_id, editor_name = excluded.editor_name,
               change_summary = excluded.change_summary, diff_json = excluded.diff_json, snapshot_json = excluded.snapshot_json`,
            [newId('sver'), actor.workspaceId, planId, nextVersion, nextStatus, actor.coachId, actor.coachName, changeSummary, JSON.stringify(diff), JSON.stringify({ plan: updatedPlan, items: nextItems }), now]
          );

          await writeAudit(tx, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: wasPublished ? 'plan.new_version' : 'plan.update_draft', entityType: 'plan', entityId: planId, detail: { version: nextVersion } });
          return { plan: { ...updatedPlan, safety_status: analysis.safetyStatus, items: nextItems }, analysis, diff };
        });

        return secure(j(200, { ok: true, plan: out.plan, stackAnalysis: out.analysis, diff: out.diff }));
      }

      if (method === 'POST' && planId && parts[2] === 'transition') {
        const plan = await db.get(`SELECT * FROM supplement_plans WHERE id = ? AND workspace_id = ?`, [planId, actor.workspaceId]);
        if (!plan) return secure(j(404, { ok: false, error: 'not-found' }));
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());

        const targetStatus = cleanStr(body?.status, 40);
        if (!PLAN_STATUSES.includes(targetStatus)) return secure(j(400, { ok: false, error: 'invalid-status' }));

        if (actor.role === 'student') {
          if (String(plan.student_id) !== actor.studentId || targetStatus !== 'Student Acknowledged' || plan.status !== 'Coach Approved') {
            return secure(j(403, { ok: false, error: 'forbidden' }));
          }
        } else {
          const allowed = ALLOWED_TRANSITIONS[plan.status] || [];
          if (!allowed.includes(targetStatus)) {
            return secure(j(409, { ok: false, error: 'invalid-transition', from: plan.status, to: targetStatus, allowed }));
          }
        }

        const items = await db.all(`SELECT * FROM supplement_plan_items WHERE plan_id = ? AND version = ? ORDER BY sort_order ASC`, [planId, plan.active_version]);
        if (['Pending Safety Review', 'Coach Approved', 'Active'].includes(targetStatus)) {
          const check = validatePlanForSubmission(plan, items);
          if (!check.valid) return secure(j(400, { ok: false, error: 'validation-failed', details: check.errors }));
        }

        const libMaps = await loadLibraryMaps(db, actor.workspaceId);
        const { analysis } = await runPlanStackCheck(db, actor, plan, items, libMaps);

        // Safety enforcement: serious unresolved safety alert blocks activation / coach approval
        const pendingReviews = await db.all(
          `SELECT * FROM supplement_reviews WHERE plan_id = ? AND workspace_id = ? AND status = 'pending'`,
          [planId, actor.workspaceId]
        );
        const unresolvedSerious = pendingReviews.some((r) => r.severity === 'professional_review') ||
          (analysis.highestSeverity === 'professional_review' && !body?.safety_review_confirmed);

        if (['Coach Approved', 'Active'].includes(targetStatus) && unresolvedSerious) {
          return secure(j(409, {
            ok: false,
            error: 'safety-review-required',
            message: 'A serious unresolved safety alert requires completion of a Safety Center / Review Center evaluation before activating this plan.',
            findings: analysis.findings.filter((f) => f.severity === 'professional_review')
          }));
        }

        const now = new Date().toISOString();
        const isPublishing = ['Coach Approved', 'Active'].includes(targetStatus);
        const publishedVersion = isPublishing ? Number(plan.active_version) : Number(plan.published_version || 0);

        const updatedPlan = await db.transaction(async (tx) => {
          await tx.run(
            `UPDATE supplement_plans SET
              status = ?, published_version = ?, safety_status = ?,
              student_acknowledged_at = ?, student_acknowledged_version = ?,
              archived_at = ?, updated_at = ?
             WHERE id = ? AND workspace_id = ?`,
            [
              targetStatus, publishedVersion, analysis.safetyStatus,
              targetStatus === 'Student Acknowledged' ? now : plan.student_acknowledged_at,
              targetStatus === 'Student Acknowledged' ? Number(plan.active_version) : plan.student_acknowledged_version,
              targetStatus === 'Archived' ? now : plan.archived_at,
              now, planId, actor.workspaceId
            ]
          );

          if (targetStatus === 'Pending Safety Review' && analysis.highestSeverity === 'professional_review' && !pendingReviews.length) {
            await tx.run(
              `INSERT INTO supplement_reviews (id, workspace_id, plan_id, student_id, review_type, status, severity, summary, guidance, created_at)
               VALUES (?, ?, ?, ?, 'safety', 'pending', 'professional_review', ?, ?, ?)`,
              [
                newId('srev'), actor.workspaceId, planId, String(plan.student_id),
                analysis.findings.find((f) => f.severity === 'professional_review')?.title || 'Professional review required',
                'Review with a qualified healthcare professional before activating this plan.',
                now
              ]
            );
          }

          const fresh = await tx.get(`SELECT * FROM supplement_plans WHERE id = ?`, [planId]);
          await syncSchedulesForPlan(tx, fresh, items);

          await tx.run(
            `INSERT INTO supplement_versions (id, workspace_id, plan_id, version, status, editor_id, editor_name, change_summary, diff_json, snapshot_json, published_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?)
             ON CONFLICT(plan_id, version) DO UPDATE SET
               status = excluded.status, published_at = COALESCE(excluded.published_at, supplement_versions.published_at), snapshot_json = excluded.snapshot_json`,
            [
              newId('sver'), actor.workspaceId, planId, Number(plan.active_version), targetStatus,
              actor.role === 'coach' ? actor.coachId : actor.studentId,
              actor.role === 'coach' ? actor.coachName : actor.studentName,
              cleanStr(body?.note || `Transitioned to ${targetStatus}`, 300),
              JSON.stringify({ plan: fresh, items }),
              isPublishing ? now : null,
              now
            ]
          );

          if (isPublishing) {
            await tx.run(
              `INSERT INTO supplement_notifications (id, workspace_id, recipient_role, recipient_id, plan_id, notif_type, title, body, severity, is_read, created_at)
               VALUES (?, ?, 'student', ?, ?, 'plan_published', ?, ?, 'info', 0, ?)`,
              [newId('sntf'), actor.workspaceId, String(plan.student_id), planId, `Supplement Plan ${targetStatus}`, `${plan.title} is now ${targetStatus}.`, now]
            );
          }

          await writeAudit(tx, {
            workspaceId: actor.workspaceId,
            actorRole: actor.role,
            actorId: actor.role === 'coach' ? actor.coachId : actor.studentId,
            action: 'plan.transition',
            entityType: 'plan',
            entityId: planId,
            detail: { from: plan.status, to: targetStatus, version: plan.active_version }
          });

          return fresh;
        });

        return secure(j(200, { ok: true, plan: { ...updatedPlan, items }, stackAnalysis: analysis }));
      }
    }

    // 7. Smart Schedule
    if (method === 'GET' && parts[0] === 'schedule') {
      const targetStudentId = actor.role === 'student' ? actor.studentId : cleanStr(url.searchParams.get('studentId') || '', 60);
      if (!targetStudentId) return secure(j(400, { ok: false, error: 'student-required' }));
      const dayType = cleanStr(url.searchParams.get('dayType') || 'training', 20) === 'rest' ? 'rest' : 'training';
      const dateIso = cleanStr(url.searchParams.get('date') || new Date().toISOString().slice(0, 10), 20);

      const plans = await db.all(
        `SELECT * FROM supplement_plans WHERE workspace_id = ? AND student_id = ?`,
        [actor.workspaceId, targetStudentId]
      );
      const items = await db.all(
        `SELECT i.* FROM supplement_plan_items i
         JOIN supplement_plans p ON p.id = i.plan_id
         WHERE p.workspace_id = ? AND p.student_id = ? ORDER BY i.sort_order ASC`,
        [actor.workspaceId, targetStudentId]
      );
      const logs = await db.all(
        `SELECT * FROM supplement_logs WHERE workspace_id = ? AND student_id = ? AND scheduled_date = ?`,
        [actor.workspaceId, targetStudentId, dateIso]
      );
      const slots = buildScheduleSlots({ plans, items, dayType, dateIso, logs });
      return secure(j(200, { ok: true, studentId: targetStudentId, date: dateIso, dayType, slots }));
    }

    // 8. Stack Manager
    if (parts[0] === 'stacks') {
      if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
      if (method === 'POST' && parts[1] === 'analyze') {
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const planId = cleanStr(body?.plan_id || '', 80);
        const studentId = cleanStr(body?.student_id || '', 80);
        let items = [];
        let plan = null;
        if (planId) {
          plan = await db.get(`SELECT * FROM supplement_plans WHERE id = ? AND workspace_id = ?`, [planId, actor.workspaceId]);
          if (!plan) return secure(j(404, { ok: false, error: 'not-found' }));
          items = await db.all(`SELECT * FROM supplement_plan_items WHERE plan_id = ? AND version = ? ORDER BY sort_order ASC`, [planId, plan.active_version]);
        } else if (studentId) {
          const activePlans = await db.all(
            `SELECT * FROM supplement_plans WHERE workspace_id = ? AND student_id = ? AND status IN ('Active','Student Acknowledged','Coach Approved')`,
            [actor.workspaceId, studentId]
          );
          for (const p of activePlans) {
            const pItems = await db.all(`SELECT * FROM supplement_plan_items WHERE plan_id = ? AND version = ?`, [p.id, p.active_version]);
            items.push(...pItems);
          }
          plan = { student_id: studentId, active_version: 1 };
        } else {
          return secure(j(400, { ok: false, error: 'plan-or-student-required' }));
        }
        const libMaps = await loadLibraryMaps(db, actor.workspaceId);
        const { analysis } = await runPlanStackCheck(db, actor, plan, items, libMaps);
        const stackId = newId('sstk');
        const now = new Date().toISOString();
        await db.run(
          `INSERT INTO supplement_stacks (id, workspace_id, plan_id, student_id, version, highest_severity, findings_json, totals_json, disclaimer, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [stackId, actor.workspaceId, planId || null, String(plan.student_id), Number(plan.active_version || 1), analysis.highestSeverity, JSON.stringify(analysis.findings), JSON.stringify(analysis.totals), analysis.disclaimer, now]
        );
        return secure(j(200, { ok: true, id: stackId, analysis }));
      }
      if (method === 'POST' && parts[1] && parts[2] === 'acknowledge') {
        const stackId = parts[1];
        const existing = await db.get(`SELECT * FROM supplement_stacks WHERE id = ? AND workspace_id = ?`, [stackId, actor.workspaceId]);
        if (!existing) return secure(j(404, { ok: false, error: 'not-found' }));
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const now = new Date().toISOString();
        const doc = cleanStr(body?.documentation || '', 1500);
        await db.run(
          `UPDATE supplement_stacks SET acknowledged_by = ?, acknowledged_at = ?, coach_documentation = ? WHERE id = ? AND workspace_id = ?`,
          [actor.coachName, now, doc, stackId, actor.workspaceId]
        );
        await writeAudit(db, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'stack.acknowledge', entityType: 'stack', entityId: stackId });
        return secure(j(200, { ok: true, id: stackId, acknowledged_at: now }));
      }
    }

    // 9. Safety Center
    if (parts[0] === 'safety') {
      if (method === 'GET' && !parts[1]) {
        if (actor.role === 'student') {
          const row = await db.get(`SELECT id, workspace_id, student_id, allergies_json, safety_status, last_reviewed_at, updated_at FROM supplement_student_safety WHERE workspace_id = ? AND student_id = ?`, [actor.workspaceId, actor.studentId]);
          return secure(j(200, { ok: true, profile: formatStudentSafety(row) }));
        }
        const profiles = (await db.all(`SELECT * FROM supplement_student_safety WHERE workspace_id = ?`, [actor.workspaceId])).map(formatStudentSafety);
        const rules = await db.all(`SELECT * FROM supplement_safety_rules WHERE workspace_id IS NULL OR workspace_id = ? ORDER BY is_active DESC, rule_date DESC`, [actor.workspaceId]);
        const reviews = await db.all(`SELECT * FROM supplement_reviews WHERE workspace_id = ? ORDER BY created_at DESC`, [actor.workspaceId]);
        return secure(j(200, { ok: true, profiles, rules, reviews }));
      }

      if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));

      if (method === 'PUT' && parts[1] === 'student' && parts[2]) {
        const studentId = cleanStr(parts[2], 60);
        if (!actor.clients.some((c) => String(c.id) === studentId)) return secure(j(404, { ok: false, error: 'student-not-found' }));
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const now = new Date().toISOString();
        const status = ['clear', 'caution', 'professional_review'].includes(body?.safety_status) ? body.safety_status : 'clear';
        await db.run(
          `INSERT INTO supplement_student_safety (
            id, workspace_id, student_id, allergies_json, medications_json, health_disclosures_json,
            contraindications_json, adverse_reactions_json, safety_notes, safety_status, last_reviewed_by, last_reviewed_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(workspace_id, student_id) DO UPDATE SET
            allergies_json = excluded.allergies_json,
            medications_json = excluded.medications_json,
            health_disclosures_json = excluded.health_disclosures_json,
            contraindications_json = excluded.contraindications_json,
            adverse_reactions_json = excluded.adverse_reactions_json,
            safety_notes = excluded.safety_notes,
            safety_status = excluded.safety_status,
            last_reviewed_by = excluded.last_reviewed_by,
            last_reviewed_at = excluded.last_reviewed_at,
            updated_at = excluded.updated_at`,
          [
            newId('ssaf'), actor.workspaceId, studentId,
            JSON.stringify(cleanArr(body?.allergies)),
            JSON.stringify(cleanArr(body?.medications)),
            JSON.stringify(cleanArr(body?.health_disclosures)),
            JSON.stringify(cleanArr(body?.contraindications)),
            JSON.stringify(Array.isArray(body?.adverse_reactions) ? body.adverse_reactions.slice(0, 30) : []),
            cleanStr(body?.safety_notes || '', 2000),
            status, actor.coachName, now, now
          ]
        );
        await writeAudit(db, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'safety.update_student', entityType: 'student_safety', entityId: studentId, detail: { status } });
        const saved = await db.get(`SELECT * FROM supplement_student_safety WHERE workspace_id = ? AND student_id = ?`, [actor.workspaceId, studentId]);
        return secure(j(200, { ok: true, profile: formatStudentSafety(saved) }));
      }

      if (method === 'POST' && parts[1] === 'review') {
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const reviewId = cleanStr(body?.review_id || '', 80);
        const planId = cleanStr(body?.plan_id || '', 80);
        const decision = cleanStr(body?.status || 'resolved', 30);
        const notes = cleanStr(body?.decision_notes || '', 1500);
        const now = new Date().toISOString();

        await db.transaction(async (tx) => {
          if (reviewId) {
            await tx.run(
              `UPDATE supplement_reviews SET status = ?, reviewer_id = ?, reviewer_name = ?, decision_notes = ?, resolved_at = ?
               WHERE id = ? AND workspace_id = ?`,
              [decision, actor.coachId, actor.coachName, notes, now, reviewId, actor.workspaceId]
            );
          } else if (planId) {
            const p = await tx.get(`SELECT * FROM supplement_plans WHERE id = ? AND workspace_id = ?`, [planId, actor.workspaceId]);
            if (p) {
              await tx.run(
                `UPDATE supplement_reviews SET status = ?, reviewer_id = ?, reviewer_name = ?, decision_notes = ?, resolved_at = ?
                 WHERE plan_id = ? AND workspace_id = ? AND status = 'pending'`,
                [decision, actor.coachId, actor.coachName, notes, now, planId, actor.workspaceId]
              );
              await tx.run(
                `INSERT INTO supplement_reviews (id, workspace_id, plan_id, student_id, review_type, status, severity, summary, guidance, reviewer_id, reviewer_name, decision_notes, created_at, resolved_at)
                 VALUES (?, ?, ?, ?, 'safety', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [newId('srev'), actor.workspaceId, planId, String(p.student_id), decision, cleanStr(body?.severity || 'caution', 30), cleanStr(body?.summary || 'Coach safety review completed', 300), cleanStr(body?.guidance || '', 400), actor.coachId, actor.coachName, notes, now, now]
              );
            }
          }
          await writeAudit(tx, { workspaceId: actor.workspaceId, actorRole: 'coach', actorId: actor.coachId, action: 'safety.review_complete', entityType: 'review', entityId: reviewId || planId, detail: { decision } });
        });
        return secure(j(200, { ok: true }));
      }

      if ((method === 'POST' || method === 'PUT') && parts[1] === 'rules') {
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const ruleId = parts[2] || newId('rule');
        const now = new Date().toISOString();
        const title = cleanStr(body?.title, 180);
        const ingKey = cleanStr(body?.ingredient_key, 80);
        if (!title || !ingKey) return secure(j(400, { ok: false, error: 'missing-rule-fields' }));
        if (method === 'PUT' && parts[2]) {
          const ex = await db.get(`SELECT * FROM supplement_safety_rules WHERE id = ?`, [ruleId]);
          if (!ex || (ex.workspace_id && ex.workspace_id !== actor.workspaceId)) return secure(j(403, { ok: false, error: 'forbidden' }));
          if (!ex.workspace_id) return secure(j(403, { ok: false, error: 'cannot-edit-global-rule' }));
          await db.run(
            `UPDATE supplement_safety_rules SET rule_type = ?, ingredient_key = ?, interacts_with = ?, limit_value = ?, limit_unit = ?, severity = ?, title = ?, explanation = ?, guidance = ?, source = ?, rule_date = ?, is_active = ?, updated_by_coach_id = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`,
            [cleanStr(body?.rule_type || ex.rule_type, 40), ingKey, cleanStr(body?.interacts_with || '', 200), body?.limit_value != null ? Number(body.limit_value) : null, cleanStr(body?.limit_unit || '', 20), cleanStr(body?.severity || 'caution', 30), title, cleanStr(body?.explanation || '', 1000), cleanStr(body?.guidance || '', 800), cleanStr(body?.source || 'Coach Custom Rule', 200), cleanStr(body?.rule_date || now.slice(0, 10), 20), body?.is_active === false ? 0 : 1, actor.coachId, now, ruleId, actor.workspaceId]
          );
        } else {
          await db.run(
            `INSERT INTO supplement_safety_rules (id, workspace_id, rule_type, ingredient_id, ingredient_key, interacts_with, limit_value, limit_unit, severity, title, explanation, guidance, source, rule_date, is_active, updated_by_coach_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
            [ruleId, actor.workspaceId, cleanStr(body?.rule_type || 'upper_limit', 40), body?.ingredient_id ? cleanStr(body.ingredient_id, 80) : null, ingKey, cleanStr(body?.interacts_with || '', 200), body?.limit_value != null && body.limit_value !== '' ? Number(body.limit_value) : null, cleanStr(body?.limit_unit || '', 20), cleanStr(body?.severity || 'caution', 30), title, cleanStr(body?.explanation || '', 1000), cleanStr(body?.guidance || '', 800), cleanStr(body?.source || 'Coach Workspace Safety Rule', 200), cleanStr(body?.rule_date || now.slice(0, 10), 20), actor.coachId, now, now]
          );
        }
        const saved = await db.get(`SELECT * FROM supplement_safety_rules WHERE id = ?`, [ruleId]);
        return secure(j(200, { ok: true, rule: saved }));
      }
    }

    // 10. Student Adherence Logs (duplicate-protected, RBAC enforced)
    if (method === 'POST' && parts[0] === 'logs') {
      const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
      if (big) return secure(tooLarge(MAX_BODY_BYTES));
      if (bad) return secure(badJson());

      const planId = cleanStr(body?.plan_id, 80);
      const itemId = cleanStr(body?.plan_item_id, 80);
      const scheduledDate = cleanStr(body?.scheduled_date || new Date().toISOString().slice(0, 10), 20);
      const timing = cleanStr(body?.timing || 'Morning', 60);
      const status = cleanStr(body?.status, 30);
      const idempKey = cleanStr(body?.idempotency_key || '', 120) || null;

      if (!planId || !itemId || !LOG_STATUSES.includes(status)) {
        return secure(j(400, { ok: false, error: 'invalid-log-payload' }));
      }
      const plan = await db.get(`SELECT * FROM supplement_plans WHERE id = ? AND workspace_id = ?`, [planId, actor.workspaceId]);
      if (!plan) return secure(j(404, { ok: false, error: 'plan-not-found' }));
      if (actor.role === 'student' && String(plan.student_id) !== actor.studentId) {
        return secure(j(403, { ok: false, error: 'forbidden' }));
      }
      if (actor.role === 'student' && ['Draft', 'Pending Safety Review'].includes(plan.status)) {
        return secure(j(403, { ok: false, error: 'plan-not-published' }));
      }

      if (idempKey) {
        const dup = await db.get(`SELECT * FROM supplement_logs WHERE idempotency_key = ? AND workspace_id = ?`, [idempKey, actor.workspaceId]);
        if (dup) return secure(j(200, { ok: true, duplicate: true, log: dup }));
      }

      const now = new Date().toISOString();
      const logId = newId('slog');
      const completedAt = status === 'Taken' ? cleanStr(body?.completed_at || now, 40) : null;
      await db.run(
        `INSERT INTO supplement_logs (id, workspace_id, plan_id, plan_item_id, student_id, scheduled_date, timing, day_type, status, completed_at, notes, idempotency_key, recorded_by_role, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, student_id, plan_item_id, scheduled_date, timing) DO UPDATE SET
           status = excluded.status, completed_at = excluded.completed_at, notes = excluded.notes,
           day_type = excluded.day_type, idempotency_key = excluded.idempotency_key, updated_at = excluded.updated_at`,
        [
          logId, actor.workspaceId, planId, itemId, String(plan.student_id), scheduledDate, timing,
          cleanStr(body?.day_type || 'training', 20), status, completedAt, cleanStr(body?.notes || '', 600),
          idempKey, actor.role, now, now
        ]
      );
      const saved = await db.get(
        `SELECT * FROM supplement_logs WHERE workspace_id = ? AND student_id = ? AND plan_item_id = ? AND scheduled_date = ? AND timing = ?`,
        [actor.workspaceId, String(plan.student_id), itemId, scheduledDate, timing]
      );
      return secure(j(200, { ok: true, log: saved }));
    }

    // 11. Student Feedback & Adverse Reaction Reporting
    if (method === 'POST' && parts[0] === 'feedback') {
      const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
      if (big) return secure(tooLarge(MAX_BODY_BYTES));
      if (bad) return secure(badJson());

      const planId = cleanStr(body?.plan_id, 80);
      const plan = await db.get(`SELECT * FROM supplement_plans WHERE id = ? AND workspace_id = ?`, [planId, actor.workspaceId]);
      if (!plan) return secure(j(404, { ok: false, error: 'plan-not-found' }));
      if (actor.role === 'student' && String(plan.student_id) !== actor.studentId) {
        return secure(j(403, { ok: false, error: 'forbidden' }));
      }

      const idempKey = cleanStr(body?.idempotency_key || '', 120) || null;
      if (idempKey) {
        const dup = await db.get(`SELECT * FROM supplement_feedback WHERE idempotency_key = ? AND workspace_id = ?`, [idempKey, actor.workspaceId]);
        if (dup) return secure(j(200, { ok: true, duplicate: true, feedback: dup }));
      }

      const adverse = !!body?.adverse_reaction_reported;
      const discomfort = !!body?.discomfort_reported;
      const severity = ['none', 'mild', 'moderate', 'severe'].includes(body?.severity) ? body.severity : (adverse ? 'moderate' : 'none');
      const seriousFlag = adverse || severity === 'moderate' || severity === 'severe';
      const now = new Date().toISOString();
      const fbId = newId('sfb');

      await db.transaction(async (tx) => {
        await tx.run(
          `INSERT INTO supplement_feedback (
            id, workspace_id, plan_id, plan_item_id, student_id, feedback_date,
            discomfort_reported, adverse_reaction_reported, severity, sleep_feedback,
            digestive_feedback, general_feedback, flagged_for_review, idempotency_key, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            fbId, actor.workspaceId, planId, body?.plan_item_id ? cleanStr(body.plan_item_id, 80) : null,
            String(plan.student_id), cleanStr(body?.feedback_date || now.slice(0, 10), 20),
            discomfort ? 1 : 0, adverse ? 1 : 0, severity,
            cleanStr(body?.sleep_feedback || '', 400),
            cleanStr(body?.digestive_feedback || '', 400),
            cleanStr(body?.general_feedback || '', 1000),
            seriousFlag ? 1 : 0, idempKey, now
          ]
        );

        // If potentially serious adverse reaction: flag plan Under Review & notify coach — NEVER change doses automatically
        if (seriousFlag) {
          if (plan.status === 'Active' || plan.status === 'Student Acknowledged' || plan.status === 'Coach Approved') {
            await tx.run(`UPDATE supplement_plans SET status = 'Under Review', updated_at = ? WHERE id = ? AND workspace_id = ?`, [now, planId, actor.workspaceId]);
          }
          await tx.run(
            `INSERT INTO supplement_reviews (id, workspace_id, plan_id, student_id, review_type, status, severity, summary, guidance, created_at)
             VALUES (?, ?, ?, ?, 'adverse_reaction', 'pending', 'professional_review', ?, ?, ?)`,
            [
              newId('srev'), actor.workspaceId, planId, String(plan.student_id),
              `Student reported ${severity} adverse reaction / discomfort`,
              'Plan flagged Under Review. Advise the student to stop the suspected item and seek qualified healthcare evaluation if symptoms persist or are severe.',
              now
            ]
          );
          await tx.run(
            `INSERT INTO supplement_notifications (id, workspace_id, recipient_role, recipient_id, plan_id, notif_type, title, body, severity, is_read, created_at)
             VALUES (?, ?, 'coach', '*', ?, 'adverse_reaction', ?, ?, 'critical', 0, ?)`,
            [
              newId('sntf'), actor.workspaceId, planId,
              'Adverse Reaction Flagged for Review',
              `${actor.studentName || 'Student'} reported ${severity} adverse reaction on "${plan.title}".`,
              now
            ]
          );
        }
        await writeAudit(tx, { workspaceId: actor.workspaceId, actorRole: actor.role, actorId: actor.role === 'coach' ? actor.coachId : actor.studentId, action: 'feedback.submit', entityType: 'feedback', entityId: fbId, detail: { seriousFlag, severity } });
      });

      const saved = await db.get(`SELECT * FROM supplement_feedback WHERE id = ?`, [fbId]);
      return secure(j(201, {
        ok: true,
        feedback: saved,
        flaggedForReview: seriousFlag,
        medicalGuidance: seriousFlag ? 'If you are experiencing an adverse reaction, stop taking the suspected supplement and seek evaluation from a qualified healthcare professional.' : ''
      }));
    }

    // 12. Analytics & Adherence Intelligence (Coach only for workspace; student only for own adherence)
    if (method === 'GET' && parts[0] === 'analytics') {
      const filters = {
        from: cleanStr(url.searchParams.get('from') || '', 20),
        to: cleanStr(url.searchParams.get('to') || '', 20),
        studentId: actor.role === 'student' ? actor.studentId : cleanStr(url.searchParams.get('studentId') || '', 60),
        ingredientId: cleanStr(url.searchParams.get('ingredientId') || '', 80),
        status: cleanStr(url.searchParams.get('status') || 'All', 40),
        dayType: cleanStr(url.searchParams.get('dayType') || 'all', 20)
      };
      const [plans, items, logs, feedback, versions] = await Promise.all([
        db.all(`SELECT * FROM supplement_plans WHERE workspace_id = ?`, [actor.workspaceId]),
        db.all(`SELECT * FROM supplement_plan_items WHERE workspace_id = ?`, [actor.workspaceId]),
        db.all(`SELECT * FROM supplement_logs WHERE workspace_id = ?`, [actor.workspaceId]),
        db.all(`SELECT * FROM supplement_feedback WHERE workspace_id = ?`, [actor.workspaceId]),
        actor.role === 'coach' ? db.all(`SELECT * FROM supplement_versions WHERE workspace_id = ?`, [actor.workspaceId]) : Promise.resolve([])
      ]);
      const analytics = computeAnalytics({ plans, items, logs, feedback, versions, filters });
      const intelligence = actor.role === 'coach' ? analyzeAdherencePatterns({ logs, items, feedback }) : [];
      return secure(j(200, { ok: true, analytics, intelligence }));
    }

    // 13. Experiment Journals (Coach only)
    if (parts[0] === 'journals') {
      if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
      if (method === 'GET') {
        const journals = await db.all(`SELECT * FROM supplement_experiment_journals WHERE workspace_id = ? ORDER BY updated_at DESC`, [actor.workspaceId]);
        return secure(j(200, { ok: true, journals }));
      }
      if (method === 'POST') {
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const studentId = cleanStr(body?.student_id, 60);
        const title = cleanStr(body?.title, 160);
        if (!studentId || !title) return secure(j(400, { ok: false, error: 'missing-journal-fields' }));
        const now = new Date().toISOString();
        const jId = newId('sjrn');
        await db.run(
          `INSERT INTO supplement_experiment_journals (id, workspace_id, student_id, plan_id, coach_id, title, goal, start_date, observation_period_days, baseline_json, measurements_json, student_feedback, coach_notes, final_review, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
          [jId, actor.workspaceId, studentId, body?.plan_id ? cleanStr(body.plan_id, 80) : null, actor.coachId, title, cleanStr(body?.goal || '', 400), cleanStr(body?.start_date || now.slice(0, 10), 20), Math.max(1, Number(body?.observation_period_days) || 28), JSON.stringify(body?.baseline || {}), JSON.stringify(Array.isArray(body?.measurements) ? body.measurements : []), cleanStr(body?.student_feedback || '', 1500), cleanStr(body?.coach_notes || '', 2000), cleanStr(body?.final_review || '', 2000), now, now]
        );
        const saved = await db.get(`SELECT * FROM supplement_experiment_journals WHERE id = ?`, [jId]);
        return secure(j(201, { ok: true, journal: saved }));
      }
      if (method === 'PUT' && parts[1]) {
        const jId = parts[1];
        const existing = await db.get(`SELECT * FROM supplement_experiment_journals WHERE id = ? AND workspace_id = ?`, [jId, actor.workspaceId]);
        if (!existing) return secure(j(404, { ok: false, error: 'not-found' }));
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const now = new Date().toISOString();
        await db.run(
          `UPDATE supplement_experiment_journals SET title = ?, goal = ?, observation_period_days = ?, baseline_json = ?, measurements_json = ?, student_feedback = ?, coach_notes = ?, final_review = ?, status = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`,
          [
            cleanStr(body?.title ?? existing.title, 160),
            cleanStr(body?.goal ?? existing.goal, 400),
            Math.max(1, Number(body?.observation_period_days ?? existing.observation_period_days) || 28),
            JSON.stringify(body?.baseline !== undefined ? body.baseline : safeJsonParse(existing.baseline_json, {})),
            JSON.stringify(body?.measurements !== undefined ? body.measurements : safeJsonParse(existing.measurements_json, [])),
            cleanStr(body?.student_feedback ?? existing.student_feedback, 1500),
            cleanStr(body?.coach_notes ?? existing.coach_notes, 2000),
            cleanStr(body?.final_review ?? existing.final_review, 2000),
            cleanStr(body?.status ?? existing.status, 30),
            now, jId, actor.workspaceId
          ]
        );
        const saved = await db.get(`SELECT * FROM supplement_experiment_journals WHERE id = ?`, [jId]);
        return secure(j(200, { ok: true, journal: saved }));
      }
    }

    // 14. Settings & Audit & Notifications
    if (parts[0] === 'settings') {
      if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
      if (method === 'GET') {
        const row = await db.get(`SELECT * FROM supplement_settings WHERE workspace_id = ?`, [actor.workspaceId]);
        return secure(j(200, { ok: true, settings: row || { workspace_id: actor.workspaceId, default_timezone: 'UTC', default_reminder_enabled: 1, default_reminder_offset_min: 0, require_safety_ack: 1, data_retention_days: 365, commerce_metadata_enabled: 0 } }));
      }
      if (method === 'PUT') {
        const { data: body, tooLarge: big, bad } = await readJsonCapped(req, MAX_BODY_BYTES);
        if (big) return secure(tooLarge(MAX_BODY_BYTES));
        if (bad) return secure(badJson());
        const now = new Date().toISOString();
        await db.run(
          `INSERT INTO supplement_settings (workspace_id, default_timezone, default_reminder_enabled, default_reminder_offset_min, require_safety_ack, data_retention_days, commerce_metadata_enabled, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(workspace_id) DO UPDATE SET
             default_timezone = excluded.default_timezone,
             default_reminder_enabled = excluded.default_reminder_enabled,
             default_reminder_offset_min = excluded.default_reminder_offset_min,
             require_safety_ack = excluded.require_safety_ack,
             data_retention_days = excluded.data_retention_days,
             commerce_metadata_enabled = excluded.commerce_metadata_enabled,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`,
          [
            actor.workspaceId,
            cleanStr(body?.default_timezone || 'UTC', 60),
            body?.default_reminder_enabled === false ? 0 : 1,
            Number(body?.default_reminder_offset_min) || 0,
            body?.require_safety_ack === false ? 0 : 1,
            Math.max(30, Number(body?.data_retention_days) || 365),
            body?.commerce_metadata_enabled ? 1 : 0,
            actor.coachId, now
          ]
        );
        const saved = await db.get(`SELECT * FROM supplement_settings WHERE workspace_id = ?`, [actor.workspaceId]);
        return secure(j(200, { ok: true, settings: saved }));
      }
    }

    if (method === 'GET' && parts[0] === 'audit') {
      if (actor.role !== 'coach') return secure(j(403, { ok: false, error: 'forbidden' }));
      const logs = await db.all(`SELECT * FROM supplement_audit_logs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100`, [actor.workspaceId]);
      return secure(j(200, { ok: true, auditLogs: logs }));
    }

    if (method === 'POST' && parts[0] === 'notifications' && parts[1] === 'read') {
      await db.run(
        `UPDATE supplement_notifications SET is_read = 1 WHERE workspace_id = ? AND recipient_role = ? AND (? = 'coach' OR recipient_id = ?)`,
        [actor.workspaceId, actor.role, actor.role, actor.role === 'student' ? actor.studentId : '']
      );
      return secure(j(200, { ok: true }));
    }

    return secure(j(404, { ok: false, error: 'not-found' }));
  } catch (err) {
    console.error('[supplements-api]', err);
    return secure(j(500, { ok: false, error: 'internal-error' }));
  }
}

export const config = { path: '/api/supplements' };
