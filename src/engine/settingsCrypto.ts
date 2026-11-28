import { computeSha256Hex } from './seolaMath';
import type { AuditActorRole, SettingsAuditLogEntry } from '../types/settings';

export interface PasswordStrengthResult {
  score: number; // 0..5
  labelKey: 'weak' | 'fair' | 'good' | 'strong';
  rules: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSymbol: boolean;
  };
  isValid: boolean;
}

/**
 * Evaluates password complexity against all 5 banking policy rules:
 * min 10 chars, uppercase, lowercase, number, and symbol.
 */
export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const rules = {
    minLength: password.length >= 10,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSymbol: /[^A-Za-z0-9\s]/.test(password),
  };

  const score = Object.values(rules).filter(Boolean).length;
  const labelKey: PasswordStrengthResult['labelKey'] =
    score <= 2 ? 'weak' : score === 3 ? 'fair' : score === 4 ? 'good' : 'strong';

  return {
    score,
    labelKey,
    rules,
    isValid: score === 5,
  };
}

/**
 * Validates Omani (+968, 8 digits) or standard international phone numbers.
 */
export function validatePhoneNumber(countryCode: string, rawDigits: string): boolean {
  const cleaned = rawDigits.replace(/[\s\-()]/g, '');
  if (countryCode === '+968') {
    return /^[279]\d{7}$/.test(cleaned) || /^\d{8}$/.test(cleaned);
  }
  return /^\d{7,14}$/.test(cleaned);
}

export interface CrHealthMetrics {
  yearsActive: number;
  daysUntilExpiry: number;
  isExpiringSoon: boolean;
  isExpired: boolean;
}

/**
 * Computes CR years of activity and expiry warning status (< 60 days).
 */
export function computeCrHealth(
  issueDate: string,
  expiryDate: string,
  referenceNow: Date = new Date('2026-11-28T12:00:00Z')
): CrHealthMetrics {
  const issueMs = new Date(`${issueDate}T00:00:00Z`).getTime();
  const expiryMs = new Date(`${expiryDate}T00:00:00Z`).getTime();
  const nowMs = referenceNow.getTime();

  const yearsRaw = Number.isFinite(issueMs)
    ? Math.max(0, (nowMs - issueMs) / (365.25 * 86400000))
    : 0;
  const yearsActive = Math.round(yearsRaw * 10) / 10;

  const daysUntilExpiry = Number.isFinite(expiryMs)
    ? Math.ceil((expiryMs - nowMs) / 86400000)
    : 365;

  return {
    yearsActive,
    daysUntilExpiry,
    isExpiringSoon: daysUntilExpiry >= 0 && daysUntilExpiry < 60,
    isExpired: daysUntilExpiry < 0,
  };
}

export interface AuditChainVerificationResult {
  intact: boolean;
  checkedCount: number;
  brokenAtEntryNumber: number | null;
  reason?: string;
}

export function buildAuditHashPayload(entry: Omit<SettingsAuditLogEntry, 'hash'>) {
  return {
    id: entry.id,
    sequence: entry.sequence,
    timestamp: entry.timestamp,
    companyId: entry.companyId,
    actor: entry.actor,
    actionAr: entry.actionAr,
    actionEn: entry.actionEn,
    amountOmr: entry.amountOmr,
    prevHash: entry.prevHash,
  };
}

export async function createChainedAuditEntry(
  prevEntry: SettingsAuditLogEntry | null,
  input: {
    id: string;
    timestamp: string;
    companyId: string;
    actor: AuditActorRole;
    actionAr: string;
    actionEn: string;
    amountOmr: number | null;
  }
): Promise<SettingsAuditLogEntry> {
  const sequence = prevEntry ? prevEntry.sequence + 1 : 1;
  const prevHash = prevEntry ? prevEntry.hash : '0'.repeat(64);
  const base: Omit<SettingsAuditLogEntry, 'hash'> = {
    id: input.id,
    sequence,
    timestamp: input.timestamp,
    companyId: input.companyId,
    actor: input.actor,
    actionAr: input.actionAr,
    actionEn: input.actionEn,
    amountOmr: input.amountOmr,
    prevHash,
  };
  const hash = await computeSha256Hex(buildAuditHashPayload(base));
  return { ...base, hash };
}

/**
 * Verifies every entry in chronological ascending order (#1 -> #N) for prevHash linkage and SHA-256 integrity.
 */
export async function verifyAuditChain(
  entriesChronological: SettingsAuditLogEntry[]
): Promise<AuditChainVerificationResult> {
  if (entriesChronological.length === 0) {
    return { intact: true, checkedCount: 0, brokenAtEntryNumber: null };
  }

  for (let i = 0; i < entriesChronological.length; i += 1) {
    const entry = entriesChronological[i];
    const expectedPrevHash = i === 0 ? '0'.repeat(64) : entriesChronological[i - 1].hash;
    if (entry.prevHash !== expectedPrevHash) {
      return {
        intact: false,
        checkedCount: i + 1,
        brokenAtEntryNumber: i + 1,
        reason: 'prev_hash_mismatch',
      };
    }

    const expectedHash = await computeSha256Hex(buildAuditHashPayload(entry));
    if (entry.hash !== expectedHash) {
      return {
        intact: false,
        checkedCount: i + 1,
        brokenAtEntryNumber: i + 1,
        reason: 'sha256_digest_mismatch',
      };
    }
  }

  return {
    intact: true,
    checkedCount: entriesChronological.length,
    brokenAtEntryNumber: null,
  };
}

/**
 * Renders messaging template with safe variable substitution for live preview.
 */
export function renderMessageTemplatePreview(
  template: string,
  variables: {
    customer_name: string;
    invoice_no: string;
    amount: string;
    due_date: string;
    pay_link: string;
  }
): string {
  return template
    .replace(/\{customer_name\}/g, variables.customer_name)
    .replace(/\{invoice_no\}/g, variables.invoice_no)
    .replace(/\{amount\}/g, variables.amount)
    .replace(/\{due_date\}/g, variables.due_date)
    .replace(/\{pay_link\}/g, variables.pay_link);
}
