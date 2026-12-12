/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：复核全部尝试，隔离执行匿名分类器并计算预登记的组间配对差。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arms, factors, hash, read, repeats } from './Public.mjs';
import { save } from './Run.mjs';
import { verify } from './Seal.mjs';

const mean = xs => xs.reduce((total, x) => total + x, 0) / xs.length;
const byKey = (keys, fn) => Object.fromEntries(keys.map(key => [key, fn(key)]));

// 先核对整批记录，拒绝不完整、重复和错绑。远端收据须从独立的运行输出取得。
export function validate(ticket, records, receipt) {
  assert.equal(hash(records.map(hash)), receipt, 'RECEIPT_CHANGED');
  assert.equal(records.length, ticket.jobs.length, 'MISSING_JOB');
  const pin = hash(ticket);
  const sessions = new Set();
  for (const [i, { start, model, status, content }] of records.entries()) {
    const job = ticket.jobs[i];
    assert.ok(start.id === job.id && start.requestSha === job.requestSha && start.ticket === pin, 'JOB_MISMATCH');
    assert.ok(typeof start.session === 'string' && !sessions.has(start.session), 'DUPLICATE_SESSION');
    sessions.add(start.session);
    assert.ok(!['BLOCKED', 'MODEL_MISMATCH'].includes(status), 'INCOMPLETE_RUN');
    if (status === 'OK') {
      assert.ok(/^deepseek-v4\.1-flash(?:-1017)?$/.test(model) && typeof content === 'string', 'INVALID_RESPONSE');
    }
  }
}

function importRecords(directory, ticket, receipt) {
  const out = join(directory, 'answers');
  assert.equal(readdirSync(out).length, 2 * ticket.jobs.length + 1, 'UNEXPECTED_RECORDS');
  const records = ticket.jobs.map(({ id }) => {
    const record = read(join(out, id + '.json'));
    assert.deepEqual(record.start, read(join(out, id + '.start')), 'START_MISMATCH');
    return record;
  });
  assert.equal(hash(read(join(out, 'Receipt.json'))), receipt, 'RECEIPT_MISMATCH');
  validate(ticket, records, receipt);
  return records;
}

// 子进程无模型密钥或组别信息。显式保留两种初值的四位结果，失败整份计零。
export function grade(content, rows) {
  let predictions = rows.map(() => null);
  let status = 'NO_ANSWER';
  if (content !== null) {
    const file = fileURLToPath(new URL('Classify.mjs', import.meta.url));
    const result = spawnSync(process.execPath,
      ['--max-old-space-size=64', '--enable-experimental-regexp-engine', file], {
        env: {}, input: JSON.stringify({ content, strings: rows.map(r => r.s) }),
        encoding: 'utf8', timeout: 3000, maxBuffer: 65536,
      });
    if (result.status === 0) {
      predictions = JSON.parse(result.stdout);
      assert.equal(predictions.length, rows.length, 'BAD_CLASSIFIER_OUTPUT');
      status = 'SCORED';
    } else if (result.status === 2) status = 'INVALID_RULES';
    else if (result.error?.code === 'ETIMEDOUT') status = 'CLASSIFIER_TIMEOUT';
    else throw Error('CLASSIFIER_UNAVAILABLE');
  }
  const groups = Object.groupBy(rows.map((row, i) => ({ ...row, correct: predictions[i] === row.truth })), row => row.name);
  const names = Object.keys(groups);
  const hidden = names.filter(name => groups[name][0].hidden);
  const correct = byKey(names, name => groups[name].filter(r => r.correct).length);
  const rates = byKey(names, name => correct[name] / groups[name].length);
  return { status, predictions, correct, rates, passed: names.every(name => rates[name] === 1),
    total: Object.values(correct).reduce((a, b) => a + b, 0),
    macro: mean(Object.values(rates)), hidden: mean(hidden.map(name => rates[name])) };
}

export function summarize(results) {
  assert.equal(results.length, repeats * arms.length, 'INCOMPLETE_MATRIX');
  const blocks = Array.from({ length: repeats }, (_, i) => i + 1);
  const armResults = byKey(arms, arm => {
    const trials = blocks.map(block => {
      const run = results.find(r => r.arm === arm && r.block === block);
      assert.ok(run, 'MISSING_PAIR');
      return run.score;
    });
    const rates = byKey(Object.keys(trials[0].rates), name => mean(trials.map(r => r.rates[name])));
    return { macro: mean(trials.map(t => t.macro)), hidden: mean(trials.map(t => t.hidden)),
      passed: trials.filter(t => t.passed).length, rates };
  });
  const effects = byKey(factors, f => {
    const pairs = arms.filter(a => !a.includes(f)).map(off => {
      const on = factors.filter(g => g === f || off.includes(g)).join('');
      const delta = metric => armResults[on][metric] - armResults[off][metric];
      return { off, on, macro: delta('macro'), hidden: delta('hidden') };
    });
    return { macro: mean(pairs.map(p => p.macro)), hidden: mean(pairs.map(p => p.hidden)), pairs };
  });
  return { armResults, effects };
}

if (import.meta.main) {
  const [directory, pin, receipt] = process.argv.slice(2);
  const { ticket, result } = verify(directory, pin);
  const records = importRecords(directory, ticket, receipt);
  const scores = records.map(r => grade(r.status === 'OK' ? r.content : null, result.rows));
  const results = ticket.jobs.map(({ id, arm, block }, i) => ({
    id, arm, block, status: records[i].status, tokens: records[i].tokens ?? null, score: scores[i],
  }));
  const statusCounts = byKey([...new Set(records.map(r => r.status))], s => records.filter(r => r.status === s).length);
  const valid = scores.filter(s => s.status === 'SCORED').length;
  const summary = summarize(results);
  const report = { pin, receipt, controls: result.controls, statusCounts, valid, results,
    ...summary, effects: valid ? summary.effects : null };
  save(join(directory, 'Scores.json'), report);
  console.log(JSON.stringify({ hash: hash(report), statusCounts, valid, effects: valid ? byKey(factors, f => report.effects[f].macro) : null,
    passed: scores.filter(s => s.passed).length }));
}
