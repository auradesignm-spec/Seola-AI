import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Landmark,
  Lock,
  LogOut,
  Plus,
  Printer,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { motion } from 'motion/react';
import type {
  AgentTaskResolution,
  CashflowItem,
  CompanyGuardrails,
  CompanyWorkspaceState,
  Locale,
  WorkspaceTab,
} from '../../types/seola';
import { getCopy } from '../../data/i18n';
import { computeAgentAlertSummary, type AgentToastMessage } from '../../engine/agentAlerts';
import {
  buildAgentProposal,
  computeLiquidityForecast,
  formatOmr,
} from '../../engine/seolaMath';
import { CommandBarAlerts } from './CommandBarAlerts';
import { AgentToastStack } from './AgentToastStack';
import { SmartInputModal } from './SmartInputModal';

interface WorkspaceAppProps {
  locale: Locale;
  workspaces: Record<string, CompanyWorkspaceState>;
  activeCompanyId: string;
  activeTab: WorkspaceTab;
  agentResolutions: AgentTaskResolution[];
  onSelectCompany: (id: string) => void;
  onChangeTab: (tab: WorkspaceTab) => void;
  onRunAgent: () => Promise<void>;
  onSyncCoreFeed: () => Promise<void>;
  onApprove: (role: 'owner' | 'bank_officer') => Promise<void>;
  onSimulatePayment: (itemId: string) => Promise<void>;
  onUpdateGuardrails: (patch: Partial<CompanyGuardrails>) => Promise<void>;
  onApplyQuickChip: (patch: Partial<CompanyGuardrails>) => Promise<void>;
  onAddLedgerItem: (item: Omit<CashflowItem, 'id'>) => Promise<void>;
  onResolveAiTask: (prompt: string) => Promise<{ error?: string }>;
  onLogout: () => void;
  toasts: AgentToastMessage[];
  liveMonitorEnabled: boolean;
  onDismissToast: (id: string) => void;
  onClearToasts: () => void;
  onToggleLiveMonitor: () => void;
}

export function WorkspaceApp({
  locale,
  workspaces,
  activeCompanyId,
  activeTab,
  onSelectCompany,
  onChangeTab,
  onRunAgent,
  onSyncCoreFeed,
  onApprove,
  onSimulatePayment,
  onUpdateGuardrails,
  onApplyQuickChip,
  onAddLedgerItem,
  onLogout,
  toasts,
  liveMonitorEnabled,
  onDismissToast,
  onClearToasts,
  onToggleLiveMonitor,
}: WorkspaceAppProps) {
  const t = getCopy(locale).workspace;
  const activeWorkspace = workspaces[activeCompanyId];

  const [isRunning, setIsRunning] = useState(false);
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [approvingRole, setApprovingRole] = useState<'owner' | 'bank_officer' | null>(null);
  const [isReconciling, setIsReconciling] = useState(false);
  const [isSmartModalOpen, setIsSmartModalOpen] = useState(false);
  const [governanceOpen, setGovernanceOpen] = useState(false);
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const navigateToZone = (zone: WorkspaceTab) => {
    onChangeTab(zone);
    if (zone === 'zone-governance') {
      setGovernanceOpen(true);
    }
    if (typeof document !== 'undefined') {
      const el = document.getElementById(zone);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  useEffect(() => {
    if (activeTab === 'zone-governance') {
      setGovernanceOpen(true);
    }
  }, [activeTab]);

  const alertSummary = useMemo(
    () => (activeWorkspace ? computeAgentAlertSummary(activeWorkspace) : null),
    [activeWorkspace]
  );

  if (!activeWorkspace || !alertSummary) return null;

  const { company, guardrails, items, proposal, auditLogs } = activeWorkspace;
  const forecast = computeLiquidityForecast(company, items, 15);
  const previewProposal = proposal || buildAgentProposal(company, guardrails, items);

  const overdueReceivables = items.filter(
    (item) =>
      item.type === 'RECEIVABLE' &&
      (item.status === 'OVERDUE' || (item.status === 'PENDING' && item.daysFromNow <= 0))
  );

  const openReceivables = items.filter(
    (item) => item.type === 'RECEIVABLE' && item.status !== 'PAID'
  );

  const coverageRatioNum = previewProposal.invoiceCoverageRatioPct;

  const hasAutoRepaid =
    company.activeLoanOmr === 0 &&
    proposal?.ownerStatus === 'EXECUTED' &&
    auditLogs.some((log) => log.agentStep === 'AUTO_REPAYMENT_EXECUTED');

  const isFullySecured =
    forecast.rawDeficitOmr === 0 || proposal?.ownerStatus === 'EXECUTED';

  const handleAutoResolve = async () => {
    setIsRunning(true);
    setActiveStepIdx(0);
    await new Promise((r) => setTimeout(r, 140));
    setActiveStepIdx(1);
    await new Promise((r) => setTimeout(r, 140));
    setActiveStepIdx(2);
    await onRunAgent();
    setIsRunning(false);
    setActiveStepIdx(null);
  };

  const handleResetDemo = async () => {
    setIsResetting(true);
    await onSyncCoreFeed();
    setIsResetting(false);
  };

  const handleApproveClick = async (role: 'owner' | 'bank_officer') => {
    setApprovingRole(role);
    await onApprove(role);
    setApprovingRole(null);
  };

  const handleTestAutoRepay = async () => {
    const target = openReceivables[0];
    if (!target) return;
    setIsReconciling(true);
    await onSimulatePayment(target.id);
    setIsReconciling(false);
  };

  const handleCopyDraft = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const exportCsv = () => {
    const header = ['id', 'agentStep', 'summary', 'recordHash', 'createdAt'];
    const rows = auditLogs.map((log) => [
      log.id,
      log.agentStep,
      `"${(locale === 'ar' ? log.summaryAr : log.summaryEn).replace(/"/g, '""')}"`,
      log.recordHash,
      log.createdAt,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `seola-nbo-audit-${company.crNumber}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="pt-28 sm:pt-32 pb-20 px-4 sm:px-6 max-w-6xl mx-auto space-y-6">
      {/* TOP UTILITY BAR */}
      <header className="no-print gl-glass-panel rounded-3xl p-4 sm:p-5 space-y-3.5 relative z-30">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="min-w-0">
              <label
                htmlFor="company-selector"
                className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1"
              >
                {t.companyLabel}
              </label>
              <select
                id="company-selector"
                value={activeCompanyId}
                onChange={(e) => onSelectCompany(e.target.value)}
                className="rounded-xl px-3 py-2 bg-white dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-xs sm:text-sm font-extrabold text-[#0A192F] dark:text-white max-w-full"
              >
                {Object.values(workspaces).map((ws) => (
                  <option key={ws.company.id} value={ws.company.id}>
                    {locale === 'ar' ? ws.company.nameAr : ws.company.nameEn}
                  </option>
                ))}
              </select>
            </div>

            <div className="self-end px-3 py-2 rounded-xl bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200/80 dark:border-white/10 text-[11px] font-mono font-bold text-[#334155] dark:text-slate-300 whitespace-nowrap">
              {company.nboAccountMask} · CR {company.crNumber}
            </div>
          </div>

          <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
            <button
              id="smart-input-trigger-anchor"
              type="button"
              onClick={() => setIsSmartModalOpen(true)}
              data-testid="open-smart-modal-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-white dark:bg-[#0C1D3A] border border-[#0F52BA]/35 dark:border-[#1D4ED8]/50 text-xs font-extrabold text-[#0F52BA] dark:text-blue-200 hover:bg-[#EFF6FF] dark:hover:bg-[#102548] whitespace-nowrap transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t.addSmartBtn}</span>
            </button>

            <button
              type="button"
              onClick={handleResetDemo}
              disabled={isResetting}
              data-testid="reset-demo-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 text-xs font-bold text-[#334155] dark:text-slate-200 hover:border-[#0F52BA] whitespace-nowrap transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`} />
              <span>{t.resetDemoBtn}</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 text-xs font-bold text-[#D91E2A] dark:text-rose-300 hover:bg-[#FEF2F2] dark:hover:bg-[#2A0B12]/50 whitespace-nowrap transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.signOutBtn}</span>
            </button>
          </div>
        </div>

        {/* Top Bar Real-Time Notification Badges */}
        <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-[11px] font-bold text-[#334155] dark:text-slate-300">
            <Radio
              className={`w-3.5 h-3.5 shrink-0 ${
                liveMonitorEnabled ? 'text-[#008751]' : 'text-slate-400'
              }`}
            />
            <span>{t.alerts.liveMonitorLabel}</span>
          </div>

          <CommandBarAlerts
            locale={locale}
            summary={alertSummary}
            liveMonitorEnabled={liveMonitorEnabled}
            hasActiveToasts={toasts.length > 0}
            onToggleLiveMonitor={onToggleLiveMonitor}
            onClearToasts={onClearToasts}
            onNavigateTab={navigateToZone}
          />
        </div>
      </header>

      {/* ZONE 1: LIVE FINANCIAL PULSE (3 Crisp KPI Cards) */}
      <section
        id="zone-pulse"
        aria-label={t.zone1.balanceTitle}
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        {/* Card 1: Live NBO Balance */}
        <div
          data-testid="kpi-live-balance"
          className="gl-glass-panel rounded-3xl p-5 flex flex-col justify-between gap-3 border border-[#BFDBFE] dark:border-[#1D4ED8]/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] dark:bg-[#052E1F] border border-[#A7F3D0] dark:border-[#047857]/50 text-[11px] font-bold text-[#008751] dark:text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-[#008751]" />
              {t.zone1.nboLiveBadge}
            </span>
            <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] dark:bg-[#0C2142] text-[#0F52BA] dark:text-blue-300 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </span>
          </div>

          <div>
            <div className="text-xs font-bold text-[#64748B] dark:text-slate-400">
              {t.zone1.balanceTitle}
            </div>
            <div
              data-testid="kpi-balance-value"
              className="font-mono font-black text-2xl sm:text-[1.7rem] text-[#0A192F] dark:text-white tabular-nums mt-1"
            >
              <span dir="ltr" className="inline-block">
                {formatOmr(company.currentBalanceOmr)}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 flex items-center justify-between text-[11px] font-bold">
            <span className="text-[#64748B] dark:text-slate-400">
              {locale === 'ar' ? 'الجسر التمويلي النشط:' : 'Active Bridge Loan:'}
            </span>
            <span
              data-testid="kpi-active-loan-value"
              dir="ltr"
              className={`font-mono font-black tabular-nums ${
                company.activeLoanOmr > 0
                  ? 'text-[#0F52BA] dark:text-blue-300'
                  : 'text-[#008751] dark:text-emerald-300'
              }`}
            >
              {formatOmr(company.activeLoanOmr)}
            </span>
          </div>
        </div>

        {/* Card 2: 15-Day Obligations (Fixed & Variable) */}
        <div
          data-testid="kpi-obligations"
          className="gl-glass-panel rounded-3xl p-5 flex flex-col justify-between gap-3 border border-[#FECACA]/80 dark:border-[#991B1B]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#D91E2A] dark:text-rose-300">
              {t.zone1.obligationsTitle}
            </span>
            <span className="w-9 h-9 rounded-xl bg-[#FEF2F2] dark:bg-[#2A0B12] text-[#D91E2A] dark:text-rose-300 flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" />
            </span>
          </div>

          <div
            data-testid="kpi-obligations-value"
            className="font-mono font-black text-2xl sm:text-[1.7rem] text-[#D91E2A] dark:text-rose-300 tabular-nums"
          >
            <span dir="ltr" className="inline-block">
              {formatOmr(forecast.upcomingOutflows15dOmr)}
            </span>
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-1 text-[11px] font-bold">
            <div className="flex items-center justify-between">
              <span className="text-[#334155] dark:text-slate-300">{t.zone1.fixedLabel}</span>
              <span
                data-testid="kpi-fixed-value"
                dir="ltr"
                className="font-mono text-[#0A192F] dark:text-white tabular-nums"
              >
                {formatOmr(forecast.fixedOutflows15dOmr)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#334155] dark:text-slate-300">{t.zone1.variableLabel}</span>
              <span
                data-testid="kpi-variable-value"
                dir="ltr"
                className="font-mono text-[#0A192F] dark:text-white tabular-nums"
              >
                {formatOmr(forecast.variableOutflows15dOmr)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: Client Receivables */}
        <div
          data-testid="kpi-receivables"
          className="gl-glass-panel rounded-3xl p-5 flex flex-col justify-between gap-3 border border-[#A7F3D0] dark:border-[#047857]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ECFDF5] dark:bg-[#052E1F] border border-[#A7F3D0] dark:border-[#047857]/50 text-[11px] font-extrabold text-[#008751] dark:text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t.zone1.coverageBadgePrefix}{' '}
                <span dir="ltr" className="font-mono inline-block">
                  {proposal
                    ? `${proposal.invoiceCoverageRatioPct.toFixed(1)}%`
                    : `${coverageRatioNum.toFixed(1)}%`}
                </span>
              </span>
            </span>
            <span className="w-9 h-9 rounded-xl bg-[#ECFDF5] dark:bg-[#052E1F] text-[#008751] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </span>
          </div>

          <div>
            <div className="text-xs font-bold text-[#64748B] dark:text-slate-400">
              {t.zone1.receivablesTitle}
            </div>
            <div
              data-testid="kpi-receivables-value"
              className="font-mono font-black text-2xl sm:text-[1.7rem] text-[#008751] dark:text-emerald-300 tabular-nums mt-1"
            >
              <span dir="ltr" className="inline-block">
                {formatOmr(forecast.overdueReceivablesOmr)}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 flex items-center justify-between text-[11px] font-bold text-[#334155] dark:text-slate-300">
            <span>
              {locale === 'ar'
                ? `${overdueReceivables.length} عملاء شركات متأخرين`
                : `${overdueReceivables.length} overdue corporate clients`}
            </span>
            <span className="font-mono text-[#008751] dark:text-emerald-300">NBO Links</span>
          </div>
        </div>
      </section>

      {/* ZONE 2: PROACTIVE AUTONOMOUS AGENT COMMAND CENTER */}
      <section
        id="zone-agent"
        aria-label={t.zone2.autoResolveBtn}
        className="gl-glass-panel rounded-[28px] p-5 sm:p-6 space-y-5"
      >
        {/* Proactive Alert Banner + Prominent 1-Click Auto-Resolve CTA */}
        <div
          className={`rounded-2xl p-4 sm:p-5 border flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
            isFullySecured
              ? 'bg-[#ECFDF5] dark:bg-[#052E1F]/80 border-[#A7F3D0] dark:border-[#047857]/60'
              : 'bg-[#FEF2F2] dark:bg-[#2A0B12]/80 border-[#FECACA] dark:border-[#991B1B]/60'
          }`}
        >
          <div className="flex items-start gap-3">
            <span
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isFullySecured
                  ? 'bg-[#D1FAE5] dark:bg-[#064E3B] text-[#008751] dark:text-emerald-300'
                  : 'bg-[#FEE2E2] dark:bg-[#7F1D1D] text-[#D91E2A] dark:text-rose-200'
              }`}
            >
              {isFullySecured ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </span>

            <div className="space-y-1">
              <div
                data-testid="proactive-alert-banner"
                className={`text-sm sm:text-base font-extrabold leading-snug ${
                  isFullySecured
                    ? 'text-[#008751] dark:text-emerald-300'
                    : 'text-[#D91E2A] dark:text-rose-200'
                }`}
              >
                {isFullySecured ? (
                  t.zone2.securedBanner
                ) : (
                  <>
                    {t.zone2.deficitAlertPrefix}{' '}
                    <span dir="ltr" className="font-mono font-black inline-block">
                      {formatOmr(forecast.rawDeficitOmr)}
                    </span>{' '}
                    {t.zone2.deficitAlertSuffix}
                  </>
                )}
              </div>

              {/* 3-Step Visual Progress Strip */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {t.zone2.steps.map((stepLabel, idx) => {
                  const done = proposal !== null || (activeStepIdx !== null && idx <= activeStepIdx);
                  const active = activeStepIdx === idx;
                  return (
                    <span
                      key={stepLabel}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                        active
                          ? 'bg-[#0F52BA] text-white'
                          : done
                          ? 'bg-[#008751]/15 text-[#008751] dark:text-emerald-300'
                          : 'bg-white/80 dark:bg-[#0C1D3A] text-[#64748B] dark:text-slate-400'
                      }`}
                    >
                      {done && <Check className="w-3 h-3 shrink-0" />}
                      <span>{stepLabel}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <div id="auto-resolve-btn-wrap" className="shrink-0">
            <button
              type="button"
              onClick={handleAutoResolve}
              disabled={isRunning}
              data-testid="auto-resolve-btn"
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-[#0F52BA] hover:bg-[#0B4F9F] disabled:opacity-70 text-white text-xs sm:text-sm font-extrabold shadow-xl shadow-blue-900/25 whitespace-nowrap shrink-0 transition-all cursor-pointer"
            >
              <Sparkles className={`w-4 h-4 shrink-0 ${isRunning ? 'animate-spin' : ''}`} />
              <span>{isRunning ? t.zone2.autoResolvingBtn : t.zone2.autoResolveBtn}</span>
            </button>
          </div>
        </div>

        {/* 3 Autonomous Action Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Action Card 1: Automated Collections via NBO Links */}
          <div className="rounded-3xl bg-white/92 dark:bg-[#0C1D3A]/92 border border-slate-200/80 dark:border-white/12 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[#0A192F] dark:text-white">
                    {t.zone2.card1Title}
                  </h3>
                  <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                    {t.zone2.card1Sub}
                  </p>
                </div>
                <span
                  dir="ltr"
                  className="font-mono text-xs font-black text-[#008751] dark:text-emerald-300 shrink-0"
                >
                  {formatOmr(forecast.overdueReceivablesOmr)}
                </span>
              </div>

              {/* 1-Click VIP Protection Toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={guardrails.excludeVipFromHarshReminders}
                onClick={() =>
                  onApplyQuickChip({
                    excludeVipFromHarshReminders: !guardrails.excludeVipFromHarshReminders,
                  })
                }
                data-testid="vip-protection-toggle"
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                  guardrails.excludeVipFromHarshReminders
                    ? 'bg-[#EFF6FF] dark:bg-[#0C2142] border-[#BFDBFE] dark:border-[#1D4ED8]/50 text-[#0F52BA] dark:text-blue-200'
                    : 'bg-[#F4F7FB] dark:bg-[#061124] border-slate-200 dark:border-white/10 text-[#64748B] dark:text-slate-400'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.zone2.vipToggleLabel}</span>
                </span>
                <span className="font-mono text-[11px]">
                  {guardrails.excludeVipFromHarshReminders ? 'ON' : 'OFF'}
                </span>
              </button>

              {/* Overdue Client List */}
              <div className="space-y-2 max-h-60 overflow-y-auto pe-1">
                {previewProposal.collectionDrafts.map((draft) => {
                  const message = locale === 'ar' ? draft.messageAr : draft.messageEn;
                  return (
                    <div
                      key={draft.itemId}
                      className="rounded-2xl p-3 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200/80 dark:border-white/10 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#0A192F] dark:text-white truncate">
                          {locale === 'ar' ? draft.counterpartyNameAr : draft.counterpartyNameEn}
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-[11px] font-black text-[#0F52BA] dark:text-blue-300 shrink-0"
                        >
                          {formatOmr(draft.amountOmr)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                        <span
                          className={`px-2 py-0.5 rounded-md ${
                            draft.tone === 'GENTLE_VIP'
                              ? 'bg-[#DBEAFE] text-[#0F52BA] dark:bg-blue-950 dark:text-blue-200'
                              : 'bg-slate-200 text-[#334155] dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {draft.tone === 'GENTLE_VIP'
                            ? locale === 'ar'
                              ? 'نبرة VIP ودية'
                              : 'Gentle VIP'
                            : locale === 'ar'
                            ? 'رابط دفع NBO'
                            : 'NBO Link'}
                        </span>

                        <div className="flex items-center gap-2">
                          <a
                            href={draft.nboPaymentLink}
                            onClick={(e) => e.preventDefault()}
                            className="inline-flex items-center gap-1 text-[#0F52BA] dark:text-blue-300 font-mono"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>NBO Pay</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyDraft(draft.itemId, message)}
                            className="inline-flex items-center gap-1 text-[#008751] dark:text-emerald-300 cursor-pointer"
                          >
                            {copiedId === draft.itemId ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>
                              {copiedId === draft.itemId
                                ? locale === 'ar'
                                  ? 'تم النسخ'
                                  : 'Copied'
                                : locale === 'ar'
                                ? 'نسخ'
                                : 'Copy'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Action Card 2: Smart Payables Optimization */}
          <div className="rounded-3xl bg-white/92 dark:bg-[#0C1D3A]/92 border border-slate-200/80 dark:border-white/12 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[#0A192F] dark:text-white">
                    {t.zone2.card2Title}
                  </h3>
                  <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                    {t.zone2.card2Sub}
                  </p>
                </div>
                <span
                  dir="ltr"
                  className="font-mono text-xs font-black text-[#008751] dark:text-emerald-300 shrink-0"
                >
                  {formatOmr(previewProposal.rescheduledReliefOmr)}
                </span>
              </div>

              <p className="text-xs text-[#334155] dark:text-slate-300 leading-relaxed">
                {t.zone2.card2Desc}
              </p>

              <div className="space-y-2">
                {previewProposal.rescheduledBills.length === 0 ? (
                  <div className="rounded-2xl p-3.5 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200/70 dark:border-white/10 text-xs text-[#64748B] dark:text-slate-400">
                    {locale === 'ar'
                      ? 'لا توجد فواتير موردين متغيرة ضمن نافذة الـ 15 يوماً تحتاج تأجيلاً.'
                      : 'No flexible variable supplier bills require rescheduling within 15 days.'}
                  </div>
                ) : (
                  previewProposal.rescheduledBills.map((bill) => (
                    <div
                      key={bill.itemId}
                      className="rounded-2xl p-3.5 bg-[#ECFDF5] dark:bg-[#052E1F]/70 border border-[#A7F3D0] dark:border-[#047857]/50 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#0A192F] dark:text-white">
                          {locale === 'ar' ? bill.counterpartyNameAr : bill.counterpartyNameEn}
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-xs font-black text-[#008751] dark:text-emerald-300"
                        >
                          {formatOmr(bill.amountOmr)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#334155] dark:text-slate-300">
                        <span>
                          {locale === 'ar'
                            ? `من +${bill.originalDaysFromNow} يوم ← +${bill.newDaysFromNow} يوم`
                            : `Day +${bill.originalDaysFromNow} → Day +${bill.newDaysFromNow}`}
                        </span>
                        <span className="text-[#008751] dark:text-emerald-300">
                          {locale === 'ar' ? 'غرامة: 0.000 OMR' : 'Penalty: 0.000 OMR'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl p-3 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200/80 dark:border-white/10 flex items-center justify-between text-xs font-bold">
              <span className="text-[#334155] dark:text-slate-300">
                {locale === 'ar' ? 'العجز المتبقي للتمويل:' : 'Net Bridge Needed:'}
              </span>
              <span
                dir="ltr"
                className="font-mono font-black text-[#0F52BA] dark:text-blue-300 tabular-nums"
              >
                {formatOmr(previewProposal.recommendedLoanOmr)}
              </span>
            </div>
          </div>

          {/* Action Card 3: Bridge Financing Engineering */}
          <div
            id="bridge-card-anchor"
            className="rounded-3xl bg-white/92 dark:bg-[#0C1D3A]/92 border border-[#BFDBFE] dark:border-[#1D4ED8]/40 p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[#0A192F] dark:text-white">
                    {t.zone2.card3Title}
                  </h3>
                  <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                    {t.zone2.card3Sub}
                  </p>
                </div>
                <Landmark className="w-5 h-5 text-[#0F52BA] dark:text-blue-300 shrink-0" />
              </div>

              {/* 1-Click Switch: Conventional NBO vs Muzn Islamic Murabaha */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => onApplyQuickChip({ islamicMuznMode: false })}
                  data-testid="financing-mode-nbo"
                  className={`py-2 px-2.5 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer ${
                    !guardrails.islamicMuznMode
                      ? 'bg-[#0F52BA] text-white shadow-sm'
                      : 'text-[#334155] dark:text-slate-300'
                  }`}
                >
                  {t.zone2.modeNbo}
                </button>
                <button
                  type="button"
                  onClick={() => onApplyQuickChip({ islamicMuznMode: true })}
                  data-testid="financing-mode-muzn"
                  className={`py-2 px-2.5 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer ${
                    guardrails.islamicMuznMode
                      ? 'bg-[#008751] text-white shadow-sm'
                      : 'text-[#334155] dark:text-slate-300'
                  }`}
                >
                  {t.zone2.modeMuzn}
                </button>
              </div>

              <div className="rounded-2xl p-4 bg-[#EFF6FF] dark:bg-[#0C2142] border border-[#BFDBFE] dark:border-[#1D4ED8]/40 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#334155] dark:text-blue-100">
                    {locale === 'ar' ? 'مبلغ الجسر المقترح:' : 'Recommended Bridge:'}
                  </span>
                  <span
                    data-testid="bridge-recommended-amount"
                    dir="ltr"
                    className="font-mono font-black text-base text-[#0F52BA] dark:text-blue-200"
                  >
                    {formatOmr(previewProposal.recommendedLoanOmr)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-[#64748B] dark:text-blue-200/80">
                    {guardrails.islamicMuznMode
                      ? locale === 'ar'
                        ? 'هامش مرابحة مُزن (15 يوم):'
                        : 'Muzn Profit (15d):'
                      : locale === 'ar'
                      ? 'تكلفة التسهيل (15 يوم):'
                      : 'NBO Facility Fee (15d):'}
                  </span>
                  <span dir="ltr" className="font-mono text-[#0A192F] dark:text-white">
                    {formatOmr(previewProposal.estimatedFeeOmr)}
                  </span>
                </div>
              </div>

              <p
                data-testid="bridge-credit-memo"
                className="text-[11px] text-[#334155] dark:text-slate-300 leading-relaxed"
              >
                {locale === 'ar' ? previewProposal.creditMemoAr : previewProposal.creditMemoEn}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ZONE 3: DUAL HUMAN-IN-THE-LOOP APPROVAL & AUTO-REPAYMENT LOOP */}
      <section
        id="zone-oversight"
        aria-label={t.zone3.ownerTitle}
        className="gl-glass-panel rounded-[28px] p-5 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Right in RTL: SME Owner Approval Box (#008751) */}
          <div className="rounded-3xl p-5 bg-white/95 dark:bg-[#0C1D3A]/95 border border-[#A7F3D0] dark:border-[#047857]/50 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-[#ECFDF5] dark:bg-[#052E1F] text-[#008751] dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </span>
                  <h3 className="text-sm sm:text-base font-extrabold text-[#0A192F] dark:text-white">
                    {t.zone3.ownerTitle}
                  </h3>
                </div>

                {proposal && (
                  <span
                    className={`font-mono text-[10px] font-black px-2.5 py-1 rounded-full ${
                      proposal.ownerStatus === 'PENDING'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : 'bg-[#D1FAE5] text-[#008751] dark:bg-[#064E3B] dark:text-emerald-300'
                    }`}
                  >
                    {proposal.ownerStatus}
                  </span>
                )}
              </div>

              <p className="text-xs sm:text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
                {proposal ? t.zone3.ownerSummaryReady : t.zone3.ownerSummaryIdle}
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleApproveClick('owner')}
              disabled={!proposal || proposal.ownerStatus !== 'PENDING' || approvingRole !== null}
              data-testid="owner-approve-btn"
              className="w-full py-3.5 px-5 rounded-2xl bg-[#008751] hover:bg-[#007043] disabled:opacity-55 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/20 transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {proposal && proposal.ownerStatus !== 'PENDING'
                  ? t.zone3.ownerApprovedBadge
                  : t.zone3.ownerApproveBtn}
              </span>
            </button>
          </div>

          {/* Left in RTL: Bank Credit Officer Approval Box (#0F52BA) */}
          <div className="rounded-3xl p-5 bg-white/95 dark:bg-[#0C1D3A]/95 border border-[#BFDBFE] dark:border-[#1D4ED8]/50 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] dark:bg-[#0C2142] text-[#0F52BA] dark:text-blue-300 flex items-center justify-center shrink-0">
                    <CreditCard className="w-4 h-4" />
                  </span>
                  <h3 className="text-sm sm:text-base font-extrabold text-[#0A192F] dark:text-white">
                    {t.zone3.bankTitle}
                  </h3>
                </div>

                {proposal && (
                  <span
                    className={`font-mono text-[10px] font-black px-2.5 py-1 rounded-full ${
                      proposal.bankOfficerStatus === 'PENDING'
                        ? 'bg-[#DBEAFE] text-[#0F52BA] dark:bg-blue-950 dark:text-blue-200'
                        : 'bg-[#D1FAE5] text-[#008751] dark:bg-[#064E3B] dark:text-emerald-300'
                    }`}
                  >
                    {proposal.bankOfficerStatus}
                  </span>
                )}
              </div>

              <div className="rounded-2xl px-3.5 py-2.5 bg-[#EFF6FF] dark:bg-[#0C2142] border border-[#BFDBFE] dark:border-[#1D4ED8]/40 text-xs font-extrabold text-[#0F52BA] dark:text-blue-200 flex items-center justify-between gap-2">
                <span>
                  {t.zone3.bankScorecardPrefix}{' '}
                  <span dir="ltr" className="font-mono font-black inline-block">
                    {previewProposal.invoiceCoverageRatioPct.toFixed(1)}%
                  </span>{' '}
                  {t.zone3.bankScorecardSuffix}
                </span>
                <span className="font-mono text-[11px]">{previewProposal.creditScoreBand}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleApproveClick('bank_officer')}
              disabled={
                !proposal || proposal.bankOfficerStatus !== 'PENDING' || approvingRole !== null
              }
              data-testid="bank-approve-btn"
              className="w-full py-3.5 px-5 rounded-2xl bg-[#0F52BA] hover:bg-[#0B4F9F] disabled:opacity-55 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-blue-900/20 transition-all cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {proposal && proposal.bankOfficerStatus !== 'PENDING'
                  ? t.zone3.bankApprovedBadge
                  : t.zone3.bankApproveBtn}
              </span>
            </button>
          </div>
        </div>

        {/* Auto-Repayment Loop Trigger (Appears once dual-approved / activeLoanOmr > 0) */}
        {(company.activeLoanOmr > 0 || hasAutoRepaid) && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl p-4 sm:p-5 bg-[#ECFDF5] dark:bg-[#052E1F]/90 border border-[#A7F3D0] dark:border-[#047857]/60 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-sm font-extrabold text-[#008751] dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span data-testid={hasAutoRepaid ? 'zero-default-badge' : 'dual-executed-badge'}>
                  {hasAutoRepaid ? t.zone3.zeroDefaultBadge : t.zone3.executedBadge}
                </span>
              </div>
              <p className="text-xs text-[#334155] dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  {locale === 'ar' ? 'الرصيد التشغيلي الحالي:' : 'Current Operating Balance:'}{' '}
                  <span dir="ltr" className="font-mono font-bold inline-block">
                    {formatOmr(company.currentBalanceOmr)}
                  </span>
                </span>
                <span>·</span>
                <span>
                  {locale === 'ar' ? 'الجسر التمويلي القائم:' : 'Active Bridge Loan:'}{' '}
                  <span dir="ltr" className="font-mono font-bold inline-block">
                    {formatOmr(company.activeLoanOmr)}
                  </span>
                </span>
              </p>
            </div>

            {company.activeLoanOmr > 0 && openReceivables.length > 0 && (
              <button
                type="button"
                onClick={handleTestAutoRepay}
                disabled={isReconciling}
                data-testid="test-auto-repayment-btn"
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-[#008751] hover:bg-[#007043] disabled:opacity-70 text-white text-xs sm:text-sm font-extrabold shadow-xl shadow-emerald-900/25 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className={`w-4 h-4 ${isReconciling ? 'animate-spin' : ''}`} />
                <span>{t.zone3.autoRepayBtn}</span>
              </button>
            )}
          </motion.div>
        )}
      </section>

      {/* ZONE 4: COMPACT COLLAPSIBLE GOVERNANCE & IMMUTABLE SHA-256 AUDIT DRAWER */}
      <section
        id="zone-governance"
        aria-label={t.governance.drawerTitle}
        className="gl-glass-panel rounded-[28px] overflow-hidden"
      >
        <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setGovernanceOpen((prev) => !prev)}
            aria-expanded={governanceOpen}
            data-testid="governance-toggle-btn"
            className="flex items-center gap-3 text-start cursor-pointer"
          >
            <span className="w-10 h-10 rounded-xl bg-[#0A2540] text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold text-[#0A192F] dark:text-white">
                  {t.governance.drawerTitle}
                </h2>
                {governanceOpen ? (
                  <ChevronUp className="w-4 h-4 text-[#64748B]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#64748B]" />
                )}
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                {t.governance.drawerSubtitle}
              </p>
            </div>
          </button>

          <div className="no-print flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#EFF6FF] dark:bg-[#0C2142] border border-[#BFDBFE] dark:border-[#1D4ED8]/40 text-[11px] font-bold text-[#0F52BA] dark:text-blue-200">
              <Sliders className="w-3.5 h-3.5 shrink-0" />
              <span>{t.governance.mathSeparationPill}</span>
            </span>

            <button
              type="button"
              onClick={exportCsv}
              data-testid="export-cbo-csv-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F52BA] hover:bg-[#0B4F9F] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.governance.exportCsvBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0A2540] hover:bg-[#0F52BA] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t.governance.printBtn}</span>
            </button>
          </div>
        </div>

        {governanceOpen && (
          <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-200/80 dark:border-white/10 space-y-5">
            {/* Compact Guardrails Sliders */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-white/90 dark:bg-[#0C1D3A]/90 border border-[#BFDBFE] dark:border-[#1D4ED8]/30 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <label htmlFor="gov-max-loan" className="text-[#0A192F] dark:text-white">
                    {t.governance.maxLoanLabel}
                  </label>
                  <span dir="ltr" className="font-mono text-[#0F52BA] dark:text-blue-300">
                    {formatOmr(guardrails.maxAutoLoanOmr)}
                  </span>
                </div>
                <input
                  id="gov-max-loan"
                  type="range"
                  min={500}
                  max={10000}
                  step={250}
                  value={guardrails.maxAutoLoanOmr}
                  onChange={(e) =>
                    onUpdateGuardrails({ maxAutoLoanOmr: Number(e.target.value) })
                  }
                  className="w-full accent-[#0F52BA]"
                />
              </div>

              <div className="rounded-2xl bg-white/90 dark:bg-[#0C1D3A]/90 border border-[#BFDBFE] dark:border-[#1D4ED8]/30 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <label htmlFor="gov-max-delay" className="text-[#0A192F] dark:text-white">
                    {locale === 'ar' ? 'أقصى تأجيل للموردين' : 'Max Supplier Delay'}
                  </label>
                  <span className="font-mono text-[#008751] dark:text-emerald-300">
                    {guardrails.maxSupplierDelayDays} {locale === 'ar' ? 'يوم' : 'days'}
                  </span>
                </div>
                <input
                  id="gov-max-delay"
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  value={guardrails.maxSupplierDelayDays}
                  onChange={(e) =>
                    onUpdateGuardrails({ maxSupplierDelayDays: Number(e.target.value) })
                  }
                  className="w-full accent-[#008751]"
                />
              </div>
            </div>

            {/* Live Immutable SHA-256 Audit Ledger */}
            <div className="space-y-2 max-h-80 overflow-y-auto pe-1">
              {auditLogs.map((log) => {
                const isExpanded = expandedAuditId === log.id;
                return (
                  <div
                    key={log.id}
                    className="rounded-2xl bg-white/90 dark:bg-[#0C1D3A]/90 border border-slate-200/80 dark:border-white/10 p-3.5"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded bg-[#EFF6FF] dark:bg-blue-950 text-[#0F52BA] dark:text-blue-300">
                          {log.agentStep}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-[#0A192F] dark:text-white">
                          {locale === 'ar' ? log.summaryAr : log.summaryEn}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 font-mono text-[11px] text-[#64748B] dark:text-slate-400">
                        <span title={log.recordHash}>SHA-256: {log.recordHash.slice(0, 18)}…</span>
                        <span>
                          {new Date(log.createdAt).toLocaleString('en-GB', { hour12: false })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedAuditId(isExpanded ? null : log.id)}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                          aria-label="Inspect audit hash payload"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <pre
                        dir="ltr"
                        className="mt-3 p-3 rounded-xl bg-[#061124] text-blue-200 text-[11px] font-mono overflow-x-auto"
                      >
                        {JSON.stringify(
                          {
                            id: log.id,
                            recordHash: log.recordHash,
                            payload: log.payload,
                          },
                          null,
                          2
                        )}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <SmartInputModal
        locale={locale}
        companyId={company.id}
        isOpen={isSmartModalOpen}
        onClose={() => setIsSmartModalOpen(false)}
        onAddItem={onAddLedgerItem}
      />

      <AgentToastStack
        locale={locale}
        toasts={toasts}
        onDismiss={onDismissToast}
        onNavigateTab={navigateToZone}
      />
    </main>
  );
}
