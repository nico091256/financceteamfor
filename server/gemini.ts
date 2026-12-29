import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { ErpDatabase, ErpSummary, Lang } from '../src/types/erp';

export async function runPythonAiAnalyst(
  question: string,
  db: ErpDatabase,
  summary: ErpSummary,
  lang: Lang
): Promise<string | null> {
  const pythonExe = path.resolve(process.cwd(), '.venv', 'Scripts', 'python.exe');
  const scriptPath = path.resolve(process.cwd(), 'server', 'python_ai_analyst.py');
  if (!fs.existsSync(pythonExe) || !fs.existsSync(scriptPath)) {
    return null;
  }

  return new Promise((resolve) => {
    const child = spawn(pythonExe, [scriptPath], { windowsHide: true });
    let stdout = '';
    const timer = setTimeout(() => {
      child.kill();
      resolve(null);
    }, 6000);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || !stdout.trim()) {
        resolve(null);
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as { ok?: boolean; answer?: string };
        resolve(parsed.ok && parsed.answer ? parsed.answer : null);
      } catch {
        resolve(null);
      }
    });

    child.stdin.write(JSON.stringify({ db, summary, question, lang }));
    child.stdin.end();
  });
}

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
  const projects = db.projects_objects
    .map((p) => {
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
    })
    .filter((p) => p.debit_uzs > 0 || p.budget_uzs > 0)
    .slice(0, 20);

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

function formatUzs(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US').replaceAll(',', ' ')} UZS`;
}

function buildLocalAnalystFallback(
  question: string,
  db: ErpDatabase,
  summary: ErpSummary,
  lang: Lang
): string {
  const q = question.toLowerCase();
  const activeAlerts = db.ai_audit_alerts
    .filter((a) => !a.is_resolved)
    .sort((a, b) => b.financial_risk_sum - a.financial_risk_sum);

  const topProjects = db.projects_objects
    .map((p) => {
      const act = db.reconciliation_acts.find((a) => a.object_id === p.id);
      const costM2 =
        p.completed_area_m2 > 0 && act
          ? Math.round(act.total_debit / p.completed_area_m2)
          : 0;
      return {
        code: p.code,
        name: p.name,
        costM2,
        saldo: act?.closing_saldo ?? 0,
        match: act?.three_way_match_rate ?? 0,
      };
    })
    .sort((a, b) => b.costM2 - a.costM2);

  const topAlerts = activeAlerts.slice(0, 3);
  const topOutliers = summary.outliers.slice(0, 3);

  const focusLines: string[] = [];
  if (q.includes('фот') || q.includes('fot') || q.includes('табел') || q.includes('ишчи')) {
    focusLines.push(
      lang === 'uz'
        ? `- **ФОТ ва Табел назорати**: Жами ФОТ ${formatUzs(summary.total_fot)}, блокланган «ўлик жонлар» (ghost workers): ${summary.ghost_workers_blocked} та.`
        : `- **FOT & Timesheet Control**: Total FOT is ${formatUzs(summary.total_fot)}, blocked ghost workers: ${summary.ghost_workers_blocked}.`
    );
  }
  if (q.includes('овқат') || q.includes('food') || q.includes('порц')) {
    focusLines.push(
      lang === 'uz'
        ? `- **Овқат буюртмалари**: Жами овқат харажати ${formatUzs(summary.total_food)}. 09:30 cut-off ва HR тасдиқлаган ишчилар сони билан автоматик солиштирув фаол.`
        : `- **Food Orders**: Total food spend is ${formatUzs(summary.total_food)}. Cutoff (09:30) and HR-verified headcount cross-checks are active.`
    );
  }
  if (q.includes('транспорт') || q.includes('техник') || q.includes('рейс')) {
    focusLines.push(
      lang === 'uz'
        ? `- **Транспорт самарадорлиги**: Жами транспорт харажати ${formatUzs(summary.total_transport)}. Бўш қатнов ва юкланиш коэффициенти бўйича аномалиялар кузатилмоқда.`
        : `- **Transport Efficiency**: Total transport spend is ${formatUzs(summary.total_transport)}. Load-factor anomalies are tracked automatically.`
    );
  }
  if (q.includes('м-29') || q.includes('m-29') || q.includes('материал')) {
    focusLines.push(
      lang === 'uz'
        ? `- **Материаллар (М-29)**: Жами материал харажати ${formatUzs(summary.total_materials)}. Нормативдан ортиқ сарфлар блокланади.`
        : `- **Materials (M-29)**: Total material spend is ${formatUzs(summary.total_materials)}. Over-norm write-offs are flagged.`
    );
  }
  if (q.includes('рбп') || q.includes('9720') || q.includes('rbp')) {
    focusLines.push(
      lang === 'uz'
        ? `- **РБП (9720 счёти)**: Амортизация қилинган ${formatUzs(summary.total_rbp_amortized)}, қолдиқ баланс ${formatUzs(summary.total_rbp_remaining)}.`
        : `- **RBP (Account 9720)**: Amortized ${formatUzs(summary.total_rbp_amortized)}, remaining balance ${formatUzs(summary.total_rbp_remaining)}.`
    );
  }

  if (lang === 'uz') {
    return [
      '### Тест режимидаги AI Молиявий Таҳлил (Локал таҳлилчи)',
      '',
      '**1. Умумий молиявий ҳолат:**',
      `- Тасдиқланган бюджет: **${formatUzs(summary.total_budget)}**`,
      `- Жами харажат (Дебет): **${formatUzs(summary.total_spend)}** | КС-2 (Кредит): **${formatUzs(summary.total_ks2)}**`,
      `- Соф сальдо: **${formatUzs(summary.net_saldo)}** | Фаол молиявий хавф суммаси: **${formatUzs(summary.active_risk_sum)}**`,
      `- Блокланган «ўлик жонлар» (Ghost workers): **${summary.ghost_workers_blocked} та**`,
      '',
      ...(focusLines.length > 0 ? ['**Сўров бўйича мақсадли таҳлил:**', ...focusLines, ''] : []),
      '**2. Энг катта хавфлар (Top 3):**',
      ...(topAlerts.length > 0
        ? topAlerts.map(
            (a, i) =>
              `${i + 1}. [${a.severity}] **${a.module_origin}**: ${a.title_uz} — хавф: **${formatUzs(a.financial_risk_sum)}**`
          )
        : ['- Фаол молиявий хавфлар топилмади.']),
      '',
      '**3. Объектлар бўйича таннарх (1 м²):**',
      ...topProjects.slice(0, 5).map(
        (p) =>
          `- **${p.code}** (${p.name}): **${formatUzs(p.costM2)} / м²**, 3-way match: **${p.match}%**, сальдо: **${formatUzs(p.saldo)}**`
      ),
      ...(topOutliers.length > 0
        ? [
            '',
            '**4. Статистик оғишлар (Z-score Outliers):**',
            ...topOutliers.map(
              (o) =>
                `- ${o.object_name} (${o.metric}): ${formatUzs(o.value)} (медиана: ${formatUzs(o.median)}, Z=${o.z_score.toFixed(2)})`
            ),
          ]
        : []),
      '',
      '**Тавсия этиладиган тезкор қарорлар:**',
      '1. HR томонидан тасдиқланмаган табеллар ва овқат/транспорт фарқларини ёпиш орқали фаол хавфни камайтириш.',
      '2. 1 м² таннархи энг юқори объектларда М-29 ортиқча сарфи ва транспорт тарифларини қайта текшириш.',
      '3. Акт сверкида 3-way match 95% дан паст объектлар бўйича КС-2 ёпилишини тезлаштириш.',
    ].join('\n');
  }

  return [
    '### Test-Mode AI Financial Analysis (Local Analyst)',
    '',
    '**1. Financial Snapshot:**',
    `- Allocated Budget: **${formatUzs(summary.total_budget)}**`,
    `- Total Spend (Debit): **${formatUzs(summary.total_spend)}** | KS-2 (Credit): **${formatUzs(summary.total_ks2)}**`,
    `- Net Saldo: **${formatUzs(summary.net_saldo)}** | Active Risk Exposure: **${formatUzs(summary.active_risk_sum)}**`,
    `- Ghost Workers Blocked: **${summary.ghost_workers_blocked}**`,
    '',
    ...(focusLines.length > 0 ? ['**Targeted Analysis:**', ...focusLines, ''] : []),
    '**2. Top 3 Financial Risks:**',
    ...(topAlerts.length > 0
      ? topAlerts.map(
          (a, i) =>
            `${i + 1}. [${a.severity}] **${a.module_origin}**: ${a.title_en} — exposure: **${formatUzs(a.financial_risk_sum)}**`
        )
      : ['- No active financial alerts.']),
    '',
    '**3. Cost per m² by Project:**',
    ...topProjects.slice(0, 5).map(
      (p) =>
        `- **${p.code}** (${p.name}): **${formatUzs(p.costM2)} / m²**, 3-way match: **${p.match}%**, saldo: **${formatUzs(p.saldo)}**`
    ),
    '',
    '**Recommended Actions:**',
    '1. Resolve pending HR timesheet mismatches to eliminate food/transport over-billing.',
    '2. Audit M-29 material overruns on the highest cost-per-m² projects.',
    '3. Accelerate KS-2 sign-offs on projects below 95% 3-way match.',
  ].join('\n');
}

export interface AiAnalysisResult {
  text: string;
  engine: 'python-ai-analyst' | 'gemini' | 'local-fallback';
}

export async function askFinancialAnalyst(
  question: string,
  db: ErpDatabase,
  summary: ErpSummary,
  lang: Lang
): Promise<AiAnalysisResult> {
  if (process.env.AI_PREFER_GEMINI !== 'true') {
    const pyAnswer = await runPythonAiAnalyst(question, db, summary, lang);
    if (pyAnswer) {
      return { text: pyAnswer, engine: 'python-ai-analyst' };
    }
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const pyAnswer = await runPythonAiAnalyst(question, db, summary, lang);
    if (pyAnswer) {
      return { text: pyAnswer, engine: 'python-ai-analyst' };
    }
    return { text: buildLocalAnalystFallback(question, db, summary, lang), engine: 'local-fallback' };
  }

  try {
    const ai = getAiClient();
    const snapshot = buildContextSnapshot(db, summary);
    const languageDirective =
      lang === 'uz'
        ? 'Respond clearly in Uzbek (Cyrillic script, matching Discover Invest terminology like ФОТ, М-29, РБП 9720, Акт сверки, КС-2).'
        : 'Respond clearly in English while keeping Uzbek/accounting acronyms (FOT, M-29, RBP 9720, KS-2) accurate.';

    const interaction = await Promise.race([
      ai.interactions.create({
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
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini API timeout')), 7500)
      ),
    ]);

    const text = interaction.output_text?.trim();
    if (!text) {
      const pyAnswer = await runPythonAiAnalyst(question, db, summary, lang);
      return pyAnswer
        ? { text: pyAnswer, engine: 'python-ai-analyst' }
        : { text: buildLocalAnalystFallback(question, db, summary, lang), engine: 'local-fallback' };
    }
    return { text, engine: 'gemini' };
  } catch {
    const pyAnswer = await runPythonAiAnalyst(question, db, summary, lang);
    return pyAnswer
      ? { text: pyAnswer, engine: 'python-ai-analyst' }
      : { text: buildLocalAnalystFallback(question, db, summary, lang), engine: 'local-fallback' };
  }
}

export async function generateExecutiveBrief(
  db: ErpDatabase,
  summary: ErpSummary,
  lang: Lang
): Promise<AiAnalysisResult> {
  const question =
    lang === 'uz'
      ? 'Бугунги кун учун CFO ва бўлим бошлиғи ўринбосарига қисқа молиявий дайжест тузинг: (1) энг катта 3 та хавф ва суммаси, (2) объектлар бўйича таннарх оғиши, (3) зудлик билан қабул қилиниши керак бўлган 3 та қарор.'
      : 'Generate a concise daily Executive Financial Brief for the CFO and Deputy Head: (1) top 3 financial risks with exact UZS exposure, (2) cost-per-m2 deviations across projects, (3) 3 immediate control actions.';
  return askFinancialAnalyst(question, db, summary, lang);
}
