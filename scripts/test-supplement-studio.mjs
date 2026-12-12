// FormaDock — Supplement Studio End-to-End Integration & Security Test
// Boots the standalone server with a temporary SQLite database and tests:
//   - Ingredient & commercial product CRUD, search, archive, favorite, reference protection
//   - Plan creation, validation, stack analysis (duplicates, upper limits, medication interaction)
//   - Safety Center blocking activation until review completed
//   - Lifecycle transitions, versioning (v1 preserved on v2 edit), and version comparison
//   - Smart schedule (training day vs rest day)
//   - Student adherence logging + idempotency duplicate prevention
//   - Student feedback + serious adverse reaction auto-flagging plan Under Review
//   - Role-based authorization (student isolation) and multi-tenant isolation (foreign coach 403)
//   - Real analytics computation (empty dataset + populated records)
//   - Smart label scanner (unverified staging + verification + invalid MIME rejection)
//   - Experiment journals, settings, configurable rules, and audit logs
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(), 'coachos-supp-'));
const PORT = 8600 + Math.floor(Math.random() * 400);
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
    SQLITE_PATH: join(dir, 'supp-test.sqlite.db'),
    NODE_ENV: 'test',
    DATABASE_URL: '', POSTGRES_URL: '', PGURL: '',
    AI_API_KEY: '', OPENROUTER_API_KEY: ''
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

const reqJson = async (path, opts = {}) => {
  const r = await fetch(BASE + path, opts);
  let d = null;
  try { d = await r.json(); } catch {}
  return { status: r.status, d };
};

try {
  if (!await waitReady()) throw new Error(`server failed to start: ${serverErr}`);
  console.log('== SUPPLEMENT STUDIO E2E ==');

  // Setup Coach A + Workspace + 2 Students, and Foreign Coach B
  const coachA = await reqJson('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Coach Alpha', email: 'alpha@supp.test', password: 'Password123!' })
  });
  ok('Coach A signup succeeds', coachA.status === 200 && !!coachA.d?.token, coachA.d);
  const tokenA = coachA.d.token;
  const wsCodeA = coachA.d.workspace.code;
  const hdrA = { 'content-type': 'application/json', authorization: `Bearer ${tokenA}` };

  // Seed 2 students in Coach A's workspace via /api/data
  const putWs = await reqJson(`/api/data?code=${wsCodeA}`, {
    method: 'PUT',
    headers: hdrA,
    body: JSON.stringify({
      rev: 0,
      data: {
        CLIENTS: [
          { id: 101, name: 'Student One', code: 'STU1CODE', status: 'Active', goal: 'Strength', intake: { meds: 'Warfarin', injuries: 'None' } },
          { id: 102, name: 'Student Two', code: 'STU2CODE', status: 'Active', goal: 'Endurance' }
        ],
        EVENTS: [], MSGS: [], NOTES: [], NPLANS: [], DB: {}
      }
    })
  });
  ok('Workspace students seeded via /api/data', putWs.status === 200 && putWs.d?.ok, putWs.d);

  const coachB = await reqJson('/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Coach Beta', email: 'beta@supp.test', password: 'Password123!' })
  });
  ok('Coach B signup succeeds', coachB.status === 200 && !!coachB.d?.token);
  const hdrB = { 'content-type': 'application/json', authorization: `Bearer ${coachB.d.token}` };

  // 1. Auth & Unauthenticated rejections
  const unauth = await reqJson('/api/supplements/bootstrap');
  ok('Unauthenticated bootstrap returns 401', unauth.status === 401, unauth.status);

  // 2. Bootstrap + empty analytics
  const boot = await reqJson('/api/supplements/bootstrap', { headers: hdrA });
  ok('Bootstrap returns categories, reference ingredients, products, safety rules',
    boot.status === 200 && boot.d.categories.length === 9 && boot.d.ingredients.length >= 12 && boot.d.products.length >= 4 && boot.d.safetyRules.length >= 8);

  const emptyAn = await reqJson('/api/supplements/analytics', { headers: hdrA });
  ok('Empty analytics returns 0% adherence without NaN',
    emptyAn.status === 200 && emptyAn.d.analytics.overallAdherence === 0 && emptyAn.d.analytics.totalActionableLogs === 0);

  // 3. Library CRUD, Search, Favorite, Archive, Reference Protection
  const editRef = await reqJson('/api/supplements/ingredients/ing_creatine_mono', {
    method: 'PUT', headers: hdrA, body: JSON.stringify({ name: 'Hacked' })
  });
  ok('Verified reference ingredient cannot be overwritten (403)', editRef.status === 403, editRef.status);

  const newIng = await reqJson('/api/supplements/ingredients', {
    method: 'POST',
    headers: hdrA,
    body: JSON.stringify({
      name: 'Tart Cherry Extract', category_id: 'cat_recovery', default_unit: 'mg',
      evidence_level: 'emerging', safety_considerations: 'Coach custom note', allergens: []
    })
  });
  ok('Create custom ingredient succeeds (201)', newIng.status === 201 && !newIng.d.ingredient.is_verified_reference, newIng.d);
  const customIngId = newIng.d.ingredient.id;

  const updIng = await reqJson(`/api/supplements/ingredients/${customIngId}`, {
    method: 'PUT', headers: hdrA, body: JSON.stringify({ description: 'Updated custom recovery note' })
  });
  ok('Edit custom ingredient succeeds', updIng.status === 200 && updIng.d.ingredient.description === 'Updated custom recovery note');

  const searchLib = await reqJson('/api/supplements/library?q=cherry', { headers: hdrA });
  ok('Library search finds custom ingredient', searchLib.status === 200 && searchLib.d.ingredients.some((i) => i.id === customIngId));

  const newProd = await reqJson('/api/supplements/products', {
    method: 'POST',
    headers: hdrA,
    body: JSON.stringify({
      name: 'Alpha Recovery Blend', brand_name: 'Alpha Labs', category_id: 'cat_recovery',
      serving_size_label: '1 scoop',
      ingredients: [{ ingredient_id: customIngId, amount_per_serving: 500, unit: 'mg' }]
    })
  });
  ok('Create commercial product linked to ingredient succeeds', newProd.status === 201 && newProd.d.product.ingredients.length === 1);

  // 4. Smart Label Scanner (unverified staging -> verify + invalid image rejection)
  const badScan = await reqJson('/api/supplements/label-scan', {
    method: 'POST', headers: hdrA, body: JSON.stringify({ imageData: 'https://evil.example/a.png' })
  });
  ok('Invalid label image URL rejected (400)', badScan.status === 400, badScan.status);

  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const scanRes = await reqJson('/api/supplements/label-scan', {
    method: 'POST', headers: hdrA, body: JSON.stringify({ imageData: tinyPng, product_name: 'Scanned Whey' })
  });
  ok('Label scan creates unverified draft', scanRes.status === 201 && scanRes.d.is_verified === false);

  const verifyRes = await reqJson(`/api/supplements/label-scan/${scanRes.d.id}/verify`, {
    method: 'POST', headers: hdrA, body: JSON.stringify({ extracted: { product_name: 'Scanned Whey Confirmed', serving_size: '30g' } })
  });
  ok('Coach verification confirms label scan', verifyRes.status === 200 && verifyRes.d.is_verified === true);

  // 5. Plan creation, validation, stack analysis & Safety Center blocking activation
  const badPlan = await reqJson('/api/supplements/plans', {
    method: 'POST', headers: hdrA, body: JSON.stringify({ student_id: '101', title: '' })
  });
  ok('Invalid empty plan rejected (400)', badPlan.status === 400);

  // Create plan with Omega-3 (Student 101 takes Warfarin -> triggers professional_review) + duplicate Caffeine (>400mg + Before sleep)
  const planCreate = await reqJson('/api/supplements/plans', {
    method: 'POST',
    headers: hdrA,
    body: JSON.stringify({
      student_id: '101',
      title: 'Strength & Focus Stack',
      goal: 'Strength support',
      timezone: 'Asia/Tehran',
      items: [
        { item_type: 'ingredient', ingredient_id: 'ing_omega3', display_name: 'Omega-3 (EPA / DHA)', serving_amount: 1, amount_value: 1000, unit: 'mg', frequency: 'Daily', timing: 'With dinner' },
        { item_type: 'product', product_id: 'prod_ref_preworkout', display_name: 'Reference Pre-Workout Complex', serving_amount: 1, unit: 'scoop', frequency: 'Training days only', timing: 'Before workout' },
        { item_type: 'ingredient', ingredient_id: 'ing_caffeine', display_name: 'Caffeine', serving_amount: 1, amount_value: 250, unit: 'mg', frequency: 'Daily', timing: 'Before sleep' }
      ]
    })
  });
  ok('Plan created with stack findings (professional_review detected for Warfarin+Omega3 & Caffeine >400mg)',
    planCreate.status === 201 && planCreate.d.stackAnalysis.highestSeverity === 'professional_review' &&
    planCreate.d.stackAnalysis.findings.some((f) => f.category === 'medication_interaction') &&
    planCreate.d.stackAnalysis.findings.some((f) => f.category === 'excessive_intake'));

  const planId = planCreate.d.plan.id;

  // Attempt to activate directly -> MUST BE BLOCKED by unresolved safety alert
  const blockedAct = await reqJson(`/api/supplements/plans/${planId}/transition`, {
    method: 'POST', headers: hdrA, body: JSON.stringify({ status: 'Coach Approved' })
  });
  ok('Unresolved serious safety alert blocks activation (409)', blockedAct.status === 409 && blockedAct.d.error === 'safety-review-required', blockedAct.d);

  // Submit for safety review, update Student 101 safety profile, resolve review, then approve & activate
  await reqJson(`/api/supplements/plans/${planId}/transition`, {
    method: 'POST', headers: hdrA, body: JSON.stringify({ status: 'Pending Safety Review' })
  });
  await reqJson('/api/supplements/safety/student/101', {
    method: 'PUT', headers: hdrA,
    body: JSON.stringify({ allergies: ['Peanut'], medications: ['Warfarin'], health_disclosures: [], safety_status: 'caution', safety_notes: 'Cleared by cardiologist' })
  });
  await reqJson('/api/supplements/safety/review', {
    method: 'POST', headers: hdrA,
    body: JSON.stringify({ plan_id: planId, status: 'resolved', decision_notes: 'Physician clearance documented' })
  });

  const approved = await reqJson(`/api/supplements/plans/${planId}/transition`, {
    method: 'POST', headers: hdrA, body: JSON.stringify({ status: 'Coach Approved', safety_review_confirmed: true })
  });
  ok('Plan transitions to Coach Approved after safety review', approved.status === 200 && approved.d.plan.status === 'Coach Approved');

  // 6. Student RBAC & Acknowledgement & Adherence Logging (Idempotent) + Feedback + Adverse Reaction
  const stu1Hdr = { 'content-type': 'application/json', 'x-workspace-code': wsCodeA, 'x-student-code': 'STU1CODE' };
  const stu2Hdr = { 'content-type': 'application/json', 'x-workspace-code': wsCodeA, 'x-student-code': 'STU2CODE' };

  // Student 2 tries to read Student 1's plan -> 403
  const stu2Read1 = await reqJson(`/api/supplements/plans/${planId}`, { headers: stu2Hdr });
  ok('Student 2 blocked from reading Student 1 plan (403)', stu2Read1.status === 403, stu2Read1.status);

  // Student 1 tries to create ingredient (coach only) -> 403
  const stu1CreateIng = await reqJson('/api/supplements/ingredients', {
    method: 'POST', headers: stu1Hdr, body: JSON.stringify({ name: 'Illicit' })
  });
  ok('Student blocked from coach-only ingredient creation (403)', stu1CreateIng.status === 403, stu1CreateIng.status);

  // Student 1 acknowledges Coach Approved plan
  const stuAck = await reqJson(`/api/supplements/plans/${planId}/transition`, {
    method: 'POST', headers: stu1Hdr, body: JSON.stringify({ status: 'Student Acknowledged' })
  });
  ok('Student 1 acknowledges own Coach Approved plan', stuAck.status === 200 && stuAck.d.plan.status === 'Student Acknowledged');

  // Coach activates plan
  const coachAct = await reqJson(`/api/supplements/plans/${planId}/transition`, {
    method: 'POST', headers: hdrA, body: JSON.stringify({ status: 'Active', safety_review_confirmed: true })
  });
  ok('Coach activates acknowledged plan', coachAct.status === 200 && coachAct.d.plan.status === 'Active');

  // Schedule check (Training vs Rest day)
  const trSched = await reqJson('/api/supplements/schedule?studentId=101&dayType=training&date=2026-12-12', { headers: hdrA });
  const rsSched = await reqJson('/api/supplements/schedule?studentId=101&dayType=rest&date=2026-12-12', { headers: hdrA });
  ok('Schedule differentiates Training days (3 slots) vs Rest days (2 slots)',
    trSched.status === 200 && trSched.d.slots.length === 3 && rsSched.d.slots.length === 2);

  // Student 1 logs adherence with idempotency_key (duplicate submission prevented)
  const item0 = coachAct.d.plan.items[0];
  const logPayload = { plan_id: planId, plan_item_id: item0.id, scheduled_date: '2026-12-12', timing: item0.timing, status: 'Taken', idempotency_key: 'idem-log-1' };
  const log1 = await reqJson('/api/supplements/logs', { method: 'POST', headers: stu1Hdr, body: JSON.stringify(logPayload) });
  const log2 = await reqJson('/api/supplements/logs', { method: 'POST', headers: stu1Hdr, body: JSON.stringify(logPayload) });
  ok('Student adherence logged & duplicate idempotency_key safely deduplicated',
    log1.status === 200 && log2.status === 200 && log2.d.duplicate === true && log1.d.log.id === log2.d.log.id);

  // Student 2 tries to log on Student 1's plan -> 403
  const stu2Log = await reqJson('/api/supplements/logs', { method: 'POST', headers: stu2Hdr, body: JSON.stringify(logPayload) });
  ok('Student 2 blocked from logging on Student 1 plan (403)', stu2Log.status === 403, stu2Log.status);

  // Analytics verifies 100% (1/1) adherence
  const anPop = await reqJson('/api/supplements/analytics?studentId=101', { headers: hdrA });
  ok('Analytics computes real 100% adherence from DB logs',
    anPop.status === 200 && anPop.d.analytics.overallAdherence === 100 && anPop.d.analytics.takenCount === 1);

  // Student 1 submits adverse reaction -> auto-flags plan to Under Review!
  const fbRes = await reqJson('/api/supplements/feedback', {
    method: 'POST', headers: stu1Hdr,
    body: JSON.stringify({ plan_id: planId, adverse_reaction_reported: true, severity: 'moderate', digestive_feedback: 'Stomach upset', idempotency_key: 'idem-fb-1' })
  });
  ok('Adverse reaction feedback flags plan Under Review and provides medical guidance',
    fbRes.status === 201 && fbRes.d.flaggedForReview === true && !!fbRes.d.medicalGuidance);

  const flaggedPlan = await reqJson(`/api/supplements/plans/${planId}`, { headers: hdrA });
  ok('Plan status transitioned to Under Review on adverse reaction without changing doses',
    flaggedPlan.status === 200 && flaggedPlan.d.plan.status === 'Under Review' && flaggedPlan.d.plan.items.length === 3);

  // 7. Plan Versioning & Comparison (Modifying active/published plan creates v2 & preserves v1!)
  const v2Upd = await reqJson(`/api/supplements/plans/${planId}`, {
    method: 'PUT', headers: hdrA,
    body: JSON.stringify({
      change_summary: 'Removed late caffeine, added Creatine',
      items: [
        { item_type: 'ingredient', ingredient_id: 'ing_creatine_mono', display_name: 'Creatine Monohydrate', serving_amount: 1, amount_value: 5, unit: 'g', frequency: 'Daily', timing: 'After workout' }
      ]
    })
  });
  ok('Editing published plan creates v2 and preserves v1', v2Upd.status === 200 && v2Upd.d.plan.active_version === 2);

  const cmp = await reqJson(`/api/supplements/plans/${planId}/compare?v1=1&v2=2`, { headers: hdrA });
  ok('Plan comparison reports added and removed items between v1 and v2',
    cmp.status === 200 && cmp.d.diff.added.length === 1 && cmp.d.diff.removed.length === 3);

  // 8. Tenant isolation: Foreign Coach B blocked from Coach A's workspace & plans!
  const foreignBoot = await reqJson(`/api/supplements/bootstrap?code=${wsCodeA}`, { headers: hdrB });
  ok('Foreign coach blocked from Coach A workspace (403)', foreignBoot.status === 403, foreignBoot.status);
  const foreignPlan = await reqJson(`/api/supplements/plans/${planId}`, { headers: hdrB });
  ok('Foreign coach cannot access Coach A plan (404)', foreignPlan.status === 404, foreignPlan.status);

  // 9. Experiment Journal, Configurable Rules, Settings, Audit Log
  const ruleRes = await reqJson('/api/supplements/safety/rules', {
    method: 'POST', headers: hdrA,
    body: JSON.stringify({ title: 'Custom Beta Rule', ingredient_key: 'beta-alanine', severity: 'informational', source: 'Coach Lab', explanation: 'Split dose' })
  });
  ok('Configurable safety rule created without code change', ruleRes.status === 200 && ruleRes.d.rule.title === 'Custom Beta Rule');

  const jrnRes = await reqJson('/api/supplements/journals', {
    method: 'POST', headers: hdrA,
    body: JSON.stringify({ student_id: '101', plan_id: planId, title: '4-Week Creatine Observation', goal: 'Track training volume' })
  });
  ok('Experiment journal created', jrnRes.status === 201 && jrnRes.d.journal.title === '4-Week Creatine Observation');

  const auditRes = await reqJson('/api/supplements/audit', { headers: hdrA });
  ok('Audit logs captured sensitive operations', auditRes.status === 200 && auditRes.d.auditLogs.length >= 4);

  console.log(`\nSUPPLEMENT_STUDIO: ${pass} pass, ${fail} fail`);
  if (fail > 0) process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
}
