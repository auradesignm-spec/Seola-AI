import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialWorkspaces } from '../data/seedData';
import { buildAgentProposal } from './seolaMath';
import { computeCashflowTimeline } from './cashflowTimeline';

test('Timeline pinpoints Day +10 WPS payroll threshold deficit for Salem Co.', () => {
  const ws = createInitialWorkspaces()['salem-contracting'];
  const timeline = computeCashflowTimeline(ws.company, ws.items, null, 15);

  assert.equal(timeline.firstDeficitDay, 10);
  const day10 = timeline.milestones.find((m) => m.day === 10);
  assert.ok(day10);
  assert.equal(day10.baselineBalanceOmr, -1500);
  assert.equal(day10.isWpsRiskDay, true);

  const day15 = timeline.milestones.find((m) => m.day === 15);
  assert.ok(day15);
  assert.equal(day15.baselineBalanceOmr, -3000);
});

test('Timeline keeps balance non-negative across 15 days once rescue plan is staged', () => {
  const ws = createInitialWorkspaces()['salem-contracting'];
  const proposal = buildAgentProposal(ws.company, ws.guardrails, ws.items);
  const timeline = computeCashflowTimeline(ws.company, ws.items, proposal, 15);

  const minWithPlan = Math.min(...timeline.milestones.map((m) => m.withPlanBalanceOmr));
  assert.equal(minWithPlan, 0);
});

test('Timeline tracks Expected Client Settlements curve and flags inflows arriving after Day +10 WPS deficit', () => {
  const ws = createInitialWorkspaces()['salem-contracting'];
  const timeline = computeCashflowTimeline(ws.company, ws.items, null, 15);

  assert.equal(timeline.firstDeficitDay, 10);
  assert.equal(timeline.firstExpectedInflowDay, 12);
  assert.equal(timeline.settlesAfterDeficit, true);
  assert.equal(timeline.totalExpectedInflows15dOmr, 5000);

  const day12 = timeline.milestones.find((m) => m.day === 12);
  assert.ok(day12);
  assert.equal(day12.expectedInflowsOmr, 3500);
  assert.equal(day12.outflowsOmr, 1500);
  // Balance before day12 was -1500; minus 1500 supplier + 3500 expected client settlement = +500
  assert.equal(day12.withExpectedSettlementBalanceOmr, 500);

  const day14 = timeline.milestones.find((m) => m.day === 14);
  assert.ok(day14);
  assert.equal(day14.expectedInflowsOmr, 1500);
  assert.equal(day14.withExpectedSettlementBalanceOmr, 2000);
});
