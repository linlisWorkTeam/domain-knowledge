/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 封装一次仅限环回的 WorkPanel Lab 启动、身份验证及清理，不派发任务。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '../behavior/WorkPanelClient.mjs';
import { allowedEnvironment } from './Tinyxml2Inputs.mjs';

export const defaultPort = 17466;
export const workPanelBinary = wp => join(wp, 'src-tauri/target/debug/ohmyworkpanel-server');

async function requireFreeLoopbackPort(port) {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', () => reject(Error('WORKPANEL_LAB_PORT_UNAVAILABLE')));
    probe.listen({ host: '127.0.0.1', port, exclusive: true }, () => probe.close(resolve));
  });
}

async function shutdown(child, closed) {
  if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  if (await Promise.race([closed.then(() => true), delay(1500, false, { ref: false })])) return;
  if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  if (!await Promise.race([closed.then(() => true), delay(1500, false, { ref: false })])) {
    throw Error('WORKPANEL_LAB_SHUTDOWN_TIMEOUT');
  }
}

export async function withWorkPanelLab({ wp, cli, port = defaultPort, tempRoot = tmpdir() }, run) {
  assert.ok(isAbsolute(wp) && isAbsolute(cli), 'WORKPANEL_LAB_ABSOLUTE_PATHS_REQUIRED');
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, 'WORKPANEL_LAB_PORT_INVALID');
  assert.ok(process.env.NODE_USE_ENV_PROXY === '0'
    && ![...process.execArgv, process.env.NODE_OPTIONS ?? ''].some(x => x.includes('--use-env-proxy')),
  'DISABLE_NODE_ENV_PROXY_FOR_LOOPBACK');
  // Never probe an already occupied port over HTTP. A successful check is not
  // an ownership claim: also require a bind marker from our child process.
  await requireFreeLoopbackPort(port);
  const lab = mkdtempSync(join(tempRoot, 'dk-role-native-'));
  let child, closed;
  try {
    const token = randomBytes(32).toString('hex'), password = randomBytes(32).toString('hex');
    const owner = join(lab, 'owner'), dot = join(lab, 'dot');
    const caseDir = join(lab, 'cases'), approvalFile = join(lab, 'approved');
    writeFileSync(owner, password + '\n', { flag: 'wx', mode: 0o600 });
    writeFileSync(dot, token + '\n', { flag: 'wx', mode: 0o600 });
    mkdirSync(join(caseDir, 'knowledge'), { recursive: true, mode: 0o700 });
    child = spawn(workPanelBinary(wp), [], { cwd: lab, stdio: ['ignore', 'pipe', 'ignore'], env: {
      ...allowedEnvironment(),
      OHMYWORKPANEL_WIKI_RETRIEVE: '0', OHMYWORKPANEL_DATA_DIR: join(lab, 'data'), OHMYWORKPANEL_WEB_DIST: join(wp, 'dist'),
      OHMYWORKPANEL_ADMIN_PASSWORD_FILE: owner, OHMYWORKPANEL_BOT_LAB_TOKEN_FILE: dot, OHMYWORKPANEL_PORT: String(port),
      OHMYWORKPANEL_EVAL_DIR: caseDir, OHMYWORKPANEL_EVAL_ALLOWLIST: approvalFile, OHMYWORKPANEL_EVAL_CODEX: cli,
    } });
    closed = new Promise(resolve => child.once('close', resolve));
    const ready = new Promise(resolve => {
      const expected = 'ohMyWorkPanel Web Server -> http://127.0.0.1:' + port;
      let tail = '';
      child.once('error', () => resolve('WORKPANEL_LAB_SPAWN_FAILED'));
      child.once('exit', () => resolve('WORKPANEL_LAB_EXITED_AT_STARTUP'));
      child.stdout.on('data', chunk => {
        const lines = (tail + chunk.toString()).split('\n');
        tail = lines.pop().slice(-1024);
        if (lines.includes(expected)) resolve(null);
      });
    });
    const reason = await Promise.race([ready, delay(10000, 'WORKPANEL_LAB_STARTUP_TIMEOUT', { ref: false })]);
    if (reason) throw Error(reason);
    const call = createClient(port);
    let ownerToken;
    try {
      const overview = await call('api/ohmybot', { token });
      assert.deepEqual(overview.groups, []);
      const { token: jwt, isAdmin } = await call('api/auth/login', { data: { username: 'root', password } });
      assert.ok(isAdmin && typeof jwt === 'string' && jwt);
      ownerToken = jwt;
      assert.equal(child.exitCode, null);
      assert.equal(child.signalCode, null);
    } catch { throw Error('WORKPANEL_LAB_AUTHENTICATION_FAILED'); }
    // No allowlist has been created. All real-model requests are still forbidden.
    return await run({ caseDir, approvalFile, token, ownerToken, call });
  } finally {
    try { if (child) await shutdown(child, closed); }
    finally { rmSync(lab, { recursive: true, force: true }); }
  }
}
