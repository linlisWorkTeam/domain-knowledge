/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 用真实子进程验证 Lab 环境、认证、启动失败、端口冲突和资源清理。
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { withWorkPanelLab, workPanelBinary } from './WorkPanelLab.mjs';

process.env.NODE_USE_ENV_PROXY = '0';

async function listener() {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  return listener;
}
async function freePort() {
  const socket = await listener();
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'dk-lab-test-'));
  const wp = join(root, 'wp'), cli = join(root, 'unused-codex'), tempRoot = join(root, 'labs');
  const binary = workPanelBinary(wp);
  mkdirSync(dirname(binary), { recursive: true });
  mkdirSync(join(wp,'dist'));
  mkdirSync(tempRoot);
  const script = code => writeFileSync(binary, code, { mode: 0o700 });
  const empty = () => assert.deepEqual(readdirSync(tempRoot), []);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { wp, cli, tempRoot, script, empty };
}

test('spawned child receives absolute WorkPanel dist and Codex path; Lab authenticates and is removed after callback failure', async t => {
  const f = fixture(t);
  const port = await freePort();
  f.script('#!' + process.execPath + '\n' + [
    "const assert = require('node:assert/strict'), fs = require('node:fs');",
    "const e = process.env, p = require('node:path'), cwd = process.cwd();",
    'assert.equal(e.OHMYWORKPANEL_WEB_DIST,' + JSON.stringify(join(f.wp,'dist')) + ');',
    'assert.equal(e.OHMYWORKPANEL_EVAL_CODEX,' + JSON.stringify(f.cli) + ');',
    "assert.equal(e.OHMYWORKPANEL_DATA_DIR,p.join(cwd,'data'));",
    "assert.equal(e.OHMYWORKPANEL_EVAL_DIR,p.join(cwd,'cases'));",
    "assert.equal(e.OHMYWORKPANEL_EVAL_ALLOWLIST,p.join(cwd,'approved'));",
    "assert.equal(fs.existsSync(e.OHMYWORKPANEL_EVAL_ALLOWLIST),false);",
    "for(const file of [e.OHMYWORKPANEL_ADMIN_PASSWORD_FILE,e.OHMYWORKPANEL_BOT_LAB_TOKEN_FILE]) assert.equal(fs.statSync(file).mode & 0o777,0o600);",
    "const dot=fs.readFileSync(e.OHMYWORKPANEL_BOT_LAB_TOKEN_FILE,'utf8').trim(), owner=fs.readFileSync(e.OHMYWORKPANEL_ADMIN_PASSWORD_FILE,'utf8').trim();",
    "require('node:http').createServer(async(req,res)=>{",
    "let body='';for await(const c of req) body+=c;",
    "if(req.url==='/api/ohmybot' && req.headers.authorization==='Bearer '+dot) res.end(JSON.stringify({groups:[]}));",
    "else if(req.url==='/api/auth/login' && JSON.parse(body).password===owner) res.end(JSON.stringify({token:'stub-owner-proof',isAdmin:true}));",
    "else {res.statusCode=401;res.end('{}');}",
    "}).listen(Number(e.OHMYWORKPANEL_PORT),'127.0.0.1',()=>console.log('ohMyWorkPanel Web Server -> http://127.0.0.1:'+e.OHMYWORKPANEL_PORT));",
  ].join('\n'));
  await assert.rejects(withWorkPanelLab({ ...f, port }, lab => {
    assert.equal(lab.ownerToken, 'stub-owner-proof');
    assert.equal(readdirSync(lab.caseDir).length, 1);
    throw Error('TEST_CALLBACK_FAILURE');
  }), /TEST_CALLBACK_FAILURE/);
  f.empty();
  const probe = createServer();
  await new Promise((resolve,reject) => {
    probe.once('error',reject);
    probe.listen(port,'127.0.0.1',resolve);
  });
  await new Promise(resolve => probe.close(resolve));
});

test('spawn error is handled and cleans staged secrets; no callback', async t => {
  const f = fixture(t);
  f.script('#!/nonexistent-dk-test-interpreter\n');
  await assert.rejects(withWorkPanelLab({ ...f, port: await freePort() }, () => assert.fail('unexpected callback')),
    /WORKPANEL_LAB_SPAWN_FAILED/);
  f.empty();
});

test('occupied loopback port fails closed without touching the other listener', async t => {
  const f = fixture(t);
  const socket = await listener();
  t.after(() => socket.close());
  let connections = 0;
  socket.on('connection', () => { connections++; });
  await assert.rejects(withWorkPanelLab({ ...f, port: socket.address().port }, () => assert.fail('unexpected callback')),
    /WORKPANEL_LAB_PORT_UNAVAILABLE/);
  assert.equal(connections, 0);
  f.empty();
});
