import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  DEFAULT_PORTION_PRICE_UZS,
  VEHICLE_TARIFFS_UZS,
  calculateRbpWriteoff,
  evaluateMaterialVariance,
  evaluateTransportEfficiency,
  validateFoodOrder,
} from './src/utils/erpRules';
import type { Lang, MaterialStatus } from './src/types/erp';
import {
  addDailyFotDelta,
  buildSummary,
  getDb,
  getLatestVerifiedWorkers,
  recalcActForObject,
  resetDb,
  saveDb,
} from './server/store';
import { askFinancialAnalyst, generateExecutiveBrief } from './server/gemini';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '1mb' }));

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function csvCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replaceAll('"', '""')}"`;
}

// ---------- READ ENDPOINTS ----------

app.get('/api/erp', (req, res) => {
  const objectId = typeof req.query.objectId === 'string' && req.query.objectId !== 'ALL'
    ? req.query.objectId
    : undefined;
  const db = getDb();
  const summary = buildSummary(db, objectId);
  res.json({ data: db, summary });
});

app.get('/api/spec', (_req, res) => {
  const specPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/discover_invest_finishing_ai_plan_e0fcc97b.json'
  );
  if (!fs.existsSync(specPath)) {
    res.status(404).json({ error: 'Specification file not found.' });
    return;
  }
  try {
    const raw = fs.readFileSync(specPath, 'utf-8');
    res.json(JSON.parse(raw));
  } catch {
    res.status(500).json({ error: 'Failed to parse specification JSON.' });
  }
});

app.post('/api/erp/reset', (_req, res) => {
  const fresh = resetDb();
  res.json({ data: fresh, summary: buildSummary(fresh) });
});

// ---------- 1. TIMESHEETS (ТАБЕЛЬ) ----------

const createTimesheetSchema = z.object({
  object_id: z.string().min(1),
  brigadir_name: z.string().min(2).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shift_type: z.enum(['DAY', 'NIGHT', 'HOLIDAY', 'OVERTIME']),
  hours_per_worker: z.number().min(1).max(16),
  avg_hourly_rate: z.number().min(5000).max(200000),
  bonus_fund: z.number().min(0).max(500_000_000).default(0),
  total_workers_reported: z.number().int().min(1).max(500),
  note: z.string().max(400).optional(),
});

app.post('/api/timesheets', (req, res) => {
  const parsed = createTimesheetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid timesheet payload', details: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const project = db.projects_objects.find((p) => p.id === parsed.data.object_id);
  if (!project) {
    res.status(404).json({ error: 'Project object not found.' });
    return;
  }

  const ts = {
    id: makeId('ts'),
    object_id: parsed.data.object_id,
    brigadir_id: 'usr-br1',
    brigadir_name: parsed.data.brigadir_name.trim(),
    date: parsed.data.date,
    shift_type: parsed.data.shift_type,
    hours_per_worker: parsed.data.hours_per_worker,
    avg_hourly_rate: parsed.data.avg_hourly_rate,
    bonus_fund: parsed.data.bonus_fund,
    total_workers_reported: parsed.data.total_workers_reported,
    total_workers_verified: null,
    status: 'SUBMITTED' as const,
    hr_verifier_id: null,
    note: parsed.data.note?.trim(),
    created_at: new Date().toISOString(),
  };

  db.timesheets.unshift(ts);
  saveDb(db);
  res.status(201).json({ item: ts, summary: buildSummary(db) });
});

const verifyTimesheetSchema = z.object({
  verified_workers: z.number().int().min(0).max(500),
  action: z.enum(['APPROVE', 'REJECT']),
  note: z.string().max(400).optional(),
});

app.patch('/api/timesheets/:id/verify', (req, res) => {
  const parsed = verifyTimesheetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid verification payload', details: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const ts = db.timesheets.find((t) => t.id === req.params.id);
  if (!ts) {
    res.status(404).json({ error: 'Timesheet not found.' });
    return;
  }
  if (ts.status === 'HR_APPROVED' || ts.status === 'REJECTED') {
    res.status(409).json({ error: 'Timesheet already processed.' });
    return;
  }

  ts.hr_verifier_id = 'usr-hr1';
  if (parsed.data.note) ts.note = parsed.data.note.trim();

  if (parsed.data.action === 'REJECT') {
    ts.status = 'REJECTED';
    ts.total_workers_verified = 0;
  } else {
    ts.status = 'HR_APPROVED';
    ts.total_workers_verified = parsed.data.verified_workers;
    addDailyFotDelta(
      db,
      ts.object_id,
      ts.total_workers_verified,
      ts.hours_per_worker,
      ts.avg_hourly_rate,
      ts.bonus_fund
    );

    const diff = ts.total_workers_reported - ts.total_workers_verified;
    if (diff > 0) {
      const saved = Math.round(diff * ts.hours_per_worker * ts.avg_hourly_rate);
      const proj = db.projects_objects.find((p) => p.id === ts.object_id);
      db.ai_audit_alerts.unshift({
        id: makeId('al'),
        object_id: ts.object_id,
        module_origin: 'TABEL',
        severity: diff >= 5 ? 'HIGH' : 'MEDIUM',
        title_uz: `Табелда ${diff} нафар тасдиқланмаган ишчи аниқланди`,
        title_en: `${diff} unverified workers blocked in timesheet`,
        description_uz: `${proj?.name ?? ts.object_id}: ${ts.total_workers_reported} киритилди, HR ${ts.total_workers_verified} нафарини тасдиқлади. ФОТ тежамкорлиги: ${saved.toLocaleString('en-US')} сўм.`,
        description_en: `${proj?.name ?? ts.object_id}: ${ts.total_workers_reported} reported, HR verified ${ts.total_workers_verified}. Payroll leakage prevented: ${saved.toLocaleString('en-US')} UZS.`,
        financial_risk_sum: saved,
        is_resolved: true,
        resolved_by: 'usr-hr1',
        resolution_note: 'HR томонидан автоматик тузатилди.',
        created_at: new Date().toISOString(),
      });
    }
  }

  saveDb(db);
  res.json({ item: ts, summary: buildSummary(db) });
});

// ---------- 2. FOOD ORDERS (ОВҚАТ БУЮРТМАЛАРИ) ----------

const createFoodOrderSchema = z.object({
  object_id: z.string().min(1),
  brigadir_name: z.string().min(2).max(120),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  submitted_time: z.string().regex(/^\d{2}:\d{2}$/),
  requested_portions: z.number().int().min(1).max(1000),
  portion_price: z.number().min(5000).max(200000).default(DEFAULT_PORTION_PRICE_UZS),
});

app.post('/api/food-orders', (req, res) => {
  const parsed = createFoodOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid food order payload', details: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const project = db.projects_objects.find((p) => p.id === parsed.data.object_id);
  if (!project) {
    res.status(404).json({ error: 'Project object not found.' });
    return;
  }

  const verifiedRef = getLatestVerifiedWorkers(db, parsed.data.object_id);
  const check = validateFoodOrder(
    parsed.data.requested_portions,
    verifiedRef,
    parsed.data.portion_price,
    parsed.data.submitted_time
  );

  const order = {
    id: makeId('fd'),
    object_id: parsed.data.object_id,
    brigadir_id: 'usr-br1',
    brigadir_name: parsed.data.brigadir_name.trim(),
    order_date: parsed.data.order_date,
    submitted_time: parsed.data.submitted_time,
    requested_portions: parsed.data.requested_portions,
    approved_portions: check.anomalyFlagged ? null : parsed.data.requested_portions,
    portion_price: parsed.data.portion_price,
    total_amount: check.totalRequestedAmount,
    verified_workers_ref: verifiedRef,
    delta_food: check.deltaFood,
    status: check.anomalyFlagged ? ('ANOMALY_FLAGGED' as const) : ('PENDING' as const),
    coordinator_id: null,
    coordinator_note: check.anomalyFlagged
      ? `Табель бўйича ${verifiedRef} ходим, буюртмада ${parsed.data.requested_portions} (+${check.deltaFood} ортиқча).`
      : check.isAfterCutoff
        ? 'Диққат: соат 10:00 чегарасидан кейин юборилган.'
        : undefined,
  };

  db.food_orders.unshift(order);

  if (check.anomalyFlagged) {
    db.ai_audit_alerts.unshift({
      id: makeId('al'),
      object_id: order.object_id,
      module_origin: 'FOOD',
      severity: check.deltaFood >= 10 ? 'HIGH' : 'MEDIUM',
      title_uz: `Овқат буюртмасида +${check.deltaFood} ортиқча порция аниқланди`,
      title_en: `Food order exceeds verified headcount by +${check.deltaFood} portions`,
      description_uz: `${project.name}: ${parsed.data.requested_portions} порция сўралди, тасдиқланган табелда ${verifiedRef} нафар ишчи.`,
      description_en: `${project.name}: ${parsed.data.requested_portions} portions requested vs ${verifiedRef} verified workers on timesheet.`,
      financial_risk_sum: check.financialRiskSum,
      is_resolved: false,
      resolved_by: null,
      created_at: new Date().toISOString(),
    });
  }

  saveDb(db);
  res.status(201).json({ item: order, validation: check, summary: buildSummary(db) });
});

const approveFoodSchema = z.object({
  approved_portions: z.number().int().min(0).max(1000),
  note: z.string().max(300).optional(),
});

app.patch('/api/food-orders/:id/approve', (req, res) => {
  const parsed = approveFoodSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid food approval payload' });
    return;
  }
  const db = getDb();
  const order = db.food_orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Food order not found.' });
    return;
  }

  const prevStatus = order.status;
  order.approved_portions = parsed.data.approved_portions;
  order.total_amount = order.approved_portions * order.portion_price;
  order.status = 'APPROVED';
  order.coordinator_id = 'usr-wc1';
  if (parsed.data.note) order.coordinator_note = parsed.data.note.trim();

  if (prevStatus !== 'APPROVED' && prevStatus !== 'DELIVERED') {
    const act = db.reconciliation_acts.find((a) => a.object_id === order.object_id);
    if (act) {
      act.debit_food += order.total_amount;
      recalcActForObject(db, order.object_id);
    }
  }

  // Resolve matching open food alerts for same object if clamped to verified workers
  if (order.approved_portions <= order.verified_workers_ref) {
    for (const al of db.ai_audit_alerts) {
      if (al.object_id === order.object_id && al.module_origin === 'FOOD' && !al.is_resolved) {
        al.is_resolved = true;
        al.resolved_by = 'usr-wc1';
        al.resolution_note = `Иш юритувчи томонидан ${order.approved_portions} порцияга қисқартирилиб тасдиқланди.`;
      }
    }
  }

  saveDb(db);
  res.json({ item: order, summary: buildSummary(db) });
});

// ---------- 3. TRANSPORT ORDERS ----------

const createTransportSchema = z.object({
  object_id: z.string().min(1),
  brigadir_name: z.string().min(2).max(120),
  request_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  worker_count: z.number().int().min(1).max(300),
  vehicle_type: z.enum(['DAMAS', 'ISUZU', 'BUS', 'TRUCK']),
  route_description: z.string().min(3).max(200),
  pooled: z.boolean().default(false),
  waiting_penalty: z.number().min(0).max(10_000_000).default(0),
});

app.post('/api/transport-orders', (req, res) => {
  const parsed = createTransportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid transport order payload', details: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const project = db.projects_objects.find((p) => p.id === parsed.data.object_id);
  if (!project) {
    res.status(404).json({ error: 'Project object not found.' });
    return;
  }

  const evalRes = evaluateTransportEfficiency(parsed.data.worker_count, parsed.data.vehicle_type);
  const tariff = VEHICLE_TARIFFS_UZS[parsed.data.vehicle_type];
  const order = {
    id: makeId('tr'),
    object_id: parsed.data.object_id,
    brigadir_id: 'usr-br1',
    brigadir_name: parsed.data.brigadir_name.trim(),
    request_date: parsed.data.request_date,
    worker_count: parsed.data.worker_count,
    vehicle_type: parsed.data.vehicle_type,
    recommended_vehicle: evalRes.recommendedVehicle,
    seat_capacity: evalRes.seatCapacity,
    efficiency_percent: evalRes.efficiencyPercent,
    route_description: parsed.data.route_description.trim(),
    pooled: parsed.data.pooled,
    cost: tariff + parsed.data.waiting_penalty,
    waiting_penalty: parsed.data.waiting_penalty,
    status: 'REQUESTED' as const,
    superintendent_id: null,
  };

  db.transport_orders.unshift(order);

  if (evalRes.wasteAnomaly) {
    const recommendedTariff = VEHICLE_TARIFFS_UZS[evalRes.recommendedVehicle];
    const wasteSum = Math.max(0, tariff - recommendedTariff) + parsed.data.waiting_penalty;
    db.ai_audit_alerts.unshift({
      id: makeId('al'),
      object_id: order.object_id,
      module_origin: 'TRANSPORT',
      severity: 'MEDIUM',
      title_uz: `Транспорт сиғими паст (${evalRes.efficiencyPercent}%) — ${evalRes.recommendedVehicle} тавсия этилади`,
      title_en: `Low transport utilization (${evalRes.efficiencyPercent}%) — Switch to ${evalRes.recommendedVehicle}`,
      description_uz: `${project.name}: ${order.worker_count} ишчи учун ${order.vehicle_type} (${evalRes.seatCapacity} ўрин) сўралган.`,
      description_en: `${project.name}: ${order.worker_count} workers assigned to ${order.vehicle_type} (${evalRes.seatCapacity} seats).`,
      financial_risk_sum: wasteSum,
      is_resolved: false,
      resolved_by: null,
      created_at: new Date().toISOString(),
    });
  }

  saveDb(db);
  res.status(201).json({ item: order, evaluation: evalRes, summary: buildSummary(db) });
});

app.patch('/api/transport-orders/:id/optimize', (req, res) => {
  const db = getDb();
  const order = db.transport_orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Transport order not found.' });
    return;
  }

  const prevStatus = order.status;
  order.vehicle_type = order.recommended_vehicle;
  const evalRes = evaluateTransportEfficiency(order.worker_count, order.vehicle_type);
  order.seat_capacity = evalRes.seatCapacity;
  order.efficiency_percent = evalRes.efficiencyPercent;
  order.cost = VEHICLE_TARIFFS_UZS[order.vehicle_type] + order.waiting_penalty;
  order.status = 'APPROVED';
  order.superintendent_id = 'usr-ss1';

  if (prevStatus === 'REQUESTED') {
    const act = db.reconciliation_acts.find((a) => a.object_id === order.object_id);
    if (act) {
      act.debit_transport += order.cost;
      recalcActForObject(db, order.object_id);
    }
  }

  for (const al of db.ai_audit_alerts) {
    if (al.object_id === order.object_id && al.module_origin === 'TRANSPORT' && !al.is_resolved) {
      al.is_resolved = true;
      al.resolved_by = 'usr-ss1';
      al.resolution_note = `Транспорт ${order.vehicle_type} га оптималлаштирилди (${order.efficiency_percent}%).`;
    }
  }

  saveDb(db);
  res.json({ item: order, summary: buildSummary(db) });
});

app.patch('/api/transport-orders/:id/approve', (req, res) => {
  const db = getDb();
  const order = db.transport_orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Transport order not found.' });
    return;
  }
  const prevStatus = order.status;
  order.status = 'APPROVED';
  order.superintendent_id = 'usr-ss1';
  if (prevStatus === 'REQUESTED') {
    const act = db.reconciliation_acts.find((a) => a.object_id === order.object_id);
    if (act) {
      act.debit_transport += order.cost;
      recalcActForObject(db, order.object_id);
    }
  }
  saveDb(db);
  res.json({ item: order, summary: buildSummary(db) });
});

// ---------- 4. MATERIAL REQUESTS (ТМЦ / М-29) ----------

const createMaterialSchema = z.object({
  object_id: z.string().min(1),
  brigadir_name: z.string().min(2).max(120),
  material_sku: z.string().min(2).max(50),
  material_name: z.string().min(2).max(200),
  unit: z.enum(['kg', 'm2', 'dona', 'qop']),
  request_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  requested_quantity: z.number().positive().max(1_000_000),
  normative_limit: z.number().positive().max(1_000_000),
  unit_price: z.number().positive().max(100_000_000),
});

app.post('/api/materials', (req, res) => {
  const parsed = createMaterialSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid material request payload', details: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const project = db.projects_objects.find((p) => p.id === parsed.data.object_id);
  if (!project) {
    res.status(404).json({ error: 'Project object not found.' });
    return;
  }

  const variance = evaluateMaterialVariance(
    parsed.data.requested_quantity,
    parsed.data.normative_limit,
    parsed.data.unit_price
  );

  const status: MaterialStatus = variance.requiresPeoApproval
    ? 'LIMIT_EXCEEDED'
    : 'PENDING';

  const item = {
    id: makeId('mt'),
    object_id: parsed.data.object_id,
    brigadir_id: 'usr-br1',
    brigadir_name: parsed.data.brigadir_name.trim(),
    material_sku: parsed.data.material_sku.trim().toUpperCase(),
    material_name: parsed.data.material_name.trim(),
    unit: parsed.data.unit,
    request_date: parsed.data.request_date,
    requested_quantity: parsed.data.requested_quantity,
    normative_limit: parsed.data.normative_limit,
    approved_quantity: null,
    unit_price: parsed.data.unit_price,
    variance_percent: variance.variancePercent,
    status,
    superintendent_id: null,
    peo_note:
      variance.level === 'CRITICAL'
        ? `М-29 лимитидан +${variance.variancePercent}% юқори. ПЭО тасдиғи мажбурий.`
        : variance.level === 'WARNING'
          ? `Сариқ огоҳлантириш (+${variance.variancePercent}%).`
          : undefined,
    ttn_matched: false,
    ks2_matched: false,
  };

  db.material_requests.unshift(item);

  if (variance.level !== 'OK') {
    db.ai_audit_alerts.unshift({
      id: makeId('al'),
      object_id: item.object_id,
      module_origin: 'MATERIAL',
      severity: variance.severity,
      title_uz: `М-29 лимитдан +${variance.variancePercent}% ортиқча: ${item.material_name}`,
      title_en: `M-29 variance +${variance.variancePercent}%: ${item.material_name}`,
      description_uz: `${project.name}: ${item.requested_quantity} ${item.unit} сўралди (смета лимити ${item.normative_limit} ${item.unit}).`,
      description_en: `${project.name}: ${item.requested_quantity} ${item.unit} requested against ${item.normative_limit} ${item.unit} M-29 limit.`,
      financial_risk_sum: variance.riskSum,
      is_resolved: false,
      resolved_by: null,
      created_at: new Date().toISOString(),
    });
  }

  saveDb(db);
  res.status(201).json({ item, variance, summary: buildSummary(db) });
});

const approveMaterialSchema = z.object({
  approved_quantity: z.number().min(0).max(1_000_000),
  role: z.string().optional(),
  note: z.string().max(300).optional(),
});

app.patch('/api/materials/:id/approve', (req, res) => {
  const parsed = approveMaterialSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid material approval payload' });
    return;
  }
  const db = getDb();
  const item = db.material_requests.find((m) => m.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Material request not found.' });
    return;
  }

  const prevStatus = item.status;
  item.approved_quantity = parsed.data.approved_quantity;
  item.status = 'APPROVED';
  item.superintendent_id = 'usr-ss1';
  item.ttn_matched = true;
  if (parsed.data.note) item.peo_note = parsed.data.note.trim();

  if (prevStatus !== 'APPROVED' && prevStatus !== 'DISPATCHED') {
    const act = db.reconciliation_acts.find((a) => a.object_id === item.object_id);
    if (act) {
      act.debit_materials += Math.round(item.approved_quantity * item.unit_price);
      recalcActForObject(db, item.object_id);
    }
  }

  saveDb(db);
  res.json({ item, summary: buildSummary(db) });
});

// ---------- 5. RBP 9720 ACCOUNTS ----------

app.patch('/api/rbp/:id/toggle-method', (req, res) => {
  const db = getDb();
  const rbp = db.rbp_accounts.find((r) => r.id === req.params.id);
  if (!rbp) {
    res.status(404).json({ error: 'RBP account not found.' });
    return;
  }
  rbp.amortization_method =
    rbp.amortization_method === 'LINEAR' ? 'PERCENTAGE_OF_COMPLETION' : 'LINEAR';
  saveDb(db);
  res.json({ item: rbp, summary: buildSummary(db) });
});

app.patch('/api/rbp/:id/approve', (req, res) => {
  const db = getDb();
  const rbp = db.rbp_accounts.find((r) => r.id === req.params.id);
  if (!rbp) {
    res.status(404).json({ error: 'RBP account not found.' });
    return;
  }
  rbp.approved_by_deputy = true;
  saveDb(db);
  res.json({ item: rbp, summary: buildSummary(db) });
});

app.post('/api/rbp/:id/writeoff', (req, res) => {
  const db = getDb();
  const rbp = db.rbp_accounts.find((r) => r.id === req.params.id);
  if (!rbp) {
    res.status(404).json({ error: 'RBP account not found.' });
    return;
  }
  const project = db.projects_objects.find((p) => p.id === rbp.object_id);
  if (!project) {
    res.status(404).json({ error: 'Linked project not found.' });
    return;
  }
  const { writeoffAmount, nextRemaining } = calculateRbpWriteoff(
    rbp.total_amount,
    rbp.remaining_balance,
    rbp.amortization_method,
    rbp.months_total,
    project.monthly_completed_m2,
    project.total_area_m2
  );
  if (writeoffAmount <= 0) {
    res.status(400).json({ error: 'RBP balance is already fully amortized.' });
    return;
  }
  rbp.amortized_amount += writeoffAmount;
  rbp.remaining_balance = nextRemaining;
  rbp.last_writeoff_amount = writeoffAmount;

  const act = db.reconciliation_acts.find((a) => a.object_id === rbp.object_id);
  if (act) {
    act.debit_rbp += writeoffAmount;
    recalcActForObject(db, rbp.object_id);
  }

  saveDb(db);
  res.json({ item: rbp, writeoffAmount, summary: buildSummary(db) });
});

// ---------- 6. RECONCILIATION ACTS (АКТ СВЕРКИ) ----------

const updateReconciliationSchema = z.object({
  status: z.enum(['DRAFT', 'DEPUTY_VERIFIED', 'SIGNED', 'CONFLICT']),
  comment: z.string().max(400).optional(),
});

app.patch('/api/reconciliation/:id/status', (req, res) => {
  const parsed = updateReconciliationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status payload' });
    return;
  }
  const db = getDb();
  const act = db.reconciliation_acts.find((a) => a.id === req.params.id);
  if (!act) {
    res.status(404).json({ error: 'Reconciliation act not found.' });
    return;
  }
  act.status = parsed.data.status;
  act.deputy_id = 'usr-dp1';
  if (parsed.data.comment !== undefined) {
    act.comment = parsed.data.comment.trim();
  }
  if (parsed.data.status === 'SIGNED') {
    for (const al of db.ai_audit_alerts) {
      if (al.object_id === act.object_id && al.module_origin === 'RECONCILIATION' && !al.is_resolved) {
        al.is_resolved = true;
        al.resolved_by = 'usr-dp1';
        al.resolution_note = 'Акт сверки расман имзоланди.';
      }
    }
  }
  saveDb(db);
  res.json({ item: act, summary: buildSummary(db) });
});

// ---------- 7. AI AUDIT ALERTS ----------

const resolveAlertSchema = z.object({
  note: z.string().max(400).optional(),
  role: z.string().optional(),
});

app.patch('/api/alerts/:id/resolve', (req, res) => {
  const parsed = resolveAlertSchema.safeParse(req.body ?? {});
  const db = getDb();
  const alert = db.ai_audit_alerts.find((a) => a.id === req.params.id);
  if (!alert) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }
  alert.is_resolved = true;
  alert.resolved_by = 'usr-dp1';
  alert.resolution_note =
    parsed.success && parsed.data.note?.trim()
      ? parsed.data.note.trim()
      : 'Масъул томонидан кўриб чиқилди ва ҳал қилинди.';
  saveDb(db);
  res.json({ item: alert, summary: buildSummary(db) });
});

// ---------- 8. AI ANALYST (GEMINI INTERACTIONS API) ----------

const aiAskSchema = z.object({
  question: z.string().min(3).max(1200),
  lang: z.enum(['uz', 'en']).default('uz'),
});

app.post('/api/ai/ask', async (req, res) => {
  const parsed = aiAskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid question (3-1200 chars).' });
    return;
  }
  try {
    const db = getDb();
    const summary = buildSummary(db);
    const answer = await askFinancialAnalyst(
      parsed.data.question,
      db,
      summary,
      parsed.data.lang as Lang
    );
    res.json({ answer });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI analysis failed.';
    res.status(503).json({ error: message });
  }
});

app.post('/api/ai/brief', async (req, res) => {
  const lang: Lang = req.body?.lang === 'en' ? 'en' : 'uz';
  try {
    const db = getDb();
    const summary = buildSummary(db);
    const brief = await generateExecutiveBrief(db, summary, lang);
    res.json({ brief });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI brief generation failed.';
    res.status(503).json({ error: message });
  }
});

// ---------- 9. 1C ACCOUNTING CSV EXPORT ----------

app.get('/api/export/1c-csv', (_req, res) => {
  const db = getDb();
  const headers = [
    'ObjectCode',
    'ObjectName',
    'PeriodEnd',
    'Debit_FOT_UZS',
    'Debit_Food_UZS',
    'Debit_Transport_UZS',
    'Debit_Materials_UZS',
    'Debit_RBP_9720_UZS',
    'Total_Debit_UZS',
    'Credit_KS2_UZS',
    'Closing_Saldo_UZS',
    'ThreeWayMatch_Pct',
    'Status',
  ];
  const rows = db.reconciliation_acts.map((act) => {
    const proj = db.projects_objects.find((p) => p.id === act.object_id);
    return [
      proj?.code ?? act.object_id,
      proj?.name ?? act.object_id,
      act.period_end,
      act.debit_fot,
      act.debit_food,
      act.debit_transport,
      act.debit_materials,
      act.debit_rbp,
      act.total_debit,
      act.total_credit,
      act.closing_saldo,
      act.three_way_match_rate,
      act.status,
    ]
      .map(csvCell)
      .join(',');
  });
  const csv = [headers.join(','), ...rows].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="discover_invest_1c_export.csv"');
  res.send(`\uFEFF${csv}`);
});

// ---------- VITE DEV / STATIC PROD MOUNT ----------

async function startServer() {
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Discover Invest Finishing AI ERP listening on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Server failed to start:', err);
    process.exit(1);
  });
}

export default app;
