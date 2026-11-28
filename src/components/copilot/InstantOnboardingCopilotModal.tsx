import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  CopilotAction,
  CopilotChatResponse,
  CopilotMessage,
  CopilotOnboardingStep,
  Locale,
} from '../../types/seola';
import { playChime } from './playChime';
import { InChatCoverageCalculator } from './InChatCoverageCalculator';

interface InstantOnboardingCopilotModalProps {
  locale: Locale;
  isOpen: boolean;
  onClose: () => void;
  onExecuteAction: (action: CopilotAction) => Promise<void>;
  onTriggerSpotlight: (elementId: string, hint: string) => void;
}

/**
 * Dedicated Second Chatbot launched via "ابدأ بثوانٍ مع وكيل الذكاء الاصطناعي"
 * for instant Conversational CR Onboarding & NBO Account Connection.
 */
export function InstantOnboardingCopilotModal({
  locale,
  isOpen,
  onClose,
  onExecuteAction,
  onTriggerSpotlight,
}: InstantOnboardingCopilotModalProps) {
  const isAr = locale === 'ar';
  const [muted, setMuted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isFlyingSend, setIsFlyingSend] = useState(false);
  const [input, setInput] = useState('');
  const [onboardingStep, setOnboardingStep] = useState<CopilotOnboardingStep>('AWAITING_CR');
  const [pendingCr, setPendingCr] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const endRef = useRef<HTMLDivElement>(null);

  const buildInitialGreeting = (): CopilotMessage => ({
    id: `onb-welcome-${Date.now()}`,
    sender: 'assistant',
    text: isAr
      ? 'أهلاً بك في بوابة البدء الفوري لـ Seola AI! أدخل رقم السجل التجاري العُماني (CR) مثل 1482910 أو اختر من الخيارات أدناه لاستخراج بيانات شركتك ورصيد NBO والدخول خلال ثوانٍ.'
      : 'Welcome to Seola AI Instant Start! Enter your Omani CR number (e.g. 1482910) or pick an option below to extract your company profile & NBO balance in seconds.',
    timestamp: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    suggestions: isAr
      ? [
          '1482910 — شركة البناء الحديث للمقاولات (سالم)',
          '2094418 — شركة الموج الأزرق للخدمات اللوجستية',
          '3158890 — تسجيل منشأة عُمانية جديدة',
        ]
      : [
          "1482910 — Salem's Modern Contracting Co.",
          '2094418 — BlueWave Maritime Logistics',
          '3158890 — Register a new Omani SME',
        ],
  });

  useEffect(() => {
    if (isOpen) {
      setOnboardingStep('AWAITING_CR');
      setPendingCr(undefined);
      setMessages([buildInitialGreeting()]);
      playChime(muted);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, locale]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      endRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    });
    return () => cancelAnimationFrame(id);
  }, [messages, isLoading]);

  if (!isOpen) return null;

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading) return;

    const userMsg: CopilotMessage = {
      id: `onb-u-${Date.now()}`,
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
            pathname: '/login',
            view: 'login',
            contextRole: 'onboarding',
            onboardingStep,
            pendingCr,
            locale,
          },
          history: nextHistory.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });
      const data = (await res.json()) as CopilotChatResponse;
      setOnboardingStep(data.nextOnboardingStep || 'AWAITING_CR');
      setPendingCr(data.pendingCr);

      setMessages((prev) => [
        ...prev,
        {
          id: `onb-b-${Date.now()}`,
          sender: 'assistant',
          text: data.reply,
          timestamp: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          action: data.action,
          suggestions: data.suggestions,
          showCalculator: data.showCalculator,
        },
      ]);
      playChime(muted);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleExecute = async (action: CopilotAction) => {
    playChime(muted);
    await onExecuteAction(action);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'ابدأ بثوانٍ مع وكيل الذكاء الاصطناعي' : 'Start in Seconds with AI Agent'}
      data-testid="instant-onboarding-chatbot-modal"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#061124]/55 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-md h-[76dvh] max-h-[560px] rounded-[26px] border border-blue-100 dark:border-blue-900/50 bg-white dark:bg-[#0C1D3A] text-[#0A192F] dark:text-slate-50 shadow-[0_20px_50px_rgba(15,82,186,0.22),0_10px_25px_rgba(0,0,0,0.08)] ring-1 ring-[#0F52BA]/15 flex flex-col overflow-hidden">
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

        {/* Header */}
        <div className="relative z-10 px-4 py-3.5 border-b border-slate-100 dark:border-white/10 flex items-center justify-between gap-2 bg-white/85 dark:bg-[#0C1D3A]/90">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-gradient-to-br from-[#0F52BA] to-[#008751] text-white flex items-center justify-center shadow-md shrink-0">
              <UserPlus className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-[12.5px] font-bold text-[#0A192F] dark:text-white truncate">
                  {isAr ? 'ابدأ بثوانٍ مع وكيل سيولة' : 'Start in Seconds with Seola AI'}
                </h3>
                <span className="text-[8.5px] font-bold px-2 py-0.5 rounded-full border border-[#008751]/30 bg-[#ECFDF5] dark:bg-[#052E1F] text-[#008751] dark:text-emerald-300">
                  {isAr ? 'التسجيل المحادثي CR' : 'CR Onboarding'}
                </span>
              </div>
              <p className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {isAr
                  ? 'استخراج بيانات المنشأة وربط NBO والدخول الآلي'
                  : 'Instant Omani CR extraction & NBO workspace launch'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="h-7 w-7 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] flex items-center justify-center cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setOnboardingStep('AWAITING_CR');
                setPendingCr(undefined);
                setMessages([buildInitialGreeting()]);
              }}
              aria-label="Reset"
              className="h-7 w-7 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isAr ? 'إغلاق' : 'Close'}
              className="h-7 w-7 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] flex items-center justify-center hover:text-[#D91E2A] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-none px-3.5 py-3 space-y-3">
          {messages.map((msg, msgIndex) => {
            const isUser = msg.sender === 'user';
            const isLatestMessage = msgIndex === messages.length - 1;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}
              >
                <div
                  className={`max-w-[90%] px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                    isUser
                      ? 'bg-[#0A192F] text-white rounded-2xl rounded-tr-xs'
                      : 'bg-[#F4F7FB] dark:bg-[#102548] border border-blue-100/90 dark:border-blue-900/60 text-[#0A192F] dark:text-slate-100 rounded-2xl rounded-tl-xs'
                  }`}
                >
                  <div>{msg.text}</div>

                  {msg.action && (
                    <div className="mt-2.5 rounded-xl border border-blue-200 dark:border-blue-800/60 bg-white dark:bg-[#0C1D3A] p-2.5 space-y-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-[#0F52BA] dark:text-blue-300">
                        <Target className="w-3.5 h-3.5" />
                        <span>{isAr ? 'تنفيذ فوري' : 'Instant Action'}</span>
                      </span>
                      <div className="text-xs font-extrabold">
                        {isAr ? msg.action.labelAr : msg.action.labelEn}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleExecute(msg.action!)}
                        data-testid="onboarding-modal-execute-btn"
                        className="gl-shimmer-iridescent-action-btn w-full py-2 px-3 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>{isAr ? msg.action.labelAr : msg.action.labelEn}</span>
                      </button>
                    </div>
                  )}

                  {msg.showCalculator && (
                    <InChatCoverageCalculator
                      locale={locale}
                      onSpotlightApproval={() => {
                        onClose();
                        onTriggerSpotlight(
                          'zone-oversight',
                          isAr ? 'بوابة الاعتماد المزدوج' : 'Dual Approval Gate'
                        );
                      }}
                    />
                  )}
                </div>

                <span className="mt-1 px-1 text-[8.5px] font-mono text-slate-400">
                  {msg.timestamp}
                </span>

                {!isUser && isLatestMessage && msg.suggestions && msg.suggestions.length > 0 && (
                  <div className="mt-1.5 w-full max-w-[90%] space-y-1.5">
                    {msg.suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void sendMessage(s)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#061124] hover:border-[#0F52BA] hover:bg-blue-50/70 dark:hover:bg-[#102548] text-[11px] font-bold text-start transition-colors cursor-pointer"
                      >
                        <span>{s}</span>
                        <span className="font-mono text-[#0F52BA] dark:text-blue-300">↵</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {isLoading && (
            <div className="flex flex-col items-end">
              <div className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-2xl rounded-tl-xs bg-[#F4F7FB] dark:bg-[#102548] border border-blue-100/90 text-[11px] font-bold text-[#0F52BA]">
                <Sparkles className="w-3.5 h-3.5 animate-spin" />
                <span>
                  {isAr
                    ? 'جاري استخراج بيانات السجل التجاري وحساب NBO...'
                    : 'Extracting Omani CR & NBO balance...'}
                </span>
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={handleSubmit}
          className="relative z-10 p-3 bg-white dark:bg-[#0C1D3A] border-t border-slate-100 dark:border-white/10"
        >
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/15 bg-[#F4F7FB] dark:bg-[#061124] focus-within:border-[#0F52BA] focus-within:bg-white px-2.5 py-1.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              data-testid="onboarding-modal-input"
              placeholder={
                isAr
                  ? 'اكتب رقم السجل التجاري (مثلاً 1482910)...'
                  : 'Enter Commercial Registration (e.g. 1482910)...'
              }
              className="flex-1 min-w-0 bg-transparent text-[16px] sm:text-[12px] font-medium text-[#0A192F] dark:text-white placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              aria-label={isAr ? 'إرسال' : 'Send'}
              data-testid="onboarding-modal-send-btn"
              className="relative h-8 w-8 rounded-xl bg-[#0F52BA] hover:bg-[#0B4F9F] disabled:opacity-75 text-white flex items-center justify-center overflow-hidden shrink-0 cursor-pointer"
            >
              <Send
                className={`w-3.5 h-3.5 -scale-x-100 transition-all duration-200 ${
                  isFlyingSend
                    ? '-translate-x-3 -translate-y-3 scale-75 opacity-0 -rotate-12'
                    : 'translate-x-0 translate-y-0 scale-100 opacity-100 rotate-0'
                }`}
              />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
