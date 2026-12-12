/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：展开独立来源的规则族，排除开发材料并在固定抽样后运行反证。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { examples, hash } from './Public.mjs';

const words = ['true', 'True', 'TRUE', 'false', 'False', 'FALSE'];
const variants = ['true', 'false'].flatMap(word => Array.from({ length: 2 ** word.length }, (_, i) =>
  [...word].map((c, j) => i & (1 << j) ? c.toUpperCase() : c).join('')));
const mutations = ['numbersOnly', 'wordsOnly', 'foldCase', 'fullNumber', 'decimalOnly', 'clearOnFailure', 'zeroIsTrue'];
const old = ['0junk', '-2', 'TrUe', 'TRUE', 'false ', 'False', 'true', 'True', 'FALSE', '0', '', 'invalid'];
const normalize = s => s.trim().toLowerCase();
const shape = s => normalize(s).replace(/[0-9]+/g, '#');

function checkInput(s) {
  assert.ok(/^[\x01-\x7f]{1,64}$/.test(s), 'NON_ASCII_OR_SIZE');
  const start = s.trimStart();
  const hex = /^0x/i.test(start);
  const digits = hex ? /^0x([a-f0-9]+)/i.exec(start)?.[1] : /^[+-]?(\d+)/.exec(start)?.[1];
  assert.ok(!hex || digits, 'INCOMPLETE_HEX');
  assert.ok(!digits || parseInt(digits, hex ? 16 : 10) <= 2147483647, 'OUT_OF_RANGE');
}

// 规则文件只接收数据。对整个候选池先检查来源、输入域和唯一性，再执行预登记的过滤。
export function expand(families, history) {
  assert.ok(Array.isArray(families) && families.length >= 2 && families.length <= 20, 'FAMILY_COUNT');
  const development = new Set([...history, ...old, ...examples.map(([s]) => s)]);
  const normalized = new Set([...development, ...variants].map(normalize));
  const suffixes = new Set([...development].filter(s => /^[+-]?\d+[^0-9]/.test(normalize(s))).map(shape));
  const names = new Set(['acceptedWords', 'otherCases']);
  const seen = new Set();
  return families.map(({ name, source, basis, axes }) => {
    assert.ok(typeof name === 'string' && /^[a-z][A-Za-z0-9]{1,39}$/.test(name) && !names.has(name), 'INVALID_FAMILY');
    names.add(name);
    const limit = { 'tinyxml2.cpp': 3029, 'tinyxml2.h': 2384, 'xmltest.cpp': 2865 };
    const ref = typeof source === 'string' && /^([^:]+):(\d+)-(\d+)$/.exec(source);
    assert.ok(ref && Number(ref[2]) >= 1 && Number(ref[2]) <= Number(ref[3]) && Number(ref[3]) <= limit[ref[1]]
      && typeof basis === 'string' && basis.trim(), 'MISSING_SOURCE');
    assert.ok(Array.isArray(axes) && axes.length && axes.length <= 12, 'INVALID_AXES');
    let pool = [''];
    for (const parts of axes) {
      assert.ok(Array.isArray(parts) && parts.length && parts.every(p => typeof p === 'string') &&
        pool.length * parts.length <= 3000, 'INVALID_AXIS');
      pool = pool.flatMap(left => parts.map(right => left + right));
    }
    assert.ok(pool.length >= 40 && pool.length + seen.size <= 15000, 'POOL_SIZE');
    const eligible = [], excluded = [];
    for (const s of pool) {
      checkInput(s);
      assert.ok(!seen.has(s), 'DUPLICATE_INPUT');
      seen.add(s);
      const reason = development.has(s) ? 'development' : normalized.has(normalize(s)) ? 'caseOrSpace'
        : suffixes.has(shape(s)) ? 'numericShape' : null;
      if (reason) excluded.push({ s, reason });
      else eligible.push(s);
    }
    assert.ok(eligible.length, 'EMPTY_FAMILY');
    return { name, source, basis, eligible, excluded };
  });
}

export function sample(pool, seed) {
  assert.match(seed, /^[a-f0-9]{64}$/);
  const groups = pool.map(({ name, eligible }) => ({
    name, hidden: true,
    strings: eligible.map(s => [hash([seed, name, s]), s]).sort().slice(0, 24).map(([, s]) => s),
  }));
  groups.push({ name: 'acceptedWords', hidden: false, strings: words },
    { name: 'otherCases', hidden: false, strings: variants.filter(s => !words.includes(s)) });
  return groups;
}

// 由判分机编译固定源码。输入按字节传递，开发探针也必须与实测完全一致。
export function reference(program, groups) {
  const strings = groups.flatMap(g => g.strings);
  const inputs = [...examples.map(([s]) => s), ...strings];
  const input = inputs.map(s => Buffer.from(s).toString('hex') + '\n').join('');
  const lines = execFileSync(program, [], { input, encoding: 'utf8', timeout: 10000 })
    .trimEnd().split(/\r?\n/).map(line => line.split(' '));
  assert.equal(lines.length, inputs.length, 'REFERENCE_LENGTH');
  for (const parts of lines) {
    assert.ok(parts.length === mutations.length + 2 && parts.slice(1).every(x => /^[01]{4}$/.test(x)), 'REFERENCE_FORMAT');
  }
  for (const [, expected] of examples) assert.equal(lines.shift()[0], String(expected), 'PROBE_MISMATCH');
  let index = 0;
  const rows = groups.flatMap(g => g.strings.map(s => {
    const [, truth, ...wrong] = lines[index++];
    return { name: g.name, hidden: g.hidden, s, truth, wrong };
  }));
  return { rows, controls: controls(rows) };
}

export function controls(rows) {
  return mutations.map((name, i) => {
    const killed = rows.filter(row => row.truth !== row.wrong[i]);
    const hidden = killed.filter(row => row.hidden).length;
    return { name, hidden, regression: killed.length - hidden };
  });
}

export function requireCoverage(results) {
  assert.deepEqual(results.map(r => r.name), mutations);
  assert.ok(results.every(r => r.hidden + r.regression > 0), 'MUTANT_SURVIVED');
}
