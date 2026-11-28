import { useState } from 'react';
import { Calculator, Target } from 'lucide-react';
import { calculateCreditCoverage } from '../../engine/copilotEngine';
import { formatOmr } from '../../engine/seolaMath';
import type { Locale } from '../../types/seola';

interface InChatCoverageCalculatorProps {
  locale: Locale;
  onSpotlightApproval: () => void;
}

export function InChatCoverageCalculator({
  locale,
  onSpotlightApproval,
}: InChatCoverageCalculatorProps) {
  const isAr = locale === 'ar';
  const [receivables, setReceivables] = useState('6000');
  const [bridgeLoan, setBridgeLoan] = useState('1500');

  const evalResult = calculateCreditCoverage(
    Number(receivables) || 0,
    Number(bridgeLoan) || 0
  );

  const tierStyles =
    evalResult.tier === 'OPTIMAL'
      ? 'bg-emerald-50 dark:bg-[#052E1F]/90 border-[#008751]/40 text-[#008751] dark:text-emerald-300'
      : evalResult.tier === 'ACCEPTABLE'
      ? 'bg-blue-50 dark:bg-[#0C2142]/90 border-[#0F52BA]/40 text-[#0F52BA] dark:text-blue-200'
      : 'bg-rose-50 dark:bg-[#2A0B12]/90 border-[#D91E2A]/40 text-[#D91E2A] dark:text-rose-200';

  return (
    <div
      data-testid="copilot-inchat-calculator"
      className="mt-2 rounded-2xl border border-blue-200/90 dark:border-blue-800/60 bg-[#F4F7FB] dark:bg-[#061124] p-3.5 space-y-3"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#0A192F] dark:text-white">
        <Calculator className="w-3.5 h-3.5 text-[#0F52BA] dark:text-blue-300 shrink-0" />
        <span>
          {isAr
            ? 'حاسبة السيولة وتغطية الضمان الائتماني (OMR)'
            : 'OMR Liquidity & Credit Coverage Calculator'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 min-w-0">
        <div className="min-w-0">
          <label className="block text-[9.5px] font-bold text-[#64748B] dark:text-slate-400 mb-1 truncate">
            {isAr
              ? 'الفواتير المستحقة (OMR)'
              : 'Receivables (OMR)'}
          </label>
          <input
            type="number"
            min="0"
            step="0.001"
            value={receivables}
            onChange={(e) => setReceivables(e.target.value)}
            data-testid="calc-receivables-input"
            className="w-full min-w-0 rounded-xl px-2.5 py-1.5 bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 font-mono text-xs font-bold text-[#0A192F] dark:text-white"
          />
        </div>

        <div className="min-w-0">
          <label className="block text-[9.5px] font-bold text-[#64748B] dark:text-slate-400 mb-1 truncate">
            {isAr
              ? 'التمويل المطلوب (OMR)'
              : 'Bridge Loan (OMR)'}
          </label>
          <input
            type="number"
            min="0"
            step="0.001"
            value={bridgeLoan}
            onChange={(e) => setBridgeLoan(e.target.value)}
            data-testid="calc-loan-input"
            className="w-full min-w-0 rounded-xl px-2.5 py-1.5 bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 font-mono text-xs font-bold text-[#0A192F] dark:text-white"
          />
        </div>
      </div>

      <div
        data-testid="calc-coverage-result"
        className={`rounded-xl border p-2.5 space-y-1 transition-colors ${tierStyles}`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
          <span>
            {isAr ? 'نسبة تغطية الضمان:' : 'Coverage Ratio:'}
          </span>
          <span dir="ltr" className="font-mono font-black text-sm">
            {evalResult.coverageRatioPct.toFixed(1)}%
          </span>
        </div>
        <div className="text-[10.5px] font-bold leading-snug">
          {isAr ? evalResult.labelAr : evalResult.labelEn}
        </div>
        <div className="text-[9.5px] opacity-85 font-mono" dir="ltr">
          {formatOmr(evalResult.receivablesOmr)} / {formatOmr(evalResult.bridgeLoanOmr)}
        </div>
      </div>

      <button
        type="button"
        onClick={onSpotlightApproval}
        data-testid="calc-spotlight-btn"
        className="w-full py-2 px-3 rounded-xl bg-[#0F52BA] hover:bg-[#0B4F9F] text-white text-[11px] font-extrabold flex items-center justify-center gap-1.5 text-center leading-snug transition-colors cursor-pointer"
      >
        <Target className="w-3.5 h-3.5 shrink-0" />
        <span>
          {isAr
            ? 'تسليط الضوء على بطاقة الاعتماد'
            : 'Spotlight Approval Gate'}
        </span>
      </button>
    </div>
  );
}
