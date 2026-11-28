import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Landmark,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Target,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AppView,
  AuthSession,
  CashflowItem,
  CompanyRecordPatch,
  CompanyWorkspaceState,
  CopilotAction,
  CopilotChatResponse,
  CopilotMessage,
  CopilotOnboardingStep,
  CopilotPendingSlot,
  CopilotPersona,
  CopilotStage,
  Locale,
  NewCustomerOnboardingDraft,
  NewCustomerSubStep,
  ProactiveAlertPayload,
  SequentialOnboardingStep,
} from '../../types/seola';
import { computeLiquidityForecast, formatOmr } from '../../engine/seolaMath';
import { buildCompanyRecordFromWorkspace } from '../../engine/companyRecordSync';
import { INITIAL_ENTRY_CHOICE_CARDS } from '../../engine/copilotEngine';
import { playChime } from './playChime';
import { InChatCoverageCalculator } from './InChatCoverageCalculator';

interface SeolaCopilotProps {
  locale: Locale;
  view: AppView;
  session: AuthSession | null;
  activeWorkspace?: CompanyWorkspaceState;
  externalPathRequest?: { path: 'new_customer' | 'live_demo'; nonce: number } | null;
  onExecuteAction: (action: CopilotAction) => Promise<void>;
  onAddCashflowItem?: (item: Omit<CashflowItem, 'id'>) => Promise<void>;
  onUpdateCompanyRecord?: (patch: CompanyRecordPatch) => Promise<void>;
  onApproveBundle?: () => Promise<void>;
  onExecuteAgentAction?: (
    kind: 'run_auto_resolve' | 'send_nbo_links' | 'reschedule_suppliers' | 'stage_bridge_loan'
  ) => Promise<void>;
  onApproveRole?: (role: 'owner' | 'bank_officer') => Promise<void>;
  onSimulateRepayment?: () => Promise<void>;
  onSwitchFinancingMode?: (islamicMuznMode: boolean) => Promise<void>;
  onOpenGovernance?: () => void;
  onTriggerProactiveAlert?: (alert: ProactiveAlertPayload) => void;
  onTriggerSpotlight: (elementId: string, hint: string) => void;
}

interface QuickActionChip {
  id: string;
  label: string;
  prompt: string;
  highlight?: boolean;
  tone: 'blue' | 'emerald';
}

export function SeolaCopilot({
  locale,
  view,
  session,
  activeWorkspace,
  externalPathRequest,
  onExecuteAction,
  onAddCashflowItem,
  onUpdateCompanyRecord,
  onApproveBundle,
  onExecuteAgentAction,
  onApproveRole,
  onSimulateRepayment,
  onSwitchFinancingMode,
  onOpenGovernance,
  onTriggerProactiveAlert,
  onTriggerSpotlight,
}: SeolaCopilotProps) {
  const isAr = locale === 'ar';

  const persona: CopilotPersona =
    view !== 'workspace'
      ? 'onboarding'
      : session?.role === 'BANK_OFFICER'
      ? 'bank_officer'
      : 'sme_owner';

  const activeRecord = activeWorkspace
    ? buildCompanyRecordFromWorkspace(activeWorkspace)
    : undefined;

  const hasDeficit = activeWorkspace
    ? computeLiquidityForecast(activeWorkspace.company, activeWorkspace.items, 15).rawDeficitOmr > 0
    : true;

  const isBundleApproved = Boolean(
    activeWorkspace?.bundleApprovedAt ||
      (activeWorkspace?.proposal && activeWorkspace.proposal.ownerStatus !== 'PENDING')
  );

  const [isOpen, setIsOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isFlyingSend, setIsFlyingSend] = useState(false);
  const [input, setInput] = useState('');
  const [onboardingStep, setOnboardingStep] = useState<CopilotOnboardingStep>('IDLE');
  const [newCustomerSubStep, setNewCustomerSubStep] = useState<NewCustomerSubStep | undefined>(
    undefined
  );
  const [newCustomerDraft, setNewCustomerDraft] = useState<NewCustomerOnboardingDraft | undefined>(
    undefined
  );
  const [sequentialStep, setSequentialStep] = useState<SequentialOnboardingStep>(
    view === 'workspace'
      ? activeRecord?.onboardingStep || 'STEP_2_PAYROLL'
      : 'STEP_1_CR'
  );
  const [stage, setStage] = useState<CopilotStage>(
    view === 'workspace' ? 'STAGE_2_DATA_ENTRY' : 'STAGE_1_ONBOARDING'
  );
  const [pendingCr, setPendingCr] = useState<string | undefined>(undefined);
  const [pendingSlot, setPendingSlot] = useState<CopilotPendingSlot | undefined>(undefined);
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [executedKeys, setExecutedKeys] = useState<Record<string, boolean>>({});

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const quickStripRef = useRef<HTMLDivElement>(null);
  const prevViewRef = useRef<AppView>(view);
  const prevLocaleRef = useRef<Locale>(locale);
  const lastExternalNonceRef = useRef<number>(0);
  const skipNextWorkspaceGreetingRef = useRef<boolean>(false);
  const isDraggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragScrollLeftRef = useRef(0);

  const buildStage2Greeting = (ws?: CompanyWorkspaceState): CopilotMessage => {
    const nowTime = new Date().toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const forecast = ws ? computeLiquidityForecast(ws.company, ws.items, 15) : null;
    const balanceStr = ws ? formatOmr(ws.company.currentBalanceOmr) : '2,000.000 OMR';
    const outflowsStr = forecast ? formatOmr(forecast.upcomingOutflows15dOmr) : '5,000.000 OMR';
    const nameStr = ws ? (isAr ? ws.company.nameAr : ws.company.nameEn) : 'شركة البناء الحديث';

    if (persona === 'bank_officer') {
      return {
        id: `welcome-${Date.now()}`,
        sender: 'assistant',
        stage: 'STAGE_4_OVERSIGHT',
        text: isAr
          ? `أهلاً بك في مساعد الائتمان (NBO / مُزن) لملف ${nameStr}. التغطية الحالية للفواتير 400.0% مع سداد تلقائي مضمون. هل تود تجهيز خدمات الإنقاذ أو اعتماد المذكرة مباشرة؟`
          : `Welcome to NBO / Muzn Credit Copilot for ${nameStr}. Verified invoice coverage is 400.0% with auto-sweep enabled. Ready to stage services or approve?`,
        timestamp: nowTime,
        suggestions: isAr
          ? ['نفّذ خطة إنقاذ السيولة الآن', 'اعتماد موظف بنك NBO', 'عرض سجل SHA-256']
          : ['Execute liquidity rescue services', 'Approve as NBO Bank Officer', 'View SHA-256 Audit Log'],
      };
    }

    const rec = ws ? buildCompanyRecordFromWorkspace(ws) : undefined;
    if (rec?.isVerified) {
      return {
        id: `welcome-s7-${Date.now()}`,
        sender: 'assistant',
        stage: 'STAGE_3_SERVICES',
        sequentialStep: 'STEP_7_MONITORING',
        text:
          forecast && forecast.rawDeficitOmr > 0
            ? isAr
              ? `🔔 المراقبة الذاتية نشطة لـ ${nameStr}:\nتم رصد عجز سيولة بقيمة \u2066${formatOmr(forecast.rawDeficitOmr)}\u2069 قبل استحقاق الرواتب، وجهّز الوكيل حزمة الإنقاذ الموحدة.\n\nاضغط "موافقة وتفويض الوكيل" أو اكتب "موافق" للتنفيذ التلقائي الفوري.`
              : `🔔 Continuous Monitoring active for ${nameStr}:\nDetected a ${formatOmr(forecast.rawDeficitOmr)} gap ahead of WPS payroll with your unified rescue bundle staged.\n\nReply "Approve" to execute all steps autonomously.`
            : isAr
            ? `مرحباً، حان موعد المراجعة الشهرية لـ ${nameStr} — سيولتك آمنة حالياً.`
            : `Monthly Check-In for ${nameStr} — liquidity is currently covered.`,
        timestamp: nowTime,
        suggestions: isAr
          ? ['موافق', 'مراجعة شهرية', 'عرض سجل SHA-256']
          : ['Approve', 'Monthly Review', 'View SHA-256 Audit Log'],
      };
    }

    return {
      id: `welcome-s2-${Date.now()}`,
      sender: 'assistant',
      stage: 'STAGE_2_DATA_ENTRY',
      sequentialStep: 'STEP_2_PAYROLL',
      text: isAr
        ? `تم ربط لوحة ${nameStr} بنجاح (الرصيد: \u2066${balanceStr}\u2069 · التزامات 15 يوم: \u2066${outflowsStr}\u2069).\n\nالخطوة 2/6 — الرواتب (WPS):\nكم عدد الموظفين لديكم وما إجمالي رواتبهم الشهرية (WPS) ويوم الصرف؟`
        : `Connected ${nameStr} (Balance: ${balanceStr} · 15d Obligations: ${outflowsStr}).\n\nStep 2/6 — Payroll (WPS):\nHow many employees do you have, what is your monthly WPS payroll (OMR), and the payday?`,
      timestamp: nowTime,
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
  };

  const buildWelcomeMessage = (currentPersona: CopilotPersona): CopilotMessage => {
    const nowTime = new Date().toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });

    if (currentPersona === 'onboarding') {
      return {
        id: `welcome-${Date.now()}`,
        sender: 'assistant',
        stage: 'STAGE_1_ONBOARDING',
        sequentialStep: 'STEP_1_CR',
        text: isAr
          ? 'أهلاً بك في Seola AI من بنك عُمان الوطني! كيف تود البدء اليوم؟'
          : 'Welcome to Seola AI by National Bank of Oman! How would you like to start today?',
        timestamp: nowTime,
        choiceCards: INITIAL_ENTRY_CHOICE_CARDS,
      };
    }

    return buildStage2Greeting(activeWorkspace);
  };

  useEffect(() => {
    if (view === 'workspace' && activeWorkspace?.companyRecord?.onboardingStep) {
      if (!skipNextWorkspaceGreetingRef.current && sequentialStep !== 'STEP_7_MONITORING') {
        setSequentialStep(activeWorkspace.companyRecord.onboardingStep);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, activeWorkspace?.company.id, activeWorkspace?.companyRecord?.onboardingStep]);

  useEffect(() => {
    const wasOutsideWorkspace = prevViewRef.current !== 'workspace';
    const isNowWorkspace = view === 'workspace';
    const localeChanged = prevLocaleRef.current !== locale;

    if (localeChanged) {
      setMessages([buildWelcomeMessage(persona)]);
      setOnboardingStep('IDLE');
      setNewCustomerSubStep(undefined);
      setNewCustomerDraft(undefined);
      setPendingCr(undefined);
      setPendingSlot(undefined);
      setSequentialStep(isNowWorkspace ? activeRecord?.onboardingStep || 'STEP_2_PAYROLL' : 'STEP_1_CR');
      setStage(isNowWorkspace ? 'STAGE_2_DATA_ENTRY' : 'STAGE_1_ONBOARDING');
    } else if (wasOutsideWorkspace && isNowWorkspace) {
      setOnboardingStep('IDLE');
      setNewCustomerSubStep(undefined);
      setNewCustomerDraft(undefined);
      setPendingCr(undefined);
      setPendingSlot(undefined);
      if (skipNextWorkspaceGreetingRef.current) {
        skipNextWorkspaceGreetingRef.current = false;
        setStage('STAGE_3_SERVICES');
        setSequentialStep('STEP_7_MONITORING');
      } else {
        setStage('STAGE_2_DATA_ENTRY');
        setSequentialStep(activeRecord?.onboardingStep || 'STEP_2_PAYROLL');
        setMessages((prev) =>
          prev.length > 1
            ? [...prev, buildStage2Greeting(activeWorkspace)]
            : [buildStage2Greeting(activeWorkspace)]
        );
      }
    } else if (!isNowWorkspace && prevViewRef.current === 'workspace') {
      setStage('STAGE_1_ONBOARDING');
      setOnboardingStep('IDLE');
      setNewCustomerSubStep(undefined);
      setNewCustomerDraft(undefined);
      setSequentialStep('STEP_1_CR');
      setPendingCr(undefined);
      setPendingSlot(undefined);
      setMessages([buildWelcomeMessage('onboarding')]);
    } else if (messages.length === 0) {
      setMessages([buildWelcomeMessage(persona)]);
    }

    prevViewRef.current = view;
    prevLocaleRef.current = locale;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, persona, locale]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    });
    return () => cancelAnimationFrame(id);
  }, [messages, isLoading, isOpen]);

  useEffect(() => {
    if (!externalPathRequest || externalPathRequest.nonce === lastExternalNonceRef.current) return;
    lastExternalNonceRef.current = externalPathRequest.nonce;
    const welcomeMsg = buildWelcomeMessage('onboarding');
    setIsOpen(true);
    setOnboardingStep('IDLE');
    setNewCustomerSubStep(undefined);
    setNewCustomerDraft(undefined);
    setPendingCr(undefined);
    setPendingSlot(undefined);
    setSequentialStep('STEP_1_CR');
    setStage('STAGE_1_ONBOARDING');
    setMessages([welcomeMsg]);
    const selectedCard = INITIAL_ENTRY_CHOICE_CARDS.find((c) => c.id === externalPathRequest.path);
    if (selectedCard) {
      void sendMessage(isAr ? selectedCard.promptAr : selectedCard.promptEn, [welcomeMsg]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPathRequest?.nonce]);

  const toggleOpen = () => {
    const next = !isOpen;
    setIsOpen(next);
    if (next) playChime(muted);
  };

  const resetChat = () => {
    setOnboardingStep('IDLE');
    setNewCustomerSubStep(undefined);
    setNewCustomerDraft(undefined);
    setPendingCr(undefined);
    setPendingSlot(undefined);
    setExecutedKeys({});
    setSequentialStep('STEP_1_CR');
    setStage('STAGE_1_ONBOARDING');
    setMessages([buildWelcomeMessage('onboarding')]);
    playChime(muted);
  };

  const executeConciergeAction = async (action: CopilotAction, keyToMark?: string) => {
    const hint =
      (isAr ? action.spotlightHintAr : action.spotlightHintEn) ||
      (isAr ? action.descAr : action.descEn);

    if (action.type === 'update_profile_module' && action.profilePatch && onUpdateCompanyRecord) {
      await onUpdateCompanyRecord(action.profilePatch);
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'verify_profile' && onUpdateCompanyRecord) {
      await onUpdateCompanyRecord(
        action.profilePatch || { isVerified: true, onboardingStep: 'STEP_7_MONITORING' }
      );
      setSequentialStep('STEP_7_MONITORING');
      setStage('STAGE_3_SERVICES');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'approve_rescue_bundle' && onApproveBundle) {
      await onApproveBundle();
      setSequentialStep('STEP_7_MONITORING');
      setStage('STAGE_4_OVERSIGHT');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (
      action.type === 'update_expected_settlement' &&
      action.settlementUpdate &&
      onUpdateCompanyRecord
    ) {
      await onUpdateCompanyRecord({
        updateReceivableSettlement: action.settlementUpdate,
      });
      onTriggerSpotlight(action.targetElementId || 'liquidity-charts-panel', hint);
    } else if (
      action.type === 'add_cashflow_item' &&
      action.cashflowItem &&
      onAddCashflowItem &&
      activeWorkspace
    ) {
      const dueDate = new Date(Date.now() + action.cashflowItem.daysFromNow * 86400000)
        .toISOString()
        .slice(0, 10);
      await onAddCashflowItem({
        companyId: activeWorkspace.company.id,
        type: action.cashflowItem.type,
        counterpartyNameAr: action.cashflowItem.counterpartyNameAr,
        counterpartyNameEn: action.cashflowItem.counterpartyNameEn,
        isVip: action.cashflowItem.isVip,
        amountOmr: action.cashflowItem.amountOmr,
        dueDate,
        daysFromNow: action.cashflowItem.daysFromNow,
        expectedSettlementDate: action.cashflowItem.expectedSettlementDate,
        expectedDaysFromNow: action.cashflowItem.expectedDaysFromNow,
        status:
          action.cashflowItem.type === 'RECEIVABLE' && action.cashflowItem.daysFromNow <= 0
            ? 'OVERDUE'
            : 'PENDING',
        canDelayWithoutPenalty: action.cashflowItem.canDelayWithoutPenalty,
      });
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'send_nbo_links' && onExecuteAgentAction) {
      await onExecuteAgentAction('send_nbo_links');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'reschedule_suppliers' && onExecuteAgentAction) {
      await onExecuteAgentAction('reschedule_suppliers');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'stage_bridge_loan' && onExecuteAgentAction) {
      await onExecuteAgentAction('stage_bridge_loan');
      setStage('STAGE_4_OVERSIGHT');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'run_auto_resolve' && onExecuteAgentAction) {
      await onExecuteAgentAction('run_auto_resolve');
      setStage('STAGE_4_OVERSIGHT');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (
      action.type === 'switch_financing_mode' &&
      typeof action.islamicMuznMode === 'boolean' &&
      onSwitchFinancingMode
    ) {
      await onSwitchFinancingMode(action.islamicMuznMode);
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'approve_owner' && onApproveRole) {
      await onApproveRole('owner');
      setStage('STAGE_4_OVERSIGHT');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'approve_bank_officer' && onApproveRole) {
      await onApproveRole('bank_officer');
      setStage('STAGE_4_OVERSIGHT');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'simulate_repayment' && onSimulateRepayment) {
      await onSimulateRepayment();
      setStage('STAGE_4_OVERSIGHT');
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else if (action.type === 'open_governance') {
      if (onOpenGovernance) onOpenGovernance();
      if (action.targetElementId) {
        onTriggerSpotlight(action.targetElementId, hint);
      }
    } else {
      if (action.autoRegisterCompany?.isNewCustomerScratch || action.autoLoginMode === 'dual') {
        skipNextWorkspaceGreetingRef.current = true;
      }
      if (action.autoRegisterCompany || action.autoLoginCr) {
        setNewCustomerSubStep(undefined);
        setNewCustomerDraft(undefined);
      }
      await onExecuteAction(action);
    }

    if (keyToMark) {
      setExecutedKeys((prev) => ({ ...prev, [keyToMark]: true }));
    }
  };

  const isActionCompleted = (action: CopilotAction, key: string): boolean => {
    if (executedKeys[key]) return true;
    if (!activeWorkspace) return false;
    if (action.type === 'verify_profile') return Boolean(activeWorkspace.companyRecord?.isVerified);
    if (action.type === 'approve_rescue_bundle')
      return Boolean(
        activeWorkspace.bundleApprovedAt ||
          (activeWorkspace.proposal && activeWorkspace.proposal.ownerStatus !== 'PENDING')
      );
    if (action.type === 'send_nbo_links') return Boolean(activeWorkspace.collectionsDispatchedAt);
    if (action.type === 'reschedule_suppliers')
      return Boolean(
        activeWorkspace.suppliersRescheduledAt ||
          activeWorkspace.proposal?.ownerStatus === 'EXECUTED'
      );
    if (action.type === 'stage_bridge_loan') return Boolean(activeWorkspace.proposal);
    if (action.type === 'approve_owner')
      return Boolean(
        activeWorkspace.proposal && activeWorkspace.proposal.ownerStatus !== 'PENDING'
      );
    if (action.type === 'approve_bank_officer')
      return Boolean(
        activeWorkspace.proposal && activeWorkspace.proposal.bankOfficerStatus !== 'PENDING'
      );
    if (action.type === 'simulate_repayment')
      return Boolean(
        activeWorkspace.company.activeLoanOmr === 0 &&
          activeWorkspace.proposal?.ownerStatus === 'EXECUTED' &&
          activeWorkspace.auditLogs.some((l) => l.agentStep === 'AUTO_REPAYMENT_EXECUTED')
      );
    return false;
  };

  const sendMessage = async (rawText: string, overrideBaseMessages?: CopilotMessage[]) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading) return;

    const userMsg: CopilotMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    };

    const baseMessages = overrideBaseMessages ?? messages;
    const nextHistory = [...baseMessages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setIsFlyingSend(true);
    setTimeout(() => setIsFlyingSend(false), 240);
    setIsLoading(true);

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          context: {
            pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
            view,
            contextRole: persona,
            onboardingStep,
            sequentialStep,
            newCustomerSubStep,
            newCustomerDraft,
            pendingCr,
            pendingSlot,
            locale,
            companyId: activeWorkspace?.company.id,
            stage,
          },
          history: nextHistory.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });

      const data = (await res.json()) as CopilotChatResponse;
      setOnboardingStep(data.nextOnboardingStep || 'IDLE');
      setPendingCr(data.pendingCr);
      setPendingSlot(data.pendingSlot);
      setNewCustomerSubStep(data.nextNewCustomerSubStep);
      setNewCustomerDraft(data.newCustomerDraft);
      if (data.nextStage) setStage(data.nextStage);
      if (data.nextSequentialStep) setSequentialStep(data.nextSequentialStep);

      const botMsgId = `bot-${Date.now()}`;
      const botMsg: CopilotMessage = {
        id: botMsgId,
        sender: 'assistant',
        text: data.reply,
        timestamp: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        action: data.action,
        actions: data.actions,
        choiceCards: data.choiceCards,
        summaryCard: data.summaryCard,
        verificationCard: data.verificationCard,
        suggestions: data.quickChips || data.suggestions,
        nextSteps: data.nextSteps,
        showCalculator: data.showCalculator,
        stage: data.nextStage,
        sequentialStep: data.nextSequentialStep,
        newCustomerSubStep: data.nextNewCustomerSubStep,
      };
      setMessages((prev) => [...prev, botMsg]);
      playChime(muted);

      if (data.autoExecute && data.action) {
        await executeConciergeAction(data.action, `${botMsgId}-single`);
      }

      if (data.proactiveAlert && onTriggerProactiveAlert) {
        onTriggerProactiveAlert(data.proactiveAlert);
      }
    } catch {
      const fallbackMsg: CopilotMessage = {
        id: `bot-err-${Date.now()}`,
        sender: 'assistant',
        text: isAr
          ? 'حدث انقطاع لحظي في الاتصال؛ يمكنك استخدام حاسبة التغطية أو أزرار الإجراءات السريعة أدناه.'
          : 'Temporary connection hiccup; use the inline calculator or quick actions below.',
        timestamp: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        showCalculator: true,
      };
      setMessages((prev) => [...prev, fallbackMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleActionClick = async (action: CopilotAction, key: string) => {
    if (action.type === 'verify_profile' && sequentialStep === 'STEP_6_VERIFICATION') {
      await sendMessage(isAr ? 'تأكيد وتفعيل المراقبة الذاتية ✅' : 'Confirm & Activate Monitoring ✅');
      return;
    }
    playChime(muted);
    await executeConciergeAction(action, key);
  };

  // Dynamic Context-Aware Quick Chips across Two-Path Onboarding & 7 Sequential Steps
  const quickActions: QuickActionChip[] =
    newCustomerSubStep === 'NC_STEP_1_NAME_CR'
      ? [
          {
            id: 'qa-nc-1',
            label: isAr ? 'شركة المدار • CR 3158890' : 'Al Madar • CR 3158890',
            prompt: isAr ? 'شركة المدار للتجارة • CR 3158890' : 'Al Madar Trading LLC • CR 3158890',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-nc-switch',
            label: isAr ? 'تبديل المسار' : 'Switch Path',
            prompt: isAr ? 'تبديل المسار' : 'Switch Path',
            tone: 'emerald',
          },
        ]
      : newCustomerSubStep === 'NC_STEP_2_BALANCE_MODE'
      ? [
          {
            id: 'qa-nc-2a',
            label: isAr ? 'رصيد 2,500 • مُزن الإسلامي' : '2,500 OMR • Muzn',
            prompt: isAr ? 'رصيد 2,500 OMR • مُزن الإسلامي' : 'Balance 2,500 OMR • Muzn Islamic',
            highlight: true,
            tone: 'emerald',
          },
          {
            id: 'qa-nc-2b',
            label: isAr ? 'رصيد 5,000 • NBO تقليدي' : '5,000 OMR • NBO',
            prompt: isAr ? 'رصيد 5,000 OMR • NBO تقليدي' : 'Balance 5,000 OMR • Conventional NBO',
            tone: 'blue',
          },
        ]
      : newCustomerSubStep === 'NC_STEP_3_PAYROLL'
      ? [
          {
            id: 'qa-nc-3a',
            label: isAr ? '10 موظفين • 3,200 OMR' : '10 staff • 3,200 OMR',
            prompt: isAr ? '10 موظفين • 3,200 OMR • يوم 28' : '10 staff • 3,200 OMR • Day 28',
            highlight: true,
            tone: 'blue',
          },
        ]
      : newCustomerSubStep === 'NC_STEP_4_FIXED_SUPPLIERS'
      ? [
          {
            id: 'qa-nc-4a',
            label: isAr ? 'إيجار 800 • مورد مرن 1,200' : 'Rent 800 • Supplier 1,200',
            prompt: isAr
              ? 'إيجار وتشغيل 800 OMR • مورد مرن 1,200 OMR'
              : 'Rent & ops 800 OMR • Flexible supplier 1,200 OMR',
            highlight: true,
            tone: 'blue',
          },
        ]
      : newCustomerSubStep === 'NC_STEP_5_RECEIVABLES'
      ? [
          {
            id: 'qa-nc-5a',
            label: isAr ? 'فاتورة عميل 4,500 OMR' : 'Invoice 4,500 OMR',
            prompt: isAr ? 'فاتورة عميل متأخرة بقيمة 4,500 OMR' : 'Overdue client invoice 4,500 OMR',
            highlight: true,
            tone: 'emerald',
          },
        ]
      : newCustomerSubStep === 'NC_STEP_6_VERIFICATION'
      ? [
          {
            id: 'qa-nc-6a',
            label: isAr ? 'حفظ وتفعيل الحساب ✅' : 'Save & Launch ✅',
            prompt: isAr
              ? 'حفظ وتفعيل الحساب والدخول للوحة التحكم ✅'
              : 'Save & Launch Live Dashboard ✅',
            highlight: true,
            tone: 'emerald',
          },
        ]
      : persona === 'onboarding'
      ? [
          {
            id: 'qa-new-customer',
            label: isAr ? 'أنا عميل جديد' : 'New Customer',
            prompt: isAr ? 'أنا عميل جديد (تسجيل منشأتي من الصفر)' : 'New Customer — Register my company from scratch',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-live-demo',
            label: isAr ? 'تجربة الديمو الكاملة' : 'Live Demo Mode',
            prompt: isAr ? 'تجربة الديمو الكاملة (استعراض آلية الوكيل)' : 'Full Live Demo Mode',
            tone: 'emerald',
          },
          {
            id: 'qa-officer',
            label: isAr ? 'دخول موظف NBO' : 'NBO Officer Sign-In',
            prompt: isAr ? 'دخول موظف NBO' : 'NBO Officer Sign-In',
            tone: 'blue',
          },
        ]
      : sequentialStep === 'STEP_2_PAYROLL'
      ? [
          {
            id: 'qa-step2-keep',
            label: isAr ? '12 موظف • 3,500 OMR' : '12 staff • 3,500 OMR',
            prompt: isAr ? '12 موظف • 3,500 OMR • يوم 28' : '12 staff • 3,500 OMR • Day 28',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-step2-4000',
            label: isAr ? '14 موظف • 4,000 OMR' : '14 staff • 4,000 OMR',
            prompt: isAr ? '14 موظف • 4,000 OMR • يوم 28' : '14 staff • 4,000 OMR • Day 28',
            tone: 'emerald',
          },
          {
            id: 'qa-monthly-check',
            label: isAr ? 'مراجعة شهرية' : 'Monthly Review',
            prompt: isAr ? 'مراجعة شهرية' : 'Monthly Review',
            tone: 'blue',
          },
        ]
      : sequentialStep === 'STEP_3_FIXED'
      ? [
          {
            id: 'qa-step3-zero',
            label: isAr ? '0 OMR إضافي' : '0 OMR fixed',
            prompt: isAr ? 'لا توجد التزامات ثابتة (0 OMR)' : 'No extra fixed commitments (0 OMR)',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-step3-rent',
            label: isAr ? 'إيجار 1,000 + تشغيل 500' : 'Rent 1,000 + Ops 500',
            prompt: isAr ? 'إيجار 1,000 + تشغيل 500 = 1,500 OMR' : 'Rent 1,000 + Ops 500 = 1,500 OMR',
            tone: 'emerald',
          },
        ]
      : sequentialStep === 'STEP_4_SUPPLIERS'
      ? [
          {
            id: 'qa-step4-keep',
            label: isAr ? 'إبقاء المورد المرن (1,500 OMR)' : 'Keep flexible supplier (1,500 OMR)',
            prompt: isAr ? 'إبقاء المورد المرن الحالي (1,500 OMR · تأجيل 7 أيام)' : 'Keep flexible supplier (1,500 OMR · 7d grace)',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-step4-add',
            label: isAr ? 'إضافة مورد مرن 1,000 OMR' : 'Add flexible supplier 1,000 OMR',
            prompt: isAr ? 'إضافة مورد مرن بقيمة 1,000 OMR' : 'Add flexible supplier 1,000 OMR',
            tone: 'emerald',
          },
        ]
      : sequentialStep === 'STEP_5_RECEIVABLES'
      ? [
          {
            id: 'qa-step5-keep',
            label: isAr ? 'الفواتير الحالية محدثة (6,000 OMR)' : 'Current invoices up to date (6,000 OMR)',
            prompt: isAr ? 'الفواتير الحالية محدثة (6,000 OMR)' : 'Current invoices up to date (6,000 OMR)',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-step5-add',
            label: isAr ? 'إضافة فاتورة 2,000 OMR' : 'Add invoice 2,000 OMR',
            prompt: isAr ? 'إضافة فاتورة عميل جديدة بقيمة 2,000 OMR' : 'Add new client invoice 2,000 OMR',
            tone: 'emerald',
          },
        ]
      : sequentialStep === 'STEP_6_VERIFICATION'
      ? [
          {
            id: 'qa-step6-verify',
            label: isAr ? 'تأكيد وتفعيل المراقبة ✅' : 'Verify & Activate ✅',
            prompt: isAr ? 'تأكيد وتفعيل المراقبة الذاتية ✅' : 'Confirm & Activate Monitoring ✅',
            highlight: true,
            tone: 'emerald',
          },
          {
            id: 'qa-step6-edit-pay',
            label: isAr ? 'تعديل الرواتب' : 'Edit Payroll',
            prompt: isAr ? 'تعديل الرواتب' : 'Edit Payroll',
            tone: 'blue',
          },
        ]
      : !isBundleApproved && hasDeficit
      ? [
          {
            id: 'qa-smart-analyze',
            label: isAr ? 'تحليل واقتراح الخطوات' : 'Analyze & Next Steps',
            prompt: isAr ? 'حلل وضعي المالي واقترح الخطوة القادمة' : 'Analyze my liquidity & suggest next steps',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-auto-delegate',
            label: isAr ? 'نفّذ الأنسب تلقائياً' : 'Auto-Execute Best',
            prompt: isAr ? 'نفّذ الأنسب تلقائياً' : 'Auto-execute best step',
            tone: 'emerald',
          },
          {
            id: 'qa-set-settlement',
            label: isAr ? 'تحديد توقع السداد' : 'Set Expected Date',
            prompt: isAr ? 'تحديد تاريخ توقع السداد' : 'Set expected settlement date',
            tone: 'blue',
          },
          {
            id: 'qa-muzn-switch',
            label: isAr ? 'حوّل لمرابحة مُزن' : 'Switch to Muzn',
            prompt: isAr ? 'حوّل التمويل لمرابحة مُزن' : 'Switch financing to Muzn Murabaha',
            tone: 'emerald',
          },
        ]
      : [
          {
            id: 'qa-smart-analyze-2',
            label: isAr ? 'تحليل واقتراح الخطوات' : 'Analyze & Next Steps',
            prompt: isAr ? 'حلل وضعي المالي واقترح الخطوة القادمة' : 'Analyze my liquidity & suggest next steps',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-bank-approve',
            label: isAr ? 'اعتماد موظف بنك NBO' : 'NBO Bank Approve',
            prompt: isAr ? 'اعتماد موظف بنك NBO' : 'Approve bank officer',
            tone: 'emerald',
          },
          {
            id: 'qa-set-settlement-2',
            label: isAr ? 'تحديد توقع السداد' : 'Set Expected Date',
            prompt: isAr ? 'تحديد تاريخ توقع السداد' : 'Set expected settlement date',
            tone: 'blue',
          },
          {
            id: 'qa-auto-repay',
            label: isAr ? 'محاكاة سداد العميل التلقائي' : 'Simulate Auto-Repay',
            prompt: isAr ? 'محاكاة سداد العميل التلقائي' : 'Simulate client auto-repayment',
            tone: 'emerald',
          },
        ];

  const ncStepIndex =
    newCustomerSubStep === 'NC_STEP_1_NAME_CR'
      ? 1
      : newCustomerSubStep === 'NC_STEP_2_BALANCE_MODE'
      ? 2
      : newCustomerSubStep === 'NC_STEP_3_PAYROLL'
      ? 3
      : newCustomerSubStep === 'NC_STEP_4_FIXED_SUPPLIERS'
      ? 4
      : newCustomerSubStep === 'NC_STEP_5_RECEIVABLES'
      ? 5
      : newCustomerSubStep === 'NC_STEP_6_VERIFICATION'
      ? 6
      : 0;

  const personaConfig =
    newCustomerSubStep
      ? {
          gradient: 'from-[#0F52BA] to-[#008751]',
          badge: isAr ? `عميل جديد · الخطوة ${ncStepIndex}/6` : `New Customer · Step ${ncStepIndex}/6`,
          title: isAr ? 'تسجيل منشأة جديدة من الصفر' : 'New SME Onboarding (From Zero)',
          subtitle: isAr
            ? 'بناء ملفك المالي الحقيقي خطوة بخطوة دون أرقام تجريبية'
            : 'Building your real financial profile step-by-step',
          Icon: UserPlus,
        }
      : persona === 'onboarding'
      ? {
          gradient: 'from-[#0F52BA] to-[#008751]',
          badge: isAr ? 'اختر مسار البدء' : 'Choose Entry Path',
          title: isAr ? 'مساعد سيولة للبدء الفوري' : 'Seola Instant Concierge',
          subtitle: isAr
            ? 'عميل جديد من الصفر أو استعراض الديمو الكامل'
            : 'New SME from scratch or full Live Demo Mode',
          Icon: UserPlus,
        }
      : persona === 'bank_officer'
      ? {
          gradient: 'from-[#0A2540] to-[#334155]',
          badge: isAr ? 'الائتمان · NBO / مُزن' : 'Credit · NBO / Muzn',
          title: isAr ? 'مساعد ائتمان NBO ومُزن' : 'NBO / Muzn Credit Copilot',
          subtitle: isAr
            ? 'تحليل تغطية الفواتير ومخاطر السداد التلقائي'
            : 'Receivables collateral & auto-sweep risk review',
          Icon: Landmark,
        }
      : {
          gradient: 'from-[#0F52BA] to-[#0A2540]',
          badge: (() => {
            if (activeRecord?.isVerified || sequentialStep === 'STEP_7_MONITORING') {
              return isAr ? 'المراقبة الذاتية النشطة' : 'Autonomous Monitoring';
            }
            const stepLabelAr: Record<SequentialOnboardingStep, string> = {
              STEP_1_CR: 'الخطوة 1/6 · السجل',
              STEP_2_PAYROLL: 'الخطوة 2/6 · الرواتب',
              STEP_3_FIXED: 'الخطوة 3/6 · الثوابت',
              STEP_4_SUPPLIERS: 'الخطوة 4/6 · الموردون',
              STEP_5_RECEIVABLES: 'الخطوة 5/6 · الفواتير',
              STEP_6_VERIFICATION: 'الخطوة 6/6 · التحقق',
              STEP_7_MONITORING: 'المراقبة الذاتية النشطة',
            };
            const stepLabelEn: Record<SequentialOnboardingStep, string> = {
              STEP_1_CR: 'Step 1/6 · CR',
              STEP_2_PAYROLL: 'Step 2/6 · Payroll',
              STEP_3_FIXED: 'Step 3/6 · Fixed',
              STEP_4_SUPPLIERS: 'Step 4/6 · Suppliers',
              STEP_5_RECEIVABLES: 'Step 5/6 · Invoices',
              STEP_6_VERIFICATION: 'Step 6/6 · Verify',
              STEP_7_MONITORING: 'Autonomous Monitoring',
            };
            return isAr ? stepLabelAr[sequentialStep] : stepLabelEn[sequentialStep];
          })(),
          title: isAr ? 'وكيل سيولة الذاتي (NBO / مُزن)' : 'Seola AI Autonomous Agent',
          subtitle: isAr
            ? 'إعداد متسلسل، مراقبة مستمرة، وتنفيذ موحد بضغطة واحدة'
            : 'Sequential onboarding, live monitoring & 1-click rescue',
          Icon: ShieldCheck,
        };

  const PersonaIcon = personaConfig.Icon;

  const scrollQuickStrip = (direction: 'prev' | 'next') => {
    const el = quickStripRef.current;
    if (!el) return;
    const offset = direction === 'next' ? 160 : -160;
    el.scrollBy({ left: isAr ? -offset : offset, behavior: 'smooth' });
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          aria-hidden="true"
          className="no-print fixed inset-0 z-40 bg-[#061124]/40 backdrop-blur-xs sm:hidden"
        />
      )}

      {/* Morphing Floating Action Button */}
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={isOpen ? (isAr ? 'إغلاق المساعد الذكي' : 'Close AI Copilot') : personaConfig.title}
        aria-expanded={isOpen}
        data-testid="seola-copilot-fab"
        className={`no-print fixed z-50 bottom-4 end-4 sm:bottom-6 sm:end-6 h-12 w-12 sm:h-13 sm:w-13 rounded-full flex items-center justify-center transition-all duration-300 ease-out active:scale-95 cursor-pointer ${
          isOpen
            ? 'rotate-90 border-2 border-blue-300 bg-white text-[#0A192F] ring-4 ring-blue-50 shadow-xl'
            : 'bg-gradient-to-br from-[#0F52BA] to-[#0A2540] text-white ring-4 ring-[#0F52BA]/15 shadow-[0_12px_32px_rgba(15,82,186,0.28)] hover:scale-105'
        }`}
      >
        {isOpen ? (
          <X className="w-5 h-5 scale-100 transition-transform duration-200" />
        ) : (
          <span className="relative flex items-center justify-center">
            <PersonaIcon className="w-5 h-5" />
            <span className="absolute -top-1.5 -end-1.5 flex h-2.5 w-2.5">
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  hasDeficit ? 'bg-[#D91E2A]' : 'bg-[#008751]'
                }`}
              />
              <span
                className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                  hasDeficit ? 'bg-[#D91E2A]' : 'bg-[#008751]'
                }`}
              />
            </span>
          </span>
        )}
      </button>

      {/* Floating Chat Window (NBO Glassmorphism) */}
      {isOpen && (
        <section
          role="dialog"
          aria-label={personaConfig.title}
          data-testid="seola-copilot-window"
          className="no-print fixed z-50 start-2 end-2 w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] bottom-[4.5rem] h-[70dvh] sm:start-auto sm:bottom-22 sm:end-6 sm:w-[395px] sm:max-w-[395px] sm:h-[530px] max-h-[560px] rounded-[26px] border border-blue-100 dark:border-blue-900/50 bg-white dark:bg-[#0C1D3A] text-[#0A192F] dark:text-slate-50 shadow-[0_20px_50px_rgba(15,82,186,0.16),0_10px_25px_rgba(0,0,0,0.06)] ring-1 ring-[#0F52BA]/10 flex flex-col overflow-hidden"
        >
          {/* Top 2px NBO Shimmer Accent */}
          <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#0F52BA] to-transparent shrink-0" />

          {/* Ambient Corner Blurs */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-10 -start-10 w-36 h-36 rounded-full bg-blue-100/60 dark:bg-blue-700/15 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -end-12 w-32 h-32 rounded-full bg-emerald-100/45 dark:bg-emerald-700/10 blur-2xl"
          />

          {/* Context-Aware NBO Persona Header */}
          <div className="relative z-10 px-4 py-3 border-b border-slate-100 dark:border-white/10 flex items-center justify-between gap-2 bg-white/85 dark:bg-[#0C1D3A]/90 backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-9 h-9 rounded-2xl bg-gradient-to-br ${personaConfig.gradient} text-white flex items-center justify-center shadow-md shrink-0`}
              >
                <PersonaIcon className="w-4 h-4" />
              </span>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="text-[12.5px] font-bold text-[#0A192F] dark:text-white truncate">
                    {personaConfig.title}
                  </h3>
                  <span className="text-[8.5px] font-bold px-2 py-0.5 rounded-full border border-[#0F52BA]/25 bg-[#EFF6FF] dark:bg-[#061124] text-[#0F52BA] dark:text-blue-200 whitespace-nowrap">
                    {personaConfig.badge}
                  </span>
                </div>
                <p className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {personaConfig.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? (isAr ? 'تشغيل الصوت' : 'Unmute chime') : (isAr ? 'كتم الصوت' : 'Mute chime')}
                data-testid="copilot-mute-btn"
                className="h-7 w-7 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] text-[#334155] dark:text-slate-200 flex items-center justify-center hover:border-[#0F52BA] transition-colors cursor-pointer"
              >
                {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={resetChat}
                aria-label={isAr ? 'تبديل المسار / العودة للبداية' : 'Switch Path / Back to Start'}
                data-testid="copilot-reset-btn"
                className="h-7 px-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] text-[#0F52BA] dark:text-blue-200 text-[10px] font-extrabold inline-flex items-center gap-1 hover:border-[#0F52BA] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3 shrink-0" />
                <span>{isAr ? 'تبديل المسار' : 'Switch Path'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label={isAr ? 'إغلاق' : 'Close'}
                className="h-7 w-7 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] text-[#334155] dark:text-slate-200 flex items-center justify-center hover:border-[#D91E2A] hover:text-[#D91E2A] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Messages Stream — Hidden Native Scrollbar */}
          <div
            data-testid="copilot-messages-stream"
            className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-none px-3.5 py-3 space-y-3"
          >
            {messages.map((msg, msgIndex) => {
              const isUser = msg.sender === 'user';
              const isLatestMessage = msgIndex === messages.length - 1;
              const cardsToRender: CopilotAction[] =
                msg.actions && msg.actions.length > 0
                  ? msg.actions
                  : msg.action && msg.action.type !== 'add_cashflow_item'
                  ? [msg.action]
                  : [];

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col min-w-0 ${isUser ? 'items-start' : 'items-end'}`}
                >
                  <div
                    className={`max-w-[92%] min-w-0 px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line break-words ${
                      isUser
                        ? 'bg-[#0A192F] text-white rounded-2xl rounded-tr-xs'
                        : 'bg-[#F4F7FB] dark:bg-[#102548] border border-blue-100/90 dark:border-blue-900/60 text-[#0A192F] dark:text-slate-100 rounded-2xl rounded-tl-xs'
                    }`}
                  >
                    <div>{msg.text}</div>

                    {/* Proactive Next-Steps Recommendations from Live Stats */}
                    {!isUser && msg.nextSteps && msg.nextSteps.length > 0 && (
                      <div
                        data-testid="copilot-next-steps"
                        className="mt-2.5 rounded-xl border border-[#BFDBFE] dark:border-[#1D4ED8]/50 bg-white/95 dark:bg-[#0C1D3A]/90 p-2.5 space-y-1.5"
                      >
                        <div className="text-[10px] font-black uppercase tracking-wide text-[#0F52BA] dark:text-blue-300">
                          {isAr ? 'الخطوات القادمة المقترحة' : 'Recommended Next Steps'}
                        </div>
                        <ul className="space-y-1">
                          {msg.nextSteps.map((step, stepIdx) => (
                            <li
                              key={`${msg.id}-step-${stepIdx}`}
                              className="flex items-start gap-1.5 text-[10.5px] leading-snug text-[#1E293B] dark:text-slate-200"
                            >
                              <span className="mt-0.5 shrink-0 w-4 h-4 rounded-full bg-[#EFF6FF] dark:bg-[#1E3A8A]/60 text-[#0F52BA] dark:text-blue-200 font-mono text-[9.5px] font-black inline-flex items-center justify-center">
                                {stepIdx + 1}
                              </span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Prominent Two-Path Interactive Entry Choice Cards */}
                    {msg.choiceCards && msg.choiceCards.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {msg.choiceCards.map((card) => {
                          const isPrimary = card.variant === 'primary';
                          return (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => void sendMessage(isAr ? card.promptAr : card.promptEn)}
                              data-testid={
                                card.id === 'new_customer'
                                  ? 'copilot-choice-new-customer'
                                  : 'copilot-choice-live-demo'
                              }
                              className={`w-full text-start rounded-2xl p-3 transition-all cursor-pointer active:scale-[0.99] ${
                                isPrimary
                                  ? 'bg-gradient-to-br from-[#0F52BA] to-[#1A66D6] text-white shadow-md shadow-[#0F52BA]/25 hover:brightness-105'
                                  : 'border-2 border-[#008751] bg-[#ECFDF5] dark:bg-[#052E1F]/90 text-[#0A192F] dark:text-white hover:bg-[#D1FAE5] dark:hover:bg-[#064E3B]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[12px] font-black leading-snug">
                                  {isAr ? card.titleAr : card.titleEn}
                                </span>
                                <span
                                  className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full ${
                                    isPrimary
                                      ? 'bg-white/20 text-white'
                                      : 'bg-[#008751] text-white'
                                  }`}
                                >
                                  {isPrimary
                                    ? isAr
                                      ? 'بدء فعلي'
                                      : 'Start'
                                    : isAr
                                    ? 'ديمو فوري'
                                    : 'Demo'}
                                </span>
                              </div>
                              <p
                                className={`mt-1 text-[10.5px] leading-relaxed ${
                                  isPrimary
                                    ? 'text-blue-50'
                                    : 'text-[#065F46] dark:text-emerald-200'
                                }`}
                              >
                                {isAr ? card.subtitleAr : card.subtitleEn}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Stage 2: Structured Live Liquidity Update Summary Card */}
                    {msg.summaryCard && (
                      <div
                        data-testid="copilot-summary-card"
                        className="mt-2.5 rounded-xl border border-[#A7F3D0] dark:border-[#047857]/60 bg-white dark:bg-[#0C1D3A] p-3 space-y-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2 font-extrabold text-[#008751] dark:text-emerald-300">
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{isAr ? msg.summaryCard.titleAr : msg.summaryCard.titleEn}</span>
                          </span>
                          <span dir="ltr" className="font-mono">
                            +{formatOmr(msg.summaryCard.amountOmr)}
                          </span>
                        </div>
                        <div className="text-[10.5px] font-bold text-[#0A192F] dark:text-slate-200">
                          {isAr ? msg.summaryCard.itemLabelAr : msg.summaryCard.itemLabelEn}
                        </div>
                        <div className="pt-1.5 border-t border-slate-100 dark:border-white/10 grid grid-cols-2 gap-1.5 text-[10px]">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">
                              {isAr ? 'التزامات 15 يوم:' : '15d Obligations:'}
                            </span>
                            <span dir="ltr" className="font-mono font-bold text-[#0A192F] dark:text-white">
                              {formatOmr(msg.summaryCard.upcomingOutflows15dOmr)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">
                              {isAr ? 'الفجوة المحدّثة:' : 'Updated Gap:'}
                            </span>
                            <span
                              dir="ltr"
                              className={`font-mono font-black ${
                                msg.summaryCard.rawDeficitOmr > 0
                                  ? 'text-[#D91E2A] dark:text-rose-300'
                                  : 'text-[#008751] dark:text-emerald-300'
                              }`}
                            >
                              {formatOmr(msg.summaryCard.rawDeficitOmr)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Step 6: Single Verification Summary Card (All 6 Fixed Schema Modules) */}
                    {msg.verificationCard && (
                      <div
                        data-testid="copilot-verification-card"
                        className="mt-2.5 rounded-xl border border-[#BFDBFE] dark:border-[#1D4ED8]/60 bg-white dark:bg-[#0C1D3A] p-3 space-y-2 text-[10.5px]"
                      >
                        <div className="flex items-center justify-between gap-2 font-extrabold text-[#0F52BA] dark:text-blue-300 border-b border-slate-100 dark:border-white/10 pb-1.5">
                          <span>{isAr ? 'ملخص التحقق الموحد (6 وحدات)' : '6-Module Verification Summary'}</span>
                          <span dir="ltr" className="font-mono text-[10px]">
                            CR {msg.verificationCard.crNumber}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">
                              {isAr ? 'رصيد NBO:' : 'NBO Balance:'}
                            </span>
                            <span dir="ltr" className="font-mono font-bold text-[#0A192F] dark:text-white">
                              {formatOmr(msg.verificationCard.nboBalanceOMR)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">
                              {isAr ? 'رواتب WPS:' : 'WPS Payroll:'}
                            </span>
                            <span dir="ltr" className="font-mono font-bold text-[#0A192F] dark:text-white">
                              {msg.verificationCard.employeeCount} · {formatOmr(msg.verificationCard.monthlyPayrollOMR)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">
                              {isAr ? 'التزامات ثابتة:' : 'Fixed Ops:'}
                            </span>
                            <span dir="ltr" className="font-mono font-bold text-[#0A192F] dark:text-white">
                              {formatOmr(msg.verificationCard.monthlyFixedOMR)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">
                              {isAr ? 'فواتير العملاء:' : 'Receivables:'}
                            </span>
                            <span dir="ltr" className="font-mono font-bold text-[#008751] dark:text-emerald-300">
                              {formatOmr(msg.verificationCard.receivablesOMR)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">
                              {isAr ? 'العجز المتوقع:' : 'Projected Gap:'}
                            </span>
                            <span dir="ltr" className="font-mono font-black text-[#D91E2A] dark:text-rose-300">
                              {formatOmr(msg.verificationCard.rawDeficitOMR)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">
                              {isAr ? 'الجسر المقترح:' : 'Staged Bridge:'}
                            </span>
                            <span dir="ltr" className="font-mono font-black text-[#0F52BA] dark:text-blue-300">
                              {formatOmr(msg.verificationCard.recommendedBridgeOMR)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Stage 3 & 4: Interactive Banking Service Cards Inside Chat Stream */}
                    {cardsToRender.length > 0 && (
                      <div className="mt-2.5 space-y-2">
                        {cardsToRender.map((cardAction, idx) => {
                          const key = `${msg.id}-act-${idx}`;
                          const done = isActionCompleted(cardAction, key);
                          const btnLabel = done
                            ? (isAr ? cardAction.executedLabelAr : cardAction.executedLabelEn) ||
                              (isAr ? 'تم التنفيذ ✅' : 'Executed ✅')
                            : (isAr ? cardAction.buttonLabelAr || cardAction.labelAr : cardAction.buttonLabelEn || cardAction.labelEn);

                          return (
                            <div
                              key={key}
                              data-testid={
                                cardAction.serviceCardKey
                                  ? `copilot-service-card-${cardAction.serviceCardKey}`
                                  : 'copilot-action-card'
                              }
                              className="rounded-xl border border-blue-200 dark:border-blue-800/60 bg-white dark:bg-[#0C1D3A] p-2.5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#0F52BA] dark:text-blue-300">
                                  <Target className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {done
                                      ? isAr
                                        ? 'منفّذ على اللوحة'
                                        : 'Live on Dashboard'
                                      : isAr
                                      ? 'خدمة بنكية فورية'
                                      : 'Instant Banking Service'}
                                  </span>
                                </span>
                              </div>
                              <div className="text-[11.5px] font-extrabold text-[#0A192F] dark:text-white">
                                {isAr ? cardAction.labelAr : cardAction.labelEn}
                              </div>
                              <p className="text-[10.5px] text-[#334155] dark:text-slate-300 leading-snug">
                                {isAr ? cardAction.descAr : cardAction.descEn}
                              </p>
                              <button
                                type="button"
                                onClick={() => void handleActionClick(cardAction, key)}
                                data-testid={
                                  cardAction.serviceCardKey
                                    ? `copilot-service-btn-${cardAction.serviceCardKey}`
                                    : 'copilot-action-execute-btn'
                                }
                                className={`w-full py-2 px-3 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                                  done
                                    ? 'bg-[#ECFDF5] dark:bg-[#052E1F] text-[#008751] dark:text-emerald-300 border border-[#A7F3D0] dark:border-[#047857]/50'
                                    : 'gl-shimmer-iridescent-action-btn'
                                }`}
                              >
                                {done ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Play className="w-3 h-3 fill-current shrink-0" />
                                )}
                                <span>{btnLabel}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Inline In-Chat OMR Liquidity & Credit Coverage Calculator */}
                    {msg.showCalculator && (
                      <InChatCoverageCalculator
                        locale={locale}
                        onSpotlightApproval={() =>
                          onTriggerSpotlight(
                            'zone-oversight',
                            isAr
                              ? 'بوابة الاعتماد المزدوج: اعتمد التمويل بعد فحص تغطية الفواتير.'
                              : 'Dual Approval Gate: review coverage and sign off here.'
                          )
                        }
                      />
                    )}
                  </div>

                  {/* Timestamp */}
                  <span className="mt-1 px-1 text-[8.5px] font-mono text-slate-400">
                    {msg.timestamp}
                  </span>

                  {/* Vertical Follow-up Suggestions */}
                  {!isUser && isLatestMessage && msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="mt-1.5 w-full max-w-[92%] space-y-1.5">
                      {msg.suggestions.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => void sendMessage(suggestion)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] hover:border-[#0F52BA] hover:bg-blue-50/70 dark:hover:bg-[#102548] text-[11px] font-bold text-[#0A192F] dark:text-slate-100 text-start transition-colors cursor-pointer"
                        >
                          <span>{suggestion}</span>
                          <span className="font-mono text-[#0F52BA] dark:text-blue-300 shrink-0">
                            ↵
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Typing Indicator */}
            {isLoading && (
              <div className="flex flex-col items-end">
                <div className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-2xl rounded-tl-xs bg-[#F4F7FB] dark:bg-[#102548] border border-blue-100/90 dark:border-blue-900/60 text-[11px] font-bold text-[#0F52BA] dark:text-blue-200">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#0F52BA] opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-[#0F52BA]" />
                  </span>
                  <span>
                    {persona === 'onboarding'
                      ? isAr
                        ? 'جاري التحقق من السجل التجاري وربط NBO...'
                        : 'Verifying Omani CR & linking NBO...'
                      : isAr
                      ? 'جاري التنفيذ وتحديث بيانات NBO...'
                      : 'Executing & updating NBO workspace...'}
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Draggable Quick Actions Strip — flex siblings guarantee chevrons never overlap or clip chip text */}
          <div className="relative z-10 border-t border-slate-100 dark:border-white/10 bg-[#F4F7FB]/95 dark:bg-[#061124]/95 px-2 py-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollQuickStrip('prev')}
              aria-label={isAr ? 'تمرير لليمين' : 'Scroll previous'}
              className="shrink-0 w-6 h-6 rounded-full bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 shadow-xs flex items-center justify-center text-[#334155] dark:text-slate-300 cursor-pointer hover:border-[#0F52BA]"
            >
              {isAr ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
            </button>

            <div
              ref={quickStripRef}
              data-testid="copilot-quick-strip"
              onMouseDown={(e) => {
                const el = quickStripRef.current;
                if (!el) return;
                isDraggingRef.current = true;
                dragStartXRef.current = e.pageX - el.offsetLeft;
                dragScrollLeftRef.current = el.scrollLeft;
              }}
              onMouseLeave={() => {
                isDraggingRef.current = false;
              }}
              onMouseUp={() => {
                isDraggingRef.current = false;
              }}
              onMouseMove={(e) => {
                const el = quickStripRef.current;
                if (!isDraggingRef.current || !el) return;
                e.preventDefault();
                const x = e.pageX - el.offsetLeft;
                el.scrollLeft = dragScrollLeftRef.current - (x - dragStartXRef.current);
              }}
              className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto scrollbar-none px-1 cursor-grab active:cursor-grabbing select-none"
            >
              {quickActions.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => void sendMessage(chip.prompt)}
                  data-testid={chip.id}
                  className={`rounded-full px-3 py-1.5 text-[10.5px] font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    chip.highlight
                      ? 'bg-gradient-to-r from-[#0F52BA] to-[#1A66D6] text-white ring-1 ring-blue-400/50 shadow-sm'
                      : chip.tone === 'emerald'
                      ? 'bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 text-[#0A192F] dark:text-slate-200 hover:border-[#008751] hover:text-[#008751]'
                      : 'bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 text-[#0A192F] dark:text-slate-200 hover:border-[#0F52BA] hover:text-[#0F52BA]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => scrollQuickStrip('next')}
              aria-label={isAr ? 'تمرير لليسار' : 'Scroll next'}
              className="shrink-0 w-6 h-6 rounded-full bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 shadow-xs flex items-center justify-center text-[#334155] dark:text-slate-300 cursor-pointer hover:border-[#0F52BA]"
            >
              {isAr ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Input Form & Flying Send Button */}
          <form
            onSubmit={handleSubmit}
            className="relative z-10 p-2.5 bg-white dark:bg-[#0C1D3A] border-t border-slate-100 dark:border-white/10"
          >
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/15 bg-[#F4F7FB] dark:bg-[#061124] focus-within:border-[#0F52BA] focus-within:bg-white dark:focus-within:bg-[#0C1D3A] px-2.5 py-1.5 transition-colors">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                data-testid="copilot-input"
                placeholder={
                  pendingSlot?.awaitingField === 'date'
                    ? isAr
                      ? 'أدخل موعد السداد المتوقع (مثلاً: بعد 5 أيام أو 2026-12-08)...'
                      : 'Enter expected date (e.g. in 5 days or 2026-12-08)...'
                    : pendingSlot?.awaitingField === 'amount'
                    ? isAr
                      ? 'أدخل المبلغ بالريال العُماني (مثلاً: 1,500 ريال)...'
                      : 'Enter OMR amount (e.g. 1,500 OMR)...'
                    : newCustomerSubStep === 'NC_STEP_1_NAME_CR'
                    ? isAr
                      ? 'اكتب اسم الشركة ورقم السجل التجاري...'
                      : 'Enter company name & Omani CR...'
                    : newCustomerSubStep
                    ? isAr
                      ? 'أدخل بيانات هذه الخطوة بالريال العُماني...'
                      : 'Enter figures in OMR for this step...'
                    : persona === 'onboarding'
                    ? isAr
                      ? 'اختر مساراً أعلاه أو أدخل السجل التجاري...'
                      : 'Pick a path above or enter CR number...'
                    : isAr
                    ? 'اسأل الوكيل أو اطلب التنفيذ التلقائي...'
                    : 'Ask the agent or delegate a task...'
                }
                className="flex-1 min-w-0 bg-transparent text-[16px] sm:text-[12px] font-medium text-[#0A192F] dark:text-white placeholder:text-slate-400 focus:outline-none"
              />

              <button
                type="submit"
                disabled={isLoading || !input.trim()}
                aria-label={isAr ? 'إرسال' : 'Send'}
                data-testid="copilot-send-btn"
                className="relative h-8 w-8 rounded-xl bg-[#0F52BA] hover:bg-[#0B4F9F] disabled:opacity-75 text-white flex items-center justify-center overflow-hidden shrink-0 transition-colors cursor-pointer"
              >
                {isLoading ? (
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                ) : (
                  <Send
                    className={`w-3.5 h-3.5 -scale-x-100 transition-all duration-200 ${
                      isFlyingSend
                        ? '-translate-x-3 -translate-y-3 scale-75 opacity-0 -rotate-12'
                        : 'translate-x-0 translate-y-0 scale-100 opacity-100 rotate-0'
                    }`}
                  />
                )}
              </button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
