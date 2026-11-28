import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  FileCheck2,
  Landmark,
  Lock,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { Locale, TrackMode } from '../types/seola';
import { getCopy } from '../data/i18n';
import { FastCounter } from './FastCounter';

interface LandingSectionsProps {
  locale: Locale;
  track: TrackMode;
  onLaunchWorkspace: () => void;
}

export function LandingSections({
  locale,
  track,
  onLaunchWorkspace,
}: LandingSectionsProps) {
  const t = getCopy(locale);
  const isRtl = locale === 'ar';
  const isSme = track === 'sme';
  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <>
      {/* 1. Problem & Salem's Story */}
      <section
        id="problem-story"
        className="border-y border-[#0F52BA]/12 dark:border-white/10 bg-white/60 dark:bg-[#0C1D3A]/35 py-16 sm:py-24 px-4 sm:px-6"
      >
        <div className="max-w-6xl mx-auto">
          <div className="max-w-3xl mb-10 sm:mb-12">
            <p className="text-xs sm:text-sm font-bold text-[#0F52BA] dark:text-blue-400 mb-2">
              {t.problem.kicker}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0A192F] dark:text-[#F8FAFC] mb-4">
              {t.problem.title}
            </h2>
            <p className="text-sm sm:text-base text-[#334155] dark:text-[#CBD5E1] leading-[1.85]">
              {t.problem.subtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {t.problem.cards.map((card, idx) => (
              <div
                key={card.num}
                className="anim-card card-sheen-wrapper gl-glass-panel rounded-3xl p-7 sm:p-9 flex flex-col justify-between"
              >
                <div>
                  <div
                    className={`anim-icon-box w-11 h-11 rounded-2xl border flex items-center justify-center mb-5 ${
                      idx === 0
                        ? 'bg-[#FEF2F2] dark:bg-[#2A0B12]/70 border-[#FECACA] dark:border-[#991B1B]/60 text-[#D91E2A] dark:text-rose-300'
                        : idx === 1
                        ? 'bg-[#EFF6FF] dark:bg-[#0C2142] border-[#BFDBFE] dark:border-[#1D4ED8]/40 text-[#0F52BA] dark:text-blue-300'
                        : 'bg-[#F8FAFC] dark:bg-[#0F172A] border-[#CBD5E1] dark:border-[#334155] text-[#0A2540] dark:text-slate-200'
                    }`}
                  >
                    {idx === 0 ? (
                      <TrendingUp className="w-5 h-5" />
                    ) : idx === 1 ? (
                      <ShieldAlert className="w-5 h-5" />
                    ) : (
                      <Landmark className="w-5 h-5" />
                    )}
                  </div>
                  <h3 className="text-lg font-extrabold text-[#0A192F] dark:text-[#F8FAFC] mb-3">
                    {card.title}
                  </h3>
                  <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                    {card.desc}
                  </p>
                </div>
                <div className="pt-6 mt-6 border-t border-slate-200/70 dark:border-white/10 font-mono text-xs font-bold text-[#64748B] dark:text-[#94A3B8]">
                  {card.num}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. How It Works (5-Step Autonomous Workflow) */}
      <section id="how-it-works" className="py-16 sm:py-24 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto">
          <div className="max-w-3xl mb-10 sm:mb-12">
            <p className="text-xs sm:text-sm font-bold text-[#008751] dark:text-emerald-400 mb-2">
              {t.workflow.kicker}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0A192F] dark:text-[#F8FAFC]">
              {t.workflow.title}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {t.workflow.steps.map((step, idx) => {
              const isBankStep = idx >= 3;
              return (
                <div
                  key={step.num}
                  className={`anim-card card-sheen-wrapper rounded-3xl p-6 border flex flex-col justify-between ${
                    isBankStep
                      ? 'bg-[#F8FAFC] dark:bg-[#0F172A]/90 border-[#CBD5E1] dark:border-[#334155]'
                      : 'bg-[#EFF6FF] dark:bg-[#0C2142]/90 border-[#BFDBFE] dark:border-[#1D4ED8]/40'
                  }`}
                >
                  <div>
                    <span
                      className={`font-mono text-sm font-black ${
                        isBankStep
                          ? 'text-[#0A2540] dark:text-slate-300'
                          : 'text-[#0F52BA] dark:text-blue-400'
                      }`}
                    >
                      {step.num}
                    </span>
                    <h3 className="text-base font-extrabold text-[#0A192F] dark:text-[#F8FAFC] mt-3 mb-2">
                      {step.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                      {step.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Wide Bottom CTA */}
          <div className="mt-8 gl-glass-panel rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <div className="text-base sm:text-lg font-extrabold text-[#0A192F] dark:text-[#F8FAFC]">
                {locale === 'ar'
                  ? 'شاهد تدفق الـ 2,000 OMR يتحول إلى أمان رواتب كامل'
                  : 'Watch 2,000 OMR Balance Transform into Full Payroll Security'}
              </div>
              <div className="text-xs sm:text-sm text-[#334155] dark:text-[#CBD5E1] mt-1">
                {locale === 'ar'
                  ? 'بيانات شركة البناء الحديث للمقاولات (سالم) جاهزة للتشغيل الفوري بضغطة زر.'
                  : "Salem's Modern Contracting Co. ledger is pre-loaded for One-Click Radar & Dual-Oversight simulation."}
              </div>
            </div>
            <button
              type="button"
              onClick={onLaunchWorkspace}
              className={`group inline-flex items-center gap-2 rounded-2xl px-6 py-3.5 text-sm font-bold text-white whitespace-nowrap shrink-0 transition-all ${
                isSme
                  ? 'bg-[#0F52BA] hover:bg-[#0B4F9F] shadow-lg shadow-[#0F52BA]/25'
                  : 'bg-[#0A2540] hover:bg-[#0F52BA] shadow-lg shadow-slate-900/25'
              }`}
            >
              <span>{t.workflow.cta}</span>
              <ArrowIcon className="w-4 h-4 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
            </button>
          </div>
        </div>
      </section>

      {/* 3. NBO & Muzn Integration Table */}
      <section id="nbo-integration" className="py-12 sm:py-20 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto">
          <div className="max-w-3xl mb-8">
            <p className="text-xs sm:text-sm font-bold text-[#0F52BA] dark:text-blue-400 mb-2">
              {t.table.kicker}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0A192F] dark:text-[#F8FAFC]">
              {t.table.title}
            </h2>
          </div>

          <div className="gl-glass-panel rounded-3xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-[#0F52BA]/12 dark:border-white/10 bg-[#EFF6FF]/60 dark:bg-white/[0.03]">
                    <th className="py-4 px-6 text-start text-xs font-extrabold text-[#0A192F] dark:text-white">
                      {t.table.colService}
                    </th>
                    <th className="py-4 px-6 text-start text-xs font-extrabold text-[#D91E2A] dark:text-rose-300">
                      {t.table.colGap}
                    </th>
                    <th className="py-4 px-6 text-start text-xs font-extrabold text-[#008751] dark:text-emerald-300">
                      {t.table.colSeola}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                  {t.table.rows.map((row) => (
                    <tr
                      key={row.service}
                      className="hover:bg-[#0F52BA]/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-4 px-6 text-sm font-bold text-[#0A192F] dark:text-white whitespace-nowrap">
                        {row.service}
                      </td>
                      <td className="py-4 px-6 text-xs sm:text-sm text-[#334155] dark:text-[#CBD5E1]">
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5 w-5 h-5 rounded-full bg-[#FEF2F2] dark:bg-rose-950/60 text-[#D91E2A] dark:text-rose-300 flex items-center justify-center shrink-0">
                            <X className="w-3.5 h-3.5" />
                          </span>
                          <span>{row.gap}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6 text-xs sm:text-sm text-[#0A192F] dark:text-slate-100 font-medium">
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5 w-5 h-5 rounded-full bg-[#ECFDF5] dark:bg-emerald-950/60 text-[#008751] dark:text-emerald-300 flex items-center justify-center shrink-0">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                          <span>{row.seola}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Impact Stats Section */}
      <section className="py-12 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {t.stats.items.map((stat, idx) => (
            <div
              key={stat.label}
              className="gl-glass-panel backdrop-blur-md rounded-3xl p-7 flex flex-col justify-between"
            >
              <div className="text-3xl sm:text-4xl font-black text-[#0F52BA] dark:text-blue-400">
                <FastCounter
                  target={stat.value}
                  prefix={'prefix' in stat ? stat.prefix : ''}
                  suffix={stat.suffix}
                  useGrouping={idx !== 3}
                />
              </div>
              <div className="mt-4">
                <div className="text-sm font-extrabold text-[#0A192F] dark:text-white">
                  {stat.label}
                </div>
                <div className="text-xs text-[#334155] dark:text-[#CBD5E1] mt-1">
                  {stat.sub}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Security & Governance Architecture */}
      <section id="security-architecture" className="py-16 sm:py-24 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto">
          <div className="max-w-3xl mb-10">
            <p className="text-xs sm:text-sm font-bold text-[#0F52BA] dark:text-blue-400 mb-2">
              {t.security.kicker}
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0A192F] dark:text-[#F8FAFC]">
              {t.security.title}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {t.security.items.map((item, idx) => (
              <div
                key={item.title}
                className="anim-card card-sheen-wrapper gl-glass-panel rounded-3xl p-7"
              >
                <div className="anim-icon-box w-11 h-11 rounded-2xl bg-[#EFF6FF] dark:bg-[#0C2142] border border-[#BFDBFE] dark:border-[#1D4ED8]/40 text-[#0F52BA] dark:text-blue-300 flex items-center justify-center mb-5">
                  {idx === 0 ? (
                    <FileCheck2 className="w-5 h-5" />
                  ) : idx === 1 ? (
                    <ShieldCheck className="w-5 h-5" />
                  ) : (
                    <Lock className="w-5 h-5" />
                  )}
                </div>
                <h3 className="text-lg font-extrabold text-[#0A192F] dark:text-[#F8FAFC] mb-2.5">
                  {item.title}
                </h3>
                <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. FAQ Accordion */}
      <section className="pb-20 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0A192F] dark:text-[#F8FAFC] mb-8 text-center">
            {t.faq.title}
          </h2>
          <div className="space-y-3">
            {t.faq.items.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="gl-glass-panel rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-6 py-4 flex items-center justify-between gap-4 text-start font-bold text-sm sm:text-base text-[#0A192F] dark:text-white"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.22 }}
                        className="overflow-hidden"
                      >
                        <div className="px-6 pb-5 text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed border-t border-slate-200/60 dark:border-white/10 pt-3">
                          {item.a}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 7. Dark Navy NBO Footer */}
      <footer className="no-print bg-[#0A192F]/95 dark:bg-[#061124]/95 backdrop-blur-2xl border-t border-white/10 text-slate-300 py-10 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm">
          <div className="font-bold text-white">{t.footer.rights}</div>
          <div className="text-slate-400 text-center sm:text-end">{t.footer.note}</div>
        </div>
      </footer>
    </>
  );
}
