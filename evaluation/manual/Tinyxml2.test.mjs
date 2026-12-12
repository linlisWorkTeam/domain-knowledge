import assert from 'node:assert/strict';
import test from 'node:test';
import { main } from './Tinyxml2.mjs';
import { blindScore } from './Tinyxml2Pair.mjs';
import { fileBytes } from './Tinyxml2Inputs.mjs';

test('no arguments are help, unsupported source and implicit or conflicting modes fail before any work', async () => {
  assert.match(await main([]), /explicitly opts in/);
  await assert.rejects(main(['--tinyxml2', '.']), /EXPLICIT_SINGLE_MODE_REQUIRED/);
  await assert.rejects(main(['--doctor','--native-run']), /EXPLICIT_SINGLE_MODE_REQUIRED/);
  assert.throws(() => fileBytes('.', '../unexpected'), /SOURCE_OUT_OF_SCOPE/);
});

test('blind scorer does not award malformed answers or unsubstantiated citations', () => {
  const oracle = { rows: [{ ok: false, value: true }], locators: [[599,609],[624,641]] };
  const good = { results: [{ ok: false, value: true }], sources: [
    { path:'tinyxml2.cpp', start:599, end:611 }, { path:'tinyxml2.cpp', start:624, end:646 },
  ] };
  assert.equal(blindScore(good,oracle).correct,true);
  assert.equal(blindScore({ ...good, sources: [...good.sources].reverse() },oracle).correct,true);
  const both = { path:'tinyxml2.cpp', start:599, end:646 };
  for (const sources of [[both], [both, { ...both }], [both, good.sources[1]], [good.sources[0], good.sources[0]]]) {
    assert.equal(blindScore({ ...good, sources },oracle).correct,false);
  }
  assert.equal(blindScore({ ...good, results: { 0: good.results[0], length: 1 } },oracle).correct,false);
  assert.equal(blindScore({ ...good,sources:{} },oracle).correct,false);
  assert.equal(blindScore({ ...good,results:[{ok:false,value:false}] },oracle).correct,false);
  assert.equal(blindScore(null,oracle).correct,false);
});
