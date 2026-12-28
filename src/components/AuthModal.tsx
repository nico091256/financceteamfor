import { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, Smartphone, X } from 'lucide-react';
import type { Lang, UserRole } from '../types/erp';
import { safeJson } from '../utils/api';
import { ROLE_LABELS, t } from '../utils/i18n';

export interface ClientAuthUser {
  id: string;
  full_name: string;
  phone: string;
  role: UserRole;
  object_id: string | null;
}

interface DemoAccount {
  id: string;
  full_name: string;
  phone: string;
  role: UserRole;
  demo_password: string;
}

interface AuthModalProps {
  lang: Lang;
  onClose: () => void;
  onAuthenticated: (token: string, user: ClientAuthUser) => void;
}

export function AuthModal({ lang, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [phone, setPhone] = useState('+998901000001');
  const [password, setPassword] = useState('demo123');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/demo-accounts')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.accounts) setDemoAccounts(data.accounts);
      })
      .catch(() => {});
  }, []);

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, password }),
      });
      const data = await safeJson<{ token: string; user: ClientAuthUser; error?: string; dev_otp?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'Login failed');
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp() {
    setBusy(true);
    setError(null);
    setDevOtpHint(null);
    try {
      const res = await fetch('/api/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const data = await safeJson<{ token: string; user: ClientAuthUser; error?: string; dev_otp?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'OTP request failed');
      setOtpSent(true);
      if (data.dev_otp) {
        setDevOtpHint(String(data.dev_otp));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP request failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, code: otpCode }),
      });
      const data = await safeJson<{ token: string; user: ClientAuthUser; error?: string; dev_otp?: string }>(res);
      if (!res.ok) throw new Error(data.error || 'OTP verification failed');
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md bg-white border border-[#E2E6EC] shadow-lg">
        <div className="px-5 py-3.5 border-b border-[#E2E6EC] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#0F2942]" />
            <h2 className="text-sm font-semibold text-slate-900">
              {t('JWT + OTP Тизимга кириш (RBAC)', 'JWT + OTP Sign In (RBAC)', lang)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 border border-[#E2E6EC] bg-[#F6F7F9] p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('password');
                setError(null);
              }}
              className={`py-1.5 flex items-center justify-center gap-1.5 ${
                mode === 'password' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {t('Пароль', 'Password', lang)}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('otp');
                setError(null);
              }}
              className={`py-1.5 flex items-center justify-center gap-1.5 ${
                mode === 'otp' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              {t('SMS / Telegram OTP', 'SMS / Telegram OTP', lang)}
            </button>
          </div>

          {error && (
            <div className="px-3 py-2 text-xs bg-red-50 border border-red-200 text-red-700">
              {error}
            </div>
          )}

          {mode === 'password' ? (
            <form onSubmit={handlePasswordLogin} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('Телефон рақами', 'Phone number', lang)}
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white focus:outline-none focus:border-[#0F2942]"
                  placeholder="+998901000001"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('Пароль', 'Password', lang)}
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white focus:outline-none focus:border-[#0F2942]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] disabled:opacity-50"
              >
                {busy ? t('Кирилмоқда...', 'Signing in...', lang) : t('JWT орқали кириш', 'Sign In with JWT', lang)}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('Телефон рақами', 'Phone number', lang)}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs border border-[#E2E6EC] bg-white focus:outline-none focus:border-[#0F2942]"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRequestOtp}
                    className="px-3 py-2 text-xs font-medium border border-[#E2E6EC] bg-slate-50 hover:bg-slate-100 whitespace-nowrap"
                  >
                    {t('Код олиш', 'Send OTP', lang)}
                  </button>
                </div>
              </div>

              {devOtpHint && (
                <div className="px-3 py-2 text-xs bg-amber-50 border border-amber-200 text-amber-800">
                  {t('Тест OTP коди:', 'Test OTP code:', lang)} <strong className="font-mono">{devOtpHint}</strong>
                </div>
              )}

              {otpSent && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {t('6 хонали OTP код', '6-digit OTP code', lang)}
                    </label>
                    <input
                      type="text"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full px-3 py-2 text-xs border border-[#E2E6EC] bg-white focus:outline-none focus:border-[#0F2942] font-mono"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2 text-xs font-medium bg-[#0F2942] text-white hover:bg-[#163858] disabled:opacity-50"
                  >
                    {busy ? t('Текширилмоқда...', 'Verifying...', lang) : t('OTP тасдиқлаш', 'Verify OTP', lang)}
                  </button>
                </>
              )}
            </form>
          )}

          {demoAccounts.length > 0 && (
            <div className="pt-3 border-t border-[#E2E6EC]">
              <p className="text-[11px] font-medium text-slate-500 mb-2">
                {t('Демо ҳисоблар (пароль: demo123):', 'Demo accounts (password: demo123):', lang)}
              </p>
              <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      setPhone(acc.phone);
                      setPassword(acc.demo_password);
                    }}
                    className="text-left px-2 py-1.5 border border-[#E2E6EC] hover:bg-slate-50 text-[11px]"
                  >
                    <div className="font-medium text-slate-800 truncate">{ROLE_LABELS[acc.role][lang]}</div>
                    <div className="text-slate-500 font-mono text-[10px]">{acc.phone}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
