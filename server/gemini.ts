import { GoogleGenAI } from '@google/genai';
import type { ErpDatabase, ErpSummary, Lang } from '../src/types/erp';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in server environment (Settings > Secrets).'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

function buildContextSnapshot(db: ErpDatabase, summary: ErpSummary): string {
  const projects = db.projects_objects.map((p) => {
    const act = db.reconciliation_acts.find((a) => a.object_id === p.id);
    const costM2 =
      p.completed_area_m2 > 0 && act
        ? Math.round(act.total_debit / p.completed_area_m2)
        : 0;
    return {
      code: p.code,
      name: p.name,
      budget_uzs: p.budget_allocated,
      debit_uzs: act?.total_debit ?? 0,
      ks2_credit_uzs: act?.total_credit ?? 0,
      saldo_uzs: act?.closing_saldo ?? 0,
      three_way_match_pct: act?.three_way_match_rate ?? 0,
      cost_per_m2_uzs: costM2,
    };
  });

  const activeAlerts = db.ai_audit_alerts
    .filter((a) => !a.is_resolved)
    .map((a) => ({
      module: a.module_origin,
      severity: a.severity,
      title: a.title_uz,
      risk_uzs: a.financial_risk_sum,
    }));

  return JSON.stringify(
    {
      date: '2026-12-26',
      currency: 'UZS',
      kpis: {
        total_budget: summary.total_budget,
        total_spend: summary.total_spend,
        total_ks2: summary.total_ks2,
        net_saldo: summary.net_saldo,
        total_fot: summary.total_fot,
        total_food: summary.total_food,
        total_transport: summary.total_transport,
        total_materials: summary.total_materials,
        total_rbp_amortized: summary.total_rbp_amortized,
        total_rbp_remaining: summary.total_rbp_remaining,
        ghost_workers_blocked: summary.ghost_workers_blocked,
        active_risk_sum: summary.active_risk_sum,
      },
      projects,
      active_alerts: activeAlerts,
      outliers: summary.outliers,
    },
    null,
    2
  );
}

export async function askFinancialAnalyst(
  question: string,
  db: ErpDatabase,
  summary: ErpSummary,
  lang: Lang
): Promise<string> {
  const ai = getAiClient();
  const snapshot = buildContextSnapshot(db, summary);
  const languageDirective =
    lang === 'uz'
      ? 'Respond clearly in Uzbek (Cyrillic script, matching Discover Invest terminology like ФОТ, М-29, РБП 9720, Акт сверки, КС-2).'
      : 'Respond clearly in English while keeping Uzbek/accounting acronyms (FOT, M-29, RBP 9720, KS-2) accurate.';

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: [
      'You are the Executive Financial AI Analyst for Discover Invest Finishing Department ERP.',
      'Analyze strictly using the JSON financial snapshot provided below. Do not invent numbers.',
      'Be concise, executive-ready, structured with short headings or bullet points, and highlight concrete UZS savings and recommended actions.',
      languageDirective,
    ].join(' '),
    input: `LIVE ERP SNAPSHOT:\n${snapshot}\n\nUSER QUESTION:\n${question}`,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('AI service returned an empty response.');
  }
  return text;
}

export async function generateExecutiveBrief(
  db: ErpDatabase,
  summary: ErpSummary,
  lang: Lang
): Promise<string> {
  const question =
    lang === 'uz'
      ? 'Бугунги кун учун CFO ва бўлим бошлиғи ўринбосарига қисқа молиявий дайжест тузинг: (1) энг катта 3 та хавф ва суммаси, (2) объектлар бўйича таннарх оғиши, (3) зудлик билан қабул қилиниши керак бўлган 3 та қарор.'
      : 'Generate a concise daily Executive Financial Brief for the CFO and Deputy Head: (1) top 3 financial risks with exact UZS exposure, (2) cost-per-m2 deviations across projects, (3) 3 immediate control actions.';
  return askFinancialAnalyst(question, db, summary, lang);
}
