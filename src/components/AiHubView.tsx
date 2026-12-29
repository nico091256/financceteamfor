import React, { useState } from 'react';
import { safeJson } from '../utils/api';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Check, FileText, Send } from 'lucide-react';
import type { ErpDatabase, ErpSummary, Lang } from '../types/erp';
import { formatUZS } from '../utils/erpRules';
import { MODULE_NAMES, t } from '../utils/i18n';
import { StatusText } from './StatusText';

interface AiHubViewProps {
  db: ErpDatabase;
  summary: ErpSummary;
  lang: Lang;
  onResolveAlert: (id: string) => Promise<void>;
  resolvingId: string | null;
}

const QUICK_PROMPTS = {
  uz: [
    'Қайси объектда материал сарфи ва молиявий хавф энг юқори?',
    'Овқат ва транспорт харажатларидан бугун қанча тежаш мумкин?',
    'Акт сверки бўйича сальдо мусбат бўлган объектларни таҳлил қилинг.',
  ],
  en: [
    'Which project has the highest material variance and financial risk?',
    'How much can we save today from catering and transport anomalies?',
    'Summarize reconciliation debit-vs-KS2 exposure across all objects.',
  ],
};

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} className="font-semibold text-slate-900">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    )
  );
}

function renderFormattedAiText(text: string): React.ReactNode {
  return (
    <div className="space-y-1.5">
      {text.split('\n').map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1.5" />;
        if (line.startsWith('### ')) {
          return (
            <h3 key={idx} className="text-xs font-bold text-[#0F2942] uppercase tracking-wide pt-1">
              {renderInlineBold(line.slice(4))}
            </h3>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={idx} className="text-sm font-bold text-[#0F2942] pt-1">
              {renderInlineBold(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('- ')) {
          return (
            <div key={idx} className="pl-3 flex gap-1.5">
              <span className="text-slate-400">•</span>
              <span>{renderInlineBold(line.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

export function AiHubView({
  db,
  summary,
  lang,
  onResolveAlert,
  resolvingId,
}: AiHubViewProps) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [aiEngine, setAiEngine] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [alertFilter, setAlertFilter] = useState<'OPEN' | 'ALL'>('OPEN');

  const filteredAlerts =
    alertFilter === 'OPEN'
      ? db.ai_audit_alerts.filter((a) => !a.is_resolved)
      : db.ai_audit_alerts;

  const outlierChartData = summary.outliers.map((o) => {
    const proj = db.projects_objects.find((p) => p.id === o.object_id);
    return {
      name: proj?.code ?? o.object_name.slice(0, 8),
      fullName: o.object_name,
      costPerM2: Math.round(o.value / 1000),
      zScore: o.z_score,
      isOutlier: o.is_outlier,
    };
  });

  const medianM2 = summary.outliers[0]?.median ?? 0;

  async function askCopilot(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    setLoadingAi(true);
    setAiError(null);
    setAnswer(null);
    try {
      const res = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed, lang }),
      });
      const data = await safeJson<{ answer?: string; engine?: string; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'AI service returned an error.');
      }
      setAnswer(data.answer ?? '');
      setAiEngine(data.engine ?? null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI analyst.');
    } finally {
      setLoadingAi(false);
    }
  }

  async function runBrief() {
    setLoadingAi(true);
    setAiError(null);
    setAnswer(null);
    try {
      const res = await fetch('/api/ai/brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang }),
      });
      const data = await safeJson<{ brief?: string; engine?: string; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Brief generation failed.');
      }
      setAnswer(data.brief ?? '');
      setAiEngine(data.engine ?? null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate executive brief.');
    } finally {
      setLoadingAi(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    askCopilot(question);
  }

  return (
    <div className="space-y-6">
      {/* Top Split: AI Analyst Copilot + Statistical Outlier Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 bg-white border border-[#E2E6EC] p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {t('Молиявий AI Аналитик (CFO Copilot)', 'Financial AI Analyst (CFO Copilot)', lang)}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('Жонли ERP рақамлари асосида таҳлил ва кунлик аудит дайжести', 'Queries live ERP spend, anomalies, and reconciliation balances', lang)}
              </p>
            </div>
            <button
              type="button"
              disabled={loadingAi}
              onClick={runBrief}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              {t('Кунлик дайжест', 'Executive Brief', lang)}
            </button>
          </div>

          <div className="flex flex-wrap gap-2 mb-3">
            {QUICK_PROMPTS[lang].map((q) => (
              <button
                key={q}
                type="button"
                disabled={loadingAi}
                onClick={() => {
                  setQuestion(q);
                  askCopilot(q);
                }}
                className="text-left text-[11px] px-2.5 py-1.5 border border-[#E2E6EC] bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex gap-2 mb-4">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t(
                'Масалан: Қайси объектда таннарх медианадан энг юқори?',
                'Ask a financial question about live project costs or risks...',
                lang
              )}
              className="flex-1 min-w-0 px-3 py-2 text-xs border border-[#E2E6EC] bg-white text-slate-900"
            />
            <button
              type="submit"
              disabled={loadingAi || !question.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {loadingAi ? t('Таҳлил...', 'Analyzing...', lang) : t('Сўраш', 'Ask', lang)}
            </button>
          </form>

          <div className="flex-1 min-h-[160px] border border-[#E2E6EC] bg-[#F8FAFC] p-4 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap overflow-y-auto">
            {loadingAi ? (
              <div className="text-slate-500">
                {t('AI ядро маълумотларни таҳлил қилмоқда...', 'Analyzing live ERP financial snapshot...', lang)}
              </div>
            ) : aiError ? (
              <div className="text-red-700">
                <strong className="font-semibold">
                  {t('AI хизмати хатолиги:', 'AI service notice:', lang)}
                </strong>{' '}
                {aiError}
              </div>
            ) : answer ? (
              <div>
                {aiEngine && (
                  <div className="mb-2 inline-block px-2 py-0.5 text-[10px] font-mono bg-slate-200/70 text-slate-700">
                    engine: {aiEngine}
                  </div>
                )}
                {renderFormattedAiText(answer)}
              </div>
            ) : (
              <div className="text-slate-500">
                {t(
                  'Юқоридаги тезкор саволлардан бирини танланг ёки "Кунлик дайжест" тугмасини босинг.',
                  'Select a quick prompt above or click Executive Brief to analyze the current ERP ledger.',
                  lang
                )}
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-[#E2E6EC] p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              {t('1 м² таннарх аномалия детектори (Robust Z-Score)', 'Unit Cost Outlier Detector (Robust Z-Score)', lang)}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {t('Медиана', 'Median', lang)}: {formatUZS(medianM2)} UZS/m²
            </p>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={outlierChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E6EC" vertical={false} />
                <XAxis
                  dataKey="name"
                  interval={0}
                  tick={{ fontSize: 10, fill: '#475569', fontFamily: 'IBM Plex Mono' }}
                  axisLine={{ stroke: '#E2E6EC' }}
                  tickLine={false}
                />
                <YAxis tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'IBM Plex Mono' }} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  labelFormatter={(label) => {
                    const hit = outlierChartData.find((d) => d.name === label);
                    return hit ? hit.fullName : String(label);
                  }}
                  formatter={(v) => [`${formatUZS(Number(v) * 1000)} UZS/m²`, t('Таннарх', 'Cost/m²', lang)]}
                  contentStyle={{ borderRadius: '4px', border: '1px solid #E2E6EC', fontSize: '12px', fontFamily: 'IBM Plex Mono' }}
                />
                {medianM2 > 0 && (
                  <ReferenceLine
                    y={Math.round(medianM2 / 1000)}
                    stroke="#64748B"
                    strokeDasharray="4 4"
                  />
                )}
                <Bar dataKey="costPerM2" maxBarSize={36} radius={[2, 2, 0, 0]}>
                  {outlierChartData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={entry.isOutlier ? '#B91C1C' : '#0F2942'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 pt-3 border-t border-[#E2E6EC] space-y-1.5 text-xs">
            {summary.outliers.map((o) => (
              <div key={o.object_id} className="flex items-center justify-between gap-2">
                <span className="truncate text-slate-700">{o.object_name}</span>
                <span
                  className={`font-mono tabular-nums whitespace-nowrap ${
                    o.is_outlier ? 'text-red-700 font-semibold' : 'text-slate-600'
                  }`}
                >
                  z = {o.z_score > 0 ? `+${o.z_score}` : o.z_score}
                  {o.is_outlier ? ' (Outlier)' : ''}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Audit Alerts Registry */}
      <section className="bg-white border border-[#E2E6EC]">
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">
            {t('AI Аудит огоҳлантиришлари журнали', 'AI Audit Alerts Registry', lang)}
          </h2>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 border border-[#E2E6EC]">
            <button
              type="button"
              onClick={() => setAlertFilter('OPEN')}
              className={`px-3 py-1 text-xs font-medium whitespace-nowrap ${
                alertFilter === 'OPEN' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('Фаол', 'Open', lang)} ({summary.unresolved_alerts_count})
            </button>
            <button
              type="button"
              onClick={() => setAlertFilter('ALL')}
              className={`px-3 py-1 text-xs font-medium whitespace-nowrap ${
                alertFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('Барчаси', 'All', lang)} ({db.ai_audit_alerts.length})
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EC] text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">{t('Даража', 'Severity', lang)}</th>
                <th className="py-2.5 px-3">{t('Модуль', 'Module', lang)}</th>
                <th className="py-2.5 px-3">{t('Тавсиф', 'Finding', lang)}</th>
                <th className="py-2.5 px-3 text-right">{t('Хавф (UZS)', 'Risk Sum', lang)}</th>
                <th className="py-2.5 px-4 text-right">{t('Ҳолат / Амал', 'Status / Action', lang)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EC] text-xs">
              {filteredAlerts.map((alert) => (
                <tr key={alert.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4">
                    <StatusText status={alert.severity} lang={lang} />
                  </td>
                  <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                    {MODULE_NAMES[alert.module_origin]?.[lang] ?? alert.module_origin}
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-medium text-slate-900">
                      {lang === 'uz' ? alert.title_uz : alert.title_en}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {lang === 'uz' ? alert.description_uz : alert.description_en}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-red-700 whitespace-nowrap">
                    {formatUZS(alert.financial_risk_sum)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {alert.is_resolved ? (
                      <StatusText
                        status="APPROVED"
                        lang={lang}
                        customLabel={t('Ҳал қилинган', 'Resolved', lang)}
                      />
                    ) : (
                      <button
                        type="button"
                        disabled={resolvingId === alert.id}
                        onClick={() => onResolveAlert(alert.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] whitespace-nowrap disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('Ҳал қилиш', 'Resolve', lang)}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
