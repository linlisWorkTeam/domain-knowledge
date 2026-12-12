/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：覆盖错断言、过期索引、不同任务与不可比账本的行为。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { read } from './Baseline.mjs';
import { example, importEvidence } from './behavior/WorkPanel.mjs';
import { inspect } from './static/Check.mjs';
import { simulate } from './behavior/Demo.mjs';
import { report } from './behavior/Report.mjs';

const card = read(new URL('./Sample.json', import.meta.url));
test('valid anchor does not excuse an incorrect assertion or prove arbitrary prose', () => {
  const good = inspect(card);
  assert.equal(good.referenceStatus, 'PASS');
  assert.equal(good.otherProse, 'UNVERIFIED');
  assert.equal(good.claims.filter(c => c.status === 'PASS').length, 3);
  const bad = inspect({ ...card, body: card.body.replace('H1_DOM: h2', 'H1_DOM: h1') });
  assert.equal(bad.referenceStatus, 'PASS');
  assert.equal(bad.claims[0].status, 'FAIL');
  const absent = inspect({ ...card, body: '```\n- H1_DOM: h2\n```' });
  assert.equal(absent.claims[0].status, 'UNVERIFIED');
  assert.equal(absent.coverage.stated, 0);
});
test('stale source, wrong symbol, out of range, and non-repo path are not valid references', () => {
  for (const change of [{ commit: 'old' }, { symbol: 'notHere' }, { lines: '2-9999' }, { path: '../x' }]) {
    assert.equal(inspect({ ...card, provenance: [{ ...card.provenance[0], ...change }] }).referenceStatus, 'FAIL');
  }
});
const ledger = simulate('heading');
test('fresh index retrieved by B only, no estimates invented for scripted runs', () => {
  const { A, B, efficiencyDeltaBMinusA } = report(ledger);
  assert.ok(A.correct && B.correct);
  assert.equal(A.retrieval.length, 0);
  assert.equal(B.retrieval[0].opened[0].sha256, inspect(card).bodyDigest);
  assert.equal(A.totals.tokens, null);
  assert.equal(efficiencyDeltaBMinusA, null);
});
test('stale candidate excluded; script falls back to source', () => {
  const { B } = report(simulate('fence', 'stale'));
  assert.deepEqual(B.retrieval[0], { query: '知识阅读器', stale: 1, hits: 0, opened: [] });
  assert.equal(B.correct, true);
});
test('B is allowed not to retrieve', () => {
  assert.equal(report(simulate('heading', 'skip')).B.retrieval.length, 0);
});
test('blind grading rejects bad result or source, not a timeout', () => {
  const pair = structuredClone(ledger);
  pair.runs[1].attempts[0].answer.results[0].dom = ['h2'];
  pair.runs[0].attempts[0].answer.source.end = 38;
  assert.equal(report(pair).B.correct, false);
  assert.equal(report(pair).A.correct, false);
  for (const status of ['TIMEOUT', 'INFRA_ERROR', 'BUDGET_EXHAUSTED', 'ABSTAIN']) {
    pair.runs[0].attempts[0].status = status;
    assert.equal(report(pair).A.correct, null);
    assert.equal(report(pair).A.completed, false);
  }
});
test('include failed attempts; withhold efficiency if assisted or over budget', () => {
  const pair = structuredClone(ledger);
  for (const run of pair.runs) Object.assign(run.attempts[0], { inputTokens: 10, outputTokens: 5, wallMs: 40, costUsd: 0.01 });
  const attempts = pair.runs[1].attempts;
  attempts.unshift({ ...attempts[0], status: 'TIMEOUT', answer: undefined });
  assert.equal(report(pair).B.retries, 1);
  assert.deepEqual(report(pair).efficiencyDeltaBMinusA, { tokens: 15, wallMs: 40, costUsd: 0.01 });
  attempts[0].interventions = 1;
  assert.equal(report(pair).efficiencyDeltaBMinusA, null);
  attempts[0].interventions = 0;
  attempts[0].wallMs = 30001;
  assert.equal(report(pair).efficiencyDeltaBMinusA, null);
});
test('reject cross-arm contamination, different budgets, reused sessions and missing metrics', () => {
  for (const mutate of [
    ([a, b]) => { a.retrieval = b.retrieval; },
    ([a]) => { a.config.tokenLimit++; },
    ([a, b]) => { b.sessionId = a.sessionId; },
    ([a]) => { delete a.attempts[0].outputTokens; },
  ]) {
    const pair = structuredClone(ledger);
    mutate(pair.runs);
    assert.throws(() => report(pair));
  }
});

function workPanelFixture() {
  const { versionId, sha256 } = ledger.runs[1].retrieval[0].opened[0];
  return structuredClone(example(ledger, versionId, sha256));
}
test('normalized import keeps missing usage null and accounts for retry gaps', () => {
  const data = workPanelFixture();
  const result = importEvidence(data);
  assert.equal(result.origin, 'SIMULATION');
  assert.equal(result.B.totals.tokens, null);
  assert.equal(result.B.totals.wallMs, null);
  const rows = data.records[1].attempts;
  Object.assign(rows[0], { startedAtMs: 120, endedAtMs: 200 });
  rows.unshift({ ...rows[0], runId: 'first', status: 'TIMEOUT', startedAtMs: 40, endedAtMs: 60 });
  assert.equal(importEvidence(data).B.totals.wallMs, 160);
});
test('reject WorkPanel group/run reuse, task revision drift, candidate mismatch and invalid timing', () => {
  for (const mutate of [
    d => { d.records[1].groupId = d.records[0].groupId; },
    d => { d.records[1].attempts[0].runId = d.records[0].attempts[0].runId; },
    d => { d.taskRevision = 'stale'; },
    d => { d.records[1].sessionIds = [d.records[1].sessionId, d.records[0].sessionId]; },
    d => { d.candidate.bodySha256 = 'f'.repeat(64); },
    d => { d.records[1].attempts[0].startedAtMs = 500; },
  ]) {
    const data = workPanelFixture();
    mutate(data);
    assert.throws(() => importEvidence(data));
  }
});
