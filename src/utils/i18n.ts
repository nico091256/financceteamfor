import type { Lang, UserRole } from '../types/erp';

export const ROLE_LABELS: Record<
  UserRole,
  { uz: string; en: string; levelUz: string; levelEn: string; shortUz: string; shortEn: string }
> = {
  BRIGADIR: {
    uz: 'Бригадир (Foreman)',
    en: 'Foreman (Brigadir)',
    levelUz: '1-босқич: Киритиш',
    levelEn: 'Stage 1: Field Input',
    shortUz: 'Бригадир',
    shortEn: 'Foreman',
  },
  HR_OFFICER: {
    uz: 'Кадрлар бўлими (HR)',
    en: 'HR Officer',
    levelUz: '2-босқич: Назорат',
    levelEn: 'Stage 2: Control',
    shortUz: 'HR назорат',
    shortEn: 'HR Control',
  },
  WORK_COORDINATOR: {
    uz: 'Масъул иш юритувчи',
    en: 'Site Work Coordinator',
    levelUz: '2-босқич: Назорат',
    levelEn: 'Stage 2: Control',
    shortUz: 'Иш юритувчи',
    shortEn: 'Coordinator',
  },
  SITE_SUPERINTENDENT: {
    uz: 'Масъул иш бошқарувчи',
    en: 'Site Superintendent',
    levelUz: '2-босқич: Назорат',
    levelEn: 'Stage 2: Control',
    shortUz: 'Иш бошқарувчи',
    shortEn: 'Superintendent',
  },
  DEPUTY_HEAD_OF_DEPT: {
    uz: 'Бўлим бошлиғи ўринбосари',
    en: 'Deputy Head of Dept',
    levelUz: '2-босқич: Стратегик тасдиқ',
    levelEn: 'Stage 2: Strategic Approval',
    shortUz: 'Ўринбосар',
    shortEn: 'Deputy Head',
  },
  FINANCE_AND_CFO: {
    uz: 'Молия бўлими ва CFO',
    en: 'Finance & CFO',
    levelUz: 'Марказий аудит',
    levelEn: 'Central Audit & CFO',
    shortUz: 'Молия / CFO',
    shortEn: 'Finance / CFO',
  },
};

export const STATUS_LABELS: Record<string, { uz: string; en: string }> = {
  DRAFT: { uz: 'Қоралама', en: 'Draft' },
  SUBMITTED: { uz: 'Юборилган', en: 'Submitted' },
  HR_APPROVED: { uz: 'HR тасдиқлаган', en: 'HR Approved' },
  REJECTED: { uz: 'Рад этилган', en: 'Rejected' },
  PENDING: { uz: 'Кутилмоқда', en: 'Pending' },
  APPROVED: { uz: 'Тасдиқланган', en: 'Approved' },
  ANOMALY_FLAGGED: { uz: 'Аномалия', en: 'Anomaly' },
  DELIVERED: { uz: 'Етказилган', en: 'Delivered' },
  REQUESTED: { uz: 'Сўралган', en: 'Requested' },
  COMPLETED: { uz: 'Бажарилган', en: 'Completed' },
  LIMIT_EXCEEDED: { uz: 'Лимитдан ошган', en: 'Limit Exceeded' },
  DISPATCHED: { uz: 'Юборилган', en: 'Dispatched' },
  DEPUTY_VERIFIED: { uz: 'Ўринбосар текширган', en: 'Deputy Verified' },
  SIGNED: { uz: 'Имзоланган', en: 'Signed' },
  CONFLICT: { uz: 'Номувофиқлик', en: 'Conflict' },
  ACTIVE: { uz: 'Фаол', en: 'Active' },
  COMPLETING: { uz: 'Якунланмоқда', en: 'Completing' },
  PLANNED: { uz: 'Режада', en: 'Planned' },
  LOW: { uz: 'Паст', en: 'Low' },
  MEDIUM: { uz: 'Ўрта', en: 'Medium' },
  HIGH: { uz: 'Юқори', en: 'High' },
  CRITICAL: { uz: 'Критик', en: 'Critical' },
  LINEAR: { uz: 'Чизиқли (Муддат)', en: 'Linear' },
  PERCENTAGE_OF_COMPLETION: { uz: 'Бажарилган м² га кўра', en: 'By Area (m²)' },
  DAY: { uz: 'Кундузги (Я)', en: 'Day (Я)' },
  NIGHT: { uz: 'Тунги (Н)', en: 'Night (Н)' },
  HOLIDAY: { uz: 'Байрам (РВ)', en: 'Holiday (РВ)' },
  OVERTIME: { uz: 'Қўшимча (С)', en: 'Overtime (С)' },
};

export function labelStatus(status: string, lang: Lang): string {
  return STATUS_LABELS[status]?.[lang] ?? status;
}

export const MODULE_NAMES: Record<string, { uz: string; en: string }> = {
  TABEL: { uz: 'Табель / ФОТ', en: 'Timesheets' },
  FOOD: { uz: 'Овқат буюртмаси', en: 'Catering' },
  TRANSPORT: { uz: 'Транспорт', en: 'Transport' },
  MATERIAL: { uz: 'Материаллар (М-29)', en: 'Materials (M-29)' },
  RBP: { uz: 'РБП (9720)', en: 'RBP (9720)' },
  RECONCILIATION: { uz: 'Акт сверки', en: 'Reconciliation' },
};

export const t = (uz: string, en: string, lang: Lang): string => (lang === 'uz' ? uz : en);
