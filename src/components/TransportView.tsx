import React, { useState } from 'react';
import type { ErpDatabase, Lang, VehicleType } from '../types/erp';
import {
  VEHICLE_CAPACITIES,
  VEHICLE_TARIFFS_UZS,
  evaluateTransportEfficiency,
  formatUZS,
} from '../utils/erpRules';
import { t } from '../utils/i18n';
import { safeJson } from '../utils/api';
import { StatusText } from './StatusText';

interface TransportViewProps {
  db: ErpDatabase;
  selectedObjectId: string;
  lang: Lang;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function TransportView({
  db,
  selectedObjectId,
  lang,
  onRefresh,
  onError,
}: TransportViewProps) {
  const defaultObj =
    selectedObjectId !== 'ALL' ? selectedObjectId : db.projects_objects[0]?.id ?? 'obj-tc7';

  const [objectId, setObjectId] = useState(defaultObj);
  const [brigadirName, setBrigadirName] = useState('Алишер Тошматов');
  const [workerCount, setWorkerCount] = useState('14');
  const [vehicleType, setVehicleType] = useState<VehicleType>('BUS');
  const [routeDesc, setRouteDesc] = useState('Сергели — Gardens Residence');
  const [pooled, setPooled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const liveEval = evaluateTransportEfficiency(Number(workerCount) || 0, vehicleType);
  const rows =
    selectedObjectId === 'ALL'
      ? db.transport_orders
      : db.transport_orders.filter((item) => item.object_id === selectedObjectId);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/transport-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          object_id: objectId,
          brigadir_name: brigadirName,
          request_date: '2026-12-26',
          worker_count: Number(workerCount),
          vehicle_type: vehicleType,
          route_description: routeDesc,
          pooled,
          waiting_penalty: 0,
        }),
      });
      if (!res.ok) {
        const err = await safeJson<{ error?: string }>(res);
        throw new Error(err.error || 'Transport request failed.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Transport request failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAction(id: string, mode: 'optimize' | 'approve') {
    setBusyId(id);
    try {
      const res = await fetch(`/api/transport-orders/${id}/${mode}`, {
        method: 'PATCH',
      });
      if (!res.ok) {
        const err = await safeJson<{ error?: string }>(res);
        throw new Error(err.error || 'Action failed.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#E2E6EC] p-5">
        <div className="mb-4">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('Транспорт буюртмалари ва сиғим оптимизацияси', 'Transport Orders & Capacity Optimization', lang)}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('Қоида: Дамас (1–7 киши), Исузу (8–28 киши), Автобус (29+ киши). Мақсадли сиғим самарадорлиги >= 85%.', 'Rule: Damas (1–7), Isuzu (8–28), Bus (29+). Target seat utilization >= 85%.', lang)}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="md:col-span-2">
            <label htmlFor="tr-obj" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Объект', 'Project', lang)}
            </label>
            <select
              id="tr-obj"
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
            <label htmlFor="tr-cnt" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Ишчилар сони', 'Workers', lang)}
            </label>
            <input
              id="tr-cnt"
              type="number"
              min={1}
              max={300}
              value={workerCount}
              onChange={(e) => setWorkerCount(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-[#E2E6EC] bg-white"
            />
          </div>
          <div>
            <label htmlFor="tr-veh" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Транспорт тури', 'Vehicle Type', lang)}
            </label>
            <select
              id="tr-veh"
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value as VehicleType)}
              className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white"
            >
              <option value="DAMAS">Damas (7 · 180K)</option>
              <option value="ISUZU">Isuzu (28 · 420K)</option>
              <option value="BUS">Bus (45 · 680K)</option>
              <option value="TRUCK">Truck (Cargo · 520K)</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label htmlFor="tr-route" className="block text-xs font-medium text-slate-600 mb-1">
              {t('Маршрут', 'Route', lang)}
            </label>
            <input
              id="tr-route"
              value={routeDesc}
              onChange={(e) => setRouteDesc(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white"
            />
          </div>

          <div className="md:col-span-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 py-2">
            <span>
              {t('Тавсия этиладиган', 'Recommended', lang)}:{' '}
              <strong className="font-mono text-slate-900">{liveEval.recommendedVehicle}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t('Самарадорлик', 'Efficiency', lang)}:{' '}
              <strong
                className={`font-mono tabular-nums ${
                  liveEval.efficiencyPercent < 65 ? 'text-red-700' : liveEval.efficiencyPercent < 85 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {liveEval.efficiencyPercent}%
              </strong>{' '}
              ({workerCount}/{VEHICLE_CAPACITIES[vehicleType]})
            </span>
            <span aria-hidden="true">·</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={pooled}
                onChange={(e) => setPooled(e.target.checked)}
                className="accent-[#0F2942]"
              />
              <span>{t('Route Pooling (бирлаштирилган)', 'Route Pooling', lang)}</span>
            </label>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-900 tabular-nums">
              {formatUZS(VEHICLE_TARIFFS_UZS[vehicleType])} UZS
            </span>
          </div>
          <div className="md:col-span-2 flex items-center justify-end gap-2">
            <input
              type="text"
              aria-label={t('Бригадир исми', 'Foreman name', lang)}
              value={brigadirName}
              onChange={(e) => setBrigadirName(e.target.value)}
              className="hidden"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full md:w-auto px-4 py-2 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {submitting
                ? t('Юборилмоқда...', 'Submitting...', lang)
                : t('Транспорт сўраш', 'Request Transport', lang)}
            </button>
          </div>
        </form>
      </section>

      <section className="bg-white border border-[#E2E6EC]">
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('Логистика ва рейслар реестри', 'Logistics & Trip Ledger', lang)}
          </h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {rows.length} {t('та рейс', 'trips', lang)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">{t('Объект / Маршрут', 'Project / Route', lang)}</th>
                <th className="py-2.5 px-3">{t('Транспорт', 'Vehicle', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Сиғим', 'Load', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Самарадорлик', 'Efficiency', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Нарх (UZS)', 'Cost', lang)}</th>
                <th className="py-2.5 px-3">{t('Ҳолат', 'Status', lang)}</th>
                <th className="py-2.5 px-4 text-right">{t('Амал', 'Action', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-xs">
              {rows.map((tr) => {
                const proj = db.projects_objects.find((p) => p.id === tr.object_id);
                const needsOptimize =
                  tr.status === 'REQUESTED' && tr.vehicle_type !== tr.recommended_vehicle;
                return (
                  <tr key={tr.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{proj?.name ?? tr.object_id}</div>
                      <div className="text-[11px] text-slate-500">
                        {tr.route_description}
                        {tr.pooled ? ' · Pooling' : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-900">
                      {tr.vehicle_type}
                      {needsOptimize && (
                        <div className="text-[11px] text-amber-700 font-sans">
                          {t('Тавсия', 'Rec', lang)}: {tr.recommended_vehicle}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {tr.worker_count}/{tr.seat_capacity}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                        tr.efficiency_percent < 65
                          ? 'text-red-700'
                          : tr.efficiency_percent < 85
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {tr.efficiency_percent}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatUZS(tr.cost)}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusText status={tr.status} lang={lang} />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {tr.status === 'REQUESTED' ? (
                        <div className="inline-flex items-center gap-1.5">
                          {needsOptimize && (
                            <button
                              type="button"
                              disabled={busyId === tr.id}
                              onClick={() => handleAction(tr.id, 'optimize')}
                              className="px-2.5 py-1 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
                            >
                              {tr.recommended_vehicle} {t('га ўтказиш', 'Switch', lang)}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === tr.id}
                            onClick={() => handleAction(tr.id, 'approve')}
                            className="px-2.5 py-1 text-xs font-medium border border-[#E2E6EC] text-slate-700 hover:bg-slate-100 whitespace-nowrap disabled:opacity-50"
                          >
                            {t('Тасдиқлаш', 'Approve', lang)}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">{tr.request_date}</span>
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
