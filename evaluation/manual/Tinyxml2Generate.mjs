/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 只为固定 TinyXML2 知识单元提供手动真实生成；不导入题目或裁判。
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { delimiter, join } from 'node:path';
import { commit, model, digest, fileBytes, inputSha, allowedEnvironment } from './Tinyxml2Inputs.mjs';
import { createComposition } from '../../src/interfaces/runner/Composition.ts';
import { materialModelExecution } from '../../src/infrastructure/agentAdapters/MaterialModelExecution.ts';

const scope = 'tinyxml2::XMLUtil::ToBool';
const symbol = 'XMLUtil::ToBool';
const args = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--sandbox', 'read-only',
  '-m', model, '-c', 'model_provider="openai"', '-c', 'model_reasoning_effort="medium"', '-c', 'web_search="disabled"',
  ...['apps','shell_tool','unified_exec','multi_agent','memories','shell_snapshot'].flatMap(key => ['--disable', key]),
  '-'];
function createCodexProvider(cli, runtime, onUsage) {
  assert.ok(cli && cli.startsWith('/'));
  cli = realpathSync(cli);
  const workspace = join(runtime, 'no-repo');
  mkdirSync(workspace, { recursive: true, mode: 0o700 });
  let made = 0;
  let prevented = false;
  const parameterDigest = digest(JSON.stringify([args, digest(readFileSync(cli)), model, 'medium']));
  return { parameterDigest, async run(request, signal) {
    signal?.throwIfAborted();
    assert.equal(request.role, 'doc-gen');
    if (prevented || /\battempt-/.test(request.metadata.stage) || made >= 2) throw Error('CODEX_GENERATION_CALL_LIMIT');
    made++;
    const input = request.prompt + '\n\nRespond with exactly one valid JSON object and no Markdown fences. The output schema is:\n'
      + JSON.stringify(request.outputSchema);
    const started = performance.now();

    const proc = await new Promise(resolve => {
      const child = execFile(cli, args, { cwd: workspace, env: allowedEnvironment(), encoding: 'utf8',
        timeout: request.metadata.stage === 'outline' ? 84000 : 110000, signal, maxBuffer: 2_097_152, killSignal: 'SIGKILL' },
      (error, stdout, stderr) => resolve({ error, stdout, stderr, status: error?.code ?? (error ? null : 0), signal: error?.signal ?? null }));
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    });
    const wallMs = Math.floor(performance.now() - started);
    const record = { stage: request.metadata.stage, promptSha256: digest(input), settingsSha256: parameterDigest,
      result: 'FAILED', configuredModel: model, observedModel: null, usage: null, sessionId: null, wallMs, status: proc.status, signal: proc.signal,
      stdoutBytes: Buffer.byteLength(proc.stdout ?? ''), stderrBytes: Buffer.byteLength(proc.stderr ?? '') };
    try {
      const stream = String(proc.stdout ?? '').split(/\r?\n/).filter(Boolean).flatMap(line => {
        try { return [JSON.parse(line)]; } catch { return []; }
      });
      const errorText = [proc.stderr, ...stream.filter(e => ['error','turn.failed'].includes(e.type))
        .map(e => e.message ?? e.error?.message)].join(' ');
      record.diagnostics = { sawThread: stream.some(e => e.type === 'thread.started'), sawTurn: stream.some(e => e.type === 'turn.started'),
        resolveError: /could not resolve|dns error|failed to lookup/i.test(errorText),
        connectionError: /transport|connection refused|failed to connect|error sending request|stream disconnected/i.test(errorText),
        certificateError: /certificate|tls|ssl/i.test(errorText),
        configError: /unexpected argument|unknown feature|failed to load config|invalid value/i.test(errorText),
        stateError: /read-only file system|installation[_ -]id|EROFS/i.test(errorText),
        sandboxError: /sandbox provided|failed to setup sandbox|operation not permitted|permission denied/i.test(errorText) };
      if (/fallback|falling back|switched to .*model|switching to .*model/i.test(errorText)) throw Error('CODEX_FALLBACK_REJECTED');
      if (/not logged|unauthorized|401|forbidden|403|authentication/i.test(errorText)) throw Error('CODEX_CHATGPT_AUTH_REJECTED');
      if (/quota|rate limit|usage limit|429/i.test(errorText)) throw Error('CODEX_QUOTA_UNAVAILABLE');
      if (/model.*(?:not supported|not available|invalid|does not exist|unknown|access)/i.test(errorText)) throw Error('CODEX_MODEL_UNAVAILABLE');
      if (record.diagnostics.stateError) throw Error('CODEX_RUNTIME_STATE_UNWRITABLE');
      if (record.diagnostics.configError) throw Error('CODEX_CLI_CONFIGURATION_ERROR');
      if (record.diagnostics.sandboxError) throw Error('CODEX_SANDBOX_STARTUP_ERROR');
      if (record.diagnostics.resolveError || record.diagnostics.connectionError || record.diagnostics.certificateError) throw Error('CODEX_TRANSPORT_ERROR');
      if (proc.error?.killed && !signal?.aborted) throw Error('CODEX_GENERATION_TIMEOUT');
      if (signal?.aborted) throw Error('CODEX_GENERATION_CANCELLED');
      if (proc.status !== 0 || stream.some(e => ['error','turn.failed'].includes(e.type))) {
        throw Error(record.diagnostics.sawThread ? 'CODEX_TURN_FAILED' : 'CODEX_INITIALIZATION_FAILED');
      }
      const observedModels = stream.map(e => e.model ?? e.model_slug ?? e.turn?.model).filter(Boolean);
      if (observedModels.some(m => m !== model)) throw Error('CODEX_MODEL_MISMATCH');
      if (stream.some(e => e.item && !['reasoning', 'agent_message'].includes(e.item.type))) throw Error('CODEX_UNEXPECTED_TOOL_USE');
      const [thread] = stream.filter(e => e.type === 'thread.started');
      const [done] = stream.filter(e => e.type === 'turn.completed');
      const final = stream.findLast(e => e.type === 'item.completed' && e.item?.type === 'agent_message');
      if (!thread?.thread_id || !done || !final?.item?.text) throw Error('CODEX_GENERATION_TELEMETRY_MISSING');
      record.sessionId = thread.thread_id;
      record.observedModel = observedModels[0] ?? null;
      const u = done.usage;
      if (u && [u.input_tokens, u.output_tokens].every(Number.isSafeInteger)) record.usage = {
        inputTokens: u.input_tokens, outputTokens: u.output_tokens, cachedInputTokens: u.cached_input_tokens ?? null, costUsd: null,
      };
      onUsage(request.idempotencyKey, record.usage ? record.usage.inputTokens + record.usage.outputTokens : null);
      const out = JSON.parse(final.item.text.trim());
      if (!out || typeof out !== 'object' || Array.isArray(out)) throw Error('CODEX_GENERATION_FORMAT_INVALID');
      record.result = 'SUCCEEDED';
      return out;
    } catch (error) {
      prevented = true;
      const code = /^CODEX_[A-Z0-9_]+$/.test(String(error.message)) ? error.message : 'CODEX_GENERATION_FORMAT_INVALID';
      record.reason = code;
      throw Error(code);
    } finally {
      appendFileSync(join(runtime, 'generation-codex-audit.jsonl'), JSON.stringify(record) + '\n', { mode: 0o600 });
    }
  } };
}

export async function generateTinyxml2(sourceDir, runtime, cli) {
  return generateCard(sourceDir, runtime, 'codex-native-lab', model, onUsage => createCodexProvider(cli, runtime, onUsage));
}

export async function generateCard(sourceDir, runtime, kind, modelName, createProvider) {
  for (const [file, expected] of Object.entries(inputSha)) assert.equal(digest(fileBytes(sourceDir, file)), expected);
  const knowledge = join(runtime, 'knowledge');
  mkdirSync(knowledge, { mode: 0o700 });
  const saved = { WP_KNOWLEDGE_DIRECTORY_ROOTS: process.env.WP_KNOWLEDGE_DIRECTORY_ROOTS,
    WP_KNOWLEDGE_OUTPUT_DIRECTORY: process.env.WP_KNOWLEDGE_OUTPUT_DIRECTORY };
  let comp;
  try {
    process.env.WP_KNOWLEDGE_DIRECTORY_ROOTS = [sourceDir, knowledge].join(delimiter);
    process.env.WP_KNOWLEDGE_OUTPUT_DIRECTORY = knowledge;
    comp = createComposition({ runtimeDir: runtime, agentProviderMode: 'fixture' });
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  const { workbenchStages, workbenchGeneration, workbenchProjects, knowledgeIndex, knowledgeSearch } = comp.apps;
  try {
    const generation = workbenchGeneration.dependencies;
    const base = generation.configuration;
    const provider = { kind, model: modelName, parametersSha256: createProvider(() => {}).parameterDigest };
    generation.configuration = {
      captureStage: async () => ({ ...(await base.captureStage()), provider }),
      assertStageCompatible: async cfg => {
        assert.deepEqual(cfg.provider, provider);
        return base.assertStageCompatible({ ...cfg, provider: (await base.captureStage()).provider });
      },
    };
    generation.model = (command, configuration, onUsage) => {
      assert.deepEqual(configuration.provider, provider);
      return materialModelExecution(createProvider(onUsage), command, join(runtime, 'stage-materials'));
    };
    generation.native = { ...generation.native, publicInterface: async input => {
      assert.equal(input.entryPath, 'tinyxml2.h');
      assert.deepEqual(input.symbols, [scope]);
      const header = input.files.find(f => f.path === 'tinyxml2.h')?.content;
      assert.equal(digest(header), inputSha['tinyxml2.h']);
      assert.equal(header.match(/^\s*static bool\s+ToBool\(\s*const char\* str,\s*bool\* value\s*\);[ \t\r]*$/gm)?.length, 1);
      return { schemaVersion: 'native-interface-v1', language: 'cpp', sourcePath: 'tinyxml2.h', astFilter: scope,
        declarations: [{ kind: 'CXXMethodDecl', name: symbol, static: true, type: 'bool (const char *, bool *)',
          parameters: [{ name: 'str', type: 'const char *' }, { name: 'value', type: 'bool *' }] }] };
    } };
    const project = await workbenchProjects.create({ directory: sourceDir, revision: commit, moduleIds: ['tinyxml2'] });
    const wait = async handle => {
      console.log(JSON.stringify({ stage: handle.input.stage, taskId: handle.taskId }));
      const done = await workbenchStages.wait(handle.taskId);
      writeFileSync(join(runtime, handle.input.stage.toLowerCase() + '-stage.json'), JSON.stringify(done, null, 2), { mode: 0o600 });
      if (done.status !== 'SUCCEEDED') throw Error(done.reasonCode ?? 'STAGE_NOT_SUCCEEDED');
      return done;
    };
    const generationStage = await wait(await workbenchGeneration.start(project.snapshotId, {
      tinyxml2: { entryPath: 'tinyxml2.h', astFilter: scope, symbols: [scope] },
    }));
    const [{ versionId }] = generationStage.result.summary.cards;
    assert.equal(generationStage.result.summary.cards.length, 1);
    const indexed = await wait(workbenchStages.start(knowledgeIndex.prepare([versionId])));
    const search = knowledgeIndex.search('ToBool');
    assert.equal(search.total, 1);
    const verified = await knowledgeSearch.get(versionId);
    assert.equal(verified.versionId, search.hits[0].versionId);
    assert.equal(digest(verified.body), verified.bodyRef.sha256);
    const result = { repo: 'leethomason/tinyxml2', commit, scope, inputSha, snapshotId: project.snapshotId,
      interfacePort: 'pinned-public-declaration-extractor-not-clang', provider, sourceTask: generationStage.taskId,
      indexTask: indexed.taskId, retrieval: { total: search.total, cardId: search.hits[0].cardId, versionId },
      status: verified.status, quality: verified.qualityOutcome, bodySha256: verified.bodyRef.sha256, body: verified.body,
      provenance: verified.provenance };
    writeFileSync(join(runtime, 'generated-card.json'), JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 });
    return result;
  } finally { await comp.shutdown(); }
}
