/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：每臂独立子进程，使用手写回放答案，不冒充模型或测量收益。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { commit, sourcePath, snapshot } from '../Baseline.mjs';
import { withIndex } from './Index.mjs';
import { tasks, promptHash, report } from './Report.mjs';

async function replay(task, mode) {
  // This is a scripted wire test. Neither the source read nor the card generates the answer.
  const solve = async search => {
    if (search && mode !== 'skip') {
      const [hit] = await search('知识阅读器');
      if (hit) await hit.open();
    }
    snapshot(sourcePath);
    return task.id === 'heading' ? {
      source: { path: sourcePath, start: 35, end: 42 },
      results: [{ toc: [2], dom: ['h3'] }, { toc: [6], dom: ['h6'] }],
    } : {
      source: { path: sourcePath, start: 24, end: 34 },
      results: [{ toc: [1], dom: ['h2'] }, { toc: [], dom: [] }],
    };
  };
  const arm = process.argv[4];
  const { result, trace } = arm === 'B' ? await withIndex(mode === 'stale', solve) : { result: await solve(), trace: [] };
  return { arm, sessionId: randomUUID(), workspaceId: basename(process.cwd()), retrieval: trace,
    config: { commit, promptHash: promptHash(task), model: 'SCRIPTED_FIXTURE', runtime: process.version,
      baseTools: 'git-read', sampling: 'none', wallLimitMs: 30000, tokenLimit: 8192, retryLimit: 1 },
    attempts: [{ status: 'ANSWER', answer: result, interventions: 0,
      inputTokens: null, outputTokens: null, wallMs: null, costUsd: null }] };
}

export function simulate(taskId, mode = 'fresh') {
  if (!tasks.some(t => t.id === taskId) || !['fresh', 'skip', 'stale'].includes(mode)) throw Error('INVALID_DEMO');
  const runs = ['A', 'B'].map(arm => {
    const cwd = mkdtempSync(join(tmpdir(), 'dk-solver-'));
    try {
      return JSON.parse(execFileSync(process.execPath,
        [fileURLToPath(import.meta.url), '--worker', taskId, arm, mode], { cwd, encoding: 'utf8', timeout: 30000,
          env: { PATH: process.env.PATH, HOME: cwd, WP_FLYWHEEL_AGENT_PROVIDER: 'fixture' } }));
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
  return { taskId, runs };
}

if (import.meta.main) {
  if (process.argv[2] === '--worker') {
    console.log(JSON.stringify(await replay(tasks.find(t => t.id === process.argv[3]), process.argv[5])));
  } else {
    const pair = simulate(process.argv[2] ?? 'heading', process.argv[3] ?? 'fresh');
    console.log(JSON.stringify(process.argv.includes('--ledger') ? pair : report(pair), null, 2));
  }
}
