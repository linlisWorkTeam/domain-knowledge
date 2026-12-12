/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：对导出的知识正文与 provenance 独立出具分项报告，不影响发布。
 */
import { commit, digest, read, render, snapshot } from '../Baseline.mjs';

function trace(ref) {
  const { path, lines, symbol } = ref;
  if (typeof path !== 'string' || !/^[\p{L}\p{N}_./-]+$/u.test(path) || path.split('/').some(s => !s || s === '.' || s === '..')) return 'INVALID_PATH';
  const found = /^L?([1-9]\d*)(?:-L?([1-9]\d*))?$/.exec(lines ?? '');
  if (!found) return 'INVALID_RANGE';
  const first = Number(found[1]), last = Number(found[2] ?? first);
  let content;
  try { content = snapshot(path); } catch { return 'UNREADABLE_BLOB'; }
  const rows = content.replace(/\n$/, '').split('\n');
  if (!content || last < first || last > rows.length) return 'INVALID_RANGE';
  if (!/^[a-zA-Z_]\w*$/.test(symbol ?? '')) return 'UNVERIFIED';
  return rows.slice(first - 1, last).some(row => row.split(/\W+/).includes(symbol)) ? 'PASS' : 'ANCHOR_NOT_FOUND';
}

export function inspect({ body, provenance = [] }) {
  if (typeof body !== 'string' || !Array.isArray(provenance)) throw Error('INVALID_EXPORT');
  const { html, headings } = render(body);
  const needed = ['适用场景', '边界', '验证'];
  const blocks = needed.map(name => ({ name, present: headings.some(h => h.level === 2 && h.text === name) }));
  const facts = {
    H1_DOM: render('# x').html.slice(1, 3),
    H6_DOM: render('###### x').html.slice(1, 3),
    FENCE_TOC_COUNT: String(render('```\n# x\n```').headings.length),
  };
  // Only visible, canonical list items are assertions. A code sample is not a claim.
  const claims = Object.entries(facts).map(([key, expected]) => {
    const stated = [...html.matchAll(new RegExp('<li>' + key + ': ([^<]+)</li>', 'g'))].map(m => m[1]);
    const status = !stated.length ? 'UNVERIFIED' : stated.every(x => x === expected) ? 'PASS' : 'FAIL';
    return { key, expected, stated, status };
  });
  const refs = provenance.map(ref => ({ path: ref.path, lines: ref.lines, symbol: ref.symbol,
    freshness: !ref.commit ? 'UNVERIFIED' : ref.commit === commit ? 'PASS' : 'FAIL',
    anchorAtBaseline: trace(ref) }));
  const command = 'node --test tests/unit/KnowledgeMarkdown.test.ts';
  return {
    commit, bodyDigest: digest(body), references: refs, referenceStatus: !refs.length ? 'UNVERIFIED'
      : refs.some(r => r.freshness === 'FAIL' || !['PASS', 'UNVERIFIED'].includes(r.anchorAtBaseline)) ? 'FAIL'
      : refs.every(r => r.freshness === 'PASS' && r.anchorAtBaseline === 'PASS') ? 'PASS' : 'UNVERIFIED',
    render: { nonempty: !!html.trim(), headings: headings.length, sections: blocks,
      longParagraphs: body.split(/\n\s*\n/).filter(p => p.length > 400).length },
    coverage: { stated: claims.filter(c => c.stated.length).length, expected: claims.length },
    claims, otherProse: 'UNVERIFIED',
    reproduction: { command, visible: html.includes('<code>' + command + '</code>'),
      testFileInSnapshot: !!snapshot('tests/unit/KnowledgeMarkdown.test.ts'), executedByEvaluator: false },
  };
}

if (import.meta.main) console.log(JSON.stringify(inspect(process.argv[2] ? read(process.argv[2]) : read(new URL('../Sample.json', import.meta.url))), null, 2));
