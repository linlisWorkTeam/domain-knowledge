/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：导入评测侧约定的 WorkPanel 归一化证据；不启动任务，也不读取群聊。
 */
import assert from 'node:assert/strict';
import { digest, read } from '../Baseline.mjs';
import { report, tasks } from './Report.mjs';

const schema = 'dk-workpanel-evidence-v1';
const revision = task => digest(JSON.stringify(task));
function id(value) {
  assert.ok(typeof value === 'string' && value.trim().length > 0, 'ID_REQUIRED');
  return value;
}

export function importEvidence(data) {
  const { pairId, taskId, taskRevision, candidate, records, origin } = data;
  assert.ok(data.schema === schema && ['SIMULATION', 'IMPORTED'].includes(origin), 'BAD_ENVELOPE');
  const task = tasks.find(t => t.id === taskId);
  assert.ok(task && taskRevision === revision(task), 'TASK_REVISION_CHANGED');
  id(pairId); id(candidate.versionId);
  assert.match(candidate.bodySha256, /^[a-f0-9]{64}$/);
  assert.equal(records.length, 2);
  const seenRunIds = new Set();
  const seenSessionIds = new Set();
  assert.notEqual(id(records[0].groupId), id(records[1].groupId), 'GROUP_REUSE');
  const runs = records.map(record => {
    const { groupId, arm, sessionId, sessionIds = [sessionId], workspaceId, config, retrieval, attempts } = record;
    assert.ok(Array.isArray(sessionIds) && sessionIds.length && sessionIds[0] === sessionId, 'SESSION_LIST_INVALID');
    for (const session of sessionIds) {
      assert.ok(!seenSessionIds.has(id(session)), 'SESSION_REUSE');
      seenSessionIds.add(session);
    }
    assert.equal(record.candidateVersionId, arm === 'A' ? null : candidate.versionId, 'CANDIDATE_CHANGED');
    for (const event of retrieval) {
      assert.ok(Number.isSafeInteger(event.hits) && event.hits >= event.opened.length
        && Number.isSafeInteger(event.stale) && event.stale >= 0, 'BAD_RETRIEVAL');
      for (const opened of event.opened) {
        assert.ok(opened.versionId === candidate.versionId && opened.sha256 === candidate.bodySha256, 'BODY_CHANGED');
      }
    }
    let first, last, timingComplete = true;
    const rows = attempts.map(({ runId, startedAtMs, endedAtMs, usage, status, interventions, answer }) => {
      assert.ok(!seenRunIds.has(id(runId)), 'RUN_REUSE');
      seenRunIds.add(runId);
      const missing = startedAtMs === null && endedAtMs === null;
      if (missing) timingComplete = false;
      else {
        assert.ok(Number.isSafeInteger(startedAtMs) && Number.isSafeInteger(endedAtMs)
          && startedAtMs >= (last ?? 0) && endedAtMs >= startedAtMs, 'INVALID_TIME');
        first ??= startedAtMs;
        last = endedAtMs;
      }
      return { status, interventions, answer, wallMs: missing ? null : endedAtMs - startedAtMs,
        inputTokens: usage?.inputTokens ?? null, outputTokens: usage?.outputTokens ?? null, costUsd: usage?.costUsd ?? null };
    });
    // Include retry gaps in elapsed wall time, not just the sum of active calls.
    if (timingComplete && rows.length) rows[0].wallMs += last - first - rows.reduce((s, a) => s + a.wallMs, 0);
    return { groupId, arm, sessionId, workspaceId, config, retrieval, attempts: rows };
  });
  const result = report({ taskId, runs });
  const links = records.map(({ arm, groupId, sessionId, sessionIds = [sessionId], workspaceId, attempts }) =>
    ({ arm, groupId, sessionId, sessionIds, workspaceId, runIds: attempts.map(a => a.runId) }));
  return { ...result, pairId, taskRevision, candidate, links, origin, authenticity: 'NOT_ATTESTED' };
}

// Serialized example of this consumer contract, not WorkPanel's native wire format.
export function example(pair, versionId, bodySha256) {
  return { schema, pairId: 'fixture-pair', origin: 'SIMULATION', taskId: pair.taskId,
    taskRevision: revision(tasks.find(t => t.id === pair.taskId)), candidate: { versionId, bodySha256 },
    records: pair.runs.map(({ arm, attempts, ...rest }) => ({ ...rest, arm, groupId: 'fixture-group-' + arm,
      candidateVersionId: arm === 'B' ? versionId : null,
      attempts: attempts.map(({ answer, status, interventions }, i) => ({ runId: 'fixture-run-' + arm + i,
        startedAtMs: null, endedAtMs: null, status, answer, usage: null, interventions })) })) };
}

if (import.meta.main) {
  if (process.argv[2] === '--example') {
    const { simulate } = await import('./Demo.mjs');
    const pair = simulate('heading');
    const { versionId, sha256 } = pair.runs[1].retrieval[0].opened[0];
    console.log(JSON.stringify(example(pair, versionId, sha256), null, 2));
  } else console.log(JSON.stringify(importEvidence(read(process.argv[2])), null, 2));
}
