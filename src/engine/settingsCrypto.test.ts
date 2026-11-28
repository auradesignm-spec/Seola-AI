import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCrHealth,
  createChainedAuditEntry,
  evaluatePasswordStrength,
  renderMessageTemplatePreview,
  validatePhoneNumber,
  verifyAuditChain,
} from './settingsCrypto';

test('evaluatePasswordStrength enforces all 5 policy rules accurately', () => {
  const weak = evaluatePasswordStrength('abc123');
  assert.equal(weak.isValid, false);
  assert.equal(weak.labelKey, 'weak');

  const missingSymbol = evaluatePasswordStrength('OmanNbo2026');
  assert.equal(missingSymbol.isValid, false);
  assert.equal(missingSymbol.rules.minLength, true);
  assert.equal(missingSymbol.rules.hasUpper, true);
  assert.equal(missingSymbol.rules.hasLower, true);
  assert.equal(missingSymbol.rules.hasNumber, true);
  assert.equal(missingSymbol.rules.hasSymbol, false);

  const strong = evaluatePasswordStrength('OmanNbo@2026');
  assert.equal(strong.isValid, true);
  assert.equal(strong.score, 5);
  assert.equal(strong.labelKey, 'strong');
});

test('validatePhoneNumber enforces 8 digits for +968 Oman numbers', () => {
  assert.equal(validatePhoneNumber('+968', '91234567'), true);
  assert.equal(validatePhoneNumber('+968', '9123 4567'), true);
  assert.equal(validatePhoneNumber('+968', '9123456'), false);
  assert.equal(validatePhoneNumber('+968', '912345678'), false);
});

test('computeCrHealth calculates years active and warns when expiring in under 60 days', () => {
  const now = new Date('2026-11-28T00:00:00Z');
  const soon = computeCrHealth('2019-05-15', '2027-01-10', now);
  assert.ok(soon.yearsActive >= 7.5);
  assert.equal(soon.isExpiringSoon, true);
  assert.equal(soon.isExpired, false);

  const safe = computeCrHealth('2019-05-15', '2028-05-15', now);
  assert.equal(safe.isExpiringSoon, false);
});

test('SHA-256 audit chain verifies intact entries and flags exact broken entry on tamper', async () => {
  const e1 = await createChainedAuditEntry(null, {
    id: 'aud-1',
    timestamp: '2026-11-28T08:00:00Z',
    companyId: 'salem-contracting',
    actor: 'agent',
    actionAr: 'رصد عجز رواتب WPS',
    actionEn: 'Detected WPS payroll shortfall',
    amountOmr: 3756.0,
  });
  const e2 = await createChainedAuditEntry(e1, {
    id: 'aud-2',
    timestamp: '2026-11-28T08:05:00Z',
    companyId: 'salem-contracting',
    actor: 'owner',
    actionAr: 'اعتماد جسر التمويل',
    actionEn: 'Approved bridge financing',
    amountOmr: 1500.0,
  });
  const e3 = await createChainedAuditEntry(e2, {
    id: 'aud-3',
    timestamp: '2026-11-28T08:10:00Z',
    companyId: 'salem-contracting',
    actor: 'officer',
    actionAr: 'اعتماد موظف بنك NBO',
    actionEn: 'NBO Credit Officer approval',
    amountOmr: 1500.0,
  });

  const validRes = await verifyAuditChain([e1, e2, e3]);
  assert.equal(validRes.intact, true);
  assert.equal(validRes.checkedCount, 3);
  assert.equal(validRes.brokenAtEntryNumber, null);

  // Tamper entry #2 amount without recomputing hash
  const tampered = [e1, { ...e2, amountOmr: 9999.0 }, e3];
  const brokenRes = await verifyAuditChain(tampered);
  assert.equal(brokenRes.intact, false);
  assert.equal(brokenRes.brokenAtEntryNumber, 2);
});

test('renderMessageTemplatePreview substitutes all NBO variables cleanly', () => {
  const out = renderMessageTemplatePreview(
    'مرحباً {customer_name}، فاتورة {invoice_no} بقيمة {amount} مستحقة في {due_date}: {pay_link}',
    {
      customer_name: 'عُمانتل',
      invoice_no: 'INV-101',
      amount: '2,500.000 OMR',
      due_date: '2026-11-30',
      pay_link: 'https://pay.nbo.om/inv-101',
    }
  );
  assert.ok(out.includes('عُمانتل'));
  assert.ok(out.includes('INV-101'));
  assert.ok(out.includes('2,500.000 OMR'));
  assert.ok(out.includes('https://pay.nbo.om/inv-101'));
});
