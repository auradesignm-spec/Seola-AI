import { useMemo, useState } from 'react';
import { BarChart3, CalendarCheck2, TrendingUp } from 'lucide-react';
import type { AgentProposal, CashflowItem, Company, Locale } from '../../types/seola';
import { computeCashflowTimeline, type TimelineMilestone } from '../../engine/cashflowTimeline';
import { computeLiquidityForecast, formatOmr } from '../../engine/seolaMath';

interface LiquidityChartsPanelProps {
  locale: Locale;
  company: Company;
  items: CashflowItem[];
  proposal: AgentProposal;
}

type ChartViewMode = 'trajectory' | 'breakdown';

export function LiquidityChartsPanel({
  locale,
  company,
  items,
  proposal,
}: LiquidityChartsPanelProps) {
  const isAr = locale === 'ar';
  const [viewMode, setViewMode] = useState<ChartViewMode>('trajectory');
  const [showExpectedSettlements, setShowExpectedSettlements] = useState<boolean>(true);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const forecast = useMemo(() => computeLiquidityForecast(company, items, 15), [company, items]);
  const timeline = useMemo(
    () => computeCashflowTimeline(company, items, proposal, 15),
    [company, items, proposal]
  );

  const milestones = timeline.milestones;
  const activeMilestone: TimelineMilestone | undefined = useMemo(() => {
    if (milestones.length === 0) return undefined;
    if (selectedDay !== null) {
      const found = milestones.find((m) => m.day === selectedDay);
      if (found) return found;
    }
    return (
      milestones.find((m) => m.isWpsRiskDay) ||
      milestones.find((m) => m.expectedInflowsOmr > 0) ||
      milestones[milestones.length - 1]
    );
  }, [milestones, selectedDay]);

  const unscheduledReceivablesCount = useMemo(
    () =>
      items.filter(
        (i) => i.type === 'RECEIVABLE' && i.status !== 'PAID' && !i.expectedSettlementDate
      ).length,
    [items]
  );

  // SVG Geometry
  const svgW = 720;
  const svgH = 240;
  const padL = 68;
  const padR = 30;
  const padT = 22;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const { minVal, maxVal, zeroY, points } = useMemo(() => {
    const vals: number[] = [0];
    for (const m of milestones) {
      vals.push(m.baselineBalanceOmr, m.withPlanBalanceOmr);
      if (showExpectedSettlements) {
        vals.push(m.withExpectedSettlementBalanceOmr);
      }
    }
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const span = Math.max(1000, rawMax - rawMin);
    const paddedMin = Math.floor((rawMin - span * 0.12) / 500) * 500;
    const paddedMax = Math.ceil((rawMax + span * 0.12) / 500) * 500;
    const range = Math.max(1000, paddedMax - paddedMin);

    const xForDay = (day: number) => padL + (Math.min(15, Math.max(0, day)) / 15) * plotW;
    const yForVal = (v: number) => padT + ((paddedMax - v) / range) * plotH;

    const pts = milestones.map((m) => ({
      m,
      x: xForDay(m.day),
      yBaseline: yForVal(m.baselineBalanceOmr),
      yPlan: yForVal(m.withPlanBalanceOmr),
      yExpected: yForVal(m.withExpectedSettlementBalanceOmr),
    }));

    return {
      minVal: paddedMin,
      maxVal: paddedMax,
      zeroY: yForVal(0),
      points: pts,
    };
  }, [milestones, showExpectedSettlements, plotW, plotH]);

  const makePath = (coords: Array<{ x: number; y: number }>) => {
    if (coords.length === 0) return '';
    return coords.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  };

  const baselinePath = makePath(points.map((p) => ({ x: p.x, y: p.yBaseline })));
  const planPath = makePath(points.map((p) => ({ x: p.x, y: p.yPlan })));
  const expectedPath = makePath(points.map((p) => ({ x: p.x, y: p.yExpected })));

  const planAreaPath =
    points.length > 0
      ? `${planPath} L ${points[points.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${points[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
      : '';

  const yTicks = useMemo(() => {
    const range = Math.max(1000, maxVal - minVal);
    const yFor = (val: number) => padT + ((maxVal - val) / range) * plotH;
    const upperMid = Math.round((maxVal / 2) / 500) * 500;
    const lowerMid = Math.round((minVal / 2) / 500) * 500;
    const candidates = [0, maxVal, minVal, upperMid, lowerMid];
    const accepted: Array<{ val: number; y: number }> = [];

    for (const val of candidates) {
      if (accepted.some((t) => t.val === val)) continue;
      const y = yFor(val);
      if (accepted.every((t) => Math.abs(t.y - y) >= 24)) {
        accepted.push({ val, y });
      }
    }

    return accepted.sort((a, b) => b.val - a.val);
  }, [minVal, maxVal, plotH]);

  const breakdownRows = useMemo(() => {
    const maxOmr = Math.max(
      1,
      company.currentBalanceOmr,
      forecast.upcomingOutflows15dOmr,
      forecast.overdueReceivablesOmr,
      timeline.totalExpectedInflows15dOmr,
      proposal.recommendedLoanOmr
    );
    return [
      {
        id: 'balance',
        label: isAr ? 'الرصيد التشغيلي الحالي (NBO)' : 'Live Operating Balance (NBO)',
        amount: company.currentBalanceOmr,
        pct: (company.currentBalanceOmr / maxOmr) * 100,
        barClass: 'bg-[#0F52BA]',
        textClass: 'text-[#0F52BA] dark:text-blue-300',
      },
      {
        id: 'outflows',
        label: isAr ? 'إجمالي التزامات الـ 15 يوماً (WPS + موردين)' : '15-Day Obligations (WPS + Suppliers)',
        amount: forecast.upcomingOutflows15dOmr,
        pct: (forecast.upcomingOutflows15dOmr / maxOmr) * 100,
        barClass: 'bg-[#D91E2A]',
        textClass: 'text-[#D91E2A] dark:text-rose-300',
      },
      {
        id: 'expected-inflows',
        label: isAr ? 'تحصيلات العملاء المتوقعة (خلال 15 يوم)' : 'Expected Client Settlements (15d)',
        amount: timeline.totalExpectedInflows15dOmr,
        pct: (timeline.totalExpectedInflows15dOmr / maxOmr) * 100,
        barClass: 'bg-[#008751]',
        textClass: 'text-[#008751] dark:text-emerald-300',
      },
      {
        id: 'receivables',
        label: isAr ? 'إجمالي فواتير العملاء الضامنة للتمويل' : 'Total Receivable Collateral',
        amount: forecast.overdueReceivablesOmr,
        pct: (forecast.overdueReceivablesOmr / maxOmr) * 100,
        barClass: 'bg-emerald-500/80',
        textClass: 'text-[#008751] dark:text-emerald-300',
      },
      {
        id: 'bridge',
        label: isAr ? 'صافي جسر التمويل المقترح بعد تأجيل الموردين' : 'Net Bridge Facility (Post-Supplier Shift)',
        amount: proposal.recommendedLoanOmr,
        pct: (proposal.recommendedLoanOmr / maxOmr) * 100,
        barClass: 'bg-slate-600 dark:bg-blue-400',
        textClass: 'text-[#0A192F] dark:text-slate-200',
      },
    ];
  }, [company.currentBalanceOmr, forecast, timeline.totalExpectedInflows15dOmr, proposal.recommendedLoanOmr, isAr]);

  return (
    <section
      id="liquidity-charts-panel"
      data-testid="liquidity-charts-panel"
      aria-label={isAr ? 'رسوم بيانية للسيولة' : 'Liquidity Charts'}
      className="gl-glass-panel rounded-[28px] p-5 sm:p-6 border border-slate-200/80 dark:border-white/12 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#EFF6FF] dark:bg-[#0C2142] text-[#0F52BA] dark:text-blue-300 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
            <h2 className="text-sm sm:text-base font-extrabold text-[#0A192F] dark:text-white">
              {isAr ? 'رسوم بيانية للسيولة والتدفقات (15 يوماً)' : '15-Day Liquidity & Cashflow Charts'}
            </h2>
          </div>
          <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
            {isAr
              ? 'مقارنة المسار الأساسي مع أثر خطة الإنقاذ وتواريخ توقع سداد العملاء بدقة البيسة'
              : 'Compare baseline cashflow vs. Seola rescue plan & expected client settlement dates'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'trajectory' && (
            <button
              type="button"
              onClick={() => setShowExpectedSettlements((v) => !v)}
              data-testid="toggle-expected-settlements-btn"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer ${
                showExpectedSettlements
                  ? 'bg-[#ECFDF5] dark:bg-[#052E1F] border-[#A7F3D0] dark:border-[#047857]/60 text-[#008751] dark:text-emerald-300'
                  : 'bg-[#F4F7FB] dark:bg-[#061124] border-slate-200 dark:border-white/15 text-[#64748B] dark:text-slate-400'
              }`}
            >
              <CalendarCheck2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isAr ? 'تضمين توقع السداد' : 'Expected Inflows'}
              </span>
            </button>
          )}

          <div className="inline-flex p-1 rounded-xl bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => setViewMode('trajectory')}
              data-testid="chart-tab-trajectory"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer ${
                viewMode === 'trajectory'
                  ? 'bg-[#0F52BA] text-white'
                  : 'text-[#334155] dark:text-slate-300'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>{isAr ? 'مسار السيولة' : 'Balance Curve'}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('breakdown')}
              data-testid="chart-tab-breakdown"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer ${
                viewMode === 'breakdown'
                  ? 'bg-[#0F52BA] text-white'
                  : 'text-[#334155] dark:text-slate-300'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>{isAr ? 'التدفقات والتغطية' : 'Flow Breakdown'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Chart Body */}
      {viewMode === 'trajectory' ? (
        <div className="space-y-3">
          {/* Legend Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 text-[#D91E2A] dark:text-rose-300">
                <span className="w-3 h-0.5 bg-[#D91E2A] inline-block" />
                <span>{isAr ? 'المسار بدون تدخل' : 'Baseline (No Plan)'}</span>
              </span>
              {showExpectedSettlements && (
                <span className="inline-flex items-center gap-1.5 text-[#008751] dark:text-emerald-300">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-[#008751] inline-block" />
                  <span>{isAr ? 'مع توقع سداد العملاء' : 'With Expected Settlements'}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 text-[#0F52BA] dark:text-blue-300">
                <span className="w-3 h-0.5 bg-[#0F52BA] inline-block" />
                <span>{isAr ? 'مع خطة إنقاذ سيولة AI' : 'With Seola Rescue Plan'}</span>
              </span>
            </div>

            {unscheduledReceivablesCount > 0 && (
              <span className="text-[10.5px] text-amber-700 dark:text-amber-300">
                {isAr
                  ? `${unscheduledReceivablesCount} فاتورة بدون تاريخ توقع سداد — أضفه من بطاقة التحصيل أو المحادثة`
                  : `${unscheduledReceivablesCount} invoice missing expected settlement date`}
              </span>
            )}
          </div>

          {/* Interactive SVG Chart */}
          <div dir="ltr" className="rounded-2xl bg-[#F8FAFC] dark:bg-[#061124] border border-slate-200/80 dark:border-white/10 p-3 overflow-hidden">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              role="img"
              aria-label={isAr ? 'رسم بياني لمسار السيولة 15 يوم' : '15-day liquidity trajectory chart'}
              className="w-full h-56 sm:h-64 select-none"
            >
              <defs>
                <linearGradient id="seolaPlanArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0F52BA" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#0F52BA" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* Y-Axis Gridlines */}
              {yTicks.map((tick) => {
                const isZero = tick.val === 0;
                return (
                  <g key={tick.val}>
                    <line
                      x1={padL}
                      y1={tick.y}
                      x2={svgW - padR}
                      y2={tick.y}
                      stroke={isZero ? '#D91E2A' : '#94A3B8'}
                      strokeOpacity={isZero ? 0.45 : 0.22}
                      strokeWidth={isZero ? 1.25 : 1}
                      strokeDasharray={isZero ? '4 4' : undefined}
                    />
                    <text
                      x={padL - 8}
                      y={tick.y + 3.5}
                      textAnchor="end"
                      className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                    >
                      {tick.val.toLocaleString('en-US')}
                    </text>
                  </g>
                );
              })}

              {/* Rescue Plan Safe Area Fill */}
              {planAreaPath && <path d={planAreaPath} fill="url(#seolaPlanArea)" />}

              {/* Expected Inflow Bars along Zero Line */}
              {showExpectedSettlements &&
                points.map((pt) =>
                  pt.m.expectedInflowsOmr > 0 ? (
                    <line
                      key={`inflow-stem-${pt.m.day}`}
                      x1={pt.x}
                      y1={zeroY}
                      x2={pt.x}
                      y2={pt.yExpected}
                      stroke="#008751"
                      strokeOpacity={0.35}
                      strokeWidth={3}
                    />
                  ) : null
                )}

              {/* Trajectory Curves */}
              {baselinePath && (
                <path
                  d={baselinePath}
                  fill="none"
                  stroke="#D91E2A"
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {showExpectedSettlements && expectedPath && (
                <path
                  d={expectedPath}
                  fill="none"
                  stroke="#008751"
                  strokeWidth={2.25}
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {planPath && (
                <path
                  d={planPath}
                  fill="none"
                  stroke="#0F52BA"
                  strokeWidth={2.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Interactive Milestone Nodes + X Axis Labels */}
              {points.map((pt) => {
                const isSelected = activeMilestone?.day === pt.m.day;
                return (
                  <g
                    key={`node-${pt.m.day}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setSelectedDay(pt.m.day)}
                    onClick={() => setSelectedDay(pt.m.day)}
                  >
                    {isSelected && (
                      <line
                        x1={pt.x}
                        y1={padT}
                        x2={pt.x}
                        y2={svgH - padB}
                        stroke="#0F52BA"
                        strokeOpacity={0.28}
                        strokeWidth={1}
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.yBaseline}
                      r={pt.m.isWpsRiskDay || isSelected ? 5 : 3.5}
                      fill={pt.m.isWpsRiskDay ? '#D91E2A' : '#FFFFFF'}
                      stroke="#D91E2A"
                      strokeWidth={2}
                    />
                    {showExpectedSettlements && (
                      <circle
                        cx={pt.x}
                        cy={pt.yExpected}
                        r={pt.m.expectedInflowsOmr > 0 || isSelected ? 4.5 : 3}
                        fill={pt.m.expectedInflowsOmr > 0 ? '#008751' : '#FFFFFF'}
                        stroke="#008751"
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.yPlan}
                      r={isSelected ? 5.5 : 4}
                      fill="#0F52BA"
                      stroke="#FFFFFF"
                      strokeWidth={1.75}
                    />
                    <text
                      x={pt.x}
                      y={svgH - 12}
                      textAnchor="middle"
                      className={`text-[10px] font-mono ${
                        isSelected
                          ? 'fill-[#0F52BA] dark:fill-blue-300 font-bold'
                          : 'fill-slate-500 dark:fill-slate-400'
                      }`}
                    >
                      {pt.m.day === 0 ? 'D0' : `+${pt.m.day}d`}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Interactive Selected Milestone Readout Bar */}
          {activeMilestone && (
            <div
              data-testid="chart-milestone-readout"
              className="rounded-2xl bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200/80 dark:border-white/10 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center"
            >
              <div className="lg:col-span-2">
                <div className="text-[11px] font-extrabold text-[#0F52BA] dark:text-blue-300">
                  {isAr ? activeMilestone.labelAr : activeMilestone.labelEn}
                </div>
                <div className="text-xs font-bold text-[#0A192F] dark:text-white mt-0.5 truncate">
                  {isAr ? activeMilestone.eventAr : activeMilestone.eventEn}
                </div>
              </div>

              <div>
                <span className="block text-[10px] text-[#64748B] dark:text-slate-400">
                  {isAr ? 'الرصيد بدون خطة' : 'Baseline'}
                </span>
                <span
                  dir="ltr"
                  className={`font-mono text-xs font-black tabular-nums ${
                    activeMilestone.baselineBalanceOmr < 0
                      ? 'text-[#D91E2A] dark:text-rose-300'
                      : 'text-[#0A192F] dark:text-white'
                  }`}
                >
                  {formatOmr(activeMilestone.baselineBalanceOmr)}
                </span>
              </div>

              <div>
                <span className="block text-[10px] text-[#64748B] dark:text-slate-400">
                  {isAr ? 'مع توقع السداد' : 'With Expected Inflow'}
                </span>
                <span
                  dir="ltr"
                  className={`font-mono text-xs font-black tabular-nums ${
                    activeMilestone.withExpectedSettlementBalanceOmr < 0
                      ? 'text-[#D91E2A] dark:text-rose-300'
                      : 'text-[#008751] dark:text-emerald-300'
                  }`}
                >
                  {formatOmr(activeMilestone.withExpectedSettlementBalanceOmr)}
                </span>
              </div>

              <div>
                <span className="block text-[10px] text-[#64748B] dark:text-slate-400">
                  {isAr ? 'مع خطة سيولة AI' : 'With Seola Plan'}
                </span>
                <span
                  dir="ltr"
                  className="font-mono text-xs font-black tabular-nums text-[#0F52BA] dark:text-blue-300"
                >
                  {formatOmr(activeMilestone.withPlanBalanceOmr)}
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Breakdown View: Proportion Bars */
        <div data-testid="chart-breakdown-view" className="space-y-3 pt-1">
          {breakdownRows.map((row) => (
            <div key={row.id} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="text-[#334155] dark:text-slate-200">{row.label}</span>
                <span dir="ltr" className={`font-mono font-black tabular-nums ${row.textClass}`}>
                  {formatOmr(row.amount)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-[#061124] overflow-hidden border border-slate-200/70 dark:border-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${row.barClass}`}
                  style={{ width: `${Math.min(100, Math.max(row.amount > 0 ? 4 : 0, row.pct))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
