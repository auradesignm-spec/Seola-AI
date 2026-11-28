import type {
  BankingMode,
  CashflowItem,
  CashflowType,
  CompanyRecordPatch,
  CompanyReceivable,
  CompanyVariablePayable,
  CompanyWorkspaceState,
  CopilotAction,
  CopilotChatRequest,
  CopilotChatResponse,
  CopilotChoiceCard,
  CopilotOnboardingStep,
  CopilotParsedCashflowItem,
  CopilotPendingSlot,
  CopilotVerificationCard,
  Locale,
  NewCustomerOnboardingDraft,
  NewCustomerSubStep,
  ProactiveAlertPayload,
  SequentialOnboardingStep,
} from '../types/seola';
import {
  buildAgentProposal,
  computeLiquidityForecast,
  formatOmr,
  toBaisa,
  toOmr,
} from './seolaMath';
import { computeCashflowTimeline } from './cashflowTimeline';

const roundOmr = (val: number): number => toOmr(toBaisa(val));

export const INITIAL_ENTRY_CHOICE_CARDS: CopilotChoiceCard[] = [
  {
    id: 'new_customer',
    variant: 'primary',
    titleAr: 'أنا عميل جديد (تسجيل منشأتي من الصفر)',
    titleEn: 'New Customer (Register My Company from Scratch)',
    subtitleAr: 'إنشاء ملف شركة جديد خطوة بخطوة وحفظه في قاعدة البيانات.',
    subtitleEn: 'Create a brand-new company profile step-by-step and save it to the database.',
    promptAr: 'أنا عميل جديد (تسجيل منشأتي من الصفر)',
    promptEn: 'New Customer — Register my company from scratch',
  },
  {
    id: 'live_demo',
    variant: 'emerald',
    titleAr: 'تجربة الديمو الكاملة (استعراض آلية الوكيل)',
    titleEn: 'Full Live Demo Mode (Agentic Workflow)',
    subtitleAr: 'دخول فوري بسيناريو واقعي جاهز لمشاهدة الرصد الذاتي والاعتماد المزدوج.',
    subtitleEn: 'Instant access with a pre-configured scenario to watch autonomous monitoring & dual approval.',
    promptAr: 'تجربة الديمو الكاملة (استعراض آلية الوكيل)',
    promptEn: 'Full Live Demo Mode',
  },
];
import {
  applyCompanyRecordPatchToWorkspace,
  buildCompanyRecordFromWorkspace,
} from './companyRecordSync';

export interface CreditCoverageEvaluation {
  receivablesOmr: number;
  bridgeLoanOmr: number;
  coverageRatioPct: number;
  tier: 'OPTIMAL' | 'ACCEPTABLE' | 'INSUFFICIENT';
  labelAr: string;
  labelEn: string;
}

/**
 * Deterministic OMR credit coverage calculation using Baisa integer math.
 */
export function calculateCreditCoverage(
  receivablesOmr: number,
  bridgeLoanOmr: number
): CreditCoverageEvaluation {
  const recBaisa = Math.max(0, toBaisa(receivablesOmr));
  const loanBaisa = Math.max(0, toBaisa(bridgeLoanOmr));

  if (loanBaisa === 0) {
    return {
      receivablesOmr: recBaisa / 1000,
      bridgeLoanOmr: 0,
      coverageRatioPct: recBaisa > 0 ? 400.0 : 100.0,
      tier: 'OPTIMAL',
      labelAr: 'مغطى بالكامل ومؤهل للاعتماد الفوري',
      labelEn: 'Fully collateralized & eligible for instant approval',
    };
  }

  const coverageRatioPct = Math.round((recBaisa / loanBaisa) * 1000) / 10;

  if (coverageRatioPct >= 150) {
    return {
      receivablesOmr: recBaisa / 1000,
      bridgeLoanOmr: loanBaisa / 1000,
      coverageRatioPct,
      tier: 'OPTIMAL',
      labelAr: 'مغطى بالكامل ومؤهل للاعتماد الفوري',
      labelEn: 'Fully collateralized & eligible for instant approval',
    };
  }

  if (coverageRatioPct >= 100) {
    return {
      receivablesOmr: recBaisa / 1000,
      bridgeLoanOmr: loanBaisa / 1000,
      coverageRatioPct,
      tier: 'ACCEPTABLE',
      labelAr: 'تغطية مقبولة مع مراجعة الضوابط',
      labelEn: 'Acceptable coverage pending guardrail review',
    };
  }

  return {
    receivablesOmr: recBaisa / 1000,
    bridgeLoanOmr: loanBaisa / 1000,
    coverageRatioPct,
    tier: 'INSUFFICIENT',
    labelAr: 'تغطية غير كافية — يتطلب تقليص مبلغ القرض',
    labelEn: 'Insufficient coverage — reduce requested facility',
  };
}

function normalizeArabicNumerals(input: string): string {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  return input
    .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
    .replace(/٬/g, ',')
    .replace(/٫/g, '.');
}

function extractCrCandidate(text: string): string | null {
  const normalized = normalizeArabicNumerals(text);
  const match = normalized.match(/\b(\d{5,9})\b/);
  return match ? match[1] : null;
}

function extractAllNumbers(text: string): number[] {
  const normalized = normalizeArabicNumerals(text);
  const matches = normalized.match(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,3})?/g);
  if (!matches) return [];
  return matches
    .map((m) => Number(m.replace(/,/g, '')))
    .filter((n) => Number.isFinite(n));
}

function extractOmrAmount(text: string): number | null {
  const nums = extractAllNumbers(text);
  for (const n of nums) {
    if (n > 0) return toOmr(toBaisa(n));
  }
  return null;
}

function isoDateFromDays(daysFromNow: number): string {
  return new Date(Date.now() + daysFromNow * 86400000).toISOString().slice(0, 10);
}

/**
 * Parses expected settlement dates from natural Arabic/English input or ISO/DMY date strings.
 */
export function parseExpectedDateFromMessage(
  text: string
): { expectedSettlementDate: string; expectedDaysFromNow: number; matchedSnippet: string } | null {
  const normalized = normalizeArabicNumerals(text.trim());
  const lower = normalized.toLowerCase();

  // 1. ISO YYYY-MM-DD
  const isoMatch = normalized.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const iso = isoMatch[1];
    const parsedTime = Date.parse(`${iso}T00:00:00Z`);
    if (Number.isFinite(parsedTime)) {
      const todayIso = new Date().toISOString().slice(0, 10);
      const todayTime = Date.parse(`${todayIso}T00:00:00Z`);
      const diffDays = Math.max(0, Math.min(90, Math.round((parsedTime - todayTime) / 86400000)));
      return {
        expectedSettlementDate: iso,
        expectedDaysFromNow: diffDays,
        matchedSnippet: isoMatch[0],
      };
    }
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = normalized.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const parsedTime = Date.parse(`${iso}T00:00:00Z`);
      if (Number.isFinite(parsedTime)) {
        const todayIso = new Date().toISOString().slice(0, 10);
        const todayTime = Date.parse(`${todayIso}T00:00:00Z`);
        const diffDays = Math.max(0, Math.min(90, Math.round((parsedTime - todayTime) / 86400000)));
        return {
          expectedSettlementDate: iso,
          expectedDaysFromNow: diffDays,
          matchedSnippet: dmyMatch[0],
        };
      }
    }
  }

  // 3. Explicit numeric day offset ("بعد 5 أيام" / "خلال 6 أيام" / "يوم +5" / "in 5 days" / "after 5 days")
  const relMatch =
    normalized.match(/(?:بعد|خلال|في\s*غضون|في\s*يوم|يوم)\s*\+?\s*(\d{1,2})\s*(?:يوم|أيام|ايام|days?)?/i) ||
    normalized.match(/(?:in|after|within|day)\s*\+?\s*(\d{1,2})\s*(?:days?)?/i);
  if (relMatch) {
    const days = Math.max(0, Math.min(90, Number(relMatch[1])));
    return {
      expectedSettlementDate: isoDateFromDays(days),
      expectedDaysFromNow: days,
      matchedSnippet: relMatch[0],
    };
  }

  // 4. Bare integer only when it looks like a standalone day-count reply (e.g. "5 أيام" / "7 days")
  const bareDaysMatch = normalized.match(/\b(\d{1,2})\s*(?:يوم|أيام|ايام|days?)\b/i);
  if (bareDaysMatch) {
    const days = Math.max(0, Math.min(90, Number(bareDaysMatch[1])));
    return {
      expectedSettlementDate: isoDateFromDays(days),
      expectedDaysFromNow: days,
      matchedSnippet: bareDaysMatch[0],
    };
  }

  // 5. Named relative terms
  if (/بعد\s*غد|day after tomorrow/i.test(lower)) {
    return { expectedSettlementDate: isoDateFromDays(2), expectedDaysFromNow: 2, matchedSnippet: 'بعد غد' };
  }
  if (/غداً|غدا|بكرا|بكرة|\btomorrow\b/i.test(lower)) {
    return { expectedSettlementDate: isoDateFromDays(1), expectedDaysFromNow: 1, matchedSnippet: 'غداً' };
  }
  if (/الأسبوع\s*القادم|الاسبوع\s*القادم|بعد\s*أسبوع|بعد\s*اسبوع|next\s*week|in\s*a\s*week/i.test(lower)) {
    return { expectedSettlementDate: isoDateFromDays(7), expectedDaysFromNow: 7, matchedSnippet: 'بعد أسبوع' };
  }
  if (/\b(?:اليوم|today)\b/i.test(lower) && !/أضف|اضف|add/i.test(lower)) {
    return { expectedSettlementDate: isoDateFromDays(0), expectedDaysFromNow: 0, matchedSnippet: 'اليوم' };
  }

  return null;
}

export interface WorkspaceNextStepsAnalysis {
  summaryAr: string;
  summaryEn: string;
  recommendedNextStepsAr: string[];
  recommendedNextStepsEn: string[];
  missingSettlementInvoices: CashflowItem[];
  bestAutonomousAction: {
    kind: 'approve_rescue_bundle' | 'approve_bank_officer' | 'simulate_repayment' | 'run_auto_resolve';
    labelAr: string;
    labelEn: string;
  } | null;
  urgentAlert: ProactiveAlertPayload | null;
}

/**
 * Pure deterministic statistics analyzer that inspects live cashflow, timeline timing,
 * expected settlement dates, and approval state to drive proactive Copilot advice & delegation.
 */
export function analyzeWorkspaceNextSteps(
  ws: CompanyWorkspaceState,
  _locale: Locale
): WorkspaceNextStepsAnalysis {
  const forecast = computeLiquidityForecast(ws.company, ws.items, 15);
  const proposal = ws.proposal || buildAgentProposal(ws.company, ws.guardrails, ws.items);
  const timeline = computeCashflowTimeline(ws.company, ws.items, ws.proposal, 15);

  const unpaidReceivables = ws.items.filter(
    (i) => i.type === 'RECEIVABLE' && i.status !== 'PAID'
  );
  const missingSettlementInvoices = unpaidReceivables.filter(
    (i) => !i.expectedSettlementDate && typeof i.expectedDaysFromNow !== 'number'
  );

  const isBundleApproved = Boolean(
    ws.bundleApprovedAt || (ws.proposal && ws.proposal.ownerStatus !== 'PENDING')
  );
  const needsBankApprove = Boolean(
    ws.proposal &&
      ws.proposal.ownerStatus !== 'EXECUTED' &&
      ws.proposal.bankOfficerStatus === 'PENDING'
  );

  const nextStepsAr: string[] = [];
  const nextStepsEn: string[] = [];
  let bestAutonomousAction: WorkspaceNextStepsAnalysis['bestAutonomousAction'] = null;
  let urgentAlert: ProactiveAlertPayload | null = null;

  if (forecast.rawDeficitOmr > 0 && !isBundleApproved) {
    const timingNoteAr =
      timeline.settlesAfterDeficit && timeline.firstDeficitDay !== null
        ? ` حيث تبدأ فجوة الرواتب في اليوم +${timeline.firstDeficitDay}${
            timeline.firstExpectedInflowDay !== null
              ? ` بينما أول تحصيل متوقع في اليوم +${timeline.firstExpectedInflowDay}`
              : ''
          }`
        : '';
    const timingNoteEn =
      timeline.settlesAfterDeficit && timeline.firstDeficitDay !== null
        ? ` (payroll shortfall hits on Day +${timeline.firstDeficitDay}${
            timeline.firstExpectedInflowDay !== null
              ? ` before expected client inflow on Day +${timeline.firstExpectedInflowDay}`
              : ''
          })`
        : '';

    nextStepsAr.push(
      `تفويض حزمة الإنقاذ الموحدة فوراً (توفير ${formatOmr(proposal.rescheduledReliefOmr)} من الموردين + جسر ${formatOmr(proposal.recommendedLoanOmr)})${timingNoteAr}.`
    );
    nextStepsEn.push(
      `Approve the Unified Rescue Bundle now (${formatOmr(proposal.rescheduledReliefOmr)} supplier relief + ${formatOmr(proposal.recommendedLoanOmr)} bridge)${timingNoteEn}.`
    );
    bestAutonomousAction = {
      kind: 'approve_rescue_bundle',
      labelAr: 'تنفيذ حزمة الإنقاذ الموحدة (إرسال روابط NBO + تأجيل الموردين + طلب الجسر)',
      labelEn: 'Execute Unified Rescue Bundle (NBO Links + Supplier Shift + Bridge)',
    };
    urgentAlert = {
      severity: 'critical',
      titleAr: 'توصية الوكيل الاستباقية: فجوة رواتب WPS',
      titleEn: 'Proactive Agent Recommendation: WPS Payroll Gap',
      bodyAr: `العجز المتوقع ${formatOmr(forecast.rawDeficitOmr)} في اليوم +${timeline.firstDeficitDay ?? 10}. حزمة الإنقاذ جاهزة لتفويضك.`,
      bodyEn: `Projected ${formatOmr(forecast.rawDeficitOmr)} gap on Day +${timeline.firstDeficitDay ?? 10}. Unified rescue bundle is ready.`,
      targetTab: 'zone-agent',
    };
  } else if (needsBankApprove && ws.proposal) {
    nextStepsAr.push(
      `استكمال اعتماد موظف ائتمان NBO / مُزن لصرف جسر التمويل (${formatOmr(ws.proposal.recommendedLoanOmr)}) وتأمين الرواتب.`
    );
    nextStepsEn.push(
      `Complete NBO / Muzn Credit Officer sign-off to disburse the ${formatOmr(ws.proposal.recommendedLoanOmr)} bridge.`
    );
    bestAutonomousAction = {
      kind: 'approve_bank_officer',
      labelAr: 'اعتماد موظف بنك NBO وصرف التمويل الفوري',
      labelEn: 'Approve as NBO Bank Officer & Disburse',
    };
    urgentAlert = {
      severity: 'warning',
      titleAr: 'بانتظار اعتماد موظف الائتمان',
      titleEn: 'Awaiting Bank Officer Sign-Off',
      bodyAr: `وقع صاحب المنشأة بالفعل؛ بقي اعتماد البنك لصرف ${formatOmr(ws.proposal.recommendedLoanOmr)}.`,
      bodyEn: `Owner approved; Bank Officer approval needed to disburse ${formatOmr(ws.proposal.recommendedLoanOmr)}.`,
      targetTab: 'zone-oversight',
    };
  } else if (ws.company.activeLoanOmr > 0 && unpaidReceivables.length > 0) {
    nextStepsAr.push(
      `محاكاة أو رصد تحصيل فاتورة العميل لتشغيل السداد التلقائي للتمويل النشط (${formatOmr(ws.company.activeLoanOmr)}).`
    );
    nextStepsEn.push(
      `Reconcile an open client invoice to trigger auto-repayment of your ${formatOmr(ws.company.activeLoanOmr)} active facility.`
    );
    bestAutonomousAction = {
      kind: 'simulate_repayment',
      labelAr: 'تنفيذ السداد التلقائي عند تحصيل فاتورة العميل',
      labelEn: 'Execute Auto-Repayment Upon Invoice Settlement',
    };
  }

  if (missingSettlementInvoices.length > 0) {
    const firstMissing = missingSettlementInvoices[0];
    nextStepsAr.push(
      `تحديد تاريخ توقع السداد لـ ${missingSettlementInvoices.length} فاتورة غير مجدولة (أقربها: ${firstMissing.counterpartyNameAr} بقيمة ${formatOmr(firstMissing.amountOmr)}) لتحديث منحنى السيولة.`
    );
    nextStepsEn.push(
      `Set expected settlement dates for ${missingSettlementInvoices.length} unscheduled invoice(s) (e.g. ${firstMissing.counterpartyNameEn} — ${formatOmr(firstMissing.amountOmr)}) to refine the chart.`
    );
  }

  if (nextStepsAr.length === 0) {
    nextStepsAr.push('السيولة مستقرة حالياً؛ يمكنك إضافة أي فواتير جديدة أو إجراء المراجعة الشهرية.');
    nextStepsEn.push('Liquidity is currently healthy; add new invoices or run a Monthly Check-In anytime.');
  }

  const summaryAr =
    forecast.rawDeficitOmr > 0
      ? `الرصيد الحي \u2066${formatOmr(ws.company.currentBalanceOmr)}\u2069 مقابل التزامات 15 يوم \u2066${formatOmr(forecast.upcomingOutflows15dOmr)}\u2069، مما يكشف عجزاً أولياً \u2066-${formatOmr(forecast.rawDeficitOmr)}\u2069${
          timeline.firstDeficitDay !== null ? ` (يبدأ في اليوم +${timeline.firstDeficitDay})` : ''
        }${
          timeline.firstExpectedInflowDay !== null
            ? `، بينما أول سداد عملاء متوقع في اليوم +${timeline.firstExpectedInflowDay}`
            : ''
        }.`
      : `الرصيد الحي \u2066${formatOmr(ws.company.currentBalanceOmr)}\u2069 يغطي التزامات الـ 15 يوماً القادمة (\u2066${formatOmr(forecast.upcomingOutflows15dOmr)}\u2069) دون عجز حرج.`;

  const summaryEn =
    forecast.rawDeficitOmr > 0
      ? `Live balance ${formatOmr(ws.company.currentBalanceOmr)} vs. 15-day obligations ${formatOmr(forecast.upcomingOutflows15dOmr)} shows a -${formatOmr(forecast.rawDeficitOmr)} gap${
          timeline.firstDeficitDay !== null ? ` (starting Day +${timeline.firstDeficitDay})` : ''
        }${
          timeline.firstExpectedInflowDay !== null
            ? `, while first expected inflow arrives on Day +${timeline.firstExpectedInflowDay}`
            : ''
        }.`
      : `Live balance ${formatOmr(ws.company.currentBalanceOmr)} safely covers 15-day obligations (${formatOmr(forecast.upcomingOutflows15dOmr)}).`;

  return {
    summaryAr,
    summaryEn,
    recommendedNextStepsAr: nextStepsAr,
    recommendedNextStepsEn: nextStepsEn,
    missingSettlementInvoices,
    bestAutonomousAction,
    urgentAlert,
  };
}

export function buildVerificationCardFromWorkspace(
  ws: CompanyWorkspaceState
): CopilotVerificationCard {
  const rec = buildCompanyRecordFromWorkspace(ws);
  const forecast = computeLiquidityForecast(ws.company, ws.items, 15);
  const proposal = ws.proposal || buildAgentProposal(ws.company, ws.guardrails, ws.items);
  return {
    companyName: rec.companyName,
    crNumber: rec.crNumber,
    nboBalanceOMR: rec.nboBalanceOMR,
    bankingMode: rec.bankingMode,
    employeeCount: rec.employeeCount,
    monthlyPayrollOMR: rec.monthlyPayrollOMR,
    payrollDayOfMonth: rec.payrollDayOfMonth,
    monthlyFixedOMR: roundOmr(rec.monthlyRentOMR + rec.utilitiesAndFixedOMR),
    fixedDueDay: rec.fixedDueDay,
    flexibleSuppliersOMR: roundOmr(
      rec.variablePayables
        .filter((s) => s.isFlexible && s.status !== 'PAID')
        .reduce((acc, s) => acc + s.amountOMR, 0)
    ),
    receivablesOMR: forecast.overdueReceivablesOmr,
    rawDeficitOMR: forecast.rawDeficitOmr,
    recommendedBridgeOMR: proposal.recommendedLoanOmr,
    maxAutoLoanOMR: rec.maxAutoLoanOMR,
  };
}

function buildScratchWorkspaceFromDraft(draft: NewCustomerOnboardingDraft): CompanyWorkspaceState {
  const cr = draft.crNumber || '0000000';
  const companyId = `sme-${cr}`;
  const isMuzn = (draft.bankingMode || 'MUZN_ISLAMIC') === 'MUZN_ISLAMIC';
  const company = {
    id: companyId,
    nameAr: draft.companyName || 'منشأة جديدة',
    nameEn: draft.companyName || 'New Omani Establishment',
    sectorAr: 'الخدمات التجارية — مسقط',
    sectorEn: 'Commercial Services — Muscat',
    crNumber: cr,
    currentBalanceOmr: roundOmr(draft.nboBalanceOMR ?? 0),
    activeLoanOmr: 0,
    activeLoanType: isMuzn
      ? ('ISLAMIC_MUZN_MURABAHA' as const)
      : ('CONVENTIONAL_NBO' as const),
    ownerEmail: `finance@${cr}.om`,
    ownerPhone: '+968 9000 0000',
    nboAccountMask: `NBO-OM-••••-${cr.slice(-4).padStart(4, '0')}`,
  };
  const guardrails = {
    companyId,
    maxAutoLoanOmr: 5000,
    maxSupplierDelayDays: 14,
    autoRemindClients: true,
    excludeVipFromHarshReminders: true,
    islamicMuznMode: isMuzn,
    requireHumanApproval: true,
  };
  const items: CashflowItem[] = [];
  const payrollAmount = roundOmr(draft.monthlyPayrollOMR ?? 0);
  if (payrollAmount > 0) {
    items.push({
      id: `PAY-${cr}-WPS`,
      companyId,
      type: 'PAYABLE_PAYROLL',
      counterpartyNameAr: 'مسير رواتب الموظفين — نظام حماية الأجور (WPS)',
      counterpartyNameEn: 'Staff Payroll Batch — Oman WPS',
      isVip: true,
      amountOmr: payrollAmount,
      dueDate: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
      daysFromNow: 10,
      status: 'PENDING',
      canDelayWithoutPenalty: false,
    });
  }
  const fixedAmount = roundOmr((draft.monthlyRentOMR ?? 0) + (draft.utilitiesAndFixedOMR ?? 0));
  if (fixedAmount > 0) {
    items.push({
      id: `FIX-${cr}-01`,
      companyId,
      type: 'FIXED_EXPENSE',
      counterpartyNameAr: 'الالتزامات الشهرية الثابتة (إيجار وتشغيل)',
      counterpartyNameEn: 'Fixed Monthly Commitments (Rent & Operations)',
      isVip: false,
      amountOmr: fixedAmount,
      dueDate: new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10),
      daysFromNow: 8,
      status: 'PENDING',
      canDelayWithoutPenalty: false,
    });
  }
  (draft.variablePayables || []).forEach((sup, idx) => {
    if (sup.amountOMR > 0) {
      items.push({
        id: `SUP-${cr}-${idx + 1}`,
        companyId,
        type: 'PAYABLE_SUPPLIER',
        counterpartyNameAr: sup.supplierName,
        counterpartyNameEn: sup.supplierNameEn || sup.supplierName,
        isVip: false,
        amountOmr: roundOmr(sup.amountOMR),
        dueDate: new Date(Date.now() + sup.dueInDays * 86400000).toISOString().slice(0, 10),
        daysFromNow: sup.dueInDays,
        status: 'PENDING',
        canDelayWithoutPenalty: sup.isFlexible,
      });
    }
  });
  (draft.receivables || []).forEach((rec, idx) => {
    if (rec.amountOMR > 0) {
      items.push({
        id: `INV-${cr}-${idx + 1}`,
        companyId,
        type: 'RECEIVABLE',
        counterpartyNameAr: rec.clientName,
        counterpartyNameEn: rec.clientNameEn || rec.clientName,
        isVip: rec.isVip,
        amountOmr: roundOmr(rec.amountOMR),
        dueDate: new Date(Date.now() + rec.dueInDays * 86400000).toISOString().slice(0, 10),
        daysFromNow: rec.dueInDays,
        status: rec.status || 'OVERDUE',
        canDelayWithoutPenalty: false,
        nboPaymentLink: `https://pay.nbo.om/sme/INV-${cr}-${idx + 1}`,
      });
    }
  });

  const scratchWs: CompanyWorkspaceState = {
    company,
    guardrails,
    items,
    proposal: null,
    auditLogs: [],
  };
  scratchWs.companyRecord = {
    companyName: company.nameAr,
    companyNameEn: company.nameEn,
    crNumber: cr,
    nboBalanceOMR: company.currentBalanceOmr,
    bankingMode: draft.bankingMode || 'MUZN_ISLAMIC',
    employeeCount: draft.employeeCount ?? 0,
    monthlyPayrollOMR: payrollAmount,
    payrollDayOfMonth: draft.payrollDayOfMonth ?? 28,
    monthlyRentOMR: roundOmr(draft.monthlyRentOMR ?? 0),
    utilitiesAndFixedOMR: roundOmr(draft.utilitiesAndFixedOMR ?? 0),
    fixedDueDay: 10,
    variablePayables: (draft.variablePayables || []).map((s, idx) => ({
      ...s,
      id: `SUP-${cr}-${idx + 1}`,
    })),
    receivables: (draft.receivables || []).map((r, idx) => ({
      ...r,
      id: `INV-${cr}-${idx + 1}`,
    })),
    maxAutoLoanOMR: 5000,
    autoMonthlyCheckInEnabled: true,
    isVerified: false,
    onboardingStep: 'STEP_6_VERIFICATION',
  };
  return scratchWs;
}

function parseFixedAndSuppliersReply(text: string): {
  monthlyRentOMR: number;
  utilitiesAndFixedOMR: number;
  variablePayables: Array<Omit<CompanyVariablePayable, 'id'>>;
} {
  const normalized = normalizeArabicNumerals(text.trim());
  const lower = normalized.toLowerCase();
  if (/^(لا\s*توجد|لا\s*يوجد|صفر|0|none|no\s*fixed|no\s*commitments)/i.test(lower) && !/[1-9]/.test(lower)) {
    return { monthlyRentOMR: 0, utilitiesAndFixedOMR: 0, variablePayables: [] };
  }

  const segments = normalized.split(/[•|؛،\n]+|(?<!\d),(?!\d)/).map((s) => s.trim()).filter(Boolean);
  let fixedTotal = 0;
  const variablePayables: Array<Omit<CompanyVariablePayable, 'id'>> = [];

  if (segments.length >= 2) {
    for (const seg of segments) {
      const segLow = seg.toLowerCase();
      const segAmt = extractOmrAmount(seg);
      if (/مورد|متغير|supplier|vendor/i.test(segLow)) {
        if (segAmt && segAmt > 0 && !/لا\s*يوجد|لا\s*توجد|بدون|none|no\s*supplier/i.test(segLow)) {
          const isFlexible = !/غير\s*مرن|لا\s*يقبل|inflexible|strict/i.test(segLow);
          variablePayables.push({
            supplierName: isFlexible ? 'مورد مرن (تأجيل بدون غرامة)' : 'مورد التزامات ثابت',
            supplierNameEn: isFlexible ? 'Flexible Supplier (Grace)' : 'Fixed-Term Supplier',
            amountOMR: segAmt,
            dueInDays: 12,
            isFlexible,
            graceDays: isFlexible ? 7 : 0,
          });
        }
      } else if (segAmt && segAmt > 0 && !/لا\s*يوجد|لا\s*توجد|بدون|none/i.test(segLow)) {
        fixedTotal = roundOmr(fixedTotal + segAmt);
      }
    }
  } else {
    const nums = extractAllNumbers(normalized);
    if (/مورد|supplier/i.test(lower) && !/إيجار|ايجار|تشغيل|ثابت|rent|fixed/i.test(lower)) {
      if (nums[0] && nums[0] > 0) {
        const isFlexible = !/غير\s*مرن|لا\s*يقبل|inflexible|strict/i.test(lower);
        variablePayables.push({
          supplierName: isFlexible ? 'مورد مرن (تأجيل بدون غرامة)' : 'مورد التزامات ثابت',
          supplierNameEn: isFlexible ? 'Flexible Supplier (Grace)' : 'Fixed-Term Supplier',
          amountOMR: roundOmr(nums[0]),
          dueInDays: 12,
          isFlexible,
          graceDays: isFlexible ? 7 : 0,
        });
      }
    } else if (nums.length >= 2 && /مورد|supplier/i.test(lower)) {
      fixedTotal = roundOmr(nums[0]);
      const isFlexible = !/غير\s*مرن|لا\s*يقبل|inflexible|strict/i.test(lower);
      if (nums[1] > 0) {
        variablePayables.push({
          supplierName: isFlexible ? 'مورد مرن (تأجيل بدون غرامة)' : 'مورد التزامات ثابت',
          supplierNameEn: isFlexible ? 'Flexible Supplier (Grace)' : 'Fixed-Term Supplier',
          amountOMR: roundOmr(nums[1]),
          dueInDays: 12,
          isFlexible,
          graceDays: isFlexible ? 7 : 0,
        });
      }
    } else if (nums[0] && nums[0] > 0) {
      fixedTotal = roundOmr(nums[0]);
    }
  }

  return {
    monthlyRentOMR: fixedTotal,
    utilitiesAndFixedOMR: 0,
    variablePayables,
  };
}

function parsePayrollReply(
  text: string,
  fallbackCount: number,
  fallbackOmr: number,
  fallbackDay: number
): { employeeCount: number; monthlyPayrollOMR: number; payrollDayOfMonth: number } {
  const normalizedText = normalizeArabicNumerals(text);
  const nums = extractAllNumbers(normalizedText);
  if (nums.length === 0) {
    return {
      employeeCount: fallbackCount,
      monthlyPayrollOMR: fallbackOmr,
      payrollDayOfMonth: fallbackDay,
    };
  }
  let employeeCount = fallbackCount;
  let monthlyPayrollOMR = fallbackOmr;
  let payrollDayOfMonth = fallbackDay;

  const dayMatch = normalizedText.match(/(?:يوم|day)\s*[:\-]?\s*(\d{1,2})\b/i);
  const explicitDay = dayMatch ? Number(dayMatch[1]) : undefined;

  if (nums.length >= 3) {
    const sorted = [...nums].sort((a, b) => b - a);
    monthlyPayrollOMR = toOmr(toBaisa(sorted[0]));
    const remaining = nums.filter((n) => n !== sorted[0]);
    if (explicitDay !== undefined && explicitDay >= 1 && explicitDay <= 31) {
      payrollDayOfMonth = explicitDay;
      const idx = remaining.indexOf(explicitDay);
      const withoutDay = idx >= 0 ? remaining.filter((_, i) => i !== idx) : remaining;
      if (withoutDay[0] !== undefined) employeeCount = Math.max(1, Math.round(withoutDay[0]));
    } else {
      employeeCount = Math.max(1, Math.round(remaining[0] || fallbackCount));
      if (remaining[1] !== undefined && remaining[1] >= 1 && remaining[1] <= 31) {
        payrollDayOfMonth = Math.round(remaining[1]);
      }
    }
  } else if (nums.length === 2) {
    const maxN = Math.max(nums[0], nums[1]);
    const minN = Math.min(nums[0], nums[1]);
    if (explicitDay !== undefined && explicitDay >= 1 && explicitDay <= 31 && maxN >= 100) {
      monthlyPayrollOMR = toOmr(toBaisa(maxN));
      payrollDayOfMonth = explicitDay;
    } else if (maxN >= 100) {
      monthlyPayrollOMR = toOmr(toBaisa(maxN));
      employeeCount = Math.max(1, Math.round(minN));
    } else {
      employeeCount = Math.max(1, Math.round(nums[0]));
    }
  } else {
    const only = nums[0];
    if (only >= 100) {
      monthlyPayrollOMR = toOmr(toBaisa(only));
    } else {
      employeeCount = Math.max(1, Math.round(only));
    }
  }

  return { employeeCount, monthlyPayrollOMR, payrollDayOfMonth };
}

/**
 * Pure conversational parser for Stage 2 Data Entry commands in Arabic & English.
 */
export function parseConversationalCashflowCommand(
  message: string,
  locale: Locale
): CopilotParsedCashflowItem | null {
  const normalized = normalizeArabicNumerals(message.trim());
  const lower = normalized.toLowerCase();

  const hasAddVerb =
    /أضف|اضف|إضاف|سجل|أدرج|جديد|add|insert|create|log|record/i.test(normalized);
  const hasFinancialNoun =
    /فاتور|إيجار|ايجار|التزام|مصروف|مورد|رواتب|عميل|مبيعات|invoice|rent|expense|bill|obligation|supplier|receivable|payroll/i.test(
      normalized
    );

  if (/تحديث\s*الرواتب|تعديل\s*الرواتب|update\s*payroll/i.test(normalized)) return null;
  if (/توقع\s*سداد|تاريخ\s*السداد|تاريخ\s*توقع|متى\s*يسدد|expected\s*settlement|settlement\s*date/i.test(normalized) && !hasAddVerb) {
    return null;
  }
  if (!hasAddVerb && !hasFinancialNoun) return null;

  // Strip expected date phrase first so day counts like "بعد 5 أيام" are not misread as the OMR amount
  const expectedDateInfo = parseExpectedDateFromMessage(normalized);
  const textWithoutDate = expectedDateInfo
    ? normalized.replace(expectedDateInfo.matchedSnippet, ' ')
    : normalized;

  // Exclude non-add questions like "كيف أضيف فاتورة جديدة؟" without an amount
  const amountOmr = extractOmrAmount(textWithoutDate);
  if (!amountOmr || amountOmr <= 0) return null;

  let type: CashflowType = 'FIXED_EXPENSE';
  let counterpartyNameAr = 'التزام شهري مضاف عبر المساعد';
  let counterpartyNameEn = 'Monthly Obligation (Copilot)';
  let daysFromNow = 7;
  let canDelayWithoutPenalty = false;

  const isReceivable =
    /عميل|مبيعات|مستحقة|تحصيل|client|customer|receivable/i.test(lower) &&
    !/مورد|إيجار|ايجار|supplier|rent/i.test(lower);
  const isVariable =
    /متغير|مورد|مواد|وقود|صيانة|variable|supplier|material|fuel/i.test(lower);
  const isRent = /إيجار|ايجار|مستودع|مكتب|rent|lease/i.test(lower);
  const isPayroll = /رواتب|أجور|wps|payroll|salary/i.test(lower);

  if (isReceivable) {
    type = 'RECEIVABLE';
    counterpartyNameAr = 'فاتورة عميل جديد (مضافة عبر المساعد)';
    counterpartyNameEn = 'New Corporate Client Invoice (Copilot)';
    daysFromNow = -3;
    canDelayWithoutPenalty = false;
  } else if (isVariable) {
    type = 'VARIABLE_EXPENSE';
    counterpartyNameAr = 'فاتورة مورد متغيرة (قابلة للتأجيل)';
    counterpartyNameEn = 'Flexible Supplier Obligation (Copilot)';
    daysFromNow = 9;
    canDelayWithoutPenalty = true;
  } else if (isPayroll) {
    type = 'PAYABLE_PAYROLL';
    counterpartyNameAr = 'دفعة رواتب إضافية (WPS)';
    counterpartyNameEn = 'Additional Staff Payroll (WPS)';
    daysFromNow = 10;
    canDelayWithoutPenalty = false;
  } else if (isRent) {
    type = 'FIXED_EXPENSE';
    counterpartyNameAr = 'إيجار شهري ثابت للمنشأة';
    counterpartyNameEn = 'Fixed Monthly Establishment Rent';
    daysFromNow = 8;
    canDelayWithoutPenalty = false;
  } else if (/فاتور|invoice/i.test(lower)) {
    type = 'RECEIVABLE';
    counterpartyNameAr =
      locale === 'ar' ? 'فاتورة عميل (مضافة عبر المساعد)' : 'Client Invoice (Copilot)';
    counterpartyNameEn = 'Client Invoice (Copilot)';
    daysFromNow = -2;
    canDelayWithoutPenalty = false;
  }

  return {
    type,
    counterpartyNameAr,
    counterpartyNameEn,
    amountOmr,
    daysFromNow,
    expectedSettlementDate:
      type === 'RECEIVABLE' ? expectedDateInfo?.expectedSettlementDate : undefined,
    expectedDaysFromNow:
      type === 'RECEIVABLE' ? expectedDateInfo?.expectedDaysFromNow : undefined,
    isVip: false,
    canDelayWithoutPenalty,
  };
}

function buildSeededCompanyExtraction(
  cr: string,
  workspaces: Record<string, CompanyWorkspaceState>,
  locale: Locale
) {
  const existing = Object.values(workspaces).find((ws) => ws.company.crNumber === cr);
  if (existing) {
    const forecast = computeLiquidityForecast(existing.company, existing.items, 15);
    return {
      isNew: false,
      crNumber: existing.company.crNumber,
      nameAr: existing.company.nameAr,
      nameEn: existing.company.nameEn,
      sector: locale === 'ar' ? existing.company.sectorAr : existing.company.sectorEn,
      balanceOmr: existing.company.currentBalanceOmr,
      obligationsOmr: forecast.upcomingOutflows15dOmr,
      payrollOmr: forecast.payrollOutflows15dOmr,
      accountMask: existing.company.nboAccountMask,
    };
  }

  return {
    isNew: true,
    crNumber: cr,
    nameAr: `مؤسسة النهضة العُمانية (${cr})`,
    nameEn: `Oman Renaissance Trading LLC (${cr})`,
    sector: locale === 'ar' ? 'الخدمات التجارية والمقاولات — مسقط' : 'Commercial & Contracting — Muscat',
    balanceOmr: 2500.0,
    obligationsOmr: 3700.0,
    payrollOmr: 3700.0,
    accountMask: `NBO-OM-••••-${cr.slice(-4).padStart(4, '0')}`,
  };
}

function buildStage3ServiceActions(
  ws: CompanyWorkspaceState,
  locale: Locale
): CopilotAction[] {
  const forecast = computeLiquidityForecast(ws.company, ws.items, 15);
  const proposal = ws.proposal || buildAgentProposal(ws.company, ws.guardrails, ws.items);
  const overdueCount = ws.items.filter(
    (i) => i.type === 'RECEIVABLE' && i.status !== 'PAID'
  ).length;
  const isMuzn = ws.guardrails.islamicMuznMode;
  const reliefOmr = proposal.rescheduledReliefOmr;
  const loanOmr = proposal.recommendedLoanOmr;

  return [
    {
      type: 'send_nbo_links',
      serviceCardKey: 'collections',
      labelAr: '1. خدمة التحصيل الذكي (روابط NBO)',
      labelEn: '1. Smart Collections (NBO Payment Links)',
      descAr: `إرسال روابط سداد NBO لـ ${overdueCount} عملاء متأخرين (${formatOmr(forecast.overdueReceivablesOmr)}) مع احترام عملاء VIP.`,
      descEn: `Dispatch NBO Payment Links to ${overdueCount} overdue corporate clients (${formatOmr(forecast.overdueReceivablesOmr)}) with VIP courtesy tone.`,
      buttonLabelAr: 'إرسال روابط السداد الآن',
      buttonLabelEn: 'Send NBO Links Now',
      executedLabelAr: 'تم الإرسال ✅',
      executedLabelEn: 'Sent ✅',
      targetView: 'workspace',
      targetElementId: 'collections-card-anchor',
      spotlightHintAr: 'تم إرسال روابط دفع NBO للعملاء وتحديث حالة التحصيل على اللوحة.',
      spotlightHintEn: 'NBO payment links dispatched and updated on the Collections card.',
    },
    {
      type: 'reschedule_suppliers',
      serviceCardKey: 'payables',
      labelAr: '2. خدمة جدولة الموردين (Smart Payables)',
      labelEn: '2. Smart Payables Optimization',
      descAr:
        reliefOmr > 0
          ? `تأجيل دفعة المورد المرن 7 أيام بدون غرامات (توفير ${formatOmr(reliefOmr)} فوراً).`
          : 'فحص التزامات الموردين المتغيرة وتأكيد عدم وجود رسوم تأخير.',
      descEn:
        reliefOmr > 0
          ? `Shift flexible supplier bill by 7 days penalty-free (saving ${formatOmr(reliefOmr)} immediately).`
          : 'Review flexible supplier bills for penalty-free deferral.',
      buttonLabelAr: 'تأجيل الموردين بدون غرامات',
      buttonLabelEn: 'Shift Suppliers Penalty-Free',
      executedLabelAr: 'تم التأجيل ✅',
      executedLabelEn: 'Rescheduled ✅',
      targetView: 'workspace',
      targetElementId: 'payables-card-anchor',
      spotlightHintAr: 'تم تأجيل فاتورة المورد المرن 7 أيام بدون غرامات 0.000 OMR.',
      spotlightHintEn: 'Flexible supplier invoice shifted penalty-free at 0.000 OMR fee.',
    },
    {
      type: 'stage_bridge_loan',
      serviceCardKey: 'bridge',
      labelAr: isMuzn
        ? '3. خدمة التمويل الفوري (مرابحة مُزن الإسلامية)'
        : '3. خدمة التمويل الفوري (جسر NBO)',
      labelEn: isMuzn
        ? '3. Instant Financing (Muzn Islamic Murabaha)'
        : '3. Instant Financing (NBO Bridge)',
      descAr: `تجهيز طلب تمويل قصير بقيمة ${formatOmr(loanOmr)} بصيغة ${isMuzn ? 'مرابحة مُزن' : 'جسر NBO'} مغطى بنسبة ${proposal.invoiceCoverageRatioPct.toFixed(1)}%.`,
      descEn: `Prepare pre-underwritten ${isMuzn ? 'Muzn Murabaha' : 'NBO Bridge'} of ${formatOmr(loanOmr)} backed by ${proposal.invoiceCoverageRatioPct.toFixed(1)}% receivables.`,
      buttonLabelAr: 'تجهيز طلب التمويل وتسليط الضوء',
      buttonLabelEn: 'Stage Financing & Spotlight',
      executedLabelAr: 'تم تجهيز المذكرة ✅',
      executedLabelEn: 'Memo Staged ✅',
      targetView: 'workspace',
      targetElementId: 'zone-oversight',
      spotlightHintAr:
        locale === 'ar'
          ? 'تم تجهيز المذكرة الائتمانية! اعتمد الآن في بوابة الإشراف المزدوج.'
          : 'Credit memo staged! Sign off in the Dual Oversight Gate below.',
    },
  ];
}

function buildStage4OversightActions(
  ws: CompanyWorkspaceState,
  locale: Locale
): CopilotAction[] {
  const proposal = ws.proposal || buildAgentProposal(ws.company, ws.guardrails, ws.items);
  const actions: CopilotAction[] = [];

  if (proposal.ownerStatus === 'PENDING' || !ws.proposal) {
    actions.push({
      type: 'approve_owner',
      serviceCardKey: 'owner_approve',
      labelAr: 'توقيع صاحب المنشأة (SME Owner)',
      labelEn: 'SME Owner Sign-Off',
      descAr: `اعتماد خطة السيولة وجسر التمويل بمبلغ ${formatOmr(proposal.recommendedLoanOmr)}.`,
      descEn: `Approve liquidity plan and ${formatOmr(proposal.recommendedLoanOmr)} bridge request.`,
      buttonLabelAr: 'موافقة صاحب الشركة',
      buttonLabelEn: 'Approve as Owner',
      executedLabelAr: 'تمت موافقة المالك ✅',
      executedLabelEn: 'Owner Approved ✅',
      targetView: 'workspace',
      targetElementId: 'owner-approval-card',
      spotlightHintAr: 'تم تسجيل موافقة صاحب المنشأة بنجاح.',
      spotlightHintEn: 'SME Owner approval recorded.',
    });
  }

  if (proposal.bankOfficerStatus === 'PENDING' || !ws.proposal) {
    actions.push({
      type: 'approve_bank_officer',
      serviceCardKey: 'bank_approve',
      labelAr: 'اعتماد موظف ائتمان NBO / مُزن',
      labelEn: 'NBO / Muzn Credit Officer Approval',
      descAr: `محاكاة اعتماد موظف البنك لتغطية ${proposal.invoiceCoverageRatioPct.toFixed(1)}% وصرف التمويل فوراً.`,
      descEn: `Simulate NBO Officer approval at ${proposal.invoiceCoverageRatioPct.toFixed(1)}% coverage for instant disbursement.`,
      buttonLabelAr: 'اعتماد موظف بنك NBO',
      buttonLabelEn: 'Approve as NBO Officer',
      executedLabelAr: 'تم اعتماد البنك والصرف ✅',
      executedLabelEn: 'Bank Approved & Disbursed ✅',
      targetView: 'workspace',
      targetElementId: 'bank-approval-card',
      spotlightHintAr:
        locale === 'ar'
          ? 'تم اعتماد موظف البنك وصرف التمويل للرصيد التشغيلي!'
          : 'Bank officer approved and facility disbursed!',
    });
  }

  if (ws.company.activeLoanOmr > 0 || proposal.ownerStatus === 'EXECUTED') {
    actions.push({
      type: 'simulate_repayment',
      serviceCardKey: 'auto_repay',
      labelAr: 'محاكاة سداد العميل (Auto-Repayment)',
      labelEn: 'Simulate Client Payment (Auto-Repayment)',
      descAr: `خصم ${formatOmr(ws.company.activeLoanOmr > 0 ? ws.company.activeLoanOmr : proposal.recommendedLoanOmr)} تلقائياً للبنك عند سداد العميل وتسجيل بصمة SHA-256.`,
      descEn: `Auto-sweep active bridge loan back to NBO upon client payment and seal SHA-256 audit hash.`,
      buttonLabelAr: 'محاكاة سداد العميل التلقائي',
      buttonLabelEn: 'Simulate Client Auto-Repayment',
      executedLabelAr: 'تم الاسترداد 0.000 OMR ✅',
      executedLabelEn: 'Auto-Repaid 0.000 OMR ✅',
      targetView: 'workspace',
      targetElementId: 'zone-oversight',
      spotlightHintAr: 'تم استرداد التمويل تلقائياً للبنك وتصفير القرض (Zero-Default)!',
      spotlightHintEn: 'Bridge loan auto-repaid to zero with SHA-256 audit hash!',
    });
  }

  return actions;
}

/**
 * Deterministic 4-Stage Conversational Concierge & Workspace Assistant.
 * Guarantees 100% instant availability even offline or when an external LLM key is absent.
 */
export function buildDeterministicCopilotReply(
  req: CopilotChatRequest,
  workspaces: Record<string, CompanyWorkspaceState>
): CopilotChatResponse {
  const msg = req.message.trim();
  const normalizedMsg = normalizeArabicNumerals(msg);
  const lower = normalizedMsg.toLowerCase();
  const { view, contextRole, onboardingStep, pendingCr, locale, companyId } = req.context;
  const isAr = locale === 'ar';

  const activeWs =
    (companyId && workspaces[companyId]) ||
    workspaces['salem-contracting'] ||
    Object.values(workspaces)[0];

  // 0. Switch Path / Return to Two-Path Start anytime
  if (/^(تبديل المسار|العودة للبداية|switch path|back to start|reset)$/i.test(lower)) {
    return {
      reply: isAr
        ? 'أهلاً بك في Seola AI من بنك عُمان الوطني! كيف تود البدء اليوم؟'
        : 'Welcome to Seola AI by National Bank of Oman! How would you like to start today?',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_1_ONBOARDING',
      nextSequentialStep: 'STEP_1_CR',
      nextNewCustomerSubStep: undefined,
      newCustomerDraft: undefined,
      choiceCards: INITIAL_ENTRY_CHOICE_CARDS,
      suggestions: isAr
        ? ['أنا عميل جديد (تسجيل منشأتي من الصفر)', 'تجربة الديمو الكاملة (استعراض آلية الوكيل)']
        : ['New Customer — Register from scratch', 'Full Live Demo Mode'],
    };
  }

  // 0A. Path 1 — New Customer Onboarding from Zero (No pre-filled demo numbers)
  const startsNewCustomerFlow =
    /أنا عميل جديد|عميل جديد|منشأتي من الصفر|من الصفر|new customer|from scratch|register my company|register new sme|أريد تسجيل منشأة جديدة/i.test(
      lower
    );

  if (startsNewCustomerFlow) {
    return {
      reply: isAr
        ? 'أهلاً بك في مسار التسجيل الفعلي لـ Seola AI! سنبني ملف منشأتك من الصفر دون أي أرقام تجريبية.\n\nالخطوة 1/6 — اسم المنشأة والسجل التجاري:\nما اسم شركتك ورقم السجل التجاري العُماني (CR)؟'
        : 'Welcome to Seola AI New Customer Onboarding! We will build your company profile from zero with no pre-filled numbers.\n\nStep 1/6 — Company Name & Omani CR:\nWhat is your company name and Commercial Registration (CR) number?',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_1_ONBOARDING',
      nextSequentialStep: 'STEP_1_CR',
      nextNewCustomerSubStep: 'NC_STEP_1_NAME_CR',
      newCustomerDraft: {},
      actionType: 'NEW_CUSTOMER_START',
      suggestions: isAr
        ? ['شركة المدار للتجارة • CR 3158890', 'شركة آفاق صلالة • CR 4412090']
        : ['Al Madar Trading LLC • CR 3158890', 'Salalah Horizons LLC • CR 4412090'],
    };
  }

  // Handle active New Customer Scratch Flow Steps 1 -> 6
  const ncStep = req.context.newCustomerSubStep;
  const ncDraft: NewCustomerOnboardingDraft = { ...(req.context.newCustomerDraft || {}) };

  if (ncStep) {
    // Allow jumping straight to Live Demo if user explicitly asks mid-way
    if (/تجربة الديمو|الديمو الكامل|live\s*demo/i.test(lower)) {
      // Fall through to Live Demo handler below
    } else if (ncStep === 'NC_STEP_1_NAME_CR') {
      const cr = extractCrCandidate(normalizedMsg) || ncDraft.crNumber;
      const cleanedName = msg
        .replace(/•/g, ' ')
        .replace(/\b(?:cr|سجل\s*تجاري|رقم\s*السجل|السجل)\b/gi, ' ')
        .replace(/\d{5,9}/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const companyName = cleanedName.length >= 2 ? cleanedName : ncDraft.companyName;

      if (!cr) {
        return {
          reply: isAr
            ? `شكراً! سجّلت اسم المنشأة (${companyName || 'منشأتك'}). يرجى تزويدي برقم السجل التجاري العُماني (5 إلى 9 أرقام مثل 3158890) للمتابعة:`
            : `Thanks! Recorded company name (${companyName || 'your company'}). Please enter your Omani CR number (5–9 digits, e.g. 3158890) to continue:`,
          nextOnboardingStep: 'IDLE',
          nextNewCustomerSubStep: 'NC_STEP_1_NAME_CR',
          newCustomerDraft: { ...ncDraft, companyName },
          suggestions: isAr ? ['CR 3158890', 'CR 4412090'] : ['CR 3158890', 'CR 4412090'],
        };
      }

      const finalName = companyName || (isAr ? `منشأة السجل (${cr})` : `Omani SME (${cr})`);
      const nextDraft: NewCustomerOnboardingDraft = {
        ...ncDraft,
        companyName: finalName,
        crNumber: cr,
      };

      return {
        reply: isAr
          ? `تم تسجيل: **${finalName}** (سجل تجاري ${cr}).\n\nالخطوة 2/6 — الرصيد الحالي والنظام المصرفي:\nكم رصيد حسابكم الحالي في بنك عُمان الوطني (OMR)؟ وهل تفضلون التمويل عبر **NBO تقليدي** أم **مُزن الإسلامي**؟`
          : `Recorded: **${finalName}** (CR ${cr}).\n\nStep 2/6 — NBO Balance & Banking Mode:\nWhat is your current NBO balance (OMR), and do you prefer **Conventional NBO** or **Muzn Islamic** financing?`,
        nextOnboardingStep: 'IDLE',
        nextNewCustomerSubStep: 'NC_STEP_2_BALANCE_MODE',
        newCustomerDraft: nextDraft,
        actionType: 'NEW_CUSTOMER_STEP_2',
        suggestions: isAr
          ? ['رصيد 2,500 OMR • مُزن الإسلامي', 'رصيد 5,000 OMR • NBO تقليدي', 'رصيد 1,200 OMR • مُزن الإسلامي']
          : ['Balance 2,500 OMR • Muzn Islamic', 'Balance 5,000 OMR • Conventional NBO'],
      };
    } else if (ncStep === 'NC_STEP_2_BALANCE_MODE') {
      const zeroBal = /صفر|\b0\b|zero/i.test(lower) && !/[1-9]/.test(lower);
      const parsedBal = zeroBal ? 0 : extractOmrAmount(normalizedMsg);
      const bankingMode: BankingMode = /تقليدي|conventional/i.test(lower)
        ? 'NBO_CONVENTIONAL'
        : 'MUZN_ISLAMIC';
      const balanceOmr = parsedBal !== null ? roundOmr(parsedBal) : 0;
      const nextDraft: NewCustomerOnboardingDraft = {
        ...ncDraft,
        nboBalanceOMR: balanceOmr,
        bankingMode,
      };

      return {
        reply: isAr
          ? `تم حفظ الرصيد (\u2066${formatOmr(balanceOmr)}\u2069) وصيغة التمويل (${
              bankingMode === 'MUZN_ISLAMIC' ? 'مُزن الإسلامي' : 'NBO تقليدي'
            }).\n\nالخطوة 3/6 — الموظفون ورواتب WPS:\nكم عدد الموظفين لديكم، وما إجمالي الرواتب الشهرية (OMR)، ويوم الصرف؟`
          : `Saved balance (${formatOmr(balanceOmr)}) & mode (${
              bankingMode === 'MUZN_ISLAMIC' ? 'Muzn Islamic' : 'Conventional NBO'
            }).\n\nStep 3/6 — Staff & WPS Payroll:\nHow many employees do you have, what is your total monthly WPS payroll (OMR), and the payday?`,
        nextOnboardingStep: 'IDLE',
        nextNewCustomerSubStep: 'NC_STEP_3_PAYROLL',
        newCustomerDraft: nextDraft,
        actionType: 'NEW_CUSTOMER_STEP_3',
        suggestions: isAr
          ? ['10 موظفين • 3,200 OMR • يوم 28', '6 موظفين • 1,800 OMR • يوم 25']
          : ['10 staff • 3,200 OMR • Day 28', '6 staff • 1,800 OMR • Day 25'],
      };
    } else if (ncStep === 'NC_STEP_3_PAYROLL') {
      const zeroPayroll = /صفر|لا يوجد|0\s*موظف|none|zero/i.test(lower) && !/[1-9]/.test(lower);
      const parsed = zeroPayroll
        ? { employeeCount: 0, monthlyPayrollOMR: 0, payrollDayOfMonth: 28 }
        : parsePayrollReply(msg, 1, 0, 28);
      const nextDraft: NewCustomerOnboardingDraft = {
        ...ncDraft,
        employeeCount: parsed.employeeCount,
        monthlyPayrollOMR: parsed.monthlyPayrollOMR,
        payrollDayOfMonth: parsed.payrollDayOfMonth,
      };

      return {
        reply: isAr
          ? `تم تسجيل الرواتب (${parsed.employeeCount} موظفين · \u2066${formatOmr(parsed.monthlyPayrollOMR)}\u2069 · يوم ${parsed.payrollDayOfMonth}).\n\nالخطوة 4/6 — الالتزامات الثابتة والموردون:\nما هي التزاماتكم الشهرية الثابتة (الإيجار/الكهرباء بالـ OMR) وهل لديكم دفعات موردين قادمة؟`
          : `Saved WPS Payroll (${parsed.employeeCount} staff · ${formatOmr(parsed.monthlyPayrollOMR)} · Day ${parsed.payrollDayOfMonth}).\n\nStep 4/6 — Fixed Commitments & Suppliers:\nWhat are your fixed monthly commitments (rent/utilities in OMR) and any upcoming supplier payables?`,
        nextOnboardingStep: 'IDLE',
        nextNewCustomerSubStep: 'NC_STEP_4_FIXED_SUPPLIERS',
        newCustomerDraft: nextDraft,
        actionType: 'NEW_CUSTOMER_STEP_4',
        suggestions: isAr
          ? [
              'إيجار وتشغيل 800 OMR • مورد مرن 1,200 OMR',
              'إيجار 600 OMR • لا يوجد موردون',
              'لا توجد التزامات ثابتة أو موردين (0 OMR)',
            ]
          : [
              'Rent & ops 800 OMR • Flexible supplier 1,200 OMR',
              'Rent 600 OMR • No suppliers',
              'No fixed commitments or suppliers (0 OMR)',
            ],
      };
    } else if (ncStep === 'NC_STEP_4_FIXED_SUPPLIERS') {
      const parsedFs = parseFixedAndSuppliersReply(msg);
      const nextDraft: NewCustomerOnboardingDraft = {
        ...ncDraft,
        monthlyRentOMR: parsedFs.monthlyRentOMR,
        utilitiesAndFixedOMR: parsedFs.utilitiesAndFixedOMR,
        variablePayables: parsedFs.variablePayables,
      };
      const supTotal = roundOmr(
        parsedFs.variablePayables.reduce((acc, s) => acc + s.amountOMR, 0)
      );

      return {
        reply: isAr
          ? `تم حفظ الالتزامات الثابتة (\u2066${formatOmr(parsedFs.monthlyRentOMR)}\u2069) والموردين (\u2066${formatOmr(supTotal)}\u2069).\n\nالخطوة 5/6 — فواتير العملاء غير المدفوعة:\nكم إجمالي الفواتير المستحقة لكم عند العملاء حالياً (OMR)؟`
          : `Saved fixed commitments (${formatOmr(parsedFs.monthlyRentOMR)}) & supplier payables (${formatOmr(supTotal)}).\n\nStep 5/6 — Unpaid Client Receivables:\nWhat is the total of unpaid client invoices owed to your company right now (OMR)?`,
        nextOnboardingStep: 'IDLE',
        nextNewCustomerSubStep: 'NC_STEP_5_RECEIVABLES',
        newCustomerDraft: nextDraft,
        actionType: 'NEW_CUSTOMER_STEP_5',
        suggestions: isAr
          ? [
              'فاتورة عميل متأخرة بقيمة 4,500 OMR',
              'فواتير مستحقة بقيمة 3,000 OMR',
              'لا توجد فواتير مستحقة حالياً (0 OMR)',
            ]
          : [
              'Overdue client invoice 4,500 OMR',
              'Unpaid receivables 3,000 OMR',
              'No unpaid invoices right now (0 OMR)',
            ],
      };
    } else if (ncStep === 'NC_STEP_5_RECEIVABLES') {
      const noInvoices = /لا توجد|لا يوجد|صفر|\b0\b|none|no unpaid/i.test(lower) && !/[1-9]/.test(lower);
      const recAmt = noInvoices ? 0 : extractOmrAmount(normalizedMsg) ?? 0;
      const receivables: Array<Omit<CompanyReceivable, 'id'>> =
        recAmt > 0
          ? [
              {
                clientName: 'فاتورة عميل مستحقة',
                clientNameEn: 'Unpaid Client Invoice',
                amountOMR: roundOmr(recAmt),
                dueInDays: -5,
                isVip: false,
                status: 'OVERDUE',
              },
            ]
          : [];

      const finalDraft: NewCustomerOnboardingDraft = {
        ...ncDraft,
        receivables,
      };
      const scratchWs = buildScratchWorkspaceFromDraft(finalDraft);
      const verificationCard = buildVerificationCardFromWorkspace(scratchWs);

      return {
        reply: isAr
          ? 'الخطوة 6/6 — بطاقة التحقق النهائية:\nراجع بيانات منشأتك الجديدة أدناه. بالضغط على "حفظ وتفعيل الحساب" سيتم إنشاء ملف الشركة وحفظه وفتح لوحة السيولة الحية مباشرة:'
          : 'Step 6/6 — Final Verification Card:\nReview your new company profile below. Click "Save & Launch Dashboard" to persist your company record and open your live workspace:',
        nextOnboardingStep: 'IDLE',
        nextNewCustomerSubStep: 'NC_STEP_6_VERIFICATION',
        newCustomerDraft: finalDraft,
        actionType: 'NEW_CUSTOMER_VERIFICATION',
        verificationCard,
        actions: [
          {
            type: 'navigate',
            serviceCardKey: 'verify_profile',
            labelAr: 'حفظ وتفعيل الحساب والدخول للوحة التحكم ✅',
            labelEn: 'Save Company & Open Live Dashboard ✅',
            descAr: `حفظ ${finalDraft.companyName || ''} (CR ${finalDraft.crNumber || ''}) وتفعيل المراقبة الذاتية`,
            descEn: `Save ${finalDraft.companyName || ''} (CR ${finalDraft.crNumber || ''}) & activate monitoring`,
            buttonLabelAr: 'حفظ وتفعيل الحساب والدخول للوحة التحكم ✅',
            buttonLabelEn: 'Save & Launch Live Dashboard ✅',
            executedLabelAr: 'تم الحفظ وتفعيل الحساب ✅',
            executedLabelEn: 'Saved & Activated ✅',
            targetView: 'workspace',
            targetElementId: 'kpi-balance-card',
            spotlightHintAr: 'تم إنشاء حسابك الجديد وحفظه! يمكنك متابعة السيولة من هنا.',
            spotlightHintEn: 'Your new company account is saved and live!',
            autoRegisterCompany: {
              crNumber: finalDraft.crNumber || '3158890',
              nameAr: finalDraft.companyName || 'منشأة عُمانية جديدة',
              nameEn: finalDraft.companyName || 'New Omani SME',
              openingBalanceOmr: finalDraft.nboBalanceOMR ?? 0,
              bankingMode: finalDraft.bankingMode || 'MUZN_ISLAMIC',
              employeeCount: finalDraft.employeeCount ?? 0,
              monthlyPayrollOMR: finalDraft.monthlyPayrollOMR ?? 0,
              payrollDayOfMonth: finalDraft.payrollDayOfMonth ?? 28,
              monthlyRentOMR: finalDraft.monthlyRentOMR ?? 0,
              utilitiesAndFixedOMR: finalDraft.utilitiesAndFixedOMR ?? 0,
              variablePayables: finalDraft.variablePayables || [],
              receivables: finalDraft.receivables || [],
              isNewCustomerScratch: true,
            },
          },
        ],
        suggestions: isAr
          ? ['حفظ وتفعيل الحساب والدخول للوحة التحكم ✅', 'تبديل المسار / العودة للبداية']
          : ['Save & Launch Live Dashboard ✅', 'Switch Path / Back to Start'],
      };
    } else if (ncStep === 'NC_STEP_6_VERIFICATION') {
      const scratchWs = buildScratchWorkspaceFromDraft(ncDraft);
      const verificationCard = buildVerificationCardFromWorkspace(scratchWs);
      return {
        reply: isAr
          ? `تم حفظ وتفعيل ملف **${ncDraft.companyName || 'منشأتك'}** بنجاح! أنقلك الآن إلى لوحة السيولة الحية الخاصة بك.`
          : `Saved and activated **${ncDraft.companyName || 'your company'}**! Opening your live liquidity dashboard now.`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_3_SERVICES',
        nextSequentialStep: 'STEP_7_MONITORING',
        nextNewCustomerSubStep: undefined,
        newCustomerDraft: undefined,
        autoExecute: true,
        verificationCard,
        action: {
          type: 'navigate',
          labelAr: 'دخول لوحة التحكم الحية',
          labelEn: 'Open Live Dashboard',
          descAr: `تفعيل حساب ${ncDraft.companyName || ''} (CR ${ncDraft.crNumber || ''})`,
          descEn: `Activate ${ncDraft.companyName || ''} (CR ${ncDraft.crNumber || ''})`,
          targetView: 'workspace',
          targetElementId: 'kpi-balance-card',
          spotlightHintAr: 'أهلاً بك في لوحة سيولة منشأتك الجديدة!',
          spotlightHintEn: 'Welcome to your new company liquidity workspace!',
          autoRegisterCompany: {
            crNumber: ncDraft.crNumber || '3158890',
            nameAr: ncDraft.companyName || 'منشأة عُمانية جديدة',
            nameEn: ncDraft.companyName || 'New Omani SME',
            openingBalanceOmr: ncDraft.nboBalanceOMR ?? 0,
            bankingMode: ncDraft.bankingMode || 'MUZN_ISLAMIC',
            employeeCount: ncDraft.employeeCount ?? 0,
            monthlyPayrollOMR: ncDraft.monthlyPayrollOMR ?? 0,
            payrollDayOfMonth: ncDraft.payrollDayOfMonth ?? 28,
            monthlyRentOMR: ncDraft.monthlyRentOMR ?? 0,
            utilitiesAndFixedOMR: ncDraft.utilitiesAndFixedOMR ?? 0,
            variablePayables: ncDraft.variablePayables || [],
            receivables: ncDraft.receivables || [],
            isNewCustomerScratch: true,
          },
        },
        suggestions: isAr
          ? ['موافق', 'مراجعة شهرية', 'عرض سجل SHA-256']
          : ['Approve', 'Monthly Review', 'View SHA-256 Audit Log'],
      };
    }
  }

  // 0B. Path 2 — Full Live Demo Mode (Instant judge/evaluator showcase on CR 1482910)
  if (/تجربة الديمو|الديمو الكامل|استعراض آلية|live\s*demo|demo\s*mode/i.test(lower)) {
    const salemWs = workspaces['salem-contracting'] || Object.values(workspaces)[0];
    const forecast = salemWs
      ? computeLiquidityForecast(salemWs.company, salemWs.items, 15)
      : { rawDeficitOmr: 3000 };
    const proposal = salemWs
      ? salemWs.proposal || buildAgentProposal(salemWs.company, salemWs.guardrails, salemWs.items)
      : { recommendedLoanOmr: 1500, rescheduledReliefOmr: 1500 };

    return {
      reply: isAr
        ? `تم تفعيل **وضع الديمو الكامل (Live Demo Mode)** لـ **شركة البناء الحديث للمقاولات (CR 1482910)**!\n• الرصيد الحالي: \u20662,000.000 OMR\u2069 | فجوة الرواتب (WPS): \u2066-${formatOmr(forecast.rawDeficitOmr)}\u2069\n\n🔔 حزمة الإنقاذ الموحدة جاهزة (تأجيل موردين \u2066${formatOmr(proposal.rescheduledReliefOmr)}\u2069 + جسر \u2066${formatOmr(proposal.recommendedLoanOmr)}\u2069). اضغط **"موافق — تنفيذ الحزمة"** أو استخدم الزر الموحد في اللوحة.`
        : `Activated **Full Live Demo Mode** for **Salem Contracting Co. (CR 1482910)**!\n• Balance: 2,000.000 OMR | WPS Gap: -${formatOmr(forecast.rawDeficitOmr)}\n\n🔔 Unified Rescue Bundle staged (${formatOmr(proposal.rescheduledReliefOmr)} supplier shift + ${formatOmr(proposal.recommendedLoanOmr)} bridge). Reply "Approve" or click the 1-click button on the dashboard.`,
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_3_SERVICES',
      nextSequentialStep: 'STEP_7_MONITORING',
      nextNewCustomerSubStep: undefined,
      newCustomerDraft: undefined,
      actionType: 'LIVE_DEMO_MODE',
      autoExecute: true,
      action: {
        type: 'navigate',
        labelAr: 'دخول الديمو الكامل (CR 1482910)',
        labelEn: 'Enter Full Live Demo (CR 1482910)',
        descAr: 'تحميل سيناريو المقاولات + الرصد الذاتي + الاعتماد المزدوج',
        descEn: 'Load contracting scenario + autonomous monitoring + dual approval',
        targetView: 'workspace',
        targetElementId: 'unified-rescue-bundle-card',
        spotlightHintAr: 'وضع الديمو الكامل نشط! اضغط "موافقة وتفويض الوكيل" لتجربة التنفيذ التلقائي.',
        spotlightHintEn: 'Live Demo active! Click Approve & Execute All to run the autonomous workflow.',
        autoLoginCr: '1482910',
        autoLoginMode: 'dual',
      },
      suggestions: isAr
        ? ['موافق', 'اعتماد موظف بنك NBO', 'محاكاة سداد العميل التلقائي']
        : ['Approve', 'Approve as NBO Bank Officer', 'Simulate Client Auto-Repayment'],
    };
  }

  // 1. Instant One-Tap Onboarding Chips on Landing / Login
  const asksBankOfficerLogin =
    view !== 'workspace' &&
    (/موظف\s*nbo|موظف\s*البنك|موظف\s*الائتمان|bank\s*officer|officer\s*login/i.test(lower) ||
      /دخول موظف/i.test(lower));

  if (asksBankOfficerLogin) {
    return {
      reply: isAr
        ? 'تم التحقق من صلاحية موظف ائتمان بنك عمان الوطني (NBO / مُزن). أدخلك الآن إلى لوحة مراجعة السيولة والاعتماد المزدوج لشركة البناء الحديث (CR 1482910).'
        : 'NBO / Muzn Credit Officer credentials verified. Signing you in to review Salem Contracting (CR 1482910).',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_2_DATA_ENTRY',
      autoExecute: true,
      action: {
        type: 'navigate',
        labelAr: 'دخول موظف ائتمان NBO الآن',
        labelEn: 'Sign In as NBO Credit Officer',
        descAr: 'فتح لوحة الائتمان ومراجعة تغطية الفواتير 400.0%',
        descEn: 'Open credit review workspace with 400.0% receivables coverage',
        targetView: 'workspace',
        targetElementId: 'zone-oversight',
        spotlightHintAr: 'بصفتك موظف ائتمان NBO، يمكنك مراجعة التغطية واعتماد التمويل هنا.',
        spotlightHintEn: 'As NBO Credit Officer, review coverage and approve here.',
        autoLoginCr: '1482910',
        autoLoginMode: 'bank',
      },
      suggestions: isAr
        ? ['نفّذ خطة إنقاذ السيولة الآن', 'احسب تغطية التمويل بالريال العماني']
        : ['Execute liquidity rescue services', 'Calculate OMR credit coverage'],
    };
  }

  const asksInstantChipLogin =
    view !== 'workspace' && /دخول فوري|instant\s*login/i.test(lower);
  const crFound = extractCrCandidate(normalizedMsg);

  if (asksInstantChipLogin && crFound) {
    const info = buildSeededCompanyExtraction(crFound, workspaces, locale);
    return {
      reply: isAr
        ? `تم ربط حساب ${info.nameAr} (${info.accountMask}) · الرصيد: \u2066${formatOmr(info.balanceOmr)}\u2069.\n\nالخطوة 2/6 — الرواتب (WPS):\nكم عدد الموظفين لديكم وما إجمالي رواتبهم الشهرية (WPS) ويوم الصرف؟`
        : `Connected ${info.nameEn} (${info.accountMask}) · Balance: ${formatOmr(info.balanceOmr)}.\n\nStep 2/6 — Payroll (WPS):\nHow many employees do you have, what is your total monthly WPS payroll (OMR), and the payday?`,
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_2_DATA_ENTRY',
      nextSequentialStep: 'STEP_2_PAYROLL',
      actionType: 'NAVIGATE_STEP_2',
      autoExecute: true,
      action: {
        type: 'navigate',
        labelAr: `تم الدخول إلى لوحة ${info.nameAr}`,
        labelEn: `Entered ${info.nameEn} Workspace`,
        descAr: `ربط حساب ${info.accountMask} وبدء الإعداد المتسلسل`,
        descEn: `Connected ${info.accountMask} and started sequential onboarding`,
        targetView: 'workspace',
        targetElementId: 'kpi-obligations-card',
        spotlightHintAr: 'لنكمل التحقق السريع للبيانات ثم نفعّل المراقبة الذاتية!',
        spotlightHintEn: 'Let us verify your core figures and activate Autonomous Monitoring!',
        autoLoginCr: info.isNew ? undefined : info.crNumber,
        autoRegisterCompany: info.isNew
          ? {
              crNumber: info.crNumber,
              nameAr: info.nameAr,
              nameEn: info.nameEn,
              openingBalanceOmr: info.balanceOmr,
            }
          : undefined,
      },
      suggestions: isAr
        ? [
            '12 موظف • 3,500 OMR • يوم 28',
            '14 موظف • 4,000 OMR • يوم 28',
            'حفظ الرواتب الحالية والمتابعة',
          ]
        : [
            '12 staff • 3,500 OMR • Day 28',
            '14 staff • 4,000 OMR • Day 28',
            'Keep current payroll & continue',
          ],
    };
  }

  // Master One-Click Rescue Bundle Approval ("موافق" / "Approve" / "تفويض الوكيل")
  const asksBundleApprove =
    view === 'workspace' &&
    (/^(موافق|موافقة|اعتمد|فوض|approve|execute all|approve & execute)/i.test(lower) ||
      /موافقة وتفويض|تفويض الوكيل|تنفيذ الحزمة|approve.*bundle|execute.*bundle|approve & execute all/i.test(
        lower
      )) &&
    !/صاحب|المالك|owner|موظف|بنك|officer|bank/i.test(lower);

  if (asksBundleApprove && activeWs) {
    const proposal =
      activeWs.proposal || buildAgentProposal(activeWs.company, activeWs.guardrails, activeWs.items);
    const isMuzn = activeWs.guardrails.islamicMuznMode;
    return {
      reply: isAr
        ? `تم اعتماد التفويض الموحد! نفّذ وكيل سيولة الآن حزمة الإنقاذ تلقائياً:\n1. تم إرسال روابط NBO Pay للعملاء ✅\n2. تم تأجيل دفعات الموردين المرنين (${formatOmr(proposal.rescheduledReliefOmr)}) ✅\n3. تم إرسال ملف ${isMuzn ? 'مرابحة مُزن' : 'جسر NBO'} (${formatOmr(proposal.recommendedLoanOmr)}) مباشرة لبنك عمان الوطني ✅\n\nبانتظار ضغطة موظف البنك لاعتماد الصرف الفوري.`
        : `Master Rescue Bundle approved! Seola AI autonomously executed all 3 steps:\n1. NBO Pay links dispatched to clients ✅\n2. Flexible suppliers shifted (${formatOmr(proposal.rescheduledReliefOmr)}) ✅\n3. Pre-underwritten ${isMuzn ? 'Muzn Murabaha' : 'NBO Bridge'} (${formatOmr(proposal.recommendedLoanOmr)}) submitted to NBO ✅\n\nReady for NBO Credit Officer disbursement.`,
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_4_OVERSIGHT',
      nextSequentialStep: 'STEP_7_MONITORING',
      actionType: 'APPROVE_RESCUE_BUNDLE',
      autoExecute: true,
      action: {
        type: 'approve_rescue_bundle',
        serviceCardKey: 'approve_bundle',
        labelAr: 'تنفيذ حزمة الإنقاذ الموحدة',
        labelEn: 'Execute Unified Rescue Bundle',
        descAr: 'إرسال روابط NBO Pay + تأجيل الموردين + رفع ملف التمويل لبنك NBO',
        descEn: 'Dispatch NBO Pay links + shift suppliers + submit NBO credit memo',
        targetView: 'workspace',
        targetElementId: 'bank-approval-card',
        spotlightHintAr: 'تم التنفيذ الموحد! يمكن لموظف NBO الآن اعتماد وصرف التمويل هنا.',
        spotlightHintEn: 'Bundle executed! NBO Credit Officer can now approve & disburse here.',
      },
      suggestions: isAr
        ? ['اعتماد وصرف التمويل (موظف NBO)', 'عرض سجل SHA-256']
        : ['Approve & Disburse (NBO Officer)', 'View SHA-256 Audit Log'],
    };
  }

  // Monthly Check-In Mode trigger
  if (/مراجعة شهرية|تحديث شهري|فحص شهري|monthly check|monthly review/i.test(lower) && activeWs) {
    const rec = buildCompanyRecordFromWorkspace(activeWs);
    return {
      reply: isAr
        ? `مرحباً، حان موعد المراجعة الشهرية لـ ${rec.companyName}:\n• الرواتب الحالية: ${rec.employeeCount} موظف (${formatOmr(rec.monthlyPayrollOMR)})\n• الالتزامات الثابتة: ${formatOmr(rec.monthlyRentOMR + rec.utilitiesAndFixedOMR)}\n\nهل تغير عدد الموظفين، الرواتب، أو الفواتير المستحقة هذا الشهر؟`
        : `Monthly Check-In for ${rec.companyNameEn}:\n• Staff & Payroll: ${rec.employeeCount} staff (${formatOmr(rec.monthlyPayrollOMR)})\n• Fixed Commitments: ${formatOmr(rec.monthlyRentOMR + rec.utilitiesAndFixedOMR)}\n\nDid employee count, payroll, or client invoices change this month?`,
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_2_DATA_ENTRY',
      nextSequentialStep: 'STEP_7_MONITORING',
      actionType: 'MONTHLY_CHECK_IN',
      suggestions: isAr
        ? [
            'لا تغيير — بيانات الشهر مطابقة',
            'أضف فاتورة عميل بقيمة 2,000 ريال',
            'تحديث الرواتب إلى 4,000 ريال',
          ]
        : [
            'No changes — keep current figures',
            'Add client invoice 2,000 OMR',
            'Update payroll to 4,000 OMR',
          ],
    };
  }

  // Monthly Check-In Response: Keep current figures OR quick payroll update
  if (
    activeWs &&
    (/لا\s*تغيير|بيانات\s*الشهر\s*مطابقة|no\s*changes|keep\s*current\s*figures/i.test(lower) ||
      /تحديث\s*الرواتب|update\s*payroll/i.test(lower))
  ) {
    const isPayrollUpdate = /تحديث\s*الرواتب|update\s*payroll/i.test(lower);
    if (isPayrollUpdate) {
      const rec = buildCompanyRecordFromWorkspace(activeWs);
      const parsed = parsePayrollReply(
        msg,
        rec.employeeCount,
        rec.monthlyPayrollOMR,
        rec.payrollDayOfMonth
      );
      const patch: CompanyRecordPatch = {
        ...parsed,
        isVerified: true,
        onboardingStep: 'STEP_7_MONITORING',
      };
      const updatedWs = applyCompanyRecordPatchToWorkspace(activeWs, patch);
      const forecast = computeLiquidityForecast(updatedWs.company, updatedWs.items, 15);
      const proposal =
        updatedWs.proposal ||
        buildAgentProposal(updatedWs.company, updatedWs.guardrails, updatedWs.items);

      return {
        reply: isAr
          ? `تم تحديث مسير الرواتب الشهرية (WPS) إلى \u2066${formatOmr(parsed.monthlyPayrollOMR)}\u2069 وإعادة فحص السيولة تلقائياً:\n${
              forecast.rawDeficitOmr > 0
                ? `🔔 رصد الوكيل فجوة بمبلغ \u2066${formatOmr(forecast.rawDeficitOmr)}\u2069 وجهّز حزمة الإنقاذ (${formatOmr(proposal.recommendedLoanOmr)} جسر). اكتب "موافق" للتنفيذ الفوري.`
                : 'رصيدك الحالي يغطي جميع الالتزامات بعد التحديث.'
            }`
          : `Updated monthly WPS payroll to ${formatOmr(parsed.monthlyPayrollOMR)} and re-ran monitoring:\n${
              forecast.rawDeficitOmr > 0
                ? `🔔 Detected a ${formatOmr(forecast.rawDeficitOmr)} gap and prepared your rescue bundle (${formatOmr(proposal.recommendedLoanOmr)} bridge). Reply "Approve" to execute.`
                : 'Operating balance covers all obligations after this update.'
            }`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_3_SERVICES',
        nextSequentialStep: 'STEP_7_MONITORING',
        extractedData: patch,
        actionType: 'UPDATE_PROFILE_PAYROLL',
        autoExecute: true,
        action: {
          type: 'update_profile_module',
          labelAr: 'تحديث رواتب المراجعة الشهرية',
          labelEn: 'Update Monthly Check-In Payroll',
          descAr: `رواتب WPS: ${formatOmr(parsed.monthlyPayrollOMR)}`,
          descEn: `WPS Payroll: ${formatOmr(parsed.monthlyPayrollOMR)}`,
          targetView: 'workspace',
          targetElementId: 'kpi-obligations-card',
          spotlightHintAr: 'تم تحديث مسير الرواتب وإعادة حساب فجوة السيولة.',
          spotlightHintEn: 'Updated monthly payroll and recalculated liquidity gap.',
          profilePatch: patch,
        },
        suggestions:
          forecast.rawDeficitOmr > 0
            ? isAr
              ? ['موافق', 'إضافة فاتورة عميل 2,000 ريال', 'عرض سجل SHA-256']
              : ['Approve', 'Add client invoice 2,000 OMR', 'View SHA-256 Audit Log']
            : isAr
            ? ['مراجعة شهرية', 'عرض سجل SHA-256']
            : ['Monthly Review', 'View SHA-256 Audit Log'],
      };
    }

    const verifiedWs = applyCompanyRecordPatchToWorkspace(activeWs, {
      isVerified: true,
      onboardingStep: 'STEP_7_MONITORING',
    });
    const forecast = computeLiquidityForecast(verifiedWs.company, verifiedWs.items, 15);
    const proposal =
      verifiedWs.proposal ||
      buildAgentProposal(verifiedWs.company, verifiedWs.guardrails, verifiedWs.items);
    return {
      reply:
        forecast.rawDeficitOmr > 0
          ? isAr
            ? `ممتاز، بيانات الشهر مطابقة. تواصل المراقبة الذاتية عملها وتنبهك إلى وجود عجز \u2066${formatOmr(forecast.rawDeficitOmr)}\u2069 مع جاهزية حزمة الإنقاذ (${formatOmr(proposal.recommendedLoanOmr)} جسر). اكتب "موافق" للتنفيذ الفوري.`
            : `Great, figures confirmed for this month. Continuous Monitoring sees a ${formatOmr(forecast.rawDeficitOmr)} gap with your rescue bundle ready (${formatOmr(proposal.recommendedLoanOmr)} bridge). Reply "Approve" to execute.`
          : isAr
          ? 'ممتاز، بيانات الشهر مطابقة وسيولتك آمنة بالكامل (0.000 OMR عجز).'
          : 'Great, figures confirmed for this month and liquidity is fully covered (0.000 OMR gap).',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_3_SERVICES',
      nextSequentialStep: 'STEP_7_MONITORING',
      suggestions:
        forecast.rawDeficitOmr > 0
          ? isAr
            ? ['موافق', 'عرض سجل SHA-256']
            : ['Approve', 'View SHA-256 Audit Log']
          : isAr
          ? ['عرض سجل SHA-256']
          : ['View SHA-256 Audit Log'],
    };
  }

  // Handle Active Multi-Turn Slot Filling inside Workspace (amount / expected date / target invoice)
  const pendingSlot = req.context.pendingSlot;
  if (
    view === 'workspace' &&
    activeWs &&
    pendingSlot &&
    !/^(إلغاء|الغاء|cancel|توقف|stop)$/i.test(lower)
  ) {
    const unpaidReceivables = activeWs.items.filter(
      (i) => i.type === 'RECEIVABLE' && i.status !== 'PAID'
    );

    if (pendingSlot.intent === 'set_settlement_date') {
      if (pendingSlot.awaitingField === 'target_invoice') {
        const idxMatch = normalizedMsg.match(/^#?(\d)$/);
        const byIndex = idxMatch ? unpaidReceivables[Number(idxMatch[1]) - 1] : undefined;
        const matched =
          byIndex ||
          unpaidReceivables.find(
            (r) =>
              lower.includes(r.id.toLowerCase()) ||
              r.counterpartyNameAr.toLowerCase().includes(lower) ||
              r.counterpartyNameEn.toLowerCase().includes(lower) ||
              lower.split(/\s+/).some((w) => w.length >= 3 && (r.counterpartyNameAr.toLowerCase().includes(w) || r.counterpartyNameEn.toLowerCase().includes(w)))
          );

        if (!matched) {
          return {
            reply: isAr
              ? 'يرجى اختيار الفاتورة المراد جدولة توقع سدادها من الخيارات أدناه:'
              : 'Please pick which open client invoice to schedule from the options below:',
            nextOnboardingStep: 'IDLE',
            pendingSlot,
            suggestions: unpaidReceivables.map((r, i) =>
              isAr
                ? `${i + 1}. ${r.counterpartyNameAr} (${formatOmr(r.amountOmr)})`
                : `${i + 1}. ${r.counterpartyNameEn} (${formatOmr(r.amountOmr)})`
            ),
          };
        }

        if (pendingSlot.partialExpectedDate && typeof pendingSlot.partialExpectedDaysFromNow === 'number') {
          const settlementUpdate = {
            itemId: matched.id,
            clientName: matched.counterpartyNameAr,
            expectedSettlementDate: pendingSlot.partialExpectedDate,
            expectedDaysFromNow: pendingSlot.partialExpectedDaysFromNow,
          };
          const updatedWs = applyCompanyRecordPatchToWorkspace(activeWs, {
            updateReceivableSettlement: settlementUpdate,
          });
          const analysis = analyzeWorkspaceNextSteps(updatedWs, locale);
          return {
            reply: isAr
              ? `تم تحديث تاريخ توقع السداد لفاتورة **${matched.counterpartyNameAr}** إلى **${settlementUpdate.expectedSettlementDate}** (+${settlementUpdate.expectedDaysFromNow} يوم) وإعادة رسم منحنى السيولة.\n${analysis.summaryAr}`
              : `Updated expected settlement date for **${matched.counterpartyNameEn}** to **${settlementUpdate.expectedSettlementDate}** (Day +${settlementUpdate.expectedDaysFromNow}) and refreshed the liquidity chart.\n${analysis.summaryEn}`,
            nextOnboardingStep: 'IDLE',
            nextStage: 'STAGE_2_DATA_ENTRY',
            pendingSlot: undefined,
            autoExecute: true,
            actionType: 'UPDATE_EXPECTED_SETTLEMENT',
            action: {
              type: 'update_expected_settlement',
              labelAr: 'تحديث تاريخ توقع السداد',
              labelEn: 'Update Expected Settlement Date',
              descAr: `${matched.counterpartyNameAr} → ${settlementUpdate.expectedSettlementDate}`,
              descEn: `${matched.counterpartyNameEn} → ${settlementUpdate.expectedSettlementDate}`,
              targetView: 'workspace',
              targetElementId: 'liquidity-charts-panel',
              spotlightHintAr: 'تم تحديث تاريخ توقع السداد ومنحنى السيولة المتوقعة.',
              spotlightHintEn: 'Expected settlement date & liquidity forecast chart updated.',
              settlementUpdate,
            },
            proactiveAlert: {
              severity: 'info',
              titleAr: 'تم تحديث توقع السداد في الرسم البياني',
              titleEn: 'Expected Settlement Updated on Chart',
              bodyAr: `${matched.counterpartyNameAr} متوقع سدادها خلال ${settlementUpdate.expectedDaysFromNow} أيام.`,
              bodyEn: `${matched.counterpartyNameEn} expected in ${settlementUpdate.expectedDaysFromNow} days.`,
              targetTab: 'zone-agent',
            },
            nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
            suggestions: isAr
              ? ['حلل وضعي المالي واقترح الخطوة القادمة', 'نفّذ الأنسب تلقائياً']
              : ['Analyze finances & suggest next steps', 'Auto-execute best step'],
          };
        }

        return {
          reply: isAr
            ? `ممتاز! اخترت فاتورة **${matched.counterpartyNameAr}** (\u2066${formatOmr(matched.amountOmr)}\u2069). متى تتوقع سداد العميل؟ (مثلاً: "بعد 5 أيام"، "غداً"، أو تاريخ مثل "2026-12-08")`
            : `Got it — **${matched.counterpartyNameEn}** (${formatOmr(matched.amountOmr)}). When do you expect the client to pay? (e.g. "in 5 days", "tomorrow", or "2026-12-08")`,
          nextOnboardingStep: 'IDLE',
          pendingSlot: {
            intent: 'set_settlement_date',
            targetItemId: matched.id,
            partialName: matched.counterpartyNameAr,
            awaitingField: 'date',
          },
          suggestions: isAr
            ? ['بعد 3 أيام', 'بعد 6 أيام', 'الأسبوع القادم']
            : ['In 3 days', 'In 6 days', 'Next week'],
        };
      }

      if (pendingSlot.awaitingField === 'date') {
        const parsedDate = parseExpectedDateFromMessage(msg);
        if (!parsedDate) {
          return {
            reply: isAr
              ? 'يرجى تحديد تاريخ أو مدة توقع السداد بوضوح (مثل: "بعد 5 أيام"، "غداً"، أو "2026-12-08") لأحدث الرسم البياني وتوقعات السيولة فوراً:'
              : 'Please specify an expected settlement date or offset (e.g. "in 5 days", "tomorrow", or "2026-12-08") so I can update your liquidity chart:',
            nextOnboardingStep: 'IDLE',
            pendingSlot,
            suggestions: isAr
              ? ['بعد 4 أيام', 'بعد 7 أيام', '2026-12-08']
              : ['In 4 days', 'In 7 days', '2026-12-08'],
          };
        }

        const matched =
          (pendingSlot.targetItemId && unpaidReceivables.find((r) => r.id === pendingSlot.targetItemId)) ||
          unpaidReceivables.find((r) => !r.expectedSettlementDate) ||
          unpaidReceivables[0];

        if (matched) {
          const settlementUpdate = {
            itemId: matched.id,
            clientName: matched.counterpartyNameAr,
            expectedSettlementDate: parsedDate.expectedSettlementDate,
            expectedDaysFromNow: parsedDate.expectedDaysFromNow,
          };
          const updatedWs = applyCompanyRecordPatchToWorkspace(activeWs, {
            updateReceivableSettlement: settlementUpdate,
          });
          const analysis = analyzeWorkspaceNextSteps(updatedWs, locale);

          return {
            reply: isAr
              ? `تم تحديث تاريخ توقع السداد لفاتورة **${matched.counterpartyNameAr}** إلى **${settlementUpdate.expectedSettlementDate}** (+${settlementUpdate.expectedDaysFromNow} يوم)!\n${analysis.summaryAr}`
              : `Updated expected settlement date for **${matched.counterpartyNameEn}** to **${settlementUpdate.expectedSettlementDate}** (Day +${settlementUpdate.expectedDaysFromNow})!\n${analysis.summaryEn}`,
            nextOnboardingStep: 'IDLE',
            nextStage: 'STAGE_2_DATA_ENTRY',
            pendingSlot: undefined,
            autoExecute: true,
            actionType: 'UPDATE_EXPECTED_SETTLEMENT',
            action: {
              type: 'update_expected_settlement',
              labelAr: 'تحديث تاريخ توقع السداد',
              labelEn: 'Update Expected Settlement Date',
              descAr: `${matched.counterpartyNameAr} → ${settlementUpdate.expectedSettlementDate}`,
              descEn: `${matched.counterpartyNameEn} → ${settlementUpdate.expectedSettlementDate}`,
              targetView: 'workspace',
              targetElementId: 'liquidity-charts-panel',
              spotlightHintAr: 'تم تحديث تاريخ توقع السداد وانعكس على الرسم البياني للسيولة.',
              spotlightHintEn: 'Expected settlement date saved and reflected on the liquidity chart.',
              settlementUpdate,
            },
            proactiveAlert: {
              severity: analysis.urgentAlert ? 'warning' : 'success',
              titleAr: 'تحديث توقع السداد والسيولة',
              titleEn: 'Settlement Date & Liquidity Updated',
              bodyAr: `موعد تحصيل ${matched.counterpartyNameAr} أصبح بعد ${settlementUpdate.expectedDaysFromNow} أيام (${settlementUpdate.expectedSettlementDate}).`,
              bodyEn: `Settlement for ${matched.counterpartyNameEn} scheduled in ${settlementUpdate.expectedDaysFromNow} days (${settlementUpdate.expectedSettlementDate}).`,
              targetTab: 'zone-agent',
            },
            nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
            suggestions: isAr
              ? ['حلل وضعي المالي واقترح الخطوة القادمة', 'نفّذ الأنسب تلقائياً']
              : ['Analyze finances & suggest next steps', 'Auto-execute best step'],
          };
        }
      }
    }

    if (pendingSlot.intent === 'add_invoice' || pendingSlot.intent === 'add_obligation') {
      const isInvoice = pendingSlot.intent === 'add_invoice';

      if (pendingSlot.awaitingField === 'amount') {
        const dateInReply = parseExpectedDateFromMessage(normalizedMsg);
        const textForAmount = dateInReply
          ? normalizedMsg.replace(dateInReply.matchedSnippet, ' ')
          : normalizedMsg;
        const amountOmr = extractOmrAmount(textForAmount);

        if (!amountOmr || amountOmr <= 0) {
          return {
            reply: isAr
              ? `كم قيمة ${isInvoice ? 'الفاتورة' : 'الالتزام'} بالريال العُماني (مثلاً: 1,200 ريال)؟`
              : `What is the OMR amount for this ${isInvoice ? 'invoice' : 'obligation'} (e.g. 1,200 OMR)?`,
            nextOnboardingStep: 'IDLE',
            pendingSlot,
            suggestions: isAr ? ['1,200 ريال', '2,500 ريال'] : ['1,200 OMR', '2,500 OMR'],
          };
        }

        if (isInvoice && !dateInReply) {
          return {
            reply: isAr
              ? `سجّلت قيمة الفاتورة (**${formatOmr(amountOmr)}**). متى تتوقع سداد العميل لها؟ (مثلاً: "بعد 5 أيام" أو "غداً" أو اضغط تخطي لإدراجها فوراً)`
              : `Recorded invoice amount (**${formatOmr(amountOmr)}**). When do you expect the client to settle it? (e.g. "in 5 days", "tomorrow", or Skip to insert immediately)`,
            nextOnboardingStep: 'IDLE',
            pendingSlot: {
              ...pendingSlot,
              partialAmountOmr: amountOmr,
              awaitingField: 'date',
            },
            suggestions: isAr
              ? ['بعد 5 أيام', 'الأسبوع القادم', 'تخطي التاريخ وإضافتها فوراً']
              : ['In 5 days', 'Next week', 'Skip date & add now'],
          };
        }

        const parsedItem: CopilotParsedCashflowItem = {
          type: pendingSlot.partialType || (isInvoice ? 'RECEIVABLE' : 'FIXED_EXPENSE'),
          counterpartyNameAr:
            pendingSlot.partialName ||
            (isInvoice ? 'فاتورة عميل (مضافة عبر المساعد)' : 'التزام مالي (مضاف عبر المساعد)'),
          counterpartyNameEn: isInvoice
            ? 'Client Invoice (Copilot)'
            : 'Financial Obligation (Copilot)',
          amountOmr,
          daysFromNow: isInvoice ? -2 : 7,
          expectedSettlementDate: isInvoice ? dateInReply?.expectedSettlementDate : undefined,
          expectedDaysFromNow: isInvoice ? dateInReply?.expectedDaysFromNow : undefined,
          isVip: false,
          canDelayWithoutPenalty: !isInvoice,
        };
        const simulatedItem: CashflowItem = {
          id: `PREVIEW-${Date.now()}`,
          companyId: activeWs.company.id,
          type: parsedItem.type,
          counterpartyNameAr: parsedItem.counterpartyNameAr,
          counterpartyNameEn: parsedItem.counterpartyNameEn,
          isVip: false,
          amountOmr: parsedItem.amountOmr,
          dueDate: isoDateFromDays(parsedItem.daysFromNow),
          daysFromNow: parsedItem.daysFromNow,
          expectedSettlementDate: parsedItem.expectedSettlementDate,
          expectedDaysFromNow: parsedItem.expectedDaysFromNow,
          status: isInvoice ? 'OVERDUE' : 'PENDING',
          canDelayWithoutPenalty: parsedItem.canDelayWithoutPenalty,
        };
        const nextForecast = computeLiquidityForecast(
          activeWs.company,
          [simulatedItem, ...activeWs.items],
          15
        );
        const analysis = analyzeWorkspaceNextSteps(
          { ...activeWs, items: [simulatedItem, ...activeWs.items] },
          locale
        );

        return {
          reply: isAr
            ? `تمت الإضافة تلقائياً (\u2066${formatOmr(amountOmr)}\u2069) وتحديث لوحة السيولة والرسوم البيانية!`
            : `Automatically inserted (${formatOmr(amountOmr)}) and updated your dashboard & liquidity charts!`,
          nextOnboardingStep: 'IDLE',
          nextStage: 'STAGE_2_DATA_ENTRY',
          pendingSlot: undefined,
          autoExecute: true,
          action: {
            type: 'add_cashflow_item',
            labelAr: isInvoice ? 'إدراج فاتورة عميل في السجل' : 'إدراج التزام مالي في السجل',
            labelEn: isInvoice ? 'Insert Client Receivable' : 'Insert Obligation',
            descAr: `${parsedItem.counterpartyNameAr} (${formatOmr(amountOmr)})`,
            descEn: `${parsedItem.counterpartyNameEn} (${formatOmr(amountOmr)})`,
            targetView: 'workspace',
            targetElementId: isInvoice ? 'liquidity-charts-panel' : 'kpi-obligations-card',
            spotlightHintAr: 'تم إدراج البند وتحديث التحليلات والرسوم البيانية.',
            spotlightHintEn: 'Item inserted and charts updated.',
            cashflowItem: parsedItem,
          },
          summaryCard: {
            titleAr: 'ملخص التحديث الفوري للسيولة',
            titleEn: 'Live Liquidity Update Summary',
            itemLabelAr: parsedItem.counterpartyNameAr,
            itemLabelEn: parsedItem.counterpartyNameEn,
            amountOmr,
            isReceivable: isInvoice,
            openingBalanceOmr: nextForecast.openingBalanceOmr,
            upcomingOutflows15dOmr: nextForecast.upcomingOutflows15dOmr,
            overdueReceivablesOmr: nextForecast.overdueReceivablesOmr,
            rawDeficitOmr: nextForecast.rawDeficitOmr,
          },
          proactiveAlert: {
            severity: nextForecast.rawDeficitOmr > 0 ? 'warning' : 'success',
            titleAr: isInvoice ? 'تمت إضافة فاتورة وتحديث التغطية' : 'تمت إضافة التزام وإعادة الفحص',
            titleEn: isInvoice ? 'Invoice Added & Coverage Updated' : 'Obligation Added & Re-Scanned',
            bodyAr: `الفجوة الحالية: ${formatOmr(nextForecast.rawDeficitOmr)}.`,
            bodyEn: `Current gap: ${formatOmr(nextForecast.rawDeficitOmr)}.`,
            targetTab: 'zone-agent',
          },
          nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
        };
      }

      if (pendingSlot.awaitingField === 'date' && pendingSlot.partialAmountOmr) {
        const skipDate = /تخطي|بدون\s*تاريخ|skip|without\s*date/i.test(lower);
        const parsedDate = skipDate ? null : parseExpectedDateFromMessage(msg);
        if (!skipDate && !parsedDate) {
          return {
            reply: isAr
              ? 'يرجى تحديد تاريخ توقع السداد (مثل: "بعد 5 أيام" أو "غداً") أو اختر "تخطي التاريخ وإضافتها فوراً":'
              : 'Please enter an expected settlement date (e.g. "in 5 days" or "tomorrow") or choose Skip:',
            nextOnboardingStep: 'IDLE',
            pendingSlot,
            suggestions: isAr
              ? ['بعد 5 أيام', 'الأسبوع القادم', 'تخطي التاريخ وإضافتها فوراً']
              : ['In 5 days', 'Next week', 'Skip date & add now'],
          };
        }

        const amountOmr = pendingSlot.partialAmountOmr;
        const parsedItem: CopilotParsedCashflowItem = {
          type: 'RECEIVABLE',
          counterpartyNameAr: pendingSlot.partialName || 'فاتورة عميل (مضافة عبر المساعد)',
          counterpartyNameEn: 'Client Invoice (Copilot)',
          amountOmr,
          daysFromNow: -2,
          expectedSettlementDate: parsedDate?.expectedSettlementDate,
          expectedDaysFromNow: parsedDate?.expectedDaysFromNow,
          isVip: false,
          canDelayWithoutPenalty: false,
        };
        const simulatedItem: CashflowItem = {
          id: `PREVIEW-${Date.now()}`,
          companyId: activeWs.company.id,
          type: 'RECEIVABLE',
          counterpartyNameAr: parsedItem.counterpartyNameAr,
          counterpartyNameEn: parsedItem.counterpartyNameEn,
          isVip: false,
          amountOmr,
          dueDate: isoDateFromDays(-2),
          daysFromNow: -2,
          expectedSettlementDate: parsedDate?.expectedSettlementDate,
          expectedDaysFromNow: parsedDate?.expectedDaysFromNow,
          status: 'OVERDUE',
          canDelayWithoutPenalty: false,
        };
        const nextForecast = computeLiquidityForecast(
          activeWs.company,
          [simulatedItem, ...activeWs.items],
          15
        );
        const analysis = analyzeWorkspaceNextSteps(
          { ...activeWs, items: [simulatedItem, ...activeWs.items] },
          locale
        );

        return {
          reply: isAr
            ? `تمت إضافة فاتورة العميل (\u2066${formatOmr(amountOmr)}\u2069)${
                parsedDate
                  ? ` مع توقع السداد في **${parsedDate.expectedSettlementDate}** (+${parsedDate.expectedDaysFromNow} يوم)`
                  : ''
              } وتحديث المنحنى البياني للسيولة تلقائياً!`
            : `Inserted client invoice (${formatOmr(amountOmr)})${
                parsedDate
                  ? ` with expected settlement on **${parsedDate.expectedSettlementDate}** (Day +${parsedDate.expectedDaysFromNow})`
                  : ''
              } and updated your liquidity chart!`,
          nextOnboardingStep: 'IDLE',
          nextStage: 'STAGE_2_DATA_ENTRY',
          pendingSlot: undefined,
          autoExecute: true,
          action: {
            type: 'add_cashflow_item',
            labelAr: 'إدراج فاتورة عميل مع تاريخ السداد',
            labelEn: 'Insert Client Invoice & Expected Date',
            descAr: `${parsedItem.counterpartyNameAr} (${formatOmr(amountOmr)})`,
            descEn: `${parsedItem.counterpartyNameEn} (${formatOmr(amountOmr)})`,
            targetView: 'workspace',
            targetElementId: 'liquidity-charts-panel',
            spotlightHintAr: 'تم إدراج الفاتورة وتحديث الرسم البياني للتدفقات النقدية.',
            spotlightHintEn: 'Invoice inserted and cashflow chart refreshed.',
            cashflowItem: parsedItem,
          },
          summaryCard: {
            titleAr: 'ملخص التحديث الفوري للسيولة',
            titleEn: 'Live Liquidity Update Summary',
            itemLabelAr: parsedItem.counterpartyNameAr,
            itemLabelEn: parsedItem.counterpartyNameEn,
            amountOmr,
            isReceivable: true,
            openingBalanceOmr: nextForecast.openingBalanceOmr,
            upcomingOutflows15dOmr: nextForecast.upcomingOutflows15dOmr,
            overdueReceivablesOmr: nextForecast.overdueReceivablesOmr,
            rawDeficitOmr: nextForecast.rawDeficitOmr,
          },
          proactiveAlert: {
            severity: 'success',
            titleAr: 'تم إدراج الفاتورة وتحديث توقعات السيولة',
            titleEn: 'Invoice Added & Forecast Updated',
            bodyAr: parsedDate
              ? `قيمة ${formatOmr(amountOmr)} مجدولة في يوم +${parsedDate.expectedDaysFromNow} ضمن الرسم البياني.`
              : `تمت إضافة فاتورة ${formatOmr(amountOmr)} لرصيد الفواتير الموثقة.`,
            bodyEn: parsedDate
              ? `${formatOmr(amountOmr)} scheduled at Day +${parsedDate.expectedDaysFromNow} on the chart.`
              : `Added ${formatOmr(amountOmr)} to verified receivables.`,
            targetTab: 'zone-agent',
          },
          nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
          suggestions: isAr
            ? ['حلل وضعي المالي واقترح الخطوة القادمة', 'نفّذ الأنسب تلقائياً']
            : ['Analyze finances & suggest next steps', 'Auto-execute best step'],
        };
      }
    }
  }

  // Sequential 7-Step Onboarding & Verification Flow inside Workspace
  const seqStep = req.context.sequentialStep;
  const hasAmountInMsg = Boolean(extractOmrAmount(normalizedMsg));
  const isCashflowAddTrigger =
    /^(?:أضف|اضف|إضاف|سجل|أدرج|add|insert|create|log|record)\b/i.test(lower) &&
    /فاتور|إيجار|ايجار|التزام|مصروف|مورد|عميل|invoice|rent|expense|bill|obligation|supplier|receivable/i.test(lower) &&
    ((seqStep !== 'STEP_4_SUPPLIERS' && seqStep !== 'STEP_5_RECEIVABLES') || !hasAmountInMsg);
  const isBankingServiceTrigger =
    /نفّ?ذ\s*خطة|خطة\s*إنقاذ|إنقاذ\s*السيولة|أرسل\s*روابط|تأجيل\s*الموردين|تجهيز\s*طلب\s*التمويل|execute\s*liquidity|send\s*nbo\s*links|reschedule\s*suppliers/i.test(
      lower
    );
  const isUtilityCommand =
    isCashflowAddTrigger ||
    isBankingServiceTrigger ||
    /حاسبة|تغطية|calculator|coverage|^(موافق|approve)$|موظف\s*(بنك|nbo|ائتمان)|bank\s*officer|محاكاة\s*سداد|simulate.*repay|حوكمة|ضوابط|sha-?256|audit\s*log|حوّل.*مزن|switch.*muzn|مراجعة شهرية|توقع\s*سداد|تاريخ\s*السداد|تاريخ\s*توقع|حلل|اقترح|خطوة\s*قادم|الخطوات\s*القادم|تلقائي|نيابة\s*عني|what\s*next|recommend|analyze|settlement\s*date|auto[- ]?execute|act\s*on\s*my\s*behalf/i.test(
      lower
    );

  if (view === 'workspace' && activeWs && seqStep && seqStep !== 'STEP_1_CR' && !isUtilityCommand) {
    const rec = buildCompanyRecordFromWorkspace(activeWs);

    // Step 2 -> Save Staff & WPS Payroll, ask Step 3 (Fixed Commitments)
    if (seqStep === 'STEP_2_PAYROLL') {
      const keepCurrent = /حفظ|الإبقاء|ابقاء|نعم|تأكيد|متابع|مطابق|keep|continue|same/i.test(lower);
      const parsed = keepCurrent
        ? {
            employeeCount: rec.employeeCount,
            monthlyPayrollOMR: rec.monthlyPayrollOMR,
            payrollDayOfMonth: rec.payrollDayOfMonth,
          }
        : parsePayrollReply(msg, rec.employeeCount, rec.monthlyPayrollOMR, rec.payrollDayOfMonth);

      const patch: CompanyRecordPatch = {
        ...parsed,
        onboardingStep: 'STEP_3_FIXED',
      };
      const updatedWs = applyCompanyRecordPatchToWorkspace(activeWs, patch);
      const updatedRec = buildCompanyRecordFromWorkspace(updatedWs);

      return {
        reply: isAr
          ? `تم حفظ بيانات الرواتب (${updatedRec.employeeCount} موظف · \u2066${formatOmr(updatedRec.monthlyPayrollOMR)}\u2069 · يوم ${updatedRec.payrollDayOfMonth}).\n\nالخطوة 3/6 — الالتزامات الشهرية الثابتة:\nما هي التزاماتكم الشهرية الثابتة (الإيجار، الكهرباء، التشغيل)؟`
          : `Saved WPS Payroll (${updatedRec.employeeCount} staff · ${formatOmr(updatedRec.monthlyPayrollOMR)} · Day ${updatedRec.payrollDayOfMonth}).\n\nStep 3/6 — Fixed Monthly Commitments:\nWhat are your fixed monthly commitments (rent, utilities, operations)?`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_2_DATA_ENTRY',
        nextSequentialStep: 'STEP_3_FIXED',
        extractedData: patch,
        actionType: 'UPDATE_PROFILE_PAYROLL',
        autoExecute: true,
        action: {
          type: 'update_profile_module',
          labelAr: 'حفظ بيانات الرواتب (WPS)',
          labelEn: 'Save Staff & WPS Payroll',
          descAr: `${updatedRec.employeeCount} موظف • ${formatOmr(updatedRec.monthlyPayrollOMR)}`,
          descEn: `${updatedRec.employeeCount} staff • ${formatOmr(updatedRec.monthlyPayrollOMR)}`,
          targetView: 'workspace',
          targetElementId: 'kpi-obligations-card',
          spotlightHintAr: 'تم تحديث بند الرواتب الثابت في قاعدة بيانات الشركة.',
          spotlightHintEn: 'Updated Staff & WPS Payroll in CompanyRecord.',
          profilePatch: patch,
        },
        suggestions: isAr
          ? [
              'إيجار 1,000 + تشغيل 500 = 1,500 OMR',
              'إيجار شهري 500 OMR',
              'لا توجد التزامات ثابتة (0 OMR)',
            ]
          : [
              'Rent 1,000 + Ops 500 = 1,500 OMR',
              'Monthly rent 500 OMR',
              'No extra fixed commitments (0 OMR)',
            ],
      };
    }

    // Step 3 -> Save Fixed Monthly Commitments, ask Step 4 (Suppliers)
    if (seqStep === 'STEP_3_FIXED') {
      const zeroRequested = /لا توجد|صفر|بدون|\b0\b|no extra|none|zero/i.test(lower);
      const nums = extractAllNumbers(msg);
      let rentOmr = rec.monthlyRentOMR;
      let utilOmr = rec.utilitiesAndFixedOMR;

      if (zeroRequested) {
        rentOmr = 0;
        utilOmr = 0;
      } else if (nums.length >= 3 && /=/.test(msg)) {
        rentOmr = roundOmr(nums[0]);
        utilOmr = roundOmr(nums[1]);
      } else if (nums.length >= 2) {
        rentOmr = roundOmr(nums[0]);
        utilOmr = roundOmr(nums[1]);
      } else if (nums.length === 1) {
        rentOmr = roundOmr(nums[0]);
        utilOmr = 0;
      }

      const patch: CompanyRecordPatch = {
        monthlyRentOMR: rentOmr,
        utilitiesAndFixedOMR: utilOmr,
        fixedDueDay: rec.fixedDueDay,
        onboardingStep: 'STEP_4_SUPPLIERS',
      };
      const fixedSum = roundOmr(rentOmr + utilOmr);

      return {
        reply: isAr
          ? `تم تسجيل الالتزامات الشهرية الثابتة (\u2066${formatOmr(fixedSum)}\u2069).\n\nالخطوة 4/6 — الموردون والالتزامات المتغيرة:\nهل لديكم مستحقات موردين قادمة؟ وهل يقبلون التأجيل بدون غرامة؟`
          : `Saved fixed monthly commitments (${formatOmr(fixedSum)}).\n\nStep 4/6 — Suppliers & Variable Payables:\nDo you have upcoming supplier payables, and do they allow penalty-free deferral?`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_2_DATA_ENTRY',
        nextSequentialStep: 'STEP_4_SUPPLIERS',
        extractedData: patch,
        actionType: 'UPDATE_PROFILE_FIXED',
        autoExecute: true,
        action: {
          type: 'update_profile_module',
          labelAr: 'حفظ الالتزامات الشهرية الثابتة',
          labelEn: 'Save Fixed Monthly Commitments',
          descAr: `الإجمالي الثابت: ${formatOmr(fixedSum)}`,
          descEn: `Total Fixed Commitments: ${formatOmr(fixedSum)}`,
          targetView: 'workspace',
          targetElementId: 'kpi-obligations-card',
          spotlightHintAr: 'تم تحديث الالتزامات الثابتة في قاعدة البيانات.',
          spotlightHintEn: 'Updated Fixed Monthly Commitments in CompanyRecord.',
          profilePatch: patch,
        },
        suggestions: isAr
          ? [
              'إبقاء المورد المرن الحالي (1,500 OMR · تأجيل 7 أيام)',
              'إضافة مورد مرن بقيمة 1,000 OMR',
              'مورد غير مرن بقيمة 1,500 OMR',
            ]
          : [
              'Keep flexible supplier (1,500 OMR · 7d grace)',
              'Add flexible supplier 1,000 OMR',
              'Inflexible supplier 1,500 OMR',
            ],
      };
    }

    // Step 4 -> Save Variable Payables (Suppliers), ask Step 5 (Receivables)
    if (seqStep === 'STEP_4_SUPPLIERS') {
      const keepExisting = /إبقاء|ابقاء|الحالي|لا توجد|keep|same|current/i.test(lower);
      const amount = extractOmrAmount(msg);
      const isFlexible = !/غير مرن|لا يقبل|inflexible|strict/i.test(lower);

      const patch: CompanyRecordPatch =
        keepExisting || !amount
          ? { onboardingStep: 'STEP_5_RECEIVABLES' }
          : {
              addSupplier: {
                supplierName: isFlexible
                  ? 'مورد مواد مرن (تأجيل بدون غرامة)'
                  : 'مورد تشغيلي (تاريخ استحقاق ثابت)',
                supplierNameEn: isFlexible
                  ? 'Flexible Supplier (Penalty-Free Grace)'
                  : 'Fixed-Term Supplier',
                amountOMR: amount,
                dueInDays: 12,
                isFlexible,
                graceDays: isFlexible ? 7 : 0,
              },
              onboardingStep: 'STEP_5_RECEIVABLES',
            };

      const updatedWs = applyCompanyRecordPatchToWorkspace(activeWs, patch);
      const updatedRec = buildCompanyRecordFromWorkspace(updatedWs);
      const totalSup = roundOmr(
        updatedRec.variablePayables.reduce((s, p) => s + p.amountOMR, 0)
      );

      return {
        reply: isAr
          ? `تم حفظ مستحقات الموردين (\u2066${formatOmr(totalSup)}\u2069).\n\nالخطوة 5/6 — فواتير العملاء (الذمم المدينة):\nكم قيمة الفواتير المستحقة لكم عند العملاء حالياً؟`
          : `Saved supplier payables (${formatOmr(totalSup)}).\n\nStep 5/6 — Client Receivables:\nWhat is the total value of unpaid client invoices owed to you right now?`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_2_DATA_ENTRY',
        nextSequentialStep: 'STEP_5_RECEIVABLES',
        extractedData: patch,
        actionType: 'UPDATE_PROFILE_SUPPLIERS',
        autoExecute: true,
        action: {
          type: 'update_profile_module',
          labelAr: 'حفظ مستحقات الموردين',
          labelEn: 'Save Supplier Payables',
          descAr: `إجمالي الموردين: ${formatOmr(totalSup)}`,
          descEn: `Total Suppliers: ${formatOmr(totalSup)}`,
          targetView: 'workspace',
          targetElementId: 'kpi-obligations-card',
          spotlightHintAr: 'تم تحديث التزامات الموردين في السجل الموحد.',
          spotlightHintEn: 'Updated Variable Payables in CompanyRecord.',
          profilePatch: patch,
        },
        suggestions: isAr
          ? [
              'الفواتير الحالية محدثة (6,000 OMR · 3 عملاء)',
              'إضافة فاتورة عميل جديدة بقيمة 2,000 OMR',
            ]
          : [
              'Current invoices up to date (6,000 OMR)',
              'Add new client invoice 2,000 OMR',
            ],
      };
    }

    // Step 5 -> Save Receivables, emit Step 6 Single Verification Summary Card!
    if (seqStep === 'STEP_5_RECEIVABLES') {
      const keepExisting =
        /الحالية|محدثة|نعم|متابع|keep|current|same|6,?000/i.test(lower) &&
        !/إضافة|أضف|جديد|add|new/i.test(lower);
      const amount = extractOmrAmount(msg);

      const patch: CompanyRecordPatch =
        keepExisting || !amount
          ? { onboardingStep: 'STEP_6_VERIFICATION' }
          : {
              addReceivable: {
                clientName: 'فاتورة عميل تجاري (مضافة بالإعداد)',
                clientNameEn: 'Corporate Client Invoice (Onboarding)',
                amountOMR: amount,
                dueInDays: -4,
                isVip: false,
                status: 'OVERDUE',
              },
              onboardingStep: 'STEP_6_VERIFICATION',
            };

      const updatedWs = applyCompanyRecordPatchToWorkspace(activeWs, patch);
      const verificationCard = buildVerificationCardFromWorkspace(updatedWs);

      return {
        reply: isAr
          ? 'الخطوة 6/6 — التحقق لمرة واحدة:\nيرجى تأكيد تطابق البيانات أعلاه لتفعيل المراقبة الذاتية المستمرة (أو اختر تعديل أي بند).'
          : 'Step 6/6 — Single Verification Check:\nPlease confirm the summary above to activate Continuous Autonomous Monitoring (or edit any module).',
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_3_SERVICES',
        nextSequentialStep: 'STEP_6_VERIFICATION',
        extractedData: patch,
        actionType: 'SHOW_VERIFICATION_SUMMARY',
        autoExecute: true,
        action: {
          type: 'update_profile_module',
          labelAr: 'تجهيز بطاقة التحقق الموحدة',
          labelEn: 'Prepare Unified Verification Card',
          descAr: `تغطية الفواتير: ${formatOmr(verificationCard.receivablesOMR)}`,
          descEn: `Receivables: ${formatOmr(verificationCard.receivablesOMR)}`,
          targetView: 'workspace',
          targetElementId: 'kpi-receivables-card',
          spotlightHintAr: 'راجع ملخص البيانات وأكد لتفعيل المراقبة الذاتية.',
          spotlightHintEn: 'Review your profile summary and confirm to activate monitoring.',
          profilePatch: patch,
        },
        verificationCard,
        actions: [
          {
            type: 'verify_profile',
            serviceCardKey: 'verify_profile',
            labelAr: 'التحقق وتفعيل المراقبة الذاتية',
            labelEn: 'Verify & Activate Autonomous Monitoring',
            descAr: 'حفظ الملف الموحد وبدء مراقبة فجوات الرواتب تلقائياً',
            descEn: 'Verify 6-module profile and start continuous payroll guard',
            buttonLabelAr: 'تأكيد وتفعيل المراقبة الذاتية ✅',
            buttonLabelEn: 'Verify & Activate Monitoring ✅',
            executedLabelAr: 'تم التفعيل والمراقبة نشطة ✅',
            executedLabelEn: 'Verified & Active ✅',
            targetView: 'workspace',
            targetElementId: 'unified-rescue-bundle-card',
            spotlightHintAr: 'المراقبة الذاتية نشطة! حزمة الإنقاذ جاهزة بموافقة واحدة.',
            spotlightHintEn: 'Monitoring active! Full rescue bundle ready for 1-click Approve.',
            profilePatch: {
              isVerified: true,
              onboardingStep: 'STEP_7_MONITORING',
            },
          },
        ],
        suggestions: isAr
          ? ['تأكيد وتفعيل المراقبة الذاتية ✅', 'تعديل الرواتب', 'تعديل الفواتير']
          : ['Confirm & Activate Monitoring ✅', 'Edit Payroll', 'Edit Receivables'],
      };
    }

    // Step 6 -> Verification Confirmation or Jump Back to Edit
    if (seqStep === 'STEP_6_VERIFICATION') {
      if (/تعديل.*رواتب|payroll/i.test(lower)) {
        return {
          reply: isAr
            ? 'حسناً، ما هو عدد الموظفين الجديد وإجمالي رواتبهم الشهرية (WPS) ويوم الصرف؟'
            : 'Sure — what is your updated employee count, monthly WPS payroll, and payday?',
          nextOnboardingStep: 'IDLE',
          nextSequentialStep: 'STEP_2_PAYROLL',
          suggestions: isAr
            ? ['12 موظف • 3,500 OMR • يوم 28', '14 موظف • 4,000 OMR • يوم 28']
            : ['12 staff • 3,500 OMR • Day 28', '14 staff • 4,000 OMR • Day 28'],
        };
      }
      if (/تعديل.*فواتير|تعديل.*عملاء|receivable|invoice/i.test(lower)) {
        return {
          reply: isAr
            ? 'حسناً، كم قيمة الفواتير المستحقة الجديدة عند العملاء؟'
            : 'Sure — what is the updated total of unpaid client receivables?',
          nextOnboardingStep: 'IDLE',
          nextSequentialStep: 'STEP_5_RECEIVABLES',
          suggestions: isAr
            ? ['إضافة فاتورة عميل جديدة بقيمة 2,000 OMR', 'الفواتير الحالية محدثة (6,000 OMR)']
            : ['Add new client invoice 2,000 OMR', 'Current invoices up to date (6,000 OMR)'],
        };
      }

      // Confirm & Activate Monitoring -> triggers Autonomous Monitoring alert & Single Approve CTA!
      const verifiedWs = applyCompanyRecordPatchToWorkspace(activeWs, {
        isVerified: true,
        onboardingStep: 'STEP_7_MONITORING',
      });
      const forecast = computeLiquidityForecast(verifiedWs.company, verifiedWs.items, 15);
      const proposal =
        verifiedWs.proposal ||
        buildAgentProposal(verifiedWs.company, verifiedWs.guardrails, verifiedWs.items);

      return {
        reply:
          forecast.rawDeficitOmr > 0
            ? isAr
              ? `تم توثيق ملف الشركة وتفعيل المراقبة الذاتية!\n\n🔔 إشعار استباقي: رصد الوكيل عجزاً بقيمة \u2066${formatOmr(forecast.rawDeficitOmr)}\u2069 قبل رواتب WPS وجهّز حزمة الإنقاذ الكاملة (روابط NBO Pay + تأجيل موردين \u2066${formatOmr(proposal.rescheduledReliefOmr)}\u2069 + جسر \u2066${formatOmr(proposal.recommendedLoanOmr)}\u2069).\n\nاضغط "موافقة وتفويض الوكيل" أو اكتب "موافق" للتنفيذ التلقائي الفوري.`
              : `Profile verified & Autonomous Monitoring active!\n\n🔔 Proactive Alert: Detected a ${formatOmr(forecast.rawDeficitOmr)} gap before WPS payroll and prepared your complete rescue bundle (NBO Pay links + ${formatOmr(proposal.rescheduledReliefOmr)} supplier shift + ${formatOmr(proposal.recommendedLoanOmr)} bridge).\n\nClick Approve or reply "Approve" to execute all steps autonomously.`
            : isAr
            ? 'تم توثيق الملف وتفعيل المراقبة الذاتية المستمرة! رصيدك يغطي جميع الالتزامات القادمة حالياً دون عجز.'
            : 'Profile verified and Continuous Monitoring activated! Your operating balance fully covers upcoming obligations.',
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_3_SERVICES',
        nextSequentialStep: 'STEP_7_MONITORING',
        extractedData: { isVerified: true, onboardingStep: 'STEP_7_MONITORING' },
        actionType: 'VERIFY_AND_MONITOR',
        autoExecute: true,
        action: {
          type: 'verify_profile',
          labelAr: 'تفعيل المراقبة الذاتية',
          labelEn: 'Activate Autonomous Monitoring',
          descAr: 'تم توثيق جميع البنود الـ 6 وتجهيز حزمة الإنقاذ',
          descEn: 'Verified all 6 schema modules & staged rescue bundle',
          targetView: 'workspace',
          targetElementId: 'unified-rescue-bundle-card',
          spotlightHintAr: 'حزمة الإنقاذ الموحدة جاهزة لتفويضك بضغطة واحدة!',
          spotlightHintEn: 'Unified rescue bundle ready for your 1-click approval!',
          profilePatch: { isVerified: true, onboardingStep: 'STEP_7_MONITORING' },
        },
        actions:
          forecast.rawDeficitOmr > 0
            ? [
                {
                  type: 'approve_rescue_bundle',
                  serviceCardKey: 'approve_bundle',
                  labelAr: 'حزمة الإنقاذ الذاتية الموحدة (3 إجراءات)',
                  labelEn: 'Unified Autonomous Rescue Bundle (3 Steps)',
                  descAr: `إرسال روابط NBO Pay + تأجيل موردين (${formatOmr(proposal.rescheduledReliefOmr)}) + إرسال ملف جسر ${formatOmr(proposal.recommendedLoanOmr)} لبنك NBO.`,
                  descEn: `NBO Pay links + shift suppliers (${formatOmr(proposal.rescheduledReliefOmr)}) + submit ${formatOmr(proposal.recommendedLoanOmr)} bridge to NBO.`,
                  buttonLabelAr: 'موافقة وتفويض الوكيل (Approve)',
                  buttonLabelEn: 'Approve & Execute All',
                  executedLabelAr: 'تم تنفيذ الحزمة وإرسال الطلب للبنك ✅',
                  executedLabelEn: 'Executed & Submitted to Bank ✅',
                  targetView: 'workspace',
                  targetElementId: 'bank-approval-card',
                  spotlightHintAr: 'تم تنفيذ جميع الخطوات وإرسال الطلب لبنك NBO!',
                  spotlightHintEn: 'All steps executed and submitted to NBO!',
                },
              ]
            : undefined,
        suggestions:
          forecast.rawDeficitOmr > 0
            ? isAr
              ? ['موافق', 'مراجعة شهرية', 'عرض سجل SHA-256']
              : ['Approve', 'Monthly Review', 'View SHA-256 Audit Log']
            : isAr
            ? ['مراجعة شهرية', 'عرض سجل SHA-256']
            : ['Monthly Review', 'View SHA-256 Audit Log'],
      };
    }
  }

  // Standard Conversational CR Onboarding Flow (preserves multi-step extraction -> confirmation)
  const asksOnboarding =
    /تسجيل|سجل|دخول|ابدأ|حساب|إنشاء|ربط|login|register|onboard|start|\bcr\b/i.test(lower);
  const confirmsExtraction =
    /تأكيد|نعم|موافق|ادخل|افتح|استمرار|confirm|yes|proceed|open|enter/i.test(lower);

  if (
    (view !== 'workspace' || onboardingStep !== 'IDLE' || (asksOnboarding && view !== 'workspace')) &&
    (crFound || onboardingStep !== 'IDLE' || asksOnboarding)
  ) {
    // Step 3: Confirmation after CR extraction
    if (onboardingStep === 'CONFIRM_EXTRACTION' && pendingCr && confirmsExtraction && !crFound) {
      const info = buildSeededCompanyExtraction(pendingCr, workspaces, locale);
      return {
        reply: isAr
          ? `تم التحقق بنجاح! تم ربط حساب ${info.nameAr} (${info.accountMask}) وتجهيز لوحة السيولة الاستباقية.`
          : `Verified! Connected ${info.nameEn} (${info.accountMask}) and prepared your proactive liquidity workspace.`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_2_DATA_ENTRY',
        pendingCr: undefined,
        autoExecute: true,
        action: {
          type: 'navigate',
          labelAr: `دخول فوري إلى لوحة ${info.nameAr}`,
          labelEn: `Enter ${info.nameEn} Workspace`,
          descAr: `تسجيل دخول آلي برقم السجل ${info.crNumber} وتفعيل مراقبة NBO`,
          descEn: `Instant sign-in with CR ${info.crNumber} and live NBO radar`,
          targetView: 'workspace',
          targetElementId: 'zone-agent',
          spotlightHintAr: 'اضغط "تشغيل الحل المؤتمت الآن" لمعالجة فجوة الـ 15 يوماً فوراً.',
          spotlightHintEn: 'Click "Auto-Resolve Liquidity Now" to resolve the 15-day gap immediately.',
          autoLoginCr: info.isNew ? undefined : info.crNumber,
          autoRegisterCompany: info.isNew
            ? {
                crNumber: info.crNumber,
                nameAr: info.nameAr,
                nameEn: info.nameEn,
                openingBalanceOmr: info.balanceOmr,
              }
            : undefined,
        },
        suggestions: isAr
          ? ['أضف فاتورة عميل بقيمة 2,000 ريال', 'أضف إيجار شهري ثابت 500 ريال', 'نفّذ خطة إنقاذ السيولة الآن']
          : ['Add client invoice 2,000 OMR', 'Add fixed rent 500 OMR', 'Execute liquidity rescue services'],
      };
    }

    // Step 2: User supplied a CR number -> extract company & NBO balance
    if (crFound) {
      const info = buildSeededCompanyExtraction(crFound, workspaces, locale);
      return {
        reply: isAr
          ? `تم استخراج بيانات المنشأة من السجل التجاري العُماني (${info.crNumber}):\n• الاسم: ${info.nameAr}\n• النشاط: ${info.sector}\n• حساب NBO المرتبط: ${info.accountMask}\n• الرصيد الحي المستخرج: \u2066${formatOmr(info.balanceOmr)}\u2069\n• التزامات 15 يوم (WPS وموردين): \u2066${formatOmr(info.obligationsOmr)}\u2069\n\nهل تود تأكيد الربط والدخول مباشرة إلى لوحة التحكم؟`
          : `Extracted company profile from Oman CR (${info.crNumber}):\n• Name: ${info.nameEn}\n• Sector: ${info.sector}\n• Linked NBO Account: ${info.accountMask}\n• Opening Balance: ${formatOmr(info.balanceOmr)}\n• 15-Day Obligations: ${formatOmr(info.obligationsOmr)}\n\nConfirm to link NBO telemetry and open your workspace?`,
        nextOnboardingStep: 'CONFIRM_EXTRACTION' as CopilotOnboardingStep,
        nextStage: 'STAGE_1_ONBOARDING',
        pendingCr: info.crNumber,
        action: {
          type: 'navigate',
          labelAr: 'تأكيد ودخول لوحة التحكم فوراً',
          labelEn: 'Confirm & Enter Workspace Now',
          descAr: `ربط حساب ${info.nameAr} وفتح لوحة السيولة`,
          descEn: `Link ${info.nameEn} and launch liquidity dashboard`,
          targetView: 'workspace',
          targetElementId: 'zone-agent',
          spotlightHintAr: 'مرحباً بك! هنا يراقب الوكيل رصيدك في NBO ويحل فجوة الرواتب.',
          spotlightHintEn: 'Welcome! Here Seola AI monitors your NBO balance and resolves payroll gaps.',
          autoLoginCr: info.isNew ? undefined : info.crNumber,
          autoRegisterCompany: info.isNew
            ? {
                crNumber: info.crNumber,
                nameAr: info.nameAr,
                nameEn: info.nameEn,
                openingBalanceOmr: info.balanceOmr,
              }
            : undefined,
        },
        suggestions: isAr
          ? ['نعم، تأكيد والدخول الآن', 'تجربة سجل تجاري آخر 2094418']
          : ['Yes, confirm and sign in now', 'Try CR 2094418 instead'],
      };
    }

    // Step 1: Ask for CR number
    return {
      reply: isAr
        ? 'أهلاً بك في مساعد التسجيل السريع لـ Seola AI وبنك عمان الوطني! أدخل رقم السجل التجاري العُماني (CR) مثل 1482910 (شركة سالم للمقاولات) أو اختر من الخيارات أدناه:'
        : 'Welcome to Seola AI & NBO Rapid Onboarding! Enter your Omani Commercial Registration (CR) such as 1482910 or select an option below:',
      nextOnboardingStep: 'AWAITING_CR',
      nextStage: 'STAGE_1_ONBOARDING',
      suggestions: isAr
        ? ['1482910 — شركة البناء الحديث (سالم)', '2094418 — شركة الموج الأزرق', '3158890 — تسجيل منشأة جديدة']
        : ['1482910 — Salem Contracting Co.', '2094418 — BlueWave Logistics', '3158890 — Register new SME'],
    };
  }

  // 2. Stage 2 — Conversational Data Entry (Add client invoice / fixed / variable obligation)
  const parsedCashflow = parseConversationalCashflowCommand(msg, locale);
  if (parsedCashflow && activeWs) {
    const simulatedItem: CashflowItem = {
      id: `PREVIEW-${Date.now()}`,
      companyId: activeWs.company.id,
      type: parsedCashflow.type,
      counterpartyNameAr: parsedCashflow.counterpartyNameAr,
      counterpartyNameEn: parsedCashflow.counterpartyNameEn,
      isVip: parsedCashflow.isVip,
      amountOmr: parsedCashflow.amountOmr,
      dueDate: isoDateFromDays(parsedCashflow.daysFromNow),
      daysFromNow: parsedCashflow.daysFromNow,
      expectedSettlementDate: parsedCashflow.expectedSettlementDate,
      expectedDaysFromNow: parsedCashflow.expectedDaysFromNow,
      status:
        parsedCashflow.type === 'RECEIVABLE' && parsedCashflow.daysFromNow <= 0
          ? 'OVERDUE'
          : 'PENDING',
      canDelayWithoutPenalty: parsedCashflow.canDelayWithoutPenalty,
    };
    const nextForecast = computeLiquidityForecast(
      activeWs.company,
      [simulatedItem, ...activeWs.items],
      15
    );
    const isReceivable = parsedCashflow.type === 'RECEIVABLE';

    return {
      reply: isAr
        ? `تمت إضافة البند وتحديث لوحة السيولة الحية فوراً (${formatOmr(parsedCashflow.amountOmr)}):\nأعدتُ حساب توقعات الـ 15 يوماً وأصبحت فجوة السيولة الآن \u2066${formatOmr(nextForecast.rawDeficitOmr)}\u2069.`
        : `Added the entry and updated your live ledger (${formatOmr(parsedCashflow.amountOmr)}):\nRecalculated 15-day forecast — your updated liquidity gap is ${formatOmr(nextForecast.rawDeficitOmr)}.`,
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_2_DATA_ENTRY',
      autoExecute: true,
      action: {
        type: 'add_cashflow_item',
        labelAr: isReceivable ? 'إدراج فاتورة عميل في السجل' : 'إدراج التزام مالي في السجل',
        labelEn: isReceivable ? 'Insert Client Receivable' : 'Insert Obligation',
        descAr: `${parsedCashflow.counterpartyNameAr} (${formatOmr(parsedCashflow.amountOmr)})`,
        descEn: `${parsedCashflow.counterpartyNameEn} (${formatOmr(parsedCashflow.amountOmr)})`,
        targetView: 'workspace',
        targetElementId: isReceivable ? 'kpi-receivables-card' : 'kpi-obligations-card',
        spotlightHintAr: isReceivable
          ? `تم تحديث فواتير العملاء الموثقة إلى ${formatOmr(nextForecast.overdueReceivablesOmr)}.`
          : `تم تحديث التزامات 15 يوماً إلى ${formatOmr(nextForecast.upcomingOutflows15dOmr)}.`,
        spotlightHintEn: isReceivable
          ? `Updated overdue receivables to ${formatOmr(nextForecast.overdueReceivablesOmr)}.`
          : `Updated 15-day obligations to ${formatOmr(nextForecast.upcomingOutflows15dOmr)}.`,
        cashflowItem: parsedCashflow,
      },
      summaryCard: {
        titleAr: 'ملخص التحديث الفوري للسيولة',
        titleEn: 'Live Liquidity Update Summary',
        itemLabelAr: parsedCashflow.counterpartyNameAr,
        itemLabelEn: parsedCashflow.counterpartyNameEn,
        amountOmr: parsedCashflow.amountOmr,
        isReceivable,
        openingBalanceOmr: nextForecast.openingBalanceOmr,
        upcomingOutflows15dOmr: nextForecast.upcomingOutflows15dOmr,
        overdueReceivablesOmr: nextForecast.overdueReceivablesOmr,
        rawDeficitOmr: nextForecast.rawDeficitOmr,
      },
      suggestions: isAr
        ? ['نفّذ خطة إنقاذ السيولة الآن', 'أضف إيجار شهري ثابت 500 ريال', 'احسب تغطية التمويل بالريال العماني']
        : ['Execute liquidity rescue services', 'Add fixed monthly rent 500 OMR', 'Calculate OMR credit coverage'],
    };
  }

  // 3. In-Chat OMR Liquidity & Credit Coverage Calculator Intent
  if (/حاسب|تغطي|نسبة|احسب|calculator|coverage|ratio|\bomr\b/i.test(lower) && !/أضف|اضف|add/i.test(lower)) {
    return {
      reply: isAr
        ? 'فتحت لك حاسبة السيولة وتغطية الضمان الائتماني بالريال العُماني (0.000 OMR) مباشرة داخل المحادثة. يمكنك تعديل قيمة الفواتير ومبلغ التمويل المطلوب لفحص الأهلية الفورية:'
        : 'Opened the interactive OMR Liquidity & Credit Coverage Calculator right inside our chat. Adjust client receivables and requested bridge financing to verify instant eligibility:',
      nextOnboardingStep: 'IDLE',
      showCalculator: true,
      suggestions: isAr
        ? ['نفّذ خطة إنقاذ السيولة الآن', 'حوّل التمويل لمرابحة مُزن']
        : ['Execute liquidity rescue services', 'Switch financing to Muzn Murabaha'],
    };
  }

  // 4. Direct Financing Mode Switch (Muzn Islamic Murabaha vs Conventional NBO)
  if (/حوّل|حول|تبديل|تفعيل\s*مرابحة|مرابحة\s*مزن|switch.*muzn|muzn\s*mode/i.test(lower) && !/ما\s*هو|اشرح|explain/i.test(lower)) {
    const enableMuzn = !/تقليدي|conventional/i.test(lower);
    return {
      reply: isAr
        ? enableMuzn
          ? 'تم تحويل هيكلة التمويل في اللوحة الحية إلى صيغة **مرابحة مُزن الإسلامية** المتوافقة مع الشريعة وبهامش ربح معلوم.'
          : 'تم تحويل هيكلة التمويل في اللوحة الحية إلى **تسهيل رأس المال العامل من NBO**.'
        : enableMuzn
        ? 'Switched live financing structuring to Sharia-compliant **Muzn Islamic Murabaha**.'
        : 'Switched live financing structuring to **Conventional NBO Working Capital**.',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_3_SERVICES',
      autoExecute: true,
      action: {
        type: 'switch_financing_mode',
        islamicMuznMode: enableMuzn,
        labelAr: enableMuzn ? 'تفعيل مرابحة مُزن الإسلامية' : 'تفعيل تمويل NBO التقليدي',
        labelEn: enableMuzn ? 'Enable Muzn Islamic Murabaha' : 'Enable Conventional NBO',
        descAr: 'تحديث صيغة التمويل وإعادة حساب المذكرة الائتمانية على اللوحة',
        descEn: 'Update financing mode and recalculate credit memo on dashboard',
        targetView: 'workspace',
        targetElementId: 'bridge-card-anchor',
        spotlightHintAr: enableMuzn
          ? 'تم تفعيل صيغة مرابحة مُزن الإسلامية وتحديث المذكرة الائتمانية.'
          : 'تم تفعيل تمويل NBO التقليدي وتحديث المذكرة.',
        spotlightHintEn: enableMuzn
          ? 'Switched to Muzn Islamic Murabaha and updated credit memo.'
          : 'Switched to Conventional NBO bridge.',
      },
      suggestions: isAr
        ? ['نفّذ خطة إنقاذ السيولة الآن', 'موافقة صاحب الشركة']
        : ['Execute liquidity rescue services', 'Owner Approve'],
    };
  }

  // 5. Stage 4 — Direct Execution Commands (Owner Approve, Bank Officer Approve, Auto-Repayment)
  if (/موافقة\s*صاحب|توقيع\s*صاحب|توقيع\s*المالك|approve\s*owner|owner\s*approve/i.test(lower)) {
    return {
      reply: isAr
        ? 'سجّلت موافقة صاحب المنشأة على خطة السيولة والتمويل في اللوحة الحية! بقي الآن اعتماد موظف ائتمان NBO / مُزن لإتمام الصرف الفوري.'
        : 'Recorded SME Owner approval on the live dashboard! Next step: NBO / Muzn Credit Officer sign-off to disburse.',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_4_OVERSIGHT',
      autoExecute: true,
      action: {
        type: 'approve_owner',
        labelAr: 'تسجيل موافقة صاحب الشركة',
        labelEn: 'Record Owner Approval',
        descAr: 'اعتماد صاحب المنشأة لخطة الإنقاذ والتمويل',
        descEn: 'Sign off liquidity rescue and bridge facility as SME Owner',
        targetView: 'workspace',
        targetElementId: 'owner-approval-card',
        spotlightHintAr: 'تم توقيع صاحب الشركة! اضغط الآن اعتماد موظف بنك NBO لإتمام الصرف.',
        spotlightHintEn: 'Owner signed off! Next, approve as NBO Credit Officer to disburse.',
      },
      actions: activeWs ? buildStage4OversightActions(activeWs, locale).filter((a) => a.type !== 'approve_owner') : undefined,
      suggestions: isAr
        ? ['اعتماد موظف بنك NBO', 'عرض سجل SHA-256']
        : ['Approve as NBO Bank Officer', 'View SHA-256 Audit Log'],
    };
  }

  if (/اعتماد\s*موظف|موافقة\s*موظف|موافقة\s*البنك|bank\s*approve|officer\s*approve/i.test(lower)) {
    return {
      reply: isAr
        ? 'تم اعتماد موظف ائتمان بنك عمان الوطني (NBO / مُزن) وتنفيذ الصرف الفوري بالاعتماد المزدوج! يمكنك الآن محاكاة سداد العميل لاختبار الاسترداد التلقائي.'
        : 'NBO / Muzn Credit Officer approval recorded and bridge facility disbursed with dual oversight! You can now simulate client invoice repayment.',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_4_OVERSIGHT',
      autoExecute: true,
      action: {
        type: 'approve_bank_officer',
        labelAr: 'اعتماد موظف ائتمان NBO والصرف',
        labelEn: 'NBO Officer Approval & Disbursement',
        descAr: 'إتمام الموافقة المزدوجة وصرف التمويل للحساب التشغيلي',
        descEn: 'Complete dual oversight approval and disburse to operating account',
        targetView: 'workspace',
        targetElementId: 'bank-approval-card',
        spotlightHintAr: 'تم اعتماد موظف البنك! يمكنك الآن اختبار "محاكاة سداد العميل التلقائي".',
        spotlightHintEn: 'Bank Officer approved! Test Auto-Repayment next.',
      },
      suggestions: isAr
        ? ['محاكاة سداد العميل التلقائي', 'عرض سجل SHA-256']
        : ['Simulate Client Auto-Repayment', 'View SHA-256 Audit Log'],
    };
  }

  if (/محاكاة\s*سداد|استرداد|سداد\s*العميل|auto[- ]?repay|simulate.*repay/i.test(lower)) {
    return {
      reply: isAr
        ? 'نفّذت محاكاة تحصيل فاتورة العميل المتأخرة! قام وكيل سيولة باقتطاع الجسر التمويلي للبنك تلقائياً وإيداع الفائض الصافي في رصيد الشركة مع توثيق البصمة في سجل SHA-256.'
        : 'Executed client invoice settlement simulation! Seola AI auto-swept the bridge loan back to NBO, credited net surplus to your account, and sealed a SHA-256 audit entry.',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_4_OVERSIGHT',
      autoExecute: true,
      action: {
        type: 'simulate_repayment',
        labelAr: 'محاكاة سداد العميل التلقائي',
        labelEn: 'Simulate Client Auto-Repayment',
        descAr: 'خصم القرض تلقائياً للبنك وتوثيق بصمة SHA-256',
        descEn: 'Auto-repay loan to NBO and record SHA-256 audit hash',
        targetView: 'workspace',
        targetElementId: 'zone-oversight',
        spotlightHintAr: 'تم استرداد التمويل تلقائياً وإغلاق الملف بدون تعثر (0.000 OMR)!',
        spotlightHintEn: 'Loan auto-repaid to 0.000 OMR (Zero-Default)!',
      },
      suggestions: isAr
        ? ['عرض سجل SHA-256', 'أضف فاتورة عميل بقيمة 2,000 ريال']
        : ['View SHA-256 Audit Log', 'Add client invoice 2,000 OMR'],
    };
  }

  // 6. Stage 3 — Autonomous Banking Services Inside Chat
  if (
    /نفّذ|نفذ|خطة\s*إنقاذ|خدمات|إنقاذ|عجز|فجوة|رواتب|حل|تشغيل|wps|deficit|resolve|rescue|services|payroll|gap/i.test(
      lower
    ) &&
    !/نفّذ\s*(الأنسب|الانسب|كل\s*شيء|الخطوة\s*القادمة)|تصرّف\s*نيابة|تصرف\s*نيابة|تلقائي|نيابة\s*عني|توقع\s*سداد|تاريخ\s*السداد|تاريخ\s*توقع|حلل|اقترح|توصية|الخطوات\s*القادم|auto[- ]?execute|act\s*on\s*my\s*behalf|what\s*next|recommend|analyze|settlement\s*date/i.test(
      lower
    )
  ) {
    const forecast = activeWs
      ? computeLiquidityForecast(activeWs.company, activeWs.items, 15)
      : null;
    const deficitText = forecast ? formatOmr(forecast.rawDeficitOmr) : '3,000.000 OMR';
    const services = activeWs ? buildStage3ServiceActions(activeWs, locale) : [];

    return {
      reply: isAr
        ? `يرصد الوكيل فجوة سيولة بقيمة \u2066${deficitText}\u2069 قبل رواتب WPS. جهّزت لك 3 خدمات بنكية جاهزة للتنفيذ الفوري بضغطة زر داخل المحادثة:`
        : `Seola AI detects a ${deficitText} liquidity gap ahead of WPS payroll. Here are 3 banking services ready for 1-click execution inside the chat:`,
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_3_SERVICES',
      actions: services,
      action: {
        type: 'spotlight',
        labelAr: 'توجيه إلى مركز حل السيولة',
        labelEn: 'Spotlight Liquidity Resolution',
        descAr: 'الانتقال مباشرة إلى بطاقات الخدمات الثلاث في الشاشة',
        descEn: 'Focus on the 3 autonomous action cards in the workspace',
        targetView: 'workspace',
        targetElementId: 'zone-agent',
        spotlightHintAr: 'يمكنك تنفيذ الخدمات الثلاث من المحادثة مباشرة أو من البطاقات هنا.',
        spotlightHintEn: 'Execute the 3 services directly in chat or from these cards.',
      },
      suggestions: isAr
        ? ['موافقة صاحب الشركة', 'اعتماد موظف بنك NBO', 'احسب تغطية التمويل بالريال العماني']
        : ['Owner Approve', 'Approve as NBO Bank Officer', 'Calculate OMR credit coverage'],
    };
  }

  // 7. Dual Approval Inquiry (preserves bank_officer spotlight test)
  if (
    /اعتماد|موافق|توقيع|بنك|موظف|سداد|approve|bank|officer|repay|zero/i.test(lower) &&
    !/توقع\s*سداد|تاريخ\s*(?:توقع\s*)?سداد|تاريخ\s*السداد|متى\s*يسدد|موعد\s*تحصيل|expected\s*settlement|settlement\s*date|نفّذ\s*(الأنسب|الانسب|كل\s*شيء|الخطوة\s*القادمة)|حلل|اقترح/i.test(
      lower
    )
  ) {
    return {
      reply: isAr
        ? contextRole === 'bank_officer'
          ? 'تغطية الفواتير للتمويل تبلغ 400.0% (تصنيف A+ مخاطر شبه معدومة) مع تفعيل حلقة السداد التلقائي عند تحصيل الفواتير. يمكنك اعتماد المذكرة من بوابة الإشراف المزدوج أو من الأزرار أدناه:'
          : 'لا يُصرف أي تمويل إلا بعد توقيعك وتوقيع موظف ائتمان NBO/مُزن معاً، وبعد الصرف يمكنك اختبار حلقة السداد التلقائي لإغلاق القرض عند 0.000 OMR.'
        : 'Receivables coverage stands at 400.0% (A+ Prime Collateral) with automated escrow repayment enabled. Sign off in the Dual Human-in-the-Loop Gate below.',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_4_OVERSIGHT',
      action: {
        type: 'spotlight',
        labelAr: 'تسليط الضوء على بوابة الاعتماد المزدوج',
        labelEn: 'Spotlight Dual Oversight Gate',
        descAr: 'التركيز على أزرار موافقة صاحب الشركة وموظف ائتمان NBO',
        descEn: 'Focus on SME Owner & NBO Credit Officer approval controls',
        targetView: 'workspace',
        targetElementId: 'zone-oversight',
        spotlightHintAr: 'اعتمد الخطة بصفتك صاحب الشركة وموظف البنك، ثم اختبر السداد التلقائي.',
        spotlightHintEn: 'Approve as SME Owner and Bank Officer, then test Auto-Repayment.',
      },
      actions: activeWs ? buildStage4OversightActions(activeWs, locale) : undefined,
      suggestions: isAr
        ? ['موافقة صاحب الشركة', 'اعتماد موظف بنك NBO', 'محاكاة سداد العميل التلقائي']
        : ['Owner Approve', 'Approve as NBO Bank Officer', 'Simulate Client Auto-Repayment'],
    };
  }

  // 8. Muzn Islamic Mode / VIP Clients Explanation
  if (/مزن|مرابحة|إسلام|شرع|vip|عملاء|تحصيل|muzn|islamic|sharia/i.test(lower)) {
    return {
      reply: isAr
        ? 'يمكنك التبديل بنقرة واحدة بين تمويل NBO التقليدي ومرابحة السلع الإسلامية عبر مُزن، كما يحمي خيار "استثناء عملاء VIP" كبار المطورين برسائل تذكير ودية مرفقة بروابط دفع NBO.'
        : 'Switch in one click between Conventional NBO and Sharia-compliant Muzn Commodity Murabaha, while VIP Protection keeps strategic clients on courtesy NBO Link reminders.',
      nextOnboardingStep: 'IDLE',
      action: {
        type: 'spotlight',
        labelAr: 'عرض خيارات التمويل وحماية VIP',
        labelEn: 'Spotlight Financing & VIP Controls',
        descAr: 'التركيز على بطاقات التحصيل الذاتي وهندسة الجسر التمويلي',
        descEn: 'Highlight Automated Collections & NBO/Muzn Bridge Engineering',
        targetView: 'workspace',
        targetElementId: 'bridge-card-anchor',
        spotlightHintAr: 'جرّب التبديل بين تمويل NBO التقليدي ومرابحة مُزن الإسلامية من هنا.',
        spotlightHintEn: 'Switch between Conventional NBO and Muzn Islamic Murabaha here.',
      },
      suggestions: isAr
        ? ['حوّل التمويل لمرابحة مُزن', 'نفّذ خطة إنقاذ السيولة الآن']
        : ['Switch financing to Muzn Murabaha', 'Execute liquidity rescue services'],
    };
  }

  // 8B. Autonomous Delegation ("نفّذ الأنسب تلقائياً" / "تصرّف نيابة عني")
  if (
    view === 'workspace' &&
    activeWs &&
    /نفّذ\s*(الأنسب|الانسب|كل\s*شيء|الخطوة\s*القادمة)|تصرّف\s*نيابة|تصرف\s*نيابة|تلقائي|نيابة\s*عني|auto[- ]?execute|act\s*on\s*my\s*behalf|execute\s*next\s*step/i.test(
      lower
    ) &&
    !/محاكاة\s*سداد|simulate.*repay/i.test(lower)
  ) {
    const analysis = analyzeWorkspaceNextSteps(activeWs, locale);
    const best = analysis.bestAutonomousAction;

    if (best?.kind === 'approve_rescue_bundle') {
      const proposal =
        activeWs.proposal || buildAgentProposal(activeWs.company, activeWs.guardrails, activeWs.items);
      return {
        reply: isAr
          ? `بناءً على الإحصاءات الحية (${analysis.summaryAr})، تصرّفت نيابة عنك ونفّذت حزمة الإنقاذ الموحدة تلقائياً (روابط NBO Pay + تأجيل موردين \u2066${formatOmr(proposal.rescheduledReliefOmr)}\u2069 + رفع تمويل \u2066${formatOmr(proposal.recommendedLoanOmr)}\u2069) وأرسلت تنبيهاً للوحة.`
          : `Based on live analytics (${analysis.summaryEn}), I acted on your behalf and executed the Unified Rescue Bundle (NBO Pay links + ${formatOmr(proposal.rescheduledReliefOmr)} supplier shift + ${formatOmr(proposal.recommendedLoanOmr)} financing submission).`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_4_OVERSIGHT',
        nextSequentialStep: 'STEP_7_MONITORING',
        actionType: 'AUTONOMOUS_DELEGATION_BUNDLE',
        autoExecute: true,
        action: {
          type: 'approve_rescue_bundle',
          serviceCardKey: 'approve_bundle',
          labelAr: best.labelAr,
          labelEn: best.labelEn,
          descAr: 'تنفيذ استباقي آلي مبني على تحليل الفجوة والجدول الزمني',
          descEn: 'Autonomous stats-driven execution across NBO Pay, suppliers, and bridge',
          targetView: 'workspace',
          targetElementId: 'bank-approval-card',
          spotlightHintAr: 'نفّذ الوكيل الحزمة نيابة عنك! بقي اعتماد موظف البنك فقط.',
          spotlightHintEn: 'Executed autonomously on your behalf! Bank officer sign-off next.',
        },
        proactiveAlert: {
          severity: 'success',
          titleAr: 'تنفيذ ذكي تلقائي نيابة عن العميل ✅',
          titleEn: 'Autonomous Agent Execution Complete ✅',
          bodyAr: `تم تنفيذ الحزمة الموحدة وحماية رواتب WPS، وإرسال تنبيه فوري لبنك NBO.`,
          bodyEn: `Unified rescue bundle executed, WPS protected, and NBO notified.`,
          targetTab: 'zone-oversight',
        },
        nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
        suggestions: isAr
          ? ['اعتماد موظف بنك NBO', 'تحديد تاريخ توقع السداد']
          : ['Approve as NBO Bank Officer', 'Set expected settlement date'],
      };
    }

    if (best?.kind === 'approve_bank_officer') {
      return {
        reply: isAr
          ? `بناءً على الإحصاءات الحية (${analysis.summaryAr})، أتممتُ اعتماد موظف البنك وصرف التمويل الفوري بالاعتماد المزدوج نيابة عنك!`
          : `Based on live telemetry (${analysis.summaryEn}), I completed Bank Officer approval and instant disbursement on your behalf!`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_4_OVERSIGHT',
        autoExecute: true,
        action: {
          type: 'approve_bank_officer',
          labelAr: best.labelAr,
          labelEn: best.labelEn,
          descAr: 'استكمال الاعتماد المزدوج وصرف جسر السيولة',
          descEn: 'Complete dual approval and disburse bridge facility',
          targetView: 'workspace',
          targetElementId: 'bank-approval-card',
          spotlightHintAr: 'تم الصرف الفوري! يمكنك الآن اختبار حلقة السداد التلقائي.',
          spotlightHintEn: 'Disbursed! Auto-repayment sweep is ready to test.',
        },
        proactiveAlert: {
          severity: 'success',
          titleAr: 'تم الصرف الفوري وتأمين السيولة ✅',
          titleEn: 'Instant Disbursement Executed ✅',
          bodyAr: 'تمت معالجة الخطوة التالية تلقائياً وتحديث رصيد التشغيل.',
          bodyEn: 'Next step executed autonomously and operating balance updated.',
          targetTab: 'zone-oversight',
        },
        nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
        suggestions: isAr
          ? ['محاكاة سداد العميل التلقائي', 'تحديد تاريخ توقع السداد']
          : ['Simulate Client Auto-Repayment', 'Set expected settlement date'],
      };
    }

    if (best?.kind === 'simulate_repayment') {
      return {
        reply: isAr
          ? `بناءً على وجود تمويل نشط (${formatOmr(activeWs.company.activeLoanOmr)}) وفواتير عملاء مفتوحة، نفّذت تسوية الفاتورة وسداد القرض تلقائياً للبنك وتصفيره إلى 0.000 OMR!`
          : `With an active bridge (${formatOmr(activeWs.company.activeLoanOmr)}) and open receivables, I reconciled an invoice and auto-repaid the bank down to 0.000 OMR!`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_4_OVERSIGHT',
        autoExecute: true,
        action: {
          type: 'simulate_repayment',
          labelAr: best.labelAr,
          labelEn: best.labelEn,
          descAr: 'تحصيل تلقائي وسداد القرض للبنك مع بصمة SHA-256',
          descEn: 'Auto-collect invoice and sweep facility back to NBO',
          targetView: 'workspace',
          targetElementId: 'zone-oversight',
          spotlightHintAr: 'تم تصفير التمويل وحماية الفائض في رصيد الشركة.',
          spotlightHintEn: 'Facility repaid to zero and net surplus credited.',
        },
        proactiveAlert: {
          severity: 'success',
          titleAr: 'اكتملت حلقة السداد التلقائي ✅',
          titleEn: 'Auto-Repayment Loop Completed ✅',
          bodyAr: 'تم استرداد التمويل للبنك وتوثيق العملية ببصمة SHA-256.',
          bodyEn: 'Facility swept back to bank and sealed with SHA-256 hash.',
          targetTab: 'zone-governance',
        },
        nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
      };
    }

    // If liquidity is already resolved and an invoice lacks expected settlement date, prompt for it cleanly
    if (analysis.missingSettlementInvoices.length > 0) {
      const target = analysis.missingSettlementInvoices[0];
      return {
        reply: isAr
          ? `وضع السيولة الحالي مستقر (${analysis.summaryAr}).\nلتنشيط التنبؤ التلقائي بالكامل، بقيت فاتورة **${target.counterpartyNameAr}** (\u2066${formatOmr(target.amountOmr)}\u2069) بدون تاريخ توقع سداد. متى تتوقع تحصيلها؟ (مثلاً: "بعد 5 أيام")`
          : `Current liquidity is covered (${analysis.summaryEn}).\nTo complete your forecast chart, **${target.counterpartyNameEn}** (${formatOmr(target.amountOmr)}) has no expected settlement date yet. When do you expect payment? (e.g. "in 5 days")`,
        nextOnboardingStep: 'IDLE',
        pendingSlot: {
          intent: 'set_settlement_date',
          targetItemId: target.id,
          partialName: target.counterpartyNameAr,
          awaitingField: 'date',
        },
        nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
        suggestions: isAr ? ['بعد 5 أيام', 'الأسبوع القادم'] : ['In 5 days', 'Next week'],
      };
    }
  }

  // 8C. Expected Settlement Date Management ("حدد تاريخ توقع سداد ..." / "توقع السداد")
  if (
    view === 'workspace' &&
    activeWs &&
    /توقع\s*سداد|تاريخ\s*السداد|تاريخ\s*توقع|متى\s*يسدد|موعد\s*تحصيل|expected\s*settlement|settlement\s*date/i.test(
      lower
    )
  ) {
    const unpaidReceivables = activeWs.items.filter(
      (i) => i.type === 'RECEIVABLE' && i.status !== 'PAID'
    );
    if (unpaidReceivables.length === 0) {
      return {
        reply: isAr
          ? 'لا توجد فواتير عملاء مفتوحة حالياً لتحديد تاريخ توقع سداد لها. يمكنك كتابة "أضف فاتورة عميل" وسأطلب منك قيمتها وتاريخ السداد المتوقع.'
          : 'There are currently no open client invoices to schedule. Write "Add client invoice" and I will capture the amount and expected settlement date.',
        nextOnboardingStep: 'IDLE',
        suggestions: isAr ? ['أضف فاتورة عميل'] : ['Add client invoice'],
      };
    }

    const parsedDate = parseExpectedDateFromMessage(msg);
    const matchedByClient = unpaidReceivables.find(
      (r) =>
        lower.includes(r.id.toLowerCase()) ||
        r.counterpartyNameAr
          .toLowerCase()
          .split(/\s+/)
          .some((w) => w.length >= 3 && !['شركة', 'مجموعة', 'مؤسسة'].includes(w) && lower.includes(w)) ||
        r.counterpartyNameEn
          .toLowerCase()
          .split(/\s+/)
          .some((w) => w.length >= 3 && lower.includes(w))
    );
    const unscheduled = unpaidReceivables.filter((r) => !r.expectedSettlementDate);
    const targetInvoice =
      matchedByClient || (unscheduled.length === 1 ? unscheduled[0] : unpaidReceivables.length === 1 ? unpaidReceivables[0] : null);

    if (parsedDate && targetInvoice) {
      const settlementUpdate = {
        itemId: targetInvoice.id,
        clientName: targetInvoice.counterpartyNameAr,
        expectedSettlementDate: parsedDate.expectedSettlementDate,
        expectedDaysFromNow: parsedDate.expectedDaysFromNow,
      };
      const updatedWs = applyCompanyRecordPatchToWorkspace(activeWs, {
        updateReceivableSettlement: settlementUpdate,
      });
      const analysis = analyzeWorkspaceNextSteps(updatedWs, locale);

      return {
        reply: isAr
          ? `تم تحديد تاريخ توقع السداد لفاتورة **${targetInvoice.counterpartyNameAr}** (\u2066${formatOmr(targetInvoice.amountOmr)}\u2069) ليصبح **${settlementUpdate.expectedSettlementDate}** (+${settlementUpdate.expectedDaysFromNow} يوم) وتحديث الرسم البياني للسيولة تلقائياً!\n${analysis.summaryAr}`
          : `Set expected settlement date for **${targetInvoice.counterpartyNameEn}** (${formatOmr(targetInvoice.amountOmr)}) to **${settlementUpdate.expectedSettlementDate}** (Day +${settlementUpdate.expectedDaysFromNow}) and updated your liquidity chart!\n${analysis.summaryEn}`,
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_2_DATA_ENTRY',
        autoExecute: true,
        actionType: 'UPDATE_EXPECTED_SETTLEMENT',
        action: {
          type: 'update_expected_settlement',
          labelAr: 'تحديث تاريخ توقع السداد على اللوحة',
          labelEn: 'Update Expected Settlement on Dashboard',
          descAr: `${targetInvoice.counterpartyNameAr} → ${settlementUpdate.expectedSettlementDate}`,
          descEn: `${targetInvoice.counterpartyNameEn} → ${settlementUpdate.expectedSettlementDate}`,
          targetView: 'workspace',
          targetElementId: 'liquidity-charts-panel',
          spotlightHintAr: 'انظر إلى الرسم البياني: تم إدراج توقع السداد في منحنى السيولة!',
          spotlightHintEn: 'Look at the chart: expected inflow is now plotted on the trajectory!',
          settlementUpdate,
        },
        proactiveAlert: {
          severity: analysis.urgentAlert ? 'warning' : 'success',
          titleAr: 'تمت جدولة توقع سداد الفاتورة 📅',
          titleEn: 'Invoice Expected Settlement Scheduled 📅',
          bodyAr: `${targetInvoice.counterpartyNameAr} — متوقع بعد ${settlementUpdate.expectedDaysFromNow} أيام.`,
          bodyEn: `${targetInvoice.counterpartyNameEn} — expected in ${settlementUpdate.expectedDaysFromNow} days.`,
          targetTab: 'zone-agent',
        },
        nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
        suggestions: isAr
          ? ['حلل وضعي المالي واقترح الخطوة القادمة', 'نفّذ الأنسب تلقائياً']
          : ['Analyze finances & suggest next steps', 'Auto-execute best step'],
      };
    }

    if (targetInvoice && !parsedDate) {
      return {
        reply: isAr
          ? `متى تتوقع سداد العميل لفاتورة **${targetInvoice.counterpartyNameAr}** (\u2066${formatOmr(targetInvoice.amountOmr)}\u2069)؟ اكتب المدة أو التاريخ مثل "بعد 5 أيام" أو "2026-12-08":`
          : `When do you expect payment for **${targetInvoice.counterpartyNameEn}** (${formatOmr(targetInvoice.amountOmr)})? Enter e.g. "in 5 days" or "2026-12-08":`,
        nextOnboardingStep: 'IDLE',
        pendingSlot: {
          intent: 'set_settlement_date',
          targetItemId: targetInvoice.id,
          partialName: targetInvoice.counterpartyNameAr,
          awaitingField: 'date',
        },
        suggestions: isAr
          ? ['بعد 3 أيام', 'بعد 5 أيام', 'الأسبوع القادم']
          : ['In 3 days', 'In 5 days', 'Next week'],
      };
    }

    return {
      reply: isAr
        ? 'أي فاتورة عميل تريد تحديد تاريخ توقع السداد لها؟ اختر الفاتورة وسأطلب منك التاريخ المتوقع وأحدث الرسم البياني مباشرة:'
        : 'Which open client invoice would you like to set an expected settlement date for?',
      nextOnboardingStep: 'IDLE',
      pendingSlot: {
        intent: 'set_settlement_date',
        partialExpectedDate: parsedDate?.expectedSettlementDate,
        partialExpectedDaysFromNow: parsedDate?.expectedDaysFromNow,
        awaitingField: 'target_invoice',
      },
      suggestions: unpaidReceivables.map((r, i) =>
        isAr
          ? `${i + 1}. ${r.counterpartyNameAr} (${formatOmr(r.amountOmr)})`
          : `${i + 1}. ${r.counterpartyNameEn} (${formatOmr(r.amountOmr)})`
      ),
    };
  }

  // 8D. Proactive Financial Stats Diagnosis & Next Steps Advisor
  if (
    view === 'workspace' &&
    activeWs &&
    /حلل|تحليل|اقترح|توصية|ماذا\s*أفعل|ما\s*الخطوة|الخطوات\s*القادم|وضعي\s*المالي|رسم\s*بياني|رسوم\s*بيانية|analyze|what\s*next|next\s*step|recommend|liquidity\s*chart|status/i.test(
      lower
    )
  ) {
    const analysis = analyzeWorkspaceNextSteps(activeWs, locale);
    const best = analysis.bestAutonomousAction;

    const actions: CopilotAction[] = [];
    if (best?.kind === 'approve_rescue_bundle') {
      const proposal =
        activeWs.proposal || buildAgentProposal(activeWs.company, activeWs.guardrails, activeWs.items);
      actions.push({
        type: 'approve_rescue_bundle',
        serviceCardKey: 'approve_bundle',
        labelAr: 'تنفيذ حزمة الإنقاذ الموحدة تلقائياً',
        labelEn: 'Execute Unified Rescue Bundle Autonomously',
        descAr: `روابط NBO Pay + تأجيل موردين (${formatOmr(proposal.rescheduledReliefOmr)}) + جسر ${formatOmr(proposal.recommendedLoanOmr)}.`,
        descEn: `NBO Pay links + supplier shift (${formatOmr(proposal.rescheduledReliefOmr)}) + ${formatOmr(proposal.recommendedLoanOmr)} bridge.`,
        buttonLabelAr: 'نفّذ الآن نيابة عني',
        buttonLabelEn: 'Execute Now on My Behalf',
        executedLabelAr: 'تم التنفيذ ✅',
        executedLabelEn: 'Executed ✅',
        targetView: 'workspace',
        targetElementId: 'unified-rescue-bundle-card',
      });
    } else if (best?.kind === 'approve_bank_officer') {
      actions.push(...buildStage4OversightActions(activeWs, locale));
    }

    return {
      reply: isAr
        ? `📊 **تحليل السيولة الذكي لـ ${activeWs.company.nameAr}:**\n${analysis.summaryAr}\n\nبناءً على الإحصاءات الحالية، هذه هي خطواتك القادمة المقترحة (ويمكنني تنفيذ الخطوة الأهم فوراً إذا كتبت "نفّذ الأنسب تلقائياً"):`
        : `📊 **Smart Liquidity Diagnosis for ${activeWs.company.nameEn}:**\n${analysis.summaryEn}\n\nBased on live metrics, here are your prioritized next steps (or say "Auto-execute best step"):`,
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_3_SERVICES',
      nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
      proactiveAlert: analysis.urgentAlert ?? undefined,
      actions: actions.length > 0 ? actions : undefined,
      action: {
        type: 'spotlight',
        labelAr: 'استعراض الرسوم البيانية للسيولة',
        labelEn: 'Inspect Liquidity Trajectory Charts',
        descAr: 'الانتقال إلى لوحة المنحنيات الزمنية للرصيد وتوقع السداد',
        descEn: 'Jump to the 15-day trajectory & cashflow chart',
        targetView: 'workspace',
        targetElementId: 'liquidity-charts-panel',
        spotlightHintAr: 'هنا يظهر الفارق بين الرصيد الأساسي وتوقع السداد وخطة الإنقاذ.',
        spotlightHintEn: 'Compare baseline cashflow, expected settlements, and rescue plan here.',
      },
      suggestions: isAr
        ? [
            'نفّذ الأنسب تلقائياً',
            ...(analysis.missingSettlementInvoices.length > 0
              ? ['تحديد تاريخ توقع السداد']
              : ['أضف فاتورة عميل']),
            'احسب تغطية التمويل بالريال العماني',
          ]
        : [
            'Auto-execute best step',
            ...(analysis.missingSettlementInvoices.length > 0
              ? ['Set expected settlement date']
              : ['Add client invoice']),
            'Calculate OMR credit coverage',
          ],
    };
  }

  // 9. Smart Invoice Upload / Add Obligation Prompt (when no amount specified)
  if (/فاتور|رفع|إضاف|التزام|pdf|invoice|upload|add|expense/i.test(lower)) {
    const asksHowOrWhere = /كيف|أين|وين|زر|pdf|upload|where|how/i.test(lower);
    if (view === 'workspace' && activeWs && !asksHowOrWhere) {
      const isObligation = /التزام|إيجار|ايجار|مورد|مصروف|رواتب|rent|expense|supplier|obligation|payroll/i.test(
        lower
      );
      return {
        reply: isAr
          ? isObligation
            ? 'بكل سرور! كم مبلغ الالتزام المالي الجديد بالريال العُماني (مثلاً: 500 ريال إيجار شهري)؟ وسأدرجه وأعيد فحص السيولة فوراً.'
            : 'بكل سرور! كم قيمة فاتورة العميل الجديدة بالريال العُماني (مثلاً: 2,000 ريال)؟ وبعدها سأسألك عن تاريخ توقع السداد لإضافتها للرسم البياني.'
          : isObligation
          ? 'Sure! What is the OMR amount for this new obligation (e.g. 500 OMR)?'
          : 'Sure! What is the OMR amount of the new client invoice (e.g. 2,000 OMR)? Next I will ask for the expected settlement date.',
        nextOnboardingStep: 'IDLE',
        nextStage: 'STAGE_2_DATA_ENTRY',
        pendingSlot: {
          intent: isObligation ? 'add_obligation' : 'add_invoice',
          partialType: isObligation ? 'FIXED_EXPENSE' : 'RECEIVABLE',
          awaitingField: 'amount',
        },
        suggestions: isAr
          ? isObligation
            ? ['500 ريال', '1,000 ريال']
            : ['1,500 ريال', '2,500 ريال']
          : isObligation
          ? ['500 OMR', '1,000 OMR']
          : ['1,500 OMR', '2,500 OMR'],
      };
    }

    return {
      reply: isAr
        ? 'لا تحتاج لفتح نماذج معقدة! اكتب لي مباشرة مثلاً: "أضف فاتورة عميل بقيمة 2,000 ريال" أو "أضف إيجار شهري ثابت 500 ريال" وسأدرجها فوراً في لوحتك، أو افتح زر الإضافة السريعة.'
        : 'No complex forms needed! Tell me directly e.g. "Add client invoice 2,000 OMR" or "Add fixed rent 500 OMR" and I will insert it immediately into your dashboard.',
      nextOnboardingStep: 'IDLE',
      nextStage: 'STAGE_2_DATA_ENTRY',
      action: {
        type: 'spotlight',
        labelAr: 'توجيه إلى زر الإضافة الذكية',
        labelEn: 'Spotlight Smart Add Button',
        descAr: 'تسليط الضوء على زر رفع الفواتير وإضافة الالتزامات',
        descEn: 'Highlight the Smart Invoice & Obligation trigger in the top bar',
        targetView: 'workspace',
        targetElementId: 'smart-input-trigger-anchor',
        spotlightHintAr: 'أو اكتب لي الفاتورة في المحادثة لإدراجها فوراً!',
        spotlightHintEn: 'Or type the invoice in chat to insert it immediately!',
      },
      suggestions: isAr
        ? ['أضف فاتورة عميل بقيمة 2,000 ريال', 'أضف إيجار شهري ثابت 500 ريال']
        : ['Add client invoice 2,000 OMR', 'Add fixed monthly rent 500 OMR'],
    };
  }

  // 10. Governance / Guardrails / SHA-256 Audit
  if (/حوكمة|ضوابط|سقف|تدقيق|أمان|sha|guardrail|audit|security/i.test(lower)) {
    return {
      reply: isAr
        ? 'تضمن هندسة Seola AI فصل الرياضيات الحتمية (0.000 OMR) عن الذكاء التوليدي، مع سقف قرض آلي مبرمج وسجل تدقيق SHA-256 غير قابل للتغيير. فتحت لك قسم الحوكمة الآن.'
        : 'Seola AI strictly separates deterministic DECIMAL(15,3) arithmetic from generative AI, enforcing hard loan caps and an immutable SHA-256 audit ledger. Opening Governance now.',
      nextOnboardingStep: 'IDLE',
      autoExecute: true,
      action: {
        type: 'open_governance',
        labelAr: 'فتح قسم الحوكمة وسجل SHA-256',
        labelEn: 'Open Governance & SHA-256 Log',
        descAr: 'الانتقال إلى ضوابط الأمان وتصدير تقرير البنك المركزي CSV',
        descEn: 'Jump to programmable guardrails & CBO CSV audit export',
        targetView: 'workspace',
        targetElementId: 'zone-governance',
        spotlightHintAr: 'هنا سجل التدقيق المشفر SHA-256 وضوابط الأمان القابلة للتعديل.',
        spotlightHintEn: 'Here is the immutable SHA-256 audit ledger and policy guardrails.',
      },
    };
  }

  // Default Smart Stats-Aware Advisor Guidance
  if (view === 'workspace' && activeWs) {
    const analysis = analyzeWorkspaceNextSteps(activeWs, locale);
    return {
      reply: isAr
        ? `بناءً على بياناتك الحالية (${analysis.summaryAr}):\nإليك أبرز ما أنصحك به الآن أو يمكنك أن تطلب مني "نفّذ الأنسب تلقائياً" لأتصرف نيابة عنك مباشرة:`
        : `Based on your live figures (${analysis.summaryEn}):\nHere is what I recommend next — or simply ask me to "Auto-execute best step":`,
      nextOnboardingStep: 'IDLE',
      nextSteps: isAr ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn,
      suggestions: isAr
        ? [
            'نفّذ الأنسب تلقائياً',
            'تحديد تاريخ توقع السداد',
            'أضف فاتورة عميل',
            'احسب تغطية التمويل بالريال العماني',
          ]
        : [
            'Auto-execute best step',
            'Set expected settlement date',
            'Add client invoice',
            'Calculate OMR credit coverage',
          ],
    };
  }

  return {
    reply: isAr
      ? 'مرحباً بك في Seola AI لبنك عمان الوطني ومُزن! يمكنني تسجيل دخولك الفوري برقم السجل التجاري (CR) خلال ثوانٍ ومرافقتك خطوة بخطوة.'
      : 'Welcome to Seola AI for NBO & Muzn! I can onboard your establishment via Omani CR in seconds and guide you end-to-end.',
    nextOnboardingStep: 'IDLE',
    suggestions: isAr
      ? [
          'دخول فوري CR 1482910',
          'تسجيل منشأة جديدة',
          'دخول موظف NBO',
        ]
      : [
          'Instant Login CR 1482910',
          'Register New SME',
          'NBO Officer Sign-In',
        ],
  };
}
