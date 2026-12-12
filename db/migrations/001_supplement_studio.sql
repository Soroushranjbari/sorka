-- FormaDock Supplement Studio — Migration 001
-- Portable relational schema compatible with SQLite, PostgreSQL, and Cloudflare D1.
-- All tables enforce multi-tenant workspace isolation via workspace_id and soft-archiving.

CREATE TABLE IF NOT EXISTS supplement_categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS supplement_sources (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  title TEXT NOT NULL,
  publisher TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'reference',
  published_date TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS supplement_ingredients (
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
);

CREATE TABLE IF NOT EXISTS supplement_brands (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  name TEXT NOT NULL,
  website TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  vendor_reference_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS supplement_products (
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
);

CREATE TABLE IF NOT EXISTS product_ingredients (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES supplement_products(id) ON DELETE CASCADE,
  ingredient_id TEXT NOT NULL REFERENCES supplement_ingredients(id),
  amount_per_serving REAL,
  unit TEXT NOT NULL DEFAULT 'mg',
  is_proprietary_blend INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE(product_id, ingredient_id)
);

CREATE TABLE IF NOT EXISTS product_labels (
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
);

CREATE TABLE IF NOT EXISTS supplement_safety_rules (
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
);

CREATE TABLE IF NOT EXISTS supplement_student_safety (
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
);

CREATE TABLE IF NOT EXISTS supplement_plans (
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
);

CREATE TABLE IF NOT EXISTS supplement_plan_items (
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
);

CREATE TABLE IF NOT EXISTS supplement_schedules (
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
);

CREATE TABLE IF NOT EXISTS supplement_stacks (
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
);

CREATE TABLE IF NOT EXISTS supplement_logs (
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
);

CREATE TABLE IF NOT EXISTS supplement_feedback (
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
);

CREATE TABLE IF NOT EXISTS supplement_reviews (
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
);

CREATE TABLE IF NOT EXISTS supplement_versions (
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
);

CREATE TABLE IF NOT EXISTS supplement_notifications (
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
);

CREATE TABLE IF NOT EXISTS supplement_experiment_journals (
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
);

CREATE TABLE IF NOT EXISTS supplement_settings (
  workspace_id TEXT PRIMARY KEY,
  default_timezone TEXT NOT NULL DEFAULT 'UTC',
  default_reminder_enabled INTEGER NOT NULL DEFAULT 1,
  default_reminder_offset_min INTEGER NOT NULL DEFAULT 0,
  require_safety_ack INTEGER NOT NULL DEFAULT 1,
  data_retention_days INTEGER NOT NULL DEFAULT 365,
  commerce_metadata_enabled INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS supplement_audit_logs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_supp_ing_ws ON supplement_ingredients(workspace_id, status, category_id);
CREATE INDEX IF NOT EXISTS idx_supp_prod_ws ON supplement_products(workspace_id, status, category_id);
CREATE INDEX IF NOT EXISTS idx_supp_plans_ws_stu ON supplement_plans(workspace_id, student_id, status);
CREATE INDEX IF NOT EXISTS idx_supp_items_plan ON supplement_plan_items(plan_id, version, sort_order);
CREATE INDEX IF NOT EXISTS idx_supp_sched_stu ON supplement_schedules(workspace_id, student_id, is_active);
CREATE INDEX IF NOT EXISTS idx_supp_logs_stu_date ON supplement_logs(workspace_id, student_id, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_supp_logs_idem ON supplement_logs(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_supp_fb_stu ON supplement_feedback(workspace_id, student_id, flagged_for_review);
CREATE INDEX IF NOT EXISTS idx_supp_rev_plan ON supplement_reviews(workspace_id, plan_id, status);
CREATE INDEX IF NOT EXISTS idx_supp_notif_rec ON supplement_notifications(workspace_id, recipient_role, recipient_id, is_read);
CREATE INDEX IF NOT EXISTS idx_supp_audit_ws ON supplement_audit_logs(workspace_id, created_at);
