/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：冻结评测样本版本和可信阅读器，不执行被评文档中的任何代码。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const commit = '517bdf2392a17d6f40afc2c77a8676c78cb64d01';
export const sourcePath = 'web/KnowledgeMarkdown.js';
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const read = path => JSON.parse(readFileSync(path, 'utf8'));
export const snapshot = path => execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', commit + ':' + path],
  { cwd: root, timeout: 5000, maxBuffer: 4194304, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    env: { PATH: process.env.PATH, GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });

const hash = '28cdae309c4535d0564d80af212b7d80bf5cab2859840e6489b9ed2eb76347d0';
assert.equal(digest(snapshot(sourcePath)), hash, '基线 Git 对象不一致');
assert.equal(digest(readFileSync(root + sourcePath)), hash, '阅读器已变化，需重新冻结评测');
export const { renderKnowledgeMarkdown: render } = await import('../web/KnowledgeMarkdown.js');
