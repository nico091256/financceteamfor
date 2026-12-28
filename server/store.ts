import fs from 'node:fs';
import path from 'node:path';
import type { ErpDatabase, ErpSummary } from '../src/types/erp';
import {
  calculateFotTotal,
  detectRobustZScoreOutliers,
} from '../src/utils/erpRules';
import { ensurePgSchema, getPool, hasDatabaseUrl, withPgTransaction } from './db';
import { createSeedDatabase } from './seedData';

const BUNDLED_DATA_DIR = path.resolve(process.cwd(), 'data');
const BUNDLED_STORE_PATH = path.resolve(BUNDLED_DATA_DIR, 'erp_store.json');
const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL ? path.resolve('/tmp', 'erp-data') : BUNDLED_DATA_DIR;
const STORE_PATH = path.resolve(DATA_DIR, 'erp_store.json');

let memoryDb: ErpDatabase | null = null;

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

const USO24_SNAPSHOT_PATH = path.resolve(BUNDLED_DATA_DIR, 'uso24_snapshot.json');

interface Uso24RawObject {
  Наименование: string;
  Группа?: string | null;
}

function applyUso24Objects(db: ErpDatabase): ErpDatabase {
  if (!fs.existsSync(USO24_SNAPSHOT_PATH)) return db;
  try {
    const raw = JSON.parse(fs.readFileSync(USO24_SNAPSHOT_PATH, 'utf-8')) as {
      construction_objects?: Uso24RawObject[];
    };
    const list = (raw.construction_objects ?? []).filter((o) => {
      const name = (o.Наименование || '').trim();
      const grp = (o.Группа || '').trim();
      if (!name || name.startsWith('.')) return false;
      if (grp === 'Завершенные' || grp === 'ORG_Внутренние организации') return false;
      return true;
    });
    if (list.length === 0) return db;

    const alreadyUso24 = db.projects_objects.some((p) => p.id.startsWith('uso24-'));
    if (alreadyUso24) {
      const nsoTarget = db.projects_objects[3]?.id;
      if (nsoTarget) {
        const fixNso = (id: string) => (id === 'obj-nso' ? nsoTarget : id);
        db.timesheets.forEach((t) => { t.object_id = fixNso(t.object_id); });
        db.food_orders.forEach((f) => { f.object_id = fixNso(f.object_id); });
        db.transport_orders.forEach((tr) => { tr.object_id = fixNso(tr.object_id); });
        db.material_requests.forEach((m) => { m.object_id = fixNso(m.object_id); });
        db.rbp_accounts.forEach((r) => { r.object_id = fixNso(r.object_id); });
        db.reconciliation_acts.forEach((a) => { a.object_id = fixNso(a.object_id); });
        db.ai_audit_alerts.forEach((al) => { al.object_id = fixNso(al.object_id); });
        db.workers.forEach((w) => { w.object_id = fixNso(w.object_id); });
      }
      return db;
    }

    const demoIds = ['obj-tc7', 'obj-blv', 'obj-grd', 'obj-nso', 'obj-mgc'];
    const usoProjects = list.map((o, idx) => {
      const demoSource = idx < 5 ? db.projects_objects[idx] : undefined;
      return {
        id: `uso24-${idx + 1}`,
        name: o.Наименование.trim(),
        code: `USO-${String(idx + 1).padStart(3, '0')}`,
        district: (o.Группа || 'USO24').replace(/^[A-Z]+_/, ''),
        total_area_m2: demoSource?.total_area_m2 ?? 0,
        completed_area_m2: demoSource?.completed_area_m2 ?? 0,
        monthly_completed_m2: demoSource?.monthly_completed_m2 ?? 0,
        budget_allocated: demoSource?.budget_allocated ?? 0,
        ks2_accepted_total: demoSource?.ks2_accepted_total ?? 0,
        status: 'ACTIVE' as const,
        created_at: new Date().toISOString(),
      };
    });

    const idMap = new Map<string, string>();
    demoIds.forEach((oldId, idx) => {
      if (usoProjects[idx]) idMap.set(oldId, usoProjects[idx].id);
    });
    const remap = (id: string) => idMap.get(id) ?? id;

    db.projects_objects = usoProjects;
    db.timesheets.forEach((t) => { t.object_id = remap(t.object_id); });
    db.food_orders.forEach((f) => { f.object_id = remap(f.object_id); });
    db.transport_orders.forEach((tr) => { tr.object_id = remap(tr.object_id); });
    db.material_requests.forEach((m) => { m.object_id = remap(m.object_id); });
    db.rbp_accounts.forEach((r) => { r.object_id = remap(r.object_id); });
    db.reconciliation_acts.forEach((a) => { a.object_id = remap(a.object_id); });
    db.ai_audit_alerts.forEach((al) => { al.object_id = remap(al.object_id); });
    db.workers.forEach((w) => { w.object_id = remap(w.object_id); });
    return db;
  } catch {
    return db;
  }
}

export function getDb(): ErpDatabase {
  if (memoryDb) return memoryDb;
  ensureDir();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      memoryDb = applyUso24Objects(JSON.parse(raw) as ErpDatabase);
      return memoryDb;
    } catch {
      // Fallback to fresh seed if store file is corrupt
    }
  }
  if (IS_VERCEL && fs.existsSync(BUNDLED_STORE_PATH)) {
    try {
      const raw = fs.readFileSync(BUNDLED_STORE_PATH, 'utf-8');
      memoryDb = applyUso24Objects(JSON.parse(raw) as ErpDatabase);
      saveDb(memoryDb);
      return memoryDb;
    } catch {
      // Fallback to fresh seed if bundled store file is corrupt
    }
  }
  memoryDb = applyUso24Objects(createSeedDatabase());
  saveDb(memoryDb);
  return memoryDb;
}

export function saveDb(db: ErpDatabase): void {
  ensureDir();
  memoryDb = db;
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function resetDb(): ErpDatabase {
  const fresh = applyUso24Objects(createSeedDatabase());
  saveDb(fresh);
  return fresh;
}

export async function getDbAsync(): Promise<ErpDatabase> {
  if (!hasDatabaseUrl()) {
    return getDb();
  }
  await ensurePgSchema();
  const res = await getPool().query<{ payload: ErpDatabase }>(
    'SELECT payload FROM erp_state WHERE id = $1',
    ['main']
  );
  if (res.rows[0]?.payload) {
    memoryDb = res.rows[0].payload;
    return res.rows[0].payload;
  }
  const initial = getDb();
  await getPool().query(
    `INSERT INTO erp_state (id, payload, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO NOTHING`,
    ['main', JSON.stringify(initial)]
  );
  return initial;
}

export async function saveDbAsync(db: ErpDatabase): Promise<void> {
  if (!hasDatabaseUrl()) {
    saveDb(db);
    return;
  }
  await withPgTransaction(async (client) => {
    await client.query(
      `INSERT INTO erp_state (id, payload, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
      ['main', JSON.stringify(db)]
    );
  });
  memoryDb = db;
}

export async function resetDbAsync(): Promise<ErpDatabase> {
  const fresh = applyUso24Objects(createSeedDatabase());
  if (!hasDatabaseUrl()) {
    saveDb(fresh);
    return fresh;
  }
  await withPgTransaction(async (client) => {
    await client.query(
      `INSERT INTO erp_state (id, payload, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
      ['main', JSON.stringify(fresh)]
    );
  });
  memoryDb = fresh;
  return fresh;
}

export async function withErpTransaction<T>(
  mutator: (db: ErpDatabase) => Promise<{ result: T; dirty?: boolean }> | { result: T; dirty?: boolean }
): Promise<T> {
  if (!hasDatabaseUrl()) {
    const db = getDb();
    const { result, dirty = true } = await mutator(db);
    if (dirty) saveDb(db);
    return result;
  }

  return withPgTransaction(async (client) => {
    const existing = await client.query<{ payload: ErpDatabase }>(
      'SELECT payload FROM erp_state WHERE id = $1 FOR UPDATE',
      ['main']
    );
    let db = existing.rows[0]?.payload;
    if (!db) {
      db = getDb();
      await client.query(
        `INSERT INTO erp_state (id, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING`,
        ['main', JSON.stringify(db)]
      );
    }

    const { result, dirty = true } = await mutator(db);
    if (dirty) {
      await client.query(
        `UPDATE erp_state SET payload = $2::jsonb, updated_at = NOW() WHERE id = $1`,
        ['main', JSON.stringify(db)]
      );
      memoryDb = db;
    }
    return result;
  });
}

export function getLatestVerifiedWorkers(db: ErpDatabase, objectId: string): number {
  const approved = db.timesheets
    .filter((ts) => ts.object_id === objectId && ts.status === 'HR_APPROVED' && ts.total_workers_verified !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
  if (approved.length > 0) {
    return approved[0].total_workers_verified ?? 0;
  }
  const latest = db.timesheets
    .filter((ts) => ts.object_id === objectId)
    .sort((a, b) => b.date.localeCompare(a.date));
  return latest[0]?.total_workers_reported ?? 0;
}

export function buildSummary(db: ErpDatabase, objectId?: string): ErpSummary {
  const projects = objectId
    ? db.projects_objects.filter((p) => p.id === objectId)
    : db.projects_objects;
  const projectIds = new Set(projects.map((p) => p.id));

  const acts = db.reconciliation_acts.filter((a) => projectIds.has(a.object_id));
  const rbpList = db.rbp_accounts.filter((r) => projectIds.has(r.object_id));
  const tsList = db.timesheets.filter((t) => projectIds.has(t.object_id));
  const alerts = db.ai_audit_alerts.filter((a) => projectIds.has(a.object_id));

  const total_budget = projects.reduce((s, p) => s + p.budget_allocated, 0);
  const total_fot = acts.reduce((s, a) => s + a.debit_fot, 0);
  const total_food = acts.reduce((s, a) => s + a.debit_food, 0);
  const total_transport = acts.reduce((s, a) => s + a.debit_transport, 0);
  const total_materials = acts.reduce((s, a) => s + a.debit_materials, 0);
  const total_rbp_amortized = acts.reduce((s, a) => s + a.debit_rbp, 0);
  const total_rbp_remaining = rbpList.reduce((s, r) => s + r.remaining_balance, 0);
  const total_spend = acts.reduce((s, a) => s + a.total_debit, 0);
  const total_ks2 = acts.reduce((s, a) => s + a.total_credit, 0);
  const net_saldo = total_spend - total_ks2;

  const workers_reported = tsList.reduce((s, t) => s + t.total_workers_reported, 0);
  const workers_verified = tsList.reduce(
    (s, t) => s + (t.total_workers_verified ?? 0),
    0
  );
  const ghost_workers_blocked = tsList.reduce((s, t) => {
    if (t.status === 'HR_APPROVED' && t.total_workers_verified !== null) {
      return s + Math.max(0, t.total_workers_reported - t.total_workers_verified);
    }
    return s;
  }, 0);

  const unresolved = alerts.filter((a) => !a.is_resolved);
  const resolved = alerts.filter((a) => a.is_resolved);
  const active_risk_sum = unresolved.reduce((s, a) => s + a.financial_risk_sum, 0);
  const resolved_risk_sum = resolved.reduce((s, a) => s + a.financial_risk_sum, 0);

  const totalCompletedArea = projects.reduce((s, p) => s + p.completed_area_m2, 0);
  const avg_cost_per_m2 =
    totalCompletedArea > 0 ? Math.round(total_spend / totalCompletedArea) : 0;

  // Always compute Robust Z-Score outliers across ALL projects for statistical validity
  const costPerM2Series = db.projects_objects.map((p) => {
    const act = db.reconciliation_acts.find((a) => a.object_id === p.id);
    const debit = act?.total_debit ?? 0;
    return {
      object_id: p.id,
      object_name: p.name,
      value: p.completed_area_m2 > 0 ? debit / p.completed_area_m2 : 0,
    };
  });

  const outliers = detectRobustZScoreOutliers(costPerM2Series, 'cost_per_m2', 2.0);

  return {
    total_budget,
    total_fot,
    total_food,
    total_transport,
    total_materials,
    total_rbp_amortized,
    total_rbp_remaining,
    total_spend,
    total_ks2,
    net_saldo,
    workers_reported,
    workers_verified,
    ghost_workers_blocked,
    active_risk_sum,
    resolved_risk_sum,
    unresolved_alerts_count: unresolved.length,
    avg_cost_per_m2,
    outliers,
  };
}

export function recalcActForObject(db: ErpDatabase, objectId: string): void {
  const act = db.reconciliation_acts.find((a) => a.object_id === objectId);
  if (!act) return;
  act.total_debit =
    act.debit_fot +
    act.debit_food +
    act.debit_transport +
    act.debit_materials +
    act.debit_rbp;
  act.closing_saldo = act.total_debit - act.total_credit;
}

export function addDailyFotDelta(
  db: ErpDatabase,
  objectId: string,
  workers: number,
  hours: number,
  rate: number,
  bonus: number
): void {
  const act = db.reconciliation_acts.find((a) => a.object_id === objectId);
  if (!act) return;
  act.debit_fot += calculateFotTotal(workers, hours, rate, bonus);
  recalcActForObject(db, objectId);
}
