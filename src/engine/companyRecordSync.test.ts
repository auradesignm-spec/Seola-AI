import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialWorkspaces } from '../data/seedData';
import {
  applyCompanyRecordPatchToWorkspace,
  buildCompanyRecordFromWorkspace,
} from './companyRecordSync';
import { computeLiquidityForecast } from './seolaMath';

test('buildCompanyRecordFromWorkspace maps all 6 fixed schema modules cleanly', () => {
  const ws = createInitialWorkspaces()['salem-contracting'];
  const rec = buildCompanyRecordFromWorkspace(ws);

  assert.equal(rec.crNumber, '1482910');
  assert.equal(rec.nboBalanceOMR, 2000);
  assert.equal(rec.bankingMode, 'MUZN_ISLAMIC');
  assert.equal(rec.employeeCount, 12);
  assert.equal(rec.monthlyPayrollOMR, 3500);
  assert.equal(rec.payrollDayOfMonth, 28);
  assert.equal(rec.variablePayables.length, 1);
  assert.equal(rec.variablePayables[0].amountOMR, 1500);
  assert.equal(rec.receivables.length, 3);
  assert.equal(rec.maxAutoLoanOMR, 2500);
});

test('applyCompanyRecordPatchToWorkspace updates payroll, fixed rent, and triggers autonomous proposal on verify', () => {
  const ws = createInitialWorkspaces()['salem-contracting'];
  const step2 = applyCompanyRecordPatchToWorkspace(ws, {
    employeeCount: 14,
    monthlyPayrollOMR: 4000,
    payrollDayOfMonth: 28,
    onboardingStep: 'STEP_3_FIXED',
  });
  assert.equal(step2.companyRecord?.employeeCount, 14);
  assert.equal(step2.companyRecord?.monthlyPayrollOMR, 4000);

  const step3 = applyCompanyRecordPatchToWorkspace(step2, {
    monthlyRentOMR: 1000,
    utilitiesAndFixedOMR: 0,
    onboardingStep: 'STEP_4_SUPPLIERS',
  });
  const forecast = computeLiquidityForecast(step3.company, step3.items, 15);
  assert.equal(forecast.upcomingOutflows15dOmr, 6500); // 4000 payroll + 1000 fixed + 1500 supplier
  assert.equal(forecast.rawDeficitOmr, 4500);

  const verified = applyCompanyRecordPatchToWorkspace(step3, {
    isVerified: true,
    onboardingStep: 'STEP_7_MONITORING',
  });
  assert.equal(verified.companyRecord?.isVerified, true);
  assert.ok(verified.proposal !== null, 'Autonomous monitoring stages proposal when verified');
  assert.equal(verified.proposal?.ownerStatus, 'PENDING');
});
