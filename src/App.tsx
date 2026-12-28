import { useCallback, useEffect, useState } from 'react';
import {
  BrainCircuit,
  CalendarClock,
  FileSpreadsheet,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  Truck,
  UtensilsCrossed,
  WalletCards,
  X,
} from 'lucide-react';
import type { ErpDatabase, ErpSummary, Lang, UserRole } from './types/erp';
import { safeJson } from './utils/api';
import { ROLE_LABELS, t } from './utils/i18n';
import { AuthModal, type ClientAuthUser } from './components/AuthModal';
import { ExecutiveView } from './components/ExecutiveView';
import { TimesheetsView } from './components/TimesheetsView';
import { FoodOrdersView } from './components/FoodOrdersView';
import { TransportView } from './components/TransportView';
import { MaterialsView } from './components/MaterialsView';
import { RbpView } from './components/RbpView';
import { ReconciliationView } from './components/ReconciliationView';
import { AiHubView } from './components/AiHubView';
import { ArchitectureView } from './components/ArchitectureView';

type NavTab =
  | 'overview'
  | 'timesheets'
  | 'food'
  | 'transport'
  | 'materials'
  | 'rbp'
  | 'reconciliation'
  | 'ai-hub'
  | 'architecture';

interface NavItem {
  id: NavTab;
  uz: string;
  en: string;
  icon: typeof LayoutDashboard;
  group: 'main' | 'modules' | 'system';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', uz: 'Бошқарув панели', en: 'Executive Overview', icon: LayoutDashboard, group: 'main' },
  { id: 'ai-hub', uz: 'AI Бошқарув Маркази', en: 'AI Control Hub', icon: BrainCircuit, group: 'main' },
  { id: 'timesheets', uz: '01. Табель (ФОТ)', en: '01. Timesheets (FOT)', icon: CalendarClock, group: 'modules' },
  { id: 'food', uz: '02. Овқат буюртмалари', en: '02. Catering Orders', icon: UtensilsCrossed, group: 'modules' },
  { id: 'transport', uz: '03. Транспорт', en: '03. Transport', icon: Truck, group: 'modules' },
  { id: 'materials', uz: '04. Материаллар (М-29)', en: '04. Materials (M-29)', icon: PackageCheck, group: 'modules' },
  { id: 'rbp', uz: '05. РБП (9720)', en: '05. RBP (9720)', icon: WalletCards, group: 'modules' },
  { id: 'reconciliation', uz: '06. Акт сверки', en: '06. Reconciliation', icon: FileSpreadsheet, group: 'modules' },
  { id: 'architecture', uz: 'Роллар ва Архитектура', en: 'Roles & Blueprint', icon: Layers, group: 'system' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [lang, setLang] = useState<Lang>('uz');
  const [role, setRole] = useState<UserRole>('FINANCE_AND_CFO');
  const [selectedObjectId, setSelectedObjectId] = useState<string>('ALL');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [db, setDb] = useState<ErpDatabase | null>(null);
  const [summary, setSummary] = useState<ErpSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem('erp_jwt_token') : null
  );
  const [authUser, setAuthUser] = useState<ClientAuthUser | null>(null);

  useEffect(() => {
    const origFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
      if (authToken && url.startsWith('/api/')) {
        const headers = new Headers(init?.headers || {});
        if (!headers.has('Authorization')) {
          headers.set('Authorization', `Bearer ${authToken}`);
        }
        return origFetch(input, { ...init, headers });
      }
      return origFetch(input, init);
    };
    return () => {
      window.fetch = origFetch;
    };
  }, [authToken]);

  useEffect(() => {
    if (!authToken) {
      setAuthUser(null);
      return;
    }
    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.authenticated && data.user) {
          setAuthUser(data.user);
          setRole(data.user.role);
        } else {
          window.localStorage.removeItem('erp_jwt_token');
          setAuthToken(null);
          setAuthUser(null);
        }
      })
      .catch(() => {});
  }, [authToken]);

  const fetchErp = useCallback(async (objId: string) => {
    try {
      const qs = objId !== 'ALL' ? `?objectId=${encodeURIComponent(objId)}` : '';
      const res = await fetch(`/api/erp${qs}`);
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      const json = await safeJson<{ data: ErpDatabase; summary: ErpSummary }>(res);
      setDb(json.data);
      setSummary(json.summary);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load ERP data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchErp(selectedObjectId);
  }, [fetchErp, selectedObjectId]);

  const handleRefresh = useCallback(async () => {
    await fetchErp(selectedObjectId);
  }, [fetchErp, selectedObjectId]);

  const handleResolveAlert = useCallback(
    async (id: string) => {
      setResolvingId(id);
      try {
        const res = await fetch(`/api/alerts/${id}/resolve`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role }),
        });
        if (!res.ok) {
          throw new Error('Failed to resolve alert.');
        }
        await fetchErp(selectedObjectId);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to resolve alert.');
      } finally {
        setResolvingId(null);
      }
    },
    [fetchErp, role, selectedObjectId]
  );

  const handleResetDemo = useCallback(async () => {
    try {
      const res = await fetch('/api/erp/reset', { method: 'POST' });
      if (!res.ok) throw new Error('Reset failed.');
      await fetchErp(selectedObjectId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reset failed.');
    }
  }, [fetchErp, selectedObjectId]);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  function renderSidebarContent() {
    const groups: Array<{ key: NavItem['group']; labelUz: string; labelEn: string }> = [
      { key: 'main', labelUz: 'Асосий', labelEn: 'Executive' },
      { key: 'modules', labelUz: '6 та модуль', labelEn: '6 Automated Modules' },
      { key: 'system', labelUz: 'Спецификация', labelEn: 'Specification' },
    ];

    return (
      <div className="flex flex-col h-full bg-white border-r border-[#E2E6EC]">
        {/* Brand */}
        <div className="h-14 px-5 border-b border-[#E2E6EC] flex items-center justify-between gap-2">
          <div className="font-display text-sm font-bold tracking-tight text-[#0F2942] whitespace-nowrap">
            Discover Invest
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
            aria-label={t('Менюни ёпиш', 'Close menu', lang)}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-5" aria-label={t('Асосий навигация', 'Main navigation', lang)}>
          {groups.map((grp) => (
            <div key={grp.key}>
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400">
                {t(grp.labelUz, grp.labelEn, lang)}
              </div>
              <ul className="space-y-0.5">
                {NAV_ITEMS.filter((i) => i.group === grp.key).map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium text-left transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#0F2942] text-white'
                            : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t(item.uz, item.en, lang)}</span>
                        {item.id === 'ai-hub' && summary && summary.unresolved_alerts_count > 0 && (
                          <span
                            className={`ml-auto font-mono text-[11px] tabular-nums ${
                              active ? 'text-amber-300' : 'text-red-700 font-semibold'
                            }`}
                          >
                            {summary.unresolved_alerts_count}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer: Auth, Role Perspective & Language Toggle */}
        <div className="p-3 border-t border-[#E2E6EC] space-y-3">
          {authUser ? (
            <div className="px-2.5 py-2 bg-slate-50 border border-[#E2E6EC] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3 w-3 shrink-0" />
                  <span className="truncate">{authUser.full_name}</span>
                </div>
                <div className="text-[10px] font-mono text-slate-500 truncate">{authUser.phone}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  window.localStorage.removeItem('erp_jwt_token');
                  setAuthToken(null);
                  setAuthUser(null);
                }}
                className="p-1 text-slate-500 hover:text-red-600"
                title={t('Чиқиш', 'Sign out', lang)}
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full py-1.5 px-2.5 text-xs font-medium border border-[#0F2942] text-[#0F2942] hover:bg-slate-50 flex items-center justify-center gap-1.5"
            >
              <LogIn className="h-3.5 w-3.5" />
              {t('Кириш (JWT / OTP)', 'Sign In (JWT / OTP)', lang)}
            </button>
          )}
          <div>
            <label htmlFor="role-select" className="block text-[11px] font-medium text-slate-500 mb-1">
              {t('Фаол роль', 'Role View', lang)}
            </label>
            <select
              id="role-select"
              value={role}
              disabled={Boolean(authUser)}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full px-2.5 py-1.5 text-xs border border-[#E2E6EC] bg-white text-slate-900 disabled:bg-slate-100"
            >
              {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                <option key={r} value={r}>
                  {lang === 'uz' ? ROLE_LABELS[r].shortUz : ROLE_LABELS[r].shortEn}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center border border-[#E2E6EC] bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setLang('uz')}
                className={`px-2 py-1 text-[11px] font-medium ${
                  lang === 'uz' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                ЎЗ
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-1 text-[11px] font-medium ${
                  lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 transition-colors"
              title={t('Намуна маълумотларни қайта тиклаш', 'Reset demo data', lang)}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              {t('Тиклаш', 'Reset', lang)}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F6F7F9] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[252px] shrink-0 sticky top-0 h-screen no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <button
            type="button"
            aria-label={t('Менюни ёпиш', 'Close backdrop', lang)}
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-900/40"
          />
          <aside className="relative w-[264px] max-w-[85vw] h-full z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Minimal Enterprise Top Bar */}
        <header className="h-14 bg-white border-b border-[#E2E6EC] px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900"
              aria-label={t('Менюни очиш', 'Open menu', lang)}
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
              <span className="hidden sm:inline whitespace-nowrap">
                {t('Пардозлаш бўлими', 'Finishing Dept', lang)}
              </span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="text-sm font-semibold text-slate-900 truncate">
                {t(currentNav.uz, currentNav.en, lang)}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label htmlFor="object-filter" className="sr-only">
              {t('Объект филтри', 'Filter by project', lang)}
            </label>
            <select
              id="object-filter"
              value={selectedObjectId}
              onChange={(e) => setSelectedObjectId(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-[#E2E6EC] bg-white text-slate-800 max-w-[140px] sm:max-w-[220px]"
            >
              <option value="ALL">
                {t('Барча объектлар', 'All Projects', lang)} ({db?.projects_objects.length ?? 0})
              </option>
              {db?.projects_objects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setActiveTab('ai-hub')}
              className="hidden sm:inline-flex items-center px-3.5 py-1.5 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] transition-colors whitespace-nowrap shrink-0"
            >
              {t('AI Таҳлил', 'AI Analysis', lang)}
            </button>
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {errorMsg && (
            <div
              role="alert"
              className="mb-5 px-4 py-3 border border-red-200 bg-red-50 text-xs text-red-800 flex items-center justify-between gap-4"
            >
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-red-700 font-medium hover:underline whitespace-nowrap"
              >
                {t('Ёпиш', 'Dismiss', lang)}
              </button>
            </div>
          )}

          {loading || !db || !summary ? (
            <div className="bg-white border border-[#E2E6EC] p-8 text-sm text-slate-500">
              {t('Тизим маълумотлари юкланмоқда...', 'Loading Finishing AI ERP ledger...', lang)}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <ExecutiveView
                  db={db}
                  summary={summary}
                  selectedObjectId={selectedObjectId}
                  lang={lang}
                  onNavigate={(tab) => setActiveTab(tab as NavTab)}
                  onResolveAlert={handleResolveAlert}
                  resolvingId={resolvingId}
                />
              )}
              {activeTab === 'timesheets' && (
                <TimesheetsView
                  db={db}
                  selectedObjectId={selectedObjectId}
                  lang={lang}
                  onRefresh={handleRefresh}
                  onError={setErrorMsg}
                />
              )}
              {activeTab === 'food' && (
                <FoodOrdersView
                  db={db}
                  selectedObjectId={selectedObjectId}
                  lang={lang}
                  onRefresh={handleRefresh}
                  onError={setErrorMsg}
                />
              )}
              {activeTab === 'transport' && (
                <TransportView
                  db={db}
                  selectedObjectId={selectedObjectId}
                  lang={lang}
                  onRefresh={handleRefresh}
                  onError={setErrorMsg}
                />
              )}
              {activeTab === 'materials' && (
                <MaterialsView
                  db={db}
                  selectedObjectId={selectedObjectId}
                  lang={lang}
                  onRefresh={handleRefresh}
                  onError={setErrorMsg}
                />
              )}
              {activeTab === 'rbp' && (
                <RbpView
                  db={db}
                  selectedObjectId={selectedObjectId}
                  lang={lang}
                  onRefresh={handleRefresh}
                  onError={setErrorMsg}
                />
              )}
              {activeTab === 'reconciliation' && (
                <ReconciliationView
                  db={db}
                  selectedObjectId={selectedObjectId}
                  lang={lang}
                  onRefresh={handleRefresh}
                  onError={setErrorMsg}
                />
              )}
              {activeTab === 'ai-hub' && (
                <AiHubView
                  db={db}
                  summary={summary}
                  lang={lang}
                  onResolveAlert={handleResolveAlert}
                  resolvingId={resolvingId}
                />
              )}
              {activeTab === 'architecture' && <ArchitectureView lang={lang} />}
            </>
          )}
        </main>
      </div>

      {authModalOpen && (
        <AuthModal
          lang={lang}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={(token, user) => {
            window.localStorage.setItem('erp_jwt_token', token);
            setAuthToken(token);
            setAuthUser(user);
            setRole(user.role);
          }}
        />
      )}
    </div>
  );
}
