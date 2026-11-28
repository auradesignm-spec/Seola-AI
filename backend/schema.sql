-- Seola AI (سيولة الذكاء الاصطناعي) — Supabase PostgreSQL Schema
-- Compliant with Oman Rial DECIMAL(15, 3) precision, Row Level Security (RLS), and SHA-256 audit triggers.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Companies Table
CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  sector_ar TEXT NOT NULL,
  sector_en TEXT NOT NULL,
  cr_number TEXT UNIQUE NOT NULL,
  current_balance_omr DECIMAL(15, 3) NOT NULL DEFAULT 0.000,
  active_loan_omr DECIMAL(15, 3) NOT NULL DEFAULT 0.000,
  active_loan_type TEXT NOT NULL CHECK (active_loan_type IN ('CONVENTIONAL_NBO', 'ISLAMIC_MUZN_MURABAHA')),
  owner_email TEXT NOT NULL,
  owner_phone TEXT NOT NULL,
  nbo_account_mask TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Programmable Guardrails Table
CREATE TABLE IF NOT EXISTS company_guardrails (
  company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  max_auto_loan_omr DECIMAL(15, 3) NOT NULL DEFAULT 2500.000,
  max_supplier_delay_days INT NOT NULL DEFAULT 14,
  auto_remind_clients BOOLEAN NOT NULL DEFAULT TRUE,
  exclude_vip_from_harsh_reminders BOOLEAN NOT NULL DEFAULT TRUE,
  islamic_muzn_mode BOOLEAN NOT NULL DEFAULT TRUE,
  require_human_approval BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Cashflow Items (Receivables, WPS Payroll, Supplier Bills, Fixed & Variable Expenses)
CREATE TABLE IF NOT EXISTS cashflow_items (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('RECEIVABLE', 'PAYABLE_PAYROLL', 'PAYABLE_SUPPLIER', 'FIXED_EXPENSE', 'VARIABLE_EXPENSE')),
  counterparty_name_ar TEXT NOT NULL,
  counterparty_name_en TEXT NOT NULL,
  is_vip BOOLEAN NOT NULL DEFAULT FALSE,
  amount_omr DECIMAL(15, 3) NOT NULL CHECK (amount_omr > 0),
  due_date DATE NOT NULL,
  days_from_now INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'OVERDUE', 'RESCHEDULED', 'PAID')),
  can_delay_without_penalty BOOLEAN NOT NULL DEFAULT FALSE,
  nbo_payment_link TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Agent Proposals (Dual Human-in-the-Loop Gate)
CREATE TABLE IF NOT EXISTS agent_proposals (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  horizon_days INT NOT NULL DEFAULT 15,
  opening_balance_omr DECIMAL(15, 3) NOT NULL,
  upcoming_outflows_15d_omr DECIMAL(15, 3) NOT NULL,
  overdue_receivables_omr DECIMAL(15, 3) NOT NULL,
  raw_deficit_omr DECIMAL(15, 3) NOT NULL,
  rescheduled_relief_omr DECIMAL(15, 3) NOT NULL,
  net_cash_gap_omr DECIMAL(15, 3) NOT NULL,
  recommended_loan_omr DECIMAL(15, 3) NOT NULL,
  capped_by_guardrail BOOLEAN NOT NULL DEFAULT FALSE,
  invoice_coverage_ratio_pct DECIMAL(7, 2) NOT NULL,
  financing_type TEXT NOT NULL CHECK (financing_type IN ('CONVENTIONAL_NBO', 'ISLAMIC_MUZN_MURABAHA')),
  estimated_fee_omr DECIMAL(15, 3) NOT NULL,
  owner_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (owner_status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXECUTED')),
  bank_officer_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (bank_officer_status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXECUTED')),
  collection_drafts JSONB NOT NULL DEFAULT '[]'::jsonb,
  rescheduled_bills JSONB NOT NULL DEFAULT '[]'::jsonb,
  credit_memo_ar TEXT NOT NULL,
  credit_memo_en TEXT NOT NULL,
  credit_score_band TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Immutable SHA-256 Audit Logs Table
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  agent_step TEXT NOT NULL,
  summary_ar TEXT NOT NULL,
  summary_en TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  record_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION compute_audit_sha256()
RETURNS TRIGGER AS $$
BEGIN
  NEW.record_hash := encode(
    digest(
      NEW.company_id || '|' || NEW.agent_step || '|' || NEW.payload::text || '|' || NEW.created_at::text,
      'sha256'
    ),
    'hex'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_sha256 ON audit_logs;
CREATE TRIGGER trg_audit_logs_sha256
BEFORE INSERT ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION compute_audit_sha256();

-- Prevent updates/deletes on immutable audit ledger
CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable under CBO compliance controls';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_mutation();

-- Row Level Security (RLS)
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_guardrails ENABLE ROW LEVEL SECURITY;
ALTER TABLE cashflow_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Pre-Seeded Realistic Omani SME: Salem's Modern Contracting Co. LLC
INSERT INTO companies (
  id, name_ar, name_en, sector_ar, sector_en, cr_number,
  current_balance_omr, active_loan_omr, active_loan_type,
  owner_email, owner_phone, nbo_account_mask
) VALUES (
  'salem-contracting',
  'شركة البناء الحديث للمقاولات ش.م.م',
  'Salem''s Modern Contracting Co. LLC',
  'المقاولات والبنية التحتية — مسقط',
  'Construction & Infrastructure — Muscat',
  '1482910',
  2000.000,
  0.000,
  'ISLAMIC_MUZN_MURABAHA',
  'salem@modernbuild.om',
  '+968 9123 4567',
  'NBO-OM-••••-4821'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO company_guardrails (
  company_id, max_auto_loan_omr, max_supplier_delay_days,
  auto_remind_clients, exclude_vip_from_harsh_reminders,
  islamic_muzn_mode, require_human_approval
) VALUES (
  'salem-contracting', 2500.000, 14, TRUE, TRUE, TRUE, TRUE
) ON CONFLICT (company_id) DO NOTHING;

INSERT INTO cashflow_items (
  id, company_id, type, counterparty_name_ar, counterparty_name_en,
  is_vip, amount_omr, due_date, days_from_now, status, can_delay_without_penalty, nbo_payment_link
) VALUES
  ('INV-SC-101', 'salem-contracting', 'RECEIVABLE', 'مجموعة صحار للتطوير العقاري (VIP)', 'Sohar Real Estate Development Group (VIP)', TRUE, 3500.000, CURRENT_DATE - INTERVAL '10 days', -10, 'OVERDUE', FALSE, 'https://pay.nbo.om/sme/INV-SC-101'),
  ('INV-SC-102', 'salem-contracting', 'RECEIVABLE', 'شركة المروج للمشاريع الهندسية', 'Al Murooj Engineering Projects LLC', FALSE, 1500.000, CURRENT_DATE - INTERVAL '6 days', -6, 'OVERDUE', FALSE, 'https://pay.nbo.om/sme/INV-SC-102'),
  ('INV-SC-103', 'salem-contracting', 'RECEIVABLE', 'شركة الباطنة للطاقة والإنشاءات', 'Al Batinah Energy & Construction Co.', FALSE, 1000.000, CURRENT_DATE - INTERVAL '4 days', -4, 'OVERDUE', FALSE, 'https://pay.nbo.om/sme/INV-SC-103'),
  ('PAY-SC-201', 'salem-contracting', 'PAYABLE_PAYROLL', 'مسير رواتب الموظفين — نظام حماية الأجور (WPS)', 'Staff Payroll Batch — Oman WPS Compliance', TRUE, 3500.000, CURRENT_DATE + INTERVAL '10 days', 10, 'PENDING', FALSE, NULL),
  ('SUP-SC-301', 'salem-contracting', 'PAYABLE_SUPPLIER', 'مؤسسة رمال عُمان لمواد البناء', 'Oman Sands Building Materials Est.', FALSE, 1500.000, CURRENT_DATE + INTERVAL '12 days', 12, 'PENDING', TRUE, NULL)
ON CONFLICT (id) DO NOTHING;
