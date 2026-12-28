import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ErpDatabase } from '../src/types/erp';
import { ensurePgSchema, getPool, hasDatabaseUrl } from './db';

const execFileAsync = promisify(execFile);

export type OneCSyncTarget = 'ALL' | 'FOT' | 'M29' | 'RBP' | 'RECONCILIATION';

export interface OneCSyncLog {
  id: string;
  target: OneCSyncTarget | 'INBOUND_KS2';
  direction: 'OUTBOUND' | 'INBOUND';
  records_count: number;
  status: 'SUCCESS' | 'SIMULATED' | 'FAILED';
  response_code: number | null;
  message: string;
  payload_preview?: unknown;
  created_at: string;
}

const memorySyncLogs: OneCSyncLog[] = [];

export function getOneCConfigStatus() {
  const comConfigured = Boolean(
    process.env.ONEC_USER?.trim() && process.env.ONEC_PASSWORD
  );
  return {
    configured: Boolean(process.env.ONEC_BASE_URL?.trim()) || comConfigured,
    comConfigured,
    connectString: process.env.ONEC_CONNECT_STRING?.trim() || 'Srvr="HW-1";Ref="USO24";',
    baseUrl: process.env.ONEC_BASE_URL?.trim()
      ? 'http-rest'
      : comConfigured
        ? 'com-connector-readonly'
        : 'simulation-mode',
    webhookSecretSet: Boolean(process.env.ONEC_WEBHOOK_SECRET?.trim()),
    databaseMode: hasDatabaseUrl() ? 'postgresql' : 'json-memory',
  };
}

export async function runOneCComQuery(
  action: 'health' | 'warehouses' | 'counterparties' | 'stock' | 'pull',
  options?: { search?: string; warehouse?: string }
): Promise<Record<string, unknown>> {
  const pythonExe = path.resolve(process.cwd(), '.venv', 'Scripts', 'python.exe');
  const scriptPath = path.resolve(process.cwd(), 'server', 'onec_com_bridge.py');
  if (!fs.existsSync(pythonExe)) {
    return { ok: false, error: 'Python venv (.venv\\Scripts\\python.exe) not found.' };
  }

  const args = [scriptPath, action];
  if (action === 'counterparties' && options?.search) {
    args.push('--search', options.search);
  }
  if (action === 'stock' && options?.warehouse) {
    args.push('--warehouse', options.warehouse);
  }

  try {
    const { stdout } = await execFileAsync(pythonExe, args, {
      timeout: 30_000,
      windowsHide: true,
    });
    return JSON.parse(stdout) as Record<string, unknown>;
  } catch (err: unknown) {
    const stdout = (err as { stdout?: string })?.stdout;
    if (stdout) {
      try {
        return JSON.parse(stdout) as Record<string, unknown>;
      } catch {
        // ignore parse error
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : '1C COM bridge execution failed.',
    };
  }
}

export function getUso24Snapshot(): Record<string, unknown> | null {
  const snapshotPath = path.resolve(process.cwd(), 'data', 'uso24_snapshot.json');
  if (!fs.existsSync(snapshotPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(snapshotPath, 'utf-8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function buildOneCPayload(db: ErpDatabase, target: OneCSyncTarget) {
  const payload: Record<string, unknown> = {
    source: 'DISCOVER_INVEST_FINISHING_ERP',
    generated_at: new Date().toISOString(),
    target,
  };
  let count = 0;

  if (target === 'ALL' || target === 'FOT') {
    const approvedTs = db.timesheets.filter((t) => t.status === 'HR_APPROVED');
    payload.zup_timesheets = approvedTs.map((t) => ({
      doc_id: t.id,
      object_id: t.object_id,
      date: t.date,
      shift_type: t.shift_type,
      verified_workers: t.total_workers_verified ?? 0,
      hours_per_worker: t.hours_per_worker,
      avg_hourly_rate_uzs: t.avg_hourly_rate,
      bonus_fund_uzs: t.bonus_fund,
    }));
    count += approvedTs.length;
  }

  if (target === 'ALL' || target === 'M29') {
    const mats = db.material_requests.filter(
      (m) => m.status === 'APPROVED' || m.status === 'DISPATCHED'
    );
    payload.m29_writeoffs = mats.map((m) => {
      const qty = m.approved_quantity ?? m.requested_quantity;
      return {
        doc_id: m.id,
        object_id: m.object_id,
        material_sku: m.material_sku,
        material_name: m.material_name,
        unit: m.unit,
        qty,
        total_cost_uzs: Math.round(qty * m.unit_price),
        status: m.status,
      };
    });
    count += mats.length;
  }

  if (target === 'ALL' || target === 'RBP') {
    payload.rbp_9720_accounts = db.rbp_accounts.map((r) => ({
      account_id: r.id,
      account_code: r.account_code,
      object_id: r.object_id,
      expense_name: r.expense_name,
      method: r.amortization_method,
      amortized_to_date_uzs: r.amortized_amount,
      remaining_balance_uzs: r.remaining_balance,
    }));
    count += db.rbp_accounts.length;
  }

  if (target === 'ALL' || target === 'RECONCILIATION') {
    payload.reconciliation_acts = db.reconciliation_acts.map((a) => ({
      act_id: a.id,
      object_id: a.object_id,
      period_end: a.period_end,
      debit_fot: a.debit_fot,
      debit_food: a.debit_food,
      debit_transport: a.debit_transport,
      debit_materials: a.debit_materials,
      debit_rbp: a.debit_rbp,
      total_debit: a.total_debit,
      total_credit_ks2: a.total_credit,
      closing_saldo: a.closing_saldo,
      status: a.status,
    }));
    count += db.reconciliation_acts.length;
  }

  return { payload, count };
}

async function saveSyncLog(log: OneCSyncLog): Promise<void> {
  if (!hasDatabaseUrl()) {
    memorySyncLogs.unshift(log);
    if (memorySyncLogs.length > 50) memorySyncLogs.pop();
    return;
  }
  await ensurePgSchema();
  await getPool().query(
    `INSERT INTO onec_sync_logs
      (id, target, direction, records_count, status, response_code, message, payload_preview, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
    [
      log.id,
      log.target,
      log.direction,
      log.records_count,
      log.status,
      log.response_code,
      log.message,
      JSON.stringify(log.payload_preview ?? null),
      log.created_at,
    ]
  );
}

export async function getOneCSyncLogs(limit = 20): Promise<OneCSyncLog[]> {
  if (!hasDatabaseUrl()) {
    return memorySyncLogs.slice(0, limit);
  }
  await ensurePgSchema();
  const res = await getPool().query<OneCSyncLog>(
    `SELECT id, target, direction, records_count, status, response_code, message, payload_preview, created_at::text
     FROM onec_sync_logs ORDER BY created_at DESC LIMIT $1`,
    [limit]
  );
  return res.rows;
}

export async function syncToOneC(
  db: ErpDatabase,
  target: OneCSyncTarget
): Promise<OneCSyncLog> {
  const { payload, count } = buildOneCPayload(db, target);
  const logId = `1c-${crypto.randomBytes(4).toString('hex')}`;
  const baseUrl = process.env.ONEC_BASE_URL?.trim().replace(/\/+$/, '');
  const now = new Date().toISOString();

  if (!baseUrl) {
    const simulated: OneCSyncLog = {
      id: logId,
      target,
      direction: 'OUTBOUND',
      records_count: count,
      status: 'SIMULATED',
      response_code: 200,
      message: `Dry-run payload prepared (${count} records). Set ONEC_BASE_URL to push live to 1C:ERP / 1C:Бухгалтерия.`,
      payload_preview: payload,
      created_at: now,
    };
    await saveSyncLog(simulated);
    return simulated;
  }

  const user = process.env.ONEC_USERNAME?.trim() || '';
  const pass = process.env.ONEC_PASSWORD?.trim() || '';
  const authToken = Buffer.from(`${user}:${pass}`).toString('base64');

  try {
    const response = await fetch(`${baseUrl}/hs/discover_erp/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(user || pass ? { Authorization: `Basic ${authToken}` } : {}),
      },
      body: JSON.stringify(payload),
    });

    const bodyText = await response.text();
    const log: OneCSyncLog = {
      id: logId,
      target,
      direction: 'OUTBOUND',
      records_count: count,
      status: response.ok ? 'SUCCESS' : 'FAILED',
      response_code: response.status,
      message: response.ok
        ? `1C REST sync succeeded (${count} records).`
        : `1C REST error HTTP ${response.status}: ${bodyText.slice(0, 200)}`,
      payload_preview: payload,
      created_at: now,
    };
    await saveSyncLog(log);
    return log;
  } catch (err) {
    const log: OneCSyncLog = {
      id: logId,
      target,
      direction: 'OUTBOUND',
      records_count: count,
      status: 'FAILED',
      response_code: null,
      message: err instanceof Error ? err.message : '1C connection failed.',
      payload_preview: payload,
      created_at: now,
    };
    await saveSyncLog(log);
    return log;
  }
}

export async function recordInboundWebhookLog(
  recordsCount: number,
  message: string,
  payloadPreview: unknown
): Promise<void> {
  await saveSyncLog({
    id: `1c-in-${crypto.randomBytes(4).toString('hex')}`,
    target: 'INBOUND_KS2',
    direction: 'INBOUND',
    records_count: recordsCount,
    status: 'SUCCESS',
    response_code: 200,
    message,
    payload_preview: payloadPreview,
    created_at: new Date().toISOString(),
  });
}
