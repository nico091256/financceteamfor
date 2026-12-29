import React, { useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import type { ErpDatabase, Lang, ShiftType } from '../types/erp';
import { safeJson } from '../utils/api';
import { calculateFotTotal, formatUZS } from '../utils/erpRules';
import { labelStatus, t } from '../utils/i18n';
import { StatusText } from './StatusText';

interface ParsedExcelRow {
  object_query: string;
  matched_object_name: string | null;
  brigadir_name: string;
  date: string;
  shift_type: ShiftType;
  hours_per_worker: number;
  avg_hourly_rate: number;
  bonus_fund: number;
  total_workers_reported: number;
  verified_workers: number | null;
  note?: string;
}

function normalizeExcelDate(
  raw: unknown,
  parseDateCode: (v: number) => { y: number; m: number; d: number } | null
): string {
  if (typeof raw === 'number' && raw > 20000) {
    const parsed = parseDateCode(raw);
    if (parsed) {
      const m = String(parsed.m).padStart(2, '0');
      const d = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${m}-${d}`;
    }
  }
  const s = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return new Date().toISOString().slice(0, 10);
}

function normalizeShift(raw: unknown): ShiftType {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s.includes('NIGHT') || s.includes('ТУН')) return 'NIGHT';
  if (s.includes('HOLIDAY') || s.includes('БАЙРАМ')) return 'HOLIDAY';
  if (s.includes('OVER') || s.includes('ҚЎШИМЧА')) return 'OVERTIME';
  return 'DAY';
}

function pickField(obj: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(obj);
  for (const cand of candidates) {
    const found = keys.find((k) => k.toLowerCase().includes(cand.toLowerCase()));
    if (found !== undefined && obj[found] !== undefined && obj[found] !== '') {
      return obj[found];
    }
  }
  return undefined;
}

interface TimesheetsViewProps {
  db: ErpDatabase;
  selectedObjectId: string;
  lang: Lang;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function TimesheetsView({
  db,
  selectedObjectId,
  lang,
  onRefresh,
  onError,
}: TimesheetsViewProps) {
  const defaultObj =
    selectedObjectId !== 'ALL' ? selectedObjectId : db.projects_objects[0]?.id ?? 'obj-tc7';

  const [objectId, setObjectId] = useState(defaultObj);
  const [brigadirName, setBrigadirName] = useState('Шерзод Каримов');
  const [date, setDate] = useState('2026-12-26');
  const [shiftType, setShiftType] = useState<ShiftType>('DAY');
  const [workersReported, setWorkersReported] = useState('40');
  const [hours, setHours] = useState('8');
  const [hourlyRate, setHourlyRate] = useState('31000');
  const [bonusFund, setBonusFund] = useState('500000');
  const [submitting, setSubmitting] = useState(false);

  const [verifiedInputs, setVerifiedInputs] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [excelRows, setExcelRows] = useState<ParsedExcelRow[]>([]);
  const [excelFileName, setExcelFileName] = useState<string | null>(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  async function handleDownloadTemplate() {
    const XLSX = await import('xlsx');
    const sampleObjects = db.projects_objects.slice(0, 3);
    const today = new Date().toISOString().slice(0, 10);
    const templateRows = (sampleObjects.length > 0 ? sampleObjects : [{ name: '21 сонли мехрибонлик уйи' }]).map(
      (p, idx) => ({
        'Объект': p.name,
        'Бригадир': idx === 0 ? 'Шерзод Каримов' : 'Бахтиёр Йўлдошев',
        'Сана': today,
        'Смена': 'DAY',
        'Ишчилар (киритилган)': 40 + idx * 5,
        'HR тасдиқлаган': 38 + idx * 5,
        'Соат': 8,
        'Ставка (UZS/с)': 31000,
        'Премия (UZS)': 0,
        'Изоҳ': 'HR кунлик табель',
      })
    );
    const ws = XLSX.utils.json_to_sheet(templateRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tabel');
    XLSX.writeFile(wb, `discover_invest_hr_tabel_${today}.xlsx`);
  }

  async function handleExcelFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNotice(null);
    setExcelFileName(file.name);
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) throw new Error('Excel файли бўш.');
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
        defval: '',
      });
      const parsed: ParsedExcelRow[] = rawRows
        .map((r): ParsedExcelRow | null => {
          const objRaw = String(
            pickField(r, ['объект', 'obyekt', 'object', 'направление', 'проект']) ?? ''
          ).trim();
          if (!objRaw) return null;
          const q = objRaw.toLowerCase();
          const match = db.projects_objects.find(
            (p) =>
              p.id.toLowerCase() === q ||
              p.code.toLowerCase() === q ||
              p.name.trim().toLowerCase() === q ||
              p.name.trim().toLowerCase().includes(q)
          );
          const reported = Number(
            pickField(r, ['киритилган', 'ишчилар', 'reported', 'workers', 'рабочих']) ?? 0
          );
          const verifiedRaw = pickField(r, ['тасдиқ', 'tasdiq', 'hr', 'verified', 'факт']);
          const verified =
            verifiedRaw !== undefined && verifiedRaw !== '' && !Number.isNaN(Number(verifiedRaw))
              ? Math.max(0, Math.round(Number(verifiedRaw)))
              : null;
          return {
            object_query: objRaw,
            matched_object_name: match?.name ?? null,
            brigadir_name:
              String(pickField(r, ['бригадир', 'brigadir', 'мастер', 'масъул']) ?? 'HR Excel Import').trim() ||
              'HR Excel Import',
            date: normalizeExcelDate(pickField(r, ['сана', 'дата', 'sana', 'date']), XLSX.SSF.parse_date_code),
            shift_type: normalizeShift(pickField(r, ['смена', 'smena', 'shift'])),
            hours_per_worker: Math.max(1, Number(pickField(r, ['соат', 'часы', 'soat', 'hours']) ?? 8) || 8),
            avg_hourly_rate: Math.max(
              5000,
              Number(pickField(r, ['ставка', 'stavka', 'rate']) ?? 31000) || 31000
            ),
            bonus_fund: Math.max(0, Number(pickField(r, ['премия', 'bonus']) ?? 0) || 0),
            total_workers_reported: Math.max(1, Math.round(reported || verified || 1)),
            verified_workers: verified,
            note: String(pickField(r, ['изоҳ', 'izoh', 'note', 'коммент']) ?? '').trim() || undefined,
          };
        })
        .filter((x): x is ParsedExcelRow => x !== null);

      if (parsed.length === 0) {
        throw new Error('Excel жадвалида «Объект» устуни топилмади ёки сатрлар бўш.');
      }
      setExcelRows(parsed);
    } catch (err) {
      setExcelRows([]);
      onError(err instanceof Error ? err.message : 'Excel ўқишда хатолик.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleConfirmExcelImport() {
    if (excelRows.length === 0) return;
    setImportingExcel(true);
    setImportNotice(null);
    try {
      const res = await fetch('/api/timesheets/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: excelRows.map((r) => ({
            object_query: r.object_query,
            brigadir_name: r.brigadir_name,
            date: r.date,
            shift_type: r.shift_type,
            hours_per_worker: r.hours_per_worker,
            avg_hourly_rate: r.avg_hourly_rate,
            bonus_fund: r.bonus_fund,
            total_workers_reported: r.total_workers_reported,
            verified_workers: r.verified_workers,
            note: r.note,
          })),
        }),
      });
      const data = await safeJson<{
        imported_count?: number;
        unmatched_count?: number;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Excel import failed.');
      }
      setImportNotice(
        `${data.imported_count ?? 0} ${t('та табель юкланди', 'timesheets imported', lang)}${
          data.unmatched_count ? ` (${data.unmatched_count} ${t('та топилмади', 'unmatched', lang)})` : ''
        }`
      );
      setExcelRows([]);
      setExcelFileName(null);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Excel import failed.');
    } finally {
      setImportingExcel(false);
    }
  }

  const rows =
    selectedObjectId === 'ALL'
      ? db.timesheets
      : db.timesheets.filter((item) => item.object_id === selectedObjectId);

  const estimatedFot = calculateFotTotal(
    Number(workersReported) || 0,
    Number(hours) || 0,
    Number(hourlyRate) || 0,
    Number(bonusFund) || 0
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/timesheets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          object_id: objectId,
          brigadir_name: brigadirName,
          date,
          shift_type: shiftType,
          hours_per_worker: Number(hours),
          avg_hourly_rate: Number(hourlyRate),
          bonus_fund: Number(bonusFund) || 0,
          total_workers_reported: Number(workersReported),
        }),
      });
      if (!res.ok) {
        const err = await safeJson<{ error?: string }>(res);
        throw new Error(err.error || 'Failed to submit timesheet.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Timesheet submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(id: string, fallbackWorkers: number, action: 'APPROVE' | 'REJECT') {
    setProcessingId(id);
    try {
      const val =
        verifiedInputs[id] !== undefined ? Number(verifiedInputs[id]) : fallbackWorkers;
      const res = await fetch(`/api/timesheets/${id}/verify`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          verified_workers: Math.max(0, Math.round(val)),
          action,
        }),
      });
      if (!res.ok) {
        const err = await safeJson<{ error?: string }>(res);
        throw new Error(err.error || 'Verification failed.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* HR Excel (.xlsx) Bulk Import */}
      <section className="bg-white border border-[#E2E6EC] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              {t('HR дан олинган Excel (.xlsx) табелни юклаш', 'Import HR Timesheet from Excel (.xlsx)', lang)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t(
                'Устунлар: Объект, Бригадир, Сана, Смена, Ишчилар (киритилган), HR тасдиқлаган, Соат, Ставка, Премия.',
                'Columns: Object, Brigadir, Date, Shift, Workers, HR Verified, Hours, Rate, Bonus.',
                lang
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#E2E6EC] text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t('Намуна (.xlsx)', 'Template (.xlsx)', lang)}
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] cursor-pointer whitespace-nowrap">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {t('Excel (.xlsx) танлаш', 'Choose Excel (.xlsx)', lang)}
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleExcelFileChange}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {importNotice && (
          <div className="mt-3 px-3 py-2 text-xs bg-emerald-50 border border-emerald-200 text-emerald-800">
            {importNotice}
          </div>
        )}

        {excelRows.length > 0 && (
          <div className="mt-4 border border-[#E2E6EC]">
            <div className="px-4 py-2.5 bg-[#F6F7F9] border-b border-[#E2E6EC] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-800">
                {excelFileName} — {excelRows.length} {t('та сатр ўқилди', 'rows parsed', lang)}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setExcelRows([]);
                    setExcelFileName(null);
                  }}
                  className="px-2.5 py-1 text-xs border border-[#E2E6EC] bg-white text-slate-600 hover:text-slate-900"
                >
                  {t('Бекор қилиш', 'Cancel', lang)}
                </button>
                <button
                  type="button"
                  disabled={importingExcel}
                  onClick={handleConfirmExcelImport}
                  className="px-3 py-1 text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {importingExcel
                    ? t('Юкланмоқда...', 'Importing...', lang)
                    : t('Тизимга юклаш', 'Import to ERP', lang)}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto max-h-56">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E6EC] text-slate-500">
                    <th className="py-2 px-3">{t('Excel Объект', 'Excel Object', lang)}</th>
                    <th className="py-2 px-3">{t('Тизимдаги мослик', 'Matched Project', lang)}</th>
                    <th className="py-2 px-3">{t('Сана', 'Date', lang)}</th>
                    <th className="py-2 px-3 text-right">{t('Киритилди', 'Reported', lang)}</th>
                    <th className="py-2 px-3 text-right">{t('HR тасдиқ', 'HR Verified', lang)}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {excelRows.slice(0, 30).map((r, i) => (
                    <tr key={i}>
                      <td className="py-1.5 px-3 text-slate-800">{r.object_query}</td>
                      <td className="py-1.5 px-3">
                        {r.matched_object_name ? (
                          <span className="text-emerald-700 font-medium">{r.matched_object_name}</span>
                        ) : (
                          <span className="text-red-600">{t('Топилмади', 'Not found', lang)}</span>
                        )}
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-600">{r.date}</td>
                      <td className="py-1.5 px-3 text-right font-mono">{r.total_workers_reported}</td>
                      <td className="py-1.5 px-3 text-right font-mono">{r.verified_workers ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Submission Form */}
      <section className="bg-white border border-[#E2E6EC] p-5">
        <div className="mb-4">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('Кунлик электрон табель киритиш (Бригадир -> 09:00 гача)', 'Daily Electronic Timesheet Input (Foreman)', lang)}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('Формула: FOT = SUM(Ишланган соат × Ставка) + Премия. HR соат 11:00 гача биометрия орқали тасдиқлайди.', 'Formula: FOT = SUM(Hours × Hourly Rate) + Bonus. Verified by HR via PINFL/biometrics.', lang)}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-4 lg:grid-cols-8 gap-3 items-end">
          <div className="lg:col-span-2">
            <label htmlFor="ts-obj" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Объект', 'Project', lang)}
            </label>
            <select
              id="ts-obj"
              value={objectId}
              onChange={(e) => setObjectId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white text-slate-900"
            >
              {db.projects_objects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="ts-br" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Бригадир', 'Foreman', lang)}
            </label>
            <input
              id="ts-br"
              value={brigadirName}
              onChange={(e) => setBrigadirName(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white text-slate-900"
            />
          </div>
          <div>
            <label htmlFor="ts-shift" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Смена', 'Shift', lang)}
            </label>
            <select
              id="ts-shift"
              value={shiftType}
              onChange={(e) => setShiftType(e.target.value as ShiftType)}
              className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white text-slate-900"
            >
              <option value="DAY">{labelStatus('DAY', lang)}</option>
              <option value="NIGHT">{labelStatus('NIGHT', lang)}</option>
              <option value="HOLIDAY">{labelStatus('HOLIDAY', lang)}</option>
              <option value="OVERTIME">{labelStatus('OVERTIME', lang)}</option>
            </select>
          </div>
          <div>
            <label htmlFor="ts-workers" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Ишчилар', 'Workers', lang)}
            </label>
            <input
              id="ts-workers"
              type="number"
              min={1}
              max={500}
              value={workersReported}
              onChange={(e) => setWorkersReported(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#E2E6EC] bg-white text-slate-900"
            />
          </div>
          <div>
            <label htmlFor="ts-hours" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Соат', 'Hours', lang)}
            </label>
            <input
              id="ts-hours"
              type="number"
              min={1}
              max={16}
              step="0.5"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#E2E6EC] bg-white text-slate-900"
            />
          </div>
          <div>
            <label htmlFor="ts-rate" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Ставка (UZS/с)', 'Rate (UZS/h)', lang)}
            </label>
            <input
              id="ts-rate"
              type="number"
              min={5000}
              step={1000}
              value={hourlyRate}
              onChange={(e) => setHourlyRate(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#E2E6EC] bg-white text-slate-900"
            />
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="ts-date" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Сана', 'Date', lang)}
            </label>
            <input
              id="ts-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6EC] bg-white text-slate-900"
            />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="ts-bonus" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Премия фонди (UZS)', 'Bonus Fund (UZS)', lang)}
            </label>
            <input
              id="ts-bonus"
              type="number"
              min={0}
              step={50000}
              value={bonusFund}
              onChange={(e) => setBonusFund(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#E2E6EC] bg-white text-slate-900"
            />
          </div>
          <div className="lg:col-span-2 text-xs text-slate-600 py-2">
            {t('Ҳисобланган ФОТ', 'Projected FOT', lang)}:{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {formatUZS(estimatedFot)} UZS
            </span>
          </div>
          <div className="lg:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full lg:w-auto px-4 py-2 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {submitting
                ? t('Юборилмоқда...', 'Submitting...', lang)
                : t('Табель юбориш', 'Submit Timesheet', lang)}
            </button>
          </div>
        </form>
      </section>

      {/* Timesheets Table */}
      <section className="bg-white border border-[#E2E6EC]">
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('Электрон табеллар ва HR назорати', 'Timesheets & HR Verification Ledger', lang)}
          </h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {rows.length} {t('та ёзув', 'records', lang)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">{t('Объект / Бригадир', 'Project / Foreman', lang)}</th>
                <th className="py-2.5 px-3">{t('Сана / Смена', 'Date / Shift', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Киритилган', 'Reported', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('HR тасдиғи', 'HR Verified', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('ФОТ (UZS)', 'FOT (UZS)', lang)}</th>
                <th className="py-2.5 px-3">{t('Ҳолат', 'Status', lang)}</th>
                <th className="py-2.5 px-4 text-right">{t('Амал', 'Action', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-xs">
              {rows.map((ts) => {
                const proj = db.projects_objects.find((p) => p.id === ts.object_id);
                const effWorkers = ts.total_workers_verified ?? ts.total_workers_reported;
                const fot = calculateFotTotal(
                  effWorkers,
                  ts.hours_per_worker,
                  ts.avg_hourly_rate,
                  ts.bonus_fund
                );
                const diff =
                  ts.total_workers_verified !== null
                    ? ts.total_workers_reported - ts.total_workers_verified
                    : 0;
                const currentInput =
                  verifiedInputs[ts.id] ?? String(ts.total_workers_reported);

                return (
                  <tr key={ts.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{proj?.name ?? ts.object_id}</div>
                      <div className="text-[11px] text-slate-500">{ts.brigadir_name}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono text-slate-800">{ts.date}</div>
                      <div className="text-[11px] text-slate-500">
                        {labelStatus(ts.shift_type, lang)} · {ts.hours_per_worker}h
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {ts.total_workers_reported}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {ts.status === 'SUBMITTED' ? (
                        <input
                          type="number"
                          aria-label={`${t('Тасдиқланган ишчилар сони', 'Verified workers', lang)} ${ts.id}`}
                          min={0}
                          max={ts.total_workers_reported}
                          value={currentInput}
                          onChange={(e) =>
                            setVerifiedInputs((prev) => ({ ...prev, [ts.id]: e.target.value }))
                          }
                          className="w-16 px-2 py-1 text-right font-mono text-xs border border-[#E2E6EC] bg-white"
                        />
                      ) : (
                        <span className={diff > 0 ? 'text-red-700 font-medium' : 'text-slate-900'}>
                          {ts.total_workers_verified ?? '—'}
                          {diff > 0 && ` (-${diff})`}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatUZS(fot)}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusText status={ts.status} lang={lang} />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {ts.status === 'SUBMITTED' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={processingId === ts.id}
                            onClick={() =>
                              handleVerify(ts.id, ts.total_workers_reported, 'APPROVE')
                            }
                            className="px-2.5 py-1 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
                          >
                            {t('HR тасдиқлаш', 'HR Approve', lang)}
                          </button>
                          <button
                            type="button"
                            disabled={processingId === ts.id}
                            onClick={() => handleVerify(ts.id, 0, 'REJECT')}
                            className="px-2 py-1 text-xs font-medium border border-[#E2E6EC] text-slate-700 hover:bg-slate-100 whitespace-nowrap disabled:opacity-50"
                          >
                            {t('Рад', 'Reject', lang)}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {ts.note ? ts.note.slice(0, 28) : '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
