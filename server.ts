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
import {
  analyzeWorkspaceNextSteps,
  buildDeterministicCopilotReply,
} from './src/engine/copilotEngine';
import { computeCashflowTimeline } from './src/engine/cashflowTimeline';
import {
  applyCompanyRecordPatchToWorkspace,
  buildCompanyRecordFromWorkspace,
} from './src/engine/companyRecordSync';
import type {
  AgentTaskActionResult,
  AgentTaskResolution,
  AuthSession,
  CashflowItem,
  CompanyGuardrails,
  CompanyRecordPatch,
  CompanyWorkspaceState,
  CopilotChatRequest,
  PortalRole,
  SequentialOnboardingStep,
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

  // Register New Omani SME Establishment (Supports both quick form & zero-scratch 6-module Copilot onboarding)
  app.post('/api/auth/register-sme', async (req, res) => {
    const {
      nameAr,
      nameEn,
      crNumber,
      sectorAr,
      ownerEmail,
      ownerPhone,
      openingBalanceOmr,
      pin,
      bankingMode,
      employeeCount,
      monthlyPayrollOMR,
      payrollDayOfMonth,
      monthlyRentOMR,
      utilitiesAndFixedOMR,
      variablePayables,
      receivables,
      isNewCustomerScratch,
    } = req.body as {
      nameAr?: string;
      nameEn?: string;
      crNumber?: string;
      sectorAr?: string;
      ownerEmail?: string;
      ownerPhone?: string;
      openingBalanceOmr?: number;
      pin?: string;
      bankingMode?: 'NBO_CONVENTIONAL' | 'MUZN_ISLAMIC';
      employeeCount?: number;
      monthlyPayrollOMR?: number;
      payrollDayOfMonth?: number;
      monthlyRentOMR?: number;
      utilitiesAndFixedOMR?: number;
      variablePayables?: Array<{
        supplierName: string;
        supplierNameEn?: string;
        amountOMR: number;
        dueInDays: number;
        isFlexible: boolean;
        graceDays: number;
      }>;
      receivables?: Array<{
        clientName: string;
        clientNameEn?: string;
        amountOMR: number;
        dueInDays: number;
        isVip: boolean;
        status?: 'PENDING' | 'OVERDUE' | 'RESCHEDULED' | 'PAID';
      }>;
      isNewCustomerScratch?: boolean;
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
      : isNewCustomerScratch
      ? 0
      : 2500;
    const isMuzn = (bankingMode || 'MUZN_ISLAMIC') === 'MUZN_ISLAMIC';
    const companyId = `sme-${cleanCr.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

    registeredPins.set(cleanCr, hashPin(pin.trim()));

    const createdAt = new Date().toISOString();
    const initLog = await createAuditEntry(
      companyId,
      'SME_REGISTERED',
      `تسجيل منشأة عُمانية جديدة (${cleanNameAr} — سجل تجاري ${cleanCr})`,
      `Registered new Omani SME establishment (${nameEn?.trim() || cleanNameAr} — CR ${cleanCr})`,
      { crNumber: cleanCr, openingBalanceOmr: formatOmr(balance), isNewCustomerScratch: Boolean(isNewCustomerScratch) },
      createdAt
    );

    const items: CashflowItem[] = [];
    if (isNewCustomerScratch) {
      const payrollAmt = Math.max(0, Math.round(Number(monthlyPayrollOMR || 0) * 1000) / 1000);
      if (payrollAmt > 0) {
        items.push({
          id: `PAY-${cleanCr}-WPS`,
          companyId,
          type: 'PAYABLE_PAYROLL',
          counterpartyNameAr: 'مسير رواتب الموظفين — نظام حماية الأجور (WPS)',
          counterpartyNameEn: 'Staff Payroll Batch — Oman WPS',
          isVip: true,
          amountOmr: payrollAmt,
          dueDate: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
          daysFromNow: 10,
          status: 'PENDING',
          canDelayWithoutPenalty: false,
        });
      }
      const fixedAmt = Math.max(
        0,
        Math.round((Number(monthlyRentOMR || 0) + Number(utilitiesAndFixedOMR || 0)) * 1000) / 1000
      );
      if (fixedAmt > 0) {
        items.push({
          id: `FIX-${cleanCr}-01`,
          companyId,
          type: 'FIXED_EXPENSE',
          counterpartyNameAr: 'الالتزامات الشهرية الثابتة (إيجار وتشغيل)',
          counterpartyNameEn: 'Fixed Monthly Commitments (Rent & Operations)',
          isVip: false,
          amountOmr: fixedAmt,
          dueDate: new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10),
          daysFromNow: 8,
          status: 'PENDING',
          canDelayWithoutPenalty: false,
        });
      }
      (variablePayables || []).forEach((sup, idx) => {
        const supAmt = Math.max(0, Math.round(Number(sup.amountOMR || 0) * 1000) / 1000);
        if (supAmt > 0) {
          items.push({
            id: `SUP-${cleanCr}-${idx + 1}`,
            companyId,
            type: 'PAYABLE_SUPPLIER',
            counterpartyNameAr: sup.supplierName,
            counterpartyNameEn: sup.supplierNameEn || sup.supplierName,
            isVip: false,
            amountOmr: supAmt,
            dueDate: new Date(Date.now() + (sup.dueInDays ?? 12) * 86400000).toISOString().slice(0, 10),
            daysFromNow: sup.dueInDays ?? 12,
            status: 'PENDING',
            canDelayWithoutPenalty: Boolean(sup.isFlexible),
          });
        }
      });
      (receivables || []).forEach((rec, idx) => {
        const recAmt = Math.max(0, Math.round(Number(rec.amountOMR || 0) * 1000) / 1000);
        if (recAmt > 0) {
          items.push({
            id: `INV-${cleanCr}-${idx + 1}`,
            companyId,
            type: 'RECEIVABLE',
            counterpartyNameAr: rec.clientName,
            counterpartyNameEn: rec.clientNameEn || rec.clientName,
            isVip: Boolean(rec.isVip),
            amountOmr: recAmt,
            dueDate: new Date(Date.now() + (rec.dueInDays ?? -5) * 86400000).toISOString().slice(0, 10),
            daysFromNow: rec.dueInDays ?? -5,
            status: rec.status || 'OVERDUE',
            canDelayWithoutPenalty: false,
            nboPaymentLink: `https://pay.nbo.om/sme/INV-${cleanCr}-${idx + 1}`,
          });
        }
      });
    } else {
      items.push(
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
        }
      );
    }

    const newWorkspace: CompanyWorkspaceState = {
      company: {
        id: companyId,
        nameAr: cleanNameAr,
        nameEn: (nameEn || cleanNameAr).trim(),
        sectorAr: (sectorAr || 'الخدمات التجارية — مسقط').trim(),
        sectorEn: 'Commercial Services — Muscat',
        crNumber: cleanCr,
        currentBalanceOmr: balance,
        activeLoanOmr: 0,
        activeLoanType: isMuzn ? 'ISLAMIC_MUZN_MURABAHA' : 'CONVENTIONAL_NBO',
        ownerEmail: ownerEmail.trim(),
        ownerPhone: (ownerPhone || '+968 9000 0000').trim(),
        nboAccountMask: `NBO-OM-••••-${cleanCr.slice(-4).padStart(4, '0')}`,
      },
      guardrails: {
        companyId,
        maxAutoLoanOmr: 5000,
        maxSupplierDelayDays: 14,
        autoRemindClients: true,
        excludeVipFromHarshReminders: true,
        islamicMuznMode: isMuzn,
        requireHumanApproval: true,
      },
      items,
      proposal: null,
      auditLogs: [initLog],
    };

    const forecast = computeLiquidityForecast(newWorkspace.company, newWorkspace.items, 15);
    if (isNewCustomerScratch && forecast.rawDeficitOmr > 0) {
      newWorkspace.proposal = buildAgentProposal(
        newWorkspace.company,
        newWorkspace.guardrails,
        newWorkspace.items,
        createdAt
      );
    }

    newWorkspace.companyRecord = {
      ...buildCompanyRecordFromWorkspace(newWorkspace),
      employeeCount: employeeCount ?? (isNewCustomerScratch ? 0 : 12),
      monthlyPayrollOMR:
        monthlyPayrollOMR !== undefined
          ? Math.max(0, Math.round(Number(monthlyPayrollOMR) * 1000) / 1000)
          : buildCompanyRecordFromWorkspace(newWorkspace).monthlyPayrollOMR,
      payrollDayOfMonth: payrollDayOfMonth ?? 28,
      monthlyRentOMR:
        monthlyRentOMR !== undefined
          ? Math.max(0, Math.round(Number(monthlyRentOMR) * 1000) / 1000)
          : 0,
      utilitiesAndFixedOMR:
        utilitiesAndFixedOMR !== undefined
          ? Math.max(0, Math.round(Number(utilitiesAndFixedOMR) * 1000) / 1000)
          : 0,
      isVerified: Boolean(isNewCustomerScratch),
      onboardingStep: isNewCustomerScratch ? 'STEP_7_MONITORING' : 'STEP_2_PAYROLL',
    };
    workspaces[companyId] = newWorkspace;

    // Optional Supabase persistence if configured on the server
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseKey) {
      void fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/companies`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: newWorkspace.company.id,
          name_ar: newWorkspace.company.nameAr,
          name_en: newWorkspace.company.nameEn,
          sector_ar: newWorkspace.company.sectorAr,
          sector_en: newWorkspace.company.sectorEn,
          cr_number: newWorkspace.company.crNumber,
          current_balance_omr: newWorkspace.company.currentBalanceOmr,
          active_loan_omr: newWorkspace.company.activeLoanOmr,
          active_loan_type: newWorkspace.company.activeLoanType,
          owner_email: newWorkspace.company.ownerEmail,
          owner_phone: newWorkspace.company.ownerPhone,
          nbo_account_mask: newWorkspace.company.nboAccountMask,
        }),
      }).catch(() => {
        // Non-blocking optional remote persistence
      });
    }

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

    const nowIso = new Date().toISOString();
    workspaces[ws.company.id] = {
      ...ws,
      proposal,
      collectionsDispatchedAt: ws.collectionsDispatchedAt || nowIso,
      suppliersRescheduledAt: ws.suppliersRescheduledAt || nowIso,
      auditLogs: [logProposal, logForecast, ...ws.auditLogs],
    };
    res.json({ workspace: workspaces[ws.company.id] });
  });

  // Individual Autonomous Banking Service Execution (Copilot Stage 3 & Dashboard Cards)
  app.post('/api/workspaces/:companyId/service-action', requireAuth, async (req: AuthedRequest, res) => {
    const ws = workspaces[req.params.companyId];
    const { action } = req.body as {
      action?: 'send_nbo_links' | 'reschedule_suppliers' | 'stage_bridge_loan';
    };
    if (!ws || !action) {
      res.status(400).json({ error: 'Valid workspace and banking service action required' });
      return;
    }

    const nowIso = new Date().toISOString();
    const stagedProposal = ws.proposal || buildAgentProposal(ws.company, ws.guardrails, ws.items, nowIso);

    if (action === 'send_nbo_links') {
      const log = await createAuditEntry(
        ws.company.id,
        'NBO_LINKS_DISPATCHED',
        `إرسال روابط سداد NBO لـ ${stagedProposal.collectionDrafts.length} عملاء متأخرين مع حماية عملاء VIP`,
        `Dispatched NBO Payment Links to ${stagedProposal.collectionDrafts.length} overdue corporate clients with VIP protection`,
        {
          draftsCount: stagedProposal.collectionDrafts.length,
          overdueReceivablesOmr: formatOmr(stagedProposal.overdueReceivablesOmr),
        },
        nowIso
      );
      workspaces[ws.company.id] = {
        ...ws,
        collectionsDispatchedAt: nowIso,
        auditLogs: [log, ...ws.auditLogs],
      };
      res.json({ workspace: workspaces[ws.company.id] });
      return;
    }

    if (action === 'reschedule_suppliers') {
      const log = await createAuditEntry(
        ws.company.id,
        'SUPPLIERS_RESCHEDULED',
        `تأجيل التزامات الموردين المرنة لمدة 7 أيام بدون غرامات (توفير ${formatOmr(stagedProposal.rescheduledReliefOmr)})`,
        `Rescheduled flexible supplier obligations by 7 days penalty-free (relief: ${formatOmr(stagedProposal.rescheduledReliefOmr)})`,
        {
          rescheduledReliefOmr: formatOmr(stagedProposal.rescheduledReliefOmr),
          billsCount: stagedProposal.rescheduledBills.length,
        },
        nowIso
      );
      workspaces[ws.company.id] = {
        ...ws,
        suppliersRescheduledAt: nowIso,
        auditLogs: [log, ...ws.auditLogs],
      };
      res.json({ workspace: workspaces[ws.company.id] });
      return;
    }

    // stage_bridge_loan
    const logProposal = await createAuditEntry(
      ws.company.id,
      'PROPOSAL_GENERATED_HALTED',
      `تجهيز مقترح ${stagedProposal.financingType === 'ISLAMIC_MUZN_MURABAHA' ? 'مرابحة مُزن' : 'جسر NBO'} بمبلغ ${formatOmr(stagedProposal.recommendedLoanOmr)} بانتظار الاعتماد المزدوج`,
      `Staged ${stagedProposal.financingType} proposal of ${formatOmr(stagedProposal.recommendedLoanOmr)} at Dual Approval Gate`,
      {
        proposalId: stagedProposal.id,
        recommendedLoanOmr: formatOmr(stagedProposal.recommendedLoanOmr),
        coveragePct: stagedProposal.invoiceCoverageRatioPct,
      },
      nowIso
    );
    workspaces[ws.company.id] = {
      ...ws,
      proposal: stagedProposal,
      auditLogs: [logProposal, ...ws.auditLogs],
    };
    res.json({ workspace: workspaces[ws.company.id] });
  });

  // Update Fixed-Schema CompanyRecord Modules (Payroll, Fixed, Suppliers, Receivables, Guardrails, Verification)
  app.patch('/api/workspaces/:companyId/profile', requireAuth, async (req: AuthedRequest, res) => {
    const ws = workspaces[req.params.companyId];
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }

    const patch = (req.body || {}) as CompanyRecordPatch;
    const wasVerified = Boolean(ws.companyRecord?.isVerified);
    const updated = applyCompanyRecordPatchToWorkspace(ws, patch);
    const nowIso = new Date().toISOString();
    const isNowVerified = Boolean(updated.companyRecord?.isVerified) && !wasVerified;
    const isSettlementUpdate = Boolean(patch.updateReceivableSettlement);

    const auditStep = isNowVerified
      ? 'PROFILE_VERIFIED'
      : isSettlementUpdate
      ? 'SETTLEMENT_FORECAST_UPDATED'
      : 'PROFILE_MODULE_UPDATED';

    const summaryAr = isNowVerified
      ? 'توثيق ملف الشركة الموحد (6 وحدات) وتفعيل المراقبة الذاتية المستمرة للسيولة'
      : isSettlementUpdate && patch.updateReceivableSettlement
      ? `تحديد تاريخ توقع السداد (${patch.updateReceivableSettlement.expectedSettlementDate}) وإعادة رسم منحنى السيولة`
      : 'تحديث بيانات الملف الموحد للشركة وإعادة احتساب فجوة الـ 15 يوماً';

    const summaryEn = isNowVerified
      ? 'Verified unified 6-module CompanyRecord and activated Continuous Autonomous Monitoring'
      : isSettlementUpdate && patch.updateReceivableSettlement
      ? `Updated expected settlement date (${patch.updateReceivableSettlement.expectedSettlementDate}) and recalculated cashflow chart`
      : 'Updated CompanyRecord module and recalculated 15-day liquidity forecast';

    const log = await createAuditEntry(
      ws.company.id,
      auditStep,
      summaryAr,
      summaryEn,
      {
        patch,
        onboardingStep: updated.companyRecord?.onboardingStep,
        isVerified: updated.companyRecord?.isVerified,
      },
      nowIso
    );

    workspaces[ws.company.id] = {
      ...updated,
      auditLogs: [log, ...updated.auditLogs],
    };
    res.json({ workspace: workspaces[ws.company.id] });
  });

  // One-Click Master Rescue Bundle Approve & Execute All (NBO Pay + Suppliers + Bank Credit Memo + Owner Sign-Off)
  app.post('/api/workspaces/:companyId/approve-bundle', requireAuth, async (req: AuthedRequest, res) => {
    const ws = workspaces[req.params.companyId];
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }

    const nowIso = new Date().toISOString();
    const stagedProposal =
      ws.proposal || buildAgentProposal(ws.company, ws.guardrails, ws.items, nowIso);

    const stagedState: CompanyWorkspaceState = {
      ...ws,
      proposal: stagedProposal,
      collectionsDispatchedAt: ws.collectionsDispatchedAt || nowIso,
      suppliersRescheduledAt: ws.suppliersRescheduledAt || nowIso,
      bundleApprovedAt: nowIso,
      companyRecord: buildCompanyRecordFromWorkspace({
        ...ws,
        bundleApprovedAt: nowIso,
        companyRecord: {
          ...(ws.companyRecord || buildCompanyRecordFromWorkspace(ws)),
          isVerified: true,
          onboardingStep: 'STEP_7_MONITORING',
          bundleApprovedAt: nowIso,
        },
      }),
    };

    const { nextState, executed } = applyProposalApproval(stagedState, 'owner', 'APPROVED');

    const logLinks = await createAuditEntry(
      ws.company.id,
      'NBO_LINKS_DISPATCHED',
      `تنفيذ ذاتي: إرسال روابط سداد NBO Pay لـ ${stagedProposal.collectionDrafts.length} عملاء`,
      `Autonomous execution: dispatched NBO Pay links to ${stagedProposal.collectionDrafts.length} clients`,
      { draftsCount: stagedProposal.collectionDrafts.length },
      nowIso
    );
    const logSuppliers = await createAuditEntry(
      ws.company.id,
      'SUPPLIERS_RESCHEDULED',
      `تنفيذ ذاتي: تأجيل دفعات الموردين المرنين (${formatOmr(stagedProposal.rescheduledReliefOmr)}) بدون غرامات`,
      `Autonomous execution: shifted flexible suppliers (${formatOmr(stagedProposal.rescheduledReliefOmr)}) penalty-free`,
      { rescheduledReliefOmr: formatOmr(stagedProposal.rescheduledReliefOmr) },
      nowIso
    );
    const logMemo = await createAuditEntry(
      ws.company.id,
      'PROPOSAL_GENERATED_HALTED',
      `رفع ملف التمويل لبنك NBO / مُزن (${formatOmr(stagedProposal.recommendedLoanOmr)} — تغطية ${stagedProposal.invoiceCoverageRatioPct.toFixed(1)}%)`,
      `Submitted ${stagedProposal.financingType} credit memo (${formatOmr(stagedProposal.recommendedLoanOmr)}) to NBO`,
      {
        proposalId: stagedProposal.id,
        recommendedLoanOmr: formatOmr(stagedProposal.recommendedLoanOmr),
        coveragePct: stagedProposal.invoiceCoverageRatioPct,
      },
      nowIso
    );
    const logOwner = await createAuditEntry(
      ws.company.id,
      'OWNER_APPROVED',
      'توقيع صاحب المنشأة وتفويض الوكيل بتنفيذ حزمة الإنقاذ الموحدة',
      'SME Owner authorized unified rescue bundle execution',
      { proposalId: stagedProposal.id, approvedBy: req.session?.identifier },
      nowIso
    );
    const logBundle = await createAuditEntry(
      ws.company.id,
      'BUNDLE_APPROVED_EXECUTED',
      `اعتماد الحزمة الموحدة: إرسال NBO Pay + تأجيل الموردين + رفع طلب تمويل ${formatOmr(stagedProposal.recommendedLoanOmr)} للبنك`,
      `Unified Rescue Bundle executed: NBO Pay + Supplier Shift + ${formatOmr(stagedProposal.recommendedLoanOmr)} Bank Submission`,
      {
        proposalId: stagedProposal.id,
        recommendedLoanOmr: formatOmr(stagedProposal.recommendedLoanOmr),
      },
      nowIso
    );

    const newLogs = [logBundle, logOwner, logMemo, logSuppliers, logLinks];
    if (executed && nextState.proposal) {
      const execLog = await createAuditEntry(
        ws.company.id,
        'EXECUTED_WITH_DUAL_APPROVAL',
        `تنفيذ وصرف فوري لمبلغ ${formatOmr(nextState.proposal.recommendedLoanOmr)} بالاعتماد المزدوج`,
        `Disbursed ${formatOmr(nextState.proposal.recommendedLoanOmr)} bridge facility with dual approval`,
        {
          disbursedOmr: formatOmr(nextState.proposal.recommendedLoanOmr),
          newBalanceOmr: formatOmr(nextState.company.currentBalanceOmr),
        },
        nowIso
      );
      newLogs.unshift(execLog);
    }

    workspaces[ws.company.id] = {
      ...nextState,
      bundleApprovedAt: nowIso,
      companyRecord: buildCompanyRecordFromWorkspace({
        ...nextState,
        bundleApprovedAt: nowIso,
      }),
      auditLogs: [...newLogs, ...nextState.auditLogs],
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
      seededTarget.companyRecord = buildCompanyRecordFromWorkspace(seededTarget);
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

    const resetCustom: CompanyWorkspaceState = {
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
      collectionsDispatchedAt: undefined,
      suppliersRescheduledAt: undefined,
      bundleApprovedAt: undefined,
      auditLogs: [syncLog, ...existing.auditLogs],
    };
    resetCustom.companyRecord = buildCompanyRecordFromWorkspace(resetCustom);
    workspaces[companyId] = resetCustom;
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
            model: 'gemini-2.5-flash',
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

  // SeolaCopilot Floating Assistant Endpoint (Groq llama-3.3-70b-versatile / Gemini 2.5 Flash + Deterministic State Machine)
  app.post('/api/assistant/chat', async (req, res) => {
    const body = req.body as CopilotChatRequest;
    if (!body || !body.message?.trim() || !body.context) {
      res.status(400).json({ error: 'message and context are required' });
      return;
    }

    const deterministic = buildDeterministicCopilotReply(body, workspaces);

    const groqApiKey = process.env.GROQ_API_KEY;
    const geminiApiKey = process.env.GEMINI_API_KEY;

    // Preserve deterministic mutations/cards/slots when in deterministic workflow, or when no external LLM key is set
    const isHardDeterministicMutation =
      deterministic.nextOnboardingStep !== 'IDLE' ||
      body.context.onboardingStep !== 'IDLE' ||
      Boolean(deterministic.nextNewCustomerSubStep) ||
      Boolean(body.context.newCustomerSubStep) ||
      Boolean(deterministic.pendingSlot) ||
      Boolean(body.context.pendingSlot) ||
      Boolean(deterministic.choiceCards) ||
      Boolean(deterministic.summaryCard) ||
      Boolean(deterministic.verificationCard) ||
      Boolean(deterministic.showCalculator) ||
      deterministic.action?.type === 'add_cashflow_item' ||
      deterministic.action?.type === 'update_expected_settlement' ||
      deterministic.action?.type === 'update_profile_module' ||
      deterministic.action?.type === 'approve_rescue_bundle' ||
      deterministic.action?.type === 'verify_profile' ||
      deterministic.action?.type === 'approve_owner' ||
      deterministic.action?.type === 'approve_bank_officer' ||
      deterministic.action?.type === 'simulate_repayment' ||
      deterministic.action?.type === 'navigate';

    if (isHardDeterministicMutation || (!groqApiKey && !geminiApiKey)) {
      res.json(deterministic);
      return;
    }

    try {
      const ws =
        (body.context.companyId && workspaces[body.context.companyId]) ||
        workspaces['salem-contracting'];
      const rec = ws ? buildCompanyRecordFromWorkspace(ws) : null;
      const forecast = ws ? computeLiquidityForecast(ws.company, ws.items, 15) : null;
      const timeline = ws ? computeCashflowTimeline(ws.company, ws.items, ws.proposal, 15) : null;
      const analysis = ws ? analyzeWorkspaceNextSteps(ws, body.context.locale) : null;

      const receivablesSummary = rec
        ? rec.receivables
            .map(
              (r) =>
                `${r.clientName} (${formatOmr(r.amountOMR)}, expected: ${
                  r.expectedSettlementDate ? `${r.expectedSettlementDate} [Day +${r.expectedDaysFromNow}]` : 'NOT_SET'
                })`
            )
            .join('; ')
        : '';

      const systemInstruction = `You are SeolaCopilot (مساعد سيولة الذكي), the proactive, stats-driven autonomous AI Banking Agent for National Bank of Oman (NBO) and Muzn Islamic Banking.
Current view: ${body.context.view} (${body.context.pathname}), Persona: ${body.context.contextRole}, SequentialStep: ${body.context.sequentialStep || 'STEP_2_PAYROLL'}, Locale: ${body.context.locale}.
${
  ws && rec && forecast && timeline && analysis
    ? `Live Workspace Telemetry (Deterministic Baisa Engine — NEVER invent or alter numbers):
- Company: ${rec.companyName} (${rec.companyNameEn}), CR: ${rec.crNumber}, Balance: ${formatOmr(rec.nboBalanceOMR)}, Mode: ${rec.bankingMode}
- WPS Payroll: ${rec.employeeCount} staff, ${formatOmr(rec.monthlyPayrollOMR)} due day ${rec.payrollDayOfMonth}
- Fixed Commitments: Rent ${formatOmr(rec.monthlyRentOMR)} + Ops ${formatOmr(rec.utilitiesAndFixedOMR)}
- 15d Deficit: ${formatOmr(forecast.rawDeficitOmr)} | First Deficit Day: ${timeline.firstDeficitDay !== null ? `Day +${timeline.firstDeficitDay}` : 'None'} | First Expected Inflow Day: ${timeline.firstExpectedInflowDay !== null ? `Day +${timeline.firstExpectedInflowDay}` : 'None'}
- Active Bridge Loan: ${formatOmr(ws.company.activeLoanOmr)} | Bundle Approved: ${Boolean(ws.bundleApprovedAt)}
- Open Receivables & Expected Settlement Dates: ${receivablesSummary || 'None'}
- Missing Expected Settlement Dates Count: ${analysis.missingSettlementInvoices.length}
- Recommended Next Steps: ${(body.context.locale === 'ar' ? analysis.recommendedNextStepsAr : analysis.recommendedNextStepsEn).join(' | ')}
- Best Autonomous Action Available: ${analysis.bestAutonomousAction?.kind || 'NONE'}`
    : ''
}
Instructions:
- Be genuinely smart, proactive, and actionable — NEVER give vague boilerplate answers.
- Cite exact live metrics above, explain timing gaps (e.g., payroll hitting before client expected settlement), ask for missing values when relevant (like expected settlement dates or invoice amounts), and suggest concrete next steps.
- If the customer asks you to handle things automatically or take the best action on their behalf, set "autonomousAction" to the matching validated code.
Return a valid JSON object ONLY with keys:
- "step": one of STEP_1_CR | STEP_2_PAYROLL | STEP_3_FIXED | STEP_4_SUPPLIERS | STEP_5_RECEIVABLES | STEP_6_VERIFICATION | STEP_7_MONITORING
- "actionType": short string code (e.g., ADVISORY, PROACTIVE_ANALYSIS, AUTONOMOUS_EXECUTION)
- "autonomousAction": one of "NONE" | "APPROVE_RESCUE_BUNDLE" | "APPROVE_BANK_OFFICER" | "SIMULATE_REPAYMENT"
- "reply": crisp 2-4 sentence response in ${body.context.locale === 'ar' ? 'authentic Omani corporate Arabic' : 'concise banking English'} using 0.000 OMR formatting
- "nextSteps": array of 1-3 concrete, prioritized next-step action strings in the user's language
- "quickChips": array of 2-3 short suggested reply strings`;

      const historyMessages = (body.history || [])
        .slice(-4)
        .map((h) => ({
          role: h.sender === 'user' ? ('user' as const) : ('assistant' as const),
          content: h.text,
        }));

      let rawJson = '';

      if (groqApiKey) {
        const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqApiKey}`,
          },
          body: JSON.stringify({
            model: 'llama-3.3-70b-versatile',
            response_format: { type: 'json_object' },
            temperature: 0.2,
            messages: [
              { role: 'system', content: systemInstruction },
              ...historyMessages,
              { role: 'user', content: body.message.trim() },
            ],
          }),
        });
        if (groqRes.ok) {
          const groqData = (await groqRes.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          rawJson = (groqData.choices?.[0]?.message?.content ?? '').trim();
        }
      } else if (geminiApiKey) {
        const ai = new GoogleGenAI({
          apiKey: geminiApiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });
        const historyText = historyMessages
          .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`)
          .join('\n');
        const aiResponse = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: `${historyText ? `${historyText}\n` : ''}User: ${body.message.trim()}`,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
          },
        });
        rawJson = (aiResponse.text ?? '').trim();
      }

      if (rawJson) {
        const parsed = JSON.parse(rawJson) as {
          step?: SequentialOnboardingStep;
          extractedData?: CompanyRecordPatch;
          actionType?: string;
          autonomousAction?: 'NONE' | 'APPROVE_RESCUE_BUNDLE' | 'APPROVE_BANK_OFFICER' | 'SIMULATE_REPAYMENT';
          reply?: string;
          nextSteps?: string[];
          quickChips?: string[];
        };

        let validatedAction = deterministic.action;
        let autoExecute = deterministic.autoExecute;
        let proactiveAlert = deterministic.proactiveAlert;

        if (!validatedAction && parsed.autonomousAction && parsed.autonomousAction !== 'NONE') {
          if (parsed.autonomousAction === 'APPROVE_RESCUE_BUNDLE') {
            validatedAction = {
              type: 'approve_rescue_bundle',
              serviceCardKey: 'approve_bundle',
              labelAr: 'تنفيذ حزمة الإنقاذ الموحدة',
              labelEn: 'Execute Unified Rescue Bundle',
              descAr: 'إرسال روابط NBO Pay + تأجيل الموردين + رفع ملف التمويل لبنك NBO',
              descEn: 'Dispatch NBO Pay links + shift suppliers + submit NBO credit memo',
              targetView: 'workspace',
              targetElementId: 'bank-approval-card',
              spotlightHintAr: 'تم التنفيذ الموحد نيابة عنك!',
              spotlightHintEn: 'Unified rescue bundle executed autonomously!',
            };
            autoExecute = true;
            proactiveAlert = {
              severity: 'success',
              titleAr: 'تنفيذ ذكي تلقائي نيابة عن العميل ✅',
              titleEn: 'Autonomous Agent Execution Complete ✅',
              bodyAr: 'نفّذ الوكيل حزمة الإنقاذ وأرسل التنبيه لبنك NBO.',
              bodyEn: 'Executed rescue bundle and notified NBO Credit Officer.',
              targetTab: 'zone-oversight',
            };
          } else if (parsed.autonomousAction === 'APPROVE_BANK_OFFICER') {
            validatedAction = {
              type: 'approve_bank_officer',
              labelAr: 'اعتماد موظف بنك NBO والصرف',
              labelEn: 'NBO Officer Approval & Disbursement',
              descAr: 'اعتماد الصرف الفوري بالاعتماد المزدوج',
              descEn: 'Complete dual approval and disburse bridge facility',
              targetView: 'workspace',
              targetElementId: 'bank-approval-card',
              spotlightHintAr: 'تم صرف التمويل للرصيد التشغيلي!',
              spotlightHintEn: 'Facility disbursed to operating balance!',
            };
            autoExecute = true;
          } else if (parsed.autonomousAction === 'SIMULATE_REPAYMENT') {
            validatedAction = {
              type: 'simulate_repayment',
              labelAr: 'محاكاة السداد التلقائي للبنك',
              labelEn: 'Execute Auto-Repayment Sweep',
              descAr: 'استرداد التمويل للبنك وتوثيق SHA-256',
              descEn: 'Auto-repay bridge loan and seal SHA-256 hash',
              targetView: 'workspace',
              targetElementId: 'zone-oversight',
              spotlightHintAr: 'تم الاسترداد التلقائي وتصفير القرض!',
              spotlightHintEn: 'Auto-repaid facility to zero!',
            };
            autoExecute = true;
          }
        }

        res.json({
          ...deterministic,
          reply: parsed.reply?.trim() || deterministic.reply,
          nextSequentialStep:
            deterministic.nextSequentialStep || parsed.step || body.context.sequentialStep,
          extractedData: deterministic.extractedData || parsed.extractedData,
          actionType: deterministic.actionType || parsed.actionType,
          action: validatedAction,
          autoExecute,
          proactiveAlert: proactiveAlert || analysis?.urgentAlert || undefined,
          nextSteps:
            deterministic.nextSteps ||
            (Array.isArray(parsed.nextSteps) && parsed.nextSteps.length > 0
              ? parsed.nextSteps
              : body.context.locale === 'ar'
              ? analysis?.recommendedNextStepsAr
              : analysis?.recommendedNextStepsEn),
          quickChips:
            deterministic.quickChips ||
            (Array.isArray(parsed.quickChips) && parsed.quickChips.length > 0
              ? parsed.quickChips
              : deterministic.suggestions),
          suggestions:
            deterministic.suggestions ||
            (Array.isArray(parsed.quickChips) && parsed.quickChips.length > 0
              ? parsed.quickChips
              : undefined),
        });
        return;
      }

      res.json(deterministic);
    } catch {
      // Seamless deterministic fallback guarantees 100% reliability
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
