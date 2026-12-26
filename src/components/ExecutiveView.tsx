import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Check } from 'lucide-react';
import type { ErpDatabase, ErpSummary, Lang } from '../types/erp';
import { formatUZS, formatUZSCompact } from '../utils/erpRules';
import { MODULE_NAMES, t } from '../utils/i18n';
import { StatusText } from './StatusText';

interface ExecutiveViewProps {
  db: ErpDatabase;
  summary: ErpSummary;
  selectedObjectId: string;
  lang: Lang;
  onNavigate: (tab: string) => void;
  onResolveAlert: (id: string) => Promise<void>;
  resolvingId: string | null;
}

export function ExecutiveView({
  db,
  summary,
  selectedObjectId,
  lang,
  onNavigate,
  onResolveAlert,
  resolvingId,
}: ExecutiveViewProps) {
  const projects =
    selectedObjectId === 'ALL'
      ? db.projects_objects
      : db.projects_objects.filter((p) => p.id === selectedObjectId);

  const chartData = projects.map((p) => {
    const act = db.reconciliation_acts.find((a) => a.object_id === p.id);
    const shortName = p.name.split('—')[0].trim();
    return {
      name: shortName,
      debit: Math.round((act?.total_debit ?? 0) / 1_000_000),
      ks2: Math.round((act?.total_credit ?? 0) / 1_000_000),
      budget: Math.round(p.budget_allocated / 1_000_000),
    };
  });

  const breakdownData = [
    {
      name: t('Материаллар (ТМЦ)', 'Materials', lang),
      value: Math.round(summary.total_materials / 1_000_000),
      color: '#0F2942',
    },
    {
      name: t('Меҳнат ҳақи (ФОТ)', 'Direct Labor (FOT)', lang),
      value: Math.round(summary.total_fot / 1_000_000),
      color: '#2A5B84',
    },
    {
      name: t('Овқат (Кейтеринг)', 'Catering', lang),
      value: Math.round(summary.total_food / 1_000_000),
      color: '#5B84A8',
    },
    {
      name: t('РБП (9720)', 'RBP (9720)', lang),
      value: Math.round(summary.total_rbp_amortized / 1_000_000),
      color: '#8DA9C4',
    },
    {
      name: t('Транспорт', 'Transport', lang),
      value: Math.round(summary.total_transport / 1_000_000),
      color: '#B8C8D8',
    },
  ];

  const activeAlerts = db.ai_audit_alerts
    .filter((a) => !a.is_resolved && (selectedObjectId === 'ALL' || a.object_id === selectedObjectId))
    .slice(0, 5);

  const budgetUtilization =
    summary.total_budget > 0
      ? Math.round((summary.total_spend / summary.total_budget) * 1000) / 10
      : 0;

  return (
    <div className="space-y-6">
      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-[#E2E6EC] bg-white divide-y sm:divide-y-0 sm:divide-x divide-[#E2E6EC]">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {t('Жами пардозлаш харажатлари (Дебет)', 'Total Finishing Spend (Debit)', lang)}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {formatUZSCompact(summary.total_spend)}
            <span className="ml-1.5 text-xs font-normal text-slate-500">UZS</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {t('Бюджетнинг', 'Of budget', lang)} {budgetUtilization}% ·{' '}
            {formatUZSCompact(summary.total_budget)}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {t('Қабул қилинган ишлар (КС-2 Кредит)', 'Accepted Works (KS-2 Credit)', lang)}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {formatUZSCompact(summary.total_ks2)}
            <span className="ml-1.5 text-xs font-normal text-slate-500">UZS</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {t('Соф сальдо', 'Net Saldo', lang)}:{' '}
            <span className={summary.net_saldo > 0 ? 'text-red-700 font-medium' : 'text-emerald-700 font-medium'}>
              {summary.net_saldo > 0 ? '+' : ''}
              {formatUZSCompact(summary.net_saldo)}
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {t('Ўртача таннарх (1 м² учун)', 'Avg Cost per m²', lang)}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {formatUZS(summary.avg_cost_per_m2)}
            <span className="ml-1.5 text-xs font-normal text-slate-500">UZS</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {t('Блокланган сохта табель', 'Ghost workers blocked', lang)}: {summary.ghost_workers_blocked}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {t('Очиқ молиявий хавф (AI аудит)', 'Active AI Risk Exposure', lang)}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-red-700 tabular-nums">
            {formatUZSCompact(summary.active_risk_sum)}
            <span className="ml-1.5 text-xs font-normal text-slate-500">UZS</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {summary.unresolved_alerts_count} {t('та фаол огоҳлантириш', 'active alerts', lang)}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-8 bg-white border border-[#E2E6EC] p-5 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {t('Объектлар бўйича Дебет (Харажат) ва КС-2 (Қабул)', 'Debit Spend vs Accepted KS-2 by Project', lang)}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('Барча қийматлар млн сўмда (T+0 реал вақт)', 'Figures in million UZS (T+0 live rollup)', lang)}
              </p>
            </div>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E6EC" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={{ stroke: '#E2E6EC' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  formatter={(val) => [`${formatUZS(Number(val))} M UZS`, '']}
                  contentStyle={{
                    borderRadius: '4px',
                    border: '1px solid #E2E6EC',
                    fontSize: '12px',
                    fontFamily: 'IBM Plex Mono',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  dataKey="debit"
                  name={t('Дебет (Харажат)', 'Debit Spend', lang)}
                  fill="#0F2942"
                  radius={[2, 2, 0, 0]}
                  maxBarSize={36}
                />
                <Bar
                  dataKey="ks2"
                  name={t('Кредит (КС-2)', 'Credit (KS-2)', lang)}
                  fill="#6B93B5"
                  radius={[2, 2, 0, 0]}
                  maxBarSize={36}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-4 bg-white border border-[#E2E6EC] p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              {t('Харажатлар таркиби', 'Cost Breakdown', lang)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('Млн сўм кесимида тақсимот', 'Share across 5 cost centers (M UZS)', lang)}
            </p>
          </div>
          <div className="flex-1 flex flex-col justify-between gap-3">
            {breakdownData.map((row) => {
              const totalM = Math.max(1, Math.round(summary.total_spend / 1_000_000));
              const pct = Math.round((row.value / totalM) * 1000) / 10;
              return (
                <div key={row.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 font-medium">{row.name}</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatUZS(row.value)} M ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full transition-all duration-200"
                      style={{ width: `${Math.min(100, pct)}%`, backgroundColor: row.color }}
                    />
                  </div>
                </div>
              );
            })}
            <div className="pt-3 border-t border-[#E2E6EC] flex items-center justify-between text-xs text-slate-500">
              <span>{t('Қолган РБП (9720) баланси', 'Remaining RBP (9720) balance', lang)}</span>
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {formatUZSCompact(summary.total_rbp_remaining)} UZS
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Split: Object Matrix + Active AI Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-[#E2E6EC]">
          <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">
              {t('Объектлар молиявий реестри', 'Project Cost Centers', lang)}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('reconciliation')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F2942] hover:underline whitespace-nowrap shrink-0"
            >
              {t('Акт сверки', 'Reconciliation', lang)}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">{t('Объект', 'Project', lang)}</th>
                  <th className="py-2.5 px-3 text-right">{t('Дебет', 'Debit', lang)}</th>
                  <th className="py-2.5 px-3 text-right">{t('КС-2', 'KS-2', lang)}</th>
                  <th className="py-2.5 px-3 text-right">{t('Сальдо', 'Saldo', lang)}</th>
                  <th className="py-2.5 px-3 text-right">{t('1 м²', 'UZS/m²', lang)}</th>
                  <th className="py-2.5 px-4">{t('Ҳолат', 'Status', lang)}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC] text-xs">
                {projects.map((proj) => {
                  const act = db.reconciliation_acts.find((a) => a.object_id === proj.id);
                  const costM2 =
                    proj.completed_area_m2 > 0 && act
                      ? Math.round(act.total_debit / proj.completed_area_m2)
                      : 0;
                  const saldo = act?.closing_saldo ?? 0;
                  return (
                    <tr key={proj.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{proj.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {proj.code} · {proj.completed_area_m2.toLocaleString('en-US')}/{proj.total_area_m2.toLocaleString('en-US')} m²
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        {formatUZSCompact(act?.total_debit ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {formatUZSCompact(act?.total_credit ?? 0)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                          saldo > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {saldo > 0 ? '+' : ''}
                        {formatUZSCompact(saldo)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatUZSCompact(costM2)}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusText status={act?.status ?? 'DRAFT'} lang={lang} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-[#E2E6EC]">
          <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">
              {t('Фаол AI аудит огоҳлантиришлари', 'Active AI Audit Alerts', lang)}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('ai-hub')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F2942] hover:underline whitespace-nowrap shrink-0"
            >
              {t('AI Марказ', 'AI Hub', lang)}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {activeAlerts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {t('Барча аномалиялар бартараф этилган.', 'No unresolved audit anomalies for this filter.', lang)}
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E6EC]">
              {activeAlerts.map((alert) => {
                const proj = db.projects_objects.find((p) => p.id === alert.object_id);
                return (
                  <li key={alert.id} className="p-4 hover:bg-slate-50/60 transition-colors">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 mb-1">
                          <StatusText status={alert.severity} lang={lang} />
                          <span aria-hidden="true">·</span>
                          <span>{MODULE_NAMES[alert.module_origin]?.[lang] ?? alert.module_origin}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{proj?.code ?? alert.object_id}</span>
                        </div>
                        <div className="text-xs font-semibold text-slate-900">
                          {lang === 'uz' ? alert.title_uz : alert.title_en}
                        </div>
                        <div className="mt-1 text-xs text-slate-600 line-clamp-2">
                          {lang === 'uz' ? alert.description_uz : alert.description_en}
                        </div>
                        <div className="mt-2 font-mono text-xs text-red-700 tabular-nums font-medium">
                          {t('Хавф суммаси', 'Exposure', lang)}: {formatUZS(alert.financial_risk_sum)} UZS
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={resolvingId === alert.id}
                        onClick={() => onResolveAlert(alert.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-[#E2E6EC] text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                        aria-label={`${t('Ҳал қилинди деб белгилаш', 'Resolve alert', lang)}: ${alert.title_en}`}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        {resolvingId === alert.id
                          ? t('Сақланмоқда...', 'Saving...', lang)
                          : t('Ҳал қилиш', 'Resolve', lang)}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
