import assert from 'node:assert/strict';
import { detectStall, pickFallback, buildRedispatch } from '../lib/failover.js';
import { dispatchWithFailover } from '../lib/orchestration.js';
import { chooseRetryWorker } from '../lib/failover.js';

assert.equal(detectStall({ ok: true, sent: true, timedOut: false, waitedMs: 1000 }).stalled, false);
assert.equal(detectStall({ ok: true, sent: true, timedOut: true, reply: null }).stalled, true);
assert.equal(detectStall({ ok: true, sent: true, timedOut: true, reply: 'partial' }).partial, true);
assert.equal(detectStall({ ok: false, error: 'boom' }).stalled, true);

const pool = {
  a: { id: 'a', enabled: true, capabilities: ['code'], health: { reachable: true, busy: true } },
  b: { id: 'b', enabled: true, capabilities: ['code'], health: { reachable: true, busy: false } },
};
assert.equal(pickFallback({ alternates: ['b'] }, 'a', pool).worker, 'b');
assert.match(buildRedispatch({ brief: 'B', failedWorker: 'a', stall: { reason: 'timeout' } }), /Previous worker a stalled/);

const plan = { routing: { worker: 'a', alternates: ['b'] } };
const adapters = { a: {}, b: {} };
const calls = [];
const firstStall = await dispatchWithFailover({
  taskId: 'f1', plan, pool, adapters, brief: 'original', waitMs: 50, maxAttempts: 2,
  send: async (worker) => { calls.push(worker); return worker === 'a' ? { ok: true, sent: true, timedOut: true, reply: null } : { ok: true, sent: true, timedOut: false, reply: 'done', waitedMs: 10 }; },
});
assert.deepEqual(calls, ['a', 'b']);
assert.equal(firstStall.ok, true);
assert.equal(firstStall.worker, 'b');
assert.equal(firstStall.failures.length, 1);
assert.match(firstStall.result.reply, /done/);

const bothFail = await dispatchWithFailover({
  taskId: 'f2', plan, pool, adapters, brief: 'original', waitMs: 50, maxAttempts: 2,
  send: async (worker) => ({ ok: true, sent: true, timedOut: true, reply: null, worker }),
});
assert.equal(bothFail.ok, false);
assert.equal(bothFail.blocked, true);
assert.equal(bothFail.failures.length, 2);

const partial = await dispatchWithFailover({
  taskId: 'f3', plan, pool, adapters, brief: 'original', waitMs: 50, maxAttempts: 2,
  send: async () => ({ ok: true, sent: true, timedOut: true, reply: 'still writing' }),
});
assert.equal(partial.ok, true, 'partial reply is not a reason to switch workers');
assert.equal(partial.partial, true);

console.log('failover.test: all assertions passed');

// Retry routing: exclude the failed worker, prefer remaining free/capable idle workers.
const retryPool = {
  a: { id: 'a', name: 'A', enabled: true, costTier: 0, capabilities: ['code'], health: { reachable: true, busy: false } },
  b: { id: 'b', name: 'B', enabled: true, costTier: 0, capabilities: ['code'], health: { reachable: true, busy: false } },
  c: { id: 'c', name: 'C', enabled: true, costTier: 2, capabilities: ['code'], health: { reachable: true, busy: false } },
};
let rr = chooseRetryWorker(retryPool, '写代码', 'a', {}, null);
assert.equal(rr.worker, 'b', 'failed worker a is excluded');
rr = chooseRetryWorker(retryPool, '写代码', 'a', {}, null, ['b']);
assert.equal(rr.worker, 'c', 'explicit exclude is honored and paid worker is a valid fallback');
rr = chooseRetryWorker({ b: { ...retryPool.b, health: { reachable: true, busy: true } } }, '写代码', 'a', {}, null);
assert.equal(rr.worker, null, 'busy alternate is not chosen');
console.log('failover.retry-worker: all assertions passed');