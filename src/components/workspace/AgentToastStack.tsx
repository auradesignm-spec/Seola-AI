import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BellRing,
  CheckCircle2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { AgentToastMessage } from '../../engine/agentAlerts';
import type { Locale, WorkspaceTab } from '../../types/seola';
import { getCopy } from '../../data/i18n';

interface AgentToastStackProps {
  locale: Locale;
  toasts: AgentToastMessage[];
  onDismiss: (id: string) => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
}

export function AgentToastStack({
  locale,
  toasts,
  onDismiss,
  onNavigateTab,
}: AgentToastStackProps) {
  const t = getCopy(locale).workspace.alerts;
  const ArrowIcon = locale === 'ar' ? ArrowLeft : ArrowRight;

  const getSeverityStyles = (severity: AgentToastMessage['severity']) => {
    switch (severity) {
      case 'critical':
        return {
          card: 'bg-white/95 dark:bg-[#2A0B12]/95 border-[#FECACA] dark:border-[#991B1B] shadow-rose-950/15',
          iconWrap: 'bg-[#FEE2E2] dark:bg-[#7F1D1D]/80 text-[#D91E2A] dark:text-rose-200',
          badge: 'text-[#D91E2A] dark:text-rose-300',
          Icon: ShieldAlert,
        };
      case 'warning':
        return {
          card: 'bg-[#EFF6FF]/95 dark:bg-[#0C2142]/95 border-[#BFDBFE] dark:border-[#1D4ED8] shadow-blue-950/15',
          iconWrap: 'bg-[#DBEAFE] dark:bg-[#1E3A8A]/80 text-[#0F52BA] dark:text-blue-200',
          badge: 'text-[#0F52BA] dark:text-blue-300',
          Icon: AlertTriangle,
        };
      case 'success':
        return {
          card: 'bg-[#ECFDF5]/95 dark:bg-[#052E1F]/95 border-[#A7F3D0] dark:border-[#047857] shadow-emerald-950/15',
          iconWrap: 'bg-[#D1FAE5] dark:bg-[#064E3B]/80 text-[#008751] dark:text-emerald-300',
          badge: 'text-[#008751] dark:text-emerald-300',
          Icon: CheckCircle2,
        };
      default:
        return {
          card: 'bg-white/95 dark:bg-[#0C1D3A]/95 border-[#BFDBFE] dark:border-white/15 shadow-slate-950/15',
          iconWrap: 'bg-[#DBEAFE] dark:bg-[#1E3A8A]/80 text-[#0F52BA] dark:text-blue-200',
          badge: 'text-[#0F52BA] dark:text-blue-300',
          Icon: BellRing,
        };
    }
  };

  return (
    <div
      aria-live="polite"
      aria-label={t.popoverTitle}
      className="no-print fixed bottom-4 start-4 sm:bottom-6 sm:start-6 z-40 flex flex-col gap-2 w-[min(calc(100vw-5.5rem),21rem)] pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.slice(0, 1).map((toast) => {
          const style = getSeverityStyles(toast.severity);
          const Icon = style.Icon;
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.22 }}
              role="status"
              data-testid="agent-toast-item"
              className={`pointer-events-auto rounded-2xl border p-3.5 shadow-xl backdrop-blur-xl ${style.card}`}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${style.iconWrap}`}
                >
                  <Icon className="w-4 h-4" />
                </span>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono text-[10px] font-extrabold ${style.badge}`}>
                      {t.agentLiveTag}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDismiss(toast.id)}
                      aria-label={t.dismissToast}
                      className="p-1 rounded-lg text-slate-400 hover:text-[#0A192F] dark:hover:text-white transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="text-xs font-extrabold text-[#0A192F] dark:text-white">
                    {locale === 'ar' ? toast.titleAr : toast.titleEn}
                  </div>
                  <p className="text-[11px] text-[#334155] dark:text-slate-300 leading-relaxed">
                    {locale === 'ar' ? toast.bodyAr : toast.bodyEn}
                  </p>

                  {toast.targetTab && (
                    <button
                      type="button"
                      onClick={() => {
                        onNavigateTab(toast.targetTab!);
                        onDismiss(toast.id);
                      }}
                      className={`inline-flex items-center gap-1 pt-0.5 text-[11px] font-bold hover:underline ${style.badge}`}
                    >
                      <span>{t.openAction}</span>
                      <ArrowIcon className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
