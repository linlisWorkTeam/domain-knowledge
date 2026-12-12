/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：在单独限时进程内将匿名声明式规则用于字符串，不接收分组或参考答案。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function fields(object, keys) {
  assert.ok(object && typeof object === 'object' && !Array.isArray(object));
  assert.deepEqual(Object.keys(object).sort(), keys);
}

function output(row) {
  assert.ok(typeof row.ok === 'boolean' && (typeof row.value === 'boolean' || row.value === 'initial'));
  return [false, true].map(initial => Number(row.ok) + String(Number(row.value === 'initial' ? initial : row.value))).join('');
}

function classify({ content, strings }) {
  const answer = JSON.parse(content);
  fields(answer, ['otherwise', 'rules']);
  fields(answer.otherwise, ['ok', 'value']);
  const otherwise = output(answer.otherwise);
  assert.ok(Array.isArray(answer.rules) && answer.rules.length >= 1 && answer.rules.length <= 16);
  const rules = answer.rules.map(row => {
    fields(row, ['ok', 'pattern', 'value']);
    assert.ok(typeof row.pattern === 'string' && row.pattern.length > 0 && row.pattern.length <= 256);
    assert.ok(!/\(\?[ims-]/.test(row.pattern));
    // l 强制使用 V8 线性引擎，拒绝不支持的表达式，不回退到回溯引擎。
    return { regex: new RegExp(row.pattern, 'l'), bits: output(row) };
  });
  return strings.map(s => rules.find(({ regex }) => regex.test(s))?.bits ?? otherwise);
}

if (import.meta.main) {
  try { process.stdout.write(JSON.stringify(classify(JSON.parse(readFileSync(0, 'utf8'))))); }
  catch { process.exitCode = 2; }
}
