import React, { useState } from 'react';
import type { ErpDatabase, Lang, MaterialUnit } from '../types/erp';
import { evaluateMaterialVariance, formatUZS } from '../utils/erpRules';
import { t } from '../utils/i18n';
import { StatusText } from './StatusText';

interface MaterialsViewProps {
  db: ErpDatabase;
  selectedObjectId: string;
  lang: Lang;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

const SKU_CATALOG = [
  { sku: 'DI-MAT-GKL12', name: 'Гипсокартон Knauf 12.5 мм', unit: 'm2' as MaterialUnit, price: 54000, norm: 1000 },
  { sku: 'DI-MAT-SHP25', name: 'Шпатлёвка Knauf Rotband 25 кг', unit: 'qop' as MaterialUnit, price: 68000, norm: 400 },
  { sku: 'DI-MAT-PRK10', name: 'Керамогранит 60×120 (Мат)', unit: 'm2' as MaterialUnit, price: 185000, norm: 500 },
  { sku: 'DI-MAT-PNT15', name: 'Интерьер бўёқ Tikkurila 15 л', unit: 'dona' as MaterialUnit, price: 490000, norm: 90 },
  { sku: 'DI-MAT-KLE25', name: 'Плитка елими Ceresit CM11 25 кг', unit: 'qop' as MaterialUnit, price: 72000, norm: 500 },
];

export function MaterialsView({
  db,
  selectedObjectId,
  lang,
  onRefresh,
  onError,
}: MaterialsViewProps) {
  const defaultObj =
    selectedObjectId !== 'ALL' ? selectedObjectId : db.projects_objects[0]?.id ?? 'obj-tc7';

  const [objectId, setObjectId] = useState(defaultObj);
  const [sku, setSku] = useState(SKU_CATALOG[0].sku);
  const [requestedQty, setRequestedQty] = useState('1200');
  const [normativeLimit, setNormativeLimit] = useState('1000');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const selectedCatalog = SKU_CATALOG.find((s) => s.sku === sku) ?? SKU_CATALOG[0];
  const liveVar = evaluateMaterialVariance(
    Number(requestedQty) || 0,
    Number(normativeLimit) || 0,
    selectedCatalog.price
  );

  const rows =
    selectedObjectId === 'ALL'
      ? db.material_requests
      : db.material_requests.filter((item) => item.object_id === selectedObjectId);

  function handleSkuChange(nextSku: string) {
    setSku(nextSku);
    const found = SKU_CATALOG.find((s) => s.sku === nextSku);
    if (found) {
      setNormativeLimit(String(found.norm));
      setRequestedQty(String(found.norm));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          object_id: objectId,
          brigadir_name: 'Шерзод Каримов',
          material_sku: selectedCatalog.sku,
          material_name: selectedCatalog.name,
          unit: selectedCatalog.unit,
          request_date: '2026-12-26',
          requested_quantity: Number(requestedQty),
          normative_limit: Number(normativeLimit),
          unit_price: selectedCatalog.price,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Material request failed.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Material request failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprove(id: string, qty: number, note?: string) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/materials/${id}/approve`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved_quantity: qty, note }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Material approval failed.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Material approval failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#E2E6EC] p-5">
        <div className="mb-4">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('Сарф қилинадиган материаллар буюртмаси (ТМЦ / М-29 лимит)', 'Material Request & M-29 Quota Control', lang)}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('Агар оғиш > +5% бўлса — Сариқ огоҳлантириш; > +15% бўлса — Қизил тўсиқ ва ПЭО тасдиғи мажбурий.', 'Variance > +5% triggers an amber warning; > +15% blocks dispatch until Finance/PEO approval.', lang)}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="md:col-span-2">
            <label htmlFor="mt-obj" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Объект', 'Project', lang)}
            </label>
            <select
              id="mt-obj"
              value={objectId}
              onChange={(e) => setObjectId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white"
            >
              {db.projects_objects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label htmlFor="mt-sku" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Номенклатура (SKU)', 'Material SKU', lang)}
            </label>
            <select
              id="mt-sku"
              value={sku}
              onChange={(e) => handleSkuChange(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white"
            >
              {SKU_CATALOG.map((item) => (
                <option key={item.sku} value={item.sku}>
                  {item.sku} — {item.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mt-req" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Сўралган ҳажм', 'Requested', lang)} ({selectedCatalog.unit})
            </label>
            <input
              id="mt-req"
              type="number"
              min={1}
              step="any"
              value={requestedQty}
              onChange={(e) => setRequestedQty(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#E2E6EC] bg-white"
            />
          </div>
          <div>
            <label htmlFor="mt-norm" className="block text-xs font-medium text-slate-600 mb-1">
              {t('М-29 лимити', 'M-29 Limit', lang)} ({selectedCatalog.unit})
            </label>
            <input
              id="mt-norm"
              type="number"
              min={1}
              step="any"
              value={normativeLimit}
              onChange={(e) => setNormativeLimit(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#E2E6EC] bg-white"
            />
          </div>

          <div className="md:col-span-4 text-xs py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
            <span>
              {t('Нарх', 'Unit Price', lang)}:{' '}
              <strong className="font-mono text-slate-900 tabular-nums">
                {formatUZS(selectedCatalog.price)} UZS
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t('Оғиш (Variance)', 'Variance', lang)}:{' '}
              <strong
                className={`font-mono tabular-nums ${
                  liveVar.level === 'CRITICAL'
                    ? 'text-red-700'
                    : liveVar.level === 'WARNING'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {liveVar.variancePercent > 0 ? `+${liveVar.variancePercent}%` : `${liveVar.variancePercent}%`}
              </strong>
            </span>
            {liveVar.requiresPeoApproval && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-700 font-medium">
                  {t('ПЭО тасдиғи талаб этилади', 'Requires PEO/Finance approval', lang)} (
                  {formatUZS(liveVar.riskSum)} UZS)
                </span>
              </>
            )}
          </div>
          <div className="md:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full md:w-auto px-4 py-2 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {submitting
                ? t('Сақланмоқда...', 'Submitting...', lang)
                : t('Материал сўраш', 'Submit Request', lang)}
            </button>
          </div>
        </form>
      </section>

      <section className="bg-white border border-[#E2E6EC]">
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('ТМЦ буюртмалари ва 3-Way Match ҳолати', 'Material Requests & 3-Way Match', lang)}
          </h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {rows.length} {t('та буюртма', 'requests', lang)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">{t('SKU / Материал', 'SKU / Material', lang)}</th>
                <th className="py-2.5 px-3">{t('Объект', 'Project', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Сўралди', 'Requested', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('М-29 лимит', 'Limit', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Оғиш', 'Variance', lang)}</th>
                <th className="py-2.5 px-3">{t('3-Way', '3-Way', lang)}</th>
                <th className="py-2.5 px-3">{t('Ҳолат', 'Status', lang)}</th>
                <th className="py-2.5 px-4 text-right">{t('Амал', 'Action', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-xs">
              {rows.map((m) => {
                const proj = db.projects_objects.find((p) => p.id === m.object_id);
                return (
                  <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{m.material_name}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {m.material_sku} · {formatUZS(m.unit_price)}/{m.unit}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">{proj?.code ?? m.object_id}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {m.requested_quantity} {m.unit}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {m.normative_limit} {m.unit}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                        m.variance_percent > 15
                          ? 'text-red-700'
                          : m.variance_percent > 5
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {m.variance_percent > 0 ? `+${m.variance_percent}%` : `${m.variance_percent}%`}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">
                      TTN: {m.ttn_matched ? '✓' : '—'} · KS2: {m.ks2_matched ? '✓' : '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusText status={m.status} lang={lang} />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {m.status === 'LIMIT_EXCEEDED' || m.status === 'PENDING' ? (
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() =>
                            handleApprove(
                              m.id,
                              m.normative_limit,
                              `М-29 лимити (${m.normative_limit} ${m.unit}) доирасида тасдиқланди.`
                            )
                          }
                          className="px-2.5 py-1 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
                        >
                          {m.status === 'LIMIT_EXCEEDED'
                            ? `${t('Лимитда тасдиқлаш', 'Approve at Quota', lang)}`
                            : t('Тасдиқлаш', 'Approve', lang)}
                        </button>
                      ) : (
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {m.approved_quantity ?? m.requested_quantity} {m.unit}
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
