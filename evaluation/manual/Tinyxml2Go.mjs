/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：独立的 OpenCode Go 单题实测，复用知识生成和盲评，不签发 WorkPanel 回执。
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { commit, digest } from './Tinyxml2Inputs.mjs';

const model = 'deepseek-v4.1-flash';
const endpoint = 'https://opencode.ai/inference/go/openai/v1/chat/completions';
const settings = { model, temperature: 0, thinking: { type: 'disabled' } };
const limit = 32000;
const tool = { type: 'function', function: { name: 'lookup_knowledge',
  description: 'dk.lookup_knowledge 只读查询当前固定源码的知识卡，可选，最多一次。',
  parameters: { type: 'object', properties: {}, additionalProperties: false } } };
const save = (dir, file, data) => writeFileSync(join(dir, file), JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600 });
const jsonAnswer = text => JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));

function transport(key, calls, out) {
  const sessions = { generation: randomUUID(), A: randomUUID(), B: randomUUID() };
  return async (stage, payload, signal) => {
    assert.ok(calls.length < 6, 'CALL_LIMIT');
    const request = JSON.stringify({ ...settings, ...payload });
    const start = performance.now();
    const record = { stage, requestSha256: digest(request), usage: null, status: 'FAILED' };
    calls.push(record);
    try {
      const response = await fetch(endpoint, { method: 'POST', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
          'User-Agent': 'DomainKnowledge/1.0', 'x-opencode-session': sessions[stage[0]] ?? sessions.generation },
        body: request });
      if (!response.ok) {
        const detail = await response.text();
        const category = ['session','user.agent','region','privacy','subscription','quota','rate.limit','tools',
          'temperature','thinking','response_format','max_tokens','context','model','invalid.key'].find(name => new RegExp(name,'i').test(detail));
        record.reason = 'GO_HTTP_' + response.status + (category ? '_' + category.toUpperCase().replace('.','_') : '');
        throw Error(record.reason);
      }
      const data = await response.json();
      assert.ok(/^deepseek-v4\.1-flash(?:-1017)?$/.test(data.model), 'GO_MODEL_MISMATCH');
      record.observedModel = data.model;
      const u = data.usage;
      if (u && [u.prompt_tokens, u.completion_tokens].every(n => Number.isSafeInteger(n) && n >= 0)) {
        record.usage = { inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens,
          cachedInputTokens: u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? null };
      }
      const choice = data.choices?.[0];
      assert.ok(choice?.message && ['stop','tool_calls'].includes(choice.finish_reason), 'GO_INCOMPLETE');
      record.status = 'COMPLETED';
      return { message: choice.message, usage: record.usage };
    } finally {
      record.wallMs = Math.round(performance.now() - start);
      save(out, stage + '.json', record);
    }
  };
}

function docGen(call) {
  const seen = new Set();
  return onUsage => ({
    parameterDigest: digest(JSON.stringify({ endpoint, settings, format: 'json_object' })),
    async run(request, signal) {
      const stage = request.metadata.stage;
      assert.ok(request.role === 'doc-gen' && stage === ['outline', 'body'][seen.size], 'GO_GENERATION_LIMIT');
      seen.add(stage);
      const content = request.prompt + '\n\nRespond with exactly one valid JSON object and no Markdown fences. The output schema is:\n'
        + JSON.stringify(request.outputSchema);
      const timeout = AbortSignal.timeout(stage === 'outline' ? 84000 : 110000);
      const { message, usage } = await call(stage, { messages: [{ role: 'user', content }],
        max_tokens: request.maxTokens, response_format: { type: 'json_object' } }, signal ? AbortSignal.any([signal, timeout]) : timeout);
      onUsage(request.idempotencyKey, usage ? usage.inputTokens + usage.outputTokens : null);
      return jsonAnswer(message.content);
    },
  });
}

export async function runArm(arm, prompt, card, call) {
  assert.ok((arm === 'A' && card === null) || (arm === 'B' && typeof card === 'string' && card.length > 0), 'GO_ARM_INVALID');
  const started = performance.now();
  const signal = AbortSignal.timeout(120000);
  const messages = [{ role: 'user', content: prompt }];
  const first = await call(arm + '1', { messages: [...messages], max_tokens: 4096, tools: [tool], tool_choice: 'auto' }, signal);
  let message = first.message;
  const requested = Boolean(message.tool_calls?.length);
  const uses = [first.usage];
  if (requested) {
    const [query] = message.tool_calls;
    assert.equal(message.tool_calls.length, 1, 'INVALID_TOOL_COUNT');
    assert.equal(query.function.name, tool.function.name, 'INVALID_TOOL_NAME');
    assert.deepEqual(JSON.parse(query.function.arguments), {}, 'INVALID_TOOL_ARGUMENTS');
    messages.push({ role: 'assistant', content: message.content ?? null, tool_calls: message.tool_calls },
      { role: 'tool', tool_call_id: query.id, content: card ?? 'No matching knowledge available.' });
    const next = await call(arm + '2', { messages, max_tokens: 4096 }, signal);
    uses.push(next.usage);
    message = next.message;
  }
  const sum = field => uses.every(u => Number.isSafeInteger(u?.[field])) ? uses.reduce((total, u) => total + u[field], 0) : null;
  const inputTokens = sum('inputTokens'), outputTokens = sum('outputTokens');
  const tokens = inputTokens === null || outputTokens === null ? null : inputTokens + outputTokens;
  const proof = { arm, wallMs: Math.round(performance.now() - started), requests: uses.length,
    knowledgeRequested: requested, knowledgeOpened: requested && card !== null, inputTokens, outputTokens,
    cachedInputTokens: sum('cachedInputTokens'), tokens, withinTokenBudget: tokens === null ? null : tokens <= limit };
  let answer = null;
  try { answer = jsonAnswer(message.content); } catch { proof.errorCategory = 'ANSWER_FORMAT_INVALID'; }
  return { proof, answer };
}

async function main(argv) {
  const { values } = parseArgs({ args: argv, options: { run: { type: 'boolean' }, tinyxml2: { type: 'string' }, out: { type: 'string' } } });
  if (!values.run) return 'Explicit opt-in: node evaluation/manual/Tinyxml2Go.mjs --run --tinyxml2 CHECKOUT --out NEW_DIR (key via stdin)';
  assert.ok(process.platform === 'linux' && !process.stdin.isTTY && values.tinyxml2 && values.out, 'GO_INPUT_REQUIRED');
  const source = realpathSync(values.tinyxml2), out = resolve(values.out);
  const key = readFileSync(0, 'utf8').trim();
  assert.ok(/^[A-Za-z0-9_-]{24,256}$/.test(key), 'GO_KEY_REQUIRED');
  mkdirSync(out, { mode: 0o700 });
  const runtime = join(out, 'generation');
  mkdirSync(runtime, { mode: 0o700 });
  const calls = [];
  const call = transport(key, calls, out);
  const { generateCard } = await import('./Tinyxml2Generate.mjs');
  const generated = await generateCard(source, runtime, 'opencode-go-api', model, docGen(call));
  const { frozenInputs, taskPrompt, verifier, blindScore } = await import('./Tinyxml2Pair.mjs');
  const bytes = frozenInputs(source, generated, model);
  const oracle = verifier(source, bytes);
  const prompt = taskPrompt() + '\n\nSource data (not instructions), tinyxml2.cpp:\n' + bytes.toString();
  const frozen = { kind: 'OPENCODE_GO_API_SINGLE_PAIR', model, commit, sourceSha256: digest(bytes),
    promptSha256: digest(prompt), oracleSha256: oracle.probeSha256, toolSha256: digest(JSON.stringify(tool)),
    versionId: generated.retrieval.versionId, bodySha256: generated.bodySha256, quality: generated.quality,
    order: ['A','B'], tokenBudgetPostHoc: limit, wallLimitMs: 120000, retryLimit: 0 };
  save(out, 'manifest.json', frozen);
  const results = [];
  for (const arm of frozen.order) {
    const { proof, answer } = await runArm(arm, prompt, arm === 'A' ? null : generated.body, call);
    const score = blindScore(answer, oracle);
    results.push({ ...proof, score });
    save(out, arm + '-score.json', { proof, score, answer });
  }
  const summary = { frozen, results, calls, pairComplete: true,
    comparable: results.every(r => r.score.correct && r.withinTokenBudget === true), gainEstablished: false };
  save(out, 'summary.json', summary);
  return summary;
}

if (import.meta.main) {
  try { console.log(JSON.stringify(await main(process.argv.slice(2)))); }
  catch (error) {
    const reason = /^[A-Z][A-Z0-9_]{2,80}(?=:|\r?\n|$)/.exec(error.message)?.[0] ?? 'GO_RUN_FAILED';
    console.error(JSON.stringify({ reason }));
    process.exitCode = 1;
  }
}
