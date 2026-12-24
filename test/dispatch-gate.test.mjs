import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGate, appendReviewRound, gateStatus, saveGate, authorizeDispatch, markDispatched, beginReviewRound } from '../lib/dispatch-gate.js';
import { dispatchWithGate, runReviewRounds } from '../lib/orchestration.js';

const t1 = createGate({ id: 't1', level: 1, firstDispatch: true });
assert.equal(gateStatus(t1).dispatchAllowed, true);
assert.equal(authorizeDispatch(t1, 't1').allowed, true);
assert.equal(authorizeDispatch(t1, 'wrong-id').allowed, false);
const t2 = createGate({ id: 't2', level: 2, firstDispatch: true });
assert.equal(gateStatus(t2).dispatchAllowed, false);
assert.equal(authorizeDispatch(t2, 't2').allowed, false);
const t3 = createGate({ id: 't3', level: 3, firstDispatch: false });
assert.equal(gateStatus(t3).dispatchAllowed, false);

const review1 = beginReviewRound(t2, ['worker-a', 'worker-b']);
assert.equal(review1.round.index, 1);
assert.throws(() => beginReviewRound(review1.gate, ['worker-a', 'worker-b']), /in flight/);
const result1 = appendReviewRound(review1.gate, { roundId: review1.round.id, reviewers: [
  { worker: 'worker-a', verdict: 'APPROVE', reply: 'ok' },
  { worker: 'worker-b', verdict: 'REJECT', reply: 'needs detail' },
] });
assert.equal(gateStatus(result1).dispatchAllowed, false);
assert.equal(gateStatus(result1).reviewRounds, 1);
const review2 = beginReviewRound(result1, ['worker-a', 'worker-b']);
assert.equal(review2.round.index, 2);
const result2 = appendReviewRound(review2.gate, { roundId: review2.round.id, reviewers: [
  { worker: 'worker-a', verdict: 'APPROVE', reply: 'ok after update' },
  { worker: 'worker-b', verdict: 'APPROVE', reply: 'ok' },
] });
assert.equal(gateStatus(result2).dispatchAllowed, true);
assert.equal(gateStatus(result2).reviewRounds, 2);
assert.equal(gateStatus(result2).approvals, 3);
assert.throws(() => appendReviewRound(result2, { roundId: 'late', reviewers: [] }), /already passed/);
assert.throws(() => appendReviewRound(result1, { roundId: 'wrong', reviewers: [] }), /no active round/);
assert.throws(() => appendReviewRound(result1, { roundId: review1.round.id, reviewers: [] }), /no active round/);
assert.throws(() => appendReviewRound(t2, { reviewers: [{ worker: 'a', verdict: 'APPROVE' }] }), /active round/);
assert.throws(() => appendReviewRound(review1.gate, { roundId: review1.round.id, reviewers: [{ worker: 'a', verdict: 'APPROVE' }, { worker: 'a', verdict: 'APPROVE' }] }), /two distinct reviewers/);
assert.throws(() => appendReviewRound(review1.gate, { roundId: review1.round.id, reviewers: [{ worker: 'a', verdict: 'MAYBE' }, { worker: 'b', verdict: 'APPROVE' }] }), /APPROVE or REJECT/);
assert.equal(authorizeDispatch(result2, 't2').allowed, true);
const dispatched = markDispatched(result2, 'worker-z', { responseId: 'r1' });
assert.equal(dispatched.status, 'dispatched');
assert.equal(gateStatus(dispatched).dispatchAllowed, true);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttx-gate-'));
const file = path.join(dir, 'gate.json');
saveGate(file, result2);
assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), result2);
console.log('dispatch-gate.test: all assertions passed');
let sendCalls = 0;
const denied = await dispatchWithGate({ gate: t2, taskId: 't2', worker: 'w', adapter: {}, port: 1, brief: 'x', waitMs: 10, send: async () => { sendCalls += 1; return { ok: true, sent: true }; } });
assert.equal(denied.blocked, true);
assert.equal(sendCalls, 0, 'unreviewed gate must not call the worker');

const reviewGate = createGate({ id: 'rounds-integration', level: 2, firstDispatch: true });
const reviewRun = await runReviewRounds({ gate: reviewGate, task: 'test task', plan: { classification: { level: 2 }, brief: 'review brief' }, workers: ['a', 'b'], maxRounds: 2, sendReview: async (worker, request, round) => ({ worker, verdict: round === 1 && worker === 'b' ? 'REJECT' : 'APPROVE', reply: request.includes('review brief') ? 'ok' : 'missing brief' }) });
assert.equal(reviewRun.gate.status, 'passed');
assert.equal(reviewRun.gate.rounds.length, 2);
assert.equal(reviewRun.gate.rounds.every(r => r.reviewers.length === 2), true);
console.log('dispatch-gate.integration: all assertions passed');
const aborted = beginReviewRound(createGate({ id: 'abort', level: 3 }), ['a', 'b']).gate;
assert.equal(gateStatus(aborted).dispatchAllowed, false);

// Crash recovery: an in-flight round left by a killed review process can be resumed.
const crashed = createGate({ id: 'crash-resume', level: 2, firstDispatch: true });
const begunBeforeCrash = beginReviewRound(crashed, ['a', 'b']);
const resumed = await runReviewRounds({
  gate: begunBeforeCrash.gate, task: 't', plan: { classification: { level: 2 }, brief: 'b' }, workers: ['a', 'b'],
  sendReview: async (worker, request, round) => ({ worker, verdict: 'APPROVE', reply: 'ok r' + round }),
});
assert.equal(resumed.gate.rounds[0].id, begunBeforeCrash.round.id, 'resume reuses the orphaned round id');
assert.equal(resumed.passed, true);
assert.equal(resumed.gate.rounds.length, 2);
console.log('dispatch-gate.crash-recovery: all assertions passed');