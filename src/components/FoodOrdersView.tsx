import React, { useState } from 'react';
import type { ErpDatabase, Lang } from '../types/erp';
import { DEFAULT_PORTION_PRICE_UZS, formatUZS, validateFoodOrder } from '../utils/erpRules';
import { safeJson } from '../utils/api';
import { t } from '../utils/i18n';
import { StatusText } from './StatusText';

interface FoodOrdersViewProps {
  db: ErpDatabase;
  selectedObjectId: string;
  lang: Lang;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function FoodOrdersView({
  db,
  selectedObjectId,
  lang,
  onRefresh,
  onError,
}: FoodOrdersViewProps) {
  const defaultObj =
    selectedObjectId !== 'ALL' ? selectedObjectId : db.projects_objects[0]?.id ?? 'obj-tc7';

  const [objectId, setObjectId] = useState(defaultObj);
  const [brigadirName, setBrigadirName] = useState('Шерзод Каримов');
  const [orderDate, setOrderDate] = useState('2026-12-26');
  const [submittedTime, setSubmittedTime] = useState('09:40');
  const [requestedPortions, setRequestedPortions] = useState('60');
  const [submitting, setSubmitting] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const verifiedForSelected = (() => {
    const approved = db.timesheets
      .filter((ts) => ts.object_id === objectId && ts.status === 'HR_APPROVED' && ts.total_workers_verified !== null)
      .sort((a, b) => b.date.localeCompare(a.date));
    return approved[0]?.total_workers_verified ?? 0;
  })();

  const liveCheck = validateFoodOrder(
    Number(requestedPortions) || 0,
    verifiedForSelected,
    DEFAULT_PORTION_PRICE_UZS,
    submittedTime
  );

  const rows =
    selectedObjectId === 'ALL'
      ? db.food_orders
      : db.food_orders.filter((item) => item.object_id === selectedObjectId);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/food-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          object_id: objectId,
          brigadir_name: brigadirName,
          order_date: orderDate,
          submitted_time: submittedTime,
          requested_portions: Number(requestedPortions),
          portion_price: DEFAULT_PORTION_PRICE_UZS,
        }),
      });
      if (!res.ok) {
        const err = await safeJson<{ error?: string }>(res);
        throw new Error(err.error || 'Food order failed.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Food order failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprove(id: string, portions: number) {
    setApprovingId(id);
    try {
      const res = await fetch(`/api/food-orders/${id}/approve`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approved_portions: portions,
          note: `Табель билан кросс-текширув асосида ${portions} порция тасдиқланди.`,
        }),
      });
      if (!res.ok) {
        const err = await safeJson<{ error?: string }>(res);
        throw new Error(err.error || 'Approval failed.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setApprovingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#E2E6EC] p-5">
        <div className="mb-4">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('Овқат буюртмаси ва табель билан кросс-валидация (10:00 гача)', 'Catering Order & Mandatory Timesheet Cross-Validation', lang)}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('Delta_food = Буюртма сони - Табелдаги тасдиқланган ишчилар. Агар Delta_food > 0 бўлса, тизим автоматик аномалия қайд этади.', 'Delta_food = Requested - Verified Workers. If > 0, excess portions are flagged as a leakage risk.', lang)}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="md:col-span-2">
            <label htmlFor="fd-obj" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Объект', 'Project', lang)}
            </label>
            <select
              id="fd-obj"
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
          <div>
            <label htmlFor="fd-br" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Бригадир', 'Foreman', lang)}
            </label>
            <input
              id="fd-br"
              value={brigadirName}
              onChange={(e) => setBrigadirName(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white"
            />
          </div>
          <div>
            <label htmlFor="fd-date" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Сана', 'Date', lang)}
            </label>
            <input
              id="fd-date"
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6EC] bg-white"
            />
          </div>
          <div>
            <label htmlFor="fd-time" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Юбориш вақти', 'Order Time', lang)}
            </label>
            <input
              id="fd-time"
              type="time"
              value={submittedTime}
              onChange={(e) => setSubmittedTime(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono border border-[#E2E6EC] bg-white"
            />
          </div>
          <div>
            <label htmlFor="fd-qty" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Порция сони', 'Portions', lang)}
            </label>
            <input
              id="fd-qty"
              type="number"
              min={1}
              max={1000}
              value={requestedPortions}
              onChange={(e) => setRequestedPortions(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#E2E6EC] bg-white"
            />
          </div>

          <div className="md:col-span-4 text-xs py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
            <span>
              {t('Табелдаги факт', 'Verified workers', lang)}:{' '}
              <strong className="font-mono text-slate-900 tabular-nums">{verifiedForSelected}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Delta_food:{' '}
              <strong
                className={`font-mono tabular-nums ${
                  liveCheck.deltaFood > 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {liveCheck.deltaFood > 0 ? `+${liveCheck.deltaFood}` : liveCheck.deltaFood}
              </strong>
            </span>
            {liveCheck.anomalyFlagged && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-700 font-medium font-mono tabular-nums">
                  {t('Ортиқча сарф хавфи', 'Risk sum', lang)}:{' '}
                  {formatUZS(liveCheck.financialRiskSum)} UZS
                </span>
              </>
            )}
            {liveCheck.isAfterCutoff && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">
                  {t('10:00 чегарасидан кейин', 'Past 10:00 cutoff', lang)}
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
                ? t('Текширилмоқда...', 'Validating...', lang)
                : t('Буюртма юбориш', 'Submit Food Order', lang)}
            </button>
          </div>
        </form>
      </section>

      <section className="bg-white border border-[#E2E6EC]">
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('Кейтеринг буюртмалари журнали', 'Catering Orders Log', lang)}
          </h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {formatUZS(DEFAULT_PORTION_PRICE_UZS)} UZS / {t('порция', 'portion', lang)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">{t('Объект / Бригадир', 'Project / Foreman', lang)}</th>
                <th className="py-2.5 px-3">{t('Сана / Вақт', 'Date / Time', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Сўралди', 'Requested', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Табель', 'Verified', lang)}</th>
                <th className="py-2.5 px-3 text-right">Delta</th>
                <th className="py-2.5 px-3 text-right">{t('Тасдиқланди', 'Approved', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Сумма (UZS)', 'Amount', lang)}</th>
                <th className="py-2.5 px-3">{t('Ҳолат', 'Status', lang)}</th>
                <th className="py-2.5 px-4 text-right">{t('Назорат', 'Control', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-xs">
              {rows.map((order) => {
                const proj = db.projects_objects.find((p) => p.id === order.object_id);
                const clampTarget = Math.min(order.requested_portions, order.verified_workers_ref);
                return (
                  <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{proj?.name ?? order.object_id}</div>
                      <div className="text-[11px] text-slate-500">{order.brigadir_name}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700">
                      {order.order_date} · {order.submitted_time}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {order.requested_portions}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {order.verified_workers_ref}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                        order.delta_food > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {order.delta_food > 0 ? `+${order.delta_food}` : order.delta_food}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {order.approved_portions ?? '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatUZS(order.total_amount)}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusText status={order.status} lang={lang} />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {order.status === 'ANOMALY_FLAGGED' || order.status === 'PENDING' ? (
                        <button
                          type="button"
                          disabled={approvingId === order.id}
                          onClick={() => handleApprove(order.id, clampTarget)}
                          className="px-2.5 py-1 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
                        >
                          {order.delta_food > 0
                            ? `${t('Қисқартириб тасдиқлаш', 'Approve Cap', lang)} (${clampTarget})`
                            : t('Тасдиқлаш', 'Approve', lang)}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {order.coordinator_note ? order.coordinator_note.slice(0, 26) : '—'}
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
