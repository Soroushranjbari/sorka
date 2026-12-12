// FormaDock — Supplement Studio Relational Schema & Reference Seed
// Runs idempotently on SQLite, PostgreSQL, and Cloudflare D1 without node:fs.
import { sqlClient } from './db.mjs';

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS supplement_categories (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_sources (
    id TEXT PRIMARY KEY,
    workspace_id TEXT,
    title TEXT NOT NULL,
    publisher TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    source_type TEXT NOT NULL DEFAULT 'reference',
    published_date TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_ingredients (
    id TEXT PRIMARY KEY,
    workspace_id TEXT,
    category_id TEXT NOT NULL REFERENCES supplement_categories(id),
    name TEXT NOT NULL,
    alternative_names_json TEXT NOT NULL DEFAULT '[]',
    description TEXT NOT NULL DEFAULT '',
    common_purposes_json TEXT NOT NULL DEFAULT '[]',
    evidence_level TEXT NOT NULL DEFAULT 'unspecified',
    evidence_references_json TEXT NOT NULL DEFAULT '[]',
    safety_considerations TEXT NOT NULL DEFAULT '',
    interactions_json TEXT NOT NULL DEFAULT '[]',
    contraindications_json TEXT NOT NULL DEFAULT '[]',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    required_label_info TEXT NOT NULL DEFAULT '',
    default_unit TEXT NOT NULL DEFAULT 'g',
    is_verified_reference INTEGER NOT NULL DEFAULT 0,
    created_by_coach_id TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_brands (
    id TEXT PRIMARY KEY,
    workspace_id TEXT,
    name TEXT NOT NULL,
    website TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    vendor_reference_id TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_products (
    id TEXT PRIMARY KEY,
    workspace_id TEXT,
    brand_id TEXT REFERENCES supplement_brands(id),
    category_id TEXT NOT NULL REFERENCES supplement_categories(id),
    name TEXT NOT NULL,
    form TEXT NOT NULL DEFAULT 'powder',
    serving_size_label TEXT NOT NULL DEFAULT '',
    serving_amount REAL NOT NULL DEFAULT 1,
    serving_unit TEXT NOT NULL DEFAULT 'serving',
    description TEXT NOT NULL DEFAULT '',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    warnings TEXT NOT NULL DEFAULT '',
    label_reference TEXT NOT NULL DEFAULT '',
    is_verified_reference INTEGER NOT NULL DEFAULT 0,
    created_by_coach_id TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    catalog_product_id TEXT,
    vendor_reference_id TEXT,
    commerce_enabled INTEGER NOT NULL DEFAULT 0,
    external_product_reference TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS product_ingredients (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES supplement_products(id) ON DELETE CASCADE,
    ingredient_id TEXT NOT NULL REFERENCES supplement_ingredients(id),
    amount_per_serving REAL,
    unit TEXT NOT NULL DEFAULT 'mg',
    is_proprietary_blend INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    UNIQUE(product_id, ingredient_id)
  )`,
  `CREATE TABLE IF NOT EXISTS product_labels (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    product_id TEXT REFERENCES supplement_products(id),
    media_id TEXT,
    raw_ocr_text TEXT NOT NULL DEFAULT '',
    extracted_json TEXT NOT NULL DEFAULT '{}',
    is_verified INTEGER NOT NULL DEFAULT 0,
    verified_by_coach_id TEXT,
    verified_at TEXT,
    created_by_coach_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_safety_rules (
    id TEXT PRIMARY KEY,
    workspace_id TEXT,
    rule_type TEXT NOT NULL,
    ingredient_id TEXT REFERENCES supplement_ingredients(id),
    ingredient_key TEXT NOT NULL,
    interacts_with TEXT NOT NULL DEFAULT '',
    limit_value REAL,
    limit_unit TEXT NOT NULL DEFAULT '',
    severity TEXT NOT NULL DEFAULT 'caution',
    title TEXT NOT NULL,
    explanation TEXT NOT NULL,
    guidance TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    rule_date TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    updated_by_coach_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_student_safety (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    allergies_json TEXT NOT NULL DEFAULT '[]',
    medications_json TEXT NOT NULL DEFAULT '[]',
    health_disclosures_json TEXT NOT NULL DEFAULT '[]',
    contraindications_json TEXT NOT NULL DEFAULT '[]',
    adverse_reactions_json TEXT NOT NULL DEFAULT '[]',
    safety_notes TEXT NOT NULL DEFAULT '',
    safety_status TEXT NOT NULL DEFAULT 'clear',
    last_reviewed_by TEXT,
    last_reviewed_at TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE(workspace_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_plans (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    coach_id TEXT NOT NULL,
    title TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Draft',
    active_version INTEGER NOT NULL DEFAULT 1,
    published_version INTEGER NOT NULL DEFAULT 0,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    duration_days INTEGER NOT NULL DEFAULT 28,
    training_sync_enabled INTEGER NOT NULL DEFAULT 1,
    coach_notes TEXT NOT NULL DEFAULT '',
    safety_status TEXT NOT NULL DEFAULT 'clear',
    student_acknowledged_at TEXT,
    student_acknowledged_version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_plan_items (
    id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL REFERENCES supplement_plans(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    item_type TEXT NOT NULL DEFAULT 'ingredient',
    ingredient_id TEXT REFERENCES supplement_ingredients(id),
    product_id TEXT REFERENCES supplement_products(id),
    display_name TEXT NOT NULL,
    serving_amount REAL NOT NULL DEFAULT 1,
    amount_value REAL,
    unit TEXT NOT NULL DEFAULT 'g',
    frequency TEXT NOT NULL DEFAULT 'Daily',
    timing TEXT NOT NULL DEFAULT 'Morning',
    custom_time TEXT NOT NULL DEFAULT '',
    duration_days INTEGER,
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    training_day_schedule_json TEXT NOT NULL DEFAULT '{}',
    rest_day_schedule_json TEXT NOT NULL DEFAULT '{}',
    instructions TEXT NOT NULL DEFAULT '',
    coach_notes TEXT NOT NULL DEFAULT '',
    label_reference TEXT NOT NULL DEFAULT '',
    safety_review_status TEXT NOT NULL DEFAULT 'pending',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_schedules (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    plan_id TEXT NOT NULL REFERENCES supplement_plans(id) ON DELETE CASCADE,
    plan_item_id TEXT NOT NULL REFERENCES supplement_plan_items(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL,
    day_type TEXT NOT NULL DEFAULT 'all',
    timing TEXT NOT NULL,
    scheduled_time TEXT NOT NULL DEFAULT '',
    reminder_enabled INTEGER NOT NULL DEFAULT 1,
    reminder_offset_min INTEGER NOT NULL DEFAULT 0,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_stacks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    plan_id TEXT REFERENCES supplement_plans(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    highest_severity TEXT NOT NULL DEFAULT 'informational',
    findings_json TEXT NOT NULL DEFAULT '[]',
    totals_json TEXT NOT NULL DEFAULT '[]',
    disclaimer TEXT NOT NULL,
    acknowledged_by TEXT,
    acknowledged_at TEXT,
    coach_documentation TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_logs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    plan_id TEXT NOT NULL REFERENCES supplement_plans(id) ON DELETE CASCADE,
    plan_item_id TEXT NOT NULL REFERENCES supplement_plan_items(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL,
    scheduled_date TEXT NOT NULL,
    timing TEXT NOT NULL,
    day_type TEXT NOT NULL DEFAULT 'training',
    status TEXT NOT NULL,
    completed_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT,
    recorded_by_role TEXT NOT NULL DEFAULT 'student',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(workspace_id, student_id, plan_item_id, scheduled_date, timing)
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_feedback (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    plan_id TEXT NOT NULL REFERENCES supplement_plans(id) ON DELETE CASCADE,
    plan_item_id TEXT REFERENCES supplement_plan_items(id),
    student_id TEXT NOT NULL,
    feedback_date TEXT NOT NULL,
    discomfort_reported INTEGER NOT NULL DEFAULT 0,
    adverse_reaction_reported INTEGER NOT NULL DEFAULT 0,
    severity TEXT NOT NULL DEFAULT 'none',
    sleep_feedback TEXT NOT NULL DEFAULT '',
    digestive_feedback TEXT NOT NULL DEFAULT '',
    general_feedback TEXT NOT NULL DEFAULT '',
    flagged_for_review INTEGER NOT NULL DEFAULT 0,
    reviewed_by TEXT,
    reviewed_at TEXT,
    review_notes TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_reviews (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    plan_id TEXT NOT NULL REFERENCES supplement_plans(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL,
    review_type TEXT NOT NULL DEFAULT 'safety',
    status TEXT NOT NULL DEFAULT 'pending',
    severity TEXT NOT NULL DEFAULT 'caution',
    summary TEXT NOT NULL,
    guidance TEXT NOT NULL DEFAULT '',
    reviewer_id TEXT,
    reviewer_name TEXT,
    decision_notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    resolved_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_versions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    plan_id TEXT NOT NULL REFERENCES supplement_plans(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    status TEXT NOT NULL,
    editor_id TEXT NOT NULL,
    editor_name TEXT NOT NULL,
    change_summary TEXT NOT NULL DEFAULT '',
    diff_json TEXT NOT NULL DEFAULT '{}',
    snapshot_json TEXT NOT NULL,
    published_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(plan_id, version)
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_notifications (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    recipient_role TEXT NOT NULL,
    recipient_id TEXT NOT NULL,
    plan_id TEXT,
    notif_type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info',
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_experiment_journals (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    plan_id TEXT REFERENCES supplement_plans(id),
    coach_id TEXT NOT NULL,
    title TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL,
    observation_period_days INTEGER NOT NULL DEFAULT 28,
    baseline_json TEXT NOT NULL DEFAULT '{}',
    measurements_json TEXT NOT NULL DEFAULT '[]',
    student_feedback TEXT NOT NULL DEFAULT '',
    coach_notes TEXT NOT NULL DEFAULT '',
    final_review TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_settings (
    workspace_id TEXT PRIMARY KEY,
    default_timezone TEXT NOT NULL DEFAULT 'UTC',
    default_reminder_enabled INTEGER NOT NULL DEFAULT 1,
    default_reminder_offset_min INTEGER NOT NULL DEFAULT 0,
    require_safety_ack INTEGER NOT NULL DEFAULT 1,
    data_retention_days INTEGER NOT NULL DEFAULT 365,
    commerce_metadata_enabled INTEGER NOT NULL DEFAULT 0,
    updated_by TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS supplement_audit_logs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_supp_ing_ws ON supplement_ingredients(workspace_id, status, category_id)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_prod_ws ON supplement_products(workspace_id, status, category_id)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_plans_ws_stu ON supplement_plans(workspace_id, student_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_items_plan ON supplement_plan_items(plan_id, version, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_sched_stu ON supplement_schedules(workspace_id, student_id, is_active)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_logs_stu_date ON supplement_logs(workspace_id, student_id, scheduled_date)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_logs_idem ON supplement_logs(idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_fb_stu ON supplement_feedback(workspace_id, student_id, flagged_for_review)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_rev_plan ON supplement_reviews(workspace_id, plan_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_notif_rec ON supplement_notifications(workspace_id, recipient_role, recipient_id, is_read)`,
  `CREATE INDEX IF NOT EXISTS idx_supp_audit_ws ON supplement_audit_logs(workspace_id, created_at)`
];

const CATEGORIES = [
  ['cat_protein', 'protein', 'Protein', 'Complete and isolated protein powders and blends.', 1],
  ['cat_performance', 'performance', 'Performance', 'Ergogenic aids with structured sports nutrition evidence.', 2],
  ['cat_amino', 'amino-acids', 'Amino Acids', 'Individual amino acids and nitric oxide precursors.', 3],
  ['cat_recovery', 'recovery', 'Recovery', 'Hydration, electrolytes, and sleep/recovery support.', 4],
  ['cat_vitamins', 'vitamins', 'Vitamins', 'Essential micronutrients and vitamin formulations.', 5],
  ['cat_minerals', 'minerals', 'Minerals', 'Dietary minerals and trace elements.', 6],
  ['cat_fatty', 'fatty-acids', 'Fatty Acids', 'Omega-3 and essential fatty acid sources.', 7],
  ['cat_specialized', 'specialized', 'Specialized Supplements', 'Botanicals, adaptogens, and targeted compounds.', 8],
  ['cat_other', 'other', 'Other', 'Custom or uncategorized supplement entries.', 9]
];

const SOURCES = [
  ['src_issn_creatine', 'ISSN Position Stand: Safety and Efficacy of Creatine Supplementation', 'Journal of the International Society of Sports Nutrition', 'https://jissn.biomedcentral.com', 'position_stand', '2017-06-13', 'Reference overview for creatine monohydrate dosing and safety in healthy populations.'],
  ['src_issn_caffeine', 'ISSN Position Stand: Caffeine and Exercise Performance', 'Journal of the International Society of Sports Nutrition', 'https://jissn.biomedcentral.com', 'position_stand', '2021-01-02', 'Reference guidance on caffeine ergogenic ranges, timing, and sleep/anxiety cautions.'],
  ['src_issn_beta', 'ISSN Position Stand: Beta-Alanine', 'Journal of the International Society of Sports Nutrition', 'https://jissn.biomedcentral.com', 'position_stand', '2015-07-15', 'Reference guidance on beta-alanine chronic dosing and paresthesia considerations.'],
  ['src_nih_vitd', 'NIH Office of Dietary Supplements: Vitamin D Fact Sheet', 'NIH Office of Dietary Supplements', 'https://ods.od.nih.gov', 'fact_sheet', '2024-07-26', 'Upper intake reference (4000 IU/day for adults) and laboratory testing guidance.'],
  ['src_nih_omega3', 'NIH Office of Dietary Supplements: Omega-3 Fatty Acids', 'NIH Office of Dietary Supplements', 'https://ods.od.nih.gov', 'fact_sheet', '2024-12-17', 'EPA/DHA labeling, anticoagulant caution, and general adult intake context.'],
  ['src_nih_magnesium', 'NIH Office of Dietary Supplements: Magnesium Fact Sheet', 'NIH Office of Dietary Supplements', 'https://ods.od.nih.gov', 'fact_sheet', '2022-06-02', 'Supplemental magnesium UL (350 mg/day for adults) and GI tolerance notes.'],
  ['src_nih_zinc', 'NIH Office of Dietary Supplements: Zinc Fact Sheet', 'NIH Office of Dietary Supplements', 'https://ods.od.nih.gov', 'fact_sheet', '2022-09-28', 'Zinc adult UL (40 mg/day) and copper/iron absorption considerations.'],
  ['src_nih_iron', 'NIH Office of Dietary Supplements: Iron Fact Sheet', 'NIH Office of Dietary Supplements', 'https://ods.od.nih.gov', 'fact_sheet', '2023-08-17', 'Iron supplementation requires clinical deficiency confirmation before routine use.']
];

const REFERENCE_INGREDIENTS = [
  {
    id: 'ing_creatine_mono', category_id: 'cat_performance', name: 'Creatine Monohydrate',
    alternative_names: ['Creatine', 'CrM', 'Micronized Creatine'],
    description: 'Naturally occurring nitrogenous organic acid commonly used in sports nutrition to support high-intensity intermittent exercise capacity.',
    common_purposes: ['High-intensity power output', 'Resistance training volume support', 'Lean mass maintenance'],
    evidence_level: 'strong',
    evidence_references: ['ISSN Position Stand: Creatine (2017)'],
    safety_considerations: 'Maintain adequate hydration. Weight increase from intracellular water retention is common. Individuals with pre-existing renal conditions require healthcare professional review.',
    interactions: ['Nephrotoxic medications (consult clinician)'],
    contraindications: ['Pre-existing kidney disease without medical clearance'],
    allergens: [],
    required_label_info: 'Check creatine monohydrate purity and serving size in grams.',
    default_unit: 'g'
  },
  {
    id: 'ing_whey_protein', category_id: 'cat_protein', name: 'Whey Protein',
    alternative_names: ['Whey Isolate', 'Whey Concentrate', 'Whey Hydrolysate'],
    description: 'Dairy-derived fast-digesting complete protein supplying essential amino acids and leucine.',
    common_purposes: ['Daily protein target support', 'Post-exercise amino acid availability'],
    evidence_level: 'strong',
    evidence_references: ['ISSN Position Stand: Protein and Exercise (2017)'],
    safety_considerations: 'Contains milk proteins; concentrate forms contain lactose. Verify third-party batch testing where applicable.',
    interactions: ['Levodopa / certain antibiotics (separate timing if directed by clinician)'],
    contraindications: ['Milk protein allergy'],
    allergens: ['Dairy', 'Milk'],
    required_label_info: 'Check protein grams per scoop, lactose/milk allergen statement, and added sweeteners.',
    default_unit: 'g'
  },
  {
    id: 'ing_caffeine', category_id: 'cat_performance', name: 'Caffeine',
    alternative_names: ['Caffeine Anhydrous', '1,3,7-Trimethylxanthine'],
    description: 'Central nervous system stimulant commonly used before endurance or high-intensity sessions.',
    common_purposes: ['Alertness and perceived exertion reduction', 'Pre-workout ergogenic support'],
    evidence_level: 'strong',
    evidence_references: ['ISSN Position Stand: Caffeine (2021)'],
    safety_considerations: 'High doses or late-day intake can impair sleep, elevate heart rate, or trigger jitteriness/anxiety. Account for total caffeine across coffee, energy drinks, and pre-workouts.',
    interactions: ['Stimulant medications', 'Certain cardiovascular/blood-pressure drugs', 'MAOIs'],
    contraindications: ['Uncontrolled hypertension', 'Arrhythmia', 'Severe anxiety disorders', 'Pregnancy (lower medical limits apply)'],
    allergens: [],
    required_label_info: 'Verify exact mg of caffeine per serving; avoid undisclosed proprietary stimulant blends.',
    default_unit: 'mg'
  },
  {
    id: 'ing_beta_alanine', category_id: 'cat_performance', name: 'Beta-Alanine',
    alternative_names: ['β-Alanine', 'Carnosine Precursor'],
    description: 'Non-essential amino acid that increases intramuscular carnosine buffering capacity over consistent daily intake.',
    common_purposes: ['Sustained high-intensity efforts (1–4 min)', 'Muscular buffering support'],
    evidence_level: 'strong',
    evidence_references: ['ISSN Position Stand: Beta-Alanine (2015)'],
    safety_considerations: 'Harmless tingling sensation (paresthesia) can occur with larger single doses; splitting doses or using sustained-release forms reduces tingling.',
    interactions: [],
    contraindications: [],
    allergens: [],
    required_label_info: 'Check mg per serving and whether sustained-release.',
    default_unit: 'g'
  },
  {
    id: 'ing_omega3', category_id: 'cat_fatty', name: 'Omega-3 (EPA / DHA)',
    alternative_names: ['Fish Oil', 'EPA + DHA', 'Algal Omega-3'],
    description: 'Long-chain polyunsaturated fatty acids obtained from marine fish oil or microalgae.',
    common_purposes: ['General dietary fatty acid sufficiency', 'Cardiometabolic and recovery support'],
    evidence_level: 'moderate',
    evidence_references: ['NIH ODS: Omega-3 Fatty Acids Fact Sheet'],
    safety_considerations: 'Verify combined EPA + DHA amount rather than total fish oil weight. Higher doses may increase bleeding risk alongside anticoagulants.',
    interactions: ['Anticoagulants / antiplatelet drugs (e.g. warfarin, aspirin)'],
    contraindications: ['Fish or shellfish allergy (use algal source if fish-allergic)', 'Bleeding disorders without medical review'],
    allergens: ['Fish'],
    required_label_info: 'Check combined EPA + DHA mg per serving, oxidation/purity standards, and fish/soy allergens.',
    default_unit: 'mg'
  },
  {
    id: 'ing_vitamin_d3', category_id: 'cat_vitamins', name: 'Vitamin D3',
    alternative_names: ['Cholecalciferol', 'Vitamin D'],
    description: 'Fat-soluble secosteroid involved in calcium homeostasis, bone health, and immune function.',
    common_purposes: ['Addressing low dietary/sunlight status', 'Bone and neuromuscular maintenance'],
    evidence_level: 'strong',
    evidence_references: ['NIH ODS: Vitamin D Fact Sheet'],
    safety_considerations: 'Fat-soluble vitamin; chronic excess above 4,000 IU/day without clinical supervision risks hypercalcemia. Lab 25(OH)D testing should guide high-dose repletion via a clinician.',
    interactions: ['Thiazide diuretics', 'Corticosteroids', 'Orlistat'],
    contraindications: ['Hypercalcemia', 'Sarcoidosis / granulomatous disorders without medical oversight'],
    allergens: [],
    required_label_info: 'Check dosage in IU and mcg, plus carrier oil allergens.',
    default_unit: 'IU'
  },
  {
    id: 'ing_magnesium', category_id: 'cat_minerals', name: 'Magnesium (Glycinate / Citrate)',
    alternative_names: ['Magnesium Bisglycinate', 'Magnesium Citrate', 'Elemental Magnesium'],
    description: 'Essential mineral cofactor in >300 enzymatic reactions including energy metabolism and neuromuscular function.',
    common_purposes: ['Dietary mineral sufficiency', 'Evening relaxation routine support'],
    evidence_level: 'moderate',
    evidence_references: ['NIH ODS: Magnesium Fact Sheet'],
    safety_considerations: 'Supplemental doses above 350 mg/day elemental magnesium commonly cause GI distress or loose stools (especially oxide/citrate). Check elemental vs compound weight.',
    interactions: ['Bisphosphonates', 'Tetracycline / fluoroquinolone antibiotics', 'Diuretics'],
    contraindications: ['Severe renal impairment'],
    allergens: [],
    required_label_info: 'Check elemental magnesium mg (not compound weight) and salt form.',
    default_unit: 'mg'
  },
  {
    id: 'ing_citrulline', category_id: 'cat_amino', name: 'L-Citrulline',
    alternative_names: ['Citrulline', 'Citrulline Malate'],
    description: 'Non-essential amino acid involved in the urea cycle and endogenous nitric oxide pathway.',
    common_purposes: ['Pre-workout pump and blood flow support', 'High-rep training tolerance'],
    evidence_level: 'moderate',
    evidence_references: ['Sports Nutrition Amino Acid Reviews'],
    safety_considerations: 'Note ratio if listed as Citrulline Malate (e.g., 2:1 yields ~67% L-citrulline). May lower blood pressure slightly.',
    interactions: ['Antihypertensive medications', 'Nitrates', 'PDE-5 inhibitors'],
    contraindications: ['Hypotension without medical clearance'],
    allergens: [],
    required_label_info: 'Check pure L-citrulline vs citrulline malate ratio.',
    default_unit: 'g'
  },
  {
    id: 'ing_electrolytes', category_id: 'cat_recovery', name: 'Electrolytes (Sodium / Potassium)',
    alternative_names: ['Hydration Salts', 'ORS', 'Sodium-Potassium Blend'],
    description: 'Mineral ions supporting fluid balance and sweat replacement during prolonged or hot-environment training.',
    common_purposes: ['Heavy sweat replacement', 'Endurance hydration support'],
    evidence_level: 'strong',
    evidence_references: ['ACSM / ISSN Hydration Guidance'],
    safety_considerations: 'Monitor sodium and potassium amounts in athletes with hypertension, kidney disease, or potassium-sparing medications.',
    interactions: ['ACE inhibitors', 'Potassium-sparing diuretics'],
    contraindications: ['Hyperkalemia', 'Sodium-restricted medical diets'],
    allergens: [],
    required_label_info: 'Check sodium mg, potassium mg, and sugar/carbohydrate per serving.',
    default_unit: 'mg'
  },
  {
    id: 'ing_zinc', category_id: 'cat_minerals', name: 'Zinc',
    alternative_names: ['Zinc Picolinate', 'Zinc Bisglycinate', 'Elemental Zinc'],
    description: 'Essential trace mineral involved in immune function, protein synthesis, and enzyme regulation.',
    common_purposes: ['Micronutrient sufficiency when dietary intake is low'],
    evidence_level: 'moderate',
    evidence_references: ['NIH ODS: Zinc Fact Sheet'],
    safety_considerations: 'Taking on an empty stomach can cause nausea. Chronic intake above 40 mg/day can impair copper absorption.',
    interactions: ['Quinolone/tetracycline antibiotics', 'Penicillamine', 'Iron/Copper absorption competition'],
    contraindications: [],
    allergens: [],
    required_label_info: 'Check elemental zinc mg per serving.',
    default_unit: 'mg'
  },
  {
    id: 'ing_iron', category_id: 'cat_minerals', name: 'Iron (Bisglycinate)',
    alternative_names: ['Ferrous Bisglycinate', 'Elemental Iron'],
    description: 'Essential trace mineral required for hemoglobin oxygen transport and cellular energy metabolism.',
    common_purposes: ['Clinically diagnosed deficiency support under medical guidance'],
    evidence_level: 'strong',
    evidence_references: ['NIH ODS: Iron Fact Sheet'],
    safety_considerations: 'Do NOT recommend routine iron supplementation without recent bloodwork (ferritin/CBC) and clinician guidance due to iron overload risk. Separate from coffee, tea, calcium, and zinc.',
    interactions: ['Levothyroxine', 'Calcium', 'Zinc', 'Tetracyclines', 'Antacids'],
    contraindications: ['Hemochromatosis / iron overload', 'Routine use without lab confirmation'],
    allergens: [],
    required_label_info: 'Check elemental iron mg and child-resistant packaging warnings.',
    default_unit: 'mg'
  },
  {
    id: 'ing_ashwagandha', category_id: 'cat_specialized', name: 'Ashwagandha (Root Extract)',
    alternative_names: ['Withania somnifera', 'KSM-66', 'Sensoril'],
    description: 'Standardized botanical root extract categorized as an adaptogen in dietary supplements.',
    common_purposes: ['Perceived stress support', 'Sleep routine support'],
    evidence_level: 'emerging',
    evidence_references: ['NIH ODS: Ashwagandha Fact Sheet'],
    safety_considerations: 'Avoid in pregnancy. Rare liver injury reports exist; discontinue and seek medical evaluation if jaundice, dark urine, or GI symptoms appear.',
    interactions: ['Thyroid hormone medications', 'Immunosuppressants', 'Sedatives', 'Antidiabetic drugs'],
    contraindications: ['Pregnancy', 'Autoimmune conditions without physician oversight', 'Hyperthyroidism'],
    allergens: [],
    required_label_info: 'Check root vs leaf extract, withanolide standardization %, and serving mg.',
    default_unit: 'mg'
  }
];

const REFERENCE_BRANDS = [
  ['brand_formadock_ref', 'FormaDock Reference Standard', '', 'Global', null]
];

const REFERENCE_PRODUCTS = [
  {
    id: 'prod_ref_whey_iso',
    brand_id: 'brand_formadock_ref',
    category_id: 'cat_protein',
    name: 'Reference Whey Isolate (30g Scoop)',
    form: 'powder',
    serving_size_label: '1 scoop (30g)',
    serving_amount: 1,
    serving_unit: 'scoop',
    description: 'Reference commercial whey protein isolate entry providing 25g protein per 30g scoop.',
    allergens: ['Dairy', 'Milk', 'Soy (lecithin)'],
    warnings: 'Contains milk-derived ingredients.',
    label_reference: 'Ref Label: 30g scoop = 25g protein',
    ingredients: [{ ingredient_id: 'ing_whey_protein', amount_per_serving: 25, unit: 'g' }]
  },
  {
    id: 'prod_ref_creatine',
    brand_id: 'brand_formadock_ref',
    category_id: 'cat_performance',
    name: 'Reference Creatine Monohydrate (5g Scoop)',
    form: 'powder',
    serving_size_label: '1 scoop (5g)',
    serving_amount: 1,
    serving_unit: 'scoop',
    description: 'Unflavored micronized creatine monohydrate single-ingredient reference product.',
    allergens: [],
    warnings: 'Maintain adequate daily fluid intake.',
    label_reference: 'Ref Label: 5g scoop = 5g creatine monohydrate',
    ingredients: [{ ingredient_id: 'ing_creatine_mono', amount_per_serving: 5, unit: 'g' }]
  },
  {
    id: 'prod_ref_preworkout',
    brand_id: 'brand_formadock_ref',
    category_id: 'cat_performance',
    name: 'Reference Pre-Workout Complex',
    form: 'powder',
    serving_size_label: '1 scoop (12g)',
    serving_amount: 1,
    serving_unit: 'scoop',
    description: 'Multi-ingredient pre-training formula combining L-citrulline, beta-alanine, and caffeine.',
    allergens: [],
    warnings: 'Contains 200 mg caffeine per serving. Avoid within 6 hours of sleep.',
    label_reference: 'Ref Label: 200mg Caffeine + 3.2g Beta-Alanine + 6g L-Citrulline',
    ingredients: [
      { ingredient_id: 'ing_caffeine', amount_per_serving: 200, unit: 'mg' },
      { ingredient_id: 'ing_beta_alanine', amount_per_serving: 3.2, unit: 'g' },
      { ingredient_id: 'ing_citrulline', amount_per_serving: 6, unit: 'g' }
    ]
  },
  {
    id: 'prod_ref_omega3_caps',
    brand_id: 'brand_formadock_ref',
    category_id: 'cat_fatty',
    name: 'Reference Concentrated Omega-3 Softgels',
    form: 'softgel',
    serving_size_label: '2 softgels',
    serving_amount: 2,
    serving_unit: 'softgel',
    description: 'Concentrated fish oil softgels providing 1000 mg combined EPA/DHA per 2-softgel serving.',
    allergens: ['Fish'],
    warnings: 'Derived from fish. Consult clinician if taking blood thinners.',
    label_reference: 'Ref Label: 2 softgels = 1000mg EPA+DHA',
    ingredients: [{ ingredient_id: 'ing_omega3', amount_per_serving: 1000, unit: 'mg' }]
  }
];

const DEFAULT_SAFETY_RULES = [
  {
    id: 'rule_caffeine_ul',
    rule_type: 'upper_limit',
    ingredient_id: 'ing_caffeine',
    ingredient_key: 'caffeine',
    interacts_with: '',
    limit_value: 400,
    limit_unit: 'mg',
    severity: 'caution',
    title: 'Daily Caffeine Reference Limit (400 mg)',
    explanation: 'Total declared supplemental caffeine exceeds the general healthy adult reference of 400 mg/day (excluding coffee/tea/beverages).',
    guidance: 'Account for dietary caffeine sources and verify total daily intake with the student.',
    source: 'FDA / EFSA / ISSN Caffeine Reference',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_caffeine_sleep',
    rule_type: 'timing_caution',
    ingredient_id: 'ing_caffeine',
    ingredient_key: 'caffeine',
    interacts_with: 'Before sleep',
    limit_value: null,
    limit_unit: '',
    severity: 'caution',
    title: 'Caffeine Scheduled Near Sleep Window',
    explanation: 'Caffeine is scheduled Before sleep or late evening, which commonly disrupts sleep architecture and recovery.',
    guidance: 'Consider shifting caffeine-containing items earlier in the day (>=6–8 hours before bedtime).',
    source: 'ISSN Position Stand: Caffeine',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_vitd_ul',
    rule_type: 'upper_limit',
    ingredient_id: 'ing_vitamin_d3',
    ingredient_key: 'vitamin d',
    interacts_with: '',
    limit_value: 4000,
    limit_unit: 'IU',
    severity: 'professional_review',
    title: 'Vitamin D Adult Upper Limit (4,000 IU/day)',
    explanation: 'Declared supplemental Vitamin D exceeds the 4,000 IU/day Tolerable Upper Intake Level (UL).',
    guidance: 'High-dose Vitamin D protocols require blood 25(OH)D monitoring and qualified healthcare professional oversight.',
    source: 'NIH ODS / National Academy of Medicine',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_zinc_ul',
    rule_type: 'upper_limit',
    ingredient_id: 'ing_zinc',
    ingredient_key: 'zinc',
    interacts_with: '',
    limit_value: 40,
    limit_unit: 'mg',
    severity: 'professional_review',
    title: 'Zinc Adult Upper Limit (40 mg/day)',
    explanation: 'Declared supplemental Zinc exceeds the 40 mg/day adult Tolerable Upper Intake Level.',
    guidance: 'Chronic intake above 40 mg/day can interfere with copper status; seek healthcare professional review.',
    source: 'NIH ODS: Zinc Fact Sheet',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_magnesium_ul',
    rule_type: 'upper_limit',
    ingredient_id: 'ing_magnesium',
    ingredient_key: 'magnesium',
    interacts_with: '',
    limit_value: 350,
    limit_unit: 'mg',
    severity: 'caution',
    title: 'Supplemental Magnesium UL (350 mg/day)',
    explanation: 'Declared supplemental Magnesium exceeds the 350 mg/day adult Tolerable Upper Intake Level for supplemental forms.',
    guidance: 'Monitor GI tolerance and verify whether the label lists elemental magnesium vs compound weight.',
    source: 'NIH ODS: Magnesium Fact Sheet',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_iron_review',
    rule_type: 'contraindication',
    ingredient_id: 'ing_iron',
    ingredient_key: 'iron',
    interacts_with: 'routine',
    limit_value: 45,
    limit_unit: 'mg',
    severity: 'professional_review',
    title: 'Iron Supplementation Requires Clinical Assessment',
    explanation: 'Routine iron supplementation without verified laboratory deficiency carries iron overload risks.',
    guidance: 'Confirm recent ferritin/CBC lab evaluation and physician/dietitian recommendation before activating.',
    source: 'NIH ODS: Iron Fact Sheet',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_omega_anticoag',
    rule_type: 'medication_interaction',
    ingredient_id: 'ing_omega3',
    ingredient_key: 'omega-3',
    interacts_with: 'anticoagulant|warfarin|blood thinner|aspirin|clopidogrel',
    limit_value: null,
    limit_unit: '',
    severity: 'professional_review',
    title: 'Omega-3 + Anticoagulant / Antiplatelet Medication',
    explanation: 'Student medication record references an anticoagulant/antiplatelet agent alongside Omega-3 supplementation.',
    guidance: 'Refer to the prescribing physician or pharmacist before activating this plan.',
    source: 'NIH ODS: Omega-3 Fact Sheet',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_ashwa_meds',
    rule_type: 'medication_interaction',
    ingredient_id: 'ing_ashwagandha',
    ingredient_key: 'ashwagandha',
    interacts_with: 'thyroid|levothyroxine|immunosuppressant|pregnancy|sedative',
    limit_value: null,
    limit_unit: '',
    severity: 'professional_review',
    title: 'Ashwagandha Contraindication / Medication Review',
    explanation: 'Student health or medication record indicates thyroid, sedative, immunosuppressant, or pregnancy considerations with Ashwagandha.',
    guidance: 'Qualified healthcare professional clearance is required prior to activation.',
    source: 'NIH ODS: Ashwagandha Fact Sheet',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_creatine_renal',
    rule_type: 'health_disclosure',
    ingredient_id: 'ing_creatine_mono',
    ingredient_key: 'creatine',
    interacts_with: 'kidney|renal|nephro',
    limit_value: null,
    limit_unit: '',
    severity: 'professional_review',
    title: 'Creatine + Renal Health Disclosure',
    explanation: 'Student health disclosures reference kidney/renal history alongside Creatine Monohydrate.',
    guidance: 'Require physician clearance before activating creatine supplementation.',
    source: 'ISSN Position Stand: Creatine',
    rule_date: '2025-01-15'
  },
  {
    id: 'rule_iron_mineral_comp',
    rule_type: 'ingredient_interaction',
    ingredient_id: 'ing_iron',
    ingredient_key: 'iron',
    interacts_with: 'zinc|calcium|magnesium',
    limit_value: null,
    limit_unit: '',
    severity: 'informational',
    title: 'Iron & Divalent Mineral Timing Separation',
    explanation: 'Iron and Zinc/Magnesium/Calcium compete for absorption when taken in the exact same timing window.',
    guidance: 'Consider separating iron and zinc/calcium dosing windows by at least 2 hours if both are used.',
    source: 'NIH ODS Mineral Absorption Guidance',
    rule_date: '2025-01-15'
  }
];

let _schemaReady = false;
let _schemaPromise = null;

export async function ensureSupplementSchema() {
  if (_schemaReady) return;
  if (_schemaPromise) return _schemaPromise;
  _schemaPromise = (async () => {
    const db = sqlClient();
    for (const stmt of SCHEMA_STATEMENTS) {
      await db.exec(stmt);
    }
    const now = new Date().toISOString();
    for (const [id, slug, name, description, sortOrder] of CATEGORIES) {
      await db.run(
        `INSERT INTO supplement_categories (id, slug, name, description, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [id, slug, name, description, sortOrder, now]
      );
    }
    for (const [id, title, publisher, url, sourceType, pubDate, notes] of SOURCES) {
      await db.run(
        `INSERT INTO supplement_sources (id, workspace_id, title, publisher, url, source_type, published_date, notes, created_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [id, title, publisher, url, sourceType, pubDate, notes, now]
      );
    }
    for (const ing of REFERENCE_INGREDIENTS) {
      await db.run(
        `INSERT INTO supplement_ingredients (
          id, workspace_id, category_id, name, alternative_names_json, description,
          common_purposes_json, evidence_level, evidence_references_json, safety_considerations,
          interactions_json, contraindications_json, allergens_json, required_label_info,
          default_unit, is_verified_reference, created_by_coach_id, status, is_favorite,
          last_used_at, created_at, updated_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, 'active', 0, NULL, ?, ?)
        ON CONFLICT (id) DO NOTHING`,
        [
          ing.id, ing.category_id, ing.name,
          JSON.stringify(ing.alternative_names || []),
          ing.description,
          JSON.stringify(ing.common_purposes || []),
          ing.evidence_level,
          JSON.stringify(ing.evidence_references || []),
          ing.safety_considerations,
          JSON.stringify(ing.interactions || []),
          JSON.stringify(ing.contraindications || []),
          JSON.stringify(ing.allergens || []),
          ing.required_label_info,
          ing.default_unit || 'g',
          now, now
        ]
      );
    }
    for (const [id, name, website, country, vendorRef] of REFERENCE_BRANDS) {
      await db.run(
        `INSERT INTO supplement_brands (id, workspace_id, name, website, country, vendor_reference_id, created_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [id, name, website, country, vendorRef, now]
      );
    }
    for (const prod of REFERENCE_PRODUCTS) {
      await db.run(
        `INSERT INTO supplement_products (
          id, workspace_id, brand_id, category_id, name, form, serving_size_label,
          serving_amount, serving_unit, description, allergens_json, warnings, label_reference,
          is_verified_reference, created_by_coach_id, status, is_favorite, last_used_at,
          catalog_product_id, vendor_reference_id, commerce_enabled, external_product_reference,
          created_at, updated_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, 'active', 0, NULL, NULL, NULL, 0, NULL, ?, ?)
        ON CONFLICT (id) DO NOTHING`,
        [
          prod.id, prod.brand_id, prod.category_id, prod.name, prod.form,
          prod.serving_size_label, prod.serving_amount, prod.serving_unit,
          prod.description, JSON.stringify(prod.allergens || []),
          prod.warnings, prod.label_reference, now, now
        ]
      );
      for (const pi of prod.ingredients) {
        await db.run(
          `INSERT INTO product_ingredients (id, product_id, ingredient_id, amount_per_serving, unit, is_proprietary_blend, notes)
           VALUES (?, ?, ?, ?, ?, 0, '') ON CONFLICT (id) DO NOTHING`,
          [`pi_${prod.id}_${pi.ingredient_id}`, prod.id, pi.ingredient_id, pi.amount_per_serving, pi.unit]
        );
      }
    }
    for (const rule of DEFAULT_SAFETY_RULES) {
      await db.run(
        `INSERT INTO supplement_safety_rules (
          id, workspace_id, rule_type, ingredient_id, ingredient_key, interacts_with,
          limit_value, limit_unit, severity, title, explanation, guidance, source,
          rule_date, is_active, updated_by_coach_id, created_at, updated_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
        ON CONFLICT (id) DO NOTHING`,
        [
          rule.id, rule.rule_type, rule.ingredient_id, rule.ingredient_key,
          rule.interacts_with, rule.limit_value, rule.limit_unit, rule.severity,
          rule.title, rule.explanation, rule.guidance, rule.source, rule.rule_date,
          now, now
        ]
      );
    }
    _schemaReady = true;
  })().catch((err) => {
    _schemaPromise = null;
    throw err;
  });
  return _schemaPromise;
}

export function resetSupplementSchemaCache() {
  _schemaReady = false;
  _schemaPromise = null;
}
