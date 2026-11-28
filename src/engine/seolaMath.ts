import type {
  AgentProposal,
  AuditLogEntry,
  CashflowItem,
  CollectionDraft,
  Company,
  CompanyGuardrails,
  CompanyWorkspaceState,
  FinancingType,
  RescheduledBillAction,
} from '../types/seola';

/**
 * Exact Omani Rial (OMR) <-> Baisa integer arithmetic.
 * 1 OMR = 1,000 Baisa (DECIMAL(15, 3)).
 */
export function toBaisa(omr: number): number {
  if (!Number.isFinite(omr)) return 0;
  return Math.round(omr * 1000);
}

export function toOmr(baisa: number): number {
  return Math.round(baisa) / 1000;
}

export function formatOmr(omr: number, includeUnit = true): string {
  const baisa = toBaisa(omr);
  const negative = baisa < 0;
  const absBaisa = Math.abs(baisa);
  const whole = Math.floor(absBaisa / 1000);
  const frac = String(absBaisa % 1000).padStart(3, '0');
  const formattedWhole = whole.toLocaleString('en-US');
  const sign = negative ? '-' : '';
  return includeUnit ? `${sign}${formattedWhole}.${frac} OMR` : `${sign}${formattedWhole}.${frac}`;
}

/**
 * Deterministic SHA-256 hex digest using Web Crypto (browser) or Node crypto fallback.
 * Guarantees verifiable 64-char hex output in all environments.
 */
export async function computeSha256Hex(payload: unknown): Promise<string> {
  const canonical = JSON.stringify(payload, Object.keys(payload as Record<string, unknown>).sort());
  const encoder = new TextEncoder();
  const data = encoder.encode(canonical);

  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Fallback for older Node test contexts if crypto.subtle is absent
  const nodeCrypto = await import('node:crypto');
  return nodeCrypto.createHash('sha256').update(canonical).digest('hex');
}

export interface LiquidityForecastSummary {
  horizonDays: number;
  openingBalanceOmr: number;
  upcomingOutflows15dOmr: number;
  payrollOutflows15dOmr: number;
  supplierOutflows15dOmr: number;
  fixedOutflows15dOmr: number;
  variableOutflows15dOmr: number;
  overdueReceivablesOmr: number;
  rawProjectedBalance15dOmr: number;
  rawDeficitOmr: number;
}

/**
 * Step 1: Deterministic 15-Day Liquidity Math (zero LLM guesswork).
 */
export function computeLiquidityForecast(
  company: Company,
  items: CashflowItem[],
  horizonDays = 15
): LiquidityForecastSummary {
  const balanceBaisa = toBaisa(company.currentBalanceOmr);

  let payrollBaisa = 0;
  let supplierBaisa = 0;
  let fixedExtraBaisa = 0;
  let variableExtraBaisa = 0;
  let overdueReceivableBaisa = 0;

  for (const item of items) {
    if (item.status === 'PAID') continue;

    if (item.type === 'PAYABLE_PAYROLL' && item.status === 'PENDING' && item.daysFromNow <= horizonDays) {
      payrollBaisa += toBaisa(item.amountOmr);
    } else if (
      item.type === 'FIXED_EXPENSE' &&
      item.status === 'PENDING' &&
      item.daysFromNow <= horizonDays
    ) {
      fixedExtraBaisa += toBaisa(item.amountOmr);
    } else if (
      item.type === 'PAYABLE_SUPPLIER' &&
      item.status === 'PENDING' &&
      item.daysFromNow <= horizonDays
    ) {
      supplierBaisa += toBaisa(item.amountOmr);
    } else if (
      item.type === 'VARIABLE_EXPENSE' &&
      item.status === 'PENDING' &&
      item.daysFromNow <= horizonDays
    ) {
      variableExtraBaisa += toBaisa(item.amountOmr);
    } else if (item.type === 'RECEIVABLE' && (item.status === 'OVERDUE' || item.status === 'PENDING')) {
      if (item.daysFromNow <= 0 || item.status === 'OVERDUE') {
        overdueReceivableBaisa += toBaisa(item.amountOmr);
      }
    }
  }

  const fixedTotalBaisa = payrollBaisa + fixedExtraBaisa;
  const variableTotalBaisa = supplierBaisa + variableExtraBaisa;
  const totalOutflowsBaisa = fixedTotalBaisa + variableTotalBaisa;
  const projectedBalanceBaisa = balanceBaisa - totalOutflowsBaisa;
  const rawDeficitBaisa = projectedBalanceBaisa < 0 ? Math.abs(projectedBalanceBaisa) : 0;

  return {
    horizonDays,
    openingBalanceOmr: toOmr(balanceBaisa),
    upcomingOutflows15dOmr: toOmr(totalOutflowsBaisa),
    payrollOutflows15dOmr: toOmr(payrollBaisa),
    supplierOutflows15dOmr: toOmr(supplierBaisa),
    fixedOutflows15dOmr: toOmr(fixedTotalBaisa),
    variableOutflows15dOmr: toOmr(variableTotalBaisa),
    overdueReceivablesOmr: toOmr(overdueReceivableBaisa),
    rawProjectedBalance15dOmr: toOmr(projectedBalanceBaisa),
    rawDeficitOmr: toOmr(rawDeficitBaisa),
  };
}

/**
 * Step 2 & 3: Guardrail Enforcement + Optimal Liquidity Plan + Credit Underwriting Memo.
 */
export function buildAgentProposal(
  company: Company,
  guardrails: CompanyGuardrails,
  items: CashflowItem[],
  nowIso = new Date().toISOString()
): AgentProposal {
  const forecast = computeLiquidityForecast(company, items, 15);

  let deficitRemainingBaisa = toBaisa(forecast.rawDeficitOmr);
  let reliefBaisa = 0;
  const rescheduledBills: RescheduledBillAction[] = [];

  // 1. First optimize free internal liquidity: delay penalty-free supplier/variable bills within guardrail days
  if (deficitRemainingBaisa > 0 && guardrails.maxSupplierDelayDays > 0) {
    const delayableSuppliers = items
      .filter(
        (i) =>
          (i.type === 'PAYABLE_SUPPLIER' || i.type === 'VARIABLE_EXPENSE') &&
          i.status === 'PENDING' &&
          i.daysFromNow <= 15 &&
          i.canDelayWithoutPenalty
      )
      .sort((a, b) => toBaisa(a.amountOmr) - toBaisa(b.amountOmr));

    for (const bill of delayableSuppliers) {
      if (deficitRemainingBaisa <= 0) break;
      const billBaisa = toBaisa(bill.amountOmr);
      const newDays = bill.daysFromNow + Math.min(guardrails.maxSupplierDelayDays, 15);
      if (newDays > 15) {
        reliefBaisa += billBaisa;
        deficitRemainingBaisa = Math.max(0, deficitRemainingBaisa - billBaisa);
        rescheduledBills.push({
          itemId: bill.id,
          counterpartyNameAr: bill.counterpartyNameAr,
          counterpartyNameEn: bill.counterpartyNameEn,
          amountOmr: bill.amountOmr,
          originalDaysFromNow: bill.daysFromNow,
          newDaysFromNow: newDays,
          savedNowOmr: bill.amountOmr,
        });
      }
    }
  }

  // 2. Draft client reminders respecting VIP protection guardrail
  const collectionDrafts: CollectionDraft[] = [];
  if (guardrails.autoRemindClients) {
    const overdueReceivables = items.filter(
      (i) => i.type === 'RECEIVABLE' && (i.status === 'OVERDUE' || (i.status === 'PENDING' && i.daysFromNow <= 0))
    );

    for (const inv of overdueReceivables) {
      const isGentleVip = inv.isVip && guardrails.excludeVipFromHarshReminders;
      const formattedAmt = formatOmr(inv.amountOmr);
      const link = inv.nboPaymentLink || `https://pay.nbo.om/sme/${inv.id}`;

      collectionDrafts.push({
        itemId: inv.id,
        counterpartyNameAr: inv.counterpartyNameAr,
        counterpartyNameEn: inv.counterpartyNameEn,
        amountOmr: inv.amountOmr,
        isVip: inv.isVip,
        tone: isGentleVip ? 'GENTLE_VIP' : 'STANDARD_NBO_LINK',
        nboPaymentLink: link,
        messageAr: isGentleVip
          ? `الأفاضل ${inv.counterpartyNameAr} المحترمين، نقدر شراكتنا الاستراتيجية معكم. تذكير ودي بخصوص الفاتورة المستحقة بمبلغ ${formattedAmt}، ويسعدنا تيسير السداد عبر رابط بنك عمان الوطني الموحد: ${link}`
          : `إشعار سداد آلي من ${company.nameAr}: تستحق عليكم فاتورة بمبلغ ${formattedAmt}. يرجى السداد الفوري عبر بوابة الدفع السريع لبنك عمان الوطني (NBO): ${link}`,
        messageEn: isGentleVip
          ? `Dear valued partner ${inv.counterpartyNameEn}, we appreciate our long-standing relationship. A courtesy reminder regarding invoice ${formattedAmt} — you may settle conveniently via NBO Payment Link: ${link}`
          : `Automated payment notice from ${company.nameEn}: Invoice of ${formattedAmt} is now overdue. Please complete settlement via NBO Payment Gateway: ${link}`,
      });
    }
  }

  // 3. Enforce Max Auto-Loan Cap Guardrail
  const maxCapBaisa = toBaisa(guardrails.maxAutoLoanOmr);
  const netCashGapBaisa = deficitRemainingBaisa;
  const recommendedLoanBaisa = Math.min(netCashGapBaisa, maxCapBaisa);
  const cappedByGuardrail = netCashGapBaisa > maxCapBaisa;

  const overdueReceivableBaisa = toBaisa(forecast.overdueReceivablesOmr);
  const coverageRatioPct =
    recommendedLoanBaisa > 0
      ? Math.round((overdueReceivableBaisa / recommendedLoanBaisa) * 1000) / 10
      : 100;

  const financingType: FinancingType = guardrails.islamicMuznMode
    ? 'ISLAMIC_MUZN_MURABAHA'
    : 'CONVENTIONAL_NBO';

  // 15-day annualized profit/interest estimate: 4.5% APR Murabaha or 5.2% APR NBO Bridge
  const annualRateBps = financingType === 'ISLAMIC_MUZN_MURABAHA' ? 450 : 520;
  const feeBaisa = Math.round((recommendedLoanBaisa * annualRateBps * 15) / (10000 * 365));

  const recommendedLoanOmr = toOmr(recommendedLoanBaisa);
  const estimatedFeeOmr = toOmr(feeBaisa);
  const netCashGapOmr = toOmr(netCashGapBaisa);
  const rescheduledReliefOmr = toOmr(reliefBaisa);

  const creditScoreBand =
    coverageRatioPct >= 300 ? 'A+ (Prime Collateral)' : coverageRatioPct >= 150 ? 'A (Strong Coverage)' : 'B+ (Guarded)';

  const creditMemoAr =
    recommendedLoanBaisa === 0
      ? `تغطية ذاتية كاملة: لا يلزم تمويل بنكي بعد إعادة جدولة التزامات الموردين بمبلغ ${formatOmr(rescheduledReliefOmr)}.`
      : financingType === 'ISLAMIC_MUZN_MURABAHA'
      ? `مذكرة ائتمان شرعية (مُزن للصيرفة الإسلامية — مرابحة سلع): يُوصى بمنح تمويل جسر تشغيلي بقيمة ${formatOmr(recommendedLoanOmr)} لتغطية التزامات نظام حماية الأجور (WPS) لمدة 15 يوماً. القرض مغطى بنسبة ${coverageRatioPct.toFixed(1)}% بفواتير مستحقة قدرها ${formatOmr(forecast.overdueReceivablesOmr)} مع تفعيل السداد التلقائي فور التحصيل. هامش الربح المعلوم: ${formatOmr(estimatedFeeOmr)}.`
      : `مذكرة ائتمان آلية (بنك عمان الوطني NBO — تسهيل رأس مال عامل): يُوصى بصرف جسر سيولة قصير الأجل بقيمة ${formatOmr(recommendedLoanOmr)} لسد فجوة الرواتب بعد تأجيل فاتورة مورد بدون غرامة (${formatOmr(rescheduledReliefOmr)}). نسبة تغطية الفواتير: ${coverageRatioPct.toFixed(1)}%. تكلفة التمويل لـ 15 يوماً: ${formatOmr(estimatedFeeOmr)}.`;

  const creditMemoEn =
    recommendedLoanBaisa === 0
      ? `Self-funded liquidity optimization: zero external facility required after penalty-free supplier rescheduling of ${formatOmr(rescheduledReliefOmr)}.`
      : financingType === 'ISLAMIC_MUZN_MURABAHA'
      ? `Sharia Credit Memo (Muzn Islamic Banking — Commodity Murabaha): Recommend instant 15-day working-capital bridge of ${formatOmr(recommendedLoanOmr)} to protect WPS payroll continuity. Backed by ${coverageRatioPct.toFixed(1)}% verified receivables (${formatOmr(forecast.overdueReceivablesOmr)}) with automated escrow sweep upon settlement. Fixed Murabaha profit: ${formatOmr(estimatedFeeOmr)}.`
      : `Automated Credit Memo (NBO Corporate Micro-Facility): Recommend 15-day bridge disbursement of ${formatOmr(recommendedLoanOmr)} after ${formatOmr(rescheduledReliefOmr)} penalty-free supplier rescheduling. Receivables coverage ratio: ${coverageRatioPct.toFixed(1)}%. Estimated 15-day facility cost: ${formatOmr(estimatedFeeOmr)}.`;

  return {
    id: `PROP-${company.id}-${Date.now().toString(36).toUpperCase()}`,
    companyId: company.id,
    createdAt: nowIso,
    horizonDays: 15,
    openingBalanceOmr: forecast.openingBalanceOmr,
    upcomingOutflows15dOmr: forecast.upcomingOutflows15dOmr,
    overdueReceivablesOmr: forecast.overdueReceivablesOmr,
    rawDeficitOmr: forecast.rawDeficitOmr,
    rescheduledReliefOmr,
    netCashGapOmr,
    recommendedLoanOmr,
    cappedByGuardrail,
    invoiceCoverageRatioPct: coverageRatioPct,
    financingType,
    estimatedFeeOmr,
    ownerStatus: 'PENDING',
    bankOfficerStatus: 'PENDING',
    collectionDrafts,
    rescheduledBills,
    creditMemoAr,
    creditMemoEn,
    creditScoreBand,
  };
}

/**
 * Dual Human-in-the-Loop Gate Execution:
 * Funds are disbursed ONLY when BOTH ownerStatus === 'APPROVED' and bankOfficerStatus === 'APPROVED'.
 */
export function applyProposalApproval(
  state: CompanyWorkspaceState,
  role: 'owner' | 'bank_officer',
  decision: 'APPROVED' | 'REJECTED'
): { nextState: CompanyWorkspaceState; executed: boolean } {
  if (!state.proposal) {
    return { nextState: state, executed: false };
  }

  const updatedProposal: AgentProposal = {
    ...state.proposal,
    ownerStatus: role === 'owner' ? decision : state.proposal.ownerStatus,
    bankOfficerStatus: role === 'bank_officer' ? decision : state.proposal.bankOfficerStatus,
  };

  const bothApproved =
    updatedProposal.ownerStatus === 'APPROVED' &&
    updatedProposal.bankOfficerStatus === 'APPROVED';

  if (!bothApproved) {
    return {
      nextState: {
        ...state,
        proposal: updatedProposal,
      },
      executed: false,
    };
  }

  // Dual approval reached -> disburse bridge loan, reschedule supplier bills
  const newBalanceBaisa =
    toBaisa(state.company.currentBalanceOmr) + toBaisa(updatedProposal.recommendedLoanOmr);
  const newLoanBaisa =
    toBaisa(state.company.activeLoanOmr) + toBaisa(updatedProposal.recommendedLoanOmr);

  const rescheduledIds = new Set(updatedProposal.rescheduledBills.map((b) => b.itemId));
  const rescheduledMap = new Map(updatedProposal.rescheduledBills.map((b) => [b.itemId, b]));

  const nextItems: CashflowItem[] = state.items.map((item) => {
    if (!rescheduledIds.has(item.id)) return item;
    const action = rescheduledMap.get(item.id);
    return {
      ...item,
      status: 'RESCHEDULED',
      daysFromNow: action ? action.newDaysFromNow : item.daysFromNow + 10,
    };
  });

  const executedProposal: AgentProposal = {
    ...updatedProposal,
    ownerStatus: 'EXECUTED',
    bankOfficerStatus: 'EXECUTED',
  };

  return {
    nextState: {
      ...state,
      company: {
        ...state.company,
        currentBalanceOmr: toOmr(newBalanceBaisa),
        activeLoanOmr: toOmr(newLoanBaisa),
        activeLoanType: updatedProposal.financingType,
      },
      items: nextItems,
      proposal: executedProposal,
    },
    executed: true,
  };
}

export interface AutoRepaymentResult {
  nextState: CompanyWorkspaceState;
  invoicePaidOmr: number;
  repaidToBankOmr: number;
  netCreditedToCompanyOmr: number;
  remainingLoanOmr: number;
}

/**
 * Auto-Repayment Loop:
 * When a client pays an overdue invoice, Seola AI automatically sweeps the active NBO/Muzn
 * micro-loan first and credits the remainder directly to the SME's NBO operating account.
 */
export function simulateInvoiceRepayment(
  state: CompanyWorkspaceState,
  itemId: string
): AutoRepaymentResult | null {
  const target = state.items.find((i) => i.id === itemId && i.type === 'RECEIVABLE');
  if (!target || target.status === 'PAID') return null;

  const invoiceBaisa = toBaisa(target.amountOmr);
  const activeLoanBaisa = toBaisa(state.company.activeLoanOmr);
  const repaidBaisa = Math.min(invoiceBaisa, activeLoanBaisa);
  const netCreditBaisa = invoiceBaisa - repaidBaisa;
  const remainingLoanBaisa = activeLoanBaisa - repaidBaisa;
  const nextBalanceBaisa = toBaisa(state.company.currentBalanceOmr) + netCreditBaisa;

  const nextItems = state.items.map((item) =>
    item.id === itemId ? { ...item, status: 'PAID' as const } : item
  );

  return {
    nextState: {
      ...state,
      company: {
        ...state.company,
        currentBalanceOmr: toOmr(nextBalanceBaisa),
        activeLoanOmr: toOmr(remainingLoanBaisa),
      },
      items: nextItems,
    },
    invoicePaidOmr: toOmr(invoiceBaisa),
    repaidToBankOmr: toOmr(repaidBaisa),
    netCreditedToCompanyOmr: toOmr(netCreditBaisa),
    remainingLoanOmr: toOmr(remainingLoanBaisa),
  };
}

export async function createAuditEntry(
  companyId: string,
  agentStep: AuditLogEntry['agentStep'],
  summaryAr: string,
  summaryEn: string,
  payload: Record<string, unknown>,
  createdAt = new Date().toISOString()
): Promise<AuditLogEntry> {
  const recordHash = await computeSha256Hex({
    companyId,
    agentStep,
    payload,
    createdAt,
  });

  return {
    id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    companyId,
    agentStep,
    summaryAr,
    summaryEn,
    payload,
    recordHash,
    createdAt,
  };
}
