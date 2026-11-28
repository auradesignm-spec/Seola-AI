import type { Locale } from './seola';

export type ThemePreference = 'light' | 'dark' | 'system';

export type SettingsSectionId =
  | 'profile'
  | 'security'
  | 'cr-companies'
  | 'notifications'
  | 'ai-agent'
  | 'privacy-audit';

export type AgentSettingsTabId =
  | 'sources'
  | 'forecast'
  | 'guardrails'
  | 'oversight'
  | 'quick-edit';

export type DataSourceHealthStatus = 'CONNECTED' | 'NEEDS_ATTENTION' | 'NOT_CONNECTED';

export type DataSourceKey =
  | 'nbo_account_feed'
  | 'customer_invoices'
  | 'customers_directory'
  | 'payroll_wps'
  | 'fixed_obligations'
  | 'suppliers_payables'
  | 'payment_gateway'
  | 'financing_products'
  | 'eligibility_collateral'
  | 'messaging_channels'
  | 'llm_engine';

export interface UserAccount {
  id: string;
  displayNameAr: string;
  displayNameEn: string;
  avatarDataUrl: string | null;
  email: string;
  pendingEmail?: string;
  phoneCountryCode: string;
  phoneNumber: string;
  phoneVerified: boolean;
  preferredLanguage: Locale;
  themePreference: ThemePreference;
  passwordLastUpdated: string;
}

export interface CommercialRegistration {
  crNumber: string;
  legalNameAr: string;
  legalNameEn: string;
  issueDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  activityTypeAr: string;
  activityTypeEn: string;
}

export type TeamMemberRole = 'OWNER' | 'FINANCE_MANAGER' | 'VIEWER';

export interface TeamMember {
  id: string;
  nameAr: string;
  nameEn: string;
  role: TeamMemberRole;
  contact: string;
  isApprover: boolean;
  status: 'ACTIVE' | 'INVITED';
}

export interface BankConnection {
  id: string;
  accountMask: string;
  ibanMask: string;
  accountTypeAr: string;
  accountTypeEn: string;
  currency: 'OMR';
  balanceOmr: number;
  selectedForMonitoring: boolean;
}

export interface SettingsCompany {
  id: string;
  crNumber: string;
  nameAr: string;
  nameEn: string;
  branchSectorAr: string;
  branchSectorEn: string;
  linkedNboAccount: string;
  contactEmail: string;
  contactPhone: string;
  status: 'ACTIVE' | 'ARCHIVED';
  balanceOmr: number;
  receivablesOmr: number;
  lateCustomersCount: number;
  obligations15dOmr: number;
  employeeCount: number;
  activeBridgeOmr: number;
  coverageRatioPct: number;
  bankAccounts: BankConnection[];
  teamMembers: TeamMember[];
}

export interface SessionDevice {
  id: string;
  deviceNameAr: string;
  deviceNameEn: string;
  locationAr: string;
  locationEn: string;
  ipAddress: string;
  lastActiveAt: string;
  isCurrent: boolean;
}

export interface LoginHistoryEntry {
  id: string;
  dateTime: string;
  deviceAr: string;
  deviceEn: string;
  locationAr: string;
  locationEn: string;
  ipAddress: string;
  methodAr: string;
  methodEn: string;
}

export interface SecuritySettings {
  twoFactorSmsEnabled: boolean;
  passkeyBiometricEnabled: boolean;
  requireAuthForAllApprovals: boolean;
  biometricLockedAboveOmr: number;
  activeSessions: SessionDevice[];
  loginHistory: LoginHistoryEntry[];
}

export interface NotificationPreference {
  channels: {
    push: boolean;
    sms: boolean;
    email: boolean;
    whatsapp: boolean;
  };
  events: {
    liquidityCaseOpened: boolean;
    invoicePaid: boolean;
    supplierDeferralSent: boolean;
    financingPrepared: boolean;
    approvalNeeded: boolean;
    disbursementDone: boolean;
    overdraftRepaid: boolean;
  };
  dailySummaryTime: string; // HH:mm
}

export interface ConsentRecord {
  id: string;
  sourceKey: DataSourceKey;
  titleAr: string;
  titleEn: string;
  scopeAr: string;
  scopeEn: string;
  granted: boolean;
  updatedAt: string;
}

export type AuditActorRole = 'agent' | 'owner' | 'officer';

export interface SettingsAuditLogEntry {
  id: string;
  sequence: number;
  timestamp: string;
  companyId: string;
  actor: AuditActorRole;
  actionAr: string;
  actionEn: string;
  amountOmr: number | null;
  prevHash: string;
  hash: string;
}

export interface FieldMappingRow {
  targetField: string;
  labelAr: string;
  labelEn: string;
  sourceColumn: string;
  sampleValue: string;
}

export interface CustomerDirectoryItem {
  id: string;
  nameAr: string;
  nameEn: string;
  phone: string;
  email: string;
  preferredLang: Locale;
  isVip: boolean;
  avgDaysToPay: number;
  overdueAmountOmr: number;
}

export interface FixedObligationItem {
  id: string;
  titleAr: string;
  titleEn: string;
  category: 'RENT' | 'UTILITIES' | 'LOAN_INSTALMENT';
  amountOmr: number;
  dueDay: number;
  lockedNeverDefer: true;
}

export interface SupplierPayableItem {
  id: string;
  nameAr: string;
  nameEn: string;
  contact: string;
  amountOmr: number;
  dueDate: string;
  deferrable: boolean;
  graceDays: number;
  noticeChannel: 'WHATSAPP' | 'EMAIL' | 'SMS';
}

export interface DataSourceConfig {
  key: DataSourceKey;
  titleAr: string;
  titleEn: string;
  drivesCardAr?: string;
  drivesCardEn?: string;
  status: DataSourceHealthStatus;
  connectionMethodAr: string;
  connectionMethodEn: string;
  endpointUrl: string;
  secretMask: string; // e.g. "•••• last updated 2026-11-20"
  secretLastUpdated: string;
  syncFrequency: 'REALTIME' | 'HOURLY' | 'DAILY' | 'MANUAL';
  lastSyncAt: string;
  lastTestLatencyMs: number | null;
  lastTestRecordCount: number | null;
  // Optional source-specific payloads
  nboWebhookUrl?: string;
  nboClientId?: string;
  nboHistoryMonths?: 6 | 12 | 24;
  invoiceMode?: 'API' | 'CSV_EXCEL' | 'MANUAL';
  fieldMappings?: FieldMappingRow[];
  customers?: CustomerDirectoryItem[];
  wpsSourceType?: 'BANK_SCHEDULE' | 'WPS_SIF_FILE';
  wpsPayDay?: number;
  wpsEmployeeCount?: number;
  wpsMonthlyTotalOmr?: number;
  fixedObligations?: FixedObligationItem[];
  suppliers?: SupplierPayableItem[];
  gatewayProvider?: 'NBO_PAY' | 'THAWANI_SANDBOX';
  gatewayMerchantId?: string;
  gatewayCallbackUrl?: string;
  gatewayAutoMatch?: boolean;
  overdraftLimitOmr?: number;
  overdraftUsedOmr?: number;
  overdraftRatePct?: number;
  microCreditMaxOmr?: number;
  microCreditTermDays?: number;
  microCreditRatePct?: number;
  muznMurabahaRatePct?: number;
  statementMonthsAvailable?: number;
  salesRegularityBand?: 'HIGH' | 'MODERATE' | 'SEASONAL';
  collateralType?: 'COMPANY_CHEQUE' | 'OWNER_GUARANTEE' | 'CASH_ASSET';
  collateralDocs?: string[];
  whatsappNumberId?: string;
  smsSenderId?: string;
  smtpSender?: string;
  templateAr?: string;
  templateEn?: string;
  llmProvider?: string;
  llmTone?: 'FORMAL' | 'FRIENDLY';
  llmDefaultLang?: Locale;
}

export type RescueStepKey = 'collect_receivables' | 'defer_suppliers' | 'nbo_bridge';

export interface ForecastTriggersConfig {
  horizonDays: number; // 7..30, default 15
  shortfallThresholdOmr: number; // default 0
  minCashBufferOmr: number;
  conservativeMode: boolean;
  rescuePlanOrder: RescueStepKey[];
}

export interface GuardrailsConfig {
  maxAutoAmountOmr: number;
  maxSupplierDeferralDays: number;
  earlyPaymentDiscountPct: number; // 0..5
  collectionsMode: 'AUTO_SEND' | 'REVIEW_BEFORE_SEND';
  maxRemindersPerWeek: number;
  quietHoursStart: string; // 21:00
  quietHoursEnd: string; // 08:00
  skipFridays: boolean;
  islamicMode: boolean;
  minCoverageRatio: number; // e.g. 1.2
}

export interface ApproverEntry {
  id: string;
  memberId: string;
  nameAr: string;
  nameEn: string;
  roleTitleAr: string;
  roleTitleEn: string;
  order: number;
  isFallback: boolean;
  requiredForFinancing: boolean;
}

export interface HumanOversightConfig {
  dualApprovalRequired: true; // locked on for financing
  approvers: ApproverEntry[];
  approvalMethod: 'BIOMETRIC' | 'OTP';
  autoExpireHours: number;
}

export interface QuickEditOverridesConfig {
  activeFinancingBridge: {
    sourceOmr: number;
    overrideOmr: number | null;
  };
  variableSupplierCosts: {
    sourceOmr: number;
    overrideOmr: number | null;
  };
  lateCustomersCount: {
    sourceCount: number;
    overrideCount: number | null;
  };
}

export interface CompanyAgentSettings {
  companyId: string;
  agentActive: boolean;
  lastSyncAt: string;
  dataSources: DataSourceConfig[];
  forecast: ForecastTriggersConfig;
  guardrails: GuardrailsConfig;
  oversight: HumanOversightConfig;
  quickEdit: QuickEditOverridesConfig;
}

export interface SettingsBundle {
  user: UserAccount;
  cr: CommercialRegistration;
  companies: SettingsCompany[];
  activeCompanyId: string;
  security: SecuritySettings;
  notifications: NotificationPreference;
  consents: ConsentRecord[];
  auditLogs: SettingsAuditLogEntry[];
  agentByCompany: Record<string, CompanyAgentSettings>;
}
