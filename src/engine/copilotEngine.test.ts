import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialWorkspaces } from '../data/seedData';
import {
  buildDeterministicCopilotReply,
  calculateCreditCoverage,
} from './copilotEngine';

test('OMR Credit Coverage Calculator classifies >=150% as OPTIMAL, 100-149% as ACCEPTABLE, and <100% as INSUFFICIENT', () => {
  const optimal = calculateCreditCoverage(6000, 1500);
  assert.equal(optimal.coverageRatioPct, 400.0);
  assert.equal(optimal.tier, 'OPTIMAL');

  const acceptable = calculateCreditCoverage(1800, 1500);
  assert.equal(acceptable.coverageRatioPct, 120.0);
  assert.equal(acceptable.tier, 'ACCEPTABLE');

  const insufficient = calculateCreditCoverage(1000, 1500);
  assert.equal(insufficient.coverageRatioPct, 66.7);
  assert.equal(insufficient.tier, 'INSUFFICIENT');
});

test('Conversational CR Onboarding extracts seeded NBO profile and advances to CONFIRM_EXTRACTION -> navigate action', () => {
  const workspaces = createInitialWorkspaces();

  const step1 = buildDeterministicCopilotReply(
    {
      message: 'أريد تسجيل الدخول الآن',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'IDLE',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step1.nextOnboardingStep, 'AWAITING_CR');

  const step2 = buildDeterministicCopilotReply(
    {
      message: '1482910',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'AWAITING_CR',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step2.nextOnboardingStep, 'CONFIRM_EXTRACTION');
  assert.equal(step2.pendingCr, '1482910');
  assert.equal(step2.action?.type, 'navigate');
  assert.equal(step2.action?.autoLoginCr, '1482910');

  const step3 = buildDeterministicCopilotReply(
    {
      message: 'نعم تأكيد والدخول',
      context: {
        pathname: '/login',
        view: 'login',
        contextRole: 'onboarding',
        onboardingStep: 'CONFIRM_EXTRACTION',
        pendingCr: '1482910',
        locale: 'ar',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(step3.nextOnboardingStep, 'IDLE');
  assert.equal(step3.action?.type, 'navigate');
  assert.equal(step3.action?.targetView, 'workspace');
});

test('Workspace queries open In-Chat Calculator or trigger DOM Spotlight IDs', () => {
  const workspaces = createInitialWorkspaces();

  const calcResp = buildDeterministicCopilotReply(
    {
      message: 'احسب تغطية التمويل بالريال العماني',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'sme_owner',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(calcResp.showCalculator, true);

  const spotlightResp = buildDeterministicCopilotReply(
    {
      message: 'كيف أعتمد القرض في بوابة البنك؟',
      context: {
        pathname: '/workspace',
        view: 'workspace',
        contextRole: 'bank_officer',
        onboardingStep: 'IDLE',
        locale: 'ar',
        companyId: 'salem-contracting',
      },
      history: [],
    },
    workspaces
  );
  assert.equal(spotlightResp.action?.type, 'spotlight');
  assert.equal(spotlightResp.action?.targetElementId, 'zone-oversight');
});
