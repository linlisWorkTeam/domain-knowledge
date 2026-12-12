/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：锁定出题方数据和开发集，封存私有验收，仅在反证通过后生成公开运行凭据。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { commit, digest, inputSha } from '../Tinyxml2Inputs.mjs';
import { hash, publicPlan, read } from './Public.mjs';
import { expand, reference, requireCoverage, sample } from './Pool.mjs';
import { planSha, save, sourceHash, ticketFor } from './Run.mjs';

export function lock(directory) {
  const plan = publicPlan(directory);
  assert.equal(hash(plan), planSha, 'PLAN_MISMATCH');
  const history = join(directory, 'Sets.json');
  const historySha = digest(readFileSync(history));
  assert.equal(historySha, '601a7c4a7bf5485fdf7d5de59a192aa1ec05be5231f14b8afb4d34742171abe0', 'HISTORY_MISMATCH');
  const setter = read(join(directory, 'Families.json'));
  const origin = read(join(directory, 'Origin.json'));
  assert.ok(origin.commit === commit && origin.planSha === planSha && origin.setterSha === hash(setter)
    && origin.author && origin.isolation && origin.priorAccess === false, 'UNBOUND_SOURCE');
  const pool = expand(setter, Object.values(read(history)).flat());
  const code = Object.fromEntries(['Protocol.md', 'Reference.cpp', 'Pool.mjs', 'Seal.mjs', 'Public.mjs',
    'Run.mjs', 'Classify.mjs', 'Score.mjs', '../Tinyxml2Inputs.mjs'].map(file => [file, sourceHash(file)]));
  return { planSha, historySha, origin, setter, pool, code };
}

// 每次都在新目录从锁定字节构建，不使用目录内预置的可执行文件。跨平台复核比较行为。
function build(directory, pinned, seed, originalBuild) {
  const inputs = lock(directory);
  assert.equal(hash(inputs), pinned, 'POOL_CHANGED');
  const groups = sample(inputs.pool, seed);
  const root = resolve(directory);
  const temp = mkdtempSync(join(root, 'compile-'));
  assert.equal(dirname(temp), root);
  try {
    for (const [file, sha] of Object.entries(inputSha)) {
      const bytes = readFileSync(join(root, file));
      assert.equal(digest(bytes), sha);
      writeFileSync(join(temp, file), bytes);
    }
    const source = readFileSync(new URL('Reference.cpp', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    assert.equal(digest(source), inputs.code['Reference.cpp']);
    writeFileSync(join(temp, 'Reference.cpp'), source);
    const win = process.platform === 'win32';
    const compiler = win ? 'cl.exe' : 'g++';
    const flags = win ? ['/nologo', '/utf-8', '/EHsc', '/std:c++17', 'Reference.cpp', 'tinyxml2.cpp', '/Fe:Reference.exe']
      : ['-std=c++17', 'Reference.cpp', 'tinyxml2.cpp', '-o', 'Reference'];
    execFileSync(compiler, flags, { cwd: temp, timeout: 30000 });
    const program = join(temp, win ? 'Reference.exe' : 'Reference');
    const toolchain = originalBuild ?? { compiler, flags, platform: process.platform,
      version: win ? process.env.VCToolsVersion : execFileSync('g++', ['-dumpfullversion'], { encoding: 'utf8' }).trim(),
      node: process.version, binary: digest(readFileSync(program)) };
    return { pinned, seed, toolchain, ...reference(program, groups) };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// 已封存目录禁止重抽。拒绝时保留种子、题库、错误实现及全部检测结果。
function seal(directory, pinned) {
  const inputs = lock(directory);
  assert.equal(hash(inputs), pinned, 'POOL_CHANGED');
  const seed = randomBytes(32).toString('hex');
  save(join(directory, 'Draw.json'), { pinned, seed });
  const result = build(directory, pinned, seed);
  save(join(directory, 'Seal.json'), result);
  requireCoverage(result.controls);
  const ticket = ticketFor(publicPlan(directory), hash(result));
  save(join(directory, 'Ticket.json'), ticket);
  console.log(JSON.stringify({ seed, rows: result.rows.length, controls: result.controls,
    seal: hash(result), ticket: hash(ticket) }));
}

// 审计时重建样本和真实参考结果，不信任已保存的答案或分组。
export function verify(directory, pin) {
  const { pinned, seed } = read(join(directory, 'Draw.json'));
  assert.equal(hash(read(join(directory, 'Lock.json'))), pinned, 'LOCK_CHANGED');
  const sealed = read(join(directory, 'Seal.json'));
  const result = build(directory, pinned, seed, sealed.toolchain);
  assert.equal(hash(sealed), hash(result), 'SEAL_CHANGED');
  requireCoverage(result.controls);
  const ticket = ticketFor(publicPlan(directory), hash(result));
  assert.equal(hash(ticket), pin, 'TICKET_CHANGED');
  assert.equal(hash(read(join(directory, 'Ticket.json'))), pin, 'SCHEDULE_CHANGED');
  return { ticket, result };
}

if (import.meta.main) {
  const [mode, directory, pin] = process.argv.slice(2);
  if (mode === 'lock') {
    const inputs = lock(directory);
    save(join(directory, 'Lock.json'), inputs);
    console.log('Lock', hash(inputs), 'Setter', hash(inputs.setter));
  } else if (mode === 'draw') {
    assert.equal(hash(read(join(directory, 'Lock.json'))), pin, 'LOCK_CHANGED');
    seal(directory, pin);
  } else if (mode === 'verify') {
    verify(directory, pin);
    console.log('Verified', pin);
  } else console.log('lock DIR | draw DIR LOCK_SHA256 | verify DIR TICKET_SHA256');
}
