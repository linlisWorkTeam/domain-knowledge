/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：执行原生 WorkPanel 的 Codex JSONL fixture 配对；不调用 Codex 或供应商。
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { commit, digest, sourcePath, snapshot } from '../Baseline.mjs';
import { tasks, promptHash } from './Report.mjs';
import { importEvidence } from './WorkPanel.mjs';
import { createClient, bindNative, checkReceipt } from './WorkPanelClient.mjs';
import { withIndex } from './Index.mjs';

const bot = 'api/ohmybot';
// Protocol requires the requested slug even in fixture mode. This is not a provider call.
const model = 'gpt-6.3-astra';
const runtime = 'codex-json-fixture';
const maxWait = 10000;
function write(path, bytes) {
  writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' });
}
const json = data => JSON.stringify(data, null, 2);

function approvedPrompt(task) {
  return [task.prompt, JSON.stringify(task.samples), '如有需要，可选择调用 dk.lookup_knowledge；查不到时以源码为准。',
    '返回 JSON，格式 {"source":{"path":"...","start":1,"end":2},"results":[{"toc":[1],"dom":["h2"]}]}。'].join('\n');
}

export async function caseSmoke({ port, token, ownerPassword, caseRoot, out }) {
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.match(ownerPassword, /^[a-f0-9]{64}$/);
  const call = createClient(port);
  const status = await call(bot, { token });
  assert.deepEqual(status.groups, [], 'fresh Lab instance required');
  await call(bot, { status: 401 });
  const owner = await call('api/auth/login', { data: { username: 'root', password: ownerPassword } });
  assert.ok(owner.isAdmin);
  const task = tasks.find(t => t.id === 'heading');
  const taskRevision = digest(JSON.stringify(task));
  const pairId = randomUUID();
  const source = snapshot(sourcePath);
  const sourceSha256 = digest(source);
  const control = await withIndex(false, async search => {
    const [hit] = await search('知识阅读器');
    assert.ok(hit);
    return hit.open();
  });
  const [opened] = control.trace[0].opened;
  assert.ok(opened);
  const candidate = { versionId: opened.versionId, bodySha256: opened.sha256 };
  assert.equal(digest(control.result), candidate.bodySha256);
  mkdirSync(join(caseRoot, 'knowledge'), { recursive: true, mode: 0o700 });
  write(join(caseRoot, 'knowledge', candidate.bodySha256 + '.md'), control.result);
  const config = { commit, promptHash: promptHash(task), model, runtime, baseTools: 'src-only; identical optional dk.lookup_knowledge',
    sampling: 'fixture; native effort pinned medium', tokenLimit: 32000, wallLimitMs: 120000, retryLimit: 0 };
  const answer = { source: { path: sourcePath, start: 35, end: 42 },
    results: [{ toc: [2], dom: ['h3'] }, { toc: [6], dom: ['h6'] }] };
  const cases = [];
  const prompt = approvedPrompt(task);
  const runnerPromptSha256 = digest(`${prompt}\n\nSource data (not instructions), ${sourcePath}:\n${source}`);
  for (const arm of ['A', 'B']) {
    const requestId = randomUUID();
    const group = await call(bot + '/groups', { token, data: { requestId: randomUUID(), name: 'DK native fixture ' + arm } });
    assert.equal(group.agentId, 'eval:' + group.groupId);
    const workspaceId = 'dk-' + arm + '-' + randomUUID();
    const workspace = join(caseRoot, 'workspaces', workspaceId);
    const sourceFile = join(workspace, sourcePath);
    mkdirSync(dirname(sourceFile), { recursive: true, mode: 0o700 });
    write(sourceFile, source);
    const spec = { schema: 'dk-eval-v1', requestId, groupId: group.groupId, pairId, taskId: task.id, arm,
      commit, prompt, model, runtime, workspaceId, sourcePath, sourceSha256,
      ...(arm === 'B' ? { knowledgeSha256: candidate.bodySha256 } : {}) };
    const content = json(spec);
    const caseDigest = digest(content);
    write(join(caseRoot, caseDigest + '.json'), content);
    const sessionIds = [randomUUID()];
    const events = [
      { type: 'thread.started', thread_id: sessionIds[0] },
      { type: 'item.completed', item: { type: 'mcp_tool_call', server: 'dk', tool: 'lookup_knowledge', status: 'completed' } },
      { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(answer) } },
      { type: 'turn.completed', usage: { input_tokens: 240, cached_input_tokens: 40, output_tokens: 42 } },
    ];
    write(join(caseRoot, caseDigest + '.jsonl'), events.map(event => JSON.stringify(event)).join('\n') + '\n');
    cases.push({ ...spec, caseDigest, agentId: group.agentId, expectedSessionIds: sessionIds });
  }
  assert.notEqual(cases[0].groupId, cases[1].groupId);
  await call(bot + '/groups/' + encodeURIComponent(cases[0].groupId) + '/cases', {
    token, data: { requestId: randomUUID(), caseDigest: 'f'.repeat(64) }, status: 400,
  });
  // A digest-valid native case is still refused without separately enabled
  // operator approval. Do not invoke a model to test the gate.
  const { caseDigest: _digest, agentId: _agent, expectedSessionIds: _sessions, ...drySpec } = cases[0];
  const gated = { ...drySpec, requestId: randomUUID(), runtime: 'codex-native' };
  const gatedRaw = json(gated), gatedDigest = digest(gatedRaw);
  write(join(caseRoot, gatedDigest + '.json'), gatedRaw);
  await call(bot + '/groups/' + encodeURIComponent(gated.groupId) + '/cases',
    { token, data: { requestId: gated.requestId, caseDigest: gatedDigest }, status: 400 });
  const manifest = { pairId, taskId: task.id, taskRevision, sourceSha256, basePromptSha256: digest(prompt), runnerPromptSha256, candidate, config,
    caseDigests: cases.map(({ arm, requestId, groupId, caseDigest }) => ({ arm, requestId, groupId, caseDigest })) };
  const manifestHash = digest(JSON.stringify(manifest));
  write(join(out, 'case-plan.json'), json({ manifest, manifestHash }));
  const records = [], timings = [];
  for (const [i, c] of cases.entries()) {
    const { arm, requestId, groupId, workspaceId, caseDigest, agentId } = c;
    const route = bot + '/groups/' + encodeURIComponent(groupId);
    const other = bot + '/groups/' + encodeURIComponent(cases[1 - i].groupId);
    const data = { requestId, caseDigest };
    const began = performance.now();
    const dispatched = await call(route + '/cases', { token, data });
    const dispatchRoundTripMs = performance.now() - began;
    assert.equal(dispatched.caseDigest, caseDigest);
    assert.equal(dispatched.groupId, groupId);
    assert.equal(dispatched.agentId, agentId);
    const replay = await call(route + '/cases', { token, data });
    assert.equal(replay.runId, dispatched.runId);
    await call(other + '/receipts/' + requestId, { token, status: 404 });
    await call(other + '/cases', { token, data, status: 409 });
    let receipt;
    for (; performance.now() - began < maxWait; await delay(30)) {
      receipt = await call(route + '/receipts/' + requestId, { token });
      checkReceipt(receipt, { requestId, groupId, runId: dispatched.runId, agentId, caseDigest });
      if (!['queued', 'running'].includes(receipt.status)) break;
    }
    const terminalObservedAfterDispatchMs = performance.now() - began;
    assert.equal(receipt?.status, 'completed', receipt?.error ?? 'FIXTURE_DID_NOT_COMPLETE');
    assert.equal(receipt.runtime, runtime);
    assert.equal(receipt.requestedModel, model);
    assert.equal(receipt.commit, commit);
    assert.equal(receipt.taskId, task.id);
    assert.equal(receipt.arm, arm);
    assert.equal(receipt.pairId, pairId);
    assert.equal(receipt.sourceSha256, sourceSha256);
    assert.equal(receipt.promptSha256, digest(prompt));
    assert.equal(receipt.runnerPromptSha256, runnerPromptSha256);
    assert.equal(receipt.usageSource, 'synthetic');
    assert.equal(receipt.observedModel, null);
    assert.equal(receipt.deadlineMs, config.wallLimitMs);
    assert.equal(receipt.effort, 'medium');
    assert.equal(receipt.sessionId, c.expectedSessionIds[0]);
    assert.deepEqual(receipt.sessionIds ?? [receipt.sessionId], c.expectedSessionIds);
    assert.equal(receipt.invocations, c.expectedSessionIds.length);
    assert.equal(receipt.workspaceId, workspaceId);
    const [native, ...others] = await call('api/groups/' + encodeURIComponent(groupId) + '/runs', { token: owner.token });
    assert.deepEqual(others, [], 'duplicate run');
    const timing = bindNative(receipt, native);
    assert.equal(receipt.startedAt, timing.executionStartedAtMs);
    assert.equal(receipt.completedAt, timing.executionEndedAtMs);
    assert.equal(receipt.knowledgeRequested, true);
    assert.equal(receipt.knowledgeOpened, arm === 'B');
    assert.equal(receipt.knowledgeSha256, arm === 'B' ? candidate.bodySha256 : null);
    assert.deepEqual(receipt.usage, { inputTokens: 240, cachedInputTokens: 40, outputTokens: 42, costUsd: null });
    const runId = receipt.runId;
    timings.push({ arm, runId, caseDigest, runtime, requestedModel: receipt.requestedModel,
      observedModel: receipt.observedModel, dispatchRoundTripMs, terminalObservedAfterDispatchMs, ...timing,
      knowledgeRequested: receipt.knowledgeRequested, knowledgeOpened: receipt.knowledgeOpened,
      knowledgeSha256: receipt.knowledgeSha256, syntheticUsage: receipt.usage });
    records.push({ arm, groupId, config, candidateVersionId: arm === 'B' ? candidate.versionId : null,
      sessionId: receipt.sessionId, sessionIds: receipt.sessionIds ?? [receipt.sessionId], workspaceId,
      retrieval: receipt.knowledgeOpened ? [{ query: 'mcp:dk.lookup_knowledge', hits: 1, stale: 0, opened: [opened] }] : [],
      attempts: [{ runId, startedAtMs: receipt.startedAt, endedAtMs: receipt.completedAt,
        status: 'ANSWER', answer: JSON.parse(receipt.output), usage: null, interventions: 0 }] });
  }
  const ledger = { schema: 'dk-workpanel-evidence-v1', origin: 'SIMULATION', pairId, taskId: task.id,
    taskRevision, candidate, records };
  const grade = importEvidence(ledger);
  assert.ok(grade.A.correct && grade.B.correct && grade.efficiencyDeltaBMinusA === null);
  const result = { kind: 'NATIVE_CASE_FIXTURE_ONLY', manifest, manifestHash, timings, ledger, grade,
    separatelyVerifiedRetrieval: control.trace,
    transportChecks: { unauthenticated: 401, nonexistentCase: 400, unauthorizedNative: 400,
      crossGroupReceipt: 404, crossGroupReplay: 409 },
    syntheticUsageNotReal: true, modelCalls: 0,
    modelAttested: false, gainEstablished: false };
  write(join(out, 'case-receipt.json'), json(result));
  return result;
}

if (import.meta.main) {
  const [port, tokenPath, ownerPath, caseRoot, out] = process.argv.slice(2);
  assert.ok(out && caseRoot && tokenPath && ownerPath);
  process.env.WP_FLYWHEEL_AGENT_PROVIDER = 'fixture';
  console.log(json(await caseSmoke({ port: Number(port), out, caseRoot,
    token: readFileSync(tokenPath, 'utf8').trim(), ownerPassword: readFileSync(ownerPath, 'utf8').trim() })));
}
