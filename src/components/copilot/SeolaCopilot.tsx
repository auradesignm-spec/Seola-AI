import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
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
  CompanyWorkspaceState,
  CopilotAction,
  CopilotChatResponse,
  CopilotMessage,
  CopilotOnboardingStep,
  CopilotPersona,
  Locale,
} from '../../types/seola';
import { computeLiquidityForecast } from '../../engine/seolaMath';
import { playChime } from './playChime';
import { InChatCoverageCalculator } from './InChatCoverageCalculator';

interface SeolaCopilotProps {
  locale: Locale;
  view: AppView;
  session: AuthSession | null;
  activeWorkspace?: CompanyWorkspaceState;
  onExecuteAction: (action: CopilotAction) => Promise<void>;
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
  onExecuteAction,
  onTriggerSpotlight,
}: SeolaCopilotProps) {
  const isAr = locale === 'ar';

  const persona: CopilotPersona =
    view !== 'workspace'
      ? 'onboarding'
      : session?.role === 'BANK_OFFICER'
      ? 'bank_officer'
      : 'sme_owner';

  const hasDeficit = activeWorkspace
    ? computeLiquidityForecast(activeWorkspace.company, activeWorkspace.items, 15).rawDeficitOmr > 0
    : true;

  const [isOpen, setIsOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isFlyingSend, setIsFlyingSend] = useState(false);
  const [input, setInput] = useState('');
  const [onboardingStep, setOnboardingStep] = useState<CopilotOnboardingStep>('IDLE');
  const [pendingCr, setPendingCr] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<CopilotMessage[]>([]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const quickStripRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragScrollLeftRef = useRef(0);

  const buildWelcomeMessage = (currentPersona: CopilotPersona): CopilotMessage => {
    const nowTime = new Date().toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });

    if (currentPersona === 'onboarding') {
      return {
        id: `welcome-${Date.now()}`,
        sender: 'assistant',
        text: isAr
          ? 'مرحباً بك في مساعد التسجيل السريع لـ Seola AI وبنك عمان الوطني (NBO). أدخل رقم السجل التجاري (CR) لربط حسابك والبدء خلال ثوانٍ، أو احسب تغطية التمويل فوراً.'
          : 'Welcome to Seola AI & NBO Rapid Onboarding. Enter your Commercial Registration (CR) number to connect your NBO account in seconds, or calculate credit coverage.',
        timestamp: nowTime,
        suggestions: isAr
          ? [
              'تسجيل دخول فوري برقم سجل 1482910',
              'احسب تغطية التمويل بالريال العماني',
              'تسجيل منشأة جديدة برقم سجل 3158890',
            ]
          : [
              'Instant sign-in with CR 1482910',
              'Calculate OMR credit coverage',
              'Register new SME with CR 3158890',
            ],
      };
    }

    if (currentPersona === 'bank_officer') {
      return {
        id: `welcome-${Date.now()}`,
        sender: 'assistant',
        text: isAr
          ? 'أهلاً بك في مساعد الائتمان (NBO / مُزن). التغطية الحالية للفواتير 400.0% مع سداد تلقائي مضمون. كيف أساعدك في مراجعة التسهيل؟'
          : 'Welcome to NBO / Muzn Credit Copilot. Verified invoice coverage stands at 400.0% with auto-sweep enabled. How can I assist your underwriting review?',
        timestamp: nowTime,
        suggestions: isAr
          ? [
              'سلّط الضوء على بوابة الاعتماد المزدوج',
              'افتح حاسبة تغطية التمويل بالريال',
              'عرض سجل التدقيق SHA-256',
            ]
          : [
              'Spotlight Dual Approval Gate',
              'Open OMR Credit Coverage Calculator',
              'Spotlight SHA-256 Audit Log',
            ],
      };
    }

    return {
      id: `welcome-${Date.now()}`,
      sender: 'assistant',
      text: isAr
        ? 'أهلاً بك! أنا المدير المالي الذاتي المرتبط بحسابك في NBO. أستطيع تشغيل خطة حل فجوة الـ 15 يوماً، حساب تغطية التمويل، أو تفعيل مرابحة مُزن الإسلامية.'
        : 'Welcome! I am your autonomous NBO Financial Copilot. I can help resolve the 15-day liquidity gap, compute OMR coverage, or switch to Muzn Islamic mode.',
      timestamp: nowTime,
      suggestions: isAr
        ? [
            'حل عجز الرواتب بضغطة زر',
            'احسب تغطية التمويل بالريال العماني',
            'تفعيل مرابحة مُزن وحماية VIP',
          ]
        : [
            'Resolve WPS payroll gap now',
            'Calculate OMR credit coverage',
            'Switch to Muzn Islamic & VIP protection',
          ],
    };
  };

  useEffect(() => {
    setMessages([buildWelcomeMessage(persona)]);
    setOnboardingStep('IDLE');
    setPendingCr(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persona, locale]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    });
    return () => cancelAnimationFrame(id);
  }, [messages, isLoading, isOpen]);

  const toggleOpen = () => {
    const next = !isOpen;
    setIsOpen(next);
    if (next) playChime(muted);
  };

  const resetChat = () => {
    setOnboardingStep('IDLE');
    setPendingCr(undefined);
    setMessages([buildWelcomeMessage(persona)]);
    playChime(muted);
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading) return;

    const userMsg: CopilotMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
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
            pendingCr,
            locale,
            companyId: activeWorkspace?.company.id,
          },
          history: nextHistory.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });

      const data = (await res.json()) as CopilotChatResponse;
      setOnboardingStep(data.nextOnboardingStep || 'IDLE');
      setPendingCr(data.pendingCr);

      const botMsg: CopilotMessage = {
        id: `bot-${Date.now()}`,
        sender: 'assistant',
        text: data.reply,
        timestamp: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        action: data.action,
        suggestions: data.suggestions,
        showCalculator: data.showCalculator,
      };
      setMessages((prev) => [...prev, botMsg]);
      playChime(muted);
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

  const handleActionClick = async (action: CopilotAction) => {
    playChime(muted);
    await onExecuteAction(action);
  };

  const quickActions: QuickActionChip[] =
    persona === 'onboarding'
      ? [
          {
            id: 'qa-cr-1482910',
            label: isAr ? 'تسجيل دخول فوري CR 1482910' : 'Instant Login CR 1482910',
            prompt: isAr ? '1482910' : '1482910',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-calc',
            label: isAr ? 'حاسبة تغطية OMR' : 'OMR Coverage Calc',
            prompt: isAr ? 'احسب تغطية التمويل بالريال العماني' : 'Calculate OMR credit coverage',
            tone: 'emerald',
          },
          {
            id: 'qa-new-cr',
            label: isAr ? 'منشأة جديدة' : 'Register New SME',
            prompt: isAr ? 'أريد تسجيل منشأة جديدة' : 'Register a new SME establishment',
            tone: 'blue',
          },
        ]
      : [
          {
            id: 'qa-resolve',
            label: isAr ? 'حل عجز الرواتب بضغطة زر' : 'Auto-Resolve WPS Gap',
            prompt: isAr ? 'حل عجز الرواتب بضغطة زر' : 'Resolve WPS payroll gap now',
            highlight: true,
            tone: 'blue',
          },
          {
            id: 'qa-calc',
            label: isAr ? 'حاسبة السيولة OMR' : 'OMR Calculator',
            prompt: isAr ? 'احسب تغطية التمويل بالريال العماني' : 'Calculate OMR credit coverage',
            tone: 'emerald',
          },
          {
            id: 'qa-oversight',
            label: isAr ? 'الاعتماد المزدوج' : 'Dual Approval',
            prompt: isAr ? 'انتقل إلى بوابة الاعتماد المزدوج' : 'Spotlight Dual Approval Gate',
            tone: 'blue',
          },
          {
            id: 'qa-muzn',
            label: isAr ? 'مرابحة مُزن و VIP' : 'Muzn & VIP',
            prompt: isAr ? 'تفعيل مرابحة مُزن وحماية VIP' : 'Switch to Muzn & VIP protection',
            tone: 'emerald',
          },
          {
            id: 'qa-invoice',
            label: isAr ? '+ إضافة فاتورة' : '+ Add Invoice',
            prompt: isAr ? 'كيف أضيف فاتورة جديدة؟' : 'How do I upload a new invoice?',
            tone: 'blue',
          },
          {
            id: 'qa-audit',
            label: isAr ? 'سجل SHA-256' : 'SHA-256 Audit',
            prompt: isAr ? 'عرض سجل التدقيق SHA-256' : 'Spotlight SHA-256 Governance Audit',
            tone: 'emerald',
          },
        ];

  const personaConfig =
    persona === 'onboarding'
      ? {
          gradient: 'from-[#0F52BA] to-[#008751]',
          badge: isAr ? 'مساعد التسجيل السريع (CR Onboarding)' : 'Rapid CR Onboarding Copilot',
          title: isAr ? 'مساعد سيولة للبدء الفوري' : 'Seola Instant Onboarding',
          subtitle: isAr
            ? 'ربط السجل التجاري العُماني وحساب NBO في ثوانٍ'
            : 'Link Omani CR & NBO telemetry in seconds',
          Icon: UserPlus,
        }
      : persona === 'bank_officer'
      ? {
          gradient: 'from-[#0A2540] to-[#334155]',
          badge: isAr ? 'مساعد الائتمان • NBO / مُزن' : 'Credit Copilot • NBO / Muzn',
          title: isAr ? 'مساعد ائتمان NBO ومُزن' : 'NBO / Muzn Credit Copilot',
          subtitle: isAr
            ? 'تحليل تغطية الفواتير ومخاطر السداد التلقائي'
            : 'Receivables collateral & auto-sweep risk review',
          Icon: Landmark,
        }
      : {
          gradient: 'from-[#0F52BA] to-[#0A2540]',
          badge: isAr ? 'المدير المالي الذاتي • NBO' : 'Autonomous CFO • NBO',
          title: isAr ? 'مساعد سيولة الذكي' : 'Seola AI Financial Copilot',
          subtitle: isAr
            ? 'تحليل فجوة الـ 15 يوماً، VIP، وصيغة مُزن الإسلامية'
            : '15-day gap defense, VIP protection & Muzn mode',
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
          className="no-print fixed z-50 start-2 end-2 w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] bottom-[4.5rem] h-[68dvh] sm:start-auto sm:bottom-22 sm:end-6 sm:w-[385px] sm:max-w-[385px] sm:h-[510px] max-h-[540px] rounded-[26px] border border-blue-100 dark:border-blue-900/50 bg-white dark:bg-[#0C1D3A] text-[#0A192F] dark:text-slate-50 shadow-[0_20px_50px_rgba(15,82,186,0.16),0_10px_25px_rgba(0,0,0,0.06)] ring-1 ring-[#0F52BA]/10 flex flex-col overflow-hidden"
        >
          {/* Top 2px NBO Shimmer Accent */}
          <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#0F52BA] to-transparent shrink-0" />

          {/* Ambient Corner Blurs (NBO Flame Inspired) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-10 -start-10 w-36 h-36 rounded-full bg-blue-100/60 dark:bg-blue-700/15 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -end-12 w-32 h-32 rounded-full bg-emerald-100/45 dark:bg-emerald-700/10 blur-2xl"
          />

          {/* Context-Aware NBO Persona Header */}
          <div className="relative z-10 px-4 py-3 border-b border-slate-100 dark:border-white/10 flex items-center justify-between gap-2 bg-white/80 dark:bg-[#0C1D3A]/85 backdrop-blur-md">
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
                aria-label={isAr ? 'إعادة ضبط المحادثة' : 'Reset conversation'}
                data-testid="copilot-reset-btn"
                className="h-7 w-7 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] text-[#334155] dark:text-slate-200 flex items-center justify-center hover:border-[#0F52BA] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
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

          {/* Messages Stream */}
          <div className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3.5 py-3 space-y-3">
            {messages.map((msg, msgIndex) => {
              const isUser = msg.sender === 'user';
              const isLatestMessage = msgIndex === messages.length - 1;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col min-w-0 ${isUser ? 'items-start' : 'items-end'}`}
                >
                  <div
                    className={`max-w-[90%] min-w-0 px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line break-words ${
                      isUser
                        ? 'bg-[#0A192F] text-white rounded-2xl rounded-tr-xs'
                        : 'bg-[#F4F7FB] dark:bg-[#102548] border border-blue-100/90 dark:border-blue-900/60 text-[#0A192F] dark:text-slate-100 rounded-2xl rounded-tl-xs'
                    }`}
                  >
                    <div>{msg.text}</div>

                    {/* Inline Action Card with NBO Shimmer Button */}
                    {msg.action && (
                      <div className="mt-2.5 rounded-xl border border-blue-200 dark:border-blue-800/60 bg-white dark:bg-[#0C1D3A] p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#0F52BA] dark:text-blue-300">
                            <Target className="w-3.5 h-3.5 shrink-0" />
                            <span>{isAr ? 'تنفيذ فوري' : 'Instant Action'}</span>
                          </span>
                        </div>
                        <div className="text-xs font-extrabold text-[#0A192F] dark:text-white">
                          {isAr ? msg.action.labelAr : msg.action.labelEn}
                        </div>
                        <p className="text-[10.5px] text-[#334155] dark:text-slate-300 leading-snug">
                          {isAr ? msg.action.descAr : msg.action.descEn}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleActionClick(msg.action!)}
                          data-testid="copilot-action-execute-btn"
                          className="gl-shimmer-iridescent-action-btn w-full py-2 px-3 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current shrink-0" />
                          <span>{isAr ? msg.action.labelAr : msg.action.labelEn}</span>
                        </button>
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
                    <div className="mt-1.5 w-full max-w-[90%] space-y-1.5">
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
                      ? 'جاري تحليل التدفقات وبيانات NBO...'
                      : 'Analyzing NBO cashflow & guardrails...'}
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Draggable Quick Actions Strip */}
          <div className="relative z-10 border-t border-slate-100 dark:border-white/10 bg-[#F4F7FB]/95 dark:bg-[#061124]/95 py-2 px-2 flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollQuickStrip('prev')}
              aria-label="Scroll quick actions"
              className="w-6 h-6 rounded-full bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 flex items-center justify-center text-[#334155] dark:text-slate-300 shrink-0 cursor-pointer"
            >
              {isAr ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
            </button>

            <div
              ref={quickStripRef}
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
              className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto scrollbar-none cursor-grab active:cursor-grabbing select-none"
            >
              {quickActions.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => void sendMessage(chip.prompt)}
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
              aria-label="Scroll quick actions"
              className="w-6 h-6 rounded-full bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 flex items-center justify-center text-[#334155] dark:text-slate-300 shrink-0 cursor-pointer"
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
                  persona === 'onboarding'
                    ? isAr
                      ? 'أدخل رقم السجل التجاري (مثلاً 1482910)...'
                      : 'Enter Omani CR number (e.g. 1482910)...'
                    : isAr
                    ? 'اسأل عن السيولة أو احسب تغطية القرض...'
                    : 'Ask about 15d cashflow or OMR coverage...'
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
