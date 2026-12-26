import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { createApiHandler } from '../lib/mode.js';
import { autoConnectInstalled } from '../lib/startup-connect.js';
import { scanInstalledApps } from '../lib/scan-apps.js';
import { isConnectEnabled, setConnectFlag, readConnectMap, toggleConnect } from '../lib/connection.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttx-connect-'));
const file = path.join(tmp, 'workers.json');

// 1) Defaults: every adapter starts with its connection switch ON (backward compatible).
assert.equal(isConnectEnabled('marvis', file), true, 'default switch must be on');
let map = readConnectMap(file);
for (const id of Object.keys(map)) assert.equal(map[id], true, 'default on: ' + id);
assert.equal(isConnectEnabled('nope', file), false, 'unknown worker is not connectable');

// 2) Persisted off, survives a re-read from disk, other workers untouched.
const row = setConnectFlag('doubao', false, file);
assert.equal(row.connect, false);
assert.equal(isConnectEnabled('doubao', file), false, 'doubao switch off persisted');
assert.equal(isConnectEnabled('marvis', file), true, 'marvis unaffected');
const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.equal(disk.doubao.connect, false, 'workers.json stores connect=false');
assert.equal(setConnectFlag('nope', true, file), null, 'unknown worker is not writable');

// 3) Boot auto-connect skips a worker whose switch is off and never launches it.
let launched = [];
const boot = await autoConnectInstalled({
  scan: [
    { id: 'marvis', installed: true, connectEnabled: true },
    { id: 'doubao', installed: true, connectEnabled: false },
    { id: 'chatbox', installed: true, connectEnabled: true, enabled: false },
  ],
  getStatus: async () => ({ ok: true, reachable: false }),
  launch: async (id) => { launched.push(id); return { launched: true }; },
});
assert.deepEqual(launched, ['marvis'], 'only the switched-on worker is launched');
const doubaoRow = boot.find((r) => r.worker === 'doubao');
assert.equal(doubaoRow.action, 'skipped');
assert.equal(doubaoRow.reason, 'connect-switch-off');

// 4) Scan exposes the switch so the panel can render it.
const scan = scanInstalledApps();
assert.equal(typeof scan[0].connectEnabled, 'boolean', 'scan carries connectEnabled');

// 5) Real toggle off on a free port: persists false, kills nothing, reports disconnected.
const freePort = await new Promise((resolve) => {
  const srv = net.createServer();
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
setConnectFlag('marvis', true, file);
const workers = JSON.parse(fs.readFileSync(file, 'utf8'));
workers.marvis.port = freePort;
fs.writeFileSync(file, JSON.stringify(workers, null, 2), 'utf8');
const off = await toggleConnect('marvis', false, { file });
assert.equal(off.ok, true, 'toggle off ok: ' + JSON.stringify(off));
assert.equal(off.connectEnabled, false);
assert.deepEqual(off.killedPids, [], 'nothing listening on the free port');
assert.equal(isConnectEnabled('marvis', file), false, 'switch off persisted');
const unknownToggle = await toggleConnect('nope', true, { file });
assert.equal(unknownToggle.ok, false);

// 6) HTTP API: GET map, POST flip (persists through the same code path), plus guards.
const handler = createApiHandler({
  getEnabled: () => true,
  setEnabled: async (n) => ({ enabled: n }),
  getPool: async () => ({}),
  getQuota: async () => ({}),
  getScan: () => [],
  getConnect: () => readConnectMap(file),
  setConnect: async (worker, enabled) => toggleConnect(worker, enabled, { file }),
  onAction: async () => ({ ok: true }),
});
function mockReq(method, url, body, headers = {}) {
  return { method, url, headers, on: (ev, cb) => { if (ev === 'data' && body) setTimeout(() => cb(body), 0); if (ev === 'end') setTimeout(cb, 0); }, destroy: () => {} };
}
async function call(method, url, body, headers) {
  let out = null;
  const res = { statusCode: 0, setHeader: () => {}, end: (p) => { out = { status: res.statusCode, body: p }; } };
  await handler(mockReq(method, url, body, headers), res);
  return out;
}
const origin = { 'content-type': 'application/json', origin: 'http://127.0.0.1:57337', host: '127.0.0.1:57337' };
const getRes = await call('GET', '/connect');
const getJson = JSON.parse(getRes.body);
assert.equal(getRes.status, 200);
assert.equal(getJson.value.marvis, false, 'GET reflects persisted switch state');
const postRes = await call('POST', '/connect', JSON.stringify({ worker: 'chatbox', enabled: false }), origin);
const postJson = JSON.parse(postRes.body);
assert.equal(postRes.status, 200, postRes.body);
assert.equal(postJson.value.connectEnabled, false);
assert.equal(isConnectEnabled('chatbox', file), false, 'POST persists the switch');
const reopen = await call('GET', '/connect');
assert.equal(JSON.parse(reopen.body).value.chatbox, false, 'state is durable across calls');
const badBody = await call('POST', '/connect', JSON.stringify({ worker: 'chatbox' }), origin);
assert.equal(badBody.status, 400, 'missing enabled must be 400');
const badWorker = await call('POST', '/connect', JSON.stringify({ worker: '', enabled: true }), origin);
assert.equal(badWorker.status, 400, 'missing worker must be 400');
const cross = await call('POST', '/connect', JSON.stringify({ worker: 'marvis', enabled: true }), { 'content-type': 'application/json', origin: 'http://evil.example', host: '127.0.0.1:57337' });
assert.equal(cross.status, 403, 'cross origin must be 403');
const wrongType = await call('POST', '/connect', JSON.stringify({ worker: 'marvis', enabled: true }), { 'content-type': 'text/plain', origin: 'http://127.0.0.1:57337', host: '127.0.0.1:57337' });
assert.equal(wrongType.status, 415, 'non-json content type must be 415');
const unknownApi = await call('POST', '/connect', JSON.stringify({ worker: 'ghost', enabled: true }), origin);
assert.equal(JSON.parse(unknownApi.body).value.ok, false, 'unknown worker reported not ok');


// 7) Real disconnect: a listener we spawn ourselves must actually die.
import { spawn } from 'node:child_process';
const listenPort = await new Promise((resolve) => {
  const srv = net.createServer();
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const child = spawn(process.execPath, ['-e', `require('node:net').createServer().listen(${listenPort}, '127.0.0.1'); setTimeout(() => {}, 1e9);`], { stdio: 'ignore', windowsHide: true });
const waitListen = async (ms) => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const ok = await new Promise((resolve) => {
      const s = net.connect(listenPort, '127.0.0.1');
      s.once('connect', () => { s.destroy(); resolve(true); });
      s.once('error', () => resolve(false));
    });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};
assert.equal(await waitListen(5000), true, 'test listener came up on ' + listenPort);
const workers2 = JSON.parse(fs.readFileSync(file, 'utf8'));
workers2.marvis = { ...(workers2.marvis || {}), connect: true, port: listenPort };
fs.writeFileSync(file, JSON.stringify(workers2, null, 2), 'utf8');
const killed = await toggleConnect('marvis', false, { file });
assert.equal(killed.ok, true, JSON.stringify(killed));
assert.ok(killed.killedPids.includes(child.pid), 'listener pid must be killed: ' + JSON.stringify(killed.killedPids) + ' vs ' + child.pid);
assert.equal(isConnectEnabled('marvis', file), false);
const gone = await new Promise((resolve) => {
  const deadline = Date.now() + 5000;
  const check = () => {
    const s = net.connect(listenPort, '127.0.0.1');
    s.once('connect', () => { s.destroy(); if (Date.now() > deadline) resolve(false); else setTimeout(check, 100); });
    s.once('error', () => resolve(true));
  };
  check();
});
assert.equal(gone, true, 'port ' + listenPort + ' must be closed after the switch went off');
try { child.kill(); } catch {}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('connect-switch: all assertions passed');