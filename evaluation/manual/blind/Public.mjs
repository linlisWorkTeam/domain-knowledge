/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：固定公开材料、题面和完整配对计划，不接收题库或裁判数据。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commit, digest, inputSha } from '../Tinyxml2Inputs.mjs';

export const hash = value => digest(JSON.stringify(value));
export const read = path => JSON.parse(readFileSync(path, 'utf8'));
export const factors = [...'KSXV'];
export const arms = Array.from({ length: 16 }, (_, i) =>
  factors.filter((_, j) => i & (1 << j)).join('') || 'A');
export const repeats = 3;
export const endpoint = 'https://opencode.ai/inference/go/openai/v1/chat/completions';
export const model = 'deepseek-v4.1-flash';
export const timeout = 120000;
const params = { model, temperature: 0, thinking: { type: 'disabled' }, max_tokens: 2048,
  response_format: { type: 'json_object' } };

// 沿用上一轮未改写的知识卡和外部材料。技能只适配交付格式，不给出解析规则。
const inputs = {
  ...inputSha,
  'Tinyxml2Card.md': '14de66314b41fc1b12c776a8a9704e873894e99d5cfa55b142fe170529537c0d',
  'External.md': 'c8b3d024cb20e249f149243fb184836b4b0b35cbbc3b5f26c79f2dfe0d4f545a',
};
const task = [
  '为兼容 TinyXML2 固定提交 ' + commit + '，请从源码推导通用规则，复现 XMLUtil::ToBool 的返回值 ok 和调用后 *value。初值可能为真或假。',
  '输入为 C locale 下不含 NUL 的 ASCII 字符串，数值均在 int 范围内。不要假定输入已经规范化。只返回一个 JSON 对象。',
  '字段 rules 为 1 至 16 项有序数组，每项恰有 pattern、ok、value。另一个字段 otherwise 是无匹配时的对象，只含 ok、value。ok 是布尔值，value 是布尔值或字符串 "initial"（保留初值）。',
  '每条 pattern 是长度 1 至 256 的 JavaScript 正则源码字符串，不带斜线或标志，按 RegExp.test 检测，第一条命中即结束。使用 V8 线性正则子集，允许锚点、分组、选择、字符类、* + ?，不允许前后查找、反向引用、内联标志或大次数重复。注意 JSON 反斜线转义。',
].join('\n');
const skill = [
  '先区分固定提交的行为和可能的改造，以指定版本为准。',
  '沿调用顺序为每条路径单独跟踪中间状态。保留原始字节，不自行规范化输入。标出首个决定结果的分支、是否写入输出参数、返回状态、最终输出值。',
  '回答前检查返回状态与输出参数。未写入的变量应按其初值追踪。对只相差初始条件的记录检查一致性。',
  '按源码行号核对数值转换和字符串匹配的关键语句，再检查规则的优先级和重叠。仅提交题目要求的 JSON。',
].join('\n');
// 只允许使用已公开的开发样本。数值须由独立 C++ 程序在封存时重新核对。
export const examples = [
  ['-72end', -72], ['+00z', 0], ['0X000Drest', 13], ['+0x24', 0],
  ['trUE', null], ['TRUE\t', null], [' \t17.3', 17], ['0x00J', 0],
];

export function publicPlan(directory) {
  const files = {};
  for (const [name, sha] of Object.entries(inputs)) {
    const bytes = readFileSync(join(directory, name));
    assert.equal(digest(bytes), sha, 'PUBLIC_INPUT_CHANGED');
    files[name] = bytes.toString();
  }
  function lines(file, start, end) {
    return file + '\n' + files[file].split(/\r?\n/).slice(start - 1, end)
      .map((line, i) => (start + i) + '  ' + line).join('\n');
  }
  const source = [lines('tinyxml2.cpp', 93, 93), lines('tinyxml2.h', 546, 566),
    lines('tinyxml2.h', 586, 599), lines('tinyxml2.cpp', 586, 657)].join('\n');
  const materials = {
    K: '已索引的项目知识卡\n' + files['Tinyxml2Card.md'],
    S: '操作指导\n' + skill,
    X: '外部参考\n' + files['External.md'],
    V: '固定版本 C++ 探针在公开练习输入上观测到的 [字符串, XMLUtil::ToInt 输出]，null 表示转换失败。\n' + JSON.stringify(examples),
  };
  const requests = arms.map(arm => {
    const content = [task, source, ...factors.filter(f => arm.includes(f)).map(f => materials[f])].join('\n\n');
    return { arm, body: { ...params, messages: [{ role: 'user', content }] } };
  });
  return { version: 1, commit, inputs, endpoint, repeats, timeout, retries: 0, requests };
}

if (import.meta.main) console.log(hash(publicPlan(process.argv[2])));

