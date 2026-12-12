/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：验证隐藏抽样、反证、配对导入和匿名规则判分，离线且不触发模型。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { arms, examples, hash, repeats } from './Public.mjs';
import { controls, expand, requireCoverage, sample } from './Pool.mjs';
import { grade, summarize, validate } from './Score.mjs';
import { checkPublicDirectory, ticketFor } from './Run.mjs';

const family = (name, more = []) => ({
  name, source: 'tinyxml2.cpp:599-613', basis: '公开分支的独立组合',
  axes: [[...Array.from({ length: 48 }, (_, i) => name + i), ...more]],
});
const seed = 'a'.repeat(64);

test('全候选按固定种子重建，旧题、辅助探针和近似变体保留排除原因', () => {
  const inputs = ['0junk', ' trUe ', '117px', ...examples.map(([s]) => s)];
  const pool = expand([family('first', inputs), family('next')], ['2px']);
  assert.deepEqual(pool[0].excluded.map(x => x.s), inputs);
  const groups = sample(pool, seed);
  assert.deepEqual(sample(pool, seed), groups);
  assert.notDeepEqual(sample(pool, 'b'.repeat(64)), groups);
  assert.deepEqual(groups.map(g => g.strings.length), [24, 24, 6, 42]);
  assert.equal(new Set(groups.flatMap(g => g.strings)).size, 96);
  for (const group of groups.filter(g => g.hidden)) assert.ok(group.strings.every(s => !inputs.includes(s)));
});

test('题源缺失、重复、全部排除或有越界输入时拒绝整版', () => {
  for (const bad of [{ ...family('bad'), source: '' }, family('bad', ['other0']), family('bad', ['0x']),
    family('bad', ['2147483648']), family('bad', ['\0']), family('bad', ['']),
    { ...family('bad'), name: ['acceptedWords'] }, { ...family('bad'), source: 'tinyxml2.h:1-99999' },
    { ...family('bad'), axes: [Array.from({ length: 40 }, (_, i) => 'true' + ' '.repeat(i))] }]) {
    assert.throws(() => expand([bad, family('other')], []));
  }
});

test('错误实现通过全套时禁止启动实验，单独记录只靠回归才检出的错误', () => {
  const rows = [{ truth: '1111', hidden: true, wrong: ['1111', ...Array(6).fill('0001')] }];
  assert.throws(() => requireCoverage(controls(rows)), /MUTANT_SURVIVED/);
  const results = controls([...rows, { ...rows[0], hidden: false, wrong: Array(7).fill('0001') }]);
  requireCoverage(results);
  assert.deepEqual(results[0], { name: 'numbersOnly', hidden: 0, regression: 1 });
});

test('请求端拒绝混入隐藏题库的目录', t => {
  const root = resolve(tmpdir());
  const dir = mkdtempSync(join(root, 'blind-test-'));
  assert.equal(dirname(dir), root);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ['External.md', 'Ticket.json', 'Tinyxml2Card.md', 'tinyxml2.cpp', 'tinyxml2.h'])
    writeFileSync(join(dir, name), '');
  checkPublicDirectory(dir);
  writeFileSync(join(dir, 'Families.json'), '[]');
  assert.throws(() => checkPublicDirectory(dir), /PUBLIC_DIRECTORY_REQUIRED/);
});

const rows = [{ name: 'first', hidden: true, s: 't', truth: '1111' },
  { name: 'next', hidden: false, s: 'bad', truth: '0001' }];
const rule = { pattern: '^t$', ok: true, value: true };
const valid = { rules: [rule], otherwise: { ok: false, value: 'initial' } };

test('按首条命中判分，失败后保留初值也必须由模型独立声明', () => {
  assert.ok(grade(JSON.stringify(valid), rows).passed);
  const incorrect = grade(JSON.stringify({ ...valid, otherwise: { ok: false, value: false } }), rows);
  assert.equal(incorrect.macro, 0.5);
  assert.equal(incorrect.hidden, 1);
  assert.equal(incorrect.passed, false);
  assert.equal(grade(null, rows).macro, 0);
  for (const answer of [{ ...valid, rules: [{ ...rule, pattern: '(?=a)' }] },
    { ...valid, rules: [{ ...rule, ok: 1 }] }, { rules: [rule] }, { ...valid, code: 'throw 1' }]) {
    assert.equal(grade(JSON.stringify(answer), rows).status, 'INVALID_RULES');
  }
});

test('改题、错绑、重复会话、缺组和改写响应不能形成完整报告', () => {
  assert.throws(() => ticketFor({ requests: [] }, seed), /PLAN_MISMATCH/);
  const ticket = { jobs: [1, 2].map(id => ({ id, requestSha: String(id) })) };
  const records = ticket.jobs.map(job => ({ start: { ...job, ticket: hash(ticket), session: 's' + job.id }, status: 'TIMEOUT' }));
  const check = rs => validate(ticket, rs, hash(rs.map(hash)));
  check(records);
  assert.throws(() => check(records.slice(1)), /MISSING_JOB/);
  assert.throws(() => check([...records].reverse()), /JOB_MISMATCH/);
  assert.throws(() => validate(ticket, records, seed), /RECEIPT_CHANGED/);
  records[1].start.session = 's1';
  assert.throws(() => check(records), /DUPLICATE_SESSION/);
});

test('三轮和全部八个配对等权，缺一组即拒绝', () => {
  const results = arms.flatMap(arm => Array.from({ length: repeats }, (_, i) => ({
    arm, block: i + 1, score: { rates: {}, macro: Number(arm.includes('X')), hidden: i / 2, passed: false },
  })));
  const { effects } = summarize(results);
  assert.equal(effects.X.macro, 1);
  assert.equal(effects.X.hidden, 0);
  assert.equal(effects.V.macro, 0);
  assert.equal(effects.K.pairs.length, 8);
  results[0] = results[1];
  assert.throws(() => summarize(results), /MISSING_PAIR/);
});
