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
  isWpsRiskDay: boolean;
}

export interface CashflowTimelineResult {
  firstDeficitDay: number | null;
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
  const sortedDays = Array.from(daysSet).sort((a, b) => a - b);

  let baselineBaisa = toBaisa(company.currentBalanceOmr);
  let withPlanBaisa = toBaisa(company.currentBalanceOmr) + bridgeInjectionBaisa;
  let firstDeficitDay: number | null = baselineBaisa < 0 ? 0 : null;

  const milestones: TimelineMilestone[] = [];

  for (const day of sortedDays) {
    const dueOnDay = activePayables.filter((p) => p.daysFromNow === day);
    let hasPayroll = false;

    for (const payable of dueOnDay) {
      const amtBaisa = toBaisa(payable.amountOmr);
      baselineBaisa -= amtBaisa;
      if (!rescheduledIds.has(payable.id)) {
        withPlanBaisa -= amtBaisa;
      }
      if (payable.type === 'PAYABLE_PAYROLL' || payable.type === 'FIXED_EXPENSE') {
        hasPayroll = true;
      }
    }

    if (baselineBaisa < 0 && firstDeficitDay === null) {
      firstDeficitDay = day;
    }

    const isWpsRiskDay = hasPayroll && baselineBaisa < 0;
    const labelAr = day === 0 ? 'اليوم' : `اليوم +${day}`;
    const labelEn = day === 0 ? 'Today' : `Day +${day}`;

    const eventAr =
      dueOnDay.length > 0
        ? dueOnDay.map((d) => d.counterpartyNameAr).join(' · ')
        : day === 0
        ? 'الرصيد الافتتاحي (NBO)'
        : day === horizonDays
        ? 'نهاية نافذة الـ 15 يوماً'
        : 'مراقبة مستقرة';

    const eventEn =
      dueOnDay.length > 0
        ? dueOnDay.map((d) => d.counterpartyNameEn).join(' · ')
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
      isWpsRiskDay,
    });
  }

  return {
    firstDeficitDay,
    milestones,
  };
}
