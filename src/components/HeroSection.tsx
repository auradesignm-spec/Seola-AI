import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Circle,
  FileText,
  Landmark,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { Locale, TrackMode } from '../types/seola';
import { getCopy } from '../data/i18n';

interface HeroSectionProps {
  locale: Locale;
  track: TrackMode;
  onChangeTrack: (track: TrackMode) => void;
  onLaunchWorkspace: () => void;
  onOpenOnboardingCopilot: () => void;
}

export function HeroSection({
  locale,
  track,
  onChangeTrack,
  onLaunchWorkspace,
  onOpenOnboardingCopilot,
}: HeroSectionProps) {
  const t = getCopy(locale);
  const isRtl = locale === 'ar';
  const isSme = track === 'sme';
  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  // Interactive Human-in-the-Loop checklist state (default 2/3 completed)
  const [checkedSteps, setCheckedSteps] = useState<boolean[]>([true, true, false]);
  const completedCount = checkedSteps.filter(Boolean).length;
  const coverageScore = (398 + completedCount).toFixed(1);

  const toggleStep = (index: number) => {
    setCheckedSteps((prev) => prev.map((v, i) => (i === index ? !v : v)));
  };

  const cardIcons = [Wallet, FileText, AlertTriangle, Landmark];

  return (
    <section className="relative pt-28 sm:pt-32 pb-24 lg:pb-32 px-4 sm:px-6 overflow-hidden">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Main Copy Column (7 cols) */}
        <div className="lg:col-span-7 flex flex-col items-start">
          {/* Dual-Track Interactive Switcher */}
          <div
            role="tablist"
            aria-label={locale === 'ar' ? 'مسار العرض التفاعلي' : 'Interactive Product Track'}
            className="inline-flex items-center gap-1 p-1 rounded-full bg-white/88 dark:bg-[#0C1D3A]/90 border border-[#0F52BA]/15 dark:border-white/15 shadow-sm mb-5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isSme}
              onClick={() => onChangeTrack('sme')}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-all ${
                isSme
                  ? 'bg-[#0F52BA] text-white shadow-md shadow-[#0F52BA]/25'
                  : 'text-[#334155] dark:text-[#CBD5E1] hover:text-[#0A192F] dark:hover:text-white'
              }`}
            >
              {t.hero.trackSme}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isSme}
              onClick={() => onChangeTrack('bank')}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-all ${
                !isSme
                  ? 'bg-[#0A2540] dark:bg-[#1A66D6] text-white shadow-md shadow-slate-900/25'
                  : 'text-[#334155] dark:text-[#CBD5E1] hover:text-[#0A192F] dark:hover:text-white'
              }`}
            >
              {t.hero.trackBank}
            </button>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={track}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="w-full"
            >
              {/* Quiet Editorial Track Context Line */}
              <div
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-semibold mb-5 ${
                  isSme
                    ? 'bg-[#EFF6FF] dark:bg-[#0C2142]/90 border-[#BFDBFE] dark:border-[#1D4ED8]/40 text-[#0F52BA] dark:text-blue-300'
                    : 'bg-[#F8FAFC] dark:bg-[#0F172A]/90 border-[#CBD5E1] dark:border-[#334155] text-[#0A2540] dark:text-slate-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{isSme ? t.hero.badgeSme : t.hero.badgeBank}</span>
              </div>

              {/* Hero Headline */}
              <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] xl:text-[2.85rem] font-extrabold text-[#0A192F] dark:text-[#F8FAFC] max-w-2xl mb-5 sm:mb-6 [text-wrap:balance]">
                {isSme ? t.hero.titleSme : t.hero.titleBank}
              </h1>

              {/* Hero Description */}
              <p className="max-w-xl text-sm sm:text-base md:text-[17px] text-[#334155] dark:text-[#CBD5E1] leading-[1.9]">
                {isSme ? t.hero.descSme : t.hero.descBank}
              </p>
            </motion.div>
          </AnimatePresence>

          {/* CTAs */}
          <div className="pt-7 sm:pt-8 flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              onClick={onLaunchWorkspace}
              className={`group inline-flex items-center gap-2.5 rounded-2xl px-7 py-4 text-sm sm:text-base font-bold text-white transition-all whitespace-nowrap shrink-0 ${
                isSme
                  ? 'bg-[#0F52BA] hover:bg-[#0B4F9F] shadow-xl shadow-[#0F52BA]/25'
                  : 'bg-[#0A2540] hover:bg-[#0F52BA] shadow-xl shadow-slate-900/25'
              }`}
            >
              <span>{t.hero.ctaPrimary}</span>
              <ArrowIcon className="w-4 h-4 transition-transform group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
            </button>

            <button
              type="button"
              onClick={onOpenOnboardingCopilot}
              data-testid="hero-start-with-ai-btn"
              className="gl-shimmer-iridescent-action-btn inline-flex items-center gap-2 rounded-2xl px-6 py-4 text-sm sm:text-base font-bold shadow-lg shadow-[#008751]/20 whitespace-nowrap shrink-0 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #008751, #0F52BA)' }}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                {locale === 'ar'
                  ? 'ابدأ بثوانٍ مع وكيل الذكاء الاصطناعي'
                  : 'Start in Seconds with AI Agent'}
              </span>
            </button>

            <a
              href="#problem-story"
              className="gl-glass-panel inline-flex items-center gap-2 rounded-2xl px-6 py-4 text-sm sm:text-base font-bold text-[#0A192F] dark:text-slate-100 hover:bg-white dark:hover:bg-[#102548] transition-colors whitespace-nowrap shrink-0"
            >
              <Building2 className="w-4 h-4 text-[#0F52BA] dark:text-blue-300" />
              <span>{t.hero.ctaSecondary}</span>
            </a>
          </div>

          {/* Bottom Efficiency Metric */}
          <div className="mt-7 inline-flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white/85 dark:bg-[#0C1D3A]/85 border border-[#0F52BA]/15 dark:border-white/12">
            <span className="font-mono font-black text-base sm:text-lg tabular-nums text-[#008751] dark:text-emerald-400">
              {isSme ? t.hero.metricSmeValue : t.hero.metricBankValue}
            </span>
            <span className="text-xs sm:text-sm text-[#334155] dark:text-[#CBD5E1] font-medium">
              {isSme ? t.hero.metricSmeLabel : t.hero.metricBankLabel}
            </span>
          </div>
        </div>

        {/* Interactive Preview Column (5 cols) */}
        <div className="lg:col-span-5 relative mt-6 lg:mt-0">
          {/* Top Floating Coverage Pill */}
          <div className="relative z-20 mx-auto w-fit -mb-4 px-4 py-2 rounded-full gl-nav-glass flex items-center gap-3 shadow-lg">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0A192F] dark:text-white">
              <span className="font-mono font-black tabular-nums text-[#0F52BA] dark:text-blue-300">
                {coverageScore}%
              </span>
              <span>{t.hero.widget.coverageLabel}</span>
            </span>
            <span className="h-3.5 w-px bg-slate-300 dark:bg-white/20" />
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#008751] dark:text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{t.hero.widget.cboVerified}</span>
            </span>
          </div>

          {/* Main Preview Container */}
          <div
            className={`relative z-10 rounded-[32px] p-6 sm:p-7 border transition-colors duration-300 ${
              isSme
                ? 'bg-white/92 dark:bg-[#0C1D3A]/95 border-[#BFDBFE] dark:border-[#1D4ED8]/40'
                : 'bg-white/92 dark:bg-[#0F172A]/95 border-[#CBD5E1] dark:border-[#334155]'
            } shadow-2xl shadow-slate-900/10`}
          >
            {/* Status Header */}
            <div className="flex items-center justify-between gap-2 pt-2 mb-4">
              <span className="font-mono text-[11px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                {t.hero.widget.statusHeader}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onChangeTrack('sme')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    isSme
                      ? 'bg-[#DBEAFE] text-[#0F52BA] dark:bg-[#1E3A8A]/70 dark:text-blue-200'
                      : 'text-slate-500 hover:text-[#0A192F] dark:text-slate-400'
                  }`}
                >
                  SME
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTrack('bank')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    !isSme
                      ? 'bg-[#0A2540] text-white dark:bg-[#334155] dark:text-white'
                      : 'text-slate-500 hover:text-[#0A192F] dark:text-slate-400'
                  }`}
                >
                  NBO
                </button>
              </div>
            </div>

            {/* Active Engine Title */}
            <div className="mb-5">
              <h2 className="text-lg font-extrabold text-[#0A192F] dark:text-[#F8FAFC]">
                {isSme ? t.hero.widget.titleSme : t.hero.widget.titleBank}
              </h2>
              <p className="text-xs text-[#334155] dark:text-[#CBD5E1] mt-1">
                {isSme ? t.hero.widget.descSme : t.hero.widget.descBank}
              </p>
            </div>

            {/* 2x2 Grid of NBO-Themed Mini-Cards */}
            <div className="grid grid-cols-2 gap-3">
              {t.hero.widget.cards.map((card, idx) => {
                const Icon = cardIcons[idx];
                const isDeficitCard = idx === 2;
                const isPositiveCard = idx === 1;
                const isUnderwritingCard = idx === 3 || !isSme;
                return (
                  <div
                    key={card.title}
                    className={`anim-card card-sheen-wrapper rounded-[22px] p-4 min-h-[155px] flex flex-col justify-between border ${
                      isDeficitCard
                        ? 'bg-[#FEF2F2] dark:bg-[#2A0B12]/80 border-[#FECACA] dark:border-[#991B1B]/60'
                        : isUnderwritingCard
                        ? 'bg-[#F8FAFC] dark:bg-[#0F172A]/90 border-[#CBD5E1] dark:border-[#334155]'
                        : isPositiveCard
                        ? 'bg-[#ECFDF5] dark:bg-[#052E1F]/80 border-[#A7F3D0] dark:border-[#047857]/50'
                        : 'bg-[#EFF6FF] dark:bg-[#0C2142]/90 border-[#BFDBFE] dark:border-[#1D4ED8]/40'
                    }`}
                  >
                    <Icon
                      aria-hidden="true"
                      className={`pointer-events-none absolute -bottom-3 -end-3 w-24 h-24 opacity-[0.11] ${
                        isDeficitCard
                          ? 'text-[#D91E2A]'
                          : isUnderwritingCard
                          ? 'text-[#475569]'
                          : isPositiveCard
                          ? 'text-[#008751]'
                          : 'text-[#0F52BA]'
                      }`}
                    />

                    <div className="relative z-10 flex items-center justify-between gap-1.5">
                      <span
                        className={`anim-icon-box w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isDeficitCard
                            ? 'bg-[#FEE2E2] text-[#D91E2A] dark:bg-[#7F1D1D]/70 dark:text-rose-200'
                            : isUnderwritingCard
                            ? 'bg-[#E2E8F0] text-[#0A2540] dark:bg-[#1E293B] dark:text-slate-200'
                            : isPositiveCard
                            ? 'bg-[#D1FAE5] text-[#008751] dark:bg-[#064E3B]/80 dark:text-emerald-300'
                            : 'bg-[#DBEAFE] text-[#0F52BA] dark:bg-[#1E3A8A]/80 dark:text-blue-200'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <span
                        dir="ltr"
                        className={`font-mono text-[11px] font-bold tabular-nums truncate ${
                          isDeficitCard
                            ? 'text-[#D91E2A] dark:text-rose-300'
                            : isUnderwritingCard
                            ? 'text-[#0A2540] dark:text-slate-200'
                            : isPositiveCard
                            ? 'text-[#008751] dark:text-emerald-300'
                            : 'text-[#0F52BA] dark:text-blue-300'
                        }`}
                      >
                        {card.badge}
                      </span>
                    </div>

                    <div className="relative z-10 mt-3">
                      <div className="text-xs sm:text-sm font-extrabold text-[#0A192F] dark:text-[#F8FAFC] leading-snug">
                        {card.title}
                      </div>
                      <p className="text-[11px] text-[#334155] dark:text-[#CBD5E1] mt-1 line-clamp-2 leading-relaxed">
                        {card.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Floating Human-in-the-Loop Checklist Widget */}
          <div className="relative z-20 mt-4 lg:mt-0 lg:absolute lg:-bottom-20 lg:-end-4 w-full lg:w-80 gl-nav-glass rounded-3xl p-4 shadow-xl">
            <div className="gl-glass-sheen" />
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#008751] shrink-0" />
                <span className="text-xs font-extrabold text-[#0A192F] dark:text-white">
                  {t.hero.widget.checklistTitle}
                </span>
              </div>
              <span className="font-mono text-xs font-bold text-[#0F52BA] dark:text-blue-300 tabular-nums">
                {completedCount}/3
              </span>
            </div>

            <div className="space-y-1.5">
              {t.hero.widget.checklistItems.map((label, idx) => {
                const checked = checkedSteps[idx];
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => toggleStep(idx)}
                    aria-pressed={checked}
                    className="w-full flex items-center gap-2 text-start px-2.5 py-1.5 rounded-xl hover:bg-[#0F52BA]/5 dark:hover:bg-white/5 transition-colors"
                  >
                    {checked ? (
                      <CheckCircle2 className="w-4 h-4 text-[#008751] dark:text-emerald-400 shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                    )}
                    <span
                      className={`text-xs font-medium transition-colors ${
                        checked
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-[#0A192F] dark:text-slate-100'
                      }`}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
