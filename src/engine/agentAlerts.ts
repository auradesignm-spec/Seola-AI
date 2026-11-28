import type { CompanyWorkspaceState, WorkspaceTab } from '../types/seola';
import { computeLiquidityForecast, formatOmr } from './seolaMath';

export type AgentAlertSeverity = 'critical' | 'warning' | 'info' | 'success';

export interface AgentAlertItem {
  id: string;
  kind: 'LIQUIDITY_GAP' | 'PENDING_OWNER_APPROVAL' | 'PENDING_BANK_APPROVAL' | 'OVERDUE_RECEIVABLE';
  severity: AgentAlertSeverity;
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
  targetTab: WorkspaceTab;
}

export interface AgentAlertSummary {
  pendingApprovalsCount: number;
  ownerApprovalPending: boolean;
  bankOfficerApprovalPending: boolean;
  hasLiquidityGap: boolean;
  liquidityGapCount: number;
  rawDeficitOmr: number;
  overdueReceivablesCount: number;
  totalActionableCount: number;
  alerts: AgentAlertItem[];
}

export interface AgentToastMessage {
  id: string;
  severity: AgentAlertSeverity;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  timestamp: string;
  targetTab?: WorkspaceTab;
}

/**
 * Pure deterministic calculation of pending human approvals and 15-day liquidity gaps
 * for the Top Command Bar notification badges and Alert Center.
 */
export function computeAgentAlertSummary(workspace: CompanyWorkspaceState): AgentAlertSummary {
  const { company, items, proposal } = workspace;
  const forecast = computeLiquidityForecast(company, items, 15);

  const ownerApprovalPending = Boolean(proposal && proposal.ownerStatus === 'PENDING');
  const bankOfficerApprovalPending = Boolean(proposal && proposal.bankOfficerStatus === 'PENDING');
  const pendingApprovalsCount =
    (ownerApprovalPending ? 1 : 0) + (bankOfficerApprovalPending ? 1 : 0);

  const hasLiquidityGap = forecast.rawDeficitOmr > 0;
  const liquidityGapCount = hasLiquidityGap ? 1 : 0;

  const overdueReceivables = items.filter(
    (item) =>
      item.type === 'RECEIVABLE' &&
      (item.status === 'OVERDUE' || (item.status === 'PENDING' && item.daysFromNow <= 0))
  );

  const alerts: AgentAlertItem[] = [];

  if (ownerApprovalPending && proposal) {
    alerts.push({
      id: `alert-owner-${proposal.id}`,
      kind: 'PENDING_OWNER_APPROVAL',
      severity: 'warning',
      titleAr: 'اعتماد بشري مطلوب: صاحب المنشأة',
      titleEn: 'Human Approval Needed: SME Owner',
      detailAr: `بانتظار توقيع صاحب المنشأة على خطة التمويل (${formatOmr(proposal.recommendedLoanOmr)}) وجدولة الموردين.`,
      detailEn: `Awaiting SME Owner sign-off on ${formatOmr(proposal.recommendedLoanOmr)} liquidity plan.`,
      targetTab: 'zone-oversight',
    });
  }

  if (bankOfficerApprovalPending && proposal) {
    alerts.push({
      id: `alert-bank-${proposal.id}`,
      kind: 'PENDING_BANK_APPROVAL',
      severity: 'warning',
      titleAr: 'اعتماد بشري مطلوب: موظف ائتمان NBO / مُزن',
      titleEn: 'Human Approval Needed: NBO / Muzn Officer',
      detailAr: `مذكرة الائتمان (${formatOmr(proposal.recommendedLoanOmr)}) بتغطية ${proposal.invoiceCoverageRatioPct.toFixed(1)}% جاهزة للاعتماد.`,
      detailEn: `Credit memo (${formatOmr(proposal.recommendedLoanOmr)}, ${proposal.invoiceCoverageRatioPct.toFixed(1)}% coverage) awaiting officer sign-off.`,
      targetTab: 'zone-oversight',
    });
  }

  if (hasLiquidityGap) {
    alerts.push({
      id: `alert-gap-${company.id}`,
      kind: 'LIQUIDITY_GAP',
      severity: 'critical',
      titleAr: `فجوة سيولة قادمة خلال 15 يوماً (\u2066-${formatOmr(forecast.rawDeficitOmr)}\u2069)`,
      titleEn: `Upcoming 15-Day Liquidity Gap (-${formatOmr(forecast.rawDeficitOmr)})`,
      detailAr: `التزامات الرواتب والموردين (${formatOmr(forecast.upcomingOutflows15dOmr)}) تتجاوز الرصيد التشغيلي (${formatOmr(forecast.openingBalanceOmr)}).`,
      detailEn: `15-day WPS & supplier obligations (${formatOmr(forecast.upcomingOutflows15dOmr)}) exceed operating balance (${formatOmr(forecast.openingBalanceOmr)}).`,
      targetTab: 'zone-agent',
    });
  }

  if (overdueReceivables.length > 0) {
    alerts.push({
      id: `alert-rec-${company.id}`,
      kind: 'OVERDUE_RECEIVABLE',
      severity: 'info',
      titleAr: `${overdueReceivables.length} فواتير عملاء مستحقة التحصيل`,
      titleEn: `${overdueReceivables.length} Overdue Client Invoices`,
      detailAr: `إجمالي الذمم المتأخرة ${formatOmr(forecast.overdueReceivablesOmr)} جاهزة للتحصيل عبر روابط NBO.`,
      detailEn: `Total overdue receivables of ${formatOmr(forecast.overdueReceivablesOmr)} ready for NBO Link collection.`,
      targetTab: 'zone-agent',
    });
  }

  return {
    pendingApprovalsCount,
    ownerApprovalPending,
    bankOfficerApprovalPending,
    hasLiquidityGap,
    liquidityGapCount,
    rawDeficitOmr: forecast.rawDeficitOmr,
    overdueReceivablesCount: overdueReceivables.length,
    totalActionableCount: pendingApprovalsCount + liquidityGapCount,
    alerts,
  };
}
