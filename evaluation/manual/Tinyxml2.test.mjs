import assert from 'node:assert/strict';
import test from 'node:test';
import { main } from './Tinyxml2.mjs';
import { blindScore } from './Tinyxml2Pair.mjs';
import { fileBytes } from './Tinyxml2Inputs.mjs';
import { runArm } from './Tinyxml2Go.mjs';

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

test('Go keeps both initial requests identical and includes follow-up usage only after lookup', async () => {
  const payloads = [];
  const call = async (stage, payload) => {
    payloads.push(payload);
    const message = stage.endsWith('1') ? { tool_calls: [{ id: 'read', function: { name: 'lookup_knowledge', arguments: '{}' } }] }
      : { content: '{"results":[]}' };
    return { message, usage: { inputTokens: 16000, outputTokens: 30 } };
  };
  const a = await runArm('A', 'question', null, call);
  const b = await runArm('B', 'question', 'indexed card', call);
  assert.deepEqual(payloads[0], payloads[2]);
  assert.equal(payloads[0].messages.length, 1);
  assert.equal(payloads[1].messages.at(-1).content, 'No matching knowledge available.');
  assert.equal(payloads[3].messages.at(-1).content, 'indexed card');
  assert.equal(a.proof.knowledgeOpened, false);
  assert.equal(b.proof.knowledgeOpened, true);
  assert.equal(b.proof.tokens, 32060);
  assert.equal(b.proof.withinTokenBudget, false);
  assert.equal(b.proof.cachedInputTokens, null);
  await assert.rejects(runArm('A','question','leaked',call), /GO_ARM_INVALID/);
});

test('Go records a skipped lookup and missing usage without giving B the card', async () => {
  const result = await runArm('B', 'question', 'private card', async (_, payload) => {
    assert.ok(!JSON.stringify(payload).includes('private card'));
    return { message: { content: 'invalid' }, usage: null };
  });
  assert.equal(result.proof.knowledgeOpened, false);
  assert.equal(result.proof.withinTokenBudget, null);
  assert.equal(result.proof.tokens, null);
  assert.equal(result.proof.errorCategory, 'ANSWER_FORMAT_INVALID');
  assert.equal(result.answer, null);
});
