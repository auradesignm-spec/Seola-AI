export type Locale = 'ar' | 'en';
export type ThemeMode = 'day' | 'midnight';
export type TrackMode = 'sme' | 'bank';
export type AppView = 'landing' | 'login' | 'workspace';
export type WorkspaceTab = 'zone-pulse' | 'zone-agent' | 'zone-oversight' | 'zone-governance';

export type PortalRole = 'SME_OWNER' | 'BANK_OFFICER' | 'DUAL_ADMIN';

export interface AuthSession {
  token: string;
  actorNameAr: string;
  actorNameEn: string;
  role: PortalRole;
  identifier: string; // CR number or Bank Officer ID
  companyId: string;
  issuedAt: string;
}

export type CashflowType =
  | 'RECEIVABLE'
  | 'PAYABLE_PAYROLL'
  | 'PAYABLE_SUPPLIER'
  | 'FIXED_EXPENSE'
  | 'VARIABLE_EXPENSE';

export type CashflowStatus = 'PENDING' | 'OVERDUE' | 'RESCHEDULED' | 'PAID';
export type FinancingType = 'CONVENTIONAL_NBO' | 'ISLAMIC_MUZN_MURABAHA';
export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXECUTED';

export interface Company {
  id: string;
  nameAr: string;
  nameEn: string;
  sectorAr: string;
  sectorEn: string;
  crNumber: string;
  currentBalanceOmr: number;
  activeLoanOmr: number;
  activeLoanType: FinancingType;
  ownerEmail: string;
  ownerPhone: string;
  nboAccountMask: string;
}

export interface CompanyGuardrails {
  companyId: string;
  maxAutoLoanOmr: number;
  maxSupplierDelayDays: number;
  autoRemindClients: boolean;
  excludeVipFromHarshReminders: boolean;
  islamicMuznMode: boolean;
  requireHumanApproval: boolean;
}

export interface CashflowItem {
  id: string;
  companyId: string;
  type: CashflowType;
  counterpartyNameAr: string;
  counterpartyNameEn: string;
  isVip: boolean;
  amountOmr: number;
  dueDate: string; // YYYY-MM-DD
  daysFromNow: number; // Negative = overdue, positive = upcoming
  status: CashflowStatus;
  canDelayWithoutPenalty: boolean;
  nboPaymentLink?: string;
}

export interface CollectionDraft {
  itemId: string;
  counterpartyNameAr: string;
  counterpartyNameEn: string;
  amountOmr: number;
  isVip: boolean;
  tone: 'GENTLE_VIP' | 'STANDARD_NBO_LINK';
  messageAr: string;
  messageEn: string;
  nboPaymentLink: string;
}

export interface RescheduledBillAction {
  itemId: string;
  counterpartyNameAr: string;
  counterpartyNameEn: string;
  amountOmr: number;
  originalDaysFromNow: number;
  newDaysFromNow: number;
  savedNowOmr: number;
}

export interface AgentProposal {
  id: string;
  companyId: string;
  createdAt: string;
  horizonDays: number;
  openingBalanceOmr: number;
  upcomingOutflows15dOmr: number;
  overdueReceivablesOmr: number;
  rawDeficitOmr: number;
  rescheduledReliefOmr: number;
  netCashGapOmr: number;
  recommendedLoanOmr: number;
  cappedByGuardrail: boolean;
  invoiceCoverageRatioPct: number;
  financingType: FinancingType;
  estimatedFeeOmr: number;
  ownerStatus: ApprovalStatus;
  bankOfficerStatus: ApprovalStatus;
  collectionDrafts: CollectionDraft[];
  rescheduledBills: RescheduledBillAction[];
  creditMemoAr: string;
  creditMemoEn: string;
  creditScoreBand: string;
}

export interface AuditLogEntry {
  id: string;
  companyId: string;
  agentStep:
    | 'SEED_INITIALIZED'
    | 'PORTAL_SIGN_IN'
    | 'SME_REGISTERED'
    | 'LIQUIDITY_FORECAST_COMPUTED'
    | 'GUARDRAILS_VERIFIED'
    | 'PROPOSAL_GENERATED_HALTED'
    | 'OWNER_APPROVED'
    | 'BANK_OFFICER_APPROVED'
    | 'EXECUTED_WITH_DUAL_APPROVAL'
    | 'AUTO_REPAYMENT_EXECUTED'
    | 'AI_TASK_RESOLVED'
    | 'GUARDRAILS_UPDATED'
    | 'LEDGER_ITEM_ADDED'
    | 'CORE_FEED_SYNCED';
  summaryAr: string;
  summaryEn: string;
  payload: Record<string, unknown>;
  recordHash: string;
  createdAt: string;
}

export interface CompanyWorkspaceState {
  company: Company;
  guardrails: CompanyGuardrails;
  items: CashflowItem[];
  proposal: AgentProposal | null;
  auditLogs: AuditLogEntry[];
}

export interface AgentTaskActionResult {
  actionCode: string;
  status: 'EXECUTED' | 'STAGED_FOR_APPROVAL' | 'ADVISORY';
  detailAr: string;
  detailEn: string;
}

export interface AgentTaskResolution {
  id: string;
  prompt: string;
  diagnosisAr: string;
  diagnosisEn: string;
  actionsTaken: AgentTaskActionResult[];
  clientMessageAr: string;
  clientMessageEn: string;
  bankOfficerNoteAr: string;
  bankOfficerNoteEn: string;
  executedAt: string;
  auditHash: string;
}

export type CopilotPersona = 'onboarding' | 'sme_owner' | 'bank_officer';

export type CopilotOnboardingStep = 'IDLE' | 'AWAITING_CR' | 'CONFIRM_EXTRACTION';

export type CopilotActionType = 'spotlight' | 'navigate' | 'calculate_readiness';

export interface CopilotAction {
  type: CopilotActionType;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  targetView?: AppView;
  targetElementId?: string;
  spotlightHintAr?: string;
  spotlightHintEn?: string;
  autoLoginCr?: string;
  autoRegisterCompany?: {
    crNumber: string;
    nameAr: string;
    nameEn: string;
    openingBalanceOmr: number;
  };
}

export interface CopilotMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  action?: CopilotAction;
  suggestions?: string[];
  showCalculator?: boolean;
}

export interface CopilotChatRequest {
  message: string;
  context: {
    pathname: string;
    view: AppView;
    contextRole: CopilotPersona;
    onboardingStep: CopilotOnboardingStep;
    pendingCr?: string;
    locale: Locale;
    companyId?: string;
  };
  history: Array<{ sender: 'user' | 'assistant'; text: string }>;
}

export interface CopilotChatResponse {
  reply: string;
  nextOnboardingStep: CopilotOnboardingStep;
  pendingCr?: string;
  action?: CopilotAction;
  suggestions?: string[];
  showCalculator?: boolean;
}

