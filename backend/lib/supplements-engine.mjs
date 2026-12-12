// FormaDock — Supplement Studio Deterministic Intelligence, Stack, Schedule & Analytics Engine
// Pure functions shared by server handlers (and safe for zero-dependency execution).

export const SUPPLEMENT_CATEGORIES = [
  'Protein',
  'Performance',
  'Amino Acids',
  'Recovery',
  'Vitamins',
  'Minerals',
  'Fatty Acids',
  'Specialized Supplements',
  'Other'
];

export const TIMING_OPTIONS = [
  'Upon waking',
  'Morning',
  'Before workout',
  'During workout',
  'After workout',
  'With breakfast',
  'With lunch',
  'With dinner',
  'Before sleep',
  'Custom time'
];

export const FREQUENCY_OPTIONS = [
  'Daily',
  '2x daily',
  'Training days only',
  'Rest days only',
  '3x / week',
  'As directed by coach'
];

export const PLAN_STATUSES = [
  'Draft',
  'Pending Safety Review',
  'Coach Approved',
  'Student Acknowledged',
  'Active',
  'Under Review',
  'Paused',
  'Completed',
  'Archived'
];

export const LOG_STATUSES = [
  'Taken',
  'Missed',
  'Forgotten',
  'Skipped',
  'Paused',
  'Not applicable'
];

export const ALLOWED_TRANSITIONS = {
  'Draft': ['Pending Safety Review', 'Coach Approved', 'Archived'],
  'Pending Safety Review': ['Coach Approved', 'Draft', 'Under Review', 'Archived'],
  'Coach Approved': ['Student Acknowledged', 'Active', 'Under Review', 'Paused', 'Draft', 'Archived'],
  'Student Acknowledged': ['Active', 'Under Review', 'Paused', 'Archived'],
  'Active': ['Under Review', 'Paused', 'Completed', 'Archived'],
  'Under Review': ['Coach Approved', 'Active', 'Paused', 'Draft', 'Archived'],
  'Paused': ['Active', 'Under Review', 'Completed', 'Archived'],
  'Completed': ['Archived', 'Draft'],
  'Archived': ['Draft']
};

export const STACK_DISCLAIMER =
  'This analysis checks only the structured supplement, label, and safety records available inside Formadock. ' +
  'It does not detect every potential supplement, food, or drug interaction, and an absence of warnings is not proof of safety. ' +
  'Coaches are not medical professionals by default; seek review from an appropriately qualified healthcare professional when concerns arise.';

export const ANALYTICS_DISCLAIMER =
  'Observational adherence, feedback, and measurement logs show correlations only and do not establish clinical efficacy or causation.';

export function safeJsonParse(raw, fallback) {
  if (raw == null) return fallback;
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

export function normalizeUnitAmount(value, fromUnit, toUnit) {
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  const f = String(fromUnit || '').trim().toLowerCase();
  const t = String(toUnit || '').trim().toLowerCase();
  if (!f || !t || f === t) return v;
  const massToMg = { kg: 1_000_000, g: 1000, mg: 1, mcg: 0.001, ug: 0.001, 'μg': 0.001 };
  if (massToMg[f] != null && massToMg[t] != null) {
    return (v * massToMg[f]) / massToMg[t];
  }
  return null;
}

export function dailyFrequencyMultiplier(freq, dayType = 'training') {
  const f = String(freq || 'Daily').toLowerCase();
  if (f.includes('training days only')) return dayType === 'training' ? 1 : 0;
  if (f.includes('rest days only')) return dayType === 'rest' ? 1 : 0;
  if (f.includes('2x')) return 2;
  if (f.includes('3x / week') || f.includes('3x/week')) return 3 / 7;
  return 1;
}

export function validatePlanForSubmission(plan, items) {
  const errors = [];
  if (!plan || !String(plan.title || '').trim()) errors.push('Plan title is required.');
  if (!plan || !String(plan.student_id || '').trim()) errors.push('Student selection is required.');
  if (!Array.isArray(items) || items.length === 0) {
    errors.push('At least one supplement item is required before review or publication.');
  } else {
    items.forEach((it, idx) => {
      const label = it.display_name || `Item #${idx + 1}`;
      if (!String(it.display_name || '').trim()) errors.push(`Item #${idx + 1}: Supplement name is required.`);
      if (!(Number(it.serving_amount) > 0)) errors.push(`${label}: Serving amount must be greater than 0.`);
      if (!TIMING_OPTIONS.includes(it.timing)) errors.push(`${label}: Valid timing selection is required.`);
      if (it.timing === 'Custom time' && !String(it.custom_time || '').trim()) {
        errors.push(`${label}: Custom time value is required when timing is Custom time.`);
      }
      if (!String(it.frequency || '').trim()) errors.push(`${label}: Frequency is required.`);
    });
  }
  return { valid: errors.length === 0, errors };
}

function severityRank(sev) {
  if (sev === 'professional_review') return 3;
  if (sev === 'caution') return 2;
  return 1;
}

export function analyzeStack({
  items = [],
  ingredientsById = new Map(),
  productsById = new Map(),
  productIngredientsByProductId = new Map(),
  rules = [],
  studentSafety = null,
  studentIntake = null
}) {
  const findings = [];
  const ingredientOccurrences = new Map(); // ingredient_id -> [{ item, amount, unit, timing }]
  const itemEntries = Array.isArray(items) ? items : [];

  const pushFinding = (f) => {
    findings.push({
      id: f.id || `sf_${findings.length + 1}`,
      severity: f.severity || 'informational',
      category: f.category || 'stack',
      title: f.title,
      explanation: f.explanation,
      guidance: f.guidance || '',
      source: f.source || 'Formadock Structured Rules',
      sourceDate: f.sourceDate || ''
    });
  };

  // 1. Check student safety profile completeness & extract disclosures
  const allergies = [
    ...(safeJsonParse(studentSafety?.allergies_json, [])),
    ...(studentIntake?.allergies ? [studentIntake.allergies] : [])
  ].map((x) => String(x || '').trim()).filter(Boolean);

  const medications = [
    ...(safeJsonParse(studentSafety?.medications_json, [])),
    ...(studentIntake?.meds && !/^none$/i.test(String(studentIntake.meds).trim()) ? [studentIntake.meds] : [])
  ].map((x) => String(x || '').trim()).filter(Boolean);

  const healthDisclosures = [
    ...(safeJsonParse(studentSafety?.health_disclosures_json, [])),
    ...(safeJsonParse(studentSafety?.contraindications_json, [])),
    ...(studentIntake?.injuries && !/^none$/i.test(String(studentIntake.injuries).trim()) ? [studentIntake.injuries] : [])
  ].map((x) => String(x || '').trim()).filter(Boolean);

  const adverseReactions = safeJsonParse(studentSafety?.adverse_reactions_json, [])
    .map((x) => typeof x === 'string' ? x : (x?.substance || x?.summary || ''))
    .filter(Boolean);

  if (!studentSafety || (!studentSafety.last_reviewed_at && !allergies.length && !medications.length && !healthDisclosures.length)) {
    pushFinding({
      severity: 'caution',
      category: 'missing_safety',
      title: 'Student safety disclosures have not been reviewed in Safety Center',
      explanation: 'No reviewed allergy, medication, or health disclosure record is saved in Safety Center for this student.',
      guidance: 'Confirm allergies, current medications, and health disclosures with the student in Safety Center before publishing.',
      source: 'Safety Center Record Check'
    });
  }

  // 2. Resolve items into constituent ingredients and flag missing/incomplete label info
  for (const item of itemEntries) {
    const servings = Math.max(0, Number(item.serving_amount) || 1);
    const mult = dailyFrequencyMultiplier(item.frequency, 'training');

    if (!String(item.label_reference || '').trim()) {
      pushFinding({
        severity: 'informational',
        category: 'missing_label',
        title: `Missing label reference for ${item.display_name}`,
        explanation: `${item.display_name} does not have a source or product label reference recorded.`,
        guidance: 'Record the product label reference or verify the exact brand/serving information.',
        source: 'Label Completeness Check'
      });
    }

    if (item.item_type === 'product' && item.product_id) {
      const prod = productsById.get(item.product_id);
      const comp = productIngredientsByProductId.get(item.product_id) || [];
      if (!prod || !comp.length) {
        pushFinding({
          severity: 'caution',
          category: 'incomplete_product',
          title: `Incomplete ingredient breakdown for ${item.display_name}`,
          explanation: `${item.display_name} is a commercial product without declared active ingredient amounts in the library.`,
          guidance: 'Add constituent ingredients and amounts per serving so duplicate and upper-limit checks can inspect this product.',
          source: 'Product Composition Check'
        });
      }
      if (prod) {
        const prodAllergens = safeJsonParse(prod.allergens_json, []);
        for (const al of prodAllergens) {
          if (allergies.some((sa) => sa.toLowerCase().includes(String(al).toLowerCase()) || String(al).toLowerCase().includes(sa.toLowerCase()))) {
            pushFinding({
              severity: 'professional_review',
              category: 'allergen',
              title: `Allergen match: ${al} in ${item.display_name}`,
              explanation: `Student allergy records match declared product allergen "${al}".`,
              guidance: 'Do not activate with this product; choose an allergen-free alternative or seek qualified medical guidance.',
              source: 'Product Allergen Declaration'
            });
          }
        }
      }
      for (const pi of comp) {
        if (pi.is_proprietary_blend) {
          pushFinding({
            severity: 'caution',
            category: 'proprietary_blend',
            title: `Proprietary blend in ${item.display_name}`,
            explanation: 'Individual ingredient amounts in a proprietary blend are undisclosed, preventing exact total intake calculation.',
            guidance: 'Prefer transparently labeled products with exact per-ingredient amounts.',
            source: 'Label Transparency Check'
          });
        }
        const totalAmt = pi.amount_per_serving != null ? Number(pi.amount_per_serving) * servings * mult : null;
        if (!ingredientOccurrences.has(pi.ingredient_id)) ingredientOccurrences.set(pi.ingredient_id, []);
        ingredientOccurrences.get(pi.ingredient_id).push({
          item,
          amount: totalAmt,
          unit: pi.unit || item.unit || 'mg',
          timing: item.timing,
          fromProduct: prod?.name || item.display_name
        });
      }
    } else if (item.ingredient_id) {
      const ing = ingredientsById.get(item.ingredient_id);
      if (item.amount_value == null || item.amount_value === '') {
        pushFinding({
          severity: 'informational',
          category: 'incomplete_amount',
          title: `Missing exact amount for ${item.display_name}`,
          explanation: `No numeric amount value was declared for ${item.display_name}, so total daily intake cannot be summed.`,
          guidance: 'Specify the declared amount value and unit.',
          source: 'Plan Item Completeness Check'
        });
      }
      if (ing && !ing.is_verified_reference && !String(ing.safety_considerations || '').trim()) {
        pushFinding({
          severity: 'informational',
          category: 'missing_safety_info',
          title: `Unverified custom ingredient missing safety notes: ${ing.name}`,
          explanation: `${ing.name} is a coach-created custom entry with no recorded safety considerations.`,
          guidance: 'Document verified reference sources and safety considerations before assigning.',
          source: 'Library Reference Check'
        });
      }
      const totalAmt = item.amount_value != null && item.amount_value !== '' ? Number(item.amount_value) * servings * mult : null;
      if (!ingredientOccurrences.has(item.ingredient_id)) ingredientOccurrences.set(item.ingredient_id, []);
      ingredientOccurrences.get(item.ingredient_id).push({
        item,
        amount: totalAmt,
        unit: item.unit || ing?.default_unit || 'g',
        timing: item.timing,
        fromProduct: null
      });
    } else {
      pushFinding({
        severity: 'informational',
        category: 'unlinked_item',
        title: `Unlinked supplement entry: ${item.display_name}`,
        explanation: `${item.display_name} is not linked to a library ingredient or product record.`,
        guidance: 'Link this item to a library ingredient or product for automated stack & interaction checks.',
        source: 'Library Link Check'
      });
    }
  }

  // 3. Aggregate totals per ingredient and detect duplicates / overlaps
  const totals = [];
  for (const [ingId, occs] of ingredientOccurrences.entries()) {
    const ing = ingredientsById.get(ingId);
    const ingName = ing ? ing.name : (occs[0]?.item?.display_name || ingId);
    const targetUnit = ing?.default_unit || occs[0]?.unit || 'mg';
    let sum = 0;
    let hasNumeric = false;
    for (const o of occs) {
      if (o.amount != null) {
        const conv = normalizeUnitAmount(o.amount, o.unit, targetUnit);
        if (conv != null) { sum += conv; hasNumeric = true; }
      }
    }
    const rounded = hasNumeric ? Math.round(sum * 100) / 100 : null;
    totals.push({
      ingredient_id: ingId,
      name: ingName,
      occurrences: occs.length,
      total_amount: rounded,
      unit: targetUnit,
      sources: occs.map((o) => o.fromProduct ? `${o.fromProduct} (${o.timing})` : `${o.item.display_name} (${o.timing})`)
    });

    if (occs.length > 1) {
      const hasProductOverlap = occs.some((o) => o.fromProduct);
      pushFinding({
        severity: 'caution',
        category: hasProductOverlap ? 'overlapping_ingredient' : 'duplicate_ingredient',
        title: `${hasProductOverlap ? 'Overlapping' : 'Duplicate'} active ingredient: ${ingName}`,
        explanation: `${ingName} appears ${occs.length} times across this plan (${occs.map((o) => o.fromProduct || o.item.display_name).join(' + ')}).${rounded != null ? ` Combined declared daily intake: ${rounded} ${targetUnit}.` : ''}`,
        guidance: 'Confirm whether combined intake across items is intentional and within reference limits.',
        source: 'Stack Aggregation Check'
      });
    }

    // Check ingredient allergens against student allergies
    if (ing) {
      const ingAllergens = safeJsonParse(ing.allergens_json, []);
      for (const al of ingAllergens) {
        if (allergies.some((sa) => sa.toLowerCase().includes(String(al).toLowerCase()) || String(al).toLowerCase().includes(sa.toLowerCase()))) {
          pushFinding({
            severity: 'professional_review',
            category: 'allergen',
            title: `Allergen match: ${al} (${ingName})`,
            explanation: `Student allergy records mention "${al}", which matches ${ingName}.`,
            guidance: 'Remove or replace this item and review with a qualified healthcare professional if needed.',
            source: 'Ingredient Allergen Record'
          });
        }
      }
      // Check previous adverse reactions against ingredient name/alternatives
      const namesToCheck = [ing.name, ...safeJsonParse(ing.alternative_names_json, [])].map((n) => String(n).toLowerCase());
      if (adverseReactions.some((ar) => namesToCheck.some((n) => ar.toLowerCase().includes(n) || n.includes(ar.toLowerCase())))) {
        pushFinding({
          severity: 'professional_review',
          category: 'prior_adverse_reaction',
          title: `Previous adverse reaction recorded near ${ingName}`,
          explanation: `Student safety history includes a previous adverse reaction mentioning ${ingName}.`,
          guidance: 'Do not re-introduce without explicit review and medical guidance where appropriate.',
          source: 'Student Safety History'
        });
      }
    }
  }

  // 4. Evaluate configurable safety rules (upper limits, timing cautions, interactions, medications, health disclosures)
  const activeRules = (rules || []).filter((r) => r && (r.is_active === 1 || r.is_active === true));
  const ingPresentNames = Array.from(ingredientOccurrences.keys()).map((id) => ({
    id,
    name: (ingredientsById.get(id)?.name || '').toLowerCase(),
    occs: ingredientOccurrences.get(id)
  }));

  for (const rule of activeRules) {
    const key = String(rule.ingredient_key || '').toLowerCase();
    const matchedIng = ingPresentNames.find((x) =>
      (rule.ingredient_id && x.id === rule.ingredient_id) || (key && x.name.includes(key))
    );
    if (!matchedIng) continue;

    const totalEntry = totals.find((t) => t.ingredient_id === matchedIng.id);

    if (rule.rule_type === 'upper_limit' && rule.limit_value != null && totalEntry && totalEntry.total_amount != null) {
      const convertedTotal = normalizeUnitAmount(totalEntry.total_amount, totalEntry.unit, rule.limit_unit || totalEntry.unit);
      if (convertedTotal != null && convertedTotal > Number(rule.limit_value)) {
        pushFinding({
          severity: rule.severity || 'caution',
          category: 'excessive_intake',
          title: rule.title,
          explanation: `${rule.explanation} (Declared total: ${Math.round(convertedTotal * 100) / 100} ${rule.limit_unit || totalEntry.unit} vs reference ${rule.limit_value} ${rule.limit_unit}).`,
          guidance: rule.guidance,
          source: rule.source,
          sourceDate: rule.rule_date
        });
      }
    } else if (rule.rule_type === 'timing_caution' && rule.interacts_with) {
      const targetTiming = String(rule.interacts_with).toLowerCase();
      if (matchedIng.occs.some((o) => String(o.timing || '').toLowerCase() === targetTiming)) {
        pushFinding({
          severity: rule.severity || 'caution',
          category: 'timing_caution',
          title: rule.title,
          explanation: rule.explanation,
          guidance: rule.guidance,
          source: rule.source,
          sourceDate: rule.rule_date
        });
      }
    } else if (rule.rule_type === 'ingredient_interaction' && rule.interacts_with) {
      const tokens = String(rule.interacts_with).toLowerCase().split('|').map((s) => s.trim()).filter(Boolean);
      const otherMatch = ingPresentNames.find((x) => x.id !== matchedIng.id && tokens.some((tk) => x.name.includes(tk)));
      if (otherMatch) {
        const sharedWindow = matchedIng.occs.some((a) => otherMatch.occs.some((b) => a.timing === b.timing));
        pushFinding({
          severity: sharedWindow ? (rule.severity || 'caution') : 'informational',
          category: 'ingredient_interaction',
          title: rule.title,
          explanation: rule.explanation + (sharedWindow ? ' Both are currently scheduled in the same timing window.' : ''),
          guidance: rule.guidance,
          source: rule.source,
          sourceDate: rule.rule_date
        });
      }
    } else if (rule.rule_type === 'medication_interaction' && rule.interacts_with) {
      const tokens = String(rule.interacts_with).toLowerCase().split('|').map((s) => s.trim()).filter(Boolean);
      const hit = medications.find((m) => tokens.some((tk) => m.toLowerCase().includes(tk)));
      if (hit) {
        pushFinding({
          severity: rule.severity || 'professional_review',
          category: 'medication_interaction',
          title: rule.title,
          explanation: `${rule.explanation} (Matched medication disclosure: "${hit}").`,
          guidance: rule.guidance,
          source: rule.source,
          sourceDate: rule.rule_date
        });
      }
    } else if ((rule.rule_type === 'health_disclosure' || rule.rule_type === 'contraindication') && rule.interacts_with) {
      if (rule.interacts_with === 'routine') {
        pushFinding({
          severity: rule.severity || 'professional_review',
          category: 'contraindication',
          title: rule.title,
          explanation: rule.explanation,
          guidance: rule.guidance,
          source: rule.source,
          sourceDate: rule.rule_date
        });
      } else {
        const tokens = String(rule.interacts_with).toLowerCase().split('|').map((s) => s.trim()).filter(Boolean);
        const hit = healthDisclosures.find((h) => tokens.some((tk) => h.toLowerCase().includes(tk)));
        if (hit) {
          pushFinding({
            severity: rule.severity || 'professional_review',
            category: 'health_disclosure',
            title: rule.title,
            explanation: `${rule.explanation} (Matched disclosure: "${hit}").`,
            guidance: rule.guidance,
            source: rule.source,
            sourceDate: rule.rule_date
          });
        }
      }
    }
  }

  findings.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
  const topRank = findings.reduce((mx, f) => Math.max(mx, severityRank(f.severity)), 1);
  const highestSeverity = topRank === 3 ? 'professional_review' : (topRank === 2 ? 'caution' : 'informational');
  const safetyStatus = topRank === 3 ? 'professional_review' : (topRank === 2 ? 'caution' : 'clear');

  return {
    highestSeverity,
    safetyStatus,
    findings,
    totals,
    disclaimer: STACK_DISCLAIMER
  };
}

export function comparePlanVersions(snapA, snapB) {
  const itemsA = Array.isArray(snapA?.items) ? snapA.items : [];
  const itemsB = Array.isArray(snapB?.items) ? snapB.items : [];

  const keyOf = (it) => String(it.ingredient_id || it.product_id || it.display_name || it.id || '').toLowerCase() + '::' + String(it.timing || '');
  const mapA = new Map();
  itemsA.forEach((it, i) => {
    const k = keyOf(it) + '#' + i;
    mapA.set(it.id || k, it);
  });

  // Match first by id, fallback by ingredient/product+timing or display_name
  const matchedAIds = new Set();
  const matchedBIds = new Set();
  const pairs = [];

  for (const b of itemsB) {
    let match = itemsA.find((a) => a.id && b.id && a.id === b.id && !matchedAIds.has(a));
    if (!match) {
      match = itemsA.find((a) => !matchedAIds.has(a) &&
        ((a.ingredient_id && a.ingredient_id === b.ingredient_id) ||
         (a.product_id && a.product_id === b.product_id) ||
         String(a.display_name || '').toLowerCase() === String(b.display_name || '').toLowerCase()));
    }
    if (match) {
      matchedAIds.add(match);
      matchedBIds.add(b);
      pairs.push([match, b]);
    }
  }

  const added = itemsB.filter((b) => !matchedBIds.has(b));
  const removed = itemsA.filter((a) => !matchedAIds.has(a));
  const changed = [];

  const trackFields = [
    ['amount_value', 'Amount'],
    ['unit', 'Unit'],
    ['serving_amount', 'Servings'],
    ['timing', 'Timing'],
    ['custom_time', 'Custom Time'],
    ['frequency', 'Frequency'],
    ['duration_days', 'Duration (days)'],
    ['instructions', 'Instructions']
  ];

  for (const [a, b] of pairs) {
    const diffs = [];
    for (const [field, label] of trackFields) {
      const va = a[field] ?? '';
      const vb = b[field] ?? '';
      if (String(va) !== String(vb)) {
        diffs.push({ field, label, before: va, after: vb });
      }
    }
    if (JSON.stringify(safeJsonParse(a.training_day_schedule_json, {})) !== JSON.stringify(safeJsonParse(b.training_day_schedule_json, {}))) {
      diffs.push({ field: 'training_day_schedule', label: 'Training-day schedule', before: 'Updated', after: 'Modified' });
    }
    if (JSON.stringify(safeJsonParse(a.rest_day_schedule_json, {})) !== JSON.stringify(safeJsonParse(b.rest_day_schedule_json, {}))) {
      diffs.push({ field: 'rest_day_schedule', label: 'Rest-day schedule', before: 'Updated', after: 'Modified' });
    }
    if (diffs.length) {
      changed.push({ display_name: b.display_name || a.display_name, diffs });
    }
  }

  const metaChanges = [];
  if (snapA?.plan && snapB?.plan) {
    for (const [k, lbl] of [['title', 'Title'], ['goal', 'Goal'], ['timezone', 'Timezone'], ['start_date', 'Start Date'], ['end_date', 'End Date'], ['coach_notes', 'Coach Notes']]) {
      if (String(snapA.plan[k] || '') !== String(snapB.plan[k] || '')) {
        metaChanges.push({ field: k, label: lbl, before: snapA.plan[k] || '', after: snapB.plan[k] || '' });
      }
    }
  }

  return { added, removed, changed, metaChanges };
}

export function timingDefaultHour(timing, customTime = '') {
  if (timing === 'Custom time' && customTime) return customTime;
  const map = {
    'Upon waking': '06:30',
    'Morning': '07:30',
    'With breakfast': '08:00',
    'Before workout': '16:30',
    'During workout': '17:15',
    'After workout': '18:30',
    'With lunch': '13:00',
    'With dinner': '20:00',
    'Before sleep': '22:30'
  };
  return map[timing] || '09:00';
}

export function buildScheduleSlots({ plans = [], items = [], dayType = 'training', dateIso = '', logs = [] }) {
  const activeStatuses = new Set(['Active', 'Student Acknowledged', 'Coach Approved', 'Under Review']);
  const visiblePlans = plans.filter((p) => activeStatuses.has(p.status));
  const planMap = new Map(visiblePlans.map((p) => [p.id, p]));
  const slots = [];

  for (const it of items) {
    const plan = planMap.get(it.plan_id);
    if (!plan) continue;
    if (Number(it.version) !== Number(plan.published_version || plan.active_version || 1)) continue;

    const trCfg = safeJsonParse(it.training_day_schedule_json, {});
    const rsCfg = safeJsonParse(it.rest_day_schedule_json, {});
    const freq = String(it.frequency || 'Daily').toLowerCase();

    if (dayType === 'rest' && freq.includes('training days only')) continue;
    if (dayType === 'training' && freq.includes('rest days only')) continue;
    if (dayType === 'training' && trCfg.enabled === false) continue;
    if (dayType === 'rest' && rsCfg.enabled === false) continue;

    const effTiming = (dayType === 'rest' && rsCfg.timing) ? rsCfg.timing
      : (dayType === 'training' && trCfg.timing) ? trCfg.timing
      : it.timing;
    const effTime = (dayType === 'rest' && rsCfg.time) ? rsCfg.time
      : (dayType === 'training' && trCfg.time) ? trCfg.time
      : timingDefaultHour(effTiming, it.custom_time);

    const log = logs.find((l) =>
      l.plan_item_id === it.id && (!dateIso || l.scheduled_date === dateIso) && l.timing === effTiming
    ) || null;

    slots.push({
      plan_id: plan.id,
      plan_title: plan.title,
      plan_status: plan.status,
      plan_item_id: it.id,
      student_id: plan.student_id,
      display_name: it.display_name,
      item_type: it.item_type,
      ingredient_id: it.ingredient_id,
      product_id: it.product_id,
      serving_amount: it.serving_amount,
      amount_value: it.amount_value,
      unit: it.unit,
      frequency: it.frequency,
      timing: effTiming,
      scheduled_time: effTime,
      timezone: plan.timezone || 'UTC',
      day_type: dayType,
      instructions: (dayType === 'rest' && rsCfg.note) ? rsCfg.note : (it.instructions || ''),
      log_status: log ? log.status : 'Pending',
      completed_at: log ? log.completed_at : null,
      log_notes: log ? log.notes : ''
    });
  }

  slots.sort((a, b) => String(a.scheduled_time).localeCompare(String(b.scheduled_time)));
  return slots;
}

export function computeAnalytics({ plans = [], items = [], logs = [], feedback = [], versions = [], filters = {} }) {
  const { from, to, studentId, ingredientId, status, dayType } = filters;

  const filteredPlans = plans.filter((p) => {
    if (studentId && String(p.student_id) !== String(studentId)) return false;
    if (status && status !== 'All' && p.status !== status) return false;
    return true;
  });
  const allowedPlanIds = new Set(filteredPlans.map((p) => p.id));

  const itemById = new Map(items.map((it) => [it.id, it]));

  const filteredLogs = logs.filter((l) => {
    if (!allowedPlanIds.has(l.plan_id)) return false;
    if (studentId && String(l.student_id) !== String(studentId)) return false;
    if (from && l.scheduled_date < from) return false;
    if (to && l.scheduled_date > to) return false;
    if (dayType && dayType !== 'all' && l.day_type !== dayType) return false;
    if (ingredientId) {
      const it = itemById.get(l.plan_item_id);
      if (!it || it.ingredient_id !== ingredientId) return false;
    }
    return true;
  });

  const filteredFeedback = feedback.filter((f) => {
    if (!allowedPlanIds.has(f.plan_id)) return false;
    if (studentId && String(f.student_id) !== String(studentId)) return false;
    if (from && f.feedback_date < from) return false;
    if (to && f.feedback_date > to) return false;
    return true;
  });

  const actionable = filteredLogs.filter((l) => l.status !== 'Not applicable' && l.status !== 'Paused');
  const takenCount = actionable.filter((l) => l.status === 'Taken').length;
  const overallAdherence = actionable.length ? Math.round((takenCount / actionable.length) * 100) : 0;

  const byStudent = new Map();
  const byItem = new Map();
  const byDate = new Map();
  const byStatus = { Taken: 0, Missed: 0, Forgotten: 0, Skipped: 0, Paused: 0, 'Not applicable': 0 };

  for (const l of filteredLogs) {
    byStatus[l.status] = (byStatus[l.status] || 0) + 1;
    if (l.status === 'Not applicable' || l.status === 'Paused') continue;

    if (!byStudent.has(l.student_id)) byStudent.set(l.student_id, { student_id: l.student_id, total: 0, taken: 0, missed: 0 });
    const st = byStudent.get(l.student_id);
    st.total++;
    if (l.status === 'Taken') st.taken++; else st.missed++;

    const it = itemById.get(l.plan_item_id);
    const label = it ? it.display_name : l.plan_item_id;
    if (!byItem.has(label)) byItem.set(label, { name: label, total: 0, taken: 0, missed: 0 });
    const ir = byItem.get(label);
    ir.total++;
    if (l.status === 'Taken') ir.taken++; else ir.missed++;

    if (!byDate.has(l.scheduled_date)) byDate.set(l.scheduled_date, { date: l.scheduled_date, total: 0, taken: 0 });
    const dr = byDate.get(l.scheduled_date);
    dr.total++;
    if (l.status === 'Taken') dr.taken++;
  }

  const studentAdherence = Array.from(byStudent.values()).map((r) => ({
    ...r,
    rate: r.total ? Math.round((r.taken / r.total) * 100) : 0
  })).sort((a, b) => a.rate - b.rate);

  const supplementAdherence = Array.from(byItem.values()).map((r) => ({
    ...r,
    rate: r.total ? Math.round((r.taken / r.total) * 100) : 0
  })).sort((a, b) => b.missed - a.missed);

  const dailyTrend = Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({ ...d, rate: d.total ? Math.round((d.taken / d.total) * 100) : 0 }));

  const completedPlans = filteredPlans.filter((p) => p.status === 'Completed').length;
  const finishablePlans = filteredPlans.filter((p) => ['Active', 'Completed', 'Paused', 'Archived'].includes(p.status)).length;
  const completionRate = finishablePlans ? Math.round((completedPlans / finishablePlans) * 100) : 0;

  const adverseCount = filteredFeedback.filter((f) => f.adverse_reaction_reported).length;
  const discomfortCount = filteredFeedback.filter((f) => f.discomfort_reported).length;
  const modCount = versions.filter((v) => allowedPlanIds.has(v.plan_id)).length;

  return {
    overallAdherence,
    totalActionableLogs: actionable.length,
    takenCount,
    missedCount: actionable.length - takenCount,
    statusBreakdown: byStatus,
    studentAdherence,
    supplementAdherence,
    dailyTrend,
    completionRate,
    adverseReactionsCount: adverseCount,
    discomfortCount,
    feedbackCount: filteredFeedback.length,
    modificationCount: modCount,
    disclaimer: ANALYTICS_DISCLAIMER
  };
}

export function analyzeAdherencePatterns({ logs = [], items = [], feedback = [] }) {
  const insights = [];
  const itemById = new Map(items.map((it) => [it.id, it]));
  const byItem = new Map();
  const byTiming = new Map();

  for (const l of logs) {
    if (l.status === 'Not applicable' || l.status === 'Paused') continue;
    const it = itemById.get(l.plan_item_id);
    const name = it ? it.display_name : l.plan_item_id;
    if (!byItem.has(name)) byItem.set(name, { name, total: 0, missed: 0 });
    const bi = byItem.get(name);
    bi.total++;
    if (l.status !== 'Taken') bi.missed++;

    const tm = l.timing || 'Unknown';
    if (!byTiming.has(tm)) byTiming.set(tm, { timing: tm, total: 0, missed: 0 });
    const bt = byTiming.get(tm);
    bt.total++;
    if (l.status !== 'Taken') bt.missed++;
  }

  for (const r of byItem.values()) {
    if (r.total >= 3 && r.missed / r.total >= 0.35) {
      insights.push({
        type: 'missed_item',
        severity: 'caution',
        title: `Frequent misses: ${r.name}`,
        detail: `${r.missed} of ${r.total} scheduled entries were Missed, Forgotten, or Skipped.`,
        suggestion: 'Review timing convenience or instructions with the student before making any explicit plan edit.'
      });
    }
  }

  for (const r of byTiming.values()) {
    if (r.total >= 3 && r.missed / r.total >= 0.4) {
      insights.push({
        type: 'timing_window',
        severity: 'informational',
        title: `Low adherence window: ${r.timing}`,
        detail: `${Math.round(((r.total - r.missed) / r.total) * 100)}% adherence during "${r.timing}".`,
        suggestion: 'Consider pairing this timing window with an established meal or training routine if appropriate.'
      });
    }
  }

  const flaggedFb = feedback.filter((f) => f.flagged_for_review && !f.reviewed_at);
  if (flaggedFb.length) {
    insights.push({
      type: 'adverse_feedback',
      severity: 'professional_review',
      title: `${flaggedFb.length} unreviewed adverse/discomfort feedback entry`,
      detail: 'Student reported discomfort or adverse reaction awaiting coach & safety review.',
      suggestion: 'Review feedback in Review Center / Safety Center and advise qualified healthcare evaluation where warranted.'
    });
  }

  return insights;
}
