/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：复用环回夹具的 HTTP 客户端和原生 TaskRun 对账规则。
 */
import assert from 'node:assert/strict';

const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;
export function bindNative(receipt, native) {
  for (const [key, expected] of Object.entries({
    id: receipt.runId, groupId: receipt.groupId, rootMessageId: receipt.rootMessageId,
    agentMemberId: receipt.agentId, status: receipt.status, errorMessage: receipt.error,
  })) assert.equal(native[key], expected, 'NATIVE_MISMATCH: ' + key);
  const { createdAt, startedAt, completedAt } = native;
  assert.ok([receipt.createdAt, createdAt, startedAt, completedAt].every(Number.isSafeInteger)
    && receipt.createdAt <= createdAt && createdAt <= startedAt && startedAt <= completedAt, 'NATIVE_TIME_INVALID');
  return { runCreatedAtMs: createdAt, executionStartedAtMs: startedAt, executionEndedAtMs: completedAt,
    queueMs: startedAt - createdAt, executionMs: completedAt - startedAt, usage: null };
}

export function createClient(port) {
  assert.ok(Number.isSafeInteger(port) && port >= 1024 && port <= 65535, 'LOOPBACK_PORT_REQUIRED');
  return async function request(path, { token, data, method, status = 200 } = {}) {
    const response = await fetch('http://127.0.0.1:' + port + '/' + path, {
      method: method ?? (data ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: data ? JSON.stringify(data) : undefined, redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    assert.equal(response.status, status, '[Lab] ' + path);
    return status === 200 ? response.json() : undefined;
  };
}

export function checkReceipt(receipt, expected) {
  for (const [key, value] of Object.entries(expected)) assert.equal(receipt[key], value, 'BRIDGE_MISMATCH: ' + key);
  assert.ok(uuid.test(receipt.botId));
}
