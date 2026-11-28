import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  LogIn,
  Menu,
  MoonStar,
  ShieldCheck,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { AppView, AuthSession, Locale, ThemeMode } from '../types/seola';
import { getCopy } from '../data/i18n';
import { GlassBubbleTrack, type BubbleNavItem } from './GlassBubbleTrack';

interface LandingHeaderProps {
  locale: Locale;
  theme: ThemeMode;
  view: AppView;
  session: AuthSession | null;
  onToggleLocale: () => void;
  onToggleTheme: () => void;
  onChangeView: (view: AppView) => void;
}

export function LandingHeader({
  locale,
  theme,
  view,
  session,
  onToggleLocale,
  onToggleTheme,
  onChangeView,
}: LandingHeaderProps) {
  const t = getCopy(locale);
  const isRtl = locale === 'ar';
  const [activeNav, setActiveNav] = useState('story');
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: BubbleNavItem[] = [
    { id: 'story', label: t.nav.story, href: '#problem-story' },
    { id: 'workflow', label: t.nav.workflow, href: '#how-it-works' },
    { id: 'nbo', label: t.nav.nbo, href: '#nbo-integration' },
    { id: 'security', label: t.nav.security, href: '#security-architecture' },
  ];

  const handleNavClick = (item: BubbleNavItem) => {
    setActiveNav(item.id);
    setMobileOpen(false);
    if (view !== 'landing' && item.href) {
      onChangeView('landing');
      setTimeout(() => {
        document.querySelector(item.href!)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
  };

  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;
  const portalTargetView: AppView = session ? 'workspace' : 'login';
  const portalLabel = session ? t.header.openPortal : t.header.launch;

  return (
    <header className="no-print fixed top-3 inset-x-0 z-50 px-3 sm:px-6 pointer-events-none">
      <div className="max-w-6xl mx-auto pointer-events-auto">
        <div className="gl-nav-glass rounded-full h-14 sm:h-16 px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="gl-glass-sheen" />

          {/* Brand Start (NBO Royal Blue + Tri-Color Flame Identity) */}
          <button
            type="button"
            onClick={() => onChangeView('landing')}
            className="flex items-center gap-2.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F52BA] rounded-full pe-2"
            aria-label={t.brandName}
          >
            <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#0F52BA] via-[#0B4F9F] to-[#008751] flex items-center justify-center text-white shadow-md shadow-[#0F52BA]/25 ring-1 ring-white/25">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <span className="text-sm sm:text-base font-black tracking-normal text-[#0A192F] dark:text-[#F8FAFC] whitespace-nowrap">
              {t.brandName}
            </span>
          </button>

          {/* Center Nav Links */}
          {view === 'landing' ? (
            <GlassBubbleTrack
              items={navItems}
              activeId={activeNav}
              locale={locale}
              onSelect={handleNavClick}
            />
          ) : (
            <div className="hidden lg:flex items-center gap-2 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
              {session ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFF6FF] dark:bg-[#0C2142] border border-[#BFDBFE] dark:border-[#1D4ED8]/40 text-[#0F52BA] dark:text-blue-300 font-bold whitespace-nowrap">
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{locale === 'ar' ? session.actorNameAr : session.actorNameEn}</span>
                </span>
              ) : (
                <span className="whitespace-nowrap">
                  {locale === 'ar'
                    ? 'بوابة الدخول الموحدة لبنك عمان الوطني ومُزن'
                    : 'Unified NBO & Muzn Corporate Sign-In Portal'}
                </span>
              )}
            </div>
          )}

          {/* End Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'midnight' ? t.header.dayMode : t.header.midnightMode}
              className="relative flex items-center gap-1.5 h-9 px-3 rounded-full bg-white/80 dark:bg-[#0C1D3A]/90 border border-slate-200/80 dark:border-white/15 text-xs font-semibold text-[#0A192F] dark:text-[#F8FAFC] hover:bg-white dark:hover:bg-[#102548] transition-colors whitespace-nowrap shrink-0"
            >
              {theme === 'midnight' ? (
                <>
                  <MoonStar className="w-3.5 h-3.5 text-blue-300" />
                  <span className="hidden sm:inline">{t.header.midnightMode}</span>
                </>
              ) : (
                <>
                  <Sun className="w-3.5 h-3.5 text-[#0F52BA]" />
                  <span className="hidden sm:inline">{t.header.dayMode}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleLocale}
              aria-label={locale === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
              className="w-9 h-9 rounded-full bg-white/80 dark:bg-[#0C1D3A]/90 border border-slate-200/80 dark:border-white/15 text-xs font-mono font-bold text-[#0A192F] dark:text-[#F8FAFC] hover:bg-white dark:hover:bg-[#102548] transition-colors flex items-center justify-center shrink-0"
            >
              {t.header.langSwitch}
            </button>

            {view === 'landing' ? (
              <button
                type="button"
                onClick={() => onChangeView(portalTargetView)}
                className="group hidden sm:inline-flex items-center gap-2 h-9 px-4 rounded-full bg-[#0F52BA] hover:bg-[#0B4F9F] text-white text-xs sm:text-sm font-bold shadow-lg shadow-[#0F52BA]/25 transition-all whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{portalLabel}</span>
                <ArrowIcon className="w-4 h-4 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onChangeView('landing')}
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-white/90 dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 text-[#0A192F] dark:text-white text-xs sm:text-sm font-bold hover:bg-white dark:hover:bg-[#102548] transition-colors whitespace-nowrap shrink-0"
              >
                <span>{t.header.backToLanding}</span>
              </button>
            )}

            {/* Mobile Hamburger */}
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
              className="lg:hidden w-9 h-9 rounded-full bg-white/85 dark:bg-[#0C1D3A] border border-slate-200/80 dark:border-white/15 flex items-center justify-center text-[#0A192F] dark:text-white"
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Floating Glass Menu */}
        <AnimatePresence>
          {mobileOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              className="lg:hidden mt-2 gl-nav-glass rounded-3xl p-4 flex flex-col gap-2"
            >
              {navItems.map((item) => (
                <a
                  key={item.id}
                  href={item.href}
                  onClick={() => handleNavClick(item)}
                  className="px-4 py-2.5 rounded-2xl text-sm font-semibold text-[#0A192F] dark:text-slate-100 hover:bg-[#0F52BA]/10 transition-colors"
                >
                  {item.label}
                </a>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onChangeView(view === 'landing' ? portalTargetView : 'landing');
                }}
                className="mt-1 w-full py-3 rounded-2xl bg-[#0F52BA] hover:bg-[#0B4F9F] text-white text-sm font-bold flex items-center justify-center gap-2"
              >
                <span>{view === 'landing' ? portalLabel : t.header.backToLanding}</span>
                <ArrowIcon className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
