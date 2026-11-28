import type {
  CashflowItem,
  CompanyReceivable,
  CompanyRecord,
  CompanyRecordPatch,
  CompanyVariablePayable,
  CompanyWorkspaceState,
} from '../types/seola';
import { buildAgentProposal, computeLiquidityForecast, toBaisa, toOmr } from './seolaMath';

const roundOmr = (val: number): number => toOmr(toBaisa(val));

function dateFromDays(daysFromNow: number): string {
  return new Date(Date.now() + daysFromNow * 86400000).toISOString().slice(0, 10);
}

/**
 * Derives the unified 6-module CompanyRecord view from CompanyWorkspaceState.
 */
export function buildCompanyRecordFromWorkspace(ws: CompanyWorkspaceState): CompanyRecord {
  const existing = ws.companyRecord;

  const payrollItems = ws.items.filter((i) => i.type === 'PAYABLE_PAYROLL');
  const fixedItems = ws.items.filter((i) => i.type === 'FIXED_EXPENSE');
  const supplierItems = ws.items.filter((i) => i.type === 'PAYABLE_SUPPLIER');
  const receivableItems = ws.items.filter((i) => i.type === 'RECEIVABLE');

  const computedPayroll = roundOmr(
    payrollItems.reduce((sum, i) => sum + (i.status === 'PAID' ? 0 : i.amountOmr), 0)
  );
  const computedFixedTotal = roundOmr(
    fixedItems.reduce((sum, i) => sum + (i.status === 'PAID' ? 0 : i.amountOmr), 0)
  );

  const variablePayables: CompanyVariablePayable[] = supplierItems.map((s) => ({
    id: s.id,
    supplierName: s.counterpartyNameAr,
    supplierNameEn: s.counterpartyNameEn,
    amountOMR: s.amountOmr,
    dueInDays: s.daysFromNow,
    isFlexible: s.canDelayWithoutPenalty,
    graceDays: s.canDelayWithoutPenalty ? ws.guardrails.maxSupplierDelayDays : 0,
    status: s.status,
  }));

  const receivables: CompanyReceivable[] = receivableItems.map((r) => ({
    id: r.id,
    clientName: r.counterpartyNameAr,
    clientNameEn: r.counterpartyNameEn,
    amountOMR: r.amountOmr,
    dueInDays: r.daysFromNow,
    expectedSettlementDate: r.expectedSettlementDate,
    expectedDaysFromNow: r.expectedDaysFromNow,
    isVip: r.isVip,
    status: r.status,
    nboPaymentLink: r.nboPaymentLink,
  }));

  const monthlyRentOMR =
    existing?.monthlyRentOMR !== undefined ? existing.monthlyRentOMR : computedFixedTotal;
  const utilitiesAndFixedOMR =
    existing?.utilitiesAndFixedOMR !== undefined
      ? existing.utilitiesAndFixedOMR
      : Math.max(0, roundOmr(computedFixedTotal - monthlyRentOMR));

  return {
    companyName: ws.company.nameAr,
    companyNameEn: ws.company.nameEn,
    crNumber: ws.company.crNumber,
    nboBalanceOMR: roundOmr(ws.company.currentBalanceOmr),
    bankingMode: ws.guardrails.islamicMuznMode ? 'MUZN_ISLAMIC' : 'NBO_CONVENTIONAL',
    employeeCount: existing?.employeeCount ?? (ws.company.id === 'bluewave-logistics' ? 16 : 12),
    monthlyPayrollOMR:
      computedPayroll > 0 ? computedPayroll : existing?.monthlyPayrollOMR ?? 3500,
    payrollDayOfMonth: existing?.payrollDayOfMonth ?? 28,
    monthlyRentOMR,
    utilitiesAndFixedOMR,
    fixedDueDay: existing?.fixedDueDay ?? 10,
    variablePayables,
    receivables,
    maxAutoLoanOMR: roundOmr(ws.guardrails.maxAutoLoanOmr),
    autoMonthlyCheckInEnabled: existing?.autoMonthlyCheckInEnabled ?? true,
    isVerified: existing?.isVerified ?? false,
    onboardingStep: existing?.onboardingStep ?? 'STEP_2_PAYROLL',
    bundleApprovedAt: ws.bundleApprovedAt ?? existing?.bundleApprovedAt,
  };
}

/**
 * Applies a partial CompanyRecordPatch to CompanyWorkspaceState while keeping
 * Company, CompanyGuardrails, CashflowItems, and AgentProposal 100% synchronized.
 */
export function applyCompanyRecordPatchToWorkspace(
  ws: CompanyWorkspaceState,
  patch: CompanyRecordPatch
): CompanyWorkspaceState {
  const prevRecord = buildCompanyRecordFromWorkspace(ws);

  const nextBankingMode = patch.bankingMode ?? prevRecord.bankingMode;
  const isMuzn = nextBankingMode === 'MUZN_ISLAMIC';

  const nextGuardrails = {
    ...ws.guardrails,
    islamicMuznMode: isMuzn,
    maxAutoLoanOmr:
      patch.maxAutoLoanOMR !== undefined
        ? roundOmr(patch.maxAutoLoanOMR)
        : ws.guardrails.maxAutoLoanOmr,
  };

  const nextCompany = {
    ...ws.company,
    activeLoanType: isMuzn
      ? ('ISLAMIC_MUZN_MURABAHA' as const)
      : ('CONVENTIONAL_NBO' as const),
  };

  let nextItems: CashflowItem[] = [...ws.items];

  // Sync Module 2: Staff & WPS Payroll
  if (patch.monthlyPayrollOMR !== undefined) {
    const cleanPayroll = Math.max(0, roundOmr(patch.monthlyPayrollOMR));
    const nonPayroll = nextItems.filter((i) => i.type !== 'PAYABLE_PAYROLL');
    const existingPayroll = nextItems.find((i) => i.type === 'PAYABLE_PAYROLL');
    if (cleanPayroll > 0) {
      const payrollItem: CashflowItem = {
        id: existingPayroll?.id || `PAY-${ws.company.crNumber}-WPS`,
        companyId: ws.company.id,
        type: 'PAYABLE_PAYROLL',
        counterpartyNameAr: 'مسير رواتب الموظفين — نظام حماية الأجور (WPS)',
        counterpartyNameEn: 'Staff Payroll Batch — Oman WPS Compliance',
        isVip: true,
        amountOmr: cleanPayroll,
        dueDate: existingPayroll?.dueDate || dateFromDays(10),
        daysFromNow: existingPayroll?.daysFromNow ?? 10,
        status: existingPayroll?.status || 'PENDING',
        canDelayWithoutPenalty: false,
      };
      nextItems = [...nonPayroll, payrollItem];
    } else {
      nextItems = nonPayroll;
    }
  }

  // Sync Module 3: Fixed Monthly Commitments (Rent + Utilities/Operations)
  const nextRent =
    patch.monthlyRentOMR !== undefined
      ? Math.max(0, roundOmr(patch.monthlyRentOMR))
      : prevRecord.monthlyRentOMR;
  const nextUtilities =
    patch.utilitiesAndFixedOMR !== undefined
      ? Math.max(0, roundOmr(patch.utilitiesAndFixedOMR))
      : prevRecord.utilitiesAndFixedOMR;

  if (patch.monthlyRentOMR !== undefined || patch.utilitiesAndFixedOMR !== undefined) {
    const fixedTotal = roundOmr(nextRent + nextUtilities);
    const nonFixed = nextItems.filter((i) => i.type !== 'FIXED_EXPENSE');
    if (fixedTotal > 0) {
      const fixedItem: CashflowItem = {
        id: `FIX-${ws.company.crNumber}-01`,
        companyId: ws.company.id,
        type: 'FIXED_EXPENSE',
        counterpartyNameAr: 'الالتزامات الشهرية الثابتة (إيجار وتشغيل)',
        counterpartyNameEn: 'Fixed Monthly Commitments (Rent & Operations)',
        isVip: false,
        amountOmr: fixedTotal,
        dueDate: dateFromDays(8),
        daysFromNow: 8,
        status: 'PENDING',
        canDelayWithoutPenalty: false,
      };
      nextItems = [...nonFixed, fixedItem];
    } else {
      nextItems = nonFixed;
    }
  }

  // Sync Module 4: Variable Payables (Suppliers)
  if (patch.replaceSuppliers) {
    const nonSup = nextItems.filter((i) => i.type !== 'PAYABLE_SUPPLIER');
    const supItems: CashflowItem[] = patch.replaceSuppliers.map((s) => ({
      id: s.id,
      companyId: ws.company.id,
      type: 'PAYABLE_SUPPLIER',
      counterpartyNameAr: s.supplierName,
      counterpartyNameEn: s.supplierNameEn || s.supplierName,
      isVip: false,
      amountOmr: roundOmr(s.amountOMR),
      dueDate: dateFromDays(s.dueInDays),
      daysFromNow: s.dueInDays,
      status: s.status || 'PENDING',
      canDelayWithoutPenalty: s.isFlexible,
    }));
    nextItems = [...nonSup, ...supItems];
  } else if (patch.addSupplier && patch.addSupplier.amountOMR > 0) {
    const supId = `SUP-${Date.now().toString(36).toUpperCase()}`;
    nextItems = [
      {
        id: supId,
        companyId: ws.company.id,
        type: 'PAYABLE_SUPPLIER',
        counterpartyNameAr: patch.addSupplier.supplierName,
        counterpartyNameEn: patch.addSupplier.supplierNameEn || patch.addSupplier.supplierName,
        isVip: false,
        amountOmr: roundOmr(patch.addSupplier.amountOMR),
        dueDate: dateFromDays(patch.addSupplier.dueInDays),
        daysFromNow: patch.addSupplier.dueInDays,
        status: 'PENDING',
        canDelayWithoutPenalty: patch.addSupplier.isFlexible,
      },
      ...nextItems,
    ];
  }

  // Sync Module 5: Receivables (Client Invoices)
  if (patch.replaceReceivables) {
    const nonRec = nextItems.filter((i) => i.type !== 'RECEIVABLE');
    const recItems: CashflowItem[] = patch.replaceReceivables.map((r) => ({
      id: r.id,
      companyId: ws.company.id,
      type: 'RECEIVABLE',
      counterpartyNameAr: r.clientName,
      counterpartyNameEn: r.clientNameEn || r.clientName,
      isVip: r.isVip,
      amountOmr: roundOmr(r.amountOMR),
      dueDate: dateFromDays(r.dueInDays),
      daysFromNow: r.dueInDays,
      expectedSettlementDate: r.expectedSettlementDate,
      expectedDaysFromNow: r.expectedDaysFromNow,
      status: r.status || (r.dueInDays <= 0 ? 'OVERDUE' : 'PENDING'),
      canDelayWithoutPenalty: false,
      nboPaymentLink: r.nboPaymentLink || `https://pay.nbo.om/sme/${r.id}`,
    }));
    nextItems = [...recItems, ...nonRec];
  } else if (patch.addReceivable && patch.addReceivable.amountOMR > 0) {
    const recId = `INV-${Date.now().toString(36).toUpperCase()}`;
    nextItems = [
      {
        id: recId,
        companyId: ws.company.id,
        type: 'RECEIVABLE',
        counterpartyNameAr: patch.addReceivable.clientName,
        counterpartyNameEn: patch.addReceivable.clientNameEn || patch.addReceivable.clientName,
        isVip: patch.addReceivable.isVip,
        amountOmr: roundOmr(patch.addReceivable.amountOMR),
        dueDate: dateFromDays(patch.addReceivable.dueInDays),
        daysFromNow: patch.addReceivable.dueInDays,
        expectedSettlementDate: patch.addReceivable.expectedSettlementDate,
        expectedDaysFromNow: patch.addReceivable.expectedDaysFromNow,
        status: patch.addReceivable.status || (patch.addReceivable.dueInDays <= 0 ? 'OVERDUE' : 'PENDING'),
        canDelayWithoutPenalty: false,
        nboPaymentLink:
          patch.addReceivable.nboPaymentLink || `https://pay.nbo.om/sme/${recId}`,
      },
      ...nextItems,
    ];
  }

  // Targeted update of Expected Settlement Date on a single receivable
  if (patch.updateReceivableSettlement) {
    const { itemId, clientName, expectedSettlementDate, expectedDaysFromNow } =
      patch.updateReceivableSettlement;
    const unpaidReceivables = nextItems.filter(
      (i) => i.type === 'RECEIVABLE' && i.status !== 'PAID'
    );
    const normalizedTarget = (clientName || '').trim().toLowerCase();
    const matched =
      (itemId && unpaidReceivables.find((r) => r.id === itemId)) ||
      (normalizedTarget &&
        unpaidReceivables.find(
          (r) =>
            r.counterpartyNameAr.toLowerCase().includes(normalizedTarget) ||
            r.counterpartyNameEn.toLowerCase().includes(normalizedTarget)
        )) ||
      unpaidReceivables.find((r) => !r.expectedSettlementDate) ||
      unpaidReceivables[0];

    if (matched) {
      nextItems = nextItems.map((item) =>
        item.id === matched.id
          ? {
              ...item,
              expectedSettlementDate,
              expectedDaysFromNow,
            }
          : item
      );
    }
  }

  const nextVerified = patch.isVerified ?? prevRecord.isVerified;
  const nextStep = patch.onboardingStep ?? (nextVerified ? 'STEP_7_MONITORING' : prevRecord.onboardingStep);

  // Autonomous Monitoring Engine: if verified (or proposal already staged & still untouched),
  // prepare/refresh the unified rescue proposal whenever a deficit exists.
  const forecast = computeLiquidityForecast(nextCompany, nextItems, 15);
  let nextProposal = ws.proposal;
  if (
    nextVerified &&
    forecast.rawDeficitOmr > 0 &&
    (!ws.proposal ||
      (ws.proposal.ownerStatus === 'PENDING' && ws.proposal.bankOfficerStatus === 'PENDING'))
  ) {
    nextProposal = buildAgentProposal(nextCompany, nextGuardrails, nextItems);
  } else if (
    ws.proposal &&
    ws.proposal.ownerStatus === 'PENDING' &&
    ws.proposal.bankOfficerStatus === 'PENDING'
  ) {
    nextProposal = buildAgentProposal(nextCompany, nextGuardrails, nextItems);
  }

  const nextState: CompanyWorkspaceState = {
    ...ws,
    company: nextCompany,
    guardrails: nextGuardrails,
    items: nextItems,
    proposal: nextProposal,
    companyRecord: {
      ...prevRecord,
      companyName: nextCompany.nameAr,
      companyNameEn: nextCompany.nameEn,
      crNumber: nextCompany.crNumber,
      nboBalanceOMR: roundOmr(nextCompany.currentBalanceOmr),
      bankingMode: nextBankingMode,
      employeeCount: patch.employeeCount ?? prevRecord.employeeCount,
      monthlyPayrollOMR:
        patch.monthlyPayrollOMR !== undefined
          ? roundOmr(patch.monthlyPayrollOMR)
          : prevRecord.monthlyPayrollOMR,
      payrollDayOfMonth: patch.payrollDayOfMonth ?? prevRecord.payrollDayOfMonth,
      monthlyRentOMR: nextRent,
      utilitiesAndFixedOMR: nextUtilities,
      fixedDueDay: patch.fixedDueDay ?? prevRecord.fixedDueDay,
      maxAutoLoanOMR: nextGuardrails.maxAutoLoanOmr,
      autoMonthlyCheckInEnabled:
        patch.autoMonthlyCheckInEnabled ?? prevRecord.autoMonthlyCheckInEnabled,
      isVerified: nextVerified,
      onboardingStep: nextStep,
    },
  };

  // Re-sync variablePayables & receivables arrays cleanly from nextItems
  nextState.companyRecord = buildCompanyRecordFromWorkspace(nextState);
  return nextState;
}
