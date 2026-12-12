import assert from 'node:assert/strict';
import test from 'node:test';
import { bindNative } from './WorkPanelClient.mjs';

const receipt = { runId: 'run', groupId: 'group', rootMessageId: 'message', agentId: 'agent',
  status: 'completed', createdAt: 1, error: null };
const native = { id: 'run', groupId: 'group', rootMessageId: 'message', agentMemberId: 'agent', status: 'completed',
  createdAt: 2, startedAt: 3, completedAt: 10, errorMessage: null };

test('native TaskRun proof does not confuse queue delay with execution time or make up usage', () => {
  const timing = bindNative(receipt, native);
  assert.deepEqual(timing, { runCreatedAtMs: 2, executionStartedAtMs: 3, executionEndedAtMs: 10,
    queueMs: 1, executionMs: 7, usage: null });
});
test('wrong-group/wrong-agent or missing/inverted timing fails closed', () => {
  for (const change of [{ groupId: 'other' }, { agentMemberId: 'other' }, { rootMessageId: 'other' },
    { status: 'failed' }, { startedAt: null }, { completedAt: 2 }]) {
    assert.throws(() => bindNative(receipt, { ...native, ...change }));
  }
});
