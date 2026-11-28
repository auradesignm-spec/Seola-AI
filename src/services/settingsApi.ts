import {
  createChainedAuditEntry,
  evaluatePasswordStrength,
  validatePhoneNumber,
  verifyAuditChain,
  type AuditChainVerificationResult,
} from '../engine/settingsCrypto';
import type {
  CompanyAgentSettings,
  DataSourceConfig,
  DataSourceKey,
  NotificationPreference,
  SecuritySettings,
  SettingsAuditLogEntry,
  SettingsBundle,
  SettingsCompany,
  TeamMember,
  UserAccount,
} from '../types/settings';

const TODAY_ISO = '2026-11-28';

function buildSalemContractingAgent(): CompanyAgentSettings {
  const dataSources: DataSourceConfig[] = [
    {
      key: 'nbo_account_feed',
      titleAr: 'ربط حسابات بنك عُمان الوطني (NBO Live Feed)',
      titleEn: 'NBO Account Feed (Live Balance)',
      drivesCardAr: 'يغذي بطاقة: الرصيد الحي في NBO (تلقائي)',
      drivesCardEn: 'Drives card: Live balance in NBO (automatic)',
      status: 'CONNECTED',
      connectionMethodAr: 'NBO Open Banking OAuth 2.0 + Webhook',
      connectionMethodEn: 'NBO Open Banking OAuth 2.0 + Webhook',
      endpointUrl: 'https://openbanking.nbo.om/v2/corporate/accounts',
      secretMask: '•••• last updated 2026-11-18',
      secretLastUpdated: '2026-11-18',
      syncFrequency: 'REALTIME',
      lastSyncAt: '2026-11-28T09:10:00Z',
      lastTestLatencyMs: 118,
      lastTestRecordCount: 42,
      nboClientId: 'NBO-OB-SMC-1482910',
      nboWebhookUrl: 'https://api.seola.om/webhooks/nbo/salem-contracting',
      nboHistoryMonths: 12,
    },
    {
      key: 'customer_invoices',
      titleAr: 'فواتير العملاء والذمم المدينة',
      titleEn: 'Customer Invoices & Receivables',
      drivesCardAr: 'يغذي بطاقة: فواتيرك عند العملاء (مبيعات آجلة)',
      drivesCardEn: 'Drives card: Customer invoices (credit sales)',
      status: 'CONNECTED',
      connectionMethodAr: 'ربط API محاسبي / استيراد CSV',
      connectionMethodEn: 'Invoicing API / CSV & Excel Import',
      endpointUrl: 'https://erp.salemcontracting.om/api/v1/receivables',
      secretMask: '•••• last updated 2026-11-15',
      secretLastUpdated: '2026-11-15',
      syncFrequency: 'HOURLY',
      lastSyncAt: '2026-11-28T09:00:00Z',
      lastTestLatencyMs: 164,
      lastTestRecordCount: 3,
      invoiceMode: 'API',
      fieldMappings: [
        {
          targetField: 'customer',
          labelAr: 'اسم العميل',
          labelEn: 'Customer',
          sourceColumn: 'Client_Name_AR',
          sampleValue: 'عُمانتل للمشاريع',
        },
        {
          targetField: 'invoice_no',
          labelAr: 'رقم الفاتورة',
          labelEn: 'Invoice No.',
          sourceColumn: 'INV_REF',
          sampleValue: 'INV-SC-101',
        },
        {
          targetField: 'amount',
          labelAr: 'المبلغ (OMR)',
          labelEn: 'Amount (OMR)',
          sourceColumn: 'Amount_OMR',
          sampleValue: '2,500.000',
        },
        {
          targetField: 'issue_date',
          labelAr: 'تاريخ الإصدار',
          labelEn: 'Issue Date',
          sourceColumn: 'Issued_On',
          sampleValue: '2026-10-12',
        },
        {
          targetField: 'due_date',
          labelAr: 'تاريخ الاستحقاق',
          labelEn: 'Due Date',
          sourceColumn: 'Due_On',
          sampleValue: '2026-11-18',
        },
        {
          targetField: 'status',
          labelAr: 'الحالة',
          labelEn: 'Status',
          sourceColumn: 'Pay_Status',
          sampleValue: 'OVERDUE',
        },
      ],
    },
    {
      key: 'customers_directory',
      titleAr: 'دليل العملاء وسياسة VIP',
      titleEn: 'Customers Directory & VIP Rules',
      status: 'CONNECTED',
      connectionMethodAr: 'مزامنة سجل العملاء التجاري',
      connectionMethodEn: 'Synced Corporate CRM Directory',
      endpointUrl: 'https://erp.salemcontracting.om/api/v1/customers',
      secretMask: '•••• last updated 2026-11-15',
      secretLastUpdated: '2026-11-15',
      syncFrequency: 'DAILY',
      lastSyncAt: '2026-11-28T06:00:00Z',
      lastTestLatencyMs: 92,
      lastTestRecordCount: 3,
      customers: [
        {
          id: 'cust-omantel',
          nameAr: 'عُمانتل — مشاريع البنية التحتية',
          nameEn: 'Omantel Infrastructure Projects',
          phone: '+968 9912 4401',
          email: 'ap@omantel.om',
          preferredLang: 'ar',
          isVip: true,
          avgDaysToPay: 42,
          overdueAmountOmr: 2500.0,
        },
        {
          id: 'cust-sohar',
          nameAr: 'شركة صحار للتطوير العقاري',
          nameEn: 'Sohar Real Estate Development',
          phone: '+968 9244 8810',
          email: 'finance@sohardev.om',
          preferredLang: 'ar',
          isVip: false,
          avgDaysToPay: 29,
          overdueAmountOmr: 2500.0,
        },
        {
          id: 'cust-batinah',
          nameAr: 'الباطنة للطاقة والإنشاءات',
          nameEn: 'Al Batinah Energy & Construction',
          phone: '+968 9518 3322',
          email: 'payables@batinah-ec.om',
          preferredLang: 'en',
          isVip: false,
          avgDaysToPay: 24,
          overdueAmountOmr: 1000.0,
        },
      ],
    },
    {
      key: 'payroll_wps',
      titleAr: 'مسير رواتب نظام حماية الأجور (WPS)',
      titleEn: 'Oman WPS Payroll Schedule',
      status: 'CONNECTED',
      connectionMethodAr: 'جدول رواتب NBO WPS الشهري (مقفل — ثابت)',
      connectionMethodEn: 'NBO WPS Bank Payroll Schedule (Fixed — Locked)',
      endpointUrl: 'https://corporate.nbo.om/wps/schedules/salem-contracting',
      secretMask: '•••• last updated 2026-11-01',
      secretLastUpdated: '2026-11-01',
      syncFrequency: 'DAILY',
      lastSyncAt: '2026-11-28T07:30:00Z',
      lastTestLatencyMs: 140,
      lastTestRecordCount: 12,
      wpsSourceType: 'BANK_SCHEDULE',
      wpsPayDay: 28,
      wpsEmployeeCount: 12,
      wpsMonthlyTotalOmr: 2756.0,
    },
    {
      key: 'fixed_obligations',
      titleAr: 'الالتزامات الثابتة (إيجار، خدمات، أقساط)',
      titleEn: 'Fixed Monthly Obligations',
      status: 'CONNECTED',
      connectionMethodAr: 'دفتر الالتزامات المتكررة (ممنوع التأجيل)',
      connectionMethodEn: 'Recurring Fixed Ledger (Never Defer Lock)',
      endpointUrl: 'https://erp.salemcontracting.om/api/v1/fixed-bills',
      secretMask: '•••• last updated 2026-11-01',
      secretLastUpdated: '2026-11-01',
      syncFrequency: 'DAILY',
      lastSyncAt: '2026-11-28T07:30:00Z',
      lastTestLatencyMs: 88,
      lastTestRecordCount: 3,
      fixedObligations: [
        {
          id: 'fix-rent',
          titleAr: 'إيجار ورشة الرسيل الصناعية',
          titleEn: 'Rusayl Industrial Workshop Rent',
          category: 'RENT',
          amountOmr: 650.0,
          dueDay: 1,
          lockedNeverDefer: true,
        },
        {
          id: 'fix-util',
          titleAr: 'الكهرباء والمياه (نماء)',
          titleEn: 'Nama Electricity & Water',
          category: 'UTILITIES',
          amountOmr: 180.0,
          dueDay: 5,
          lockedNeverDefer: true,
        },
        {
          id: 'fix-equip',
          titleAr: 'قسط تمويل المعدات الثقيلة',
          titleEn: 'Heavy Equipment Instalment',
          category: 'LOAN_INSTALMENT',
          amountOmr: 170.0,
          dueDay: 10,
          lockedNeverDefer: true,
        },
      ],
    },
    {
      key: 'suppliers_payables',
      titleAr: 'الموردون والذمم الدائنة المتغيرة',
      titleEn: 'Suppliers & Variable Payables',
      drivesCardAr: 'يغذي بطاقة: الالتزامات القادمة خلال 15 يوماً',
      drivesCardEn: 'Drives card: Upcoming obligations within 15 days',
      status: 'CONNECTED',
      connectionMethodAr: 'سجل فواتير الموردين وفترات السماح',
      connectionMethodEn: 'Supplier Ledger & Grace Terms',
      endpointUrl: 'https://erp.salemcontracting.om/api/v1/suppliers',
      secretMask: '•••• last updated 2026-11-19',
      secretLastUpdated: '2026-11-19',
      syncFrequency: 'HOURLY',
      lastSyncAt: '2026-11-28T08:45:00Z',
      lastTestLatencyMs: 109,
      lastTestRecordCount: 2,
      suppliers: [
        {
          id: 'sup-steel',
          nameAr: 'شركة الخليج لمواد البناء',
          nameEn: 'Gulf Building Materials LLC',
          contact: '+968 9401 7722',
          amountOmr: 1500.0,
          dueDate: '2026-12-09',
          deferrable: true,
          graceDays: 10,
          noticeChannel: 'WHATSAPP',
        },
        {
          id: 'sup-logistics',
          nameAr: 'نقل مسقط للمعدات',
          nameEn: 'Muscat Heavy Transport',
          contact: 'accounts@muscattransport.om',
          amountOmr: 420.0,
          dueDate: '2026-12-12',
          deferrable: false,
          graceDays: 0,
          noticeChannel: 'EMAIL',
        },
      ],
    },
    {
      key: 'payment_gateway',
      titleAr: 'بوابة روابط الدفع (NBO Pay / ثواني)',
      titleEn: 'Payment-Link Gateway (NBO Pay / Thawani)',
      status: 'CONNECTED',
      connectionMethodAr: 'NBO Pay Corporate Gateway API',
      connectionMethodEn: 'NBO Pay Production Gateway',
      endpointUrl: 'https://pay.nbo.om/api/v2/payment-links',
      secretMask: '•••• last updated 2026-11-10',
      secretLastUpdated: '2026-11-10',
      syncFrequency: 'REALTIME',
      lastSyncAt: '2026-11-28T09:12:00Z',
      lastTestLatencyMs: 95,
      lastTestRecordCount: 8,
      gatewayProvider: 'NBO_PAY',
      gatewayMerchantId: 'NBO-MER-1482910',
      gatewayCallbackUrl: 'https://api.seola.om/callbacks/nbo-pay',
      gatewayAutoMatch: true,
    },
    {
      key: 'financing_products',
      titleAr: 'منتجات التمويل والتسهيلات (NBO / مُزن)',
      titleEn: 'NBO & Muzn Financing Products',
      drivesCardAr: 'يغذي بطاقة: جسر التمويل النشط',
      drivesCardEn: 'Drives metric: Active financing bridge',
      status: 'CONNECTED',
      connectionMethodAr: 'تسهيلات NBO ومرابحة مُزن المعتمدة مسبقاً',
      connectionMethodEn: 'NBO Corporate Overdraft & Muzn Islamic Facility',
      endpointUrl: 'https://corporate.nbo.om/api/v1/credit-facilities',
      secretMask: '•••• last updated 2026-11-05',
      secretLastUpdated: '2026-11-05',
      syncFrequency: 'DAILY',
      lastSyncAt: '2026-11-28T06:00:00Z',
      lastTestLatencyMs: 132,
      lastTestRecordCount: 3,
      overdraftLimitOmr: 5000.0,
      overdraftUsedOmr: 1500.0,
      overdraftRatePct: 6.25,
      microCreditMaxOmr: 3500.0,
      microCreditTermDays: 30,
      microCreditRatePct: 5.9,
      muznMurabahaRatePct: 5.4,
    },
    {
      key: 'eligibility_collateral',
      titleAr: 'بيانات الأهلية الائتمانية والضمانات',
      titleEn: 'Eligibility & Collateral Data',
      status: 'NEEDS_ATTENTION',
      connectionMethodAr: 'ملف الاعتماد والضمانات البنكية',
      connectionMethodEn: 'Underwriting Docs & Collateral Registry',
      endpointUrl: 'https://corporate.nbo.om/api/v1/collateral-vault',
      secretMask: '•••• last updated 2026-10-22',
      secretLastUpdated: '2026-10-22',
      syncFrequency: 'MANUAL',
      lastSyncAt: '2026-11-20T11:20:00Z',
      lastTestLatencyMs: 215,
      lastTestRecordCount: 4,
      statementMonthsAvailable: 12,
      salesRegularityBand: 'HIGH',
      collateralType: 'COMPANY_CHEQUE',
      collateralDocs: [
        'CR_Certificate_1482910_2026.pdf',
        'NBO_12M_Statements_Verified.pdf',
        'Guarantee_Cheque_Signed_Copy.pdf',
      ],
    },
    {
      key: 'messaging_channels',
      titleAr: 'قنوات المراسلة وقوالب التحصيل',
      titleEn: 'Messaging Channels & Templates',
      status: 'CONNECTED',
      connectionMethodAr: 'WhatsApp Business + SMS Oman + SMTP',
      connectionMethodEn: 'WhatsApp Business API + Oman SMS + SMTP',
      endpointUrl: 'https://graph.facebook.com/v20.0/nbo-seola-wa',
      secretMask: '•••• last updated 2026-11-12',
      secretLastUpdated: '2026-11-12',
      syncFrequency: 'REALTIME',
      lastSyncAt: '2026-11-28T09:05:00Z',
      lastTestLatencyMs: 74,
      lastTestRecordCount: 2,
      whatsappNumberId: 'OM-WA-96824701122',
      smsSenderId: 'SEOLA-NBO',
      smtpSender: 'collections@salemcontracting.om',
      templateAr:
        'السلام عليكم {customer_name}، تذكير ودي بخصوص الفاتورة رقم {invoice_no} بقيمة {amount} والمستحقة بتاريخ {due_date}. يمكنكم السداد مباشرة عبر رابط NBO Pay الآمن: {pay_link}',
      templateEn:
        'Dear {customer_name}, friendly reminder for invoice {invoice_no} of {amount} due on {due_date}. Settle instantly via NBO Pay: {pay_link}',
    },
    {
      key: 'llm_engine',
      titleAr: 'محرك الذكاء الاصطناعي واللغة (للمسؤول)',
      titleEn: 'LLM & Agent Engine (Admin Only)',
      status: 'CONNECTED',
      connectionMethodAr: 'خادم سيولة الوكيل المُقيّد (Zero-Math LLM)',
      connectionMethodEn: 'Restricted Narrative LLM Gateway (Zero-Math)',
      endpointUrl: 'https://ai-gateway.seola.om/v1/agent-narrative',
      secretMask: '•••• last updated 2026-11-25',
      secretLastUpdated: '2026-11-25',
      syncFrequency: 'REALTIME',
      lastSyncAt: '2026-11-28T09:14:00Z',
      lastTestLatencyMs: 145,
      lastTestRecordCount: 1,
      llmProvider: 'NBO Managed Sovereign AI (Gemini 2.5 Flash)',
      llmTone: 'FORMAL',
      llmDefaultLang: 'ar',
    },
  ];

  return {
    companyId: 'salem-contracting',
    agentActive: true,
    lastSyncAt: '2026-11-28T09:14:00Z',
    dataSources,
    forecast: {
      horizonDays: 15,
      shortfallThresholdOmr: 0,
      minCashBufferOmr: 250,
      conservativeMode: true,
      rescuePlanOrder: ['collect_receivables', 'defer_suppliers', 'nbo_bridge'],
    },
    guardrails: {
      maxAutoAmountOmr: 2500,
      maxSupplierDeferralDays: 10,
      earlyPaymentDiscountPct: 0,
      collectionsMode: 'REVIEW_BEFORE_SEND',
      maxRemindersPerWeek: 2,
      quietHoursStart: '21:00',
      quietHoursEnd: '08:00',
      skipFridays: true,
      islamicMode: false,
      minCoverageRatio: 1.2,
    },
    oversight: {
      dualApprovalRequired: true,
      approvalMethod: 'BIOMETRIC',
      autoExpireHours: 24,
      approvers: [
        {
          id: 'apr-owner',
          memberId: 'tm-salem',
          nameAr: 'سالم بن حمد السيابي',
          nameEn: 'Salem Al-Siyabi',
          roleTitleAr: 'المالك والمدير المفوض',
          roleTitleEn: 'Owner & Authorized Signatory',
          order: 1,
          isFallback: false,
          requiredForFinancing: true,
        },
        {
          id: 'apr-fm',
          memberId: 'tm-fatma',
          nameAr: 'فاطمة البلوشية',
          nameEn: 'Fatma Al-Balushi',
          roleTitleAr: 'المديرة المالية (احتياطي)',
          roleTitleEn: 'Finance Manager (Fallback)',
          order: 2,
          isFallback: true,
          requiredForFinancing: false,
        },
        {
          id: 'apr-nbo',
          memberId: 'nbo-officer',
          nameAr: 'موظف ائتمان بنك عُمان الوطني',
          nameEn: 'NBO / Muzn Credit Officer',
          roleTitleAr: 'اعتماد البنك الإلزامي',
          roleTitleEn: 'Mandatory Bank Underwriter',
          order: 3,
          isFallback: false,
          requiredForFinancing: true,
        },
      ],
    },
    quickEdit: {
      activeFinancingBridge: { sourceOmr: 1500.0, overrideOmr: null },
      variableSupplierCosts: { sourceOmr: 1500.0, overrideOmr: null },
      lateCustomersCount: { sourceCount: 3, overrideCount: null },
    },
  };
}

function buildSalemTradingAgent(): CompanyAgentSettings {
  const base = buildSalemContractingAgent();
  return {
    ...base,
    companyId: 'salem-trading-branch',
    agentActive: true,
    lastSyncAt: '2026-11-28T08:40:00Z',
    dataSources: base.dataSources.map((src) => {
      if (src.key === 'nbo_account_feed') {
        return {
          ...src,
          nboClientId: 'NBO-OB-STB-1482910-B2',
          nboWebhookUrl: 'https://api.seola.om/webhooks/nbo/salem-trading-branch',
        };
      }
      if (src.key === 'payroll_wps') {
        return { ...src, wpsEmployeeCount: 6, wpsMonthlyTotalOmr: 1450.0 };
      }
      if (src.key === 'payment_gateway') {
        return { ...src, status: 'NEEDS_ATTENTION' as const, gatewayProvider: 'THAWANI_SANDBOX' as const };
      }
      if (src.key === 'messaging_channels') {
        return { ...src, status: 'NOT_CONNECTED' as const };
      }
      return src;
    }),
    guardrails: {
      ...base.guardrails,
      maxAutoAmountOmr: 1800,
      islamicMode: true,
    },
    quickEdit: {
      activeFinancingBridge: { sourceOmr: 0, overrideOmr: null },
      variableSupplierCosts: { sourceOmr: 700, overrideOmr: null },
      lateCustomersCount: { sourceCount: 2, overrideCount: null },
    },
  };
}

async function seedInitialAuditEntries(): Promise<SettingsAuditLogEntry[]> {
  const e1 = await createChainedAuditEntry(null, {
    id: 'saud-1',
    timestamp: '2026-11-28T07:30:00Z',
    companyId: 'salem-contracting',
    actor: 'agent',
    actionAr: 'مزامنة حساب NBO ورصد عجز رواتب WPS (12 موظف)',
    actionEn: 'Synced NBO feed & flagged 15-day WPS payroll obligations',
    amountOmr: 3756.0,
  });
  const e2 = await createChainedAuditEntry(e1, {
    id: 'saud-2',
    timestamp: '2026-11-28T08:15:00Z',
    companyId: 'salem-contracting',
    actor: 'owner',
    actionAr: 'ضبط سقف الجسر التمويلي التلقائي وتفعيل التحقق المزدوج',
    actionEn: 'Configured auto-bridge guardrail cap & dual oversight policy',
    amountOmr: 2500.0,
  });
  const e3 = await createChainedAuditEntry(e2, {
    id: 'saud-3',
    timestamp: '2026-11-28T09:00:00Z',
    companyId: 'salem-contracting',
    actor: 'officer',
    actionAr: 'اعتماد أهليّة التسهيل الائتماني المسبق (تغطية 2343.8%)',
    actionEn: 'Verified pre-underwritten bridge facility eligibility (2343.8% coverage)',
    amountOmr: 1500.0,
  });
  return [e1, e2, e3];
}

let inMemoryBundlePromise: Promise<SettingsBundle> | null = null;

async function buildInitialBundle(): Promise<SettingsBundle> {
  const auditLogs = await seedInitialAuditEntries();
  return {
    user: {
      id: 'usr-salem-01',
      displayNameAr: 'سالم بن حمد السيابي',
      displayNameEn: 'Salem Hamad Al-Siyabi',
      avatarDataUrl: null,
      email: 'salem@salemcontracting.om',
      phoneCountryCode: '+968',
      phoneNumber: '91234567',
      phoneVerified: true,
      preferredLanguage: 'ar',
      themePreference: 'light',
      passwordLastUpdated: '2026-11-02',
    },
    cr: {
      crNumber: '1482910',
      legalNameAr: 'شركة سالم للصيانة والمقاولات ش.م.م',
      legalNameEn: 'Salem Maintenance & Contracting LLC',
      issueDate: '2019-04-14',
      expiryDate: '2027-01-12', // Expiring in < 60 days from 2026-11-28 so warning badge renders visibly
      activityTypeAr: 'المقاولات الإنشائية والصيانة والتجارة العامة',
      activityTypeEn: 'Building Maintenance, Contracting & General Trading',
    },
    companies: [
      {
        id: 'salem-contracting',
        crNumber: '1482910',
        nameAr: 'شركة سالم للصيانة والمقاولات ش.م.م',
        nameEn: 'Salem Maintenance & Contracting LLC',
        branchSectorAr: 'المركز الرئيسي · المقاولات والصيانة — مسقط',
        branchSectorEn: 'Head Office · Maintenance & Contracting — Muscat',
        linkedNboAccount: 'NBO-OM-••••-8821',
        contactEmail: 'finance@salemcontracting.om',
        contactPhone: '+968 2450 8821',
        status: 'ACTIVE',
        balanceOmr: 3500.0,
        receivablesOmr: 6000.0,
        lateCustomersCount: 3,
        obligations15dOmr: 3756.0,
        employeeCount: 12,
        activeBridgeOmr: 1500.0,
        coverageRatioPct: 2343.8,
        bankAccounts: [
          {
            id: 'ba-1',
            accountMask: 'NBO-OM-••••-8821',
            ibanMask: 'OM44 0100 •••• •••• 8821',
            accountTypeAr: 'حساب جاري للشركات (التشغيلي)',
            accountTypeEn: 'Corporate Current Account (Operating)',
            currency: 'OMR',
            balanceOmr: 3500.0,
            selectedForMonitoring: true,
          },
          {
            id: 'ba-2',
            accountMask: 'NBO-OM-••••-9014',
            ibanMask: 'OM44 0100 •••• •••• 9014',
            accountTypeAr: 'حساب رواتب WPS المخصص',
            accountTypeEn: 'Dedicated WPS Payroll Account',
            currency: 'OMR',
            balanceOmr: 820.0,
            selectedForMonitoring: true,
          },
        ],
        teamMembers: [
          {
            id: 'tm-salem',
            nameAr: 'سالم بن حمد السيابي',
            nameEn: 'Salem Al-Siyabi',
            role: 'OWNER',
            contact: 'salem@salemcontracting.om',
            isApprover: true,
            status: 'ACTIVE',
          },
          {
            id: 'tm-fatma',
            nameAr: 'فاطمة البلوشية',
            nameEn: 'Fatma Al-Balushi',
            role: 'FINANCE_MANAGER',
            contact: '+968 9234 5511',
            isApprover: true,
            status: 'ACTIVE',
          },
          {
            id: 'tm-nasser',
            nameAr: 'ناصر الحارثي',
            nameEn: 'Nasser Al-Harthi',
            role: 'VIEWER',
            contact: 'audit@salemcontracting.om',
            isApprover: false,
            status: 'ACTIVE',
          },
        ],
      },
      {
        id: 'salem-trading-branch',
        crNumber: '1482910',
        nameAr: 'فرع سالم التجاري',
        nameEn: 'Salem Trading Branch',
        branchSectorAr: 'فرع التوريدات والتجارة — صحار',
        branchSectorEn: 'Trading & Supply Branch — Sohar',
        linkedNboAccount: 'NBO-OM-••••-4410',
        contactEmail: 'sohar@salemcontracting.om',
        contactPhone: '+968 2684 4410',
        status: 'ACTIVE',
        balanceOmr: 4250.0,
        receivablesOmr: 3100.0,
        lateCustomersCount: 2,
        obligations15dOmr: 2150.0,
        employeeCount: 6,
        activeBridgeOmr: 0.0,
        coverageRatioPct: 320.0,
        bankAccounts: [
          {
            id: 'ba-3',
            accountMask: 'NBO-OM-••••-4410',
            ibanMask: 'OM44 0100 •••• •••• 4410',
            accountTypeAr: 'حساب فرع التجارة (NBO)',
            accountTypeEn: 'Branch Trading Account (NBO)',
            currency: 'OMR',
            balanceOmr: 4250.0,
            selectedForMonitoring: true,
          },
        ],
        teamMembers: [
          {
            id: 'tm-salem-b',
            nameAr: 'سالم بن حمد السيابي',
            nameEn: 'Salem Al-Siyabi',
            role: 'OWNER',
            contact: 'salem@salemcontracting.om',
            isApprover: true,
            status: 'ACTIVE',
          },
          {
            id: 'tm-khalid-b',
            nameAr: 'خالد المعمري',
            nameEn: 'Khalid Al-Maamari',
            role: 'FINANCE_MANAGER',
            contact: 'khalid@salemcontracting.om',
            isApprover: false,
            status: 'ACTIVE',
          },
        ],
      },
    ],
    activeCompanyId: 'salem-contracting',
    security: {
      twoFactorSmsEnabled: true,
      passkeyBiometricEnabled: true,
      requireAuthForAllApprovals: true,
      biometricLockedAboveOmr: 1000,
      activeSessions: [
        {
          id: 'sess-mac',
          deviceNameAr: 'MacBook Pro · Chrome 131',
          deviceNameEn: 'MacBook Pro · Chrome 131',
          locationAr: 'مسقط، سلطنة عُمان',
          locationEn: 'Muscat, Oman',
          ipAddress: '185.44.112.19',
          lastActiveAt: '2026-11-28T09:15:00Z',
          isCurrent: true,
        },
        {
          id: 'sess-iphone',
          deviceNameAr: 'iPhone 16 Pro · Seola App (Face ID)',
          deviceNameEn: 'iPhone 16 Pro · Seola App (Face ID)',
          locationAr: 'مسقط، سلطنة عُمان',
          locationEn: 'Muscat, Oman',
          ipAddress: '185.44.118.74',
          lastActiveAt: '2026-11-28T08:02:00Z',
          isCurrent: false,
        },
      ],
      loginHistory: [
        {
          id: 'lh-1',
          dateTime: '2026-11-28 09:15',
          deviceAr: 'MacBook Pro · Chrome',
          deviceEn: 'MacBook Pro · Chrome',
          locationAr: 'مسقط، عُمان',
          locationEn: 'Muscat, Oman',
          ipAddress: '185.44.112.19',
          methodAr: 'Face ID + كلمة المرور',
          methodEn: 'Passkey + Password',
        },
        {
          id: 'lh-2',
          dateTime: '2026-11-27 17:42',
          deviceAr: 'iPhone 16 Pro · iOS',
          deviceEn: 'iPhone 16 Pro · iOS',
          locationAr: 'صحار، عُمان',
          locationEn: 'Sohar, Oman',
          ipAddress: '185.44.118.74',
          methodAr: 'OTP + Face ID',
          methodEn: 'SMS OTP + Face ID',
        },
        {
          id: 'lh-3',
          dateTime: '2026-11-25 10:11',
          deviceAr: 'MacBook Pro · Chrome',
          deviceEn: 'MacBook Pro · Chrome',
          locationAr: 'مسقط، عُمان',
          locationEn: 'Muscat, Oman',
          ipAddress: '185.44.112.19',
          methodAr: 'كلمة المرور + OTP',
          methodEn: 'Password + SMS OTP',
        },
      ],
    },
    notifications: {
      channels: {
        push: true,
        sms: true,
        email: true,
        whatsapp: true,
      },
      events: {
        liquidityCaseOpened: true,
        invoicePaid: true,
        supplierDeferralSent: true,
        financingPrepared: true,
        approvalNeeded: true,
        disbursementDone: true,
        overdraftRepaid: true,
      },
      dailySummaryTime: '08:30',
    },
    consents: [
      {
        id: 'con-nbo',
        sourceKey: 'nbo_account_feed',
        titleAr: 'تفويض قراءة أرصدة وكشوفات NBO Open Banking',
        titleEn: 'NBO Open Banking Account Read Consent',
        scopeAr: 'قراءة الأرصدة اللحظية وتنبيهات الحركات (بدون صلاحية سحب)',
        scopeEn: 'Read-only live balances & transaction webhooks (no debit rights)',
        granted: true,
        updatedAt: '2026-11-18',
      },
      {
        id: 'con-inv',
        sourceKey: 'customer_invoices',
        titleAr: 'تفويض قراءة فواتير العملاء للتحقق من الضمان',
        titleEn: 'Client Receivables Collateral Verification Consent',
        scopeAr: 'حساب تغطية الفواتير وإعداد تذكيرات السداد',
        scopeEn: 'Compute invoice coverage ratio & prepare NBO payment links',
        granted: true,
        updatedAt: '2026-11-15',
      },
      {
        id: 'con-pay',
        sourceKey: 'payment_gateway',
        titleAr: 'تفويض مطابقة إيصالات NBO Pay التلقائية',
        titleEn: 'NBO Pay Receipt Auto-Reconciliation Consent',
        scopeAr: 'ربط المدفوعات الواردة لتسديد الجسر التمويلي تلقائياً',
        scopeEn: 'Match incoming gateway receipts to retire active bridge loans',
        granted: true,
        updatedAt: '2026-11-10',
      },
    ],
    auditLogs,
    agentByCompany: {
      'salem-contracting': buildSalemContractingAgent(),
      'salem-trading-branch': buildSalemTradingAgent(),
    },
  };
}

async function getStore(): Promise<SettingsBundle> {
  if (!inMemoryBundlePromise) {
    inMemoryBundlePromise = buildInitialBundle();
  }
  return inMemoryBundlePromise;
}

function cloneBundle(bundle: SettingsBundle): SettingsBundle {
  return JSON.parse(JSON.stringify(bundle)) as SettingsBundle;
}

async function delay(ms = 110): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

async function pushAudit(
  bundle: SettingsBundle,
  actor: 'agent' | 'owner' | 'officer',
  actionAr: string,
  actionEn: string,
  amountOmr: number | null = null,
  companyIdOverride?: string
): Promise<SettingsAuditLogEntry> {
  const prev = bundle.auditLogs.length > 0 ? bundle.auditLogs[bundle.auditLogs.length - 1] : null;
  const entry = await createChainedAuditEntry(prev, {
    id: `saud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    timestamp: new Date().toISOString(),
    companyId: companyIdOverride || bundle.activeCompanyId,
    actor,
    actionAr,
    actionEn,
    amountOmr,
  });
  bundle.auditLogs.push(entry);
  return entry;
}

export const settingsApi = {
  async getSettings(): Promise<SettingsBundle> {
    await delay(120);
    const bundle = await getStore();
    return cloneBundle(bundle);
  },

  async setActiveCompany(companyId: string): Promise<SettingsBundle> {
    await delay(80);
    const bundle = await getStore();
    if (bundle.companies.some((c) => c.id === companyId && c.status === 'ACTIVE')) {
      bundle.activeCompanyId = companyId;
    }
    return cloneBundle(bundle);
  },

  async verifyReAuth(method: 'otp' | 'biometric', codeOrToken: string): Promise<boolean> {
    await delay(140);
    if (method === 'biometric') return codeOrToken.length > 0;
    return /^\d{6}$/.test(codeOrToken.trim());
  },

  async updateProfile(patch: Partial<UserAccount>): Promise<SettingsBundle> {
    await delay(110);
    const bundle = await getStore();
    bundle.user = { ...bundle.user, ...patch };
    await pushAudit(
      bundle,
      'owner',
      'تحديث بيانات الملف الشخصي والتفضيلات',
      'Updated profile preferences & display identity'
    );
    return cloneBundle(bundle);
  },

  async requestEmailChange(newEmail: string): Promise<{ ok: boolean; error?: string }> {
    await delay(100);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      return { ok: false, error: 'Invalid email format' };
    }
    const bundle = await getStore();
    bundle.user.pendingEmail = newEmail.trim();
    return { ok: true };
  },

  async confirmEmailChange(otp: string): Promise<{ ok: boolean; bundle?: SettingsBundle; error?: string }> {
    await delay(120);
    if (!/^\d{6}$/.test(otp.trim())) {
      return { ok: false, error: 'Enter 6-digit verification code' };
    }
    const bundle = await getStore();
    if (bundle.user.pendingEmail) {
      bundle.user.email = bundle.user.pendingEmail;
      bundle.user.pendingEmail = undefined;
      await pushAudit(bundle, 'owner', 'تغيير البريد الإلكتروني الموثق', 'Verified & updated account email');
    }
    return { ok: true, bundle: cloneBundle(bundle) };
  },

  async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ ok: boolean; bundle?: SettingsBundle; error?: string }> {
    await delay(150);
    if (payload.currentPassword.length < 4) {
      return { ok: false, error: 'Current password is required' };
    }
    const strength = evaluatePasswordStrength(payload.newPassword);
    if (!strength.isValid) {
      return { ok: false, error: 'New password does not meet complexity policy' };
    }
    const bundle = await getStore();
    bundle.user.passwordLastUpdated = TODAY_ISO;
    await pushAudit(bundle, 'owner', 'تغيير كلمة مرور الحساب بعد إعادة التحقق', 'Rotated account password (re-authenticated)');
    return { ok: true, bundle: cloneBundle(bundle) };
  },

  async sendPhoneOtp(countryCode: string, phone: string): Promise<{ ok: boolean; error?: string }> {
    await delay(100);
    if (!validatePhoneNumber(countryCode, phone)) {
      return { ok: false, error: 'Invalid phone format' };
    }
    return { ok: true };
  },

  async verifyPhoneChange(payload: {
    countryCode: string;
    phoneNumber: string;
    otp: string;
    currentPassword?: string;
    requirePassword?: boolean;
  }): Promise<{ ok: boolean; bundle?: SettingsBundle; error?: string }> {
    await delay(140);
    if (!validatePhoneNumber(payload.countryCode, payload.phoneNumber)) {
      return { ok: false, error: 'Invalid phone number' };
    }
    if (!/^\d{6}$/.test(payload.otp.trim())) {
      return { ok: false, error: 'Enter 6-digit OTP' };
    }
    if (payload.requirePassword && (!payload.currentPassword || payload.currentPassword.length < 4)) {
      return { ok: false, error: 'Current password is required to change phone' };
    }
    const bundle = await getStore();
    bundle.user.phoneCountryCode = payload.countryCode;
    bundle.user.phoneNumber = payload.phoneNumber.replace(/\s+/g, '');
    bundle.user.phoneVerified = true;
    await pushAudit(
      bundle,
      'owner',
      `توثيق رقم الهاتف (${payload.countryCode} ••••${payload.phoneNumber.slice(-4)})`,
      `Verified phone number (${payload.countryCode} ••••${payload.phoneNumber.slice(-4)})`
    );
    return { ok: true, bundle: cloneBundle(bundle) };
  },

  async updateSecurity(patch: Partial<SecuritySettings>): Promise<SettingsBundle> {
    await delay(100);
    const bundle = await getStore();
    bundle.security = { ...bundle.security, ...patch };
    await pushAudit(bundle, 'owner', 'تحديث إعدادات الأمان والمصادقة', 'Updated security & 2FA controls');
    return cloneBundle(bundle);
  },

  async signOutDevice(sessionId: string): Promise<SettingsBundle> {
    await delay(90);
    const bundle = await getStore();
    bundle.security.activeSessions = bundle.security.activeSessions.filter((s) => s.id !== sessionId);
    await pushAudit(bundle, 'owner', 'إنهاء جلسة جهاز عن بُعد', 'Signed out remote device session');
    return cloneBundle(bundle);
  },

  async signOutAllOtherDevices(): Promise<SettingsBundle> {
    await delay(110);
    const bundle = await getStore();
    bundle.security.activeSessions = bundle.security.activeSessions.filter((s) => s.isCurrent);
    await pushAudit(bundle, 'owner', 'إنهاء جميع الجلسات الأخرى', 'Signed out all other active devices');
    return cloneBundle(bundle);
  },

  async updateCr(patch: Partial<SettingsBundle['cr']>): Promise<SettingsBundle> {
    await delay(120);
    const bundle = await getStore();
    bundle.cr = { ...bundle.cr, ...patch };
    await pushAudit(bundle, 'owner', 'تحديث بيانات السجل التجاري الموحد', 'Updated shared Commercial Registration record');
    return cloneBundle(bundle);
  },

  async addCompany(input: {
    nameAr: string;
    nameEn: string;
    branchSectorAr: string;
    branchSectorEn: string;
    contactEmail: string;
    contactPhone: string;
    linkedNboAccount: string;
  }): Promise<SettingsBundle> {
    await delay(140);
    const bundle = await getStore();
    const id = `branch-${Date.now().toString(36)}`;
    const newCompany: SettingsCompany = {
      id,
      crNumber: bundle.cr.crNumber, // strictly inherits account CR
      nameAr: input.nameAr,
      nameEn: input.nameEn || input.nameAr,
      branchSectorAr: input.branchSectorAr,
      branchSectorEn: input.branchSectorEn || input.branchSectorAr,
      linkedNboAccount: input.linkedNboAccount,
      contactEmail: input.contactEmail,
      contactPhone: input.contactPhone,
      status: 'ACTIVE',
      balanceOmr: 0.0,
      receivablesOmr: 0.0,
      lateCustomersCount: 0,
      obligations15dOmr: 0.0,
      employeeCount: 0,
      activeBridgeOmr: 0.0,
      coverageRatioPct: 0.0,
      bankAccounts: [
        {
          id: `ba-${Date.now().toString(36)}`,
          accountMask: input.linkedNboAccount,
          ibanMask: `OM44 0100 •••• •••• ${input.linkedNboAccount.slice(-4)}`,
          accountTypeAr: 'حساب جاري NBO مرتبط',
          accountTypeEn: 'Linked NBO Current Account',
          currency: 'OMR',
          balanceOmr: 0.0,
          selectedForMonitoring: true,
        },
      ],
      teamMembers: [
        {
          id: `tm-own-${Date.now().toString(36)}`,
          nameAr: bundle.user.displayNameAr,
          nameEn: bundle.user.displayNameEn,
          role: 'OWNER',
          contact: bundle.user.email,
          isApprover: true,
          status: 'ACTIVE',
        },
      ],
    };
    bundle.companies.push(newCompany);
    bundle.agentByCompany[id] = {
      ...buildSalemTradingAgent(),
      companyId: id,
    };
    await pushAudit(
      bundle,
      'owner',
      `إضافة منشأة/فرع جديد تحت السجل ${bundle.cr.crNumber}: ${input.nameAr}`,
      `Added new company under CR ${bundle.cr.crNumber}: ${input.nameEn || input.nameAr}`,
      null,
      id
    );
    return cloneBundle(bundle);
  },

  async updateCompany(companyId: string, patch: Partial<SettingsCompany>): Promise<SettingsBundle> {
    await delay(100);
    const bundle = await getStore();
    bundle.companies = bundle.companies.map((c) =>
      c.id === companyId ? { ...c, ...patch, crNumber: bundle.cr.crNumber } : c
    );
    await pushAudit(bundle, 'owner', 'تحديث بيانات المنشأة المرتبطة', 'Updated company branch details', null, companyId);
    return cloneBundle(bundle);
  },

  async archiveCompany(companyId: string): Promise<SettingsBundle> {
    await delay(100);
    const bundle = await getStore();
    bundle.companies = bundle.companies.map((c) =>
      c.id === companyId ? { ...c, status: 'ARCHIVED' } : c
    );
    if (bundle.activeCompanyId === companyId) {
      const firstActive = bundle.companies.find((c) => c.status === 'ACTIVE');
      if (firstActive) bundle.activeCompanyId = firstActive.id;
    }
    await pushAudit(bundle, 'owner', 'أرشفة فرع/منشأة من التداول النشط', 'Archived company branch', null, companyId);
    return cloneBundle(bundle);
  },

  async updateTeamMember(
    companyId: string,
    members: TeamMember[],
    auditNoteAr: string,
    auditNoteEn: string
  ): Promise<SettingsBundle> {
    await delay(110);
    const bundle = await getStore();
    bundle.companies = bundle.companies.map((c) =>
      c.id === companyId ? { ...c, teamMembers: members } : c
    );
    await pushAudit(bundle, 'owner', auditNoteAr, auditNoteEn, null, companyId);
    return cloneBundle(bundle);
  },

  async saveNotifications(prefs: NotificationPreference): Promise<SettingsBundle> {
    await delay(90);
    const bundle = await getStore();
    bundle.notifications = prefs;
    await pushAudit(bundle, 'owner', 'تحديث تفضيلات التنبيهات والقنوات', 'Updated notification channels & events');
    return cloneBundle(bundle);
  },

  async toggleConsent(consentId: string, granted: boolean): Promise<SettingsBundle> {
    await delay(100);
    const bundle = await getStore();
    bundle.consents = bundle.consents.map((c) =>
      c.id === consentId ? { ...c, granted, updatedAt: TODAY_ISO } : c
    );
    await pushAudit(
      bundle,
      'owner',
      granted ? 'منح موافقة وصول المصرفية المفتوحة' : 'سحب موافقة وصول المصرفية المفتوحة',
      granted ? 'Granted open-banking consent' : 'Revoked open-banking consent'
    );
    return cloneBundle(bundle);
  },

  async verifyAuditIntegrity(): Promise<AuditChainVerificationResult> {
    await delay(120);
    const bundle = await getStore();
    const sorted = [...bundle.auditLogs].sort((a, b) => a.sequence - b.sequence);
    return verifyAuditChain(sorted);
  },

  async saveAgentSettings(
    companyId: string,
    agentSettings: CompanyAgentSettings,
    auditDetail?: { ar: string; en: string; amountOmr?: number | null }
  ): Promise<SettingsBundle> {
    await delay(120);
    const bundle = await getStore();
    // Never store raw secret back into secretMask
    const sanitizedSources = agentSettings.dataSources.map((src) => ({
      ...src,
      secretMask: `•••• last updated ${src.secretLastUpdated || TODAY_ISO}`,
    }));
    bundle.agentByCompany[companyId] = {
      ...agentSettings,
      dataSources: sanitizedSources,
    };

    if (auditDetail) {
      await pushAudit(
        bundle,
        'owner',
        auditDetail.ar,
        auditDetail.en,
        auditDetail.amountOmr ?? null,
        companyId
      );
    }
    return cloneBundle(bundle);
  },

  async updateDataSourceSecret(
    companyId: string,
    sourceKey: DataSourceKey,
    newSecretInput: string,
    patch: Partial<DataSourceConfig>
  ): Promise<SettingsBundle> {
    await delay(130);
    const bundle = await getStore();
    const current = bundle.agentByCompany[companyId];
    if (!current) return cloneBundle(bundle);

    const updatedAt = newSecretInput.trim() ? TODAY_ISO : undefined;
    current.dataSources = current.dataSources.map((s) => {
      if (s.key !== sourceKey) return s;
      const dateStr = updatedAt || s.secretLastUpdated;
      return {
        ...s,
        ...patch,
        secretLastUpdated: dateStr,
        secretMask: `•••• last updated ${dateStr}`,
      };
    });

    await pushAudit(
      bundle,
      'owner',
      `تحديث بيانات الربط والاعتماد لمصدر: ${sourceKey}`,
      `Updated connection & secret credential reference for ${sourceKey}`,
      null,
      companyId
    );
    return cloneBundle(bundle);
  },

  async testConnection(
    companyId: string,
    sourceKey: DataSourceKey
  ): Promise<{ latencyMs: number; recordCount: number; bundle: SettingsBundle }> {
    await delay(220);
    const bundle = await getStore();
    const current = bundle.agentByCompany[companyId];
    const latencyMs = 68 + Math.floor(Math.random() * 95);
    let recordCount = 12;

    if (current) {
      current.dataSources = current.dataSources.map((s) => {
        if (s.key !== sourceKey) return s;
        recordCount = s.lastTestRecordCount ?? 6;
        return {
          ...s,
          status: 'CONNECTED',
          lastSyncAt: new Date().toISOString(),
          lastTestLatencyMs: latencyMs,
          lastTestRecordCount: recordCount,
        };
      });
    }

    return { latencyMs, recordCount, bundle: cloneBundle(bundle) };
  },

  async disconnectSource(companyId: string, sourceKey: DataSourceKey): Promise<SettingsBundle> {
    await delay(120);
    const bundle = await getStore();
    const current = bundle.agentByCompany[companyId];
    if (current) {
      current.dataSources = current.dataSources.map((s) =>
        s.key === sourceKey ? { ...s, status: 'NOT_CONNECTED' } : s
      );
      await pushAudit(
        bundle,
        'owner',
        `فصل مصدر البيانات: ${sourceKey}`,
        `Disconnected data source: ${sourceKey}`,
        null,
        companyId
      );
    }
    return cloneBundle(bundle);
  },

  async syncAgentNow(companyId: string): Promise<SettingsBundle> {
    await delay(260);
    const bundle = await getStore();
    const current = bundle.agentByCompany[companyId];
    if (current) {
      const nowIso = new Date().toISOString();
      current.lastSyncAt = nowIso;
      current.dataSources = current.dataSources.map((s) =>
        s.status === 'CONNECTED' ? { ...s, lastSyncAt: nowIso } : s
      );
      await pushAudit(
        bundle,
        'agent',
        'مزامنة شاملة لجميع مصادر البيانات المتصلة',
        'Full manual sync completed across connected sources',
        null,
        companyId
      );
    }
    return cloneBundle(bundle);
  },
};
