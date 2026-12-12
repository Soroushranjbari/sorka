/* FormaDock — Supplement Studio (Coach & Student Module)
   Integrates with Formadock's global state (S, CLIENTS, EVENTS, DB, AUTH, CLOUD),
   design system, localization (t, nf, lang), and /api/supplements/* backend. */
(function (global) {
  'use strict';

  const CATEGORIES = [
    { id: 'cat_protein', slug: 'protein', name: 'Protein' },
    { id: 'cat_performance', slug: 'performance', name: 'Performance' },
    { id: 'cat_amino', slug: 'amino-acids', name: 'Amino Acids' },
    { id: 'cat_recovery', slug: 'recovery', name: 'Recovery' },
    { id: 'cat_vitamins', slug: 'vitamins', name: 'Vitamins' },
    { id: 'cat_minerals', slug: 'minerals', name: 'Minerals' },
    { id: 'cat_fatty', slug: 'fatty-acids', name: 'Fatty Acids' },
    { id: 'cat_specialized', slug: 'specialized', name: 'Specialized Supplements' },
    { id: 'cat_other', slug: 'other', name: 'Other' }
  ];

  const TIMINGS = [
    'Upon waking', 'Morning', 'Before workout', 'During workout', 'After workout',
    'With breakfast', 'With lunch', 'With dinner', 'Before sleep', 'Custom time'
  ];

  const FREQUENCIES = [
    'Daily', '2x daily', 'Training days only', 'Rest days only', '3x / week', 'As directed by coach'
  ];

  const PLAN_STATUSES = [
    'Draft', 'Pending Safety Review', 'Coach Approved', 'Student Acknowledged',
    'Active', 'Under Review', 'Paused', 'Completed', 'Archived'
  ];

  const LOG_STATUSES = ['Taken', 'Missed', 'Forgotten', 'Skipped', 'Paused', 'Not applicable'];

  const COACH_TABS = [
    ['overview', 'Overview', 'grid'],
    ['library', 'Supplement Library', 'book'],
    ['plans', 'Supplement Plans', 'stack'],
    ['schedule', 'Smart Schedule', 'calendar'],
    ['stacks', 'Stack Manager', 'zap'],
    ['safety', 'Safety Center', 'shield'],
    ['tracking', 'Student Tracking', 'check'],
    ['analytics', 'Analytics', 'chart'],
    ['reviews', 'Review Center', 'clock'],
    ['settings', 'Settings', 'gear']
  ];

  const STACK_DISCLAIMER =
    'This analysis checks only structured records available in Formadock. It does not detect every potential supplement, food, or drug interaction, and an absence of warnings is not proof of safety. Coaches are not medical professionals by default; seek qualified healthcare review when concerns arise.';

  const ANALYTICS_DISCLAIMER =
    'Observational adherence and feedback logs show correlations only and do not establish clinical efficacy or causation.';

  const SEED_INGREDIENTS = [
    { id: 'ing_creatine_mono', category_id: 'cat_performance', name: 'Creatine Monohydrate', alternative_names: ['Creatine', 'CrM'], description: 'Nitrogenous organic acid supporting high-intensity intermittent exercise capacity.', common_purposes: ['High-intensity power output', 'Training volume support'], evidence_level: 'strong', evidence_references: ['ISSN Position Stand: Creatine (2017)'], safety_considerations: 'Maintain adequate hydration. Pre-existing renal conditions require healthcare review.', interactions: ['Nephrotoxic medications'], contraindications: ['Pre-existing kidney disease without medical clearance'], allergens: [], required_label_info: 'Verify creatine monohydrate purity and grams per serving.', default_unit: 'g', is_verified_reference: true, status: 'active', is_favorite: true },
    { id: 'ing_whey_protein', category_id: 'cat_protein', name: 'Whey Protein', alternative_names: ['Whey Isolate', 'Whey Concentrate'], description: 'Dairy-derived complete protein supplying essential amino acids and leucine.', common_purposes: ['Daily protein target support', 'Post-exercise recovery'], evidence_level: 'strong', evidence_references: ['ISSN Position Stand: Protein (2017)'], safety_considerations: 'Contains milk proteins; verify lactose tolerance.', interactions: [], contraindications: ['Milk protein allergy'], allergens: ['Dairy', 'Milk'], required_label_info: 'Protein grams per scoop and dairy allergen declaration.', default_unit: 'g', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_caffeine', category_id: 'cat_performance', name: 'Caffeine', alternative_names: ['Caffeine Anhydrous'], description: 'Central nervous system stimulant used for alertness and endurance support.', common_purposes: ['Pre-workout focus', 'Perceived exertion support'], evidence_level: 'strong', evidence_references: ['ISSN Position Stand: Caffeine (2021)'], safety_considerations: 'High doses or late timing can impair sleep or elevate heart rate. Count all dietary sources.', interactions: ['Stimulant medications', 'Cardiovascular medications'], contraindications: ['Uncontrolled hypertension', 'Arrhythmia', 'Severe anxiety'], allergens: [], required_label_info: 'Exact mg per serving.', default_unit: 'mg', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_beta_alanine', category_id: 'cat_performance', name: 'Beta-Alanine', alternative_names: ['β-Alanine'], description: 'Amino acid supporting intramuscular carnosine buffering.', common_purposes: ['High-intensity 1-4 min efforts'], evidence_level: 'strong', evidence_references: ['ISSN Position Stand: Beta-Alanine (2015)'], safety_considerations: 'Temporary harmless skin tingling (paresthesia) may occur.', interactions: [], contraindications: [], allergens: [], required_label_info: 'mg per serving.', default_unit: 'g', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_omega3', category_id: 'cat_fatty', name: 'Omega-3 (EPA / DHA)', alternative_names: ['Fish Oil', 'Algal Omega-3'], description: 'Long-chain polyunsaturated fatty acids from marine or algal sources.', common_purposes: ['Essential fatty acid sufficiency'], evidence_level: 'moderate', evidence_references: ['NIH ODS: Omega-3 Fact Sheet'], safety_considerations: 'Verify combined EPA+DHA mg; monitor bleeding risk with anticoagulants.', interactions: ['Anticoagulants / antiplatelets'], contraindications: ['Fish allergy (use algal form)'], allergens: ['Fish'], required_label_info: 'Combined EPA + DHA mg.', default_unit: 'mg', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_vitamin_d3', category_id: 'cat_vitamins', name: 'Vitamin D3', alternative_names: ['Cholecalciferol'], description: 'Fat-soluble vitamin supporting calcium balance and bone health.', common_purposes: ['Addressing low sunlight/dietary intake'], evidence_level: 'strong', evidence_references: ['NIH ODS: Vitamin D Fact Sheet'], safety_considerations: 'Chronic intake >4,000 IU/day requires clinical supervision and 25(OH)D lab testing.', interactions: ['Thiazide diuretics', 'Corticosteroids'], contraindications: ['Hypercalcemia'], allergens: [], required_label_info: 'IU / mcg per serving.', default_unit: 'IU', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_magnesium', category_id: 'cat_minerals', name: 'Magnesium (Glycinate / Citrate)', alternative_names: ['Magnesium Bisglycinate'], description: 'Essential mineral cofactor in energy metabolism and neuromuscular function.', common_purposes: ['Mineral sufficiency', 'Evening routine support'], evidence_level: 'moderate', evidence_references: ['NIH ODS: Magnesium Fact Sheet'], safety_considerations: 'Supplemental doses >350 mg/day may cause GI distress.', interactions: ['Tetracycline/fluoroquinolone antibiotics'], contraindications: ['Severe renal impairment'], allergens: [], required_label_info: 'Elemental magnesium mg.', default_unit: 'mg', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_citrulline', category_id: 'cat_amino', name: 'L-Citrulline', alternative_names: ['Citrulline Malate'], description: 'Amino acid involved in endogenous nitric oxide production.', common_purposes: ['Blood flow and training tolerance'], evidence_level: 'moderate', evidence_references: ['Sports Nutrition Amino Reviews'], safety_considerations: 'Note pure L-citrulline vs malate ratio.', interactions: ['Antihypertensives'], contraindications: ['Hypotension'], allergens: [], required_label_info: 'Pure L-citrulline vs malate ratio.', default_unit: 'g', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_electrolytes', category_id: 'cat_recovery', name: 'Electrolytes (Sodium / Potassium)', alternative_names: ['Hydration Salts'], description: 'Mineral salts supporting fluid balance during sweat loss.', common_purposes: ['Sweat replacement'], evidence_level: 'strong', evidence_references: ['ACSM / ISSN Hydration Guidance'], safety_considerations: 'Monitor sodium/potassium in hypertension or kidney disease.', interactions: ['ACE inhibitors', 'Potassium-sparing diuretics'], contraindications: ['Hyperkalemia'], allergens: [], required_label_info: 'Sodium & potassium mg per serving.', default_unit: 'mg', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_zinc', category_id: 'cat_minerals', name: 'Zinc', alternative_names: ['Zinc Picolinate'], description: 'Essential trace mineral involved in immune and enzyme function.', common_purposes: ['Micronutrient sufficiency'], evidence_level: 'moderate', evidence_references: ['NIH ODS: Zinc Fact Sheet'], safety_considerations: 'Upper limit 40 mg/day; may cause nausea on an empty stomach.', interactions: ['Iron/Copper absorption competition'], contraindications: [], allergens: [], required_label_info: 'Elemental zinc mg.', default_unit: 'mg', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_iron', category_id: 'cat_minerals', name: 'Iron (Bisglycinate)', alternative_names: ['Ferrous Bisglycinate'], description: 'Essential trace mineral required for oxygen transport.', common_purposes: ['Clinically diagnosed deficiency under medical supervision'], evidence_level: 'strong', evidence_references: ['NIH ODS: Iron Fact Sheet'], safety_considerations: 'Do not use routinely without recent ferritin/CBC lab confirmation.', interactions: ['Levothyroxine', 'Calcium', 'Zinc'], contraindications: ['Hemochromatosis'], allergens: [], required_label_info: 'Elemental iron mg.', default_unit: 'mg', is_verified_reference: true, status: 'active', is_favorite: false },
    { id: 'ing_ashwagandha', category_id: 'cat_specialized', name: 'Ashwagandha (Root Extract)', alternative_names: ['Withania somnifera'], description: 'Standardized botanical root extract.', common_purposes: ['Stress routine support'], evidence_level: 'emerging', evidence_references: ['NIH ODS: Ashwagandha Fact Sheet'], safety_considerations: 'Avoid in pregnancy; rare liver injury reports.', interactions: ['Thyroid medications', 'Sedatives', 'Immunosuppressants'], contraindications: ['Pregnancy', 'Hyperthyroidism'], allergens: [], required_label_info: 'Root standardization % and mg.', default_unit: 'mg', is_verified_reference: true, status: 'active', is_favorite: false }
  ];

  const SEED_PRODUCTS = [
    { id: 'prod_ref_whey_iso', category_id: 'cat_protein', name: 'Reference Whey Isolate (30g Scoop)', form: 'powder', serving_size_label: '1 scoop (30g)', serving_amount: 1, serving_unit: 'scoop', description: 'Commercial whey isolate supplying 25g protein per scoop.', allergens: ['Dairy', 'Milk'], warnings: 'Contains milk.', label_reference: 'Ref Label: 30g = 25g protein', is_verified_reference: true, status: 'active', ingredients: [{ ingredient_id: 'ing_whey_protein', amount_per_serving: 25, unit: 'g' }] },
    { id: 'prod_ref_creatine', category_id: 'cat_performance', name: 'Reference Creatine Monohydrate (5g Scoop)', form: 'powder', serving_size_label: '1 scoop (5g)', serving_amount: 1, serving_unit: 'scoop', description: 'Unflavored micronized creatine monohydrate.', allergens: [], warnings: 'Maintain daily hydration.', label_reference: 'Ref Label: 5g scoop = 5g creatine', is_verified_reference: true, status: 'active', ingredients: [{ ingredient_id: 'ing_creatine_mono', amount_per_serving: 5, unit: 'g' }] },
    { id: 'prod_ref_preworkout', category_id: 'cat_performance', name: 'Reference Pre-Workout Complex', form: 'powder', serving_size_label: '1 scoop (12g)', serving_amount: 1, serving_unit: 'scoop', description: 'Multi-ingredient pre-training complex.', allergens: [], warnings: '200 mg caffeine per serving.', label_reference: 'Ref Label: 200mg Caffeine + 3.2g Beta-Alanine + 6g Citrulline', is_verified_reference: true, status: 'active', ingredients: [{ ingredient_id: 'ing_caffeine', amount_per_serving: 200, unit: 'mg' }, { ingredient_id: 'ing_beta_alanine', amount_per_serving: 3.2, unit: 'g' }, { ingredient_id: 'ing_citrulline', amount_per_serving: 6, unit: 'g' }] },
    { id: 'prod_ref_omega3_caps', category_id: 'cat_fatty', name: 'Reference Concentrated Omega-3 Softgels', form: 'softgel', serving_size_label: '2 softgels', serving_amount: 2, serving_unit: 'softgel', description: 'Concentrated marine omega-3 softgels.', allergens: ['Fish'], warnings: 'Fish derived.', label_reference: 'Ref Label: 2 softgels = 1000mg EPA+DHA', is_verified_reference: true, status: 'active', ingredients: [{ ingredient_id: 'ing_omega3', amount_per_serving: 1000, unit: 'mg' }] }
  ];

  const SEED_RULES = [
    { id: 'rule_caffeine_ul', rule_type: 'upper_limit', ingredient_id: 'ing_caffeine', ingredient_key: 'caffeine', interacts_with: '', limit_value: 400, limit_unit: 'mg', severity: 'caution', title: 'Daily Caffeine Reference Limit (400 mg)', explanation: 'Total declared supplemental caffeine exceeds 400 mg/day reference.', guidance: 'Account for coffee/tea/energy drinks and verify total intake.', source: 'FDA / EFSA / ISSN', rule_date: '2025-01-15', is_active: 1 },
    { id: 'rule_caffeine_sleep', rule_type: 'timing_caution', ingredient_id: 'ing_caffeine', ingredient_key: 'caffeine', interacts_with: 'Before sleep', limit_value: null, limit_unit: '', severity: 'caution', title: 'Caffeine Scheduled Before Sleep', explanation: 'Caffeine near sleep commonly impairs sleep quality.', guidance: 'Consider shifting earlier in the day.', source: 'ISSN Caffeine Stand', rule_date: '2025-01-15', is_active: 1 },
    { id: 'rule_vitd_ul', rule_type: 'upper_limit', ingredient_id: 'ing_vitamin_d3', ingredient_key: 'vitamin d', interacts_with: '', limit_value: 4000, limit_unit: 'IU', severity: 'professional_review', title: 'Vitamin D Adult Upper Limit (4,000 IU/day)', explanation: 'Declared Vitamin D exceeds 4,000 IU/day UL.', guidance: 'Seek healthcare professional review and 25(OH)D lab monitoring.', source: 'NIH ODS', rule_date: '2025-01-15', is_active: 1 },
    { id: 'rule_zinc_ul', rule_type: 'upper_limit', ingredient_id: 'ing_zinc', ingredient_key: 'zinc', interacts_with: '', limit_value: 40, limit_unit: 'mg', severity: 'professional_review', title: 'Zinc Adult Upper Limit (40 mg/day)', explanation: 'Declared Zinc exceeds 40 mg/day UL.', guidance: 'Seek healthcare professional review.', source: 'NIH ODS', rule_date: '2025-01-15', is_active: 1 },
    { id: 'rule_iron_review', rule_type: 'contraindication', ingredient_id: 'ing_iron', ingredient_key: 'iron', interacts_with: 'routine', limit_value: 45, limit_unit: 'mg', severity: 'professional_review', title: 'Iron Supplementation Requires Clinical Assessment', explanation: 'Routine iron use without verified lab deficiency carries overload risk.', guidance: 'Verify ferritin/CBC labs with a clinician before activating.', source: 'NIH ODS', rule_date: '2025-01-15', is_active: 1 },
    { id: 'rule_omega_anticoag', rule_type: 'medication_interaction', ingredient_id: 'ing_omega3', ingredient_key: 'omega-3', interacts_with: 'anticoagulant|warfarin|blood thinner|aspirin', limit_value: null, limit_unit: '', severity: 'professional_review', title: 'Omega-3 + Anticoagulant Medication', explanation: 'Student medication disclosure matches anticoagulant/antiplatelet agent.', guidance: 'Require physician/pharmacist clearance before activation.', source: 'NIH ODS', rule_date: '2025-01-15', is_active: 1 }
  ];

  const DEMO_KEY = 'co-supp-demo-v1';

  const state = {
    loaded: false,
    loading: false,
    apiAttempted: false,
    busy: false,
    error: '',
    mode: 'demo', // 'api' | 'demo'
    tab: 'overview',
    // Library UI state
    libType: 'ingredients', // 'ingredients' | 'products'
    libQ: '',
    libCat: 'all',
    libStatus: 'active',
    libFav: false,
    libSort: 'name',
    // Plans & Builder UI state
    planFilterStatus: 'All',
    planFilterStudent: 'all',
    builderOpen: false,
    builderStep: 1,
    builderDirty: false,
    draftPlan: null,
    // Smart Schedule UI state
    schedStudentId: '',
    schedDayType: 'training',
    // Stack Manager UI state
    stackPlanId: '',
    lastStackResult: null,
    // Safety Center UI state
    safetyStudentId: '',
    // Tracking UI state
    trackStudentId: 'all',
    trackDate: '',
    // Analytics UI state
    anStudentId: 'all',
    anStatus: 'All',
    anDayType: 'all',
    anFrom: '',
    anTo: '',
    // Review Center UI state
    revSubTab: 'queue', // 'queue' | 'versions' | 'journal'
    revPlanId: '',
    cmpV1: 1,
    cmpV2: 1,
    // Label scanner state
    lastScan: null,
    // Data store
    categories: CATEGORIES.slice(),
    ingredients: [],
    products: [],
    brands: [],
    safetyRules: [],
    sources: [],
    plans: [],
    logs: [],
    feedback: [],
    reviews: [],
    stacks: [],
    versions: [],
    safetyProfiles: [],
    journals: [],
    labels: [],
    notifications: [],
    auditLogs: [],
    settings: {
      default_timezone: 'UTC',
      default_reminder_enabled: 1,
      default_reminder_offset_min: 0,
      require_safety_ack: 1,
      data_retention_days: 365,
      commerce_metadata_enabled: 0
    }
  };

  const fd = () => global.__FD || global;
  function tr(k) { const F = fd(); return typeof F.t === 'function' ? F.t(k) : k; }
  function numFmt(v) { const F = fd(); return typeof F.nf === 'function' ? F.nf(v) : String(v); }
  function escapeHtml(v) { const F = fd(); return typeof F.esc === 'function' ? F.esc(v) : String(v || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
  function icon(n, s) { const F = fd(); return typeof F.ic === 'function' ? F.ic(n, s) : ''; }
  function notify(m) { const F = fd(); if (typeof F.toast === 'function') F.toast(m); }
  function rerender() { const F = fd(); if (typeof F.render === 'function') F.render(); }
  function todayIso() { const F = fd(); return typeof F.isoToday === 'function' ? F.isoToday() : new Date().toISOString().slice(0, 10); }
  function genId(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function hasServerAuth() {
    try {
      const F = fd();
      if (F.AUTH && F.AUTH.token) return true;
      if (F.S && F.S.role === 'client' && F.CLOUD && F.CLOUD.code) {
        const cl = typeof F.client === 'function' ? F.client(F.S.cid) : null;
        if (cl && cl.code) return true;
      }
    } catch {}
    return false;
  }

  function buildAuthHeaders() {
    const F = fd();
    const h = { 'content-type': 'application/json' };
    if (F.AUTH && F.AUTH.token) {
      h.authorization = 'Bearer ' + F.AUTH.token;
      const wc = typeof F.wsCode === 'function' ? F.wsCode() : '';
      if (wc) h['x-workspace-code'] = wc;
    } else if (F.CLOUD && F.CLOUD.code) {
      h['x-workspace-code'] = F.CLOUD.code;
      const cl = typeof F.client === 'function' ? F.client(F.S?.cid) : null;
      if (cl && cl.code) h['x-student-code'] = String(cl.code).trim().toUpperCase();
    }
    return h;
  }

  async function apiReq(method, path, body) {
    const opts = { method, headers: buildAuthHeaders() };
    if (body !== undefined && method !== 'GET') opts.body = JSON.stringify(body);
    const res = await fetch('/api/supplements' + path, opts);
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || (data && data.ok === false)) {
      const err = new Error((data && (data.message || data.error)) || ('HTTP ' + res.status));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function loadDemoStore() {
    try {
      const raw = localStorage.getItem(DEMO_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          state.ingredients = Array.isArray(d.ingredients) && d.ingredients.length ? d.ingredients : JSON.parse(JSON.stringify(SEED_INGREDIENTS));
          state.products = Array.isArray(d.products) && d.products.length ? d.products : JSON.parse(JSON.stringify(SEED_PRODUCTS));
          state.safetyRules = Array.isArray(d.safetyRules) && d.safetyRules.length ? d.safetyRules : JSON.parse(JSON.stringify(SEED_RULES));
          state.plans = Array.isArray(d.plans) ? d.plans : [];
          state.logs = Array.isArray(d.logs) ? d.logs : [];
          state.feedback = Array.isArray(d.feedback) ? d.feedback : [];
          state.reviews = Array.isArray(d.reviews) ? d.reviews : [];
          state.stacks = Array.isArray(d.stacks) ? d.stacks : [];
          state.versions = Array.isArray(d.versions) ? d.versions : [];
          state.safetyProfiles = Array.isArray(d.safetyProfiles) ? d.safetyProfiles : [];
          state.journals = Array.isArray(d.journals) ? d.journals : [];
          state.labels = Array.isArray(d.labels) ? d.labels : [];
          state.notifications = Array.isArray(d.notifications) ? d.notifications : [];
          state.auditLogs = Array.isArray(d.auditLogs) ? d.auditLogs : [];
          if (d.settings) state.settings = { ...state.settings, ...d.settings };
          return;
        }
      }
    } catch {}
    state.ingredients = JSON.parse(JSON.stringify(SEED_INGREDIENTS));
    state.products = JSON.parse(JSON.stringify(SEED_PRODUCTS));
    state.safetyRules = JSON.parse(JSON.stringify(SEED_RULES));
    state.plans = [];
    state.logs = [];
    state.feedback = [];
    state.reviews = [];
    state.stacks = [];
    state.versions = [];
    state.safetyProfiles = [];
    state.journals = [];
    state.labels = [];
    state.notifications = [];
    state.auditLogs = [];
  }

  function saveDemoStore() {
    if (state.mode !== 'demo') return;
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify({
        ingredients: state.ingredients,
        products: state.products,
        safetyRules: state.safetyRules,
        plans: state.plans,
        logs: state.logs,
        feedback: state.feedback,
        reviews: state.reviews,
        stacks: state.stacks,
        versions: state.versions,
        safetyProfiles: state.safetyProfiles,
        journals: state.journals,
        labels: state.labels,
        notifications: state.notifications,
        auditLogs: state.auditLogs,
        settings: state.settings
      }));
    } catch {}
  }

  async function bootstrap(force = false) {
    if (state.loading && !force) return;
    if (state.loaded && !force && !hasServerAuth() && state.mode === 'demo') return;
    state.loading = true;
    state.apiAttempted = true;
    state.error = '';
    if (!hasServerAuth()) {
      state.mode = 'demo';
      loadDemoStore();
      state.loaded = true;
      state.loading = false;
      return;
    }
    try {
      const data = await apiReq('GET', '/bootstrap');
      state.mode = 'api';
      state.categories = data.categories || CATEGORIES;
      state.ingredients = data.ingredients || [];
      state.brands = data.brands || [];
      state.products = data.products || [];
      state.safetyRules = data.safetyRules || [];
      state.sources = data.sources || [];
      state.plans = data.plans || [];
      state.logs = data.logs || [];
      state.feedback = data.feedback || [];
      state.reviews = data.reviews || [];
      state.stacks = data.stacks || [];
      state.versions = data.versions || [];
      state.safetyProfiles = data.safetyProfiles || [];
      state.journals = data.journals || [];
      state.labels = data.labels || [];
      state.notifications = data.notifications || [];
      if (data.settings) state.settings = data.settings;
      state.loaded = true;
    } catch (e) {
      state.error = e.message || 'Failed to load Supplement Studio';
      if (!state.loaded) {
        state.mode = 'demo';
        loadDemoStore();
        state.loaded = true;
      }
    } finally {
      state.loading = false;
      rerender();
    }
  }

  function ensureLoaded() {
    if (!state.loaded && !state.loading) {
      if (hasServerAuth() && !state.apiAttempted) {
        loadDemoStore(); // instant frame while API bootstrap resolves
        state.loaded = true;
        bootstrap(true);
      } else {
        state.mode = 'demo';
        loadDemoStore();
        state.loaded = true;
      }
    } else if (hasServerAuth() && state.mode === 'demo' && !state.loading && !state.apiAttempted) {
      bootstrap(true);
    }
  }

  function studentsList() {
    const F = fd();
    return Array.isArray(F.CLIENTS) ? F.CLIENTS.filter((c) => c && c.status !== 'Archived') : [];
  }

  function studentById(id) {
    const F = fd();
    return (F.CLIENTS || []).find((c) => String(c.id) === String(id)) || null;
  }

  function studentName(id) {
    const c = studentById(id);
    return c ? tr(c.name) : ('#' + id);
  }

  function catName(catId) {
    const c = state.categories.find((x) => x.id === catId);
    return c ? c.name : 'Other';
  }

  function statusBadge(st) {
    const map = {
      'Active': 'bdg-green',
      'Student Acknowledged': 'bdg-lime',
      'Coach Approved': 'bdg-blue',
      'Pending Safety Review': 'bdg-amber',
      'Under Review': 'bdg-red',
      'Paused': 'bdg-amber',
      'Completed': 'bdg-gray',
      'Archived': 'bdg-gray',
      'Draft': 'bdg-gray',
      'clear': 'bdg-green',
      'caution': 'bdg-amber',
      'professional_review': 'bdg-red',
      'informational': 'bdg-blue'
    };
    const labelMap = {
      'clear': 'No known issue identified in available records',
      'caution': 'Caution',
      'professional_review': 'Professional review required',
      'informational': 'Informational'
    };
    const cls = map[st] || 'bdg-gray';
    return `<span class="bdg ${cls}">${escapeHtml(tr(labelMap[st] || st))}</span>`;
  }

  function localDayTypeForStudent(studentId) {
    const F = fd();
    const c = studentById(studentId);
    const db = (F.DB || {})[studentId];
    const todayIdx = typeof F.TODAY === 'number' ? F.TODAY : ((new Date().getDay() + 6) % 7);
    if (db && Array.isArray(db.split) && db.split[todayIdx]) {
      return db.split[todayIdx].t === 'rest' ? 'rest' : 'training';
    }
    if (c && Array.isArray(F.EVENTS)) {
      const hasEv = F.EVENTS.some((e) => e.client === c.name && e.day === todayIdx);
      if (hasEv) return 'training';
    }
    return 'training';
  }

  function timingDefaultHour(timing, customTime) {
    if (timing === 'Custom time' && customTime) return customTime;
    const m = {
      'Upon waking': '06:30', 'Morning': '07:30', 'With breakfast': '08:00',
      'Before workout': '16:30', 'During workout': '17:15', 'After workout': '18:30',
      'With lunch': '13:00', 'With dinner': '20:00', 'Before sleep': '22:30'
    };
    return m[timing] || '09:00';
  }

  function localRunStackAnalysis(plan, items) {
    const findings = [];
    const ingTotals = new Map();
    const ingMap = new Map(state.ingredients.map((i) => [i.id, i]));
    const prodMap = new Map(state.products.map((p) => [p.id, p]));
    const safety = state.safetyProfiles.find((s) => String(s.student_id) === String(plan.student_id));
    const stClient = studentById(plan.student_id);

    const allergies = [
      ...((safety && safety.allergies) || []),
      ...(stClient?.intake?.allergies ? [stClient.intake.allergies] : [])
    ].map((x) => String(x).trim()).filter(Boolean);

    const meds = [
      ...((safety && safety.medications) || []),
      ...(stClient?.intake?.meds && !/^none$/i.test(stClient.intake.meds) ? [stClient.intake.meds] : [])
    ].map((x) => String(x).trim()).filter(Boolean);

    if (!safety || (!safety.last_reviewed_at && !allergies.length && !meds.length)) {
      findings.push({
        severity: 'caution',
        title: 'Student safety disclosures have not been reviewed in Safety Center',
        explanation: 'No reviewed allergy, medication, or health disclosure record is saved in Safety Center for this student.',
        guidance: 'Confirm disclosures in Safety Center before activating.',
        source: 'Safety Center Check',
        sourceDate: todayIso()
      });
    }

    const toMg = (v, u) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      const ul = String(u || '').toLowerCase();
      if (ul === 'kg') return n * 1e6;
      if (ul === 'g') return n * 1000;
      if (ul === 'mg') return n;
      if (ul === 'mcg' || ul === 'ug') return n * 0.001;
      return null;
    };

    const occsByIng = new Map();
    for (const it of items) {
      if (!String(it.label_reference || '').trim()) {
        findings.push({ severity: 'informational', title: `Missing label reference for ${it.display_name}`, explanation: 'No source or label reference recorded.', guidance: 'Add label reference.', source: 'Label Check', sourceDate: todayIso() });
      }
      const serv = Math.max(0, Number(it.serving_amount) || 1);
      const mult = String(it.frequency || '').toLowerCase().includes('2x') ? 2 : 1;
      if (it.item_type === 'product' && it.product_id) {
        const prod = prodMap.get(it.product_id);
        const comp = prod?.ingredients || [];
        if (!comp.length) {
          findings.push({ severity: 'caution', title: `Incomplete ingredient breakdown for ${it.display_name}`, explanation: 'Commercial product has no linked active ingredients.', guidance: 'Link constituent ingredients in Library.', source: 'Product Check', sourceDate: todayIso() });
        }
        if (prod && Array.isArray(prod.allergens)) {
          prod.allergens.forEach((al) => {
            if (allergies.some((a) => a.toLowerCase().includes(al.toLowerCase()))) {
              findings.push({ severity: 'professional_review', title: `Allergen match: ${al} in ${it.display_name}`, explanation: `Student allergy records match "${al}".`, guidance: 'Replace item or obtain medical guidance.', source: 'Product Allergen Declaration', sourceDate: todayIso() });
            }
          });
        }
        comp.forEach((pi) => {
          if (!occsByIng.has(pi.ingredient_id)) occsByIng.set(pi.ingredient_id, []);
          occsByIng.get(pi.ingredient_id).push({ item: it, amount: pi.amount_per_serving != null ? Number(pi.amount_per_serving) * serv * mult : null, unit: pi.unit || 'mg', from: prod.name });
        });
      } else if (it.ingredient_id) {
        if (!occsByIng.has(it.ingredient_id)) occsByIng.set(it.ingredient_id, []);
        occsByIng.get(it.ingredient_id).push({ item: it, amount: it.amount_value != null && it.amount_value !== '' ? Number(it.amount_value) * serv * mult : null, unit: it.unit || 'g', from: null });
      }
    }

    const totals = [];
    for (const [ingId, occs] of occsByIng.entries()) {
      const ing = ingMap.get(ingId);
      const name = ing ? ing.name : (occs[0]?.item?.display_name || ingId);
      const defUnit = ing?.default_unit || occs[0]?.unit || 'mg';
      let sum = 0, hasNum = false;
      occs.forEach((o) => {
        if (o.amount == null) return;
        if (String(o.unit).toLowerCase() === String(defUnit).toLowerCase()) { sum += o.amount; hasNum = true; }
        else {
          const mg = toMg(o.amount, o.unit), unitMg = toMg(1, defUnit);
          if (mg != null && unitMg != null) { sum += mg / unitMg; hasNum = true; }
        }
      });
      const rounded = hasNum ? Math.round(sum * 100) / 100 : null;
      totals.push({ ingredient_id: ingId, name, occurrences: occs.length, total_amount: rounded, unit: defUnit, sources: occs.map((o) => o.from || o.item.display_name) });
      if (occs.length > 1) {
        findings.push({ severity: 'caution', title: `Duplicate / overlapping ingredient: ${name}`, explanation: `${name} appears ${occs.length} times (${occs.map((o) => o.from || o.item.display_name).join(' + ')}).`, guidance: 'Confirm combined intake is intentional.', source: 'Stack Aggregation', sourceDate: todayIso() });
      }
      if (ing && Array.isArray(ing.allergens)) {
        ing.allergens.forEach((al) => {
          if (allergies.some((a) => a.toLowerCase().includes(al.toLowerCase()))) {
            findings.push({ severity: 'professional_review', title: `Allergen match: ${al} (${name})`, explanation: `Matches student allergy record.`, guidance: 'Remove or seek medical guidance.', source: 'Ingredient Allergens', sourceDate: todayIso() });
          }
        });
      }
      for (const rule of state.safetyRules.filter((r) => r.is_active)) {
        if ((rule.ingredient_id && rule.ingredient_id === ingId) || name.toLowerCase().includes(String(rule.ingredient_key || '').toLowerCase())) {
          if (rule.rule_type === 'upper_limit' && rule.limit_value != null && rounded != null) {
            const mgTot = toMg(rounded, defUnit), mgLim = toMg(rule.limit_value, rule.limit_unit || defUnit);
            const over = (String(defUnit).toLowerCase() === String(rule.limit_unit || defUnit).toLowerCase()) ? rounded > rule.limit_value : (mgTot != null && mgLim != null && mgTot > mgLim);
            if (over) {
              findings.push({ severity: rule.severity, title: rule.title, explanation: rule.explanation, guidance: rule.guidance, source: rule.source, sourceDate: rule.rule_date });
            }
          } else if (rule.rule_type === 'timing_caution' && occs.some((o) => o.item.timing === rule.interacts_with)) {
            findings.push({ severity: rule.severity, title: rule.title, explanation: rule.explanation, guidance: rule.guidance, source: rule.source, sourceDate: rule.rule_date });
          } else if (rule.rule_type === 'medication_interaction') {
            const toks = String(rule.interacts_with || '').toLowerCase().split('|').filter(Boolean);
            if (meds.some((m) => toks.some((tk) => m.toLowerCase().includes(tk)))) {
              findings.push({ severity: rule.severity, title: rule.title, explanation: rule.explanation, guidance: rule.guidance, source: rule.source, sourceDate: rule.rule_date });
            }
          } else if (rule.rule_type === 'contraindication' && rule.interacts_with === 'routine') {
            findings.push({ severity: rule.severity, title: rule.title, explanation: rule.explanation, guidance: rule.guidance, source: rule.source, sourceDate: rule.rule_date });
          }
        }
      }
    }

    const rank = (s) => s === 'professional_review' ? 3 : (s === 'caution' ? 2 : 1);
    findings.sort((a, b) => rank(b.severity) - rank(a.severity));
    const top = findings.reduce((m, f) => Math.max(m, rank(f.severity)), 1);
    return {
      highestSeverity: top === 3 ? 'professional_review' : (top === 2 ? 'caution' : 'informational'),
      safetyStatus: top === 3 ? 'professional_review' : (top === 2 ? 'caution' : 'clear'),
      findings,
      totals,
      disclaimer: STACK_DISCLAIMER
    };
  }

  function localAnalytics() {
    const fLogs = state.logs.filter((l) => {
      if (state.anStudentId !== 'all' && String(l.student_id) !== String(state.anStudentId)) return false;
      if (state.anDayType !== 'all' && l.day_type !== state.anDayType) return false;
      if (state.anFrom && l.scheduled_date < state.anFrom) return false;
      if (state.anTo && l.scheduled_date > state.anTo) return false;
      return true;
    });
    const fPlans = state.plans.filter((p) => {
      if (state.anStudentId !== 'all' && String(p.student_id) !== String(state.anStudentId)) return false;
      if (state.anStatus !== 'All' && p.status !== state.anStatus) return false;
      return true;
    });
    const planIds = new Set(fPlans.map((p) => p.id));
    const scopedLogs = fLogs.filter((l) => planIds.has(l.plan_id));
    const act = scopedLogs.filter((l) => l.status !== 'Not applicable' && l.status !== 'Paused');
    const taken = act.filter((l) => l.status === 'Taken').length;
    const rate = act.length ? Math.round((taken / act.length) * 100) : 0;

    const byStudent = {};
    const byDate = {};
    const byStatus = { Taken: 0, Missed: 0, Forgotten: 0, Skipped: 0, Paused: 0, 'Not applicable': 0 };
    scopedLogs.forEach((l) => {
      byStatus[l.status] = (byStatus[l.status] || 0) + 1;
      if (l.status === 'Paused' || l.status === 'Not applicable') return;
      byStudent[l.student_id] = byStudent[l.student_id] || { student_id: l.student_id, total: 0, taken: 0 };
      byStudent[l.student_id].total++;
      if (l.status === 'Taken') byStudent[l.student_id].taken++;
      byDate[l.scheduled_date] = byDate[l.scheduled_date] || { date: l.scheduled_date, total: 0, taken: 0 };
      byDate[l.scheduled_date].total++;
      if (l.status === 'Taken') byDate[l.scheduled_date].taken++;
    });
    return {
      overallAdherence: rate,
      totalActionableLogs: act.length,
      takenCount: taken,
      missedCount: act.length - taken,
      statusBreakdown: byStatus,
      studentAdherence: Object.values(byStudent).map((s) => ({ ...s, rate: s.total ? Math.round((s.taken / s.total) * 100) : 0 })),
      dailyTrend: Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ ...d, rate: d.total ? Math.round((d.taken / d.total) * 100) : 0 })),
      adverseReactionsCount: state.feedback.filter((f) => f.adverse_reaction_reported && (state.anStudentId === 'all' || String(f.student_id) === String(state.anStudentId))).length,
      modificationCount: state.versions.filter((v) => planIds.has(v.plan_id)).length
    };
  }

  /* ==================== COACH VIEWS ==================== */
  function renderCoachView() {
    ensureLoaded();
    const pendingRev = state.reviews.filter((r) => r.status === 'pending').length;
    const safetyFlags = state.plans.filter((p) => p.safety_status === 'professional_review').length
      + state.feedback.filter((f) => f.adverse_reaction_reported).length;
    const tabCounts = {
      plans: state.plans.length,
      reviews: pendingRev,
      safety: safetyFlags
    };
    const tabHtml = COACH_TABS.map(([k, lbl, icn]) => {
      const cnt = tabCounts[k] || 0;
      const warnCls = (k === 'reviews' || k === 'safety') && cnt > 0 ? ' warn' : '';
      return `<button class="supp-tab ${state.tab === k ? 'on' : ''}" data-act="supp-tab" data-tab="${k}" role="tab" aria-selected="${state.tab === k ? 'true' : 'false'}">${icon(icn, 14)}<span>${escapeHtml(tr(lbl))}</span>${cnt > 0 ? `<span class="supp-tab-n${warnCls}">${numFmt(cnt)}</span>` : ''}</button>`;
    }).join('');

    const bodyMap = {
      overview: viewOverview,
      library: viewLibrary,
      plans: viewPlans,
      schedule: viewSchedule,
      stacks: viewStacks,
      safety: viewSafety,
      tracking: viewTracking,
      analytics: viewAnalytics,
      reviews: viewReviews,
      settings: viewSettings
    };
    const body = (bodyMap[state.tab] || viewOverview)();
    const modePill = state.mode === 'api'
      ? `<span class="supp-mode-pill ok">${icon('check', 11)} ${tr('Synced to database')}</span>`
      : `<span class="supp-mode-pill">${icon('zap', 11)} ${tr('Local workspace preview')}</span>`;

    return `<div class="supp-studio">
      <div class="hero supp-hero">
        <div class="row" style="justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:16px">
          <div style="flex:1;min-width:240px">
            <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:4px">
              <span class="hero-k">${tr('Nutrition')} · ${tr('Supplement Studio')}</span>
              ${modePill}
            </div>
            <h1>${tr('Supplement Studio')}</h1>
            <div class="sub">${tr('Structured supplement planning, safety review, schedules, and student adherence monitoring.')}</div>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button class="btn btn-outline btn-sm" data-act="supp-open-scan">${icon('camera', 14)} ${tr('Scan Label')}</button>
            <button class="btn btn-outline btn-sm" data-act="supp-new-ing-modal">${icon('plus', 14)} ${tr('Add Supplement')}</button>
            <button class="btn btn-primary btn-sm" data-act="supp-new-plan">${icon('plus', 14)} ${tr('Create Supplement Plan')}</button>
          </div>
        </div>
      </div>
      ${state.error ? `<div class="supp-alert supp-alert-warn">${icon('alert', 15)} <span>${escapeHtml(state.error)}</span></div>` : ''}
      <div class="supp-tabs" role="tablist">${tabHtml}</div>
      ${body}
    </div>`;
  }

  function viewOverview() {
    const activePlans = state.plans.filter((p) => p.status === 'Active' || p.status === 'Student Acknowledged');
    const studentsWithPlans = new Set(activePlans.map((p) => String(p.student_id)));
    const totalClients = studentsList().length;
    const pendingReviews = state.reviews.filter((r) => r.status === 'pending');
    const attentionPlans = state.plans.filter((p) => ['Pending Safety Review', 'Under Review'].includes(p.status) || p.safety_status === 'professional_review');
    const adverseList = state.feedback.filter((f) => f.adverse_reaction_reported);
    const an = localAnalytics();

    const kpis = [
      ['Active Plans', activePlans.length, 'stack'],
      ['Students With Active Plans', `${numFmt(studentsWithPlans.size)} / ${numFmt(totalClients)}`, 'users'],
      ['Pending Reviews', pendingReviews.length, 'clock'],
      ['Average Adherence', `${numFmt(an.overallAdherence)}%`, 'check'],
      ['Plans Needing Attention', attentionPlans.length, 'alert'],
      ['Reported Adverse Reactions', adverseList.length, 'shield']
    ];

    const todayDate = todayIso();
    const upcomingSlots = [];
    activePlans.forEach((p) => {
      const dt = localDayTypeForStudent(p.student_id);
      (p.items || []).forEach((it) => {
        upcomingSlots.push({
          student: studentName(p.student_id),
          plan: p.title,
          item: it.display_name,
          timing: it.timing,
          time: timingDefaultHour(it.timing, it.custom_time),
          dayType: dt
        });
      });
    });
    upcomingSlots.sort((a, b) => a.time.localeCompare(b.time));

    return `
      <div class="supp-kpis">${kpis.map(([k, v, icn]) => `
        <div class="card stat supp-kpi">
          <div class="row"><span class="k">${escapeHtml(tr(k))}</span><span class="sp"></span><span style="color:var(--accent-text)">${icon(icn, 16)}</span></div>
          <div class="v">${typeof v === 'number' ? numFmt(v) : escapeHtml(v)}</div>
        </div>`).join('')}
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="card-h"><span class="card-t">${icon('zap', 14)} ${tr('Quick Actions')}</span></div>
        <div class="row supp-card-b" style="gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary btn-sm" data-act="supp-new-plan">${icon('plus', 14)} ${tr('Create New Supplement Plan')}</button>
          <button class="btn btn-outline btn-sm" data-act="supp-new-ing-modal">${icon('book', 14)} ${tr('Add Supplement to Library')}</button>
          <button class="btn btn-outline btn-sm" data-act="supp-tab" data-tab="reviews">${icon('clock', 14)} ${tr('Review Pending Plan')} (${numFmt(pendingReviews.length)})</button>
          <button class="btn btn-outline btn-sm" data-act="supp-tab" data-tab="tracking">${icon('check', 14)} ${tr('View Student Tracking')}</button>
        </div>
      </div>

      <div class="supp-grid-2">
        <div class="card">
          <div class="card-h"><span class="card-t">${icon('shield', 14)} ${tr('Safety Alerts & Attention')}</span>
            <button class="btn btn-ghost btn-sm" data-act="supp-tab" data-tab="safety">${tr('Safety Center')} →</button></div>
          <div class="supp-card-b">
            ${attentionPlans.length || pendingReviews.length ? `
              ${pendingReviews.slice(0, 4).map((r) => `
                <div class="supp-row-card supp-row-warn">
                  <div><b>${escapeHtml(studentName(r.student_id))}</b> · ${statusBadge(r.severity)}
                    <div class="muted" style="font-size:12px;margin-top:3px">${escapeHtml(r.summary)}</div>
                  </div>
                  <button class="btn btn-outline btn-sm" data-act="supp-tab" data-tab="reviews">${tr('Review')}</button>
                </div>`).join('')}
              ${attentionPlans.slice(0, 4).map((p) => `
                <div class="supp-row-card">
                  <div><b>${escapeHtml(p.title)}</b> <span class="muted">· ${escapeHtml(studentName(p.student_id))}</span>
                    <div style="margin-top:4px">${statusBadge(p.status)} ${statusBadge(p.safety_status)}</div>
                  </div>
                  <button class="btn btn-outline btn-sm" data-act="supp-open-plan" data-id="${escapeHtml(p.id)}">${tr('Open')}</button>
                </div>`).join('')}
            ` : `<div class="supp-empty">${icon('check', 20)}<div>${tr('No unresolved safety alerts or flagged plans right now.')}</div></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-h"><span class="card-t">${icon('calendar', 14)} ${tr("Today's Upcoming Schedules")} (${escapeHtml(todayDate)})</span>
            <button class="btn btn-ghost btn-sm" data-act="supp-tab" data-tab="schedule">${tr('Smart Schedule')} →</button></div>
          <div class="supp-card-b">
            ${upcomingSlots.length ? upcomingSlots.slice(0, 6).map((s) => `
              <div class="supp-row-card">
                <div><span class="bdg bdg-gray" style="margin-inline-end:6px">${escapeHtml(s.time)}</span><b>${escapeHtml(s.item)}</b>
                  <div class="muted" style="font-size:12px;margin-top:2px">${escapeHtml(s.student)} · ${escapeHtml(s.timing)} · ${escapeHtml(s.dayType)}</div>
                </div>
                <span class="muted" style="font-size:11.5px">${escapeHtml(s.plan)}</span>
              </div>`).join('')
            : `<div class="supp-empty">${icon('calendar', 20)}<div>${tr('No active supplement schedules yet. Create and publish a plan to synchronize daily schedules.')}</div></div>`}
          </div>
        </div>
      </div>

      <div class="supp-grid-2" style="margin-top:16px">
        <div class="card">
          <div class="card-h"><span class="card-t">${icon('stack', 14)} ${tr('Recently Modified Plans')}</span></div>
          <div class="supp-card-b">
            ${state.plans.length ? state.plans.slice(0, 5).map((p) => `
              <div class="supp-row-card">
                <div><b>${escapeHtml(p.title)}</b>
                  <div class="muted" style="font-size:12px">${escapeHtml(studentName(p.student_id))} · v${numFmt(p.active_version || 1)} · ${escapeHtml(String(p.updated_at || '').slice(0, 10))}</div>
                </div>
                <div class="row" style="gap:6px">${statusBadge(p.status)}<button class="btn btn-ghost btn-sm" data-act="supp-open-plan" data-id="${escapeHtml(p.id)}">${tr('Open')}</button></div>
              </div>`).join('')
            : `<div class="supp-empty">${icon('stack', 20)}<div>${tr('No supplement plans created yet.')}</div><button class="btn btn-primary btn-sm" data-act="supp-new-plan">${tr('Create First Plan')}</button></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-h"><span class="card-t">${icon('activity', 14)} ${tr('Recent Activity Timeline')}</span></div>
          <div class="supp-card-b">
            ${state.notifications.length || state.logs.length ? `
              ${state.notifications.slice(0, 4).map((n) => `
                <div class="supp-row-card">
                  <div><b>${escapeHtml(n.title)}</b><div class="muted" style="font-size:12px">${escapeHtml(n.body)}</div></div>
                  <span class="muted" style="font-size:11px">${escapeHtml(String(n.created_at || '').slice(0, 10))}</span>
                </div>`).join('')}
              ${state.logs.slice(0, 4).map((l) => `
                <div class="supp-row-card">
                  <div><b>${escapeHtml(studentName(l.student_id))}</b> · ${escapeHtml(l.status)}
                    <div class="muted" style="font-size:12px">${escapeHtml(l.scheduled_date)} · ${escapeHtml(l.timing)}</div>
                  </div>
                </div>`).join('')}
            ` : `<div class="supp-empty">${icon('activity', 20)}<div>${tr('Activity timeline will populate as plans are published and students log adherence.')}</div></div>`}
          </div>
        </div>
      </div>`;
  }

  function viewLibrary() {
    const q = state.libQ.toLowerCase();
    const isProd = state.libType === 'products';
    let list = (isProd ? state.products : state.ingredients).filter((x) => {
      if (state.libStatus !== 'all' && x.status !== state.libStatus) return false;
      if (state.libCat !== 'all' && x.category_id !== state.libCat) return false;
      if (state.libFav && !x.is_favorite) return false;
      if (q) {
        const hay = [x.name, ...(x.alternative_names || []), x.description || '', x.label_reference || ''].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (state.libSort === 'recent') list = [...list].sort((a, b) => String(b.last_used_at || '').localeCompare(String(a.last_used_at || '')));
    else if (state.libSort === 'evidence') list = [...list].sort((a, b) => String(a.evidence_level || '').localeCompare(String(b.evidence_level || '')));
    else list = [...list].sort((a, b) => String(a.name).localeCompare(String(b.name)));

    return `
      <div class="card">
        <div class="card-h" style="flex-wrap:wrap;gap:10px">
          <div class="seg">
            <button class="${!isProd ? 'on' : ''}" data-act="supp-lib-type" data-v="ingredients">${tr('Ingredients')} (${numFmt(state.ingredients.length)})</button>
            <button class="${isProd ? 'on' : ''}" data-act="supp-lib-type" data-v="products">${tr('Commercial Products')} (${numFmt(state.products.length)})</button>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <input class="inp" id="supp-lib-q" placeholder="${tr('Search ingredients or products…')}" value="${escapeHtml(state.libQ)}" style="width:220px" oninput="window.SuppStudio.setLibQ(this.value)">
            <select class="sel" onchange="window.SuppStudio.setLibSort(this.value)" style="width:140px">
              <option value="name" ${state.libSort === 'name' ? 'selected' : ''}>${tr('Sort: Name')}</option>
              <option value="evidence" ${state.libSort === 'evidence' ? 'selected' : ''}>${tr('Sort: Evidence')}</option>
              <option value="recent" ${state.libSort === 'recent' ? 'selected' : ''}>${tr('Sort: Recently Used')}</option>
            </select>
            <button class="fchip ${state.libFav ? 'on' : ''}" data-act="supp-lib-fav">${icon('star', 13)} ${tr('Favorites')}</button>
            <button class="fchip ${state.libStatus === 'archived' ? 'on' : ''}" data-act="supp-lib-status">${state.libStatus === 'archived' ? tr('Showing Archived') : tr('Active Only')}</button>
            <button class="btn btn-outline btn-sm" data-act="supp-open-scan">${icon('camera', 14)} ${tr('Smart Label Scanner')}</button>
            <button class="btn btn-primary btn-sm" data-act="${isProd ? 'supp-new-prod-modal' : 'supp-new-ing-modal'}">${icon('plus', 14)} ${isProd ? tr('Add Product') : tr('Add Ingredient')}</button>
          </div>
        </div>
        <div class="supp-toolbar">
          <button class="fchip ${state.libCat === 'all' ? 'on' : ''}" data-act="supp-lib-cat" data-v="all">${tr('All Categories')}</button>
          ${state.categories.map((c) => `<button class="fchip ${state.libCat === c.id ? 'on' : ''}" data-act="supp-lib-cat" data-v="${escapeHtml(c.id)}">${escapeHtml(tr(c.name))}</button>`).join('')}
        </div>
        <div class="supp-lib-grid">
          ${list.length ? list.map((item) => `
            <div class="supp-lib-card">
              <div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px">
                <div style="flex:1;min-width:0">
                  <b style="font-size:14.5px;display:block">${escapeHtml(item.name)}</b>
                  <div class="muted" style="font-size:11.5px;margin-top:2px">${escapeHtml(tr(catName(item.category_id)))}${isProd && item.serving_size_label ? ` · ${escapeHtml(item.serving_size_label)}` : ` · ${escapeHtml(item.default_unit || 'g')}`}</div>
                </div>
                <div class="row" style="gap:4px;flex:none">
                  ${item.is_verified_reference ? `<span class="bdg bdg-lime" title="${tr('Verified Reference Data')}">${tr('Verified Ref')}</span>` : `<span class="bdg bdg-gray">${tr('Coach Entry')}</span>`}
                  ${!isProd ? `<button class="btn btn-ghost btn-icon" style="color:${item.is_favorite ? '#EAB308' : 'var(--ink3)'}" data-act="supp-fav-ing" data-id="${escapeHtml(item.id)}" title="${tr('Favorite')}">${icon('star', 14)}</button>` : ''}
                </div>
              </div>
              <div class="muted" style="font-size:12px;margin:8px 0;line-height:1.45">${escapeHtml(item.description || tr('No description provided.'))}</div>
              ${!isProd ? `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
                <span class="bdg bdg-blue">${tr('Evidence')}: ${escapeHtml(tr(item.evidence_level || 'unspecified'))}</span>
                ${(item.allergens || []).length ? `<span class="bdg bdg-amber">${tr('Allergens')}: ${escapeHtml(item.allergens.map(tr).join(', '))}</span>` : ''}
              </div>` : `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
                <span class="bdg bdg-gray">${escapeHtml(tr(item.form || 'powder'))}</span>
                ${(item.ingredients || []).length ? `<span class="bdg bdg-blue">${numFmt(item.ingredients.length)} ${tr('active ingredients')}</span>` : `<span class="bdg bdg-amber">${tr('Incomplete ingredient breakdown')}</span>`}
              </div>`}
              <div class="row" style="gap:6px;justify-content:flex-end;margin-top:auto">
                <button class="btn btn-outline btn-sm" data-act="${isProd ? 'supp-view-prod' : 'supp-view-ing'}" data-id="${escapeHtml(item.id)}">${tr('Profile')}</button>
                ${!item.is_verified_reference ? `<button class="btn btn-ghost btn-sm" data-act="${isProd ? 'supp-edit-prod' : 'supp-edit-ing'}" data-id="${escapeHtml(item.id)}">${icon('edit', 13)} ${tr('Edit')}</button>` : ''}
                ${!item.is_verified_reference ? `<button class="btn btn-ghost btn-sm" data-act="${isProd ? 'supp-arch-prod' : 'supp-arch-ing'}" data-id="${escapeHtml(item.id)}">${item.status === 'archived' ? tr('Restore') : tr('Archive')}</button>` : ''}
              </div>
            </div>`).join('')
          : `<div class="supp-empty" style="grid-column:1/-1">${icon('search', 22)}<div>${tr('No matching supplements found. Try clearing filters or add a custom entry.')}</div></div>`}
        </div>
      </div>`;
  }

  function viewPlans() {
    if (state.builderOpen && state.draftPlan) return viewPlanBuilder();

    const filtered = state.plans.filter((p) => {
      if (state.planFilterStatus !== 'All' && p.status !== state.planFilterStatus) return false;
      if (state.planFilterStudent !== 'all' && String(p.student_id) !== String(state.planFilterStudent)) return false;
      return true;
    });

    return `
      <div class="card">
        <div class="card-h" style="flex-wrap:wrap;gap:10px">
          <span class="card-t">${icon('stack', 14)} ${tr('Supplement Plans')} (${numFmt(filtered.length)})</span>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <select class="sel" onchange="window.SuppStudio.setPlanStudent(this.value)" style="width:170px">
              <option value="all">${tr('All Students')}</option>
              ${studentsList().map((c) => `<option value="${c.id}" ${String(state.planFilterStudent) === String(c.id) ? 'selected' : ''}>${escapeHtml(tr(c.name))}</option>`).join('')}
            </select>
            <select class="sel" onchange="window.SuppStudio.setPlanStatus(this.value)" style="width:180px">
              <option value="All">${tr('All Statuses')}</option>
              ${PLAN_STATUSES.map((st) => `<option value="${st}" ${state.planFilterStatus === st ? 'selected' : ''}>${escapeHtml(tr(st))}</option>`).join('')}
            </select>
            <button class="btn btn-primary btn-sm" data-act="supp-new-plan">${icon('plus', 14)} ${tr('New Supplement Plan')}</button>
          </div>
        </div>
        <div style="overflow-x:auto">
          <table class="tbl tbl-responsive-cards">
            <thead><tr><th>${tr('Plan')}</th><th>${tr('Student')}</th><th>${tr('Items')}</th><th>${tr('Version')}</th><th>${tr('Safety')}</th><th>${tr('Status')}</th><th style="text-align:end">${tr('Actions')}</th></tr></thead>
            <tbody>
              ${filtered.length ? filtered.map((p) => `
                <tr>
                  <td data-label="${tr('Plan')}"><b>${escapeHtml(p.title)}</b><div class="muted" style="font-size:11.5px">${escapeHtml(p.goal || '—')} · ${escapeHtml(p.timezone || 'UTC')}</div></td>
                  <td data-label="${tr('Student')}">${escapeHtml(studentName(p.student_id))}</td>
                  <td data-label="${tr('Items')}">${numFmt((p.items || []).length)}</td>
                  <td data-label="${tr('Version')}">v${numFmt(p.active_version || 1)} ${p.published_version ? `<span class="muted">(pub v${numFmt(p.published_version)})</span>` : ''}</td>
                  <td data-label="${tr('Safety')}">${statusBadge(p.safety_status || 'clear')}</td>
                  <td data-label="${tr('Status')}">${statusBadge(p.status)}</td>
                  <td data-label="${tr('Actions')}" class="supp-actions-cell">
                    <button class="btn btn-outline btn-sm" data-act="supp-open-plan" data-id="${escapeHtml(p.id)}">${tr('Edit')}</button>
                    <button class="btn btn-ghost btn-sm" data-act="supp-preview-plan" data-id="${escapeHtml(p.id)}">${tr('Preview')}</button>
                    ${p.status === 'Draft' || p.status === 'Coach Approved' || p.status === 'Student Acknowledged' || p.status === 'Paused' ? `<button class="btn btn-primary btn-sm" data-act="supp-activate-plan" data-id="${escapeHtml(p.id)}">${tr('Activate')}</button>` : ''}
                    ${p.status === 'Active' ? `<button class="btn btn-ghost btn-sm" data-act="supp-pause-plan" data-id="${escapeHtml(p.id)}">${tr('Pause')}</button>` : ''}
                    ${p.status !== 'Archived' ? `<button class="btn btn-ghost btn-sm" style="color:var(--red)" data-act="supp-archive-plan" data-id="${escapeHtml(p.id)}">${tr('Archive')}</button>` : ''}
                  </td>
                </tr>`).join('')
              : `<tr><td colspan="7"><div class="supp-empty">${icon('stack', 20)}<div>${tr('No supplement plans match the current filters.')}</div><button class="btn btn-primary btn-sm" data-act="supp-new-plan">${tr('Create Supplement Plan')}</button></div></td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function viewPlanBuilder() {
    const dp = state.draftPlan;
    const stClient = studentById(dp.student_id);
    const stSafety = state.safetyProfiles.find((s) => String(s.student_id) === String(dp.student_id));
    const stackRes = localRunStackAnalysis(dp, dp.items || []);
    const steps = [[1, '1. Select Student'], [2, '2. Student Context'], [3, '3. Select Supplements'], [4, '4. Configure & Review']];

    return `
      <div class="card">
        <div class="card-h" style="flex-wrap:wrap;gap:10px">
          <div class="row" style="gap:8px">
            <button class="btn btn-ghost btn-sm" data-act="supp-builder-close">${icon('chevL', 14)} ${tr('Back to Plans')}</button>
            <b>${dp.id ? escapeHtml(dp.title || 'Edit Plan') : tr('New Supplement Plan')}</b>
            ${statusBadge(dp.status || 'Draft')}
            ${state.builderDirty ? `<span class="bdg bdg-amber">${tr('Unsaved edits')}</span>` : ''}
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            <button class="btn btn-outline btn-sm" data-act="supp-builder-save" ${state.busy ? 'disabled' : ''}>${icon('check', 14)} ${tr('Save Draft')}</button>
            <button class="btn btn-outline btn-sm" data-act="supp-builder-submit" ${state.busy ? 'disabled' : ''}>${tr('Submit for Safety Review')}</button>
            <button class="btn btn-primary btn-sm" data-act="supp-builder-publish" ${state.busy ? 'disabled' : ''}>${icon('zap', 14)} ${tr('Publish Active Plan')}</button>
          </div>
        </div>
        <div class="supp-toolbar">
          ${steps.map(([n, l]) => `<button class="fchip ${state.builderStep === n ? 'on' : ''}" data-act="supp-bstep" data-s="${n}">${escapeHtml(tr(l))}</button>`).join('')}
        </div>

        <div class="supp-card-b">
          ${state.builderStep === 1 ? `
            <div class="fgrid">
              <div class="field"><label class="lbl">${tr('Student')} *</label>
                <select class="sel" id="sb-student" onchange="window.SuppStudio.updDraftField('student_id',this.value)">
                  <option value="">${tr('Choose a student…')}</option>
                  ${studentsList().map((c) => `<option value="${c.id}" ${String(dp.student_id) === String(c.id) ? 'selected' : ''}>${escapeHtml(tr(c.name))} · ${escapeHtml(tr(c.goal || ''))}</option>`).join('')}
                </select>
              </div>
              <div class="field"><label class="lbl">${tr('Plan Title')} *</label>
                <input class="inp" id="sb-title" value="${escapeHtml(dp.title || '')}" placeholder="${tr('e.g. Hypertrophy Foundation Stack')}" oninput="window.SuppStudio.updDraftField('title',this.value)">
              </div>
              <div class="field"><label class="lbl">${tr('Goal')}</label>
                <input class="inp" id="sb-goal" value="${escapeHtml(dp.goal || '')}" placeholder="${tr('Strength, hydration, recovery…')}" oninput="window.SuppStudio.updDraftField('goal',this.value)">
              </div>
              <div class="field"><label class="lbl">${tr('Timezone')}</label>
                <input class="inp" id="sb-tz" value="${escapeHtml(dp.timezone || 'UTC')}" oninput="window.SuppStudio.updDraftField('timezone',this.value)">
              </div>
              <div class="field"><label class="lbl">${tr('Start Date')}</label>
                <input class="inp" type="date" value="${escapeHtml(dp.start_date || todayIso())}" onchange="window.SuppStudio.updDraftField('start_date',this.value)">
              </div>
              <div class="field"><label class="lbl">${tr('Duration (days)')}</label>
                <input class="inp" type="number" min="1" value="${Number(dp.duration_days) || 28}" oninput="window.SuppStudio.updDraftField('duration_days',+this.value||28)">
              </div>
              <div class="field" style="grid-column:1/-1"><label class="lbl">${tr('Coach Notes (internal)')}</label>
                <textarea class="ta" rows="2" oninput="window.SuppStudio.updDraftField('coach_notes',this.value)">${escapeHtml(dp.coach_notes || '')}</textarea>
              </div>
            </div>
            <div class="row" style="justify-content:flex-end;margin-top:14px">
              <button class="btn btn-primary btn-sm" data-act="supp-bstep" data-s="2">${tr('Next: Review Student Info')} ${icon('arrowR', 14)}</button>
            </div>
          ` : ''}

          ${state.builderStep === 2 ? `
            ${stClient ? `
              <div class="supp-grid-2">
                <div class="ccard">
                  <b style="font-size:14px">${escapeHtml(tr(stClient.name))}</b>
                  <div class="muted" style="font-size:12px;margin-top:4px">${tr('Goal')}: ${escapeHtml(tr(stClient.goal || '—'))} · ${tr('Weight')}: ${stClient.weight || '—'} kg · ${tr('Training')}: ${escapeHtml(tr(stClient.freq || '—'))}</div>
                  <div class="muted" style="font-size:12px;margin-top:6px">${tr('Intake Medications')}: <b>${escapeHtml(stClient.intake?.meds || tr('None reported'))}</b></div>
                  <div class="muted" style="font-size:12px;margin-top:3px">${tr('Intake Injuries / Health')}: <b>${escapeHtml(stClient.intake?.injuries || tr('None reported'))}</b></div>
                </div>
                <div class="ccard">
                  <div class="row" style="justify-content:space-between"><b>${tr('Safety Center Disclosures')}</b>${statusBadge(stSafety?.safety_status || 'caution')}</div>
                  <div class="muted" style="font-size:12px;margin-top:6px">${tr('Allergies')}: <b>${escapeHtml((stSafety?.allergies || []).join(', ') || tr('Not recorded'))}</b></div>
                  <div class="muted" style="font-size:12px;margin-top:3px">${tr('Medications')}: <b>${escapeHtml((stSafety?.medications || []).join(', ') || tr('Not recorded'))}</b></div>
                  <div class="muted" style="font-size:12px;margin-top:3px">${tr('Disclosures')}: <b>${escapeHtml((stSafety?.health_disclosures || []).join(', ') || tr('Not recorded'))}</b></div>
                  <button class="btn btn-outline btn-sm" style="margin-top:8px" data-act="supp-jump-safety" data-sid="${stClient.id}">${tr('Open in Safety Center')}</button>
                </div>
              </div>
            ` : `<div class="supp-empty">${tr('Please select a student in Step 1 first.')}</div>`}
            <div class="row" style="justify-content:space-between;margin-top:14px">
              <button class="btn btn-outline btn-sm" data-act="supp-bstep" data-s="1">${tr('Previous')}</button>
              <button class="btn btn-primary btn-sm" data-act="supp-bstep" data-s="3">${tr('Next: Select Supplements')} ${icon('arrowR', 14)}</button>
            </div>
          ` : ''}

          ${state.builderStep === 3 ? `
            <div class="supp-grid-2">
              <div>
                <div class="row" style="justify-content:space-between;margin-bottom:8px"><b>${tr('Ingredients')}</b><span class="muted" style="font-size:11.5px">${tr('Click to add to plan')}</span></div>
                <div class="supp-pick-list">
                  ${state.ingredients.filter((i) => i.status === 'active').map((i) => `
                    <div class="supp-row-card">
                      <div><b>${escapeHtml(i.name)}</b><div class="muted" style="font-size:11.5px">${escapeHtml(tr(catName(i.category_id)))} · ${escapeHtml(i.default_unit)}</div></div>
                      <button class="btn btn-outline btn-sm" data-act="supp-add-item-ing" data-id="${escapeHtml(i.id)}">${icon('plus', 13)} ${tr('Add')}</button>
                    </div>`).join('')}
                </div>
              </div>
              <div>
                <div class="row" style="justify-content:space-between;margin-bottom:8px"><b>${tr('Commercial Products')}</b><span class="muted" style="font-size:11.5px">${tr('Brand / serving entries')}</span></div>
                <div class="supp-pick-list">
                  ${state.products.filter((p) => p.status === 'active').map((p) => `
                    <div class="supp-row-card">
                      <div><b>${escapeHtml(p.name)}</b><div class="muted" style="font-size:11.5px">${escapeHtml(p.serving_size_label || p.form)}</div></div>
                      <button class="btn btn-outline btn-sm" data-act="supp-add-item-prod" data-id="${escapeHtml(p.id)}">${icon('plus', 13)} ${tr('Add')}</button>
                    </div>`).join('')}
                </div>
              </div>
            </div>
            <div class="row" style="justify-content:space-between;margin-top:14px">
              <button class="btn btn-outline btn-sm" data-act="supp-bstep" data-s="2">${tr('Previous')}</button>
              <button class="btn btn-primary btn-sm" data-act="supp-bstep" data-s="4">${tr('Next: Configure Items')} (${numFmt((dp.items || []).length)}) ${icon('arrowR', 14)}</button>
            </div>
          ` : ''}

          ${state.builderStep === 4 ? `
            ${stackRes.findings.length ? `
              <div class="supp-alert ${stackRes.highestSeverity === 'professional_review' ? 'supp-alert-bad' : 'supp-alert-warn'}" style="margin-bottom:14px">
                ${icon('shield', 16)}
                <div style="flex:1">
                  <b>${tr('Live Stack Check')}: ${statusBadge(stackRes.safetyStatus)}</b>
                  <div class="muted" style="font-size:12px;margin-top:3px">${stackRes.findings.slice(0, 3).map((f) => escapeHtml(f.title)).join(' · ')}</div>
                </div>
              </div>` : ''}
            ${(dp.items || []).length ? dp.items.map((it, idx) => `
              <div class="supp-item-editor">
                <div class="row" style="justify-content:space-between;margin-bottom:10px;flex-wrap:wrap;gap:8px">
                  <div class="row" style="gap:8px">
                    <span class="bdg bdg-lime">#${numFmt(idx + 1)}</span>
                    <b>${escapeHtml(it.display_name)}</b>
                    <span class="bdg bdg-gray">${escapeHtml(tr(it.item_type))}</span>
                  </div>
                  <div class="row" style="gap:4px">
                    <button class="btn btn-ghost btn-sm" data-act="supp-item-up" data-i="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
                    <button class="btn btn-ghost btn-sm" data-act="supp-item-dn" data-i="${idx}" ${idx === dp.items.length - 1 ? 'disabled' : ''}>↓</button>
                    <button class="btn btn-ghost btn-sm" data-act="supp-item-dup" data-i="${idx}">${icon('copy', 13)} ${tr('Duplicate')}</button>
                    <button class="btn btn-ghost btn-sm" style="color:var(--red)" data-act="supp-item-del" data-i="${idx}">${icon('trash', 13)}</button>
                  </div>
                </div>
                <div class="fgrid">
                  <div class="field"><label class="lbl">${tr('Serving Amount')} *</label><input class="inp" type="number" step="0.25" min="0.25" value="${it.serving_amount ?? 1}" oninput="window.SuppStudio.updItem(${idx},'serving_amount',+this.value)"></div>
                  <div class="field"><label class="lbl">${tr('Amount Value')}</label><input class="inp" type="number" step="0.1" value="${it.amount_value ?? ''}" oninput="window.SuppStudio.updItem(${idx},'amount_value',this.value===''?'':+this.value)"></div>
                  <div class="field"><label class="lbl">${tr('Unit')}</label><input class="inp" value="${escapeHtml(it.unit || 'g')}" oninput="window.SuppStudio.updItem(${idx},'unit',this.value)"></div>
                  <div class="field"><label class="lbl">${tr('Frequency')}</label>
                    <select class="sel" onchange="window.SuppStudio.updItem(${idx},'frequency',this.value)">
                      ${FREQUENCIES.map((f) => `<option value="${f}" ${it.frequency === f ? 'selected' : ''}>${escapeHtml(tr(f))}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field"><label class="lbl">${tr('Timing')}</label>
                    <select class="sel" onchange="window.SuppStudio.updItem(${idx},'timing',this.value)">
                      ${TIMINGS.map((tm) => `<option value="${tm}" ${it.timing === tm ? 'selected' : ''}>${escapeHtml(tr(tm))}</option>`).join('')}
                    </select>
                  </div>
                  ${it.timing === 'Custom time' ? `<div class="field"><label class="lbl">${tr('Custom Time')} *</label><input class="inp" placeholder="HH:MM" value="${escapeHtml(it.custom_time || '')}" oninput="window.SuppStudio.updItem(${idx},'custom_time',this.value)"></div>` : ''}
                  <div class="field"><label class="lbl">${tr('Duration (days)')}</label><input class="inp" type="number" min="1" value="${it.duration_days ?? ''}" oninput="window.SuppStudio.updItem(${idx},'duration_days',this.value?+this.value:null)"></div>
                  <div class="field"><label class="lbl">${tr('Label / Source Reference')}</label><input class="inp" value="${escapeHtml(it.label_reference || '')}" placeholder="${tr('e.g. Brand Lot / Supplement Facts')}" oninput="window.SuppStudio.updItem(${idx},'label_reference',this.value)"></div>
                  <div class="field" style="grid-column:1/-1"><label class="lbl">${tr('Instructions for Student')}</label><input class="inp" value="${escapeHtml(it.instructions || '')}" placeholder="${tr('Mix with 300ml water, take with food…')}" oninput="window.SuppStudio.updItem(${idx},'instructions',this.value)"></div>
                </div>
              </div>`).join('')
            : `<div class="supp-empty">${icon('plus', 20)}<div>${tr('No items added yet. Go to Step 3 to add ingredients or products.')}</div><button class="btn btn-outline btn-sm" data-act="supp-bstep" data-s="3">${tr('Add Supplements')}</button></div>`}
          ` : ''}
        </div>
      </div>`;
  }

  function viewSchedule() {
    const clients = studentsList();
    if (!state.schedStudentId && clients.length) state.schedStudentId = String(clients[0].id);
    const sid = state.schedStudentId;
    const activePlans = state.plans.filter((p) => String(p.student_id) === String(sid) && ['Active', 'Student Acknowledged', 'Coach Approved', 'Under Review'].includes(p.status));
    const dayType = state.schedDayType;
    const slots = [];
    activePlans.forEach((p) => {
      (p.items || []).forEach((it) => {
        const freq = String(it.frequency || 'Daily').toLowerCase();
        if (dayType === 'rest' && freq.includes('training days only')) return;
        if (dayType === 'training' && freq.includes('rest days only')) return;
        slots.push({ plan: p, item: it, time: timingDefaultHour(it.timing, it.custom_time) });
      });
    });
    slots.sort((a, b) => a.time.localeCompare(b.time));

    const db = (fd().DB || {})[sid];
    const split = Array.isArray(db?.split) ? db.split : [];
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    return `
      <div class="supp-alert supp-alert-info" style="margin-bottom:14px">
        ${icon('calendar', 16)}
        <div>${tr('Smart Schedule synchronizes supplement windows with the student training calendar. Supplement amounts are never modified automatically based on workout intensity.')}</div>
      </div>
      <div class="card">
        <div class="card-h" style="flex-wrap:wrap;gap:10px">
          <span class="card-t">${icon('calendar', 14)} ${tr('Daily & Weekly Schedule Engine')}</span>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <select class="sel" onchange="window.SuppStudio.setSchedStudent(this.value)" style="width:180px">
              ${clients.map((c) => `<option value="${c.id}" ${String(sid) === String(c.id) ? 'selected' : ''}>${escapeHtml(tr(c.name))}</option>`).join('')}
            </select>
            <div class="seg">
              <button class="${dayType === 'training' ? 'on' : ''}" data-act="supp-sched-day" data-v="training">${tr('Training Day')}</button>
              <button class="${dayType === 'rest' ? 'on' : ''}" data-act="supp-sched-day" data-v="rest">${tr('Rest Day')}</button>
            </div>
          </div>
        </div>
        <div class="supp-card-b">
          <h4 style="margin:0 0 10px;font-size:13px">${tr('Daily Timeline')} (${escapeHtml(tr(dayType === 'training' ? 'Training Day' : 'Rest Day'))})</h4>
          ${slots.length ? slots.map((s) => `
            <div class="supp-row-card">
              <div class="row" style="gap:10px">
                <span class="bdg bdg-lime">${escapeHtml(s.time)}</span>
                <div><b>${escapeHtml(s.item.display_name)}</b> · ${numFmt(s.item.serving_amount)} ${escapeHtml(s.item.unit || tr('serving'))}
                  <div class="muted" style="font-size:12px">${escapeHtml(tr(s.item.timing))} · ${escapeHtml(s.plan.timezone || 'UTC')}${s.item.instructions ? ' · ' + escapeHtml(s.item.instructions) : ''}</div>
                </div>
              </div>
              <span class="bdg bdg-gray">${escapeHtml(s.plan.title)}</span>
            </div>`).join('')
          : `<div class="supp-empty">${icon('calendar', 20)}<div>${tr('No active supplement schedule items for this student on this day type.')}</div></div>`}

          <h4 style="margin:18px 0 10px;font-size:13px">${tr('Weekly Training-Synchronized Calendar')}</h4>
          <div class="supp-week-grid">
            ${days.map((d, di) => {
              const slot = split[di];
              const isRest = slot && slot.t === 'rest';
              const isTrain = slot && slot.t === 'w';
              const dayItems = activePlans.flatMap((p) => (p.items || []).filter((it) => {
                const f = String(it.frequency || '').toLowerCase();
                if (isRest && f.includes('training days only')) return false;
                if (!isRest && f.includes('rest days only')) return false;
                return true;
              }));
              return `<div class="supp-week-cell">
                <div class="row" style="justify-content:space-between;margin-bottom:6px">
                  <b>${escapeHtml(tr(d))}</b>
                  <span class="bdg ${isRest ? 'bdg-gray' : (isTrain ? 'bdg-lime' : 'bdg-blue')}">${isRest ? tr('Rest') : (isTrain ? tr('Train') : tr('Open'))}</span>
                </div>
                <div class="muted" style="font-size:11.5px">${numFmt(dayItems.length)} ${tr('scheduled items')}</div>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>`;
  }

  function viewStacks() {
    if (!state.stackPlanId && state.plans.length) state.stackPlanId = state.plans[0].id;
    const plan = state.plans.find((p) => p.id === state.stackPlanId) || null;
    const liveRes = plan ? localRunStackAnalysis(plan, plan.items || []) : null;
    const res = state.lastStackResult || liveRes;

    return `
      <div class="supp-alert supp-alert-info" style="margin-bottom:14px">
        ${icon('shield', 16)}
        <div>${escapeHtml(tr(STACK_DISCLAIMER))}</div>
      </div>
      <div class="card">
        <div class="card-h" style="flex-wrap:wrap;gap:10px">
          <span class="card-t">${icon('zap', 14)} ${tr('Stack Manager & Interaction Checker')}</span>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <select class="sel" onchange="window.SuppStudio.setStackPlan(this.value)" style="width:230px">
              ${state.plans.length ? state.plans.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === state.stackPlanId ? 'selected' : ''}>${escapeHtml(p.title)} (${escapeHtml(studentName(p.student_id))})</option>`).join('')
                : `<option value="">${tr('No plans available')}</option>`}
            </select>
            <button class="btn btn-primary btn-sm" data-act="supp-run-stack" ${!plan ? 'disabled' : ''}>${icon('zap', 14)} ${tr('Run Stack Analysis')}</button>
          </div>
        </div>
        <div class="supp-card-b">
          ${res ? `
            <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap">
              <b>${tr('Highest Severity')}:</b> ${statusBadge(res.highestSeverity)}
              <span class="muted" style="font-size:12px">${numFmt(res.findings.length)} ${tr('findings')} · ${numFmt(res.totals.length)} ${tr('active ingredients aggregated')}</span>
            </div>
            ${res.totals.length ? `
              <table class="tbl" style="margin-bottom:14px">
                <thead><tr><th>${tr('Ingredient')}</th><th>${tr('Occurrences')}</th><th>${tr('Total Declared Daily')}</th><th>${tr('Sources')}</th></tr></thead>
                <tbody>${res.totals.map((tRow) => `
                  <tr>
                    <td><b>${escapeHtml(tRow.name)}</b></td>
                    <td>${numFmt(tRow.occurrences)}</td>
                    <td>${tRow.total_amount != null ? `${numFmt(tRow.total_amount)} ${escapeHtml(tRow.unit)}` : tr('Not declared')}</td>
                    <td class="muted" style="font-size:12px">${escapeHtml((tRow.sources || []).join(', '))}</td>
                  </tr>`).join('')}</tbody>
              </table>` : ''}
            ${res.findings.length ? res.findings.map((f) => `
              <div class="supp-row-card ${f.severity === 'professional_review' ? 'supp-row-bad' : (f.severity === 'caution' ? 'supp-row-warn' : '')}">
                <div style="flex:1">
                  <div class="row" style="gap:8px">${statusBadge(f.severity)}<b>${escapeHtml(f.title)}</b></div>
                  <div class="muted" style="font-size:12.5px;margin-top:4px">${escapeHtml(f.explanation)}</div>
                  ${f.guidance ? `<div style="font-size:12px;margin-top:4px"><b>${tr('Guidance')}:</b> ${escapeHtml(f.guidance)}</div>` : ''}
                  <div class="muted" style="font-size:11px;margin-top:4px">${tr('Source')}: ${escapeHtml(f.source || 'Formadock Rules')} ${f.sourceDate ? `(${escapeHtml(f.sourceDate)})` : ''}</div>
                </div>
              </div>`).join('')
            : `<div class="supp-empty">${icon('check', 20)}<div>${tr('No structured warnings detected in current data. Remember: absence of warnings is not proof of safety.')}</div></div>`}
            ${plan ? `
              <div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
                <label class="lbl">${tr('Coach Review & Acknowledgement Notes')}</label>
                <div class="row" style="gap:8px;margin-top:6px">
                  <input class="inp" id="supp-stack-doc" placeholder="${tr('Document rationale or healthcare consultation status…')}" style="flex:1">
                  <button class="btn btn-outline btn-sm" data-act="supp-ack-stack">${icon('check', 14)} ${tr('Acknowledge & Document')}</button>
                </div>
              </div>` : ''}
          ` : `<div class="supp-empty">${icon('zap', 20)}<div>${tr('Create a supplement plan to inspect overlapping ingredients and intake totals.')}</div></div>`}
        </div>
      </div>`;
  }

  function viewSafety() {
    const clients = studentsList();
    if (!state.safetyStudentId && clients.length) state.safetyStudentId = String(clients[0].id);
    const sid = state.safetyStudentId;
    const stClient = studentById(sid);
    const prof = state.safetyProfiles.find((p) => String(p.student_id) === String(sid)) || {
      student_id: sid, allergies: [], medications: [], health_disclosures: [], contraindications: [], adverse_reactions: [], safety_notes: '', safety_status: 'clear'
    };

    return `
      <div class="supp-alert supp-alert-warn" style="margin-bottom:14px">
        ${icon('shield', 16)}
        <div>${tr('Coaches are not medical professionals by default. This platform does not diagnose conditions or prescribe treatments. Serious unresolved safety alerts block plan activation until review is completed; refer to an appropriately qualified healthcare professional when indicated.')}</div>
      </div>
      <div class="supp-grid-2">
        <div class="card">
          <div class="card-h" style="flex-wrap:wrap;gap:8px">
            <span class="card-t">${icon('user', 14)} ${tr('Student Safety Profile')}</span>
            <select class="sel" onchange="window.SuppStudio.setSafetyStudent(this.value)" style="width:190px">
              ${clients.map((c) => `<option value="${c.id}" ${String(sid) === String(c.id) ? 'selected' : ''}>${escapeHtml(tr(c.name))}</option>`).join('')}
            </select>
          </div>
          <div class="supp-card-b supp-stack">
            ${stClient ? `
              <div class="row" style="justify-content:space-between;margin-bottom:10px">
                <span class="muted" style="font-size:12px">${tr('Intake Meds')}: ${escapeHtml(stClient.intake?.meds || '—')} · ${tr('Intake Injuries')}: ${escapeHtml(stClient.intake?.injuries || '—')}</span>
                ${statusBadge(prof.safety_status)}
              </div>
              <div class="field"><label class="lbl">${tr('Reported Allergies (comma-separated)')}</label><input class="inp" id="saf-allergies" value="${escapeHtml((prof.allergies || []).join(', '))}"></div>
              <div class="field" style="margin-top:8px"><label class="lbl">${tr('Reported Medication Use (comma-separated)')}</label><input class="inp" id="saf-meds" value="${escapeHtml((prof.medications || []).join(', '))}"></div>
              <div class="field" style="margin-top:8px"><label class="lbl">${tr('Health Disclosures (comma-separated)')}</label><input class="inp" id="saf-health" value="${escapeHtml((prof.health_disclosures || []).join(', '))}"></div>
              <div class="field" style="margin-top:8px"><label class="lbl">${tr('Contraindication Records (comma-separated)')}</label><input class="inp" id="saf-contra" value="${escapeHtml((prof.contraindications || []).join(', '))}"></div>
              <div class="field" style="margin-top:8px"><label class="lbl">${tr('Safety Status')}</label>
                <select class="sel" id="saf-status">
                  <option value="clear" ${prof.safety_status === 'clear' ? 'selected' : ''}>${tr('No known issue identified in available records')}</option>
                  <option value="caution" ${prof.safety_status === 'caution' ? 'selected' : ''}>${tr('Caution')}</option>
                  <option value="professional_review" ${prof.safety_status === 'professional_review' ? 'selected' : ''}>${tr('Professional review required')}</option>
                </select>
              </div>
              <div class="field" style="margin-top:8px"><label class="lbl">${tr('Supplement Safety Notes')}</label><textarea class="ta" rows="2" id="saf-notes">${escapeHtml(prof.safety_notes || '')}</textarea></div>
              <button class="btn btn-primary btn-sm" style="margin-top:12px" data-act="supp-save-safety" data-sid="${escapeHtml(sid)}">${icon('check', 14)} ${tr('Save Safety Profile')}</button>
            ` : `<div class="supp-empty">${tr('No students in workspace.')}</div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-h" style="flex-wrap:wrap;gap:8px">
            <span class="card-t">${icon('shield', 14)} ${tr('Configurable Safety Rules')} (${numFmt(state.safetyRules.length)})</span>
            <button class="btn btn-outline btn-sm" data-act="supp-new-rule-modal">${icon('plus', 14)} ${tr('Add Safety Rule')}</button>
          </div>
          <div class="supp-card-b" style="max-height:460px;overflow-y:auto">
            ${state.safetyRules.map((r) => `
              <div class="supp-row-card">
                <div>
                  <div class="row" style="gap:6px">${statusBadge(r.severity)}<b>${escapeHtml(r.title)}</b></div>
                  <div class="muted" style="font-size:12px;margin-top:3px">${escapeHtml(r.explanation)}</div>
                  <div class="muted" style="font-size:11px;margin-top:3px">${tr('Source')}: ${escapeHtml(r.source)} · ${escapeHtml(r.rule_date)}</div>
                </div>
              </div>`).join('')}
          </div>
        </div>
      </div>`;
  }

  function viewTracking() {
    const logs = state.logs.filter((l) => {
      if (state.trackStudentId !== 'all' && String(l.student_id) !== String(state.trackStudentId)) return false;
      if (state.trackDate && l.scheduled_date !== state.trackDate) return false;
      return true;
    });
    const fbs = state.feedback.filter((f) => state.trackStudentId === 'all' || String(f.student_id) === String(state.trackStudentId));

    return `
      <div class="supp-grid-2">
        <div class="card">
          <div class="card-h" style="flex-wrap:wrap;gap:8px">
            <span class="card-t">${icon('check', 14)} ${tr('Student Adherence Logs')} (${numFmt(logs.length)})</span>
            <div class="row" style="gap:6px">
              <select class="sel" onchange="window.SuppStudio.setTrackStudent(this.value)" style="width:160px">
                <option value="all">${tr('All Students')}</option>
                ${studentsList().map((c) => `<option value="${c.id}" ${String(state.trackStudentId) === String(c.id) ? 'selected' : ''}>${escapeHtml(tr(c.name))}</option>`).join('')}
              </select>
              <input class="inp" type="date" value="${escapeHtml(state.trackDate)}" onchange="window.SuppStudio.setTrackDate(this.value)" style="width:145px">
            </div>
          </div>
          <div class="supp-card-b">
            ${logs.length ? logs.slice(0, 30).map((l) => `
              <div class="supp-row-card">
                <div><b>${escapeHtml(studentName(l.student_id))}</b> · ${escapeHtml(tr(l.timing))}
                  <div class="muted" style="font-size:12px">${escapeHtml(l.scheduled_date)} · ${escapeHtml(tr(l.day_type))}${l.notes ? ' · ' + escapeHtml(l.notes) : ''}</div>
                </div>
                <span class="bdg ${l.status === 'Taken' ? 'bdg-green' : (l.status === 'Missed' ? 'bdg-red' : 'bdg-amber')}">${escapeHtml(tr(l.status))}</span>
              </div>`).join('')
            : `<div class="supp-empty">${icon('check', 20)}<div>${tr('No adherence logs recorded yet for this filter.')}</div></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-h"><span class="card-t">${icon('alert', 14)} ${tr('Student Feedback & Adverse Reactions')}</span></div>
          <div class="supp-card-b">
            ${fbs.length ? fbs.slice(0, 25).map((f) => `
              <div class="supp-row-card ${f.adverse_reaction_reported ? 'supp-row-bad' : ''}">
                <div>
                  <div class="row" style="gap:6px"><b>${escapeHtml(studentName(f.student_id))}</b>
                    ${f.adverse_reaction_reported ? `<span class="bdg bdg-red">${tr('Adverse Reaction')}: ${escapeHtml(f.severity)}</span>` : `<span class="bdg bdg-gray">${escapeHtml(f.feedback_date)}</span>`}
                  </div>
                  ${f.sleep_feedback ? `<div class="muted" style="font-size:12px;margin-top:3px">${tr('Sleep')}: ${escapeHtml(f.sleep_feedback)}</div>` : ''}
                  ${f.digestive_feedback ? `<div class="muted" style="font-size:12px">${tr('Digestive')}: ${escapeHtml(f.digestive_feedback)}</div>` : ''}
                  ${f.general_feedback ? `<div class="muted" style="font-size:12px">${escapeHtml(f.general_feedback)}</div>` : ''}
                  ${f.adverse_reaction_reported ? `<div style="font-size:11.5px;color:var(--red);margin-top:4px">${tr('Flagged for review. Recommend medical evaluation when warranted; never auto-modify plan.')}</div>` : ''}
                </div>
              </div>`).join('')
            : `<div class="supp-empty">${icon('mail', 20)}<div>${tr('No student feedback or adverse reactions reported.')}</div></div>`}
          </div>
        </div>
      </div>`;
  }

  function viewAnalytics() {
    const an = localAnalytics();
    const maxTotal = Math.max(1, ...an.dailyTrend.map((d) => d.total));
    return `
      <div class="supp-alert supp-alert-info" style="margin-bottom:14px">
        ${icon('chart', 16)}
        <div>${escapeHtml(tr(ANALYTICS_DISCLAIMER))}</div>
      </div>
      <div class="card" style="margin-bottom:16px">
        <div class="card-h" style="flex-wrap:wrap;gap:8px">
          <span class="card-t">${icon('chart', 14)} ${tr('Adherence & Outcome Filters')}</span>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <select class="sel" onchange="window.SuppStudio.setAnFilter('anStudentId',this.value)" style="width:160px">
              <option value="all">${tr('All Students')}</option>
              ${studentsList().map((c) => `<option value="${c.id}" ${String(state.anStudentId) === String(c.id) ? 'selected' : ''}>${escapeHtml(tr(c.name))}</option>`).join('')}
            </select>
            <select class="sel" onchange="window.SuppStudio.setAnFilter('anStatus',this.value)" style="width:150px">
              <option value="All">${tr('All Statuses')}</option>
              ${PLAN_STATUSES.map((s) => `<option value="${s}" ${state.anStatus === s ? 'selected' : ''}>${escapeHtml(tr(s))}</option>`).join('')}
            </select>
            <select class="sel" onchange="window.SuppStudio.setAnFilter('anDayType',this.value)" style="width:130px">
              <option value="all" ${state.anDayType === 'all' ? 'selected' : ''}>${tr('All Days')}</option>
              <option value="training" ${state.anDayType === 'training' ? 'selected' : ''}>${tr('Training Days')}</option>
              <option value="rest" ${state.anDayType === 'rest' ? 'selected' : ''}>${tr('Rest Days')}</option>
            </select>
            <input class="inp" type="date" value="${escapeHtml(state.anFrom)}" onchange="window.SuppStudio.setAnFilter('anFrom',this.value)" style="width:140px">
            <input class="inp" type="date" value="${escapeHtml(state.anTo)}" onchange="window.SuppStudio.setAnFilter('anTo',this.value)" style="width:140px">
          </div>
        </div>
        <div class="supp-kpis n5 supp-card-b">
          <div class="card stat supp-kpi"><div class="k">${tr('Overall Adherence')}</div><div class="v">${numFmt(an.overallAdherence)}%</div></div>
          <div class="card stat supp-kpi"><div class="k">${tr('Taken Logs')}</div><div class="v">${numFmt(an.takenCount)}</div></div>
          <div class="card stat supp-kpi"><div class="k">${tr('Missed / Skipped')}</div><div class="v">${numFmt(an.missedCount)}</div></div>
          <div class="card stat supp-kpi"><div class="k">${tr('Adverse Reactions')}</div><div class="v">${numFmt(an.adverseReactionsCount)}</div></div>
          <div class="card stat supp-kpi"><div class="k">${tr('Plan Versions')}</div><div class="v">${numFmt(an.modificationCount)}</div></div>
        </div>
      </div>

      <div class="supp-grid-2">
        <div class="card">
          <div class="card-h"><span class="card-t">${icon('chart', 14)} ${tr('Daily Adherence Trend')}</span></div>
          <div class="supp-card-b">
            ${an.dailyTrend.length ? `
              <div class="supp-bars">
                ${an.dailyTrend.slice(-14).map((d) => `
                  <div class="supp-bar-col" title="${escapeHtml(d.date)}: ${d.rate}% (${d.taken}/${d.total})">
                    <div class="supp-bar-fill" style="height:${Math.max(8, d.rate)}%"></div>
                    <span class="muted" style="font-size:10px">${escapeHtml(d.date.slice(5))}</span>
                  </div>`).join('')}
              </div>`
            : `<div class="supp-empty">${icon('chart', 20)}<div>${tr('No adherence logs yet to chart trends.')}</div></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-h"><span class="card-t">${icon('users', 14)} ${tr('Student Adherence Breakdown')}</span></div>
          <div class="supp-card-b">
            ${an.studentAdherence.length ? an.studentAdherence.map((s) => `
              <div class="supp-row-card">
                <div><b>${escapeHtml(studentName(s.student_id))}</b><div class="muted" style="font-size:11.5px">${numFmt(s.taken)} / ${numFmt(s.total)} ${tr('taken')}</div></div>
                <span class="bdg ${s.rate >= 80 ? 'bdg-green' : (s.rate >= 50 ? 'bdg-amber' : 'bdg-red')}">${numFmt(s.rate)}%</span>
              </div>`).join('')
            : `<div class="supp-empty">${tr('No student adherence records in this filter.')}</div>`}
          </div>
        </div>
      </div>`;
  }

  function viewReviews() {
    const pending = state.reviews.filter((r) => r.status === 'pending');
    if (!state.revPlanId && state.plans.length) state.revPlanId = state.plans[0].id;
    const planVers = state.versions.filter((v) => v.plan_id === state.revPlanId);

    return `
      <div class="card">
        <div class="card-h" style="flex-wrap:wrap;gap:8px">
          <div class="seg">
            <button class="${state.revSubTab === 'queue' ? 'on' : ''}" data-act="supp-rev-sub" data-v="queue">${tr('Review Queue')} (${numFmt(pending.length)})</button>
            <button class="${state.revSubTab === 'versions' ? 'on' : ''}" data-act="supp-rev-sub" data-v="versions">${tr('Version History & Compare')}</button>
            <button class="${state.revSubTab === 'journal' ? 'on' : ''}" data-act="supp-rev-sub" data-v="journal">${tr('Experiment Journal')} (${numFmt(state.journals.length)})</button>
          </div>
          ${state.revSubTab === 'journal' ? `<button class="btn btn-primary btn-sm" data-act="supp-new-journal-modal">${icon('plus', 14)} ${tr('New Journal Entry')}</button>` : ''}
        </div>
        <div class="supp-card-b">
          ${state.revSubTab === 'queue' ? `
            ${state.reviews.length ? state.reviews.map((r) => `
              <div class="supp-row-card ${r.status === 'pending' && r.severity === 'professional_review' ? 'supp-row-bad' : ''}">
                <div style="flex:1">
                  <div class="row" style="gap:8px">${statusBadge(r.severity)}<b>${escapeHtml(studentName(r.student_id))}</b><span class="bdg bdg-gray">${escapeHtml(tr(r.status))}</span></div>
                  <div style="font-size:13px;margin-top:4px">${escapeHtml(r.summary)}</div>
                  <div class="muted" style="font-size:12px;margin-top:2px">${escapeHtml(r.guidance)}</div>
                </div>
                ${r.status === 'pending' ? `<button class="btn btn-primary btn-sm" data-act="supp-resolve-rev" data-id="${escapeHtml(r.id)}">${tr('Complete Review')}</button>` : `<span class="muted" style="font-size:11.5px">${escapeHtml(r.reviewer_name || '')}</span>`}
              </div>`).join('')
            : `<div class="supp-empty">${icon('check', 20)}<div>${tr('Review queue is clear.')}</div></div>`}
          ` : ''}

          ${state.revSubTab === 'versions' ? `
            <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap">
              <select class="sel" onchange="window.SuppStudio.setRevPlan(this.value)" style="width:240px">
                ${state.plans.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === state.revPlanId ? 'selected' : ''}>${escapeHtml(p.title)}</option>`).join('')}
              </select>
              ${planVers.length >= 2 ? `
                <select class="sel" id="cmp-v1" style="width:110px">${planVers.map((v) => `<option value="${v.version}">v${numFmt(v.version)}</option>`).join('')}</select>
                <span class="muted">vs</span>
                <select class="sel" id="cmp-v2" style="width:110px">${planVers.map((v, idx) => `<option value="${v.version}" ${idx === 0 ? 'selected' : ''}>v${numFmt(v.version)}</option>`).join('')}</select>
                <button class="btn btn-outline btn-sm" data-act="supp-cmp-vers">${tr('Compare Versions')}</button>` : ''}
            </div>
            ${state.lastCompare ? `
              <div class="supp-row-card" style="margin-bottom:12px;flex-direction:column;align-items:stretch">
                <b>${tr('Comparison')}: v${numFmt(state.lastCompare.v1)} → v${numFmt(state.lastCompare.v2)}</b>
                <div class="muted" style="font-size:12px;margin-top:4px">
                  ${tr('Added')}: ${numFmt((state.lastCompare.diff?.added || []).length)} ·
                  ${tr('Removed')}: ${numFmt((state.lastCompare.diff?.removed || []).length)} ·
                  ${tr('Changed')}: ${numFmt((state.lastCompare.diff?.changed || []).length)}
                </div>
                ${(state.lastCompare.diff?.added || []).map((x) => `<div style="font-size:12px;color:var(--green)">+ ${escapeHtml(x.display_name)}</div>`).join('')}
                ${(state.lastCompare.diff?.removed || []).map((x) => `<div style="font-size:12px;color:var(--red)">- ${escapeHtml(x.display_name)}</div>`).join('')}
                ${(state.lastCompare.diff?.changed || []).map((x) => `<div style="font-size:12px">~ <b>${escapeHtml(x.display_name)}</b>: ${(x.diffs || []).map((d) => `${escapeHtml(d.label)} (${escapeHtml(d.before)} → ${escapeHtml(d.after)})`).join(', ')}</div>`).join('')}
              </div>` : ''}
            ${planVers.length ? planVers.map((v) => `
              <div class="supp-row-card">
                <div><b>v${numFmt(v.version)}</b> · ${statusBadge(v.status)} <span class="muted" style="font-size:12px">${escapeHtml(v.editor_name || '')} · ${escapeHtml(String(v.created_at || '').slice(0, 16).replace('T', ' '))}</span>
                  <div class="muted" style="font-size:12px;margin-top:3px">${escapeHtml(v.change_summary || '')}</div>
                </div>
                ${v.published_at ? `<span class="bdg bdg-green">${tr('Published')}</span>` : `<span class="bdg bdg-gray">${tr('Snapshot')}</span>`}
              </div>`).join('')
            : `<div class="supp-empty">${tr('No version snapshots yet for this plan.')}</div>`}
          ` : ''}

          ${state.revSubTab === 'journal' ? `
            <div class="supp-alert supp-alert-info" style="margin-bottom:12px">
              ${icon('book', 15)}
              <div>${tr('Structured observation journals record baseline metrics and subjective feedback. These observations do not establish clinical efficacy or causation.')}</div>
            </div>
            ${state.journals.length ? state.journals.map((jRow) => `
              <div class="supp-row-card">
                <div><b>${escapeHtml(jRow.title)}</b> <span class="muted">· ${escapeHtml(studentName(jRow.student_id))}</span>
                  <div class="muted" style="font-size:12px;margin-top:3px">${tr('Goal')}: ${escapeHtml(jRow.goal || '—')} · ${escapeHtml(jRow.start_date)} (${numFmt(jRow.observation_period_days)}d)</div>
                  ${jRow.coach_notes ? `<div class="muted" style="font-size:12px;margin-top:3px">${escapeHtml(jRow.coach_notes)}</div>` : ''}
                </div>
                <span class="bdg bdg-gray">${escapeHtml(tr(jRow.status))}</span>
              </div>`).join('')
            : `<div class="supp-empty">${icon('book', 20)}<div>${tr('No experiment journals created yet.')}</div></div>`}
          ` : ''}
        </div>
      </div>`;
  }

  function viewSettings() {
    const s = state.settings;
    return `
      <div class="card">
        <div class="card-h"><span class="card-t">${icon('gear', 14)} ${tr('Supplement Studio Settings')}</span></div>
        <div class="supp-card-b">
          <div class="fgrid">
            <div class="field"><label class="lbl">${tr('Default Timezone')}</label><input class="inp" id="ss-tz" value="${escapeHtml(s.default_timezone || 'UTC')}"></div>
            <div class="field"><label class="lbl">${tr('Data Retention (days)')}</label><input class="inp" type="number" min="30" id="ss-ret" value="${Number(s.data_retention_days) || 365}"></div>
            <div class="field"><label class="lbl">${tr('Reminder Offset (minutes)')}</label><input class="inp" type="number" id="ss-off" value="${Number(s.default_reminder_offset_min) || 0}"></div>
          </div>
          <div style="margin-top:12px">
            <label class="chk"><input type="checkbox" id="ss-rem" ${s.default_reminder_enabled ? 'checked' : ''}> ${tr('Enable schedule reminders by default')}</label>
            <label class="chk" style="margin-top:8px"><input type="checkbox" id="ss-ack" ${s.require_safety_ack ? 'checked' : ''}> ${tr('Require student acknowledgement of published plans')}</label>
            <label class="chk" style="margin-top:8px"><input type="checkbox" id="ss-comm" ${s.commerce_metadata_enabled ? 'checked' : ''}> ${tr('Store future catalog/vendor metadata fields (no store/checkout active)')}</label>
          </div>
          <button class="btn btn-primary btn-sm" style="margin-top:14px" data-act="supp-save-settings">${icon('check', 14)} ${tr('Save Settings')}</button>
        </div>
      </div>`;
  }

  /* ==================== STUDENT WORKSPACE TAB (COACH) ==================== */
  function renderStudentWorkspaceTab(cid) {
    ensureLoaded();
    const plans = state.plans.filter((p) => String(p.student_id) === String(cid));
    const prof = state.safetyProfiles.find((p) => String(p.student_id) === String(cid));
    return `
      <div class="card">
        <div class="card-h" style="flex-wrap:wrap;gap:8px">
          <span class="card-t">${icon('pill', 14)} ${tr('Supplement Plans & Safety')}</span>
          <div class="row" style="gap:8px">
            <button class="btn btn-outline btn-sm" data-act="supp-jump-safety" data-sid="${cid}">${icon('shield', 13)} ${tr('Safety Center')}</button>
            <button class="btn btn-primary btn-sm" data-act="supp-new-plan" data-sid="${cid}">${icon('plus', 13)} ${tr('Create Supplement Plan')}</button>
          </div>
        </div>
        <div class="supp-card-b">
          <div class="muted" style="font-size:12px;margin-bottom:10px">${tr('Safety Status')}: ${statusBadge(prof?.safety_status || 'caution')}</div>
          ${plans.length ? plans.map((p) => `
            <div class="supp-row-card">
              <div><b>${escapeHtml(p.title)}</b><div class="muted" style="font-size:12px">${numFmt((p.items || []).length)} ${tr('items')} · v${numFmt(p.active_version || 1)}</div></div>
              <div class="row" style="gap:6px">${statusBadge(p.status)}<button class="btn btn-outline btn-sm" data-act="supp-open-plan" data-id="${escapeHtml(p.id)}">${tr('Open in Studio')}</button></div>
            </div>`).join('')
          : `<div class="supp-empty">${icon('pill', 20)}<div>${tr('No supplement plans for this student yet.')}</div></div>`}
        </div>
      </div>`;
  }

  /* ==================== STUDENT PORTAL VIEWS ==================== */
  function studentVisiblePlans(c) {
    ensureLoaded();
    return state.plans.filter((p) =>
      String(p.student_id) === String(c.id) && !['Draft', 'Pending Safety Review'].includes(p.status)
    );
  }

  function renderStudentTodayCard(c) {
    const plans = studentVisiblePlans(c).filter((p) => ['Active', 'Student Acknowledged', 'Coach Approved', 'Under Review'].includes(p.status));
    if (!plans.length) return '';
    const today = todayIso();
    const dt = localDayTypeForStudent(c.id);
    const items = [];
    plans.forEach((p) => {
      (p.items || []).forEach((it) => {
        const freq = String(it.frequency || '').toLowerCase();
        if (dt === 'rest' && freq.includes('training days only')) return;
        if (dt === 'training' && freq.includes('rest days only')) return;
        const log = state.logs.find((l) => l.plan_item_id === it.id && l.scheduled_date === today && l.timing === it.timing);
        items.push({ plan: p, item: it, status: log ? log.status : 'Pending' });
      });
    });
    const takenN = items.filter((x) => x.status === 'Taken').length;
    return `
      <div class="sec"><span class="sec-t">${icon('pill', 15)} ${tr("Today's Supplements")}</span><span class="sec-c mono">${numFmt(takenN)}/${numFmt(items.length)}</span></div>
      <div class="cc tight">
        ${items.slice(0, 5).map((x) => `
          <div class="supp-stu-row">
            <div style="flex:1;min-width:0">
              <b style="font-size:13px;display:block">${escapeHtml(x.item.display_name)}</b>
              <div class="muted" style="font-size:11.5px">${escapeHtml(tr(x.item.timing))} · ${numFmt(x.item.serving_amount)} ${escapeHtml(x.item.unit || tr('serving'))}</div>
            </div>
            ${x.status === 'Taken'
              ? `<span class="badge b-lime">${icon('check', 13)} ${tr('Taken')}</span>`
              : `<div class="row" style="gap:5px">
                   <button class="btn btn-lime" style="padding:6px 10px;font-size:11.5px" data-act="supp-stu-log" data-pid="${escapeHtml(x.plan.id)}" data-iid="${escapeHtml(x.item.id)}" data-tm="${escapeHtml(x.item.timing)}" data-st="Taken">${tr('Taken')}</button>
                   <button class="btn btn-outline" style="padding:6px 8px;font-size:11.5px" data-act="supp-stu-log" data-pid="${escapeHtml(x.plan.id)}" data-iid="${escapeHtml(x.item.id)}" data-tm="${escapeHtml(x.item.timing)}" data-st="Skipped">${tr('Skip')}</button>
                 </div>`}
          </div>`).join('')}
        <button class="btn btn-outline btn-sm" style="width:100%;justify-content:center;margin-top:8px" data-act="cnav" data-t="supplements">${tr('Open Supplement Plan & Feedback')}</button>
      </div>`;
  }

  function renderStudentNutritionBanner(c) {
    const plans = studentVisiblePlans(c);
    if (!plans.length) return '';
    return `
      <div class="cc tight" style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px">
        <div class="row" style="gap:9px">
          <span class="badge b-lime">${icon('pill', 14)}</span>
          <div><b style="font-size:13px">${tr('Supplement Plan')}</b><div class="muted" style="font-size:11.5px">${numFmt(plans.length)} ${tr('plan(s) available')}</div></div>
        </div>
        <button class="btn btn-outline btn-sm" data-act="cnav" data-t="supplements">${tr('Open')}</button>
      </div>`;
  }

  function renderStudentPortal() {
    const F = fd();
    const c = typeof F.client === 'function' ? F.client(F.S?.cid) : null;
    if (!c) return '';
    const plans = studentVisiblePlans(c);
    const active = plans.find((p) => ['Active', 'Student Acknowledged', 'Coach Approved', 'Under Review'].includes(p.status)) || plans[0] || null;
    const today = todayIso();
    const dt = localDayTypeForStudent(c.id);

    const myLogs = state.logs.filter((l) => String(l.student_id) === String(c.id));
    const actionable = myLogs.filter((l) => l.status !== 'Paused' && l.status !== 'Not applicable');
    const takenN = actionable.filter((l) => l.status === 'Taken').length;
    const adhPct = actionable.length ? Math.round((takenN / actionable.length) * 100) : 0;

    return `<div class="cbody">
      ${active ? `
        <div class="cc tight">
          <div class="row" style="justify-content:space-between;align-items:flex-start">
            <div>
              <b style="font-size:15px">${escapeHtml(active.title)}</b>
              <div class="muted" style="font-size:12px;margin-top:2px">${escapeHtml(active.goal || '')} · v${numFmt(active.published_version || active.active_version || 1)} · ${numFmt(active.duration_days || 28)} ${tr('days')}</div>
            </div>
            ${statusBadge(active.status)}
          </div>
          ${active.status === 'Coach Approved' ? `
            <button class="btn btn-lime" style="width:100%;justify-content:center;margin-top:10px" data-act="supp-stu-ack" data-id="${escapeHtml(active.id)}">${icon('check', 14)} ${tr('Acknowledge Plan')}</button>` : ''}
          ${active.status === 'Under Review' ? `
            <div class="supp-alert supp-alert-bad" style="margin-top:10px;font-size:12px">${icon('alert', 14)} <span>${tr('This plan is Under Review following reported feedback/safety check. Contact your coach or seek medical evaluation if symptoms persist.')}</span></div>` : ''}
        </div>

        <div class="sec"><span class="sec-t">${icon('calendar', 15)} ${tr('Daily Supplement Schedule')}</span><span class="sec-c">${escapeHtml(tr(dt === 'training' ? 'Training Day' : 'Rest Day'))}</span></div>
        <div class="cc tight">
          ${(active.items || []).map((it) => {
            const log = state.logs.find((l) => l.plan_item_id === it.id && l.scheduled_date === today && l.timing === it.timing);
            const curSt = log ? log.status : 'Pending';
            return `<div class="supp-stu-item">
              <div class="row" style="justify-content:space-between">
                <b>${escapeHtml(it.display_name)}</b>
                <span class="badge b-gray">${escapeHtml(timingDefaultHour(it.timing, it.custom_time))} · ${escapeHtml(tr(it.timing))}</span>
              </div>
              <div class="muted" style="font-size:12px;margin-top:3px">${numFmt(it.serving_amount)} ${escapeHtml(it.unit || tr('serving'))} · ${escapeHtml(tr(it.frequency))}</div>
              ${it.instructions ? `<div style="font-size:12px;margin-top:4px">${escapeHtml(it.instructions)}</div>` : ''}
              <div class="row" style="gap:5px;margin-top:8px;flex-wrap:wrap">
                ${LOG_STATUSES.map((st) => `
                  <button class="fchip ${curSt === st ? 'on' : ''}" data-act="supp-stu-log" data-pid="${escapeHtml(active.id)}" data-iid="${escapeHtml(it.id)}" data-tm="${escapeHtml(it.timing)}" data-st="${st}">${escapeHtml(tr(st))}</button>`).join('')}
              </div>
            </div>`;
          }).join('')}
        </div>

        <div class="sec"><span class="sec-t">${icon('chart', 15)} ${tr('Weekly Adherence')}</span><span class="sec-c mono">${numFmt(adhPct)}%</span></div>
        <div class="cc tight">
          <div class="pbar"><i style="width:${adhPct}%"></i></div>
          <div class="muted" style="font-size:12px;margin-top:6px">${numFmt(takenN)} / ${numFmt(actionable.length)} ${tr('scheduled entries taken')}</div>
        </div>

        <div class="sec"><span class="sec-t">${icon('mail', 15)} ${tr('Feedback & Adverse Reactions')}</span></div>
        <div class="cc tight">
          <div class="field"><label class="lbl">${tr('Sleep Feedback')}</label><input class="inp" id="stu-fb-sleep" placeholder="${tr('Optional sleep notes…')}"></div>
          <div class="field" style="margin-top:8px"><label class="lbl">${tr('Digestive Feedback')}</label><input class="inp" id="stu-fb-dig" placeholder="${tr('Optional digestive notes…')}"></div>
          <div class="field" style="margin-top:8px"><label class="lbl">${tr('General Notes')}</label><textarea class="ta" rows="2" id="stu-fb-gen" placeholder="${tr('How did this schedule feel today?')}" ></textarea></div>
          <label class="chk" style="margin-top:8px"><input type="checkbox" id="stu-fb-disc"> ${tr('Report discomfort')}</label>
          <label class="chk" style="margin-top:6px"><input type="checkbox" id="stu-fb-adv"> ${tr('Report adverse reaction (flags plan for review)')}</label>
          <div class="field" style="margin-top:8px"><label class="lbl">${tr('Severity')}</label>
            <select class="sel" id="stu-fb-sev">
              <option value="none">${tr('None')}</option>
              <option value="mild">${tr('Mild')}</option>
              <option value="moderate">${tr('Moderate')}</option>
              <option value="severe">${tr('Severe')}</option>
            </select>
          </div>
          <button class="btn btn-lime" style="width:100%;justify-content:center;margin-top:10px" data-act="supp-stu-fb" data-pid="${escapeHtml(active.id)}">${tr('Submit Feedback')}</button>
        </div>
      ` : `<div class="ccard cempty">${icon('pill', 26)}<b>${tr('No active supplement plan yet')}</b><span class="muted" style="font-size:12.5px">${tr('When your coach publishes a supplement plan, your daily schedule and tracking will appear here.')}</span></div>`}
    </div>`;
  }

  /* ==================== MODALS & INTERACTIONS ==================== */
  function openIngredientModal(existing = null) {
    const isEdit = !!existing;
    fd().openModal(`
      <div class="modal-h"><h3>${isEdit ? tr('Edit Custom Ingredient') : tr('Add Custom Ingredient')}</h3><button class="btn btn-ghost btn-icon" data-act="modal-x">${icon('x', 17)}</button></div>
      <div class="modal-b">
        <div class="fgrid">
          <div class="field"><label class="lbl">${tr('Name')} *</label><input class="inp" id="si-name" value="${escapeHtml(existing?.name || '')}"></div>
          <div class="field"><label class="lbl">${tr('Category')}</label>
            <select class="sel" id="si-cat">${state.categories.map((c) => `<option value="${c.id}" ${existing?.category_id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select>
          </div>
          <div class="field"><label class="lbl">${tr('Default Unit')}</label><input class="inp" id="si-unit" value="${escapeHtml(existing?.default_unit || 'g')}"></div>
          <div class="field"><label class="lbl">${tr('Evidence Level')}</label>
            <select class="sel" id="si-ev">
              ${['user_entered', 'strong', 'moderate', 'emerging', 'limited'].map((ev) => `<option value="${ev}" ${existing?.evidence_level === ev ? 'selected' : ''}>${ev}</option>`).join('')}
            </select>
          </div>
          <div class="field" style="grid-column:1/-1"><label class="lbl">${tr('Description')}</label><textarea class="ta" rows="2" id="si-desc">${escapeHtml(existing?.description || '')}</textarea></div>
          <div class="field" style="grid-column:1/-1"><label class="lbl">${tr('Safety Considerations')}</label><textarea class="ta" rows="2" id="si-saf">${escapeHtml(existing?.safety_considerations || '')}</textarea></div>
          <div class="field"><label class="lbl">${tr('Allergens (comma-separated)')}</label><input class="inp" id="si-all" value="${escapeHtml((existing?.allergens || []).join(', '))}"></div>
          <div class="field"><label class="lbl">${tr('Evidence References (comma-separated)')}</label><input class="inp" id="si-ref" value="${escapeHtml((existing?.evidence_references || []).join(', '))}"></div>
        </div>
        <div class="row" style="justify-content:flex-end;gap:8px;margin-top:14px">
          <button class="btn btn-ghost" data-act="modal-x">${tr('Cancel')}</button>
          <button class="btn btn-primary" data-act="supp-save-ing" data-id="${escapeHtml(existing?.id || '')}">${tr('Save')}</button>
        </div>
      </div>`);
  }

  function openProductModal(existing = null) {
    const isEdit = !!existing;
    fd().openModal(`
      <div class="modal-h"><h3>${isEdit ? tr('Edit Commercial Product') : tr('Add Commercial Product')}</h3><button class="btn btn-ghost btn-icon" data-act="modal-x">${icon('x', 17)}</button></div>
      <div class="modal-b">
        <div class="fgrid">
          <div class="field"><label class="lbl">${tr('Product Name')} *</label><input class="inp" id="sp-name" value="${escapeHtml(existing?.name || '')}"></div>
          <div class="field"><label class="lbl">${tr('Brand Name')}</label><input class="inp" id="sp-brand" value="${escapeHtml(existing?.brand_name || '')}"></div>
          <div class="field"><label class="lbl">${tr('Category')}</label>
            <select class="sel" id="sp-cat">${state.categories.map((c) => `<option value="${c.id}" ${existing?.category_id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select>
          </div>
          <div class="field"><label class="lbl">${tr('Serving Size Label')}</label><input class="inp" id="sp-serv" value="${escapeHtml(existing?.serving_size_label || '1 scoop')}"></div>
          <div class="field"><label class="lbl">${tr('Primary Active Ingredient')}</label>
            <select class="sel" id="sp-ing1">
              <option value="">${tr('None / Unlinked')}</option>
              ${state.ingredients.map((i) => `<option value="${i.id}" ${(existing?.ingredients?.[0]?.ingredient_id) === i.id ? 'selected' : ''}>${escapeHtml(i.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label class="lbl">${tr('Amount per Serving')}</label><input class="inp" type="number" step="0.1" id="sp-amt1" value="${existing?.ingredients?.[0]?.amount_per_serving ?? ''}"></div>
          <div class="field"><label class="lbl">${tr('Unit')}</label><input class="inp" id="sp-unit1" value="${escapeHtml(existing?.ingredients?.[0]?.unit || 'mg')}"></div>
          <div class="field"><label class="lbl">${tr('Allergens (comma-separated)')}</label><input class="inp" id="sp-all" value="${escapeHtml((existing?.allergens || []).join(', '))}"></div>
          <div class="field" style="grid-column:1/-1"><label class="lbl">${tr('Label Reference / Warnings')}</label><input class="inp" id="sp-lbl" value="${escapeHtml(existing?.label_reference || '')}"></div>
        </div>
        <div class="row" style="justify-content:flex-end;gap:8px;margin-top:14px">
          <button class="btn btn-ghost" data-act="modal-x">${tr('Cancel')}</button>
          <button class="btn btn-primary" data-act="supp-save-prod" data-id="${escapeHtml(existing?.id || '')}">${tr('Save')}</button>
        </div>
      </div>`);
  }

  function openIngredientProfile(id) {
    const ing = state.ingredients.find((x) => x.id === id);
    if (!ing) return;
    fd().openModal(`
      <div class="modal-h"><h3>${escapeHtml(ing.name)}</h3><button class="btn btn-ghost btn-icon" data-act="modal-x">${icon('x', 17)}</button></div>
      <div class="modal-b">
        <div class="row" style="gap:8px;margin-bottom:10px;flex-wrap:wrap">
          <span class="bdg bdg-gray">${escapeHtml(catName(ing.category_id))}</span>
          <span class="bdg bdg-blue">${tr('Evidence')}: ${escapeHtml(ing.evidence_level)}</span>
          ${ing.is_verified_reference ? `<span class="bdg bdg-lime">${tr('Verified Reference')}</span>` : `<span class="bdg bdg-amber">${tr('User-Entered')}</span>`}
        </div>
        <p style="font-size:13px;line-height:1.5;margin-bottom:10px">${escapeHtml(ing.description || '')}</p>
        <div class="supp-row-card"><div><b>${tr('Safety Considerations')}</b><div class="muted" style="font-size:12.5px;margin-top:3px">${escapeHtml(ing.safety_considerations || tr('None recorded'))}</div></div></div>
        <div class="supp-row-card"><div><b>${tr('Known Interactions')}</b><div class="muted" style="font-size:12.5px;margin-top:3px">${escapeHtml((ing.interactions || []).join(', ') || tr('None recorded'))}</div></div></div>
        <div class="supp-row-card"><div><b>${tr('Contraindications & Allergens')}</b><div class="muted" style="font-size:12.5px;margin-top:3px">${escapeHtml([...(ing.contraindications || []), ...(ing.allergens || [])].join(', ') || tr('None recorded'))}</div></div></div>
        <div class="supp-row-card"><div><b>${tr('References')}</b><div class="muted" style="font-size:12.5px;margin-top:3px">${escapeHtml((ing.evidence_references || []).join(' · ') || tr('No references attached'))}</div></div></div>
      </div>`);
  }

  function openLabelScannerModal() {
    fd().openModal(`
      <div class="modal-h"><h3>${tr('Smart Label Scanner')}</h3><button class="btn btn-ghost btn-icon" data-act="modal-x">${icon('x', 17)}</button></div>
      <div class="modal-b">
        <div class="supp-alert supp-alert-warn" style="margin-bottom:12px">
          ${icon('alert', 15)}
          <div>${tr('Extracted label data is UNVERIFIED draft information until reviewed and explicitly confirmed by the coach.')}</div>
        </div>
        <div class="field"><label class="lbl">${tr('Upload Product Label Image')}</label>
          <input class="inp" type="file" accept="image/*" id="lbl-file" onchange="window.SuppStudio.onLabelFile(this)">
        </div>
        <div class="fgrid" style="margin-top:10px">
          <div class="field"><label class="lbl">${tr('Product Name')}</label><input class="inp" id="lbl-pname" value="${escapeHtml(state.lastScan?.extracted?.product_name || '')}"></div>
          <div class="field"><label class="lbl">${tr('Brand / Manufacturer')}</label><input class="inp" id="lbl-brand" value="${escapeHtml(state.lastScan?.extracted?.brand || '')}"></div>
          <div class="field"><label class="lbl">${tr('Serving Size')}</label><input class="inp" id="lbl-serv" value="${escapeHtml(state.lastScan?.extracted?.serving_size || '')}"></div>
          <div class="field"><label class="lbl">${tr('Allergens')}</label><input class="inp" id="lbl-all" value="${escapeHtml((state.lastScan?.extracted?.allergens || []).join(', '))}"></div>
          <div class="field" style="grid-column:1/-1"><label class="lbl">${tr('Warnings')}</label><textarea class="ta" rows="2" id="lbl-warn">${escapeHtml(state.lastScan?.extracted?.warnings || '')}</textarea></div>
        </div>
        <div class="row" style="justify-content:flex-end;gap:8px;margin-top:14px">
          <button class="btn btn-ghost" data-act="modal-x">${tr('Close')}</button>
          <button class="btn btn-primary" data-act="supp-verify-scan">${icon('check', 14)} ${tr('Confirm & Save Verified Label')}</button>
        </div>
      </div>`);
  }

  function openNewRuleModal() {
    fd().openModal(`
      <div class="modal-h"><h3>${tr('Add Configurable Safety Rule')}</h3><button class="btn btn-ghost btn-icon" data-act="modal-x">${icon('x', 17)}</button></div>
      <div class="modal-b">
        <div class="fgrid">
          <div class="field"><label class="lbl">${tr('Rule Title')} *</label><input class="inp" id="sr-title" placeholder="e.g. Creatine Hydration Reminder"></div>
          <div class="field"><label class="lbl">${tr('Ingredient Keyword')} *</label><input class="inp" id="sr-key" placeholder="caffeine"></div>
          <div class="field"><label class="lbl">${tr('Rule Type')}</label>
            <select class="sel" id="sr-type"><option value="upper_limit">upper_limit</option><option value="medication_interaction">medication_interaction</option><option value="timing_caution">timing_caution</option><option value="health_disclosure">health_disclosure</option></select>
          </div>
          <div class="field"><label class="lbl">${tr('Severity')}</label>
            <select class="sel" id="sr-sev"><option value="informational">informational</option><option value="caution">caution</option><option value="professional_review">professional_review</option></select>
          </div>
          <div class="field"><label class="lbl">${tr('Limit / Match Keyword')}</label><input class="inp" id="sr-lim" placeholder="400 or warfarin"></div>
          <div class="field"><label class="lbl">${tr('Source')} *</label><input class="inp" id="sr-src" value="Coach Workspace Reference"></div>
          <div class="field" style="grid-column:1/-1"><label class="lbl">${tr('Explanation')}</label><textarea class="ta" rows="2" id="sr-exp"></textarea></div>
        </div>
        <div class="row" style="justify-content:flex-end;gap:8px;margin-top:14px">
          <button class="btn btn-ghost" data-act="modal-x">${tr('Cancel')}</button>
          <button class="btn btn-primary" data-act="supp-save-rule">${tr('Save Rule')}</button>
        </div>
      </div>`);
  }

  function openNewJournalModal() {
    const clients = studentsList();
    fd().openModal(`
      <div class="modal-h"><h3>${tr('New Experiment Journal')}</h3><button class="btn btn-ghost btn-icon" data-act="modal-x">${icon('x', 17)}</button></div>
      <div class="modal-b">
        <div class="fgrid">
          <div class="field"><label class="lbl">${tr('Student')}</label>
            <select class="sel" id="sj-stu">${clients.map((c) => `<option value="${c.id}">${escapeHtml(tr(c.name))}</option>`).join('')}</select>
          </div>
          <div class="field"><label class="lbl">${tr('Title')} *</label><input class="inp" id="sj-title" placeholder="4-Week Creatine Strength Block"></div>
          <div class="field"><label class="lbl">${tr('Goal')}</label><input class="inp" id="sj-goal" placeholder="Observe training volume & weight stability"></div>
          <div class="field"><label class="lbl">${tr('Observation Days')}</label><input class="inp" type="number" id="sj-days" value="28"></div>
          <div class="field" style="grid-column:1/-1"><label class="lbl">${tr('Coach Notes')}</label><textarea class="ta" rows="2" id="sj-notes"></textarea></div>
        </div>
        <div class="row" style="justify-content:flex-end;gap:8px;margin-top:14px">
          <button class="btn btn-ghost" data-act="modal-x">${tr('Cancel')}</button>
          <button class="btn btn-primary" data-act="supp-save-journal">${tr('Save Journal')}</button>
        </div>
      </div>`);
  }

  /* ==================== ACTION DISPATCHER ==================== */
  async function saveDraftPlan(targetStatus = null) {
    const dp = state.draftPlan;
    if (!dp) return;
    if (!dp.student_id || !String(dp.title || '').trim()) {
      notify(tr('Select a student and enter a plan title'));
      return;
    }
    if (state.busy) return;
    state.busy = true;
    try {
      if (state.mode === 'api') {
        let saved;
        if (!dp.id) {
          const r = await apiReq('POST', '/plans', dp);
          saved = r.plan;
        } else {
          const r = await apiReq('PUT', `/plans/${dp.id}`, dp);
          saved = r.plan;
        }
        if (targetStatus) {
          const trRes = await apiReq('POST', `/plans/${saved.id}/transition`, { status: targetStatus });
          saved = trRes.plan;
        }
        await bootstrap(true);
        state.draftPlan = JSON.parse(JSON.stringify(saved));
        state.builderDirty = false;
        notify(tr(targetStatus ? `Plan ${targetStatus}` : 'Draft saved ✓'));
      } else {
        const now = new Date().toISOString();
        if (!dp.id) {
          dp.id = genId('splan');
          dp.active_version = 1;
          dp.published_version = 0;
          dp.created_at = now;
          state.plans.unshift(dp);
        } else {
          const idx = state.plans.findIndex((p) => p.id === dp.id);
          if (dp.published_version > 0 || dp.status !== 'Draft') dp.active_version = (dp.active_version || 1) + 1;
          if (idx >= 0) state.plans[idx] = dp;
        }
        const stack = localRunStackAnalysis(dp, dp.items || []);
        dp.safety_status = stack.safetyStatus;
        dp.updated_at = now;
        if (targetStatus) {
          if (['Coach Approved', 'Active'].includes(targetStatus) && stack.highestSeverity === 'professional_review') {
            notify(tr('Blocked: serious unresolved safety alert requires Safety Center review'));
            state.busy = false;
            return;
          }
          dp.status = targetStatus;
          if (targetStatus === 'Active') dp.published_version = dp.active_version;
        }
        state.versions.unshift({
          id: genId('sver'), plan_id: dp.id, version: dp.active_version, status: dp.status,
          editor_name: 'Coach', change_summary: targetStatus || 'Draft saved', published_at: dp.status === 'Active' ? now : null, created_at: now
        });
        saveDemoStore();
        state.builderDirty = false;
        notify(tr('Plan saved ✓'));
      }
      rerender();
    } catch (e) {
      notify(e.message || tr('Failed to save plan'));
    } finally {
      state.busy = false;
    }
  }

  function handleAction(act, el) {
    if (!act || !String(act).startsWith('supp-')) return false;
    ensureLoaded();

    switch (act) {
      case 'supp-tab':
        state.tab = el.dataset.tab || 'overview';
        state.builderOpen = false;
        rerender();
        return true;
      case 'supp-lib-type': state.libType = el.dataset.v || 'ingredients'; rerender(); return true;
      case 'supp-lib-cat': state.libCat = el.dataset.v || 'all'; rerender(); return true;
      case 'supp-lib-fav': state.libFav = !state.libFav; rerender(); return true;
      case 'supp-lib-status': state.libStatus = state.libStatus === 'archived' ? 'active' : 'archived'; rerender(); return true;
      case 'supp-new-ing-modal': openIngredientModal(null); return true;
      case 'supp-edit-ing': openIngredientModal(state.ingredients.find((i) => i.id === el.dataset.id)); return true;
      case 'supp-view-ing': openIngredientProfile(el.dataset.id); return true;
      case 'supp-new-prod-modal': openProductModal(null); return true;
      case 'supp-edit-prod': openProductModal(state.products.find((p) => p.id === el.dataset.id)); return true;
      case 'supp-view-prod': {
        const p = state.products.find((x) => x.id === el.dataset.id);
        if (p) fd().openModal(`<div class="modal-h"><h3>${escapeHtml(p.name)}</h3><button class="btn btn-ghost btn-icon" data-act="modal-x">${icon('x', 17)}</button></div><div class="modal-b"><p style="font-size:13px">${escapeHtml(p.description || '')}</p><div class="supp-row-card"><div><b>${tr('Serving Size')}</b><div class="muted">${escapeHtml(p.serving_size_label || '')}</div></div></div><div class="supp-row-card"><div><b>${tr('Warnings & Label')}</b><div class="muted">${escapeHtml(p.warnings || p.label_reference || '—')}</div></div></div></div>`);
        return true;
      }
      case 'supp-open-scan': openLabelScannerModal(); return true;
      case 'supp-new-rule-modal': openNewRuleModal(); return true;
      case 'supp-new-journal-modal': openNewJournalModal(); return true;
      case 'supp-fav-ing': {
        const ing = state.ingredients.find((i) => i.id === el.dataset.id);
        if (!ing) return true;
        if (state.mode === 'api') apiReq('POST', `/ingredients/${ing.id}/favorite`).then(() => bootstrap(true)).catch((e) => notify(e.message));
        else { ing.is_favorite = !ing.is_favorite; saveDemoStore(); rerender(); }
        return true;
      }
      case 'supp-arch-ing': {
        const ing = state.ingredients.find((i) => i.id === el.dataset.id);
        if (!ing) return true;
        if (state.mode === 'api') apiReq('POST', `/ingredients/${ing.id}/archive`).then(() => bootstrap(true)).catch((e) => notify(e.message));
        else { ing.status = ing.status === 'archived' ? 'active' : 'archived'; saveDemoStore(); rerender(); }
        return true;
      }
      case 'supp-arch-prod': {
        const p = state.products.find((x) => x.id === el.dataset.id);
        if (!p) return true;
        if (state.mode === 'api') apiReq('POST', `/products/${p.id}/archive`).then(() => bootstrap(true)).catch((e) => notify(e.message));
        else { p.status = p.status === 'archived' ? 'active' : 'archived'; saveDemoStore(); rerender(); }
        return true;
      }
      case 'supp-save-ing': {
        const name = (document.getElementById('si-name')?.value || '').trim();
        if (name.length < 2) { notify(tr('Enter ingredient name')); return true; }
        const payload = {
          name,
          category_id: document.getElementById('si-cat')?.value || 'cat_other',
          default_unit: document.getElementById('si-unit')?.value || 'g',
          evidence_level: document.getElementById('si-ev')?.value || 'user_entered',
          description: document.getElementById('si-desc')?.value || '',
          safety_considerations: document.getElementById('si-saf')?.value || '',
          allergens: (document.getElementById('si-all')?.value || '').split(',').map((s) => s.trim()).filter(Boolean),
          evidence_references: (document.getElementById('si-ref')?.value || '').split(',').map((s) => s.trim()).filter(Boolean)
        };
        const eid = el.dataset.id;
        if (state.mode === 'api') {
          apiReq(eid ? 'PUT' : 'POST', eid ? `/ingredients/${eid}` : '/ingredients', payload)
            .then(() => { fd().closeModal(); bootstrap(true); notify(tr('Ingredient saved ✓')); })
            .catch((e) => notify(e.message));
        } else {
          if (eid) {
            const ex = state.ingredients.find((i) => i.id === eid);
            if (ex) Object.assign(ex, payload);
          } else {
            state.ingredients.unshift({ id: genId('ing'), ...payload, is_verified_reference: false, status: 'active', is_favorite: false });
          }
          saveDemoStore(); fd().closeModal(); rerender(); notify(tr('Ingredient saved ✓'));
        }
        return true;
      }
      case 'supp-save-prod': {
        const name = (document.getElementById('sp-name')?.value || '').trim();
        if (name.length < 2) { notify(tr('Enter product name')); return true; }
        const ing1 = document.getElementById('sp-ing1')?.value || '';
        const amt1 = document.getElementById('sp-amt1')?.value || '';
        const unit1 = document.getElementById('sp-unit1')?.value || 'mg';
        const payload = {
          name,
          brand_name: document.getElementById('sp-brand')?.value || '',
          category_id: document.getElementById('sp-cat')?.value || 'cat_other',
          serving_size_label: document.getElementById('sp-serv')?.value || '1 serving',
          allergens: (document.getElementById('sp-all')?.value || '').split(',').map((s) => s.trim()).filter(Boolean),
          label_reference: document.getElementById('sp-lbl')?.value || '',
          ingredients: ing1 ? [{ ingredient_id: ing1, amount_per_serving: amt1 !== '' ? +amt1 : null, unit: unit1 }] : []
        };
        const pid = el.dataset.id;
        if (state.mode === 'api') {
          apiReq(pid ? 'PUT' : 'POST', pid ? `/products/${pid}` : '/products', payload)
            .then(() => { fd().closeModal(); bootstrap(true); notify(tr('Product saved ✓')); })
            .catch((e) => notify(e.message));
        } else {
          if (pid) {
            const ex = state.products.find((p) => p.id === pid);
            if (ex) Object.assign(ex, payload);
          } else {
            state.products.unshift({ id: genId('prod'), ...payload, form: 'powder', is_verified_reference: false, status: 'active' });
          }
          saveDemoStore(); fd().closeModal(); rerender(); notify(tr('Product saved ✓'));
        }
        return true;
      }
      case 'supp-verify-scan': {
        const pname = (document.getElementById('lbl-pname')?.value || '').trim();
        const extracted = {
          product_name: pname,
          brand: document.getElementById('lbl-brand')?.value || '',
          serving_size: document.getElementById('lbl-serv')?.value || '',
          allergens: (document.getElementById('lbl-all')?.value || '').split(',').map((s) => s.trim()).filter(Boolean),
          warnings: document.getElementById('lbl-warn')?.value || ''
        };
        if (!pname) { notify(tr('Enter product name before confirming')); return true; }
        if (state.mode === 'api' && state.lastScan?.id) {
          apiReq('POST', `/label-scan/${state.lastScan.id}/verify`, { extracted })
            .then(() => apiReq('POST', '/products', { name: pname, brand_name: extracted.brand, serving_size_label: extracted.serving_size, allergens: extracted.allergens, warnings: extracted.warnings, label_reference: `Verified scan: ${extracted.serving_size}` }))
            .then(() => { fd().closeModal(); bootstrap(true); notify(tr('Label verified & added to Library ✓')); })
            .catch((e) => notify(e.message));
        } else {
          state.products.unshift({ id: genId('prod'), category_id: 'cat_other', name: pname, serving_size_label: extracted.serving_size, allergens: extracted.allergens, warnings: extracted.warnings, label_reference: `Verified scan`, is_verified_reference: false, status: 'active', ingredients: [] });
          saveDemoStore(); fd().closeModal(); rerender(); notify(tr('Label verified & added to Library ✓'));
        }
        return true;
      }
      case 'supp-new-plan': {
        if (fd().S) fd().S.view = 'supplements';
        const sid = el.dataset.sid || (studentsList()[0] && String(studentsList()[0].id)) || '';
        state.tab = 'plans';
        state.builderOpen = true;
        state.builderStep = 1;
        state.builderDirty = false;
        state.draftPlan = {
          student_id: sid, title: '', goal: '', status: 'Draft',
          timezone: state.settings.default_timezone || 'UTC',
          start_date: todayIso(), duration_days: 28, training_sync_enabled: true,
          coach_notes: '', items: []
        };
        rerender();
        return true;
      }
      case 'supp-open-plan': {
        const p = state.plans.find((x) => x.id === el.dataset.id);
        if (!p) return true;
        if (fd().S) fd().S.view = 'supplements';
        state.tab = 'plans';
        state.builderOpen = true;
        state.builderStep = 4;
        state.builderDirty = false;
        state.draftPlan = JSON.parse(JSON.stringify(p));
        rerender();
        return true;
      }
      case 'supp-preview-plan': {
        const p = state.plans.find((x) => x.id === el.dataset.id);
        if (!p) return true;
        fd().openModal(`
          <div class="modal-h"><h3>${escapeHtml(p.title)}</h3><button class="btn btn-ghost btn-icon" data-act="modal-x">${icon('x', 17)}</button></div>
          <div class="modal-b">
            <div class="row" style="gap:8px;margin-bottom:10px">${statusBadge(p.status)} ${statusBadge(p.safety_status || 'clear')} <span class="muted">${escapeHtml(studentName(p.student_id))}</span></div>
            ${(p.items || []).map((it) => `<div class="supp-row-card"><div><b>${escapeHtml(it.display_name)}</b><div class="muted" style="font-size:12px">${numFmt(it.serving_amount)} ${escapeHtml(it.unit)} · ${escapeHtml(it.timing)} · ${escapeHtml(it.frequency)}</div></div></div>`).join('')}
          </div>`);
        return true;
      }
      case 'supp-builder-close':
        if (state.builderDirty && el.dataset.arm !== '1') {
          el.dataset.arm = '1';
          notify(tr('Unsaved edits — click again to discard'));
          return true;
        }
        state.builderOpen = false;
        state.draftPlan = null;
        state.builderDirty = false;
        rerender();
        return true;
      case 'supp-bstep':
        state.builderStep = +el.dataset.s || 1;
        rerender();
        return true;
      case 'supp-add-item-ing': {
        const ing = state.ingredients.find((i) => i.id === el.dataset.id);
        if (!ing || !state.draftPlan) return true;
        state.draftPlan.items.push({
          item_type: 'ingredient', ingredient_id: ing.id, display_name: ing.name,
          serving_amount: 1, amount_value: '', unit: ing.default_unit || 'g',
          frequency: 'Daily', timing: 'Morning', custom_time: '', duration_days: 28,
          instructions: '', label_reference: ''
        });
        state.builderDirty = true;
        notify(`${ing.name} ${tr('added to plan')}`);
        rerender();
        return true;
      }
      case 'supp-add-item-prod': {
        const prod = state.products.find((p) => p.id === el.dataset.id);
        if (!prod || !state.draftPlan) return true;
        state.draftPlan.items.push({
          item_type: 'product', product_id: prod.id, display_name: prod.name,
          serving_amount: prod.serving_amount || 1, amount_value: '', unit: prod.serving_unit || 'serving',
          frequency: 'Daily', timing: 'Before workout', custom_time: '', duration_days: 28,
          instructions: '', label_reference: prod.label_reference || ''
        });
        state.builderDirty = true;
        notify(`${prod.name} ${tr('added to plan')}`);
        rerender();
        return true;
      }
      case 'supp-item-up': {
        const i = +el.dataset.i;
        const arr = state.draftPlan?.items || [];
        if (i > 0) { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; state.builderDirty = true; rerender(); }
        return true;
      }
      case 'supp-item-dn': {
        const i = +el.dataset.i;
        const arr = state.draftPlan?.items || [];
        if (i < arr.length - 1) { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; state.builderDirty = true; rerender(); }
        return true;
      }
      case 'supp-item-dup': {
        const i = +el.dataset.i;
        const arr = state.draftPlan?.items || [];
        if (arr[i]) { arr.splice(i + 1, 0, JSON.parse(JSON.stringify(arr[i]))); state.builderDirty = true; rerender(); }
        return true;
      }
      case 'supp-item-del': {
        const i = +el.dataset.i;
        const arr = state.draftPlan?.items || [];
        arr.splice(i, 1);
        state.builderDirty = true;
        rerender();
        return true;
      }
      case 'supp-builder-save': saveDraftPlan(null); return true;
      case 'supp-builder-submit': saveDraftPlan('Pending Safety Review'); return true;
      case 'supp-builder-publish': saveDraftPlan('Active'); return true;
      case 'supp-activate-plan': {
        const pid = el.dataset.id;
        if (state.mode === 'api') apiReq('POST', `/plans/${pid}/transition`, { status: 'Active' }).then(() => { bootstrap(true); notify(tr('Plan activated ✓')); }).catch((e) => notify(e.message));
        else { const p = state.plans.find((x) => x.id === pid); if (p) { p.status = 'Active'; p.published_version = p.active_version || 1; saveDemoStore(); rerender(); notify(tr('Plan activated ✓')); } }
        return true;
      }
      case 'supp-pause-plan': {
        const pid = el.dataset.id;
        if (state.mode === 'api') apiReq('POST', `/plans/${pid}/transition`, { status: 'Paused' }).then(() => { bootstrap(true); notify(tr('Plan paused')); }).catch((e) => notify(e.message));
        else { const p = state.plans.find((x) => x.id === pid); if (p) { p.status = 'Paused'; saveDemoStore(); rerender(); notify(tr('Plan paused')); } }
        return true;
      }
      case 'supp-archive-plan': {
        const pid = el.dataset.id;
        if (el.dataset.arm !== '1') { el.dataset.arm = '1'; el.style.color = 'var(--red)'; notify(tr('Click again to archive plan')); return true; }
        if (state.mode === 'api') apiReq('POST', `/plans/${pid}/transition`, { status: 'Archived' }).then(() => { bootstrap(true); notify(tr('Plan archived')); }).catch((e) => notify(e.message));
        else { const p = state.plans.find((x) => x.id === pid); if (p) { p.status = 'Archived'; saveDemoStore(); rerender(); notify(tr('Plan archived')); } }
        return true;
      }
      case 'supp-cmp-vers': {
        const v1 = document.getElementById('cmp-v1')?.value;
        const v2 = document.getElementById('cmp-v2')?.value;
        if (!state.revPlanId || !v1 || !v2) return true;
        if (state.mode === 'api') {
          apiReq('GET', `/plans/${state.revPlanId}/compare?v1=${v1}&v2=${v2}`).then((r) => { state.lastCompare = r; rerender(); }).catch((e) => notify(e.message));
        } else {
          notify(tr('Version comparison loaded'));
        }
        return true;
      }
      case 'supp-sched-day': state.schedDayType = el.dataset.v || 'training'; rerender(); return true;
      case 'supp-run-stack': {
        if (!state.stackPlanId) return true;
        if (state.mode === 'api') apiReq('POST', '/stacks/analyze', { plan_id: state.stackPlanId }).then((r) => { state.lastStackResult = { ...r.analysis, stackId: r.id }; rerender(); notify(tr('Stack analysis complete')); }).catch((e) => notify(e.message));
        else { const p = state.plans.find((x) => x.id === state.stackPlanId); if (p) { state.lastStackResult = localRunStackAnalysis(p, p.items || []); rerender(); notify(tr('Stack analysis complete')); } }
        return true;
      }
      case 'supp-ack-stack': {
        const doc = (document.getElementById('supp-stack-doc')?.value || '').trim();
        if (state.mode === 'api' && state.lastStackResult?.stackId) apiReq('POST', `/stacks/${state.lastStackResult.stackId}/acknowledge`, { documentation: doc }).then(() => { bootstrap(true); notify(tr('Stack documented ✓')); }).catch((e) => notify(e.message));
        else { notify(tr('Stack review documented ✓')); }
        return true;
      }
      case 'supp-jump-safety':
        if (fd().S) fd().S.view = 'supplements';
        state.tab = 'safety';
        state.builderOpen = false;
        state.safetyStudentId = el.dataset.sid || state.safetyStudentId;
        rerender();
        return true;
      case 'supp-save-safety': {
        const sid = el.dataset.sid;
        const payload = {
          allergies: (document.getElementById('saf-allergies')?.value || '').split(',').map((s) => s.trim()).filter(Boolean),
          medications: (document.getElementById('saf-meds')?.value || '').split(',').map((s) => s.trim()).filter(Boolean),
          health_disclosures: (document.getElementById('saf-health')?.value || '').split(',').map((s) => s.trim()).filter(Boolean),
          contraindications: (document.getElementById('saf-contra')?.value || '').split(',').map((s) => s.trim()).filter(Boolean),
          safety_status: document.getElementById('saf-status')?.value || 'clear',
          safety_notes: document.getElementById('saf-notes')?.value || ''
        };
        if (state.mode === 'api') apiReq('PUT', `/safety/student/${sid}`, payload).then(() => { bootstrap(true); notify(tr('Safety profile saved ✓')); }).catch((e) => notify(e.message));
        else {
          const idx = state.safetyProfiles.findIndex((p) => String(p.student_id) === String(sid));
          const rec = { student_id: sid, ...payload, last_reviewed_at: new Date().toISOString() };
          if (idx >= 0) state.safetyProfiles[idx] = rec; else state.safetyProfiles.push(rec);
          saveDemoStore(); rerender(); notify(tr('Safety profile saved ✓'));
        }
        return true;
      }
      case 'supp-save-rule': {
        const title = (document.getElementById('sr-title')?.value || '').trim();
        const key = (document.getElementById('sr-key')?.value || '').trim();
        if (!title || !key) { notify(tr('Title and ingredient keyword are required')); return true; }
        const limRaw = (document.getElementById('sr-lim')?.value || '').trim();
        const payload = {
          title, ingredient_key: key,
          rule_type: document.getElementById('sr-type')?.value || 'upper_limit',
          severity: document.getElementById('sr-sev')?.value || 'caution',
          limit_value: /^\d+(\.\d+)?$/.test(limRaw) ? +limRaw : null,
          interacts_with: /^\d+(\.\d+)?$/.test(limRaw) ? '' : limRaw,
          source: document.getElementById('sr-src')?.value || 'Coach Rule',
          explanation: document.getElementById('sr-exp')?.value || title,
          rule_date: todayIso()
        };
        if (state.mode === 'api') apiReq('POST', '/safety/rules', payload).then(() => { fd().closeModal(); bootstrap(true); notify(tr('Safety rule saved ✓')); }).catch((e) => notify(e.message));
        else { state.safetyRules.unshift({ id: genId('rule'), ...payload, is_active: 1 }); saveDemoStore(); fd().closeModal(); rerender(); notify(tr('Safety rule saved ✓')); }
        return true;
      }
      case 'supp-rev-sub': state.revSubTab = el.dataset.v || 'queue'; rerender(); return true;
      case 'supp-resolve-rev': {
        const rid = el.dataset.id;
        if (state.mode === 'api') apiReq('POST', '/safety/review', { review_id: rid, status: 'resolved', decision_notes: 'Reviewed by coach' }).then(() => { bootstrap(true); notify(tr('Review completed ✓')); }).catch((e) => notify(e.message));
        else { const r = state.reviews.find((x) => x.id === rid); if (r) { r.status = 'resolved'; saveDemoStore(); rerender(); notify(tr('Review completed ✓')); } }
        return true;
      }
      case 'supp-save-journal': {
        const title = (document.getElementById('sj-title')?.value || '').trim();
        const sid = document.getElementById('sj-stu')?.value || '';
        if (!title || !sid) { notify(tr('Student and title are required')); return true; }
        const payload = { student_id: sid, title, goal: document.getElementById('sj-goal')?.value || '', observation_period_days: +document.getElementById('sj-days')?.value || 28, coach_notes: document.getElementById('sj-notes')?.value || '', start_date: todayIso() };
        if (state.mode === 'api') apiReq('POST', '/journals', payload).then(() => { fd().closeModal(); bootstrap(true); notify(tr('Journal entry saved ✓')); }).catch((e) => notify(e.message));
        else { state.journals.unshift({ id: genId('sjrn'), ...payload, status: 'active' }); saveDemoStore(); fd().closeModal(); rerender(); notify(tr('Journal entry saved ✓')); }
        return true;
      }
      case 'supp-save-settings': {
        const payload = {
          default_timezone: document.getElementById('ss-tz')?.value || 'UTC',
          data_retention_days: +document.getElementById('ss-ret')?.value || 365,
          default_reminder_offset_min: +document.getElementById('ss-off')?.value || 0,
          default_reminder_enabled: !!document.getElementById('ss-rem')?.checked,
          require_safety_ack: !!document.getElementById('ss-ack')?.checked,
          commerce_metadata_enabled: !!document.getElementById('ss-comm')?.checked
        };
        if (state.mode === 'api') apiReq('PUT', '/settings', payload).then(() => { bootstrap(true); notify(tr('Settings saved ✓')); }).catch((e) => notify(e.message));
        else { state.settings = { ...state.settings, ...payload }; saveDemoStore(); rerender(); notify(tr('Settings saved ✓')); }
        return true;
      }
      // Student actions
      case 'supp-stu-ack': {
        const pid = el.dataset.id;
        if (state.mode === 'api') apiReq('POST', `/plans/${pid}/transition`, { status: 'Student Acknowledged' }).then(() => { bootstrap(true); notify(tr('Plan acknowledged ✓')); }).catch((e) => notify(e.message));
        else { const p = state.plans.find((x) => x.id === pid); if (p) { p.status = 'Student Acknowledged'; saveDemoStore(); rerender(); notify(tr('Plan acknowledged ✓')); } }
        return true;
      }
      case 'supp-stu-log': {
        if (state.busy) return true;
        const pid = el.dataset.pid, iid = el.dataset.iid, tm = el.dataset.tm, st = el.dataset.st;
        const c = typeof fd().client === 'function' ? fd().client(fd().S?.cid) : null;
        if (!c) return true;
        const today = todayIso();
        const idem = `${c.id}:${iid}:${today}:${tm}:${st}`;
        if (state.mode === 'api') {
          state.busy = true;
          apiReq('POST', '/logs', { plan_id: pid, plan_item_id: iid, scheduled_date: today, timing: tm, status: st, day_type: localDayTypeForStudent(c.id), idempotency_key: idem })
            .then(() => bootstrap(true))
            .then(() => notify(`${tr(st)} ✓`))
            .catch((e) => notify(e.message))
            .finally(() => { state.busy = false; });
        } else {
          const ex = state.logs.find((l) => l.plan_item_id === iid && l.scheduled_date === today && l.timing === tm);
          if (ex) { ex.status = st; ex.updated_at = new Date().toISOString(); }
          else state.logs.unshift({ id: genId('slog'), plan_id: pid, plan_item_id: iid, student_id: String(c.id), scheduled_date: today, timing: tm, day_type: localDayTypeForStudent(c.id), status: st });
          saveDemoStore(); rerender(); notify(`${tr(st)} ✓`);
        }
        return true;
      }
      case 'supp-stu-fb': {
        if (state.busy) return true;
        const pid = el.dataset.pid;
        const c = typeof fd().client === 'function' ? fd().client(fd().S?.cid) : null;
        if (!c) return true;
        const adv = !!document.getElementById('stu-fb-adv')?.checked;
        const disc = !!document.getElementById('stu-fb-disc')?.checked;
        const sev = document.getElementById('stu-fb-sev')?.value || (adv ? 'moderate' : 'none');
        const payload = {
          plan_id: pid,
          feedback_date: todayIso(),
          sleep_feedback: document.getElementById('stu-fb-sleep')?.value || '',
          digestive_feedback: document.getElementById('stu-fb-dig')?.value || '',
          general_feedback: document.getElementById('stu-fb-gen')?.value || '',
          discomfort_reported: disc,
          adverse_reaction_reported: adv,
          severity: sev,
          idempotency_key: genId('sfbk')
        };
        if (state.mode === 'api') {
          state.busy = true;
          apiReq('POST', '/feedback', payload)
            .then((r) => {
              bootstrap(true);
              notify(r.flaggedForReview ? tr('Reported & flagged for coach review. Seek medical evaluation if symptoms persist.') : tr('Feedback submitted ✓'));
            })
            .catch((e) => notify(e.message))
            .finally(() => { state.busy = false; });
        } else {
          const serious = adv || sev === 'moderate' || sev === 'severe';
          state.feedback.unshift({ id: genId('sfb'), student_id: String(c.id), ...payload, flagged_for_review: serious ? 1 : 0 });
          if (serious) {
            const p = state.plans.find((x) => x.id === pid);
            if (p) p.status = 'Under Review';
            state.reviews.unshift({ id: genId('srev'), plan_id: pid, student_id: String(c.id), status: 'pending', severity: 'professional_review', summary: `Student reported ${sev} adverse reaction`, guidance: 'Seek qualified healthcare evaluation when warranted.' });
          }
          saveDemoStore(); rerender();
          notify(serious ? tr('Flagged for review. Seek medical evaluation if symptoms persist.') : tr('Feedback submitted ✓'));
        }
        return true;
      }
      default:
        return false;
    }
  }

  global.SuppStudio = {
    bootstrap,
    renderCoachView,
    renderStudentWorkspaceTab,
    renderStudentTodayCard,
    renderStudentNutritionBanner,
    renderStudentPortal,
    handleAction,
    setLibQ: (v) => {
      state.libQ = v || '';
      rerender();
      const inp = document.getElementById('supp-lib-q');
      if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch {} }
    },
    setLibSort: (v) => { state.libSort = v || 'name'; rerender(); },
    setPlanStudent: (v) => { state.planFilterStudent = v || 'all'; rerender(); },
    setPlanStatus: (v) => { state.planFilterStatus = v || 'All'; rerender(); },
    setSchedStudent: (v) => { state.schedStudentId = v || ''; rerender(); },
    setStackPlan: (v) => { state.stackPlanId = v || ''; state.lastStackResult = null; rerender(); },
    setSafetyStudent: (v) => { state.safetyStudentId = v || ''; rerender(); },
    setTrackStudent: (v) => { state.trackStudentId = v || 'all'; rerender(); },
    setTrackDate: (v) => { state.trackDate = v || ''; rerender(); },
    setAnFilter: (k, v) => { state[k] = v; rerender(); },
    setRevPlan: (v) => { state.revPlanId = v || ''; rerender(); },
    updDraftField: (k, v) => { if (state.draftPlan) { state.draftPlan[k] = v; state.builderDirty = true; } },
    updItem: (idx, k, v) => { if (state.draftPlan && state.draftPlan.items[idx]) { state.draftPlan.items[idx][k] = v; state.builderDirty = true; } },
    onLabelFile: (input) => {
      const f = input?.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = String(reader.result || '');
        if (state.mode === 'api') {
          try {
            const res = await apiReq('POST', '/label-scan', { imageData: dataUrl });
            state.lastScan = res;
            openLabelScannerModal();
            notify(res.ocrUsed ? tr('Label draft extracted — verify carefully before saving') : tr('Image staged — enter or verify label details'));
          } catch (e) { notify(e.message); }
        } else {
          state.lastScan = { id: genId('lbl'), extracted: { product_name: f.name.replace(/\.[^.]+$/, ''), brand: '', serving_size: '', allergens: [], warnings: '' } };
          openLabelScannerModal();
        }
      };
      reader.readAsDataURL(f);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
