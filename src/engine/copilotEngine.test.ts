import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialWorkspaces } from '../data/seedData';
import {
  analyzeWorkspaceNextSteps,
  buildDeterministicCopilotReply,
  calculateCreditCoverage,
  parseConversationalCashflowCommand,
  parseExpectedDateFromMessage,
} from './copilotEngine';

test('OMR Credit Coverage Calculator classifies >=150% as OPTIMAL, 100-149% as ACCEPTABLE, and <100% as INSUFFICIENT', () => {
  const optimal = calculateCreditCoverage(6000, 1500);
  assert.equal(optimal.coverageRatioPct, 400.0);
  assert.equal(optimal.tier, 'OPTIMAL');

  const acceptable = calculateCreditCoverage(1800, 1500);
  assert.equal(acceptable.coverageRatioPct, 120.0);
  assert.equal(acceptable.tier, 'ACCEPTABLE');

  const insufficient = calculateCreditCoverage(1000, 1500);
  assert.equal(insufficient.coverageRatioPct, 66.7);
  assert.equal(insufficient.tier, 'INSUFFICIENT');
});

test('Conversational CR Onboarding extracts seeded NBO profile and advances to CONFIRM_EXTRACTION -> navigate action', () => {
  const workspaces = createInitialWorkspaces();

  const step1 = buildDeterministicCopilotReply(
    {
      message: 'أريد تسجيل الدخول الآن',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step1.nextOnboardingStep, 'AWAITING_CR');

  const step2 = buildDeterministicCopilotReply(
    {
      message: '1482910',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'AWAITING_CR',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step2.nextOnboardingStep, 'CONFIRM_EXTRACTION');
  assert.equal(step2.pendingCr, '1482910');
  assert.equal(step2.action?.type, 'navigate');
  assert.equal(step2.action?.autoLoginCr, '1482910');

  const step3 = buildDeterministicCopilotReply(
    {
      message: 'نعم تأكيد والدخول',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'CONFIRM_EXTRACTION',
        pendingCr: '1482910',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step3.nextOnboardingStep, 'IDLE');
  assert.equal(step3.action?.type, 'navigate');
  assert.equal(step3.action?.targetView, 'workspace');
});

test('Workspace queries open In-Chat Calculator or trigger DOM Spotlight IDs', () => {
  const workspaces = createInitialWorkspaces();

  const calcResp = buildDeterministicCopilotReply(
    {
      message: 'احسب تغطية التمويل بالريال العماني',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(calcResp.showCalculator, true);

  const spotlightResp = buildDeterministicCopilotReply(
    {
      message: 'كيف أعتمد القرض في بوابة البنك؟',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'bank_officer',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(spotlightResp.action?.type, 'spotlight');
  assert.equal(spotlightResp.action?.targetElementId, 'zone-oversight');
});

test('Stage 2 Conversational Data Entry parses Arabic invoices and fixed rent into live cashflow mutations', () => {
  const workspaces = createInitialWorkspaces();

  const parsedInvoice = parseConversationalCashflowCommand('أضف فاتورة عميل بقيمة 2,000 ريال', 'ar');
  assert.ok(parsedInvoice);
  assert.equal(parsedInvoice.type, 'RECEIVABLE');
  assert.equal(parsedInvoice.amountOmr, 2000);

  const parsedRent = parseConversationalCashflowCommand('أضف إيجار شهري ثابت 500 ريال', 'ar');
  assert.ok(parsedRent);
  assert.equal(parsedRent.type, 'FIXED_EXPENSE');
  assert.equal(parsedRent.amountOmr, 500);

  const reply = buildDeterministicCopilotReply(
    {
      message: 'أضف إيجار شهري ثابت 500 ريال',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );

  assert.equal(reply.autoExecute, true);
  assert.equal(reply.action?.type, 'add_cashflow_item');
  assert.equal(reply.action?.cashflowItem?.amountOmr, 500);
  assert.equal(reply.summaryCard?.upcomingOutflows15dOmr, 5500);
  assert.equal(reply.summaryCard?.rawDeficitOmr, 3500);
});

test('Stage 3 Banking Services & Stage 4 Dual Approval / Auto-Repayment commands produce executable actions', () => {
  const workspaces = createInitialWorkspaces();

  const stage3 = buildDeterministicCopilotReply(
    {
      message: 'نفّذ خطة إنقاذ السيولة الآن',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(stage3.nextStage, 'STAGE_3_SERVICES');
  assert.equal(stage3.actions?.length, 3);
  assert.equal(stage3.actions?.[0].type, 'send_nbo_links');
  assert.equal(stage3.actions?.[1].type, 'reschedule_suppliers');
  assert.equal(stage3.actions?.[2].type, 'stage_bridge_loan');

  const ownerApprove = buildDeterministicCopilotReply(
    {
      message: 'موافقة صاحب الشركة',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(ownerApprove.autoExecute, true);
  assert.equal(ownerApprove.action?.type, 'approve_owner');

  const autoRepay = buildDeterministicCopilotReply(
    {
      message: 'محاكاة سداد العميل التلقائي',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(autoRepay.autoExecute, true);
  assert.equal(autoRepay.action?.type, 'simulate_repayment');
});

test('Sequential 7-step Copilot flow progresses CR -> Payroll -> Fixed -> Suppliers -> Receivables -> Verification -> Monitoring -> Master Approve', () => {
  const workspaces = createInitialWorkspaces();

  const step1 = buildDeterministicCopilotReply(
    {
      message: 'دخول فوري CR 1482910',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step1.nextSequentialStep, 'STEP_2_PAYROLL');
  assert.equal(step1.action?.autoLoginCr, '1482910');

  const step2 = buildDeterministicCopilotReply(
    {
      message: '14 موظف • 4,000 OMR • يوم 28',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_2_PAYROLL',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step2.nextSequentialStep, 'STEP_3_FIXED');
  assert.equal(step2.action?.type, 'update_profile_module');
  assert.equal(step2.extractedData?.employeeCount, 14);
  assert.equal(step2.extractedData?.monthlyPayrollOMR, 4000);

  const step3 = buildDeterministicCopilotReply(
    {
      message: 'إيجار 1,000 + تشغيل 500 = 1,500 OMR',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_3_FIXED',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step3.nextSequentialStep, 'STEP_4_SUPPLIERS');
  assert.equal(step3.extractedData?.monthlyRentOMR, 1000);
  assert.equal(step3.extractedData?.utilitiesAndFixedOMR, 500);

  const step4 = buildDeterministicCopilotReply(
    {
      message: 'إضافة مورد مرن بقيمة 1,000 OMR',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_4_SUPPLIERS',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step4.nextSequentialStep, 'STEP_5_RECEIVABLES');
  assert.equal(step4.extractedData?.addSupplier?.amountOMR, 1000);
  assert.equal(step4.extractedData?.addSupplier?.isFlexible, true);

  const step5 = buildDeterministicCopilotReply(
    {
      message: 'الفواتير الحالية محدثة (6,000 OMR)',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_5_RECEIVABLES',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step5.nextSequentialStep, 'STEP_6_VERIFICATION');
  assert.ok(step5.verificationCard);
  assert.equal(step5.verificationCard.crNumber, '1482910');
  assert.equal(step5.actions?.[0].type, 'verify_profile');

  const step6 = buildDeterministicCopilotReply(
    {
      message: 'تأكيد وتفعيل المراقبة الذاتية ✅',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_6_VERIFICATION',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step6.nextSequentialStep, 'STEP_7_MONITORING');
  assert.equal(step6.action?.type, 'verify_profile');
  assert.equal(step6.actions?.[0].type, 'approve_rescue_bundle');

  const masterApprove = buildDeterministicCopilotReply(
    {
      message: 'موافق',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_7_MONITORING',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(masterApprove.autoExecute, true);
  assert.equal(masterApprove.action?.type, 'approve_rescue_bundle');
  assert.equal(masterApprove.actionType, 'APPROVE_RESCUE_BUNDLE');

  const monthlyCheckIn = buildDeterministicCopilotReply(
    {
      message: 'مراجعة شهرية',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_7_MONITORING',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(monthlyCheckIn.actionType, 'MONTHLY_CHECK_IN');
  assert.ok(monthlyCheckIn.reply.includes('المراجعة الشهرية'));

  const monthlyPayrollUpdate = buildDeterministicCopilotReply(
    {
      message: 'تحديث الرواتب إلى 4,000 ريال',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_7_MONITORING',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(monthlyPayrollUpdate.autoExecute, true);
  assert.equal(monthlyPayrollUpdate.action?.type, 'update_profile_module');
  assert.equal(monthlyPayrollUpdate.extractedData?.monthlyPayrollOMR, 4000);
});

test('Two-Path Entry supports Switch Path, zero-pre-fill New Customer onboarding, and Instant Live Demo Mode', () => {
  const workspaces = createInitialWorkspaces();

  const resetResp = buildDeterministicCopilotReply(
    {
      message: 'تبديل المسار',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.ok(resetResp.reply.includes('أهلاً بك في Seola AI'));
  assert.equal(resetResp.choiceCards?.length, 2);
  assert.equal(resetResp.choiceCards?.[0].id, 'new_customer');
  assert.equal(resetResp.choiceCards?.[1].id, 'live_demo');

  const demoResp = buildDeterministicCopilotReply(
    {
      message: 'تجربة الديمو الكاملة (استعراض آلية الوكيل)',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(demoResp.actionType, 'LIVE_DEMO_MODE');
  assert.equal(demoResp.autoExecute, true);
  assert.equal(demoResp.action?.autoLoginCr, '1482910');
  assert.equal(demoResp.action?.autoLoginMode, 'dual');
  assert.equal(demoResp.nextSequentialStep, 'STEP_7_MONITORING');

  // Path 1: Brand-new customer onboarding from zero (no Salem numbers)
  const ncStart = buildDeterministicCopilotReply(
    {
      message: 'أنا عميل جديد (تسجيل منشأتي من الصفر)',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(ncStart.nextNewCustomerSubStep, 'NC_STEP_1_NAME_CR');
  assert.deepEqual(ncStart.newCustomerDraft, {});

  const nc1 = buildDeterministicCopilotReply(
    {
      message: 'شركة المدار الذهبي للتجارة • CR 4455667',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        newCustomerSubStep: ncStart.nextNewCustomerSubStep,
        newCustomerDraft: ncStart.newCustomerDraft,
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(nc1.nextNewCustomerSubStep, 'NC_STEP_2_BALANCE_MODE');
  assert.equal(nc1.newCustomerDraft?.crNumber, '4455667');
  assert.equal(nc1.newCustomerDraft?.companyName, 'شركة المدار الذهبي للتجارة');

  const nc2 = buildDeterministicCopilotReply(
    {
      message: 'رصيد 1,800 OMR • مُزن الإسلامي',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        newCustomerSubStep: nc1.nextNewCustomerSubStep,
        newCustomerDraft: nc1.newCustomerDraft,
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(nc2.nextNewCustomerSubStep, 'NC_STEP_3_PAYROLL');
  assert.equal(nc2.newCustomerDraft?.nboBalanceOMR, 1800);
  assert.equal(nc2.newCustomerDraft?.bankingMode, 'MUZN_ISLAMIC');

  const nc3 = buildDeterministicCopilotReply(
    {
      message: '8 موظفين • 2,400 OMR • يوم 28',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        newCustomerSubStep: nc2.nextNewCustomerSubStep,
        newCustomerDraft: nc2.newCustomerDraft,
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(nc3.nextNewCustomerSubStep, 'NC_STEP_4_FIXED_SUPPLIERS');
  assert.equal(nc3.newCustomerDraft?.employeeCount, 8);
  assert.equal(nc3.newCustomerDraft?.monthlyPayrollOMR, 2400);

  const nc4 = buildDeterministicCopilotReply(
    {
      message: 'إيجار 600 OMR • مورد مرن 1,200 OMR',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        newCustomerSubStep: nc3.nextNewCustomerSubStep,
        newCustomerDraft: nc3.newCustomerDraft,
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(nc4.nextNewCustomerSubStep, 'NC_STEP_5_RECEIVABLES');
  assert.equal(nc4.newCustomerDraft?.monthlyRentOMR, 600);
  assert.equal(nc4.newCustomerDraft?.variablePayables?.[0]?.amountOMR, 1200);

  const nc5 = buildDeterministicCopilotReply(
    {
      message: 'فاتورة عميل متأخرة بقيمة 4,500 OMR',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        newCustomerSubStep: nc4.nextNewCustomerSubStep,
        newCustomerDraft: nc4.newCustomerDraft,
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(nc5.nextNewCustomerSubStep, 'NC_STEP_6_VERIFICATION');
  assert.equal(nc5.verificationCard?.crNumber, '4455667');
  assert.equal(nc5.verificationCard?.nboBalanceOMR, 1800);
  assert.equal(nc5.verificationCard?.monthlyPayrollOMR, 2400);
  assert.equal(nc5.verificationCard?.rawDeficitOMR, 2400);
  assert.equal(nc5.actions?.[0]?.autoRegisterCompany?.isNewCustomerScratch, true);
  assert.equal(nc5.actions?.[0]?.autoRegisterCompany?.openingBalanceOmr, 1800);
});

test('Expected date parser & conversational command accurately preserve OMR amount alongside expected settlement date', () => {
  const rel = parseExpectedDateFromMessage('تسدد بعد 5 أيام');
  assert.ok(rel);
  assert.equal(rel.expectedDaysFromNow, 5);

  const iso = parseExpectedDateFromMessage('2026-12-15');
  assert.ok(iso);
  assert.equal(iso.expectedSettlementDate, '2026-12-15');

  const combined = parseConversationalCashflowCommand('أضف فاتورة عميل بقيمة 2,000 ريال بعد 5 أيام', 'ar');
  assert.ok(combined);
  assert.equal(combined.type, 'RECEIVABLE');
  assert.equal(combined.amountOmr, 2000);
  assert.equal(combined.expectedDaysFromNow, 5);
});

test('analyzeWorkspaceNextSteps detects unscheduled INV-SC-103 and recommends Rescue Bundle + settlement date', () => {
  const workspaces = createInitialWorkspaces();
  const analysis = analyzeWorkspaceNextSteps(workspaces['salem-contracting'], 'ar');

  assert.equal(analysis.missingSettlementInvoices.length, 1);
  assert.equal(analysis.missingSettlementInvoices[0].id, 'INV-SC-103');
  assert.equal(analysis.bestAutonomousAction?.kind, 'approve_rescue_bundle');
  assert.ok(analysis.recommendedNextStepsAr.some((s) => s.includes('حزمة الإنقاذ')));
  assert.ok(analysis.recommendedNextStepsAr.some((s) => s.includes('تاريخ توقع السداد')));
  assert.ok(analysis.urgentAlert);
});

test('Multi-turn slot filling collects missing invoice amount -> expected settlement date and triggers proactiveAlert', () => {
  const workspaces = createInitialWorkspaces();

  const turn1 = buildDeterministicCopilotReply(
    {
      message: 'أضف فاتورة عميل',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_7_MONITORING',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(turn1.pendingSlot?.intent, 'add_invoice');
  assert.equal(turn1.pendingSlot?.awaitingField, 'amount');

  const turn2 = buildDeterministicCopilotReply(
    {
      message: '1,200 ريال',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_7_MONITORING',
        pendingSlot: turn1.pendingSlot,
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(turn2.pendingSlot?.intent, 'add_invoice');
  assert.equal(turn2.pendingSlot?.awaitingField, 'date');
  assert.equal(turn2.pendingSlot?.partialAmountOmr, 1200);

  const turn3 = buildDeterministicCopilotReply(
    {
      message: 'بعد 4 أيام',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_7_MONITORING',
        pendingSlot: turn2.pendingSlot,
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(turn3.pendingSlot, undefined);
  assert.equal(turn3.autoExecute, true);
  assert.equal(turn3.action?.type, 'add_cashflow_item');
  assert.equal(turn3.action?.cashflowItem?.amountOmr, 1200);
  assert.equal(turn3.action?.cashflowItem?.expectedDaysFromNow, 4);
  assert.ok(turn3.proactiveAlert);
});

test('Expected settlement update command & autonomous delegation act on live stats and emit proactiveAlert', () => {
  const workspaces = createInitialWorkspaces();

  const updateResp = buildDeterministicCopilotReply(
    {
      message: 'حدد تاريخ توقع سداد الباطنة بعد 5 أيام',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_7_MONITORING',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(updateResp.autoExecute, true);
  assert.equal(updateResp.action?.type, 'update_expected_settlement');
  assert.equal(updateResp.action?.settlementUpdate?.itemId, 'INV-SC-103');
  assert.equal(updateResp.action?.settlementUpdate?.expectedDaysFromNow, 5);
  assert.ok(updateResp.proactiveAlert);

  const autoExec = buildDeterministicCopilotReply(
    {
      message: 'نفّذ الأنسب تلقائياً',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        sequentialStep: 'STEP_7_MONITORING',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(autoExec.autoExecute, true);
  assert.equal(autoExec.action?.type, 'approve_rescue_bundle');
  assert.ok(autoExec.proactiveAlert);
  assert.ok((autoExec.nextSteps?.length ?? 0) >= 1);
});



