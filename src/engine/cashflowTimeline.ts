import type { AgentProposal, CashflowItem, Company } from '../types/seola';
import { toBaisa, toOmr } from './seolaMath';

export interface TimelineMilestone {
  day: number;
  labelAr: string;
  labelEn: string;
  eventAr?: string;
  eventEn?: string;
  baselineBalanceOmr: number;
  withPlanBalanceOmr: number;
  withExpectedSettlementBalanceOmr: number;
  expectedInflowsOmr: number;
  outflowsOmr: number;
  isWpsRiskDay: boolean;
}

export interface CashflowTimelineResult {
  firstDeficitDay: number | null;
  firstExpectedInflowDay: number | null;
  totalExpectedInflows15dOmr: number;
  lowestBaselineOmr: number;
  lowestWithPlanOmr: number;
  settlesAfterDeficit: boolean;
  milestones: TimelineMilestone[];
}

/**
 * Deterministic 15-day visual cashflow trajectory computed strictly in Baisa integers.
 */
export function computeCashflowTimeline(
  company: Company,
  items: CashflowItem[],
  proposal: AgentProposal | null,
  horizonDays = 15
): CashflowTimelineResult {
  const activePayables = items
    .filter(
      (i) =>
        (i.type === 'PAYABLE_PAYROLL' ||
          i.type === 'PAYABLE_SUPPLIER' ||
          i.type === 'FIXED_EXPENSE' ||
          i.type === 'VARIABLE_EXPENSE') &&
        i.status === 'PENDING' &&
        i.daysFromNow >= 0 &&
        i.daysFromNow <= horizonDays
    )
    .sort((a, b) => a.daysFromNow - b.daysFromNow);

  const expectedReceivables = items
    .filter(
      (i) =>
        i.type === 'RECEIVABLE' &&
        i.status !== 'PAID' &&
        typeof i.expectedDaysFromNow === 'number' &&
        Number.isFinite(i.expectedDaysFromNow) &&
        i.expectedDaysFromNow >= 0 &&
        i.expectedDaysFromNow <= horizonDays
    )
    .sort((a, b) => (a.expectedDaysFromNow ?? 0) - (b.expectedDaysFromNow ?? 0));

  const rescheduledIds = new Set(
    proposal?.rescheduledBills.map((b) => b.itemId) || []
  );
  const bridgeInjectionBaisa =
    proposal && proposal.ownerStatus !== 'EXECUTED'
      ? toBaisa(proposal.recommendedLoanOmr)
      : 0;

  const daysSet = new Set<number>([0, 5, horizonDays]);
  for (const p of activePayables) {
    daysSet.add(p.daysFromNow);
  }
  for (const r of expectedReceivables) {
    if (typeof r.expectedDaysFromNow === 'number') {
      daysSet.add(r.expectedDaysFromNow);
    }
  }
  const sortedDays = Array.from(daysSet).sort((a, b) => a - b);

  let baselineBaisa = toBaisa(company.currentBalanceOmr);
  let withPlanBaisa = toBaisa(company.currentBalanceOmr) + bridgeInjectionBaisa;
  let withExpectedBaisa = toBaisa(company.currentBalanceOmr);
  let firstDeficitDay: number | null = baselineBaisa < 0 ? 0 : null;
  let firstExpectedInflowDay: number | null = null;
  let totalExpectedInflowsBaisa = 0;
  let lowestBaselineBaisa = baselineBaisa;
  let lowestWithPlanBaisa = withPlanBaisa;

  const milestones: TimelineMilestone[] = [];

  for (const day of sortedDays) {
    const dueOnDay = activePayables.filter((p) => p.daysFromNow === day);
    const inflowsOnDay = expectedReceivables.filter((r) => r.expectedDaysFromNow === day);
    let hasPayroll = false;
    let dayOutflowBaisa = 0;
    let dayInflowBaisa = 0;

    for (const payable of dueOnDay) {
      const amtBaisa = toBaisa(payable.amountOmr);
      dayOutflowBaisa += amtBaisa;
      baselineBaisa -= amtBaisa;
      withExpectedBaisa -= amtBaisa;
      if (!rescheduledIds.has(payable.id)) {
        withPlanBaisa -= amtBaisa;
      }
      if (payable.type === 'PAYABLE_PAYROLL' || payable.type === 'FIXED_EXPENSE') {
        hasPayroll = true;
      }
    }

    for (const inflow of inflowsOnDay) {
      const amtBaisa = toBaisa(inflow.amountOmr);
      dayInflowBaisa += amtBaisa;
      withExpectedBaisa += amtBaisa;
      totalExpectedInflowsBaisa += amtBaisa;
      if (firstExpectedInflowDay === null) {
        firstExpectedInflowDay = day;
      }
    }

    if (baselineBaisa < 0 && firstDeficitDay === null) {
      firstDeficitDay = day;
    }
    if (baselineBaisa < lowestBaselineBaisa) lowestBaselineBaisa = baselineBaisa;
    if (withPlanBaisa < lowestWithPlanBaisa) lowestWithPlanBaisa = withPlanBaisa;

    const isWpsRiskDay = hasPayroll && baselineBaisa < 0;
    const labelAr = day === 0 ? 'اليوم' : `اليوم +${day}`;
    const labelEn = day === 0 ? 'Today' : `Day +${day}`;

    const arParts: string[] = [];
    const enParts: string[] = [];
    if (dueOnDay.length > 0) {
      arParts.push(dueOnDay.map((d) => d.counterpartyNameAr).join(' · '));
      enParts.push(dueOnDay.map((d) => d.counterpartyNameEn).join(' · '));
    }
    if (inflowsOnDay.length > 0) {
      arParts.push(inflowsOnDay.map((r) => `توقع سداد: ${r.counterpartyNameAr}`).join(' · '));
      enParts.push(inflowsOnDay.map((r) => `Expected Inflow: ${r.counterpartyNameEn}`).join(' · '));
    }

    const eventAr =
      arParts.length > 0
        ? arParts.join(' | ')
        : day === 0
        ? 'الرصيد الافتتاحي (NBO)'
        : day === horizonDays
        ? 'نهاية نافذة الـ 15 يوماً'
        : 'مراقبة مستقرة';

    const eventEn =
      enParts.length > 0
        ? enParts.join(' | ')
        : day === 0
        ? 'Opening NBO Balance'
        : day === horizonDays
        ? '15-Day Horizon Cutoff'
        : 'Nominal Check';

    milestones.push({
      day,
      labelAr,
      labelEn,
      eventAr,
      eventEn,
      baselineBalanceOmr: toOmr(baselineBaisa),
      withPlanBalanceOmr: toOmr(withPlanBaisa),
      withExpectedSettlementBalanceOmr: toOmr(withExpectedBaisa),
      expectedInflowsOmr: toOmr(dayInflowBaisa),
      outflowsOmr: toOmr(dayOutflowBaisa),
      isWpsRiskDay,
    });
  }

  return {
    firstDeficitDay,
    firstExpectedInflowDay,
    totalExpectedInflows15dOmr: toOmr(totalExpectedInflowsBaisa),
    lowestBaselineOmr: toOmr(lowestBaselineBaisa),
    lowestWithPlanOmr: toOmr(lowestWithPlanBaisa),
    settlesAfterDeficit:
      firstDeficitDay !== null &&
      (firstExpectedInflowDay === null || firstExpectedInflowDay > firstDeficitDay),
    milestones,
  };
}
