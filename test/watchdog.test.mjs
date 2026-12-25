import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_WATCHDOG, readWatchdog, writeWatchdog, normalizeWatchdogPatch, shouldRecover } from '../lib/watchdog.js';
import { autoConnectInstalled } from '../lib/startup-connect.js';

// watchdog defaults: OFF
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttx-wd-'));
const file = path.join(dir, 'watchdog.json');
const def = readWatchdog(file);
assert.equal(def.enabled, false, 'watchdog default off');
assert.equal(def.stuckMs, 900000);
const saved = writeWatchdog(file, { enabled: true, stuckMs: 120000 });
assert.equal(saved.enabled, true);
assert.equal(readWatchdog(file).stuckMs, 120000);
assert.equal(normalizeWatchdogPatch({ enabled: false }).enabled, false);
assert.throws(() => normalizeWatchdogPatch({ stuckMs: 1000 }), /stuckMs/);
assert.equal(shouldRecover(0, 899999, 900000), false);
assert.equal(shouldRecover(0, 900000, 900000), true);
assert.equal(shouldRecover(undefined, 1e12, 1), false);

// startup connect: installed only, skip reachable, launch missing, record failure
const calls = [];
const scan = [
  { id: 'marvis', installed: true, enabled: true },
  { id: 'chatbox', installed: true, enabled: true },
  { id: 'doubao', installed: true, enabled: true },
  { id: 'ghost', installed: false, enabled: true },
  { id: 'off', installed: true, enabled: false },
];
const run = await autoConnectInstalled({
  scan,
  getStatus: async (id) => { calls.push('status:' + id); return { ok: true, reachable: id === 'marvis' }; },
  launch: async (id) => { calls.push('launch:' + id); if (id === 'doubao') throw new Error('no exe'); return { method: 'spawn' }; },
});
assert.deepEqual(calls, ['status:marvis', 'status:chatbox', 'launch:chatbox', 'status:doubao', 'launch:doubao']);
assert.equal(run.find((x) => x.worker === 'marvis').action, 'connected');
assert.equal(run.find((x) => x.worker === 'chatbox').launched, true);
assert.equal(run.find((x) => x.worker === 'doubao').action, 'failed');
assert.equal(run.some((x) => x.worker === 'ghost'), false);
assert.equal(run.find((x) => x.worker === 'off').action, 'skipped');
console.log('watchdog.test: all assertions passed');