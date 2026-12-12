/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const commit = '8224e427b655b83dae5e2298f1e6919523a78737';
export const model = 'gpt-6.3-astra';
export const inputSha = Object.freeze({
  'tinyxml2.h': 'dc6903d27f5f8ff18f7de98179d979ee3986d12273c495b54f48ac385fcdd7c5',
  'tinyxml2.cpp': '07b4e7a1d021256255b91a0844640f26508201b40cfc576b9499b068d981c39b',
});
export const digest = thing => createHash('sha256').update(thing).digest('hex');
export const allowedEnvironment = () => ({ PATH: '/usr/bin:/bin', HOME: process.env.HOME,
  ...Object.fromEntries(['CODEX_HOME','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY',
    'http_proxy','https_proxy','all_proxy','no_proxy','SSL_CERT_FILE','SSL_CERT_DIR',
    'CODEX_PROXY_CERT','CODEX_NETWORK_PROXY_ACTIVE'].filter(key => process.env[key]).map(key => [key, process.env[key]])) });
// Only frozen public Git blobs; no working tree edits, arbitrary paths, or lazy fetch.
export function fileBytes(cwd, file) {
  assert.ok(Object.hasOwn(inputSha, file), 'SOURCE_OUT_OF_SCOPE');
  const bytes = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', commit + ':' + file], {
    cwd, env: { PATH: process.env.PATH, GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    timeout: 5000, maxBuffer: 300000,
  });
  assert.equal(digest(bytes), inputSha[file], 'SOURCE_DIGEST_MISMATCH');
  return bytes;
}
