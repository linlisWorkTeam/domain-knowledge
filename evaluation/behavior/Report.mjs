/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：验收匿名答案，再按预注册条件校验配对；不推断真实增益。
 */
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { commit, digest, read, render, sourcePath, snapshot } from '../Baseline.mjs';

export const tasks = read(new URL('./fixtures/Tasks.json', import.meta.url));
export const promptHash = task => digest(JSON.stringify([task.prompt, task.samples]));

// No arm, model, retrieved document, or cost is passed to this scorer.
function grade(task, answer) {
  const results = task.samples.map((sample, i) => {
    const { html, headings } = render(sample);
    const actual = { toc: headings.map(h => h.level), dom: [...html.matchAll(/<(h[1-6]) /g)].map(m => m[1]) };
    return isDeepStrictEqual(actual, answer?.results?.[i]);
  });
  const { path, start, end } = answer?.source ?? {};
  const citation = path === sourcePath && Number.isInteger(start) && Number.isInteger(end)
    && start >= 1 && end <= snapshot(path).trimEnd().split('\n').length && end - start <= 29
    && start <= task.anchor[0] && end >= task.anchor[1];
  return { results, citation, correct: citation && results.every(Boolean) && answer?.results?.length === results.length };
}

const metrics = ['inputTokens', 'outputTokens', 'wallMs', 'costUsd', 'interventions'];
function summarize(task, run) {
  const { attempts, config, retrieval } = run;
  assert.ok(Array.isArray(attempts) && attempts.length && attempts.length <= config.retryLimit + 1, 'INVALID_ATTEMPTS');
  assert.ok(Array.isArray(retrieval) && (run.arm === 'B' || !retrieval.length), 'A_KNOWLEDGE_LEAK');
  for (const row of attempts) {
    assert.ok(['ANSWER', 'TIMEOUT', 'INFRA_ERROR', 'BUDGET_EXHAUSTED', 'ABSTAIN'].includes(row.status), 'INVALID_STATUS');
    for (const key of metrics) assert.ok(row[key] === null ||
      (Number.isFinite(row[key]) && row[key] >= 0 && (key === 'costUsd' || Number.isSafeInteger(row[key]))), 'INVALID_' + key);
  }
  const totals = Object.fromEntries(metrics.map(key => [key, attempts.some(a => a[key] === null)
    ? null : attempts.reduce((sum, a) => sum + a[key], 0)]));
  totals.tokens = totals.inputTokens === null || totals.outputTokens === null ? null : totals.inputTokens + totals.outputTokens;
  const last = attempts.at(-1);
  const check = last.status === 'ANSWER' ? grade(task, last.answer) : null;
  const overBudget = totals.wallMs > config.wallLimitMs || totals.tokens > config.tokenLimit;
  const withinBudget = overBudget ? false : totals.wallMs === null || totals.tokens === null ? null : true;
  return { status: last.status, completed: !!check, correct: check?.correct ?? null, check,
    attempts: attempts.map(a => a.status), retries: attempts.length - 1, totals, withinBudget, retrieval };
}

export function report({ taskId, runs }) {
  const task = tasks.find(t => t.id === taskId);
  assert.ok(task && runs.length === 2, 'PAIR_REQUIRED');
  const a = runs.find(r => r.arm === 'A'), b = runs.find(r => r.arm === 'B');
  assert.ok(a && b, 'ARM_REQUIRED');
  for (const key of ['sessionId', 'workspaceId']) {
    assert.ok(runs.every(r => typeof r[key] === 'string' && r[key].trim()) && a[key] !== b[key], 'SESSION_REUSE');
  }
  const { config } = a;
  assert.deepEqual(config, b.config, 'CONFIG_MISMATCH');
  assert.ok(config.commit === commit && config.promptHash === promptHash(task), 'BASELINE_MISMATCH');
  for (const key of ['model', 'runtime', 'baseTools', 'sampling']) assert.ok(typeof config[key] === 'string' && config[key].trim(), key);
  for (const key of ['tokenLimit', 'wallLimitMs', 'retryLimit']) assert.ok(Number.isSafeInteger(config[key])
    && config[key] >= (key === 'retryLimit' ? 0 : 1), key);
  const A = summarize(task, a), B = summarize(task, b);
  const successPair = [A, B].every(r => r.correct && r.withinBudget && r.totals.interventions === 0);
  const efficiencyDeltaBMinusA = !successPair ? null : Object.fromEntries(['tokens', 'wallMs', 'costUsd'].map(key =>
    [key, A.totals[key] === null || B.totals[key] === null ? null : B.totals[key] - A.totals[key]]));
  return { taskId, config, A, B, efficiencyDeltaBMinusA, evidence: 'REPLAY_ONLY', gainEstablished: false };
}

if (import.meta.main) console.log(JSON.stringify(report(read(process.argv[2])), null, 2));
