import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { createInitialWorkspaces } from './src/data/seedData';
import {
  applyProposalApproval,
  buildAgentProposal,
  computeLiquidityForecast,
  createAuditEntry,
  formatOmr,
  simulateInvoiceRepayment,
} from './src/engine/seolaMath';
import { buildDeterministicCopilotReply } from './src/engine/copilotEngine';
import type {
  AgentTaskActionResult,
  AgentTaskResolution,
  AuthSession,
  CashflowItem,
  CompanyGuardrails,
  CompanyWorkspaceState,
  CopilotChatRequest,
  PortalRole,
} from './src/types/seola';

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// In-memory store backed by deterministic seed data & user-registered establishments
let workspaces: Record<string, CompanyWorkspaceState> = createInitialWorkspaces();
const registeredPins = new Map<string, string>(); // crNumber -> scrypt salt:hash

function signToken(payload: Omit<AuthSession, 'token'>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): Omit<AuthSession, 'token'> | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Omit<AuthSession, 'token'>;
    if (Date.now() - new Date(parsed.issuedAt).getTime() > SESSION_TTL_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPin(pin: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(pin, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

interface AuthedRequest extends Request {
  session?: Omit<AuthSession, 'token'>;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const session = verifyToken(header.slice(7).trim());
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }
  req.session = session;
  next();
}

function findCompanyByCr(crNumber: string): CompanyWorkspaceState | undefined {
  return Object.values(workspaces).find((ws) => ws.company.crNumber === crNumber.trim());
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  // Public directory list (minimal metadata for portal CR selection)
  app.get('/api/auth/establishments', (_req, res) => {
    const list = Object.values(workspaces).map((ws) => ({
      id: ws.company.id,
      nameAr: ws.company.nameAr,
      nameEn: ws.company.nameEn,
      crNumber: ws.company.crNumber,
      sectorAr: ws.company.sectorAr,
      sectorEn: ws.company.sectorEn,
    }));
    res.json({ establishments: list });
  });

  // Portal Sign-In (PKI / Corporate CR / Bank Officer)
  app.post('/api/auth/login', async (req, res) => {
    const { mode, identifier, pin } = req.body as {
      mode?: 'sme' | 'bank' | 'dual';
      identifier?: string;
      pin?: string;
    };

    const cleanId = (identifier || '').trim();
    if (!cleanId) {
      res.status(400).json({ error: 'Commercial Registration or Officer ID is required' });
      return;
    }

    let role: PortalRole = 'SME_OWNER';
    let targetWs = findCompanyByCr(cleanId) || workspaces[cleanId];
    let actorNameAr = '';
    let actorNameEn = '';

    if (mode === 'bank') {
      role = 'BANK_OFFICER';
      targetWs = workspaces['salem-contracting'];
      actorNameAr = `موظف الائتمان المعتمد (${cleanId})`;
      actorNameEn = `NBO / Muzn Credit Officer (${cleanId})`;
    } else if (mode === 'dual') {
      role = 'DUAL_ADMIN';
      targetWs = targetWs || workspaces['salem-contracting'];
      actorNameAr = 'صلاحية الإشراف المزدوج التنفيذية';
      actorNameEn = 'Executive Dual-Oversight Officer';
    } else {
      if (!targetWs) {
        res.status(404).json({ error: 'No Omani establishment found for this Commercial Registration number' });
        return;
      }
      const storedPin = registeredPins.get(targetWs.company.crNumber);
      if (storedPin) {
        if (!pin || !verifyPin(pin, storedPin)) {
          res.status(401).json({ error: 'Invalid portal PIN for this establishment' });
          return;
        }
      }
      role = 'SME_OWNER';
      actorNameAr = targetWs.company.nameAr;
      actorNameEn = targetWs.company.nameEn;
    }

    const issuedAt = new Date().toISOString();
    const sessionBase: Omit<AuthSession, 'token'> = {
      actorNameAr,
      actorNameEn,
      role,
      identifier: cleanId,
      companyId: targetWs.company.id,
      issuedAt,
    };
    const token = signToken(sessionBase);

    const log = await createAuditEntry(
      targetWs.company.id,
      'PORTAL_SIGN_IN',
      `تسجيل دخول موثق عبر بوابة سيولة (${actorNameAr})`,
      `Authenticated portal sign-in (${actorNameEn})`,
      { role, identifier: cleanId },
      issuedAt
    );
    targetWs.auditLogs = [log, ...targetWs.auditLogs];

    res.json({
      session: { ...sessionBase, token },
      workspaces,
    });
  });

  // Register New Omani SME Establishment
  app.post('/api/auth/register-sme', async (req, res) => {
    const { nameAr, nameEn, crNumber, sectorAr, ownerEmail, ownerPhone, openingBalanceOmr, pin } =
      req.body as {
        nameAr?: string;
        nameEn?: string;
        crNumber?: string;
        sectorAr?: string;
        ownerEmail?: string;
        ownerPhone?: string;
        openingBalanceOmr?: number;
        pin?: string;
      };

    const cleanCr = (crNumber || '').trim();
    const cleanNameAr = (nameAr || '').trim();
    if (!cleanCr || !cleanNameAr || !ownerEmail?.trim()) {
      res.status(400).json({ error: 'Company name, CR number, and email are required' });
      return;
    }
    if (findCompanyByCr(cleanCr)) {
      res.status(409).json({ error: 'Commercial Registration number already registered' });
      return;
    }
    if (!pin || pin.trim().length < 4) {
      res.status(400).json({ error: 'Please set a portal PIN of at least 4 characters' });
      return;
    }

    const balance = Number.isFinite(Number(openingBalanceOmr))
      ? Math.max(0, Math.round(Number(openingBalanceOmr) * 1000) / 1000)
      : 2500;
    const companyId = `sme-${cleanCr.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

    registeredPins.set(cleanCr, hashPin(pin.trim()));

    const createdAt = new Date().toISOString();
    const initLog = await createAuditEntry(
      companyId,
      'SME_REGISTERED',
      `تسجيل منشأة عُمانية جديدة (${cleanNameAr} — سجل تجاري ${cleanCr})`,
      `Registered new Omani SME establishment (${nameEn?.trim() || cleanNameAr} — CR ${cleanCr})`,
      { crNumber: cleanCr, openingBalanceOmr: formatOmr(balance) },
      createdAt
    );

    workspaces[companyId] = {
      company: {
        id: companyId,
        nameAr: cleanNameAr,
        nameEn: (nameEn || cleanNameAr).trim(),
        sectorAr: (sectorAr || 'الخدمات التجارية — مسقط').trim(),
        sectorEn: 'Commercial Services — Muscat',
        crNumber: cleanCr,
        currentBalanceOmr: balance,
        activeLoanOmr: 0,
        activeLoanType: 'ISLAMIC_MUZN_MURABAHA',
        ownerEmail: ownerEmail.trim(),
        ownerPhone: (ownerPhone || '+968 9000 0000').trim(),
        nboAccountMask: `NBO-OM-••••-${cleanCr.slice(-4).padStart(4, '0')}`,
      },
      guardrails: {
        companyId,
        maxAutoLoanOmr: 3000,
        maxSupplierDelayDays: 14,
        autoRemindClients: true,
        excludeVipFromHarshReminders: true,
        islamicMuznMode: true,
        requireHumanApproval: true,
      },
      items: [
        {
          id: `PAY-${cleanCr}-01`,
          companyId,
          type: 'PAYABLE_PAYROLL',
          counterpartyNameAr: 'مسير رواتب الموظفين — نظام حماية الأجور (WPS)',
          counterpartyNameEn: 'Monthly Staff Payroll — Oman WPS',
          isVip: true,
          amountOmr: Math.round((balance + 1200) * 1000) / 1000,
          dueDate: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
          daysFromNow: 10,
          status: 'PENDING',
          canDelayWithoutPenalty: false,
        },
        {
          id: `INV-${cleanCr}-01`,
          companyId,
          type: 'RECEIVABLE',
          counterpartyNameAr: 'فاتورة عميل تجاري مستحقة',
          counterpartyNameEn: 'Overdue Corporate Client Invoice',
          isVip: false,
          amountOmr: 3500,
          dueDate: new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10),
          daysFromNow: -5,
          status: 'OVERDUE',
          canDelayWithoutPenalty: false,
          nboPaymentLink: `https://pay.nbo.om/sme/INV-${cleanCr}-01`,
        },
      ],
      proposal: null,
      auditLogs: [initLog],
    };

    const sessionBase: Omit<AuthSession, 'token'> = {
      actorNameAr: cleanNameAr,
      actorNameEn: (nameEn || cleanNameAr).trim(),
      role: 'SME_OWNER',
      identifier: cleanCr,
      companyId,
      issuedAt: createdAt,
    };

    res.status(201).json({
      session: { ...sessionBase, token: signToken(sessionBase) },
      workspaces,
    });
  });

  // Protected Workspace Read
  app.get('/api/workspaces', requireAuth, (_req, res) => {
    res.json({ workspaces });
  });

  // Run Deterministic Liquidity Scan & Proposal
  app.post('/api/workspaces/:companyId/run-agent', requireAuth, async (req: AuthedRequest, res) => {
    const ws = workspaces[req.params.companyId];
    if (!ws) {
      res.status(404).json({ error: 'Company workspace not found' });
      return;
    }

    const proposal = buildAgentProposal(ws.company, ws.guardrails, ws.items);
    const logForecast = await createAuditEntry(
      ws.company.id,
      'LIQUIDITY_FORECAST_COMPUTED',
      `فحص سيولة 15 يوماً: رصد عجز أولي بمبلغ ${formatOmr(proposal.rawDeficitOmr)}`,
      `15-day liquidity scan: detected initial deficit of ${formatOmr(proposal.rawDeficitOmr)}`,
      {
        openingBalanceOmr: formatOmr(proposal.openingBalanceOmr),
        upcomingOutflows15dOmr: formatOmr(proposal.upcomingOutflows15dOmr),
        rawDeficitOmr: formatOmr(proposal.rawDeficitOmr),
      }
    );

    const logProposal = await createAuditEntry(
      ws.company.id,
      'PROPOSAL_GENERATED_HALTED',
      `تجهيز مقترح ${proposal.financingType === 'ISLAMIC_MUZN_MURABAHA' ? 'مرابحة مُزن' : 'جسر NBO'} بمبلغ ${formatOmr(proposal.recommendedLoanOmr)} بانتظار الاعتماد المزدوج`,
      `Staged ${proposal.financingType} proposal of ${formatOmr(proposal.recommendedLoanOmr)} at Dual Approval Gate`,
      {
        proposalId: proposal.id,
        recommendedLoanOmr: formatOmr(proposal.recommendedLoanOmr),
        coveragePct: proposal.invoiceCoverageRatioPct,
      }
    );

    workspaces[ws.company.id] = {
      ...ws,
      proposal,
      auditLogs: [logProposal, logForecast, ...ws.auditLogs],
    };
    res.json({ workspace: workspaces[ws.company.id] });
  });

  // Dual Approval Gate
  app.post('/api/workspaces/:companyId/approve', requireAuth, async (req: AuthedRequest, res) => {
    const ws = workspaces[req.params.companyId];
    const { role } = req.body as { role?: 'owner' | 'bank_officer' };
    if (!ws || (role !== 'owner' && role !== 'bank_officer')) {
      res.status(400).json({ error: 'Valid workspace and approval role required' });
      return;
    }

    const { nextState, executed } = applyProposalApproval(ws, role, 'APPROVED');
    const step = role === 'owner' ? 'OWNER_APPROVED' : 'BANK_OFFICER_APPROVED';
    const roleLog = await createAuditEntry(
      ws.company.id,
      step,
      role === 'owner'
        ? 'تم توقيع واعتماد صاحب المنشأة على خطة السيولة والتمويل'
        : 'تم اعتماد موظف ائتمان NBO / مُزن للمذكرة الائتمانية',
      role === 'owner'
        ? 'SME Owner approved liquidity & financing plan'
        : 'NBO / Muzn Credit Officer approved underwriting memo',
      { proposalId: ws.proposal?.id, approvedBy: req.session?.identifier }
    );

    const extraLogs = [roleLog];
    if (executed && nextState.proposal) {
      const execLog = await createAuditEntry(
        ws.company.id,
        'EXECUTED_WITH_DUAL_APPROVAL',
        `تنفيذ وصرف فوري لمبلغ ${formatOmr(nextState.proposal.recommendedLoanOmr)} وتحديث جدولة الموردين`,
        `Disbursed ${formatOmr(nextState.proposal.recommendedLoanOmr)} bridge facility and rescheduled eligible suppliers`,
        {
          disbursedOmr: formatOmr(nextState.proposal.recommendedLoanOmr),
          newBalanceOmr: formatOmr(nextState.company.currentBalanceOmr),
        }
      );
      extraLogs.unshift(execLog);
    }

    workspaces[ws.company.id] = {
      ...nextState,
      auditLogs: [...extraLogs, ...nextState.auditLogs],
    };
    res.json({ workspace: workspaces[ws.company.id] });
  });

  // Record & Reconcile Client Invoice Settlement (Auto-Repayment Loop)
  app.post('/api/workspaces/:companyId/reconcile/:itemId', requireAuth, async (req, res) => {
    const ws = workspaces[req.params.companyId];
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const result = simulateInvoiceRepayment(ws, req.params.itemId);
    if (!result) {
      res.status(400).json({ error: 'Receivable not eligible for settlement' });
      return;
    }

    const repayLog = await createAuditEntry(
      ws.company.id,
      'AUTO_REPAYMENT_EXECUTED',
      `تحصيل فاتورة ${formatOmr(result.invoicePaidOmr)} — سداد تلقائي للبنك ${formatOmr(result.repaidToBankOmr)} وإيداع صافي ${formatOmr(result.netCreditedToCompanyOmr)}`,
      `Settled invoice ${formatOmr(result.invoicePaidOmr)} — auto-swept ${formatOmr(result.repaidToBankOmr)} to NBO/Muzn and credited ${formatOmr(result.netCreditedToCompanyOmr)}`,
      {
        itemId: req.params.itemId,
        invoicePaidOmr: formatOmr(result.invoicePaidOmr),
        repaidToBankOmr: formatOmr(result.repaidToBankOmr),
        netCreditedToCompanyOmr: formatOmr(result.netCreditedToCompanyOmr),
      }
    );

    workspaces[ws.company.id] = {
      ...result.nextState,
      auditLogs: [repayLog, ...result.nextState.auditLogs],
    };
    res.json({ workspace: workspaces[ws.company.id] });
  });

  // Update Guardrails
  app.patch('/api/workspaces/:companyId/guardrails', requireAuth, async (req, res) => {
    const ws = workspaces[req.params.companyId];
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const patch = req.body as Partial<CompanyGuardrails>;
    const updatedGuardrails: CompanyGuardrails = {
      ...ws.guardrails,
      ...patch,
      companyId: ws.company.id,
    };

    const log = await createAuditEntry(
      ws.company.id,
      'GUARDRAILS_UPDATED',
      `تحديث سياسات وضوابط الوكيل البرمجية (سقف القرض: ${formatOmr(updatedGuardrails.maxAutoLoanOmr)})`,
      `Updated programmable guardrails (Max loan cap: ${formatOmr(updatedGuardrails.maxAutoLoanOmr)})`,
      updatedGuardrails as unknown as Record<string, unknown>
    );

    workspaces[ws.company.id] = {
      ...ws,
      guardrails: updatedGuardrails,
      auditLogs: [log, ...ws.auditLogs],
    };
    res.json({ workspace: workspaces[ws.company.id] });
  });

  // Add Ledger Entry
  app.post('/api/workspaces/:companyId/items', requireAuth, async (req, res) => {
    const ws = workspaces[req.params.companyId];
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const body = req.body as Omit<CashflowItem, 'id' | 'companyId'>;
    if (!body.counterpartyNameAr?.trim() || !Number.isFinite(Number(body.amountOmr)) || Number(body.amountOmr) <= 0) {
      res.status(400).json({ error: 'Valid counterparty name and positive OMR amount required' });
      return;
    }

    const created: CashflowItem = {
      ...body,
      id: `ITEM-${Date.now().toString(36).toUpperCase()}`,
      companyId: ws.company.id,
      amountOmr: Math.round(Number(body.amountOmr) * 1000) / 1000,
    };

    const log = await createAuditEntry(
      ws.company.id,
      'LEDGER_ITEM_ADDED',
      `تسجيل بند ${created.type} بمبلغ ${formatOmr(created.amountOmr)} (${created.counterpartyNameAr})`,
      `Recorded ${created.type} entry of ${formatOmr(created.amountOmr)} (${created.counterpartyNameEn})`,
      { itemId: created.id, amountOmr: formatOmr(created.amountOmr) }
    );

    const nextItems = [created, ...ws.items];
    const refreshedProposal =
      ws.proposal &&
      ws.proposal.ownerStatus === 'PENDING' &&
      ws.proposal.bankOfficerStatus === 'PENDING'
        ? buildAgentProposal(ws.company, ws.guardrails, nextItems)
        : ws.proposal;

    workspaces[ws.company.id] = {
      ...ws,
      items: nextItems,
      proposal: refreshedProposal,
      auditLogs: [log, ...ws.auditLogs],
    };
    res.status(201).json({ workspace: workspaces[ws.company.id] });
  });

  // Re-sync NBO Core Feed / Reset Demo State
  app.post('/api/workspaces/:companyId/sync', requireAuth, async (req, res) => {
    const companyId = req.params.companyId;
    const fresh = createInitialWorkspaces();
    const seededTarget = fresh[companyId];

    if (seededTarget) {
      const syncLog = await createAuditEntry(
        companyId,
        'CORE_FEED_SYNCED',
        'إعادة ضبط ومزامنة كشوفات بنك عمان الوطني (NBO Core Banking Sync)',
        'Reset and synchronized NBO Core Banking operating ledger and balances',
        { balanceOmr: formatOmr(seededTarget.company.currentBalanceOmr) }
      );
      seededTarget.auditLogs = [syncLog, ...seededTarget.auditLogs];
      workspaces[companyId] = seededTarget;
      res.json({ workspace: workspaces[companyId] });
      return;
    }

    const existing = workspaces[companyId];
    if (!existing) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }

    const syncLog = await createAuditEntry(
      companyId,
      'CORE_FEED_SYNCED',
      'إعادة ضبط ومزامنة كشوفات بنك عمان الوطني للمنشأة',
      'Reset and synchronized custom establishment NBO operating state',
      { balanceOmr: formatOmr(existing.company.currentBalanceOmr) }
    );

    workspaces[companyId] = {
      ...existing,
      company: {
        ...existing.company,
        activeLoanOmr: 0,
      },
      items: existing.items.map((item) => ({
        ...item,
        status: item.type === 'RECEIVABLE' && item.daysFromNow <= 0 ? 'OVERDUE' : 'PENDING',
      })),
      proposal: null,
      auditLogs: [syncLog, ...existing.auditLogs],
    };
    res.json({ workspace: workspaces[companyId] });
  });

  // Real AI Autonomous Task Resolver (Server-side @google/genai gemini-4-hydrogen)
  app.post('/api/agent/resolve', requireAuth, async (req: AuthedRequest, res) => {
    const { companyId, prompt, locale } = req.body as {
      companyId?: string;
      prompt?: string;
      locale?: 'ar' | 'en';
    };

    const ws = workspaces[companyId || ''];
    if (!ws) {
      res.status(404).json({ error: 'Company workspace not found' });
      return;
    }
    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Please describe the financial task or problem for the agent to solve' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error:
          locale === 'ar'
            ? 'مفتاح GEMINI_API_KEY غير مهيأ في إعدادات الخادم (Settings > Secrets). يرجى إضافته لتفعيل محرك الذكاء التوليدي.'
            : 'GEMINI_API_KEY is not configured in Settings > Secrets on the server.',
      });
      return;
    }

    try {
      const forecast = computeLiquidityForecast(ws.company, ws.items, 15);
      const proposal = buildAgentProposal(ws.company, ws.guardrails, ws.items);

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemContext = `You are Seola AI (سيولة الذكاء الاصطناعي), an autonomous SME Liquidity & Credit Guard Agent operating inside National Bank of Oman (NBO) and Muzn Islamic Banking.
STRICT RULES:
1. Never alter or invent financial figures. Use ONLY these exact deterministic OMR values:
- Company: ${ws.company.nameAr} (${ws.company.nameEn}), CR: ${ws.company.crNumber}
- Current Operating Balance: ${formatOmr(ws.company.currentBalanceOmr)}
- Active Bridge Loan: ${formatOmr(ws.company.activeLoanOmr)}
- 15-Day Upcoming Outflows: ${formatOmr(forecast.upcomingOutflows15dOmr)}
- Overdue Receivables: ${formatOmr(forecast.overdueReceivablesOmr)}
- Raw 15-Day Deficit: ${formatOmr(forecast.rawDeficitOmr)}
- Rescheduled Supplier Relief: ${formatOmr(proposal.rescheduledReliefOmr)}
- Recommended Bridge Loan (${proposal.financingType}): ${formatOmr(proposal.recommendedLoanOmr)} (Coverage: ${proposal.invoiceCoverageRatioPct.toFixed(1)}%)
- Guardrails: maxAutoLoanOmr=${formatOmr(ws.guardrails.maxAutoLoanOmr)}, excludeVipFromHarshReminders=${ws.guardrails.excludeVipFromHarshReminders}, islamicMuznMode=${ws.guardrails.islamicMuznMode}
2. Analyze the user's request and propose concrete autonomous actions from these valid action codes: RUN_LIQUIDITY_SCAN, DRAFT_VIP_COLLECTION, RESCHEDULE_SUPPLIER_BILL, STAGE_MUZN_BRIDGE, PREPARE_WPS_SHIELD, RECOMMEND_RECONCILIATION.
3. Produce crisp, culturally authentic Omani corporate Arabic AND English responses.`;

      let aiResponseText = '';
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const aiResponse = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `User Request: ${prompt.trim()}\n\nOpen Ledger Items:\n${JSON.stringify(ws.items, null, 2)}`,
            config: {
              systemInstruction: systemContext,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  diagnosisAr: { type: Type.STRING },
                  diagnosisEn: { type: Type.STRING },
                  actionsTaken: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        actionCode: { type: Type.STRING },
                        status: { type: Type.STRING },
                        detailAr: { type: Type.STRING },
                        detailEn: { type: Type.STRING },
                      },
                    },
                  },
                  clientMessageAr: { type: Type.STRING },
                  clientMessageEn: { type: Type.STRING },
                  bankOfficerNoteAr: { type: Type.STRING },
                  bankOfficerNoteEn: { type: Type.STRING },
                  stageProposal: { type: Type.BOOLEAN },
                },
              },
            },
          });
          aiResponseText = (aiResponse.text ?? '{}').trim();
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          const rawMsg = err instanceof Error ? err.message : String(err);
          if (attempt === 0 && (rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE'))) {
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          break;
        }
      }

      if (lastErr) {
        throw lastErr;
      }

      const parsed = JSON.parse(aiResponseText) as {
        diagnosisAr?: string;
        diagnosisEn?: string;
        actionsTaken?: AgentTaskActionResult[];
        clientMessageAr?: string;
        clientMessageEn?: string;
        bankOfficerNoteAr?: string;
        bankOfficerNoteEn?: string;
        stageProposal?: boolean;
      };

      const executedAt = new Date().toISOString();
      const updatedProposal = parsed.stageProposal !== false ? proposal : ws.proposal;

      const taskLog = await createAuditEntry(
        ws.company.id,
        'AI_TASK_RESOLVED',
        `تنفيذ مهمة وكيل الذكاء الاصطناعي: ${prompt.trim().slice(0, 70)}`,
        `Executed AI Agent task resolution: ${prompt.trim().slice(0, 70)}`,
        {
          prompt: prompt.trim(),
          actions: parsed.actionsTaken?.map((a) => a.actionCode) || [],
          recommendedLoanOmr: formatOmr(proposal.recommendedLoanOmr),
        },
        executedAt
      );

      workspaces[ws.company.id] = {
        ...ws,
        proposal: updatedProposal,
        auditLogs: [taskLog, ...ws.auditLogs],
      };

      const resolution: AgentTaskResolution = {
        id: `TASK-${Date.now().toString(36).toUpperCase()}`,
        prompt: prompt.trim(),
        diagnosisAr: parsed.diagnosisAr || '',
        diagnosisEn: parsed.diagnosisEn || '',
        actionsTaken: parsed.actionsTaken || [],
        clientMessageAr: parsed.clientMessageAr || '',
        clientMessageEn: parsed.clientMessageEn || '',
        bankOfficerNoteAr: parsed.bankOfficerNoteAr || '',
        bankOfficerNoteEn: parsed.bankOfficerNoteEn || '',
        executedAt,
        auditHash: taskLog.recordHash,
      };

      res.json({ resolution, workspace: workspaces[ws.company.id] });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'Upstream AI resolution error';
      let cleanMessage = rawMessage;
      try {
        const parsedErr = JSON.parse(rawMessage) as { error?: { message?: string; code?: number } };
        if (parsedErr?.error?.message) {
          cleanMessage = parsedErr.error.message;
        }
      } catch {
        // Keep rawMessage when not JSON
      }
      const isTransient = cleanMessage.toLowerCase().includes('high demand') || rawMessage.includes('503');
      const localized =
        locale === 'ar' && isTransient
          ? 'يشهد نموذج الذكاء الاصطناعي ضغطاً مؤقتاً حالياً (503). يرجى إعادة المحاولة بعد لحظات.'
          : cleanMessage;
      res.status(isTransient ? 503 : 502).json({ error: localized });
    }
  });

  // SeolaCopilot Floating Assistant Endpoint (Conversational CR Onboarding + Gemini NBO Advisor + Heuristic Fallback)
  app.post('/api/assistant/chat', async (req, res) => {
    const body = req.body as CopilotChatRequest;
    if (!body || !body.message?.trim() || !body.context) {
      res.status(400).json({ error: 'message and context are required' });
      return;
    }

    const deterministic = buildDeterministicCopilotReply(body, workspaces);

    // For multi-step CR onboarding or instant calculator triggers, respond immediately with deterministic state
    const isOnboardingTransition =
      deterministic.nextOnboardingStep !== 'IDLE' ||
      body.context.onboardingStep !== 'IDLE' ||
      Boolean(deterministic.action?.autoLoginCr) ||
      Boolean(deterministic.action?.autoRegisterCompany) ||
      Boolean(deterministic.showCalculator);

    const apiKey = process.env.GEMINI_API_KEY;
    if (isOnboardingTransition || !apiKey) {
      res.json(deterministic);
      return;
    }

    try {
      const ws =
        (body.context.companyId && workspaces[body.context.companyId]) ||
        workspaces['salem-contracting'];
      const forecast = ws ? computeLiquidityForecast(ws.company, ws.items, 15) : null;

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = `You are SeolaCopilot (مساعد سيولة الذكي), the official AI Copilot for Seola AI inside National Bank of Oman (NBO) and Muzn Islamic Banking.
Current view: ${body.context.view} (${body.context.pathname}), Persona: ${body.context.contextRole}, Locale: ${body.context.locale}.
${
  ws && forecast
    ? `Active SME: ${ws.company.nameAr} (${ws.company.nameEn}), Balance: ${formatOmr(ws.company.currentBalanceOmr)}, 15d Outflows: ${formatOmr(forecast.upcomingOutflows15dOmr)}, 15d Deficit: ${formatOmr(forecast.rawDeficitOmr)}, Overdue Receivables: ${formatOmr(forecast.overdueReceivablesOmr)}, Active Loan: ${formatOmr(ws.company.activeLoanOmr)}, Muzn Mode: ${ws.guardrails.islamicMuznMode}.`
    : ''
}
Rules:
- Reply concisely (2-3 crisp sentences max) in ${body.context.locale === 'ar' ? 'Omani corporate Arabic' : 'concise banking English'}.
- Strictly format money as 0.000 OMR.
- Never promise automatic disbursement without Dual Human-in-the-Loop approval (SME Owner + NBO/Muzn Officer).`;

      const historyText = (body.history || [])
        .slice(-4)
        .map((h) => `${h.sender === 'user' ? 'User' : 'Assistant'}: ${h.text}`)
        .join('\n');

      const aiResponse = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `${historyText ? `${historyText}\n` : ''}User: ${body.message.trim()}`,
        config: { systemInstruction },
      });

      const text = (aiResponse.text ?? '').trim();
      res.json({
        ...deterministic,
        reply: text || deterministic.reply,
      });
    } catch {
      // Seamless heuristic fallback ensures 100% live demo uptime
      res.json(deterministic);
    }
  });

  // Mount Vite middleware in dev, or serve dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Seola AI Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
