import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { ErpDatabase, Lang, ReconciliationStatus } from '../types/erp';
import { formatUZS } from '../utils/erpRules';
import { t } from '../utils/i18n';
import { StatusText } from './StatusText';

interface ReconciliationViewProps {
  db: ErpDatabase;
  selectedObjectId: string;
  lang: Lang;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function ReconciliationView({
  db,
  selectedObjectId,
  lang,
  onRefresh,
  onError,
}: ReconciliationViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows =
    selectedObjectId === 'ALL'
      ? db.reconciliation_acts
      : db.reconciliation_acts.filter((item) => item.object_id === selectedObjectId);

  async function updateStatus(id: string, status: ReconciliationStatus) {
    setBusyId(id);
    try {
      const res = await fetch(`/api/reconciliation/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to update reconciliation status.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#E2E6EC]">
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {t('Объектлар билан ўзаро ҳисоб-китоб солиштирмалари (Акт сверки)', 'Inter-Object Reconciliation Acts (Акт сверки)', lang)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('Қийматлар млн сўмда (аниқ суммалар 1C CSV экспортда). Дебет = ФОТ + Овқат + Транспорт + ТМЦ + РБП. Сальдо = Дебет − Кредит.', 'Values in million UZS (exact integers in 1C CSV export). Debit = FOT + Food + Transport + Mat. + RBP. Saldo = Debit − Credit.', lang)}
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <a
              href="/api/export/1c-csv"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#E2E6EC] text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t('1C CSV экспорт', 'Export 1C CSV', lang)}
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              {t('Чоп этиш', 'Print Act', lang)}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">{t('Объект / Давр', 'Project / Period', lang)}</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{t('ФОТ', 'FOT', lang)}</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{t('Овқат', 'Food', lang)}</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{t('Трансп.', 'Trans.', lang)}</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{t('ТМЦ', 'Mat.', lang)}</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{t('РБП', 'RBP', lang)}</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">{t('Дебет', 'Debit', lang)}</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">{t('КС-2', 'KS-2', lang)}</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">{t('Сальдо', 'Saldo', lang)}</th>
                <th className="py-2.5 px-3 whitespace-nowrap">{t('Ҳолат', 'Status', lang)}</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap no-print">{t('Тасдиқ', 'Action', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-xs">
              {rows.map((act) => {
                const proj = db.projects_objects.find((p) => p.id === act.object_id);
                const fmtM = (n: number) => (n / 1_000_000).toFixed(1).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
                return (
                  <tr key={act.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 whitespace-nowrap">{proj?.name ?? act.object_id}</div>
                      <div className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                        {act.period_end} · 3-Way {act.three_way_match_rate}%
                      </div>
                    </td>
                    <td title={`${formatUZS(act.debit_fot)} UZS`} className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {fmtM(act.debit_fot)}
                    </td>
                    <td title={`${formatUZS(act.debit_food)} UZS`} className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {fmtM(act.debit_food)}
                    </td>
                    <td title={`${formatUZS(act.debit_transport)} UZS`} className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {fmtM(act.debit_transport)}
                    </td>
                    <td title={`${formatUZS(act.debit_materials)} UZS`} className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {fmtM(act.debit_materials)}
                    </td>
                    <td title={`${formatUZS(act.debit_rbp)} UZS`} className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {fmtM(act.debit_rbp)}
                    </td>
                    <td title={`${formatUZS(act.total_debit)} UZS`} className="py-3 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {fmtM(act.total_debit)}
                    </td>
                    <td title={`${formatUZS(act.total_credit)} UZS`} className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {fmtM(act.total_credit)}
                    </td>
                    <td
                      title={`${formatUZS(act.closing_saldo)} UZS`}
                      className={`py-3 px-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        act.closing_saldo > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {act.closing_saldo > 0 ? '+' : ''}
                      {fmtM(act.closing_saldo)}
                    </td>
                    <td className="py-3 px-3">
                      <StatusText status={act.status} lang={lang} />
                    </td>
                    <td className="py-3 px-4 text-right no-print">
                      {act.status === 'DRAFT' || act.status === 'CONFLICT' ? (
                        <button
                          type="button"
                          disabled={busyId === act.id}
                          onClick={() => updateStatus(act.id, 'DEPUTY_VERIFIED')}
                          className="px-2.5 py-1 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
                        >
                          {t('Текшириш', 'Verify', lang)}
                        </button>
                      ) : act.status === 'DEPUTY_VERIFIED' ? (
                        <button
                          type="button"
                          disabled={busyId === act.id}
                          onClick={() => updateStatus(act.id, 'SIGNED')}
                          className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 whitespace-nowrap disabled:opacity-50"
                        >
                          {t('Имзолаш', 'Sign Act', lang)}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {t('Якунланган', 'Finalized', lang)}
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
