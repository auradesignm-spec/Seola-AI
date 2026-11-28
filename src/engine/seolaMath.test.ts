import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyProposalApproval,
  buildAgentProposal,
  computeLiquidityForecast,
  computeSha256Hex,
  formatOmr,
  simulateInvoiceRepayment,
  toBaisa,
  toOmr,
} from './seolaMath';
import { createInitialWorkspaces } from '../data/seedData';

test('OMR to Baisa arithmetic avoids floating-point drift and formats 3 decimals', () => {
  const sum = toBaisa(1234.567) + toBaisa(0.433);
  assert.equal(sum, 1235000);
  assert.equal(toOmr(sum), 1235);
  assert.equal(formatOmr(toOmr(sum)), '1,235.000 OMR');
  assert.equal(formatOmr(-3000), '-3,000.000 OMR');
});

test('Salems Contracting Co. 15-day forecast detects -3,000.000 OMR deficit and recommends 1,500.000 OMR loan', () => {
  const workspaces = createInitialWorkspaces();
  const salem = workspaces['salem-contracting'];

  const forecast = computeLiquidityForecast(salem.company, salem.items, 15);
  assert.equal(forecast.openingBalanceOmr, 2000);
  assert.equal(forecast.upcomingOutflows15dOmr, 5000);
  assert.equal(forecast.overdueReceivablesOmr, 6000);
  assert.equal(forecast.rawDeficitOmr, 3000);

  const proposal = buildAgentProposal(salem.company, salem.guardrails, salem.items);
  assert.equal(proposal.rescheduledReliefOmr, 1500);
  assert.equal(proposal.netCashGapOmr, 1500);
  assert.equal(proposal.recommendedLoanOmr, 1500);
  assert.equal(proposal.invoiceCoverageRatioPct, 400);
  assert.equal(proposal.financingType, 'ISLAMIC_MUZN_MURABAHA');
  assert.equal(proposal.ownerStatus, 'PENDING');
  assert.equal(proposal.bankOfficerStatus, 'PENDING');

  // VIP client must receive gentle tone when excludeVipFromHarshReminders is true
  const vipDraft = proposal.collectionDrafts.find((d) => d.isVip);
  assert.ok(vipDraft);
  assert.equal(vipDraft.tone, 'GENTLE_VIP');
});

test('Guardrail maxAutoLoanOmr caps loan recommendation accurately', () => {
  const workspaces = createInitialWorkspaces();
  const salem = workspaces['salem-contracting'];
  const strictGuardrails = {
    ...salem.guardrails,
    maxAutoLoanOmr: 1000,
    islamicMuznMode: false,
  };

  const proposal = buildAgentProposal(salem.company, strictGuardrails, salem.items);
  assert.equal(proposal.netCashGapOmr, 1500);
  assert.equal(proposal.recommendedLoanOmr, 1000);
  assert.equal(proposal.cappedByGuardrail, true);
  assert.equal(proposal.financingType, 'CONVENTIONAL_NBO');
});

test('Dual approval gate disburses only after BOTH owner and bank officer approve, then auto-repayment sweeps loan', async () => {
  const workspaces = createInitialWorkspaces();
  const salem = workspaces['salem-contracting'];
  const proposal = buildAgentProposal(salem.company, salem.guardrails, salem.items);
  const stateWithProposal = { ...salem, proposal };

  // Owner approves alone -> does not disburse yet
  const afterOwner = applyProposalApproval(stateWithProposal, 'owner', 'APPROVED');
  assert.equal(afterOwner.executed, false);
  assert.equal(afterOwner.nextState.company.currentBalanceOmr, 2000);
  assert.equal(afterOwner.nextState.company.activeLoanOmr, 0);

  // Bank officer approves -> dual approval triggers disbursement
  const afterBank = applyProposalApproval(afterOwner.nextState, 'bank_officer', 'APPROVED');
  assert.equal(afterBank.executed, true);
  assert.equal(afterBank.nextState.company.currentBalanceOmr, 3500);
  assert.equal(afterBank.nextState.company.activeLoanOmr, 1500);
  assert.equal(afterBank.nextState.proposal?.ownerStatus, 'EXECUTED');

  // Client pays 3,500.000 OMR overdue invoice -> 1,500.000 OMR auto-repaid to NBO/Muzn, 2,000.000 OMR net to company
  const overdueInvoice = afterBank.nextState.items.find(
    (i) => i.type === 'RECEIVABLE' && i.amountOmr === 3500
  );
  assert.ok(overdueInvoice);

  const repayment = simulateInvoiceRepayment(afterBank.nextState, overdueInvoice.id);
  assert.ok(repayment);
  assert.equal(repayment.repaidToBankOmr, 1500);
  assert.equal(repayment.netCreditedToCompanyOmr, 2000);
  assert.equal(repayment.remainingLoanOmr, 0);
  assert.equal(repayment.nextState.company.currentBalanceOmr, 5500);

  const hash = await computeSha256Hex({ companyId: salem.company.id, amount: 1500 });
  assert.equal(hash.length, 64);
});
