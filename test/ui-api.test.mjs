import { createApiHandler } from '../lib/mode.js';
import { scanInstalledApps } from '../lib/scan-apps.js';
const handler = createApiHandler({
  getEnabled: () => true, setEnabled: async (n) => ({ enabled: n }),
  getPool: async () => ({ marvis: { health: { reachable: true } } }),
  getQuota: async () => ({ marvis: { daily: 'x' } }),
  getScan: () => scanInstalledApps(),
  onAction: async (body) => ({ ok: true, echo: body.type + ':' + body.worker }),
  getAutoClaim: () => ({ enabled: true, time: '08:00', lastRunDate: null }),
  setAutoClaim: async (patch) => ({ enabled: patch.enabled !== false, time: patch.time || '08:00', lastRunDate: null }),
  getWatchdog: () => ({ enabled: false, stuckMs: 900000, lastRecovery: null }),
  setWatchdog: async (patch) => ({ enabled: patch.enabled === true, stuckMs: patch.stuckMs || 900000, lastRecovery: null }),
  getStartup: () => ({ running: false, lastRunAt: null, results: [] }),
});
function mockReq(method, url, body, headers = {}) { return { method, url, headers, on: (ev, cb) => { if (ev === 'data' && body) setTimeout(() => cb(body), 0); if (ev === 'end') setTimeout(cb, 0); }, destroy: () => {} }; }
async function call(method, url, body, headers) { let out = null; const res = { statusCode: 0, setHeader: () => {}, end: (p) => { out = { status: res.statusCode, body: p }; } }; await handler(mockReq(method, url, body, headers), res); return out; }
const scan = await call('GET', '/scan');
const parsed = JSON.parse(scan.body);
console.log('SCAN', scan.status, parsed.ok, parsed.value.length, parsed.value.filter((x) => x.installed).length);
const act = await call('POST', '/action', JSON.stringify({ type: 'checkin', worker: 'workbuddy' }), { 'content-type': 'application/json', origin: 'http://127.0.0.1:57337', host: '127.0.0.1:57337' });
console.log('ACTION', act.status, act.body);
const bad = await call('POST', '/action', JSON.stringify({ type: 'connect', worker: 'marvis' }), { 'content-type': 'application/json', origin: 'http://evil.example', host: '127.0.0.1:57337' });
console.log('CROSS', bad.status, bad.body);
const pool = await call('GET', '/pool');
console.log('POOL', pool.status, pool.body.slice(0, 80));
const acGet = await call('GET', '/autoclaim');
console.log('AUTOCLAIM_GET', acGet.status, acGet.body);
const acPost = await call('POST', '/autoclaim', JSON.stringify({ enabled: true, time: '07:30' }), { 'content-type': 'application/json', origin: 'http://127.0.0.1:57337', host: '127.0.0.1:57337' });
console.log('AUTOCLAIM_POST', acPost.status, acPost.body);
const acBad = await call('POST', '/autoclaim', JSON.stringify({ time: '25:99' }), { 'content-type': 'application/json', origin: 'http://127.0.0.1:57337', host: '127.0.0.1:57337' });
console.log('AUTOCLAIM_BAD', acBad.status, acBad.body);
if (acBad.status !== 400) throw new Error('autoclaim invalid time should be 400');

const wdGet = await call('GET', '/watchdog');
const wdParsed = JSON.parse(wdGet.body);
if (wdGet.status !== 200 || wdParsed.value.enabled !== false) throw new Error('watchdog default must be off');
const wdPost = await call('POST', '/watchdog', JSON.stringify({ enabled: true, stuckMs: 120000 }), { 'content-type': 'application/json', origin: 'http://127.0.0.1:57337', host: '127.0.0.1:57337' });
if (wdPost.status !== 200 || JSON.parse(wdPost.body).value.enabled !== true) throw new Error('watchdog enable failed');
const wdBad = await call('POST', '/watchdog', JSON.stringify({ stuckMs: 1000 }), { 'content-type': 'application/json', origin: 'http://127.0.0.1:57337', host: '127.0.0.1:57337' });
if (wdBad.status !== 400) throw new Error('watchdog invalid stuckMs should be 400');
const stGet = await call('GET', '/startup');
console.log('WATCHDOG', wdGet.status, wdParsed.value.enabled, wdPost.status, wdBad.status, 'STARTUP', stGet.status);
