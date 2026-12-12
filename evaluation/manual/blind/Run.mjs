/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：仅用封存的公开请求和不透明凭据执行完整的 OpenCode Go 对照，不装载题库。
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from '../Tinyxml2Inputs.mjs';
import { arms, endpoint, hash, publicPlan, read, repeats, timeout } from './Public.mjs';

export const planSha = 'b62a151fd7234fcfd38f58d007bf1fdf102bdc80ca6654dedfdf08ba6909d16d';
export const save = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
export const sourceHash = path => digest(readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n'));

export function ticketFor(plan, sealSha) {
  assert.equal(hash(plan), planSha, 'PLAN_MISMATCH');
  assert.match(sealSha, /^[a-f0-9]{64}$/);
  const jobs = [];
  for (let block = 1; block <= repeats; block++) {
    const ordered = arms.map(arm => [hash([sealSha, block, arm]), arm]).sort();
    for (const [id, arm] of ordered) {
      const requestSha = hash(plan.requests.find(r => r.arm === arm).body);
      jobs.push({ id, block, arm, requestSha });
    }
  }
  const code = ['Run.mjs', 'Public.mjs', '../Tinyxml2Inputs.mjs'].map(sourceHash);
  return { sealSha, planSha, code, jobs };
}

const observed = /^deepseek-v4\.1-flash(?:-1017)?$/;
const validCount = n => Number.isSafeInteger(n) && n >= 0;
async function attempt(body, key, session) {
  const response = await fetch(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
      'User-Agent': 'DomainKnowledge/1.0', 'x-opencode-session': session }, body });
  if (!response.ok) return { status: 'HTTP_' + response.status };
  const data = await response.json();
  const usage = data.usage;
  const tokens = validCount(usage?.prompt_tokens) && validCount(usage?.completion_tokens)
    ? { input: usage.prompt_tokens, output: usage.completion_tokens } : null;
  if (!observed.test(data.model)) return { status: 'MODEL_MISMATCH', tokens };
  const choice = data.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string' || content.length > 32768 || /oc_sk_|Bearer\s+/i.test(content) || content.includes(key))
    return { status: 'UNUSABLE_OUTPUT', tokens };
  return { status: choice.finish_reason === 'stop' ? 'OK' : 'INCOMPLETE', model: data.model, content, tokens };
}

export function checkPublicDirectory(directory) {
  const expected = ['External.md', 'Ticket.json', 'Tinyxml2Card.md', 'tinyxml2.cpp', 'tinyxml2.h'];
  const entries = readdirSync(directory, { withFileTypes: true });
  assert.ok(entries.every(e => e.isFile()), 'NOT_PUBLIC_FILES');
  assert.deepEqual(entries.map(e => e.name).sort(), expected, 'PUBLIC_DIRECTORY_REQUIRED');
}

async function run(directory, pin) {
  checkPublicDirectory(directory);
  const plan = publicPlan(directory);
  const manifest = read(join(directory, 'Ticket.json'));
  assert.equal(hash(manifest), pin, 'TICKET_MISMATCH');
  assert.deepEqual(manifest, ticketFor(plan, manifest.sealSha), 'SCHEDULE_MISMATCH');
  assert.ok(process.platform === 'linux' && !process.stdin.isTTY, 'LINUX_STDIN_REQUIRED');
  const key = readFileSync(0, 'utf8').trim();
  assert.ok(/^[A-Za-z0-9_-]{24,256}$/.test(key), 'GO_KEY_REQUIRED');
  const out = join(directory, 'answers');
  mkdirSync(out, { mode: 0o700 });
  const hashes = [];
  let blocked = false;
  for (const job of manifest.jobs) {
    const body = JSON.stringify(plan.requests.find(r => r.arm === job.arm).body);
    assert.equal(digest(body), job.requestSha, 'BODY_MISMATCH');
    const start = { id: job.id, ticket: pin, requestSha: job.requestSha, session: randomUUID(), at: Date.now() };
    const file = join(out, job.id);
    save(file + '.start', start);
    let result;
    try {
      result = blocked ? { status: 'BLOCKED' } : await attempt(body, key, start.session);
    } catch (error) {
      result = { status: error.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR' };
    }
    if (['HTTP_400', 'HTTP_401', 'HTTP_402', 'HTTP_403', 'HTTP_429', 'MODEL_MISMATCH'].includes(result.status)) blocked = true;
    const record = { start, elapsed: Date.now() - start.at, ...result };
    save(file + '.json', record);
    hashes.push(hash(record));
    if (hashes.length % 8 === 0 || result.status !== 'OK') console.log(hashes.length, result.status);
  }
  save(join(out, 'Receipt.json'), hashes);
  console.log('Receipt', hash(hashes));
  if (blocked) process.exitCode = 1;
}

if (import.meta.main) {
  const [mode, directory, pin] = process.argv.slice(2);
  if (mode !== '--run') console.log('Explicit opt-in: --run PUBLIC_DIRECTORY TICKET_SHA256 (Linux, key via stdin)');
  else try { await run(directory, pin); }
  catch (error) {
    console.error(/^[A-Z_]{3,64}(?=\n|$)/.exec(error.message)?.[0] ?? 'RUN_FAILED');
    process.exitCode = 1;
  }
}
