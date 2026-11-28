export type Locale = 'ar' | 'en';
export type ThemeMode = 'day' | 'midnight';
export type TrackMode = 'sme' | 'bank';
export type AppView = 'landing' | 'login' | 'workspace' | 'settings';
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
  expectedSettlementDate?: string; // YYYY-MM-DD
  expectedDaysFromNow?: number;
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

export type AuditStepType =
  | 'SEED_INITIALIZED'
  | 'PORTAL_SIGN_IN'
  | 'SME_REGISTERED'
  | 'PROFILE_MODULE_UPDATED'
  | 'PROFILE_VERIFIED'
  | 'LIQUIDITY_FORECAST_COMPUTED'
  | 'GUARDRAILS_VERIFIED'
  | 'PROPOSAL_GENERATED_HALTED'
  | 'NBO_LINKS_DISPATCHED'
  | 'SUPPLIERS_RESCHEDULED'
  | 'BUNDLE_APPROVED_EXECUTED'
  | 'OWNER_APPROVED'
  | 'BANK_OFFICER_APPROVED'
  | 'EXECUTED_WITH_DUAL_APPROVAL'
  | 'AUTO_REPAYMENT_EXECUTED'
  | 'AI_TASK_RESOLVED'
  | 'GUARDRAILS_UPDATED'
  | 'LEDGER_ITEM_ADDED'
  | 'SETTLEMENT_FORECAST_UPDATED'
  | 'CORE_FEED_SYNCED';

export interface AuditLogEntry {
  id: string;
  companyId: string;
  agentStep: AuditStepType;
  summaryAr: string;
  summaryEn: string;
  payload: Record<string, unknown>;
  recordHash: string;
  createdAt: string;
}

export type BankingMode = 'NBO_CONVENTIONAL' | 'MUZN_ISLAMIC';

export type SequentialOnboardingStep =
  | 'STEP_1_CR'
  | 'STEP_2_PAYROLL'
  | 'STEP_3_FIXED'
  | 'STEP_4_SUPPLIERS'
  | 'STEP_5_RECEIVABLES'
  | 'STEP_6_VERIFICATION'
  | 'STEP_7_MONITORING';

export interface CompanyVariablePayable {
  id: string;
  supplierName: string;
  supplierNameEn?: string;
  amountOMR: number;
  dueInDays: number;
  isFlexible: boolean;
  graceDays: number;
  status?: CashflowStatus;
}

export interface CompanyReceivable {
  id: string;
  clientName: string;
  clientNameEn?: string;
  amountOMR: number;
  dueInDays: number;
  expectedSettlementDate?: string;
  expectedDaysFromNow?: number;
  isVip: boolean;
  status: CashflowStatus;
  nboPaymentLink?: string;
}

export interface CompanyRecord {
  companyName: string;
  companyNameEn: string;
  crNumber: string;
  nboBalanceOMR: number;
  bankingMode: BankingMode;
  employeeCount: number;
  monthlyPayrollOMR: number;
  payrollDayOfMonth: number;
  monthlyRentOMR: number;
  utilitiesAndFixedOMR: number;
  fixedDueDay: number;
  variablePayables: CompanyVariablePayable[];
  receivables: CompanyReceivable[];
  maxAutoLoanOMR: number;
  autoMonthlyCheckInEnabled: boolean;
  isVerified: boolean;
  onboardingStep: SequentialOnboardingStep;
  bundleApprovedAt?: string;
}

export interface CompanyWorkspaceState {
  company: Company;
  guardrails: CompanyGuardrails;
  items: CashflowItem[];
  proposal: AgentProposal | null;
  auditLogs: AuditLogEntry[];
  companyRecord?: CompanyRecord;
  collectionsDispatchedAt?: string;
  suppliersRescheduledAt?: string;
  bundleApprovedAt?: string;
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

export type CopilotStage =
  | 'STAGE_1_ONBOARDING'
  | 'STAGE_2_DATA_ENTRY'
  | 'STAGE_3_SERVICES'
  | 'STAGE_4_OVERSIGHT';

export type CopilotActionType =
  | 'spotlight'
  | 'navigate'
  | 'calculate_readiness'
  | 'update_profile_module'
  | 'verify_profile'
  | 'approve_rescue_bundle'
  | 'add_cashflow_item'
  | 'send_nbo_links'
  | 'reschedule_suppliers'
  | 'stage_bridge_loan'
  | 'switch_financing_mode'
  | 'run_auto_resolve'
  | 'approve_owner'
  | 'approve_bank_officer'
  | 'simulate_repayment'
  | 'update_expected_settlement'
  | 'open_governance';

export interface CopilotParsedCashflowItem {
  type: CashflowType;
  counterpartyNameAr: string;
  counterpartyNameEn: string;
  amountOmr: number;
  daysFromNow: number;
  expectedSettlementDate?: string;
  expectedDaysFromNow?: number;
  isVip: boolean;
  canDelayWithoutPenalty: boolean;
}

export interface CopilotSummaryCard {
  titleAr: string;
  titleEn: string;
  itemLabelAr: string;
  itemLabelEn: string;
  amountOmr: number;
  isReceivable: boolean;
  openingBalanceOmr: number;
  upcomingOutflows15dOmr: number;
  overdueReceivablesOmr: number;
  rawDeficitOmr: number;
}

export interface CopilotVerificationCard {
  companyName: string;
  crNumber: string;
  nboBalanceOMR: number;
  bankingMode: BankingMode;
  employeeCount: number;
  monthlyPayrollOMR: number;
  payrollDayOfMonth: number;
  monthlyFixedOMR: number;
  fixedDueDay: number;
  flexibleSuppliersOMR: number;
  receivablesOMR: number;
  rawDeficitOMR: number;
  recommendedBridgeOMR: number;
  maxAutoLoanOMR: number;
}

export interface CompanyRecordPatch {
  bankingMode?: BankingMode;
  employeeCount?: number;
  monthlyPayrollOMR?: number;
  payrollDayOfMonth?: number;
  monthlyRentOMR?: number;
  utilitiesAndFixedOMR?: number;
  fixedDueDay?: number;
  addSupplier?: Omit<CompanyVariablePayable, 'id'>;
  replaceSuppliers?: CompanyVariablePayable[];
  addReceivable?: Omit<CompanyReceivable, 'id'>;
  replaceReceivables?: CompanyReceivable[];
  updateReceivableSettlement?: {
    itemId?: string;
    clientName?: string;
    expectedSettlementDate: string;
    expectedDaysFromNow: number;
  };
  maxAutoLoanOMR?: number;
  autoMonthlyCheckInEnabled?: boolean;
  isVerified?: boolean;
  onboardingStep?: SequentialOnboardingStep;
}

export type NewCustomerSubStep =
  | 'NC_STEP_1_NAME_CR'
  | 'NC_STEP_2_BALANCE_MODE'
  | 'NC_STEP_3_PAYROLL'
  | 'NC_STEP_4_FIXED_SUPPLIERS'
  | 'NC_STEP_5_RECEIVABLES'
  | 'NC_STEP_6_VERIFICATION';

export interface NewCustomerOnboardingDraft {
  companyName?: string;
  crNumber?: string;
  nboBalanceOMR?: number;
  bankingMode?: BankingMode;
  employeeCount?: number;
  monthlyPayrollOMR?: number;
  payrollDayOfMonth?: number;
  monthlyRentOMR?: number;
  utilitiesAndFixedOMR?: number;
  variablePayables?: Array<Omit<CompanyVariablePayable, 'id'>>;
  receivables?: Array<Omit<CompanyReceivable, 'id'>>;
}

export interface CopilotChoiceCard {
  id: 'new_customer' | 'live_demo';
  variant: 'primary' | 'emerald';
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  promptAr: string;
  promptEn: string;
}

export interface CopilotAction {
  type: CopilotActionType;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  buttonLabelAr?: string;
  buttonLabelEn?: string;
  executedLabelAr?: string;
  executedLabelEn?: string;
  serviceCardKey?:
    | 'collections'
    | 'payables'
    | 'bridge'
    | 'owner_approve'
    | 'bank_approve'
    | 'auto_repay'
    | 'verify_profile'
    | 'approve_bundle';
  targetView?: AppView;
  targetElementId?: string;
  spotlightHintAr?: string;
  spotlightHintEn?: string;
  autoLoginCr?: string;
  autoLoginMode?: 'sme' | 'bank' | 'dual';
  autoRegisterCompany?: {
    crNumber: string;
    nameAr: string;
    nameEn: string;
    openingBalanceOmr: number;
    bankingMode?: BankingMode;
    employeeCount?: number;
    monthlyPayrollOMR?: number;
    payrollDayOfMonth?: number;
    monthlyRentOMR?: number;
    utilitiesAndFixedOMR?: number;
    variablePayables?: Array<Omit<CompanyVariablePayable, 'id'>>;
    receivables?: Array<Omit<CompanyReceivable, 'id'>>;
    isNewCustomerScratch?: boolean;
  };
  cashflowItem?: CopilotParsedCashflowItem;
  profilePatch?: CompanyRecordPatch;
  settlementUpdate?: {
    itemId?: string;
    clientName?: string;
    expectedSettlementDate: string;
    expectedDaysFromNow: number;
  };
  islamicMuznMode?: boolean;
}

export interface CopilotPendingSlot {
  intent: 'add_invoice' | 'add_obligation' | 'set_settlement_date';
  partialAmountOmr?: number;
  partialName?: string;
  partialDaysFromNow?: number;
  partialExpectedDate?: string;
  partialExpectedDaysFromNow?: number;
  partialType?: CashflowType;
  targetItemId?: string;
  awaitingField: 'amount' | 'date' | 'target_invoice';
}

export interface ProactiveAlertPayload {
  severity: 'info' | 'warning' | 'critical' | 'success';
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  targetTab?: WorkspaceTab;
}

export interface CopilotMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  action?: CopilotAction;
  actions?: CopilotAction[];
  choiceCards?: CopilotChoiceCard[];
  summaryCard?: CopilotSummaryCard;
  verificationCard?: CopilotVerificationCard;
  suggestions?: string[];
  nextSteps?: string[];
  showCalculator?: boolean;
  stage?: CopilotStage;
  sequentialStep?: SequentialOnboardingStep;
  newCustomerSubStep?: NewCustomerSubStep;
}

export interface CopilotChatRequest {
  message: string;
  context: {
    pathname: string;
    view: AppView;
    contextRole: CopilotPersona;
    onboardingStep: CopilotOnboardingStep;
    sequentialStep?: SequentialOnboardingStep;
    newCustomerSubStep?: NewCustomerSubStep;
    newCustomerDraft?: NewCustomerOnboardingDraft;
    pendingSlot?: CopilotPendingSlot;
    pendingCr?: string;
    locale: Locale;
    companyId?: string;
    stage?: CopilotStage;
  };
  history: Array<{ sender: 'user' | 'assistant'; text: string }>;
}

export interface CopilotChatResponse {
  reply: string;
  nextOnboardingStep: CopilotOnboardingStep;
  nextStage?: CopilotStage;
  nextSequentialStep?: SequentialOnboardingStep;
  nextNewCustomerSubStep?: NewCustomerSubStep;
  newCustomerDraft?: NewCustomerOnboardingDraft;
  pendingSlot?: CopilotPendingSlot;
  proactiveAlert?: ProactiveAlertPayload;
  extractedData?: CompanyRecordPatch;
  actionType?: string;
  pendingCr?: string;
  action?: CopilotAction;
  actions?: CopilotAction[];
  choiceCards?: CopilotChoiceCard[];
  autoExecute?: boolean;
  summaryCard?: CopilotSummaryCard;
  verificationCard?: CopilotVerificationCard;
  suggestions?: string[];
  nextSteps?: string[];
  quickChips?: string[];
  showCalculator?: boolean;
}



