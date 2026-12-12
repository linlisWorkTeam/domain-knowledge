/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：仅经本机临时实例的 HTTP 接口注入样卡、建索引和按需读取。
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { read, digest } from '../Baseline.mjs';

export async function withIndex(stale, run) {
  const card = read(new URL('../Sample.json', import.meta.url));
  const { createKnowledgeServer } = await import('../../src/interfaces/runner/Server.ts');
  const runtimeDir = mkdtempSync(join(tmpdir(), 'dk-pair-'));
  const writeToken = randomUUID();
  let instance;
  try {
    instance = createKnowledgeServer({ runtimeDir, writeToken, anonymousAccess: false });
    const { server } = instance;
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api/v1/';
    async function call(endpoint, data) {
      const response = await fetch(base + endpoint, {
        method: data ? 'POST' : 'GET', body: JSON.stringify(data), redirect: 'error',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + writeToken },
        signal: AbortSignal.timeout(5000),
      });
      const result = await response.json();
      assert.ok(response.ok, JSON.stringify(result));
      return result;
    }
    const { version, quality } = await call('knowledge/candidates', card);
    let { task } = await call('index-builds', { versionIds: [version.versionId] });
    for (let i = 0; i < 100 && ['RUNNING', 'QUEUED', 'PENDING'].includes(task.status); i++) {
      await delay(40);
      ({ task } = await call('stage-tasks/' + task.taskId));
    }
    assert.equal(task.status, 'SUCCEEDED');
    if (stale) await call('knowledge/candidates', { ...card, body: card.body + '\n\n新版。' });
    // The solving adapter chooses whether to query and whether to open the returned body.
    const trace = [];
    const search = async q => {
      const { hits, stale } = await call('knowledge-index?q=' + encodeURIComponent(q));
      const event = { query: q, hits: hits.length, stale, opened: [] };
      trace.push(event);
      return hits.map(hit => ({ header: hit.header, open: async () => {
        assert.equal(hit.versionId, version.versionId);
        const { body } = await call('knowledge/' + encodeURIComponent(hit.versionId));
        assert.equal(digest(body), version.bodyRef.sha256);
        event.opened.push({ versionId: hit.versionId, sha256: digest(body) });
        return body;
      } }));
    };
    return { qualitySignals: quality.signals, result: await run(search), trace };
  } finally {
    if (instance) {
      if (instance.server.listening) await new Promise(resolve => instance.server.close(resolve));
      await instance.composition.shutdown();
    }
    rmSync(runtimeDir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  process.env.WP_FLYWHEEL_AGENT_PROVIDER = 'fixture';
  console.log(JSON.stringify(await withIndex(process.argv.includes('--stale'), async search => {
    const [hit] = await search('知识阅读器');
    return hit ? digest(await hit.open()) : 'NO_HIT';
  }), null, 2));
}
