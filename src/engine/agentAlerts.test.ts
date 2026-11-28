import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialWorkspaces } from '../data/seedData';
import { applyProposalApproval, buildAgentProposal } from './seolaMath';
import { computeAgentAlertSummary } from './agentAlerts';

test('Initial Salem workspace flags 15-day liquidity gap and zero pending approvals', () => {
  const ws = createInitialWorkspaces()['salem-contracting'];
  const summary = computeAgentAlertSummary(ws);

  assert.equal(summary.hasLiquidityGap, true);
  assert.equal(summary.liquidityGapCount, 1);
  assert.equal(summary.rawDeficitOmr, 3000);
  assert.equal(summary.pendingApprovalsCount, 0);
  assert.equal(summary.totalActionableCount, 1);
  assert.equal(summary.overdueReceivablesCount, 3);
});

test('Running agent stages 2 pending human approvals (owner + bank officer)', () => {
  const ws = createInitialWorkspaces()['salem-contracting'];
  const proposal = buildAgentProposal(ws.company, ws.guardrails, ws.items, '2026-11-28T10:00:00.000Z');
  const summary = computeAgentAlertSummary({ ...ws, proposal });

  assert.equal(summary.pendingApprovalsCount, 2);
  assert.equal(summary.ownerApprovalPending, true);
  assert.equal(summary.bankOfficerApprovalPending, true);
  assert.equal(summary.totalActionableCount, 3);
});

test('Approving owner reduces pending approvals from 2 to 1; dual approval clears all actionable alerts', () => {
  const ws = createInitialWorkspaces()['salem-contracting'];
  const proposal = buildAgentProposal(ws.company, ws.guardrails, ws.items, '2026-11-28T10:00:00.000Z');
  const withProposal = { ...ws, proposal };

  const afterOwner = applyProposalApproval(withProposal, 'owner', 'APPROVED');
  const ownerSummary = computeAgentAlertSummary(afterOwner.nextState);
  assert.equal(ownerSummary.pendingApprovalsCount, 1);
  assert.equal(ownerSummary.ownerApprovalPending, false);
  assert.equal(ownerSummary.bankOfficerApprovalPending, true);

  const afterDual = applyProposalApproval(afterOwner.nextState, 'bank_officer', 'APPROVED');
  assert.equal(afterDual.executed, true);
  const finalSummary = computeAgentAlertSummary(afterDual.nextState);
  assert.equal(finalSummary.pendingApprovalsCount, 0);
  assert.equal(finalSummary.hasLiquidityGap, false);
  assert.equal(finalSummary.totalActionableCount, 0);
});
