import { MousePointerClick } from 'lucide-react';
import type { Locale } from '../../types/seola';

export interface ActiveSpotlight {
  elementId: string;
  hint: string;
}

interface SpotlightOverlayProps {
  locale: Locale;
  spotlight: ActiveSpotlight | null;
  onRefocus: () => void;
  onDismiss: () => void;
}

export function SpotlightOverlay({
  locale,
  spotlight,
  onRefocus,
  onDismiss,
}: SpotlightOverlayProps) {
  if (!spotlight) return null;
  const isAr = locale === 'ar';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="copilot-spotlight-banner"
      className="no-print fixed bottom-4 sm:bottom-6 inset-x-0 z-[10000] px-4 flex justify-center pointer-events-none"
    >
      <div className="pointer-events-auto max-w-xl w-full bg-[#0A192F]/95 border-2 border-[#0F52BA] rounded-2xl px-4 py-3 shadow-[0_18px_45px_rgba(10,25,47,0.45)] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#0F52BA] text-white flex items-center justify-center shrink-0">
            <MousePointerClick className="w-4 h-4 animate-bounce" />
          </span>
          <p className="text-xs sm:text-sm font-bold leading-snug text-slate-100">
            {spotlight.hint}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={onRefocus}
            className="px-3 py-1.5 rounded-xl bg-[#0F52BA] hover:bg-[#1A66D6] text-white text-[11px] font-extrabold transition-colors cursor-pointer"
          >
            {isAr ? 'التركيز' : 'Focus'}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-100 text-[11px] font-bold transition-colors cursor-pointer"
          >
            {isAr ? 'فهمت' : 'Got it'}
          </button>
        </div>
      </div>
    </div>
  );
}
