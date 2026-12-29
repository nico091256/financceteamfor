import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { ErpDatabase, Lang, MaterialUnit } from '../types/erp';
import { evaluateMaterialVariance, formatUZS } from '../utils/erpRules';
import { safeJson } from '../utils/api';
import { t } from '../utils/i18n';
import { StatusText } from './StatusText';

interface Uso24StockRow {
  Номенклатура: string;
  Код: string;
  ЕдИзм: string | null;
  Склад: string;
  Остаток: number;
  Приход: number;
  Расход: number;
}

interface Uso24ConstructionObject {
  Наименование: string;
  ЭтоГруппа: boolean;
  Группа: string | null;
}

interface Uso24TransferItem {
  Код: string;
  Номенклатура: string;
  ЕдИзм: string;
  Колво: number;
}

interface Uso24Transfer {
  Дата: string;
  Номер: string;
  Откуда: string | null;
  Куда: string | null;
  Ответственный: string | null;
  items?: Uso24TransferItem[];
}

interface Uso24Snapshot {
  ok: boolean;
  source: string;
  warehouse: string;
  counts?: {
    organizations: number;
    warehouses: number;
    stock_items: number;
    counterparties: number;
    construction_objects?: number;
    material_transfers?: number;
  };
  stock?: Uso24StockRow[];
  construction_objects?: Uso24ConstructionObject[];
  material_transfers?: Uso24Transfer[];
}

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
  const [usoSnapshot, setUsoSnapshot] = useState<Uso24Snapshot | null>(null);
  const [usoSearch, setUsoSearch] = useState('');
  const [usoTab, setUsoTab] = useState<'stock' | 'objects' | 'transfers'>('transfers');
  const [expandedTransferNo, setExpandedTransferNo] = useState<string | null>(null);
  const [showAllUso, setShowAllUso] = useState(false);
  const [pullingUso, setPullingUso] = useState(false);

  useEffect(() => {
    fetch('/api/1c/com/snapshot')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.ok) setUsoSnapshot(data);
      })
      .catch(() => {});
  }, []);

  async function handlePullUso24() {
    setPullingUso(true);
    try {
      const res = await fetch('/api/1c/com/pull', { method: 'POST' });
      const data = await safeJson<Uso24Snapshot & { error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'USO24 pull failed.');
      }
      setUsoSnapshot(data);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'USO24 pull failed.');
    } finally {
      setPullingUso(false);
    }
  }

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
        const err = await safeJson<{ error?: string }>(res);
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
        const err = await safeJson<{ error?: string }>(res);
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

      <section className="bg-white border border-[#E2E6EC]">
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {t('1C:ERP USO24 — Марказий омбор қолдиқлари (Жонли)', '1C:ERP USO24 — Central Warehouse Stock (Live)', lang)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {usoSnapshot?.counts
                ? `${usoSnapshot.warehouse} · ${usoSnapshot.counts.construction_objects ?? 0} ${t('та объект', 'objects', lang)} · ${usoSnapshot.counts.stock_items} ${t('та материал', 'items', lang)} · ${usoSnapshot.counts.warehouses} ${t('та омбор', 'warehouses', lang)}`
                : t('USO24 снапшоти юкланмаган', 'USO24 snapshot not loaded', lang)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex border border-[#E2E6EC] bg-[#F6F7F9] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setUsoTab('transfers')}
                className={`px-2.5 py-1 font-medium ${usoTab === 'transfers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
              >
                {t('Кўчиришлар (М-29)', 'Transfers', lang)} ({usoSnapshot?.counts?.material_transfers ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setUsoTab('objects')}
                className={`px-2.5 py-1 font-medium ${usoTab === 'objects' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
              >
                {t('Объектлар', 'Objects', lang)} ({usoSnapshot?.counts?.construction_objects ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setUsoTab('stock')}
                className={`px-2.5 py-1 font-medium ${usoTab === 'stock' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}
              >
                {t('Омбор қолдиқлари', 'Stock', lang)} ({usoSnapshot?.counts?.stock_items ?? 0})
              </button>
            </div>
            <input
              type="text"
              value={usoSearch}
              onChange={(e) => setUsoSearch(e.target.value)}
              placeholder={t('Қидириш...', 'Search...', lang)}
              className="px-3 py-1.5 text-xs border border-[#E2E6EC] bg-white w-48 focus:outline-none focus:border-[#0F2942]"
            />
            <button
              type="button"
              onClick={handlePullUso24}
              disabled={pullingUso}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#0F2942] text-[#0F2942] hover:bg-slate-50 whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${pullingUso ? 'animate-spin' : ''}`} aria-hidden="true" />
              {pullingUso ? t('Тортилмоқда...', 'Pulling...', lang) : t('USO24 дан янгилаш', 'Refresh from USO24', lang)}
            </button>
          </div>
        </div>
        <div className="overflow-x-auto max-h-96">
          {usoTab === 'transfers' ? (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">{t('Сана / Ҳужжат №', 'Date / Doc №', lang)}</th>
                  <th className="py-2.5 px-3">{t('Қаердан (Омбор)', 'From Warehouse', lang)}</th>
                  <th className="py-2.5 px-3">{t('Қаерга (Объект омбори)', 'To Warehouse', lang)}</th>
                  <th className="py-2.5 px-4">{t('Масъул', 'Responsible', lang)}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC] text-xs">
                {(usoSnapshot?.material_transfers ?? [])
                  .filter((tr) => {
                    const q = usoSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      tr.Номер.toLowerCase().includes(q) ||
                      (tr.Откуда ?? '').toLowerCase().includes(q) ||
                      (tr.Куда ?? '').toLowerCase().includes(q) ||
                      (tr.Ответственный ?? '').toLowerCase().includes(q)
                    );
                  })
                  .map((tr, idx) => {
                    const isOpen = expandedTransferNo === tr.Номер;
                    const items = tr.items ?? [];
                    return (
                      <React.Fragment key={`${tr.Номер}-${idx}`}>
                        <tr
                          onClick={() => setExpandedTransferNo(isOpen ? null : tr.Номер)}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-2 px-4 whitespace-nowrap">
                            <div className="font-mono font-medium text-[#0F2942]">{tr.Номер}</div>
                            <div className="font-mono text-[11px] text-slate-400">{tr.Дата.slice(0, 16)}</div>
                          </td>
                          <td className="py-2 px-3 text-slate-700">{tr.Откуда || '—'}</td>
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {tr.Куда || '—'}
                            {items.length > 0 && (
                              <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 bg-slate-100 text-slate-600">
                                {items.length} {t('позиция', 'items', lang)}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-4 text-slate-600">{tr.Ответственный || '—'}</td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-[#F6F7F9]">
                            <td colSpan={4} className="px-6 py-3">
                              {items.length === 0 ? (
                                <span className="text-xs text-slate-500">
                                  {t('Ушбу ҳужжатда товар сатрлари топилмади.', 'No line items found for this document.', lang)}
                                </span>
                              ) : (
                                <table className="w-full text-left border-collapse text-[11px] bg-white border border-[#E2E6EC]">
                                  <thead>
                                    <tr className="border-b border-[#E2E6EC] text-slate-500">
                                      <th className="py-1.5 px-3">{t('Код', 'Code', lang)}</th>
                                      <th className="py-1.5 px-3">{t('Материал', 'Material', lang)}</th>
                                      <th className="py-1.5 px-3 text-right">{t('Миқдор', 'Qty', lang)}</th>
                                      <th className="py-1.5 px-3">{t('Ўлчов', 'Unit', lang)}</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#E2E6EC]">
                                    {items.map((it, i) => (
                                      <tr key={`${it.Код}-${i}`}>
                                        <td className="py-1.5 px-3 font-mono text-slate-500">{it.Код}</td>
                                        <td className="py-1.5 px-3 text-slate-900">{it.Номенклатура}</td>
                                        <td className="py-1.5 px-3 text-right font-mono font-semibold text-slate-900">
                                          {Number(it.Колво || 0).toLocaleString('en-US')}
                                        </td>
                                        <td className="py-1.5 px-3 text-slate-600">{it.ЕдИзм || '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
              </tbody>
            </table>
          ) : usoTab === 'objects' ? (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">#</th>
                  <th className="py-2.5 px-3">{t('Қурилиш объекти (Направление деятельности)', 'Construction Object (1C:ERP)', lang)}</th>
                  <th className="py-2.5 px-4">{t('Бўлим / Гуруҳ', 'Parent Group', lang)}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC] text-xs">
                {(usoSnapshot?.construction_objects ?? [])
                  .filter((obj) => {
                    const q = usoSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      obj.Наименование.toLowerCase().includes(q) ||
                      (obj.Группа ?? '').toLowerCase().includes(q)
                    );
                  })
                  .slice(0, showAllUso ? undefined : 100)
                  .map((obj, idx) => (
                    <tr key={`${obj.Наименование}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-mono text-[11px] text-slate-400">{idx + 1}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">{obj.Наименование}</td>
                      <td className="py-2 px-4 text-slate-500">{obj.Группа || '—'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">{t('Код', 'Code', lang)}</th>
                <th className="py-2.5 px-3">{t('Номенклатура (1C:ERP)', 'Material (1C:ERP)', lang)}</th>
                <th className="py-2.5 px-3">{t('Ўлчов', 'Unit', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Кирим', 'Inflow', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Чиқим', 'Outflow', lang)}</th>
                <th className="py-2.5 px-4 text-right">{t('Қолдиқ', 'Balance', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-xs">
              {(usoSnapshot?.stock ?? [])
                .filter((item) => {
                  const q = usoSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    item.Номенклатура.toLowerCase().includes(q) ||
                    (item.Код ?? '').toLowerCase().includes(q)
                  );
                })
                .slice(0, showAllUso ? undefined : 60)
                .map((item, idx) => (
                  <tr key={`${item.Код}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="py-2 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {item.Код}
                    </td>
                    <td className="py-2 px-3 text-slate-900">{item.Номенклатура.trim()}</td>
                    <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{item.ЕдИзм || '—'}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                      {Number(item.Приход || 0).toLocaleString('en-US')}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                      {Number(item.Расход || 0).toLocaleString('en-US')}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {Number(item.Остаток || 0).toLocaleString('en-US')}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          )}
        </div>
        {(usoTab === 'objects' || usoTab === 'stock') && (
          <div className="px-5 py-2.5 border-t border-[#E2E6EC] bg-[#F6F7F9] flex items-center justify-between text-xs">
            <span className="text-slate-500">
              {showAllUso
                ? t('Барча сатрлар кўрсатилмоқда', 'Showing all rows', lang)
                : t('Тезкор кўриш режими (илк сатрлар)', 'Quick view (initial rows)', lang)}
            </span>
            <button
              type="button"
              onClick={() => setShowAllUso((v) => !v)}
              className="font-medium text-[#0F2942] hover:underline"
            >
              {showAllUso
                ? t('Қисқартириш', 'Show less', lang)
                : t('Ҳаммасини кўрсатиш', 'Show all rows', lang)}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
