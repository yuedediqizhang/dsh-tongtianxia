import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readQueue, writeQueue, enqueue, removeTask, rankQueue } from '../lib/task-queue.js';

let q = { items: [] };
q = enqueue(q, { id: 't-urgent', task: '调研 ASR 方案', priority: 0 });
q = enqueue(q, { id: 't-later', task: '把这段英文翻译成中文', priority: 0 });
q = enqueue(q, { id: 't-high', task: '修一个 JS bug', priority: 5 });
assert.throws(() => enqueue(q, { id: 't-urgent', task: 'dup' }), /duplicate/i);

const pool = {
  wb: { id: 'wb', name: 'WorkBuddy', enabled: true, costTier: 0, capabilities: ['web-search'], health: { reachable: true, busy: false } },
  ch: { id: 'ch', name: 'Chatbox', enabled: true, costTier: 0, capabilities: ['code', 'chat'], health: { reachable: true, busy: false } },
};
// WorkBuddy expires today (0), Chatbox in 5 days.
const quota = { wb: { expiryDays: 0 }, ch: { expiryDays: 5 } };
const ranked = rankQueue(q, pool, quota, { workers: {} });
assert.equal(ranked[0].id, 't-urgent', 'task routed to soonest-expiring worker comes first');
assert.equal(ranked[0].worker, 'wb');
assert.equal(ranked[0].urgencyDays, 0);

// When worker expiry is equal, priority decides.
const ranked2 = rankQueue(q, pool, { wb: { expiryDays: 0 }, ch: { expiryDays: 0 } }, { workers: {} });
assert.equal(ranked2[0].id, 't-high', 'priority wins on equal urgency');

const removed = removeTask(q, 't-urgent');
assert.equal(removed.items.some((x) => x.id === 't-urgent'), false);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttx-queue-'));
const file = path.join(dir, 'queue.json');
writeQueue(q, file);
assert.equal(readQueue(file).items.length, 3);
console.log('task-queue.test: all assertions passed');