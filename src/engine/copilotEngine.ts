import type {
  CompanyWorkspaceState,
  CopilotChatRequest,
  CopilotChatResponse,
  CopilotOnboardingStep,
  Locale,
} from '../types/seola';
import { computeLiquidityForecast, formatOmr, toBaisa } from './seolaMath';

export interface CreditCoverageEvaluation {
  receivablesOmr: number;
  bridgeLoanOmr: number;
  coverageRatioPct: number;
  tier: 'OPTIMAL' | 'ACCEPTABLE' | 'INSUFFICIENT';
  labelAr: string;
  labelEn: string;
}

/**
 * Deterministic OMR credit coverage calculation using Baisa integer math.
 */
export function calculateCreditCoverage(
  receivablesOmr: number,
  bridgeLoanOmr: number
): CreditCoverageEvaluation {
  const recBaisa = Math.max(0, toBaisa(receivablesOmr));
  const loanBaisa = Math.max(0, toBaisa(bridgeLoanOmr));

  if (loanBaisa === 0) {
    return {
      receivablesOmr: recBaisa / 1000,
      bridgeLoanOmr: 0,
      coverageRatioPct: recBaisa > 0 ? 400.0 : 100.0,
      tier: 'OPTIMAL',
      labelAr: 'مغطى بالكامل ومؤهل للاعتماد الفوري',
      labelEn: 'Fully collateralized & eligible for instant approval',
    };
  }

  const coverageRatioPct = Math.round((recBaisa / loanBaisa) * 1000) / 10;

  if (coverageRatioPct >= 150) {
    return {
      receivablesOmr: recBaisa / 1000,
      bridgeLoanOmr: loanBaisa / 1000,
      coverageRatioPct,
      tier: 'OPTIMAL',
      labelAr: 'مغطى بالكامل ومؤهل للاعتماد الفوري',
      labelEn: 'Fully collateralized & eligible for instant approval',
    };
  }

  if (coverageRatioPct >= 100) {
    return {
      receivablesOmr: recBaisa / 1000,
      bridgeLoanOmr: loanBaisa / 1000,
      coverageRatioPct,
      tier: 'ACCEPTABLE',
      labelAr: 'تغطية مقبولة مع مراجعة الضوابط',
      labelEn: 'Acceptable coverage pending guardrail review',
    };
  }

  return {
    receivablesOmr: recBaisa / 1000,
    bridgeLoanOmr: loanBaisa / 1000,
    coverageRatioPct,
    tier: 'INSUFFICIENT',
    labelAr: 'تغطية غير كافية — يتطلب تقليص مبلغ القرض',
    labelEn: 'Insufficient coverage — reduce requested facility',
  };
}

function extractCrCandidate(text: string): string | null {
  const match = text.match(/\b(\d{5,9})\b/);
  return match ? match[1] : null;
}

function buildSeededCompanyExtraction(
  cr: string,
  workspaces: Record<string, CompanyWorkspaceState>,
  locale: Locale
) {
  const existing = Object.values(workspaces).find((ws) => ws.company.crNumber === cr);
  if (existing) {
    return {
      isNew: false,
      crNumber: existing.company.crNumber,
      nameAr: existing.company.nameAr,
      nameEn: existing.company.nameEn,
      sector: locale === 'ar' ? existing.company.sectorAr : existing.company.sectorEn,
      balanceOmr: existing.company.currentBalanceOmr,
      accountMask: existing.company.nboAccountMask,
    };
  }

  return {
    isNew: true,
    crNumber: cr,
    nameAr: `مؤسسة النهضة العُمانية (${cr})`,
    nameEn: `Oman Renaissance Trading LLC (${cr})`,
    sector: locale === 'ar' ? 'الخدمات التجارية والمقاولات — مسقط' : 'Commercial & Contracting — Muscat',
    balanceOmr: 2500.0,
    accountMask: `NBO-OM-••••-${cr.slice(-4).padStart(4, '0')}`,
  };
}

/**
 * Deterministic Conversational Onboarding & Context-Aware Workspace Assistant Fallback.
 * Guarantees 100% instant availability even offline or when an external LLM key is absent.
 */
export function buildDeterministicCopilotReply(
  req: CopilotChatRequest,
  workspaces: Record<string, CompanyWorkspaceState>
): CopilotChatResponse {
  const msg = req.message.trim();
  const lower = msg.toLowerCase();
  const { view, contextRole, onboardingStep, pendingCr, locale, companyId } = req.context;
  const isAr = locale === 'ar';

  const activeWs =
    (companyId && workspaces[companyId]) ||
    workspaces['salem-contracting'] ||
    Object.values(workspaces)[0];

  // 1. Conversational CR Onboarding Flow (on Landing / Login / or explicit onboarding request)
  const crFound = extractCrCandidate(msg);
  const asksOnboarding =
    /تسجيل|سجل|دخول|ابدأ|حساب|إنشاء|ربط|login|register|onboard|start|cr\b/i.test(msg);
  const confirmsExtraction =
    /تأكيد|نعم|موافق|ادخل|افتح|استمرار|confirm|yes|proceed|open|enter/i.test(lower);

  if (
    (view !== 'workspace' || onboardingStep !== 'IDLE' || asksOnboarding) &&
    (crFound || onboardingStep !== 'IDLE' || asksOnboarding)
  ) {
    // Step 3: Confirmation after CR extraction
    if (onboardingStep === 'CONFIRM_EXTRACTION' && pendingCr && confirmsExtraction && !crFound) {
      const info = buildSeededCompanyExtraction(pendingCr, workspaces, locale);
      return {
        reply: isAr
          ? `تم التحقق بنجاح! تم ربط حساب ${info.nameAr} (${info.accountMask}) وتجهيز لوحة السيولة الاستباقية.`
          : `Verified! Connected ${info.nameEn} (${info.accountMask}) and prepared your proactive liquidity workspace.`,
        nextOnboardingStep: 'IDLE',
        pendingCr: undefined,
        action: {
          type: 'navigate',
          labelAr: `دخول فوري إلى لوحة ${info.nameAr}`,
          labelEn: `Enter ${info.nameEn} Workspace`,
          descAr: `تسجيل دخول آلي برقم السجل ${info.crNumber} وتفعيل مراقبة NBO`,
          descEn: `Instant sign-in with CR ${info.crNumber} and live NBO radar`,
          targetView: 'workspace',
          targetElementId: 'zone-agent',
          spotlightHintAr: 'اضغط "تشغيل الحل المؤتمت الآن" لمعالجة فجوة الـ 15 يوماً فوراً.',
          spotlightHintEn: 'Click "Auto-Resolve Liquidity Now" to resolve the 15-day gap immediately.',
          autoLoginCr: info.isNew ? undefined : info.crNumber,
          autoRegisterCompany: info.isNew
            ? {
                crNumber: info.crNumber,
                nameAr: info.nameAr,
                nameEn: info.nameEn,
                openingBalanceOmr: info.balanceOmr,
              }
            : undefined,
        },
        suggestions: isAr
          ? ['احسب تغطية التمويل بالريال العماني', 'سلّط الضوء على مركز حل السيولة']
          : ['Calculate OMR credit coverage', 'Spotlight liquidity resolution zone'],
      };
    }

    // Step 2: User supplied a CR number -> extract company & NBO balance
    if (crFound) {
      const info = buildSeededCompanyExtraction(crFound, workspaces, locale);
      return {
        reply: isAr
          ? `تم استخراج بيانات المنشأة من السجل التجاري العُماني (${info.crNumber}):\n• الاسم: ${info.nameAr}\n• النشاط: ${info.sector}\n• حساب NBO المرتبط: ${info.accountMask}\n• الرصيد الحي المستخرج: \u2066${formatOmr(info.balanceOmr)}\u2069\n\nهل تود تأكيد الربط والدخول مباشرة إلى لوحة التحكم؟`
          : `Extracted company profile from Oman CR (${info.crNumber}):\n• Name: ${info.nameEn}\n• Sector: ${info.sector}\n• Linked NBO Account: ${info.accountMask}\n• Opening Balance: ${formatOmr(info.balanceOmr)}\n\nConfirm to link NBO telemetry and open your workspace?`,
        nextOnboardingStep: 'CONFIRM_EXTRACTION' as CopilotOnboardingStep,
        pendingCr: info.crNumber,
        action: {
          type: 'navigate',
          labelAr: 'تأكيد ودخول لوحة التحكم فوراً',
          labelEn: 'Confirm & Enter Workspace Now',
          descAr: `ربط حساب ${info.nameAr} وفتح لوحة السيولة`,
          descEn: `Link ${info.nameEn} and launch liquidity dashboard`,
          targetView: 'workspace',
          targetElementId: 'zone-agent',
          spotlightHintAr: 'مرحباً بك! هنا يراقب الوكيل رصيدك في NBO ويحل فجوة الرواتب.',
          spotlightHintEn: 'Welcome! Here Seola AI monitors your NBO balance and resolves payroll gaps.',
          autoLoginCr: info.isNew ? undefined : info.crNumber,
          autoRegisterCompany: info.isNew
            ? {
                crNumber: info.crNumber,
                nameAr: info.nameAr,
                nameEn: info.nameEn,
                openingBalanceOmr: info.balanceOmr,
              }
            : undefined,
        },
        suggestions: isAr
          ? ['نعم، تأكيد والدخول الآن', 'تجربة سجل تجاري آخر 2094418']
          : ['Yes, confirm and sign in now', 'Try CR 2094418 instead'],
      };
    }

    // Step 1: Ask for CR number
    return {
      reply: isAr
        ? 'أهلاً بك في مساعد التسجيل السريع لـ Seola AI وبنك عمان الوطني! أدخل رقم السجل التجاري العُماني (CR) مثل 1482910 (شركة سالم للمقاولات) أو أي رقم سجل جديد لاستخراج بيانات المنشأة وربط حساب NBO خلال ثوانٍ.'
        : 'Welcome to Seola AI & NBO Rapid Onboarding! Enter your Omani Commercial Registration (CR) such as 1482910 or any new CR number to extract company details and connect NBO in seconds.',
      nextOnboardingStep: 'AWAITING_CR',
      suggestions: isAr
        ? ['1482910 — شركة البناء الحديث (سالم)', '2094418 — شركة الموج الأزرق اللوجستية', '3158890 — تسجيل منشأة جديدة']
        : ['1482910 — Salem Contracting Co.', '2094418 — BlueWave Logistics', '3158890 — Register new SME'],
    };
  }

  // 2. In-Chat OMR Liquidity & Credit Coverage Calculator Intent
  if (/حاسب|تغطي|نسبة|احسب|calculator|coverage|ratio|omr/i.test(lower)) {
    return {
      reply: isAr
        ? 'فتحت لك حاسبة السيولة وتغطية الضمان الائتماني بالريال العُماني (0.000 OMR) مباشرة داخل المحادثة. يمكنك تعديل قيمة الفواتير ومبلغ التمويل المطلوب لفحص الأهلية الفورية:'
        : 'Opened the interactive OMR Liquidity & Credit Coverage Calculator right inside our chat. Adjust client receivables and requested bridge financing to verify instant eligibility:',
      nextOnboardingStep: 'IDLE',
      showCalculator: true,
      suggestions: isAr
        ? ['سلّط الضوء على بوابة الاعتماد المزدوج', 'اشرح وضع مرابحة مُزن الإسلامية']
        : ['Spotlight Dual Approval Gate', 'Explain Muzn Islamic Murabaha mode'],
    };
  }

  // 3. Auto-Resolve / Liquidity Gap / Payroll Intent
  if (/عجز|فجوة|رواتب|حل|تشغيل|wps|deficit|resolve|payroll|gap/i.test(lower)) {
    const deficitText = activeWs
      ? formatOmr(computeLiquidityForecast(activeWs.company, activeWs.items, 15).rawDeficitOmr)
      : '3,000.000 OMR';
    return {
      reply: isAr
        ? `يرصد الوكيل فجوة سيولة متوقعة بمبلغ \u2066${deficitText}\u2069 قبل موعد رواتب WPS. يمكنك تشغيل الحل المؤتمت بضغطة زر لتأجيل فواتير الموردين المرنة بدون غرامات وتجهيز جسر السيولة.`
        : `Seola AI detects a projected 15-day liquidity gap of ${deficitText} ahead of WPS payroll. Run One-Click Auto-Resolve to shift flexible suppliers penalty-free and stage your bridge.`,
      nextOnboardingStep: 'IDLE',
      action: {
        type: 'spotlight',
        labelAr: 'توجيه إلى زر الحل المؤتمت',
        labelEn: 'Spotlight Auto-Resolve CTA',
        descAr: 'الانتقال مباشرة إلى مركز قيادة الوكيل في الشاشة',
        descEn: 'Jump & highlight the Proactive Agent Command Center',
        targetView: 'workspace',
        targetElementId: 'auto-resolve-btn-wrap',
        spotlightHintAr: 'اضغط هنا لتشغيل خطة الإنقاذ المؤتمتة (تأجيل الموردين + روابط NBO + جسر التمويل).',
        spotlightHintEn: 'Click here to execute the autonomous liquidity plan in one click.',
      },
      suggestions: isAr
        ? ['افتح حاسبة تغطية التمويل بالريال', 'انتقل إلى بوابة الاعتماد المزدوج']
        : ['Open OMR Credit Coverage Calculator', 'Spotlight Dual Approval Gate'],
    };
  }

  // 4. Dual Approval / Bank Officer Underwriting Intent
  if (/اعتماد|موافق|توقيع|بنك|موظف|سداد|approve|bank|officer|repay|zero/i.test(lower)) {
    return {
      reply: isAr
        ? contextRole === 'bank_officer'
          ? 'تغطية الفواتير للتمويل تبلغ 400.0% (تصنيف A+ مخاطر شبه معدومة) مع تفعيل حلقة السداد التلقائي عند تحصيل الفواتير. يمكنك اعتماد المذكرة من بوابة الإشراف المزدوج.'
          : 'لا يُصرف أي تمويل إلا بعد توقيعك وتوقيع موظف ائتمان NBO/مُزن معاً، وبعد الصرف يمكنك اختبار حلقة السداد التلقائي لإغلاق القرض عند 0.000 OMR.'
        : 'Receivables coverage stands at 400.0% (A+ Prime Collateral) with automated escrow repayment enabled. Sign off in the Dual Human-in-the-Loop Gate below.',
      nextOnboardingStep: 'IDLE',
      action: {
        type: 'spotlight',
        labelAr: 'تسليط الضوء على بوابة الاعتماد المزدوج',
        labelEn: 'Spotlight Dual Oversight Gate',
        descAr: 'التركيز على أزرار موافقة صاحب الشركة وموظف ائتمان NBO',
        descEn: 'Focus on SME Owner & NBO Credit Officer approval controls',
        targetView: 'workspace',
        targetElementId: 'zone-oversight',
        spotlightHintAr: 'اعتمد الخطة بصفتك صاحب الشركة وموظف البنك، ثم اختبر السداد التلقائي.',
        spotlightHintEn: 'Approve as SME Owner and Bank Officer, then test Auto-Repayment.',
      },
      suggestions: isAr
        ? ['افتح حاسبة تغطية التمويل بالريال', 'كيف أضيف فاتورة عميل جديدة؟']
        : ['Open OMR Credit Coverage Calculator', 'How do I upload a new invoice?'],
    };
  }

  // 5. Muzn Islamic Mode / VIP Clients Protection
  if (/مزن|مرابحة|إسلام|شرع|vip|عملاء|تحصيل|muzn|islamic|sharia/i.test(lower)) {
    return {
      reply: isAr
        ? 'يمكنك التبديل بنقرة واحدة بين تمويل NBO التقليدي ومرابحة السلع الإسلامية عبر مُزن، كما يحمي خيار "استثناء عملاء VIP" كبار المطورين برسائل تذكير ودية مرفقة بروابط دفع NBO.'
        : 'Switch in one click between Conventional NBO and Sharia-compliant Muzn Commodity Murabaha, while VIP Protection keeps strategic clients on courtesy NBO Link reminders.',
      nextOnboardingStep: 'IDLE',
      action: {
        type: 'spotlight',
        labelAr: 'عرض خيارات التمويل وحماية VIP',
        labelEn: 'Spotlight Financing & VIP Controls',
        descAr: 'التركيز على بطاقات التحصيل الذاتي وهندسة الجسر التمويلي',
        descEn: 'Highlight Automated Collections & NBO/Muzn Bridge Engineering',
        targetView: 'workspace',
        targetElementId: 'bridge-card-anchor',
        spotlightHintAr: 'جرّب التبديل بين تمويل NBO التقليدي ومرابحة مُزن الإسلامية من هنا.',
        spotlightHintEn: 'Switch between Conventional NBO and Muzn Islamic Murabaha here.',
      },
      suggestions: isAr
        ? ['احسب تغطية التمويل بالريال العماني', 'عرض سجل التدقيق SHA-256']
        : ['Calculate OMR credit coverage', 'Spotlight SHA-256 Governance Audit'],
    };
  }

  // 6. Smart Invoice Upload / Add Obligation
  if (/فاتور|رفع|إضاف|التزام|pdf|invoice|upload|add|expense/i.test(lower)) {
    return {
      reply: isAr
        ? 'لا تحتاج لإدخال محاسبي معقد! اضغط زر "+ إضافة فاتورة / التزام" لمحاكاة استخراج فاتورة عميل بالذكاء الاصطناعي أو إضافة التزام ثابت/متغير في 3 حقول فقط.'
        : 'No complex accounting required! Click "+ Add Invoice / Obligation" to simulate AI PDF extraction or add a fixed/variable obligation in 3 simple fields.',
      nextOnboardingStep: 'IDLE',
      action: {
        type: 'spotlight',
        labelAr: 'توجيه إلى زر الإضافة الذكية',
        labelEn: 'Spotlight Smart Add Button',
        descAr: 'تسليط الضوء على زر رفع الفواتير وإضافة الالتزامات',
        descEn: 'Highlight the Smart Invoice & Obligation trigger in the top bar',
        targetView: 'workspace',
        targetElementId: 'smart-input-trigger-anchor',
        spotlightHintAr: 'اضغط "+ إضافة فاتورة / التزام" لرفع فاتورة عميل أو إضافة مصروف ثابت/متغير.',
        spotlightHintEn: 'Click "+ Add Invoice / Obligation" to upload an invoice or add an expense.',
      },
    };
  }

  // 7. Governance / Guardrails / SHA-256 Audit
  if (/حوكمة|ضوابط|سقف|تدقيق|أمان|sha|guardrail|audit|security/i.test(lower)) {
    return {
      reply: isAr
        ? 'تضمن هندسة Seola AI فصل الرياضيات الحتمية (0.000 OMR) عن الذكاء التوليدي، مع سقف قرض آلي مبرمج (2,500.000 OMR) وسجل تدقيق SHA-256 غير قابل للتغيير.'
        : 'Seola AI strictly separates deterministic DECIMAL(15,3) arithmetic from generative AI, enforcing hard loan caps and an immutable SHA-256 audit ledger.',
      nextOnboardingStep: 'IDLE',
      action: {
        type: 'spotlight',
        labelAr: 'فتح قسم الحوكمة وسجل SHA-256',
        labelEn: 'Spotlight Governance & SHA-256 Log',
        descAr: 'الانتقال إلى ضوابط الأمان وتصدير تقرير البنك المركزي CSV',
        descEn: 'Jump to programmable guardrails & CBO CSV audit export',
        targetView: 'workspace',
        targetElementId: 'zone-governance',
        spotlightHintAr: 'اضغط هنا لفتح ضوابط الأمان وتصدير سجل SHA-256.',
        spotlightHintEn: 'Expand here to adjust guardrail caps and export the SHA-256 ledger.',
      },
    };
  }

  // Default Context-Aware Greeting / Guidance
  return {
    reply:
      view === 'workspace'
        ? isAr
          ? 'أنا وكيل سيولة الذكي المرتبط بحساب بنك عمان الوطني (NBO). أستطيع مساعدتك في تشغيل خطة إنقاذ السيولة، حساب تغطية الفواتير بالريال العُماني، أو توجيهك لأي قسم في الشاشة.'
          : 'I am your Seola AI NBO Copilot. I can help you resolve the 15-day liquidity gap, compute OMR credit coverage, or spotlight any action in the workspace.'
        : isAr
        ? 'مرحباً بك في Seola AI لبنك عمان الوطني ومُزن! يمكنني تسجيل دخولك أو إنشاء حساب منشأتك عبر رقم السجل التجاري (CR) في ثوانٍ، أو فتح حاسبة تغطية التمويل.'
        : 'Welcome to Seola AI for NBO & Muzn! I can onboard your establishment via Omani CR in seconds or open the OMR credit coverage calculator.',
    nextOnboardingStep: 'IDLE',
    suggestions:
      view === 'workspace'
        ? isAr
          ? [
              'احسب تغطية التمويل بالريال العماني',
              'حل عجز الرواتب بضغطة زر',
              'سلّط الضوء على بوابة الاعتماد المزدوج',
            ]
          : [
              'Calculate OMR credit coverage',
              'Spotlight Auto-Resolve liquidity plan',
              'Spotlight Dual Approval Gate',
            ]
        : isAr
        ? [
            'تسجيل دخول فوري برقم سجل 1482910',
            'احسب تغطية التمويل بالريال العماني',
            'إنشاء حساب منشأة جديد',
          ]
        : [
            'Instant sign-in with CR 1482910',
            'Calculate OMR credit coverage',
            'Onboard new Omani SME',
          ],
  };
}
