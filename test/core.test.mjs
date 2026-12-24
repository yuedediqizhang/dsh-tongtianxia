import assert from 'node:assert/strict';
import { pickWorker, classifyTask } from '../lib/dispatch.js';
import { expiryDaysOf, buildQuotaView } from '../lib/quota.js';

assert.equal(expiryDaysOf('每日重置'), 0);
assert.equal(expiryDaysOf('30 天可累积'), 30);
assert.equal(expiryDaysOf('月底清零') >= 0, true);
const qv = buildQuotaView();
assert.equal(qv.marvis.expiryDays, 0);
assert.equal(qv.workbuddy.expiryDays >= 0, true);

const pool = {
  a: { id: 'a', name: 'A', enabled: true, capabilities: ['code'], health: { reachable: true, busy: false } },
  b: { id: 'b', name: 'B', enabled: true, capabilities: ['code'], health: { reachable: true, busy: false } },
  c: { id: 'c', name: 'C', enabled: true, capabilities: ['code'], health: { reachable: true, busy: true } },
};
// expiry-first: a expires in 0 days, b in 5 -> a wins
let r = pickWorker(pool, '写代码', { a: { expiryDays: 0 }, b: { expiryDays: 5 } });
assert.equal(r.worker, 'a');
// reverse expiry -> b wins
r = pickWorker(pool, '写代码', { a: { expiryDays: 5 }, b: { expiryDays: 0 } });
assert.equal(r.worker, 'b');
// same expiry: matrix-measured success breaks tie
const matrix = { workers: { b: { scores: { code: { success: 2, failure: 0 } } } } };
r = pickWorker(pool, '写代码', { a: { expiryDays: 0 }, b: { expiryDays: 0 } }, { workers: {} });
assert.equal(r.worker, 'a');
r = pickWorker(pool, '写代码', { a: { expiryDays: 0 }, b: { expiryDays: 0 } }, matrix);
assert.equal(r.worker, 'b');
// busy excluded: only a and b idle; c busy never chosen
r = pickWorker({ c: pool.c }, '写代码', {}, null);
assert.equal(r.worker, null);
// classification still works
assert.equal(classifyTask('删除所有旧文件').level, 3);
assert.equal(classifyTask('调研 ASR 方案').level, 2);
assert.equal(classifyTask('把这段英文翻译成中文').level, 1);
console.log('core.test: all assertions passed');

// Cost policy: free workers beat paid workers regardless of expiry.
const paidPool = {
  free: { id: 'free', name: 'Free', enabled: true, costTier: 0, capabilities: ['code'], health: { reachable: true, busy: false } },
  paid: { id: 'paid', name: 'Paid', enabled: true, costTier: 2, capabilities: ['code'], health: { reachable: true, busy: false } },
};
r = pickWorker(paidPool, '写代码', { free: { expiryDays: 30 }, paid: { expiryDays: 0 } });
assert.equal(r.worker, 'free', 'free tier wins before expiry');
r = pickWorker({ paid: paidPool.paid }, '写代码', {}, null, {});
assert.equal(r.worker, 'paid', 'paid fallback is automatic when no free worker is idle');
assert.equal(r.paidFallback, true);
console.log('core.cost-policy: all assertions passed');