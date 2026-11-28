import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  KeyRound,
  Landmark,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type { AuthSession, CompanyWorkspaceState, Locale } from '../types/seola';
import { getCopy } from '../data/i18n';

interface EstablishmentSummary {
  id: string;
  nameAr: string;
  nameEn: string;
  crNumber: string;
  sectorAr: string;
  sectorEn: string;
}

interface PortalLoginViewProps {
  locale: Locale;
  onAuthenticated: (
    session: AuthSession,
    workspaces: Record<string, CompanyWorkspaceState>
  ) => void;
  onOpenOnboardingCopilot: () => void;
  onStartCopilotPath?: (path: 'new_customer' | 'live_demo') => void;
}

export function PortalLoginView({
  locale,
  onAuthenticated,
  onOpenOnboardingCopilot,
  onStartCopilotPath,
}: PortalLoginViewProps) {
  const t = getCopy(locale).login;
  const isRtl = locale === 'ar';
  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  const [tab, setTab] = useState<'sme' | 'bank' | 'register'>('sme');
  const [establishments, setEstablishments] = useState<EstablishmentSummary[]>([]);
  const [crInput, setCrInput] = useState('1482910');
  const [smePin, setSmePin] = useState('');
  const [officerId, setOfficerId] = useState('NBO-CR-4082');

  // Registration state
  const [regNameAr, setRegNameAr] = useState('');
  const [regNameEn, setRegNameEn] = useState('');
  const [regCr, setRegCr] = useState('');
  const [regSector, setRegSector] = useState(
    locale === 'ar' ? 'الخدمات التجارية — مسقط' : 'Commercial Services — Muscat'
  );
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('+968 9');
  const [regBalance, setRegBalance] = useState('2500');
  const [regPin, setRegPin] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/establishments')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.establishments) {
          setEstablishments(data.establishments);
        }
      })
      .catch(() => {
        // Non-fatal directory load
      });
    return () => {
      active = false;
    };
  }, []);

  const isSeededCr = crInput.trim() === '1482910' || crInput.trim() === '2094418';

  const handleLoginWithIdentifier = async (
    mode: 'sme' | 'bank' | 'dual',
    identifierOverride?: string
  ) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          identifier:
            identifierOverride ?? (mode === 'bank' ? officerId.trim() : crInput.trim()),
          pin: mode === 'sme' && smePin.trim() ? smePin.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Authentication failed');
        setLoading(false);
        return;
      }
      onAuthenticated(data.session, data.workspaces);
    } catch {
      setErrorMsg(
        locale === 'ar'
          ? 'تعذر الاتصال بخادم البوابة المصرفية. يرجى التحقق من تشغيل الخادم.'
          : 'Unable to reach authentication service.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = (mode: 'sme' | 'bank' | 'dual') =>
    handleLoginWithIdentifier(mode);

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register-sme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nameAr: regNameAr,
          nameEn: regNameEn || regNameAr,
          crNumber: regCr,
          sectorAr: regSector,
          ownerEmail: regEmail,
          ownerPhone: regPhone,
          openingBalanceOmr: Number(regBalance),
          pin: regPin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Registration failed');
        setLoading(false);
        return;
      }
      onAuthenticated(data.session, data.workspaces);
    } catch {
      setErrorMsg(
        locale === 'ar'
          ? 'تعذر إتمام تسجيل المنشأة في الخادم.'
          : 'Unable to register establishment on the server.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="pt-28 sm:pt-32 pb-16 px-4 sm:px-6 max-w-4xl mx-auto">
      <div className="gl-glass-panel rounded-[32px] p-6 sm:p-10 shadow-2xl shadow-slate-950/10">
        {/* Official Portal Header */}
        <div className="text-center max-w-2xl mx-auto mb-8 space-y-3">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EFF6FF] dark:bg-[#0C2142] border border-[#BFDBFE] dark:border-[#1D4ED8]/40 text-[#0F52BA] dark:text-blue-300 text-xs font-bold">
            <ShieldCheck className="w-4 h-4" />
            <span>{t.badge}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#0A192F] dark:text-[#F8FAFC] leading-snug">
            {t.title}
          </h1>
          <p className="text-xs sm:text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
            {t.subtitle}
          </p>

          {/* Two-Path Welcome & Interactive Choice Cards */}
          <div className="pt-4 space-y-3 text-start">
            <div className="text-center text-sm sm:text-base font-extrabold text-[#0A192F] dark:text-white">
              {locale === 'ar'
                ? 'أهلاً بك في Seola AI من بنك عُمان الوطني! كيف تود البدء اليوم؟'
                : 'Welcome to Seola AI by National Bank of Oman! How would you like to start today?'}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => {
                  if (onStartCopilotPath) {
                    onStartCopilotPath('new_customer');
                  } else {
                    onOpenOnboardingCopilot();
                  }
                }}
                data-testid="login-choice-new-customer"
                className="text-start rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-[#0F52BA] to-[#1A66D6] text-white shadow-lg shadow-[#0F52BA]/25 hover:brightness-105 transition-all cursor-pointer active:scale-[0.99]"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-0.5 rounded-full bg-white/20 text-white">
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>{locale === 'ar' ? 'المسار الأول · عميل جديد' : 'Path 1 · New SME'}</span>
                  </span>
                  <ArrowIcon className="w-4 h-4 text-white/90 shrink-0" />
                </div>
                <div className="text-sm sm:text-base font-black leading-snug">
                  {locale === 'ar'
                    ? 'أنا عميل جديد (تسجيل منشأتي من الصفر)'
                    : 'New Customer (Register My Company from Scratch)'}
                </div>
                <p className="mt-1.5 text-xs text-blue-50 leading-relaxed">
                  {locale === 'ar'
                    ? 'إنشاء ملف شركة جديد خطوة بخطوة وحفظه في قاعدة البيانات.'
                    : 'Create a brand-new company profile step-by-step and save it to the database.'}
                </p>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => void handleLoginWithIdentifier('dual', '1482910')}
                data-testid="login-choice-live-demo"
                className="text-start rounded-2xl p-4 sm:p-5 border-2 border-[#008751] bg-[#ECFDF5] dark:bg-[#052E1F]/85 text-[#0A192F] dark:text-white hover:bg-[#D1FAE5] dark:hover:bg-[#064E3B] shadow-md shadow-[#008751]/15 transition-all cursor-pointer active:scale-[0.99] disabled:opacity-60"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-0.5 rounded-full bg-[#008751] text-white">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{locale === 'ar' ? 'المسار الثاني · Live Demo' : 'Path 2 · Live Demo'}</span>
                  </span>
                  <ArrowIcon className="w-4 h-4 text-[#008751] dark:text-emerald-300 shrink-0" />
                </div>
                <div className="text-sm sm:text-base font-black leading-snug">
                  {locale === 'ar'
                    ? 'تجربة الديمو الكاملة (استعراض آلية الوكيل)'
                    : 'Full Live Demo Mode (Agentic Workflow)'}
                </div>
                <p className="mt-1.5 text-xs text-[#065F46] dark:text-emerald-200 leading-relaxed">
                  {locale === 'ar'
                    ? 'دخول فوري بسيناريو واقعي جاهز لمشاهدة الرصد الذاتي والاعتماد المزدوج.'
                    : 'Instant access with a pre-configured scenario to watch autonomous monitoring & dual approval.'}
                </p>
              </button>
            </div>
          </div>
        </div>

        {/* Role / Onboarding Mode Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-7">
          <button
            type="button"
            onClick={() => {
              setTab('sme');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-2 py-3 px-4 rounded-2xl text-xs sm:text-sm font-bold border transition-all ${
              tab === 'sme'
                ? 'bg-[#0F52BA] text-white border-[#0F52BA] shadow-md shadow-[#0F52BA]/25'
                : 'bg-white/85 dark:bg-[#0C1D3A] border-slate-200 dark:border-white/10 text-[#334155] dark:text-slate-200 hover:border-[#0F52BA]/40'
            }`}
          >
            <Building2 className="w-4 h-4 shrink-0" />
            <span>{t.tabSme}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('bank');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-2 py-3 px-4 rounded-2xl text-xs sm:text-sm font-bold border transition-all ${
              tab === 'bank'
                ? 'bg-[#0A2540] text-white border-[#0A2540] dark:bg-[#1A66D6] dark:border-[#1A66D6] shadow-md'
                : 'bg-white/85 dark:bg-[#0C1D3A] border-slate-200 dark:border-white/10 text-[#334155] dark:text-slate-200 hover:border-slate-400'
            }`}
          >
            <Landmark className="w-4 h-4 shrink-0" />
            <span>{t.tabBank}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('register');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-2 py-3 px-4 rounded-2xl text-xs sm:text-sm font-bold border transition-all ${
              tab === 'register'
                ? 'bg-[#008751] text-white border-[#008751] shadow-md shadow-[#008751]/25'
                : 'bg-white/85 dark:bg-[#0C1D3A] border-slate-200 dark:border-white/10 text-[#334155] dark:text-slate-200 hover:border-[#008751]/40'
            }`}
          >
            <PlusCircle className="w-4 h-4 shrink-0" />
            <span>{t.tabRegister}</span>
          </button>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div
            role="alert"
            className="mb-6 rounded-2xl p-4 bg-[#FEF2F2] dark:bg-[#2A0B12]/80 border border-[#FECACA] dark:border-[#991B1B]/60 flex items-start gap-2.5 text-xs sm:text-sm font-semibold text-[#D91E2A] dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* TAB 1: SME PORTAL SIGN IN */}
        {tab === 'sme' && (
          <div className="space-y-5">
            {establishments.length > 0 && (
              <div>
                <div className="text-xs font-bold text-[#334155] dark:text-[#CBD5E1] mb-2.5">
                  {t.selectCrLabel}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {establishments.map((est) => {
                    const selected = crInput.trim() === est.crNumber;
                    return (
                      <button
                        key={est.id}
                        type="button"
                        onClick={() => setCrInput(est.crNumber)}
                        className={`text-start rounded-2xl p-4 border transition-all ${
                          selected
                            ? 'bg-[#EFF6FF] dark:bg-[#0C2142] border-[#0F52BA] ring-1 ring-[#0F52BA]'
                            : 'bg-white/80 dark:bg-[#0F172A]/80 border-slate-200 dark:border-white/10 hover:border-[#0F52BA]/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs sm:text-sm font-extrabold text-[#0A192F] dark:text-white">
                            {locale === 'ar' ? est.nameAr : est.nameEn}
                          </span>
                          <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[#DBEAFE] dark:bg-[#1E3A8A]/70 text-[#0F52BA] dark:text-blue-200">
                            CR {est.crNumber}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                          {locale === 'ar' ? est.sectorAr : est.sectorEn}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="login-cr-input"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1.5"
                >
                  {t.crInputLabel}
                </label>
                <input
                  id="login-cr-input"
                  type="text"
                  value={crInput}
                  onChange={(e) => setCrInput(e.target.value)}
                  className="w-full rounded-xl px-4 py-3 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 font-mono text-sm font-bold text-[#0A192F] dark:text-white"
                  placeholder="1482910"
                />
              </div>

              <div>
                <label
                  htmlFor="login-pin-input"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1.5"
                >
                  {t.pinLabel}
                </label>
                <input
                  id="login-pin-input"
                  type="password"
                  value={smePin}
                  onChange={(e) => setSmePin(e.target.value)}
                  disabled={isSeededCr}
                  placeholder={isSeededCr ? 'PKI Verified Corporate CR' : '••••'}
                  className="w-full rounded-xl px-4 py-3 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 font-mono text-sm text-[#0A192F] dark:text-white disabled:opacity-60"
                />
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">{t.pinHint}</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleLogin('sme')}
                className="flex-1 py-3.5 px-5 rounded-2xl bg-[#0F52BA] hover:bg-[#0B4F9F] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#0F52BA]/25 transition-all"
              >
                <UserCheck className="w-4 h-4" />
                <span>{t.smeSignInBtn}</span>
                <ArrowIcon className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleLogin('dual')}
                className="py-3.5 px-5 rounded-2xl bg-[#0A2540] dark:bg-[#102548] hover:bg-[#0F52BA] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all"
              >
                <KeyRound className="w-4 h-4 text-emerald-400" />
                <span>{t.dualSignInBtn}</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: BANK CREDIT OFFICER SIGN IN */}
        {tab === 'bank' && (
          <div className="space-y-5 max-w-lg mx-auto">
            <div className="rounded-2xl p-5 bg-[#F8FAFC] dark:bg-[#0F172A]/90 border border-[#CBD5E1] dark:border-[#334155] space-y-4">
              <div>
                <label
                  htmlFor="bank-officer-id"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1.5"
                >
                  {t.officerIdLabel}
                </label>
                <input
                  id="bank-officer-id"
                  type="text"
                  value={officerId}
                  onChange={(e) => setOfficerId(e.target.value)}
                  className="w-full rounded-xl px-4 py-3 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 font-mono text-sm font-bold text-[#0A192F] dark:text-white"
                />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleLogin('bank')}
                className="w-full py-3.5 px-5 rounded-2xl bg-[#0F52BA] hover:bg-[#0B4F9F] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#0F52BA]/25 transition-all"
              >
                <Landmark className="w-4 h-4" />
                <span>{t.bankSignInBtn}</span>
                <ArrowIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: REGISTER NEW OMANI ESTABLISHMENT */}
        {tab === 'register' && (
          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="reg-name-ar"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1"
                >
                  {t.regNameAr} *
                </label>
                <input
                  id="reg-name-ar"
                  type="text"
                  required
                  value={regNameAr}
                  onChange={(e) => setRegNameAr(e.target.value)}
                  placeholder={locale === 'ar' ? 'شركة آفاق مسقط للتجارة' : 'شركة آفاق مسقط'}
                  className="w-full rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-name-en"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1"
                >
                  {t.regNameEn}
                </label>
                <input
                  id="reg-name-en"
                  type="text"
                  value={regNameEn}
                  onChange={(e) => setRegNameEn(e.target.value)}
                  placeholder="Muscat Horizons Trading LLC"
                  className="w-full rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-cr"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1"
                >
                  {t.regCr} *
                </label>
                <input
                  id="reg-cr"
                  type="text"
                  required
                  value={regCr}
                  onChange={(e) => setRegCr(e.target.value)}
                  placeholder="3158890"
                  className="w-full rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 font-mono text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-sector"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1"
                >
                  {t.regSector}
                </label>
                <input
                  id="reg-sector"
                  type="text"
                  value={regSector}
                  onChange={(e) => setRegSector(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-email"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1"
                >
                  {t.regEmail} *
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="finance@company.om"
                  className="w-full rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 font-mono text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-phone"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1"
                >
                  {t.regPhone}
                </label>
                <input
                  id="reg-phone"
                  type="text"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 font-mono text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-balance"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1"
                >
                  {t.regBalance}
                </label>
                <input
                  id="reg-balance"
                  type="number"
                  step="0.001"
                  min="0"
                  value={regBalance}
                  onChange={(e) => setRegBalance(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 font-mono text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-pin"
                  className="block text-xs font-bold text-[#0A192F] dark:text-slate-200 mb-1"
                >
                  {t.regPin} *
                </label>
                <input
                  id="reg-pin"
                  type="password"
                  required
                  minLength={4}
                  value={regPin}
                  onChange={(e) => setRegPin(e.target.value)}
                  placeholder="••••"
                  className="w-full rounded-xl px-3.5 py-2.5 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 font-mono text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 px-5 rounded-2xl bg-[#008751] hover:bg-[#007043] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#008751]/25 transition-all"
            >
              <PlusCircle className="w-4 h-4" />
              <span>{t.regSubmitBtn}</span>
            </button>
          </form>
        )}

        <div className="mt-8 pt-5 border-t border-slate-200/80 dark:border-white/10 text-center text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
          {t.securityFooter}
        </div>
      </div>
    </main>
  );
}
