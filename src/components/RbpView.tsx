import { useState } from 'react';
import type { ErpDatabase, Lang } from '../types/erp';
import { calculateRbpWriteoff, formatUZS } from '../utils/erpRules';
import { safeJson } from '../utils/api';
import { labelStatus, t } from '../utils/i18n';
import { StatusText } from './StatusText';

interface RbpViewProps {
  db: ErpDatabase;
  selectedObjectId: string;
  lang: Lang;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
}

export function RbpView({
  db,
  selectedObjectId,
  lang,
  onRefresh,
  onError,
}: RbpViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows =
    selectedObjectId === 'ALL'
      ? db.rbp_accounts
      : db.rbp_accounts.filter((item) => item.object_id === selectedObjectId);

  const totalOrig = rows.reduce((s, r) => s + r.total_amount, 0);
  const totalAmort = rows.reduce((s, r) => s + r.amortized_amount, 0);
  const totalRem = rows.reduce((s, r) => s + r.remaining_balance, 0);

  async function runAction(url: string, method: 'PATCH' | 'POST', id: string) {
    setBusyId(id);
    try {
      const res = await fetch(url, { method });
      if (!res.ok) {
        const err = await safeJson<{ error?: string }>(res);
        throw new Error(err.error || 'RBP action failed.');
      }
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'RBP action failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 border border-[#E2E6EC] bg-white divide-y md:divide-y-0 md:divide-x divide-[#E2E6EC]">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {t('Бошланғич сумма (9720 счёт)', 'Original Deferred Total (Acct 9720)', lang)}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatUZS(totalOrig)}
            <span className="ml-1.5 text-xs font-normal text-slate-500">UZS</span>
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {t('Ҳисобдан чиқарилган (Амортизация)', 'Amortized to Date', lang)}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatUZS(totalAmort)}
            <span className="ml-1.5 text-xs font-normal text-slate-500">UZS</span>
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {t('Қолдиқ баланс (9720)', 'Remaining Deferred Balance', lang)}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#0F2942] tabular-nums">
            {formatUZS(totalRem)}
            <span className="ml-1.5 text-xs font-normal text-slate-500">UZS</span>
          </div>
        </div>
      </div>

      {/* Ledger Table */}
      <section className="bg-white border border-[#E2E6EC]">
        <div className="px-5 py-4 border-b border-[#E2E6EC]">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('РБП (Келажак давр харажатлари — ЎзР БҲМС 21, 9720 счёти)', 'RBP Deferred Expenses Register (NSBU 21, Account 9720)', lang)}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t('Бўлим бошлиғи ўринбосари тасдиғи билан чизиқли (муддат) ёки бажарилган м² улушига кўра автоматик списание.', 'Approved by Deputy Head using either Linear or Percentage-of-Completion (m²) monthly amortization.', lang)}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">{t('Счёт / Харажат номи', 'Account / Expense', lang)}</th>
                <th className="py-2.5 px-3">{t('Объект', 'Project', lang)}</th>
                <th className="py-2.5 px-3">{t('Амортизация усули', 'Method', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Қолдиқ (UZS)', 'Remaining', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Кейинги списание', 'Next Write-off', lang)}</th>
                <th className="py-2.5 px-3">{t('Тасдиқ', 'Deputy Approval', lang)}</th>
                <th className="py-2.5 px-4 text-right">{t('Амал', 'Action', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-xs">
              {rows.map((r) => {
                const proj = db.projects_objects.find((p) => p.id === r.object_id);
                const preview = calculateRbpWriteoff(
                  r.total_amount,
                  r.remaining_balance,
                  r.amortization_method,
                  r.months_total,
                  proj?.monthly_completed_m2 ?? 0,
                  proj?.total_area_m2 ?? 1
                );
                return (
                  <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{r.expense_name}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {r.account_code} · {r.start_date} — {r.end_date} ({r.months_total} ой)
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-700">{proj?.code ?? r.object_id}</td>
                    <td className="py-3 px-3">
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() =>
                          runAction(`/api/rbp/${r.id}/toggle-method`, 'PATCH', r.id)
                        }
                        className="text-xs font-medium text-[#0F2942] underline underline-offset-2 hover:text-[#1F4B73] whitespace-nowrap"
                      >
                        {labelStatus(r.amortization_method, lang)}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatUZS(r.remaining_balance)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatUZS(preview.writeoffAmount)}
                    </td>
                    <td className="py-3 px-3">
                      <StatusText
                        status={r.approved_by_deputy ? 'APPROVED' : 'PENDING'}
                        lang={lang}
                        customLabel={
                          r.approved_by_deputy
                            ? t('Тасдиқланган', 'Approved', lang)
                            : t('Кутилмоқда', 'Pending', lang)
                        }
                      />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!r.approved_by_deputy && (
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() =>
                              runAction(`/api/rbp/${r.id}/approve`, 'PATCH', r.id)
                            }
                            className="px-2.5 py-1 text-xs font-medium border border-[#E2E6EC] text-slate-700 hover:bg-slate-100 whitespace-nowrap disabled:opacity-50"
                          >
                            {t('Тасдиқлаш', 'Approve', lang)}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === r.id || r.remaining_balance <= 0}
                          onClick={() =>
                            runAction(`/api/rbp/${r.id}/writeoff`, 'POST', r.id)
                          }
                          className="px-2.5 py-1 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
                        >
                          {t('Списание', 'Post Write-off', lang)}
                        </button>
                      </div>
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
