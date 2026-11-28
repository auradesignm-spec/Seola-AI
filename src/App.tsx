import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AgentTaskResolution,
  AppView,
  AuthSession,
  CashflowItem,
  CompanyGuardrails,
  CompanyWorkspaceState,
  CopilotAction,
  Locale,
  ThemeMode,
  TrackMode,
  WorkspaceTab,
} from './types/seola';
import { createInitialWorkspaces } from './data/seedData';
import { computeAgentAlertSummary, type AgentToastMessage } from './engine/agentAlerts';
import { formatOmr } from './engine/seolaMath';
import { CloudMesh } from './components/CloudMesh';
import { LandingHeader } from './components/LandingHeader';
import { HeroSection } from './components/HeroSection';
import { LandingSections } from './components/LandingSections';
import { PortalLoginView } from './components/PortalLoginView';
import { WorkspaceApp } from './components/workspace/WorkspaceApp';
import { SeolaCopilot } from './components/copilot/SeolaCopilot';
import { InstantOnboardingCopilotModal } from './components/copilot/InstantOnboardingCopilotModal';
import { SpotlightOverlay, type ActiveSpotlight } from './components/copilot/SpotlightOverlay';

export default function App() {
  const [locale, setLocale] = useState<Locale>('ar');
  const [theme, setTheme] = useState<ThemeMode>('day');
  const [track, setTrack] = useState<TrackMode>('sme');
  const [view, setView] = useState<AppView>('landing');
  const [session, setSession] = useState<AuthSession | null>(null);

  const [workspaces, setWorkspaces] = useState<Record<string, CompanyWorkspaceState>>(
    createInitialWorkspaces
  );
  const [activeCompanyId, setActiveCompanyId] = useState<string>('salem-contracting');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('zone-agent');
  const [agentResolutions, setAgentResolutions] = useState<Record<string, AgentTaskResolution[]>>(
    {}
  );
  const [toasts, setToasts] = useState<AgentToastMessage[]>([]);
  const [liveMonitorEnabled, setLiveMonitorEnabled] = useState<boolean>(true);
  const [isOnboardingCopilotOpen, setIsOnboardingCopilotOpen] = useState<boolean>(false);
  const [activeSpotlight, setActiveSpotlight] = useState<ActiveSpotlight | null>(null);
  const spotlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spotlightElRef = useRef<HTMLElement | null>(null);

  // Sync RTL/LTR & Midnight Dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.dir = locale === 'ar' ? 'rtl' : 'ltr';
    root.lang = locale;
  }, [locale]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'midnight') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const pushToast = useCallback((toast: Omit<AgentToastMessage, 'id' | 'timestamp'>) => {
    const id = `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const entry: AgentToastMessage = {
      ...toast,
      id,
      timestamp: new Date().toISOString(),
    };
    setToasts((prev) => [entry, ...prev].slice(0, 2));
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const emitWorkspaceScanToast = useCallback(
    (ws: CompanyWorkspaceState) => {
      const summary = computeAgentAlertSummary(ws);
      if (summary.hasLiquidityGap) {
        pushToast({
          severity: 'critical',
          titleAr: `تنبيه فجوة سيولة قادمة (${ws.company.nameAr})`,
          titleEn: `Upcoming Liquidity Gap Detected (${ws.company.nameEn})`,
          bodyAr: `رصد الوكيل عجزاً متوقعاً بقيمة \u2066-${formatOmr(summary.rawDeficitOmr)}\u2069 خلال 15 يوماً. اضغط "حل أزمة السيولة الآن" للتعامل الفوري.`,
          bodyEn: `Agent flagged a -${formatOmr(summary.rawDeficitOmr)} deficit within 15 days. Click One-Click Rescue to resolve.`,
          targetTab: 'zone-agent',
        });
      } else if (summary.pendingApprovalsCount > 0) {
        pushToast({
          severity: 'warning',
          titleAr: `${summary.pendingApprovalsCount} موافقات بشرية بانتظار التوقيع`,
          titleEn: `${summary.pendingApprovalsCount} Human Approvals Pending`,
          bodyAr: 'يوجد مقترح تمويل جسر مهيأ في بوابة الاعتماد المزدوج.',
          bodyEn: 'A staged bridge financing proposal is awaiting human sign-off.',
          targetTab: 'zone-oversight',
        });
      }
    },
    [pushToast]
  );

  const handleAuthenticated = useCallback(
    (newSession: AuthSession, serverWorkspaces: Record<string, CompanyWorkspaceState>) => {
      setSession(newSession);
      setWorkspaces(serverWorkspaces);
      setActiveCompanyId(newSession.companyId);
      setActiveTab('zone-agent');
      setView('workspace');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      const ws = serverWorkspaces[newSession.companyId];
      if (ws) {
        emitWorkspaceScanToast(ws);
      }
    },
    [emitWorkspaceScanToast]
  );

  const clearSpotlight = useCallback(() => {
    if (spotlightTimerRef.current) {
      clearTimeout(spotlightTimerRef.current);
      spotlightTimerRef.current = null;
    }
    if (spotlightElRef.current) {
      spotlightElRef.current.classList.remove('seola-spotlight-ring');
      spotlightElRef.current = null;
    }
    setActiveSpotlight(null);
  }, []);

  const triggerSpotlight = useCallback(
    (elementId: string, hint: string) => {
      clearSpotlight();
      if (typeof document === 'undefined') return;

      const applyRing = () => {
        const target = document.getElementById(elementId);
        if (!target) return false;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('seola-spotlight-ring');
        spotlightElRef.current = target;
        setActiveSpotlight({ elementId, hint });
        spotlightTimerRef.current = setTimeout(() => {
          clearSpotlight();
        }, 8000);
        return true;
      };

      if (!applyRing()) {
        setTimeout(() => {
          applyRing();
        }, 250);
      }
    },
    [clearSpotlight]
  );

  // Clean up ?spotlight=...&hint=... URL parameters when landing or switching views
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const spotlightId = params.get('spotlight');
    const hint = params.get('hint');
    if (spotlightId) {
      setTimeout(() => {
        triggerSpotlight(spotlightId, hint || (locale === 'ar' ? 'العنصر المطلوب هنا' : 'Target control highlighted'));
      }, 250);
      params.delete('spotlight');
      params.delete('hint');
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`
      );
    }
  }, [view, triggerSpotlight, locale]);

  // Support direct portal bootstrap when ?autostart=1 is explicitly provided
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') !== '1' || session) return;

    fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'dual', identifier: '1482910' }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.session && data?.workspaces) {
          handleAuthenticated(data.session, data.workspaces);
        } else {
          setView('login');
        }
      })
      .catch(() => setView('login'));
  }, [session, handleAuthenticated]);

  // Active banking agent monitor heartbeat for pending approvals & upcoming liquidity gaps
  useEffect(() => {
    if (view !== 'workspace' || !session || !liveMonitorEnabled) return;
    const interval = setInterval(() => {
      const ws = workspaces[activeCompanyId];
      if (!ws) return;
      const summary = computeAgentAlertSummary(ws);
      if (summary.pendingApprovalsCount > 0) {
        pushToast({
          severity: 'warning',
          titleAr: `تذكير الاعتماد المزدوج (${summary.pendingApprovalsCount} معلق)`,
          titleEn: `Dual-Oversight Reminder (${summary.pendingApprovalsCount} Pending)`,
          bodyAr: 'مقترح جسر السيولة في طابور الاعتماد البشري لدى بنك عمان الوطني ومُزن.',
          bodyEn: 'Staged bridge financing facility awaits remaining human approval sign-off.',
          targetTab: 'zone-oversight',
        });
      } else if (summary.hasLiquidityGap) {
        pushToast({
          severity: 'critical',
          titleAr: 'مراقبة NBO اللحظية: فجوة رواتب WPS',
          titleEn: 'NBO Live Monitor: WPS Payroll Gap',
          bodyAr: `لا يزال هناك عجز متوقع \u2066-${formatOmr(summary.rawDeficitOmr)}\u2069 خلال 15 يوماً دون خطة مُشغّلة.`,
          bodyEn: `Projected 15-day deficit of -${formatOmr(summary.rawDeficitOmr)} requires agent liquidity plan.`,
          targetTab: 'zone-agent',
        });
      }
    }, 16000);
    return () => clearInterval(interval);
  }, [view, session, liveMonitorEnabled, workspaces, activeCompanyId, pushToast]);

  const authedFetch = async (url: string, options: RequestInit = {}) => {
    if (!session) {
      setView('login');
      return null;
    }
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
        ...(options.headers || {}),
      },
    });
    if (res.status === 401) {
      setSession(null);
      setView('login');
      return null;
    }
    return res;
  };

  const handleOpenPortal = () => {
    setView(session ? 'workspace' : 'login');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = () => {
    setSession(null);
    setView('login');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRunAgent = async () => {
    const res = await authedFetch(`/api/workspaces/${activeCompanyId}/run-agent`, {
      method: 'POST',
    });
    if (!res || !res.ok) return;
    const data = await res.json();
    if (data.workspace) {
      const nextWs: CompanyWorkspaceState = data.workspace;
      setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: nextWs }));
      const summary = computeAgentAlertSummary(nextWs);
      pushToast({
        severity: summary.pendingApprovalsCount > 0 ? 'warning' : 'success',
        titleAr:
          summary.pendingApprovalsCount > 0
            ? `تجهيز خطة الإنقاذ — ${summary.pendingApprovalsCount} موافقات مطلوبة`
            : 'تغطية ذاتية مكتملة للسيولة',
        titleEn:
          summary.pendingApprovalsCount > 0
            ? `Liquidity Plan Staged — ${summary.pendingApprovalsCount} Approvals Pending`
            : 'Self-Funded Liquidity Plan Ready',
        bodyAr: nextWs.proposal
          ? `تم إعداد مقترح تمويل بقيمة ${formatOmr(nextWs.proposal.recommendedLoanOmr)} وتخفيف ${formatOmr(nextWs.proposal.rescheduledReliefOmr)} عبر جدولة الموردين.`
          : 'تم تحديث توقعات السيولة لـ 15 يوماً.',
        bodyEn: nextWs.proposal
          ? `Staged ${formatOmr(nextWs.proposal.recommendedLoanOmr)} bridge with ${formatOmr(nextWs.proposal.rescheduledReliefOmr)} supplier relief.`
          : 'Updated 15-day liquidity forecast.',
        targetTab: 'zone-oversight',
      });
    }
  };

  const handleApprove = async (role: 'owner' | 'bank_officer') => {
    const res = await authedFetch(`/api/workspaces/${activeCompanyId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
    if (!res || !res.ok) return;
    const data = await res.json();
    if (data.workspace) {
      const nextWs: CompanyWorkspaceState = data.workspace;
      setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: nextWs }));
      const summary = computeAgentAlertSummary(nextWs);
      if (summary.pendingApprovalsCount === 0 && nextWs.proposal?.ownerStatus === 'EXECUTED') {
        pushToast({
          severity: 'success',
          titleAr: 'تم الصرف الفوري بالاعتماد المزدوج',
          titleEn: 'Facility Executed with Dual Approval',
          bodyAr: `تم صرف \u2066${formatOmr(nextWs.proposal.recommendedLoanOmr)}\u2069 وإغلاق تنبيه الموافقات المعلقة.`,
          bodyEn: `Disbursed ${formatOmr(nextWs.proposal.recommendedLoanOmr)}. All pending approvals cleared.`,
          targetTab: 'zone-oversight',
        });
      } else {
        pushToast({
          severity: 'info',
          titleAr:
            role === 'owner'
              ? 'تم توقيع صاحب المنشأة'
              : 'تم اعتماد موظف ائتمان NBO / مُزن',
          titleEn:
            role === 'owner'
              ? 'SME Owner Approval Recorded'
              : 'Bank Credit Officer Approval Recorded',
          bodyAr: `متبقٍ ${summary.pendingApprovalsCount} اعتماد بشري لإتمام الصرف.`,
          bodyEn: `${summary.pendingApprovalsCount} human approval remaining prior to disbursement.`,
          targetTab: 'zone-oversight',
        });
      }
    }
  };

  const handleSimulatePayment = async (itemId: string) => {
    const res = await authedFetch(`/api/workspaces/${activeCompanyId}/reconcile/${itemId}`, {
      method: 'POST',
    });
    if (!res || !res.ok) return;
    const data = await res.json();
    if (data.workspace) {
      const nextWs: CompanyWorkspaceState = data.workspace;
      setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: nextWs }));
      pushToast({
        severity: 'success',
        titleAr: 'حلقة السداد التلقائي NBO',
        titleEn: 'NBO Auto-Repayment Sweep Complete',
        bodyAr: `تم تحصيل الفاتورة وتحديث الرصيد التشغيلي إلى \u2066${formatOmr(nextWs.company.currentBalanceOmr)}\u2069.`,
        bodyEn: `Invoice settled; operating balance updated to ${formatOmr(nextWs.company.currentBalanceOmr)}.`,
        targetTab: 'zone-governance',
      });
    }
  };

  const handleUpdateGuardrails = async (patch: Partial<CompanyGuardrails>) => {
    const res = await authedFetch(`/api/workspaces/${activeCompanyId}/guardrails`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (!res || !res.ok) return;
    const data = await res.json();
    if (data.workspace) {
      setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: data.workspace }));
      pushToast({
        severity: 'info',
        titleAr: 'تم تحديث ضوابط الوكيل البرمجية',
        titleEn: 'Programmable Guardrails Updated',
        bodyAr: 'تُطبّق القيود الجديدة فوراً على التوصيات القادمة.',
        bodyEn: 'Updated policy caps take effect immediately on agent scans.',
      });
    }
  };

  const handleApplyQuickChip = async (patch: Partial<CompanyGuardrails>) => {
    const guardRes = await authedFetch(`/api/workspaces/${activeCompanyId}/guardrails`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (!guardRes || !guardRes.ok) return;
    const runRes = await authedFetch(`/api/workspaces/${activeCompanyId}/run-agent`, {
      method: 'POST',
    });
    if (runRes && runRes.ok) {
      const runData = await runRes.json();
      if (runData.workspace) {
        setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: runData.workspace }));
        pushToast({
          severity: 'info',
          titleAr: 'تعديل ذكي وتحديث خطة الإنقاذ',
          titleEn: 'Smart Chip Applied & Plan Re-Staged',
          bodyAr: 'تم تطبيق التعديل على ضوابط الحوكمة وإعادة تجهيز مقترح التمويل فوراً.',
          bodyEn: 'Guardrail updated and rescue proposal recalculated automatically.',
          targetTab: 'zone-agent',
        });
        return;
      }
    }
    const guardData = await guardRes.json();
    if (guardData.workspace) {
      setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: guardData.workspace }));
    }
  };

  const handleAddLedgerItem = async (newItem: Omit<CashflowItem, 'id'>) => {
    const res = await authedFetch(`/api/workspaces/${activeCompanyId}/items`, {
      method: 'POST',
      body: JSON.stringify(newItem),
    });
    if (!res || !res.ok) return;
    const data = await res.json();
    if (data.workspace) {
      const nextWs: CompanyWorkspaceState = data.workspace;
      setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: nextWs }));
      emitWorkspaceScanToast(nextWs);
    }
  };

  const handleSyncCoreFeed = async () => {
    const res = await authedFetch(`/api/workspaces/${activeCompanyId}/sync`, {
      method: 'POST',
    });
    if (!res || !res.ok) return;
    const data = await res.json();
    if (data.workspace) {
      const nextWs: CompanyWorkspaceState = data.workspace;
      setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: nextWs }));
      pushToast({
        severity: 'info',
        titleAr: 'مزامنة كشوفات بنك عمان الوطني',
        titleEn: 'NBO Core Feed Synchronized',
        bodyAr: `تم تحديث الرصيد إلى ${formatOmr(nextWs.company.currentBalanceOmr)}.`,
        bodyEn: `Operating balance synced at ${formatOmr(nextWs.company.currentBalanceOmr)}.`,
      });
    }
  };

  const handleResolveAiTask = async (prompt: string): Promise<{ error?: string }> => {
    try {
      const res = await authedFetch('/api/agent/resolve', {
        method: 'POST',
        body: JSON.stringify({
          companyId: activeCompanyId,
          prompt,
          locale,
        }),
      });
      if (!res) {
        return { error: locale === 'ar' ? 'انتهت الجلسة، يرجى تسجيل الدخول.' : 'Session expired.' };
      }
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || 'AI resolution failed' };
      }
      if (data.workspace) {
        setWorkspaces((prev) => ({ ...prev, [activeCompanyId]: data.workspace }));
      }
      if (data.resolution) {
        setAgentResolutions((prev) => ({
          ...prev,
          [activeCompanyId]: [data.resolution, ...(prev[activeCompanyId] || [])],
        }));
      }
      return {};
    } catch {
      return {
        error:
          locale === 'ar'
            ? 'تعذر الاتصال بمحرك الذكاء الاصطناعي في الخادم.'
            : 'Unable to reach AI task resolution endpoint.',
      };
    }
  };

  const handleExecuteCopilotAction = useCallback(
    async (action: CopilotAction) => {
      const hint =
        (locale === 'ar' ? action.spotlightHintAr : action.spotlightHintEn) ||
        (locale === 'ar' ? action.descAr : action.descEn);

      if (action.autoLoginCr) {
        try {
          const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'dual', identifier: action.autoLoginCr }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.session && data.workspaces) {
              handleAuthenticated(data.session, data.workspaces);
              if (action.targetElementId) {
                setTimeout(() => triggerSpotlight(action.targetElementId!, hint), 350);
              }
              return;
            }
          }
        } catch {
          // Fall through cleanly
        }
      }

      if (action.autoRegisterCompany) {
        try {
          const res = await fetch('/api/auth/register-sme', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              nameAr: action.autoRegisterCompany.nameAr,
              nameEn: action.autoRegisterCompany.nameEn,
              crNumber: action.autoRegisterCompany.crNumber,
              ownerEmail: `finance@${action.autoRegisterCompany.crNumber}.om`,
              openingBalanceOmr: action.autoRegisterCompany.openingBalanceOmr,
              pin: '2040',
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.session && data.workspaces) {
              handleAuthenticated(data.session, data.workspaces);
              if (action.targetElementId) {
                setTimeout(() => triggerSpotlight(action.targetElementId!, hint), 350);
              }
              return;
            }
          }
        } catch {
          // Fall through cleanly
        }
      }

      if (action.targetView && action.targetView !== view) {
        if (action.targetView === 'workspace' && !session) {
          setView('login');
          return;
        }
        if (typeof window !== 'undefined' && action.targetElementId) {
          const nextUrl = `${window.location.pathname}?spotlight=${encodeURIComponent(
            action.targetElementId
          )}&hint=${encodeURIComponent(hint)}`;
          window.history.replaceState({}, '', nextUrl);
        }
        setView(action.targetView);
        return;
      }

      if (action.targetElementId) {
        triggerSpotlight(action.targetElementId, hint);
      }
    },
    [locale, view, session, handleAuthenticated, triggerSpotlight]
  );

  return (
    <div className="min-h-screen relative text-[#182436] dark:text-slate-200 transition-colors duration-300">
      <CloudMesh track={track} />

      <SpotlightOverlay
        locale={locale}
        spotlight={activeSpotlight}
        onRefocus={() => {
          if (activeSpotlight) {
            triggerSpotlight(activeSpotlight.elementId, activeSpotlight.hint);
          }
        }}
        onDismiss={clearSpotlight}
      />

      <LandingHeader
        locale={locale}
        theme={theme}
        view={view}
        session={session}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onToggleTheme={() => setTheme((m) => (m === 'day' ? 'midnight' : 'day'))}
        onChangeView={(nextView) => {
          if (nextView === 'workspace' && !session) {
            setView('login');
          } else {
            setView(nextView);
          }
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {view === 'landing' && (
        <main>
          <HeroSection
            locale={locale}
            track={track}
            onChangeTrack={setTrack}
            onLaunchWorkspace={handleOpenPortal}
            onOpenOnboardingCopilot={() => setIsOnboardingCopilotOpen(true)}
          />
          <LandingSections
            locale={locale}
            track={track}
            onLaunchWorkspace={handleOpenPortal}
          />
        </main>
      )}

      {view === 'login' && (
        <PortalLoginView
          locale={locale}
          onAuthenticated={handleAuthenticated}
          onOpenOnboardingCopilot={() => setIsOnboardingCopilotOpen(true)}
        />
      )}

      {view === 'workspace' && session && (
        <WorkspaceApp
          locale={locale}
          workspaces={workspaces}
          activeCompanyId={activeCompanyId}
          activeTab={activeTab}
          agentResolutions={agentResolutions[activeCompanyId] || []}
          onSelectCompany={(id) => {
            setActiveCompanyId(id);
            const ws = workspaces[id];
            if (ws) emitWorkspaceScanToast(ws);
          }}
          onChangeTab={setActiveTab}
          onRunAgent={handleRunAgent}
          onSyncCoreFeed={handleSyncCoreFeed}
          onApprove={handleApprove}
          onSimulatePayment={handleSimulatePayment}
          onUpdateGuardrails={handleUpdateGuardrails}
          onApplyQuickChip={handleApplyQuickChip}
          onAddLedgerItem={handleAddLedgerItem}
          onResolveAiTask={handleResolveAiTask}
          onLogout={handleLogout}
          toasts={toasts}
          liveMonitorEnabled={liveMonitorEnabled}
          onDismissToast={dismissToast}
          onClearToasts={clearToasts}
          onToggleLiveMonitor={() => setLiveMonitorEnabled((prev) => !prev)}
        />
      )}

      {/* Global Morphing Floating AI Copilot (SeolaCopilot) */}
      {!isOnboardingCopilotOpen && (
        <SeolaCopilot
          locale={locale}
          view={view}
          session={session}
          activeWorkspace={workspaces[activeCompanyId]}
          onExecuteAction={handleExecuteCopilotAction}
          onTriggerSpotlight={triggerSpotlight}
        />
      )}

      {/* Second Dedicated Chatbot launched from "ابدأ بثوانٍ مع وكيل الذكاء الاصطناعي" */}
      <InstantOnboardingCopilotModal
        locale={locale}
        isOpen={isOnboardingCopilotOpen}
        onClose={() => setIsOnboardingCopilotOpen(false)}
        onExecuteAction={handleExecuteCopilotAction}
        onTriggerSpotlight={triggerSpotlight}
      />
    </div>
  );
}
