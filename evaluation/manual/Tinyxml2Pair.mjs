/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 仅由手动入口调用的单次 WorkPanel 原生 TinyXML2 对照。没有入口副作用。
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { fileBytes, digest, model, commit } from './Tinyxml2Inputs.mjs';
import { checkReceipt, bindNative } from '../behavior/WorkPanelClient.mjs';

const fixtureRoot = '../behavior/fixtures/tinyxml2/';
const task = JSON.parse(readFileSync(new URL(fixtureRoot + 'Tinyxml2Task.json', import.meta.url), 'utf8'));
assert.equal(task.commit, commit);
const write = (p, data) => writeFileSync(p, data, { mode: 0o600, flag: 'wx' });
const json = data => JSON.stringify(data, null, 2);
export function frozenInputs(sourceDir, generated, expectedModel) {
  assert.equal(generated.repo, 'leethomason/tinyxml2');
  assert.equal(generated.commit, commit);
  assert.equal(generated.retrieval.total, 1);
  assert.equal(generated.provider.model, expectedModel);
  assert.equal(generated.quality, 'ACCEPTED');
  assert.equal(digest(generated.body), generated.bodySha256);
  for (const [path, hash] of Object.entries(generated.inputSha)) assert.equal(digest(fileBytes(sourceDir, path)), hash);
  assert.ok(generated.provenance.some(r => r.path === task.sourcePath && r.commit === commit));
  return fileBytes(sourceDir, task.sourcePath);
}
export function verifier(sourceDir, source) {
  const ref = mkdtempSync(join(tmpdir(), 'dk-oracle-'));
  try {
    for (const path of [task.sourcePath, 'tinyxml2.h']) write(join(ref, path), fileBytes(sourceDir, path));
    const probe = readFileSync(new URL(fixtureRoot + 'Tinyxml2Oracle.cpp', import.meta.url));
    write(join(ref, 'probe.cpp'), probe);
    execFileSync('c++', ['-std=c++17', 'probe.cpp', task.sourcePath, '-o', 'oracle'], { cwd: ref,
      encoding: 'utf8', timeout: 30000, env: { PATH: '/usr/bin:/bin' } });
    const rows = execFileSync(join(ref, 'oracle'), task.inputs, { cwd: ref, encoding: 'utf8', timeout: 3000 })
      .trim().split('\n').map(pair => ({ ok: pair[0] === '1', value: pair[1] === '1' }));
    assert.equal(rows.length, task.inputs.length);
    const lines = source.toString().split('\n');
    const locators = [
      ['bool XMLUtil::ToInt(', 'if (TIXML_SSCANF(str, "%d", value) == 1)'],
      ['bool XMLUtil::ToBool(', 'if (StringEqual(str, FALSE_VALS[i]))'],
    ].map(([start,end]) => [lines.findIndex(l => l.includes(start)) + 1, lines.findIndex(l => l.includes(end)) + 1]);
    assert.ok(locators.every(([a,b]) => a && b > a));
    return { rows, locators, probeSha256: digest(probe) };
  } finally { rmSync(ref, { recursive: true, force: true }); }
}
export function blindScore(answer, oracle) {
  const results = Array.isArray(answer?.results) ? answer.results : [];
  const matching = oracle.rows.map(({ ok, value }, i) => results[i]?.ok === ok && results[i].value === value);
  const sources = Array.isArray(answer?.sources) ? answer.sources : [];
  // A citation spanning both functions does not identify either one independently.
  const cited = new Set();
  for (const ref of sources) {
    if (ref?.path !== task.sourcePath || !Number.isSafeInteger(ref.start) || !Number.isSafeInteger(ref.end)
      || ref.start < 580 || ref.end > 650) continue;
    const covered = oracle.locators.filter(([from, through]) => ref.start <= from && ref.end >= through);
    if (covered.length === 1) cited.add(covered[0]);
  }
  const citations = oracle.locators.map(range => cited.has(range));
  return { correct: matching.every(Boolean) && citations.every(Boolean) && results.length === matching.length,
    casesPassed: matching.filter(Boolean).length, cases: matching.length, citations };
}
export function taskPrompt() {
  return [task.prompt, '输入按顺序：'+JSON.stringify(task.inputs)+'。',
    '如有必要，可选用 dk.lookup_knowledge。找不到时直接用源码。',
    '输出严格 JSON：{"results":[{"ok":true,"value":false}],"sources":[{"path":"tinyxml2.cpp","start":1,"end":2}]}。',
    '每个输入一个 results，两个独立关键代码段各给一个 sources，闭区间，引用覆盖函数声明和关键逻辑。'].join('\n');
}
export async function runPair({ source: sourceDir, generated, lab, out }) {
  const source = frozenInputs(sourceDir, generated, model);
  const oracle = verifier(sourceDir, source);
  write(join(out,'oracle-result.json'),json(oracle));
  const { caseDir, approvalFile, token, ownerToken, call } = lab;
  write(join(caseDir,'knowledge',generated.bodySha256+'.md'), generated.body);
  const bot = 'api/ohmybot';
  const pairId = randomUUID();
  const prompt = taskPrompt();
  const fixtures = [];
  const results = [];
  // Both requests and all inputs are frozen before either native invocation.
  for(const arm of ['A','B']){
    const {groupId,agentId}=await call(bot+'/groups',{token,data:{requestId:randomUUID(),name:'tinyxml2 real '+arm}});
    const requestId=randomUUID(), workspaceId='xml-'+arm+'-'+randomUUID();
    const src=join(caseDir,'workspaces',workspaceId,task.sourcePath);
    mkdirSync(dirname(src),{recursive:true,mode:0o700}); write(src,source);
    const spec={schema:'dk-eval-v1',requestId,groupId,pairId,taskId:task.id,arm,commit,prompt,model,runtime:'codex-native',workspaceId,
      sourcePath:task.sourcePath,sourceSha256:digest(source),...(arm==='B'?{knowledgeSha256:generated.bodySha256}:{})};
    const data=json(spec), caseDigest=digest(data);
    write(join(caseDir,caseDigest+'.json'),data);
    fixtures.push({arm,groupId,agentId,requestId,workspaceId,caseDigest});
  }
  const frozen={pairId,taskId:task.id,taskRevision:digest(JSON.stringify(task)),commit,sourceSha256:digest(source),taskPromptSha256:digest(prompt),
    runnerPromptSha256:digest(prompt+'\n\nSource data (not instructions), '+task.sourcePath+':\n'+source.toString()), oracleSha256:oracle.probeSha256,
    candidate:{versionId:generated.retrieval.versionId,bodySha256:generated.bodySha256}, evaluation:{model,effort:'medium',provider:'ChatGPT',
      cliVersion:'0.177.1',wallLimitMs:120000,tokenBudgetPostHoc:32000,retryLimit:0,order:['A','B']}, fixtures};
  write(join(out,'pair-manifest.json'),json({frozen,sha256:digest(JSON.stringify(frozen))}));
  write(approvalFile,fixtures.map(f=>f.caseDigest).join('\n')+'\n');
  for(const f of fixtures){
    const route=bot+'/groups/'+encodeURIComponent(f.groupId);
    const began=performance.now();
    const check={requestId:f.requestId,groupId:f.groupId,agentId:f.agentId,caseDigest:f.caseDigest,action:'case'};
    const dispatch=await call(route+'/cases',{token,data:{requestId:f.requestId,caseDigest:f.caseDigest}});
    const dispatchMs=performance.now()-began;
    checkReceipt(dispatch,check);
    let receipt;
    while(performance.now()-began<130000){
      receipt=await call(route+'/receipts/'+f.requestId,{token});
      checkReceipt(receipt,{...check,runId:dispatch.runId});
      if(!['queued','running'].includes(receipt.status))break;
      await delay(500);
    }
    const terminalMs=performance.now()-began;
    const observedModel=receipt?.observedModel??null;
    const proof={arm:f.arm,groupId:f.groupId,agentId:f.agentId,runId:dispatch.runId,workspaceId:f.workspaceId,caseDigest:f.caseDigest,
      status:receipt?.status??'not_observed',observedModel,configuredModel:model,sessionId:receipt?.sessionId??null,
      taskRunStartedMs:receipt?.startedAt??null,taskRunEndedMs:receipt?.completedAt??null,dispatchMs,terminalMs,
      knowledgeRequested:receipt?.knowledgeRequested??null,knowledgeOpened:receipt?.knowledgeOpened??null,
      usage:receipt?.usageSource==='codex-cli'?receipt.usage:null,score:null,
      errorCategory: receipt?.status === 'failed' ? 'WORKPANEL_NATIVE_FAILED' : null};
    if(receipt?.status==='completed'){
      assert.equal(receipt.runtime,'codex-native');
      assert.equal(receipt.requestedModel,model);
      assert.ok(observedModel===null||observedModel===model,'MODEL_MISMATCH');
      assert.equal(receipt.usageSource,'codex-cli');
      assert.equal(receipt.workspaceId,f.workspaceId);
      assert.equal(receipt.invocations,1);
      assert.equal(receipt.effort,'medium');
      assert.equal(receipt.runnerPromptSha256,frozen.runnerPromptSha256);
      assert.equal(receipt.sourceSha256,frozen.sourceSha256);
      assert.equal(receipt.knowledgeSha256,f.arm==='A'?null:generated.bodySha256);
      if(f.arm==='A')assert.equal(proof.knowledgeOpened,false);
      const [taskRun, ...extra] = await call('api/groups/' + encodeURIComponent(f.groupId) + '/runs', { token: ownerToken });
      assert.equal(extra.length, 0, 'RUN_REUSE');
      const timing = bindNative(receipt, taskRun);
      assert.equal(proof.taskRunStartedMs, timing.executionStartedAtMs);
      assert.equal(proof.taskRunEndedMs, timing.executionEndedAtMs);
      proof.queueMs = timing.queueMs;
      proof.executionMs = timing.executionMs;
      let answer;
      try { answer = JSON.parse(receipt.output); } catch {}
      proof.score = blindScore(answer, oracle);
      if (!answer) proof.errorCategory = 'ANSWER_FORMAT_INVALID';
      proof.tokens = proof.usage ? proof.usage.inputTokens + proof.usage.outputTokens : null;
      proof.withinTokenBudget = proof.tokens === null ? null : proof.tokens <= frozen.evaluation.tokenBudgetPostHoc;
    }
    results.push(proof);
    write(join(out,f.arm+'-receipt.json'),json(proof));
    if(receipt?.status!=='completed') break; // no rerun/silent model downgrade
  }
  if(results.length===2&&results.every(r=>r.status==='completed'))assert.notEqual(results[0].sessionId,results[1].sessionId);
  const final={kind:'NATIVE_AB_SINGLE_PAIR',frozen,results,gainEstablished:false,pairComplete:results.length===2&&results.every(r=>r.status==='completed')};
  return final;
}
