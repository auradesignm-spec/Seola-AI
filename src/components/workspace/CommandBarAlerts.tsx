import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Radio,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AgentAlertSummary } from '../../engine/agentAlerts';
import { formatOmr } from '../../engine/seolaMath';
import type { Locale, WorkspaceTab } from '../../types/seola';
import { getCopy } from '../../data/i18n';

interface CommandBarAlertsProps {
  locale: Locale;
  summary: AgentAlertSummary;
  liveMonitorEnabled: boolean;
  hasActiveToasts: boolean;
  onToggleLiveMonitor: () => void;
  onClearToasts: () => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
}

export function CommandBarAlerts({
  locale,
  summary,
  liveMonitorEnabled,
  hasActiveToasts,
  onToggleLiveMonitor,
  onClearToasts,
  onNavigateTab,
}: CommandBarAlertsProps) {
  const t = getCopy(locale).workspace.alerts;
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const ArrowIcon = locale === 'ar' ? ArrowLeft : ArrowRight;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  return (
    <div ref={containerRef} className="relative flex flex-wrap items-center gap-2">
      {/* Badge 1: Pending Human Approvals (NBO Royal Blue / Silver) */}
      <button
        type="button"
        onClick={() => onNavigateTab('zone-oversight')}
        data-testid="badge-pending-approvals"
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl border text-xs font-bold transition-all whitespace-nowrap ${
          summary.pendingApprovalsCount > 0
            ? 'bg-[#EFF6FF] dark:bg-[#0C2142] border-[#BFDBFE] dark:border-[#1D4ED8]/50 text-[#0F52BA] dark:text-blue-200 hover:bg-[#DBEAFE]/70'
            : 'bg-white/85 dark:bg-[#0F172A]/85 border-slate-200 dark:border-white/12 text-[#334155] dark:text-slate-300 hover:border-[#0F52BA]/40'
        }`}
      >
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>{t.pendingApprovalsLabel}:</span>
        <span
          className={`font-mono font-black px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
            summary.pendingApprovalsCount > 0
              ? 'bg-[#0F52BA] text-white'
              : 'bg-slate-200 dark:bg-slate-800 text-[#0A192F] dark:text-slate-200'
          }`}
        >
          {summary.pendingApprovalsCount}
        </span>
      </button>

      {/* Badge 2: Upcoming 15-Day Liquidity Gap (NBO Crimson Red / Oman Green) */}
      <button
        type="button"
        onClick={() => onNavigateTab('zone-agent')}
        data-testid="badge-liquidity-gap"
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl border text-xs font-bold transition-all whitespace-nowrap ${
          summary.hasLiquidityGap
            ? 'bg-[#FEF2F2] dark:bg-[#2A0B12]/80 border-[#FECACA] dark:border-[#991B1B]/60 text-[#D91E2A] dark:text-rose-200 hover:bg-[#FEE2E2]/80'
            : 'bg-[#ECFDF5] dark:bg-[#052E1F]/80 border-[#A7F3D0] dark:border-[#047857]/50 text-[#008751] dark:text-emerald-300'
        }`}
      >
        {summary.hasLiquidityGap ? (
          <>
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>{t.liquidityGapLabel}:</span>
            <span dir="ltr" className="font-mono font-black tabular-nums">
              -{formatOmr(summary.rawDeficitOmr)}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{t.liquiditySafeLabel}</span>
          </>
        )}
      </button>

      {/* Bell Trigger with Combined Real-Time Alert Count */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={t.bellLabel}
        aria-expanded={open}
        data-testid="command-bar-alerts-btn"
        className="relative inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 text-[#0A192F] dark:text-slate-200 hover:border-[#0F52BA] transition-colors shrink-0"
      >
        <Bell className="w-4 h-4" />
        {summary.totalActionableCount > 0 && (
          <span
            data-testid="command-bar-alerts-count"
            className="absolute -top-1.5 -end-1.5 min-w-5 h-5 px-1 rounded-full bg-[#D91E2A] text-white font-mono text-[10px] font-black flex items-center justify-center shadow-md tabular-nums"
          >
            {summary.totalActionableCount}
          </span>
        )}
      </button>

      {/* Popover Alert Center */}
      {open && (
        <div
          role="dialog"
          aria-label={t.popoverTitle}
          className="absolute top-12 end-0 z-50 w-[min(calc(100vw-2rem),23rem)] rounded-3xl bg-white/95 dark:bg-[#0C1D3A]/95 border border-[#0F52BA]/20 dark:border-white/15 shadow-2xl backdrop-blur-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-white/10">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0A192F] dark:text-white">
              <Radio
                className={`w-3.5 h-3.5 ${
                  liveMonitorEnabled ? 'text-[#008751]' : 'text-slate-400'
                }`}
              />
              <span>{t.popoverTitle}</span>
            </div>
            {hasActiveToasts && (
              <button
                type="button"
                onClick={onClearToasts}
                className="text-[11px] font-bold text-[#64748B] hover:text-[#0A192F] dark:hover:text-white"
              >
                {t.clearToasts}
              </button>
            )}
          </div>

          {/* Live Monitor Toggle */}
          <label className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200/70 dark:border-white/10 text-[11px] font-bold text-[#334155] dark:text-slate-200 cursor-pointer">
            <span>{t.liveMonitorLabel}</span>
            <input
              type="checkbox"
              checked={liveMonitorEnabled}
              onChange={onToggleLiveMonitor}
              className="rounded accent-[#0F52BA]"
            />
          </label>

          {/* Active Alerts List */}
          {summary.alerts.length === 0 ? (
            <div className="rounded-2xl p-4 bg-[#ECFDF5] dark:bg-[#052E1F] border border-[#A7F3D0] dark:border-[#047857]/50 text-center space-y-1">
              <div className="text-xs font-extrabold text-[#008751] dark:text-emerald-300">
                {t.noAlertsTitle}
              </div>
              <p className="text-[11px] text-[#334155] dark:text-slate-300">{t.noAlertsDesc}</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {summary.alerts.map((alert) => {
                const isCritical = alert.severity === 'critical';
                const isWarning = alert.severity === 'warning';
                return (
                  <div
                    key={alert.id}
                    className={`rounded-2xl p-3 border space-y-1.5 ${
                      isCritical
                        ? 'bg-[#FEF2F2] dark:bg-[#2A0B12]/70 border-[#FECACA] dark:border-[#991B1B]/60'
                        : isWarning
                        ? 'bg-[#EFF6FF] dark:bg-[#0C2142] border-[#BFDBFE] dark:border-[#1D4ED8]/50'
                        : 'bg-[#F8FAFC] dark:bg-[#0F172A] border-slate-200 dark:border-white/10'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {isCritical ? (
                        <ShieldAlert className="w-4 h-4 text-[#D91E2A] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[#0F52BA] dark:text-blue-300 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-xs font-extrabold text-[#0A192F] dark:text-white">
                          {locale === 'ar' ? alert.titleAr : alert.titleEn}
                        </div>
                        <p className="text-[11px] text-[#334155] dark:text-slate-300 leading-relaxed">
                          {locale === 'ar' ? alert.detailAr : alert.detailEn}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onNavigateTab(alert.targetTab);
                        setOpen(false);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F52BA] dark:text-blue-300 hover:underline"
                    >
                      <span>{t.openAction}</span>
                      <ArrowIcon className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
