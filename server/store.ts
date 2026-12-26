import fs from 'node:fs';
import path from 'node:path';
import type { ErpDatabase, ErpSummary } from '../src/types/erp';
import {
  calculateFotTotal,
  detectRobustZScoreOutliers,
} from '../src/utils/erpRules';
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

export function getDb(): ErpDatabase {
  if (memoryDb) return memoryDb;
  ensureDir();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      memoryDb = JSON.parse(raw) as ErpDatabase;
      return memoryDb;
    } catch {
      // Fallback to fresh seed if store file is corrupt
    }
  }
  if (IS_VERCEL && fs.existsSync(BUNDLED_STORE_PATH)) {
    try {
      const raw = fs.readFileSync(BUNDLED_STORE_PATH, 'utf-8');
      memoryDb = JSON.parse(raw) as ErpDatabase;
      saveDb(memoryDb);
      return memoryDb;
    } catch {
      // Fallback to fresh seed if bundled store file is corrupt
    }
  }
  memoryDb = createSeedDatabase();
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
  const fresh = createSeedDatabase();
  saveDb(fresh);
  return fresh;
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
