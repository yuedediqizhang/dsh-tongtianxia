import assert from 'node:assert/strict';
import { dispatchWithGate, runReviewRounds } from '../lib/orchestration.js';
import { createGate, beginReviewRound } from '../lib/dispatch-gate.js';

const gate = createGate({ id: 't', level: 2, firstDispatch: true });
const begun = beginReviewRound(gate, ['a', 'b']);
let calls = 0;
const blocked = await dispatchWithGate({ gate: begun.gate, taskId: 't', worker: 'a', adapter: {}, brief: 'brief', send: async () => { calls++; return { ok: true, sent: true }; } });
assert.equal(blocked.blocked, true);
assert.equal(calls, 0);
const auto = await runReviewRounds({ gate, task: 'task', plan: { classification: { level: 2 }, brief: 'brief' }, workers: ['a', 'b'], sendReview: async (worker, request, round) => ({ worker, verdict: round === 1 && worker === 'b' ? 'REJECT' : 'APPROVE', reply: request }) });
assert.equal(auto.passed, true);
let sent = 0;
const allowed = await dispatchWithGate({ gate: auto.gate, taskId: 't', worker: 'a', adapter: {}, brief: 'brief', send: async () => { sent++; return { ok: true, sent: true, responseId: 'r' }; } });
assert.equal(allowed.dispatched, true);
assert.equal(sent, 1);
console.log('dispatch-gate.host-flow: all assertions passed');