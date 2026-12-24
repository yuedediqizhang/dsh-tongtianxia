import { ADAPTERS } from '../lib/adapters/index.js';
import { ask } from '../lib/bridge-core.js';
import { PROBES, scoreProbe, recordProbe } from '../lib/capability.js';
import { readWorkers } from '../lib/adapters/index.js';
import { recordUsage } from '../lib/quota.js';
const workers = readWorkers();
const ports = { marvis: 9333, workbuddy: 9440, chatbox: 9450, doubao: 9451, autoclaw: 9452, trae: 9453, raccoon: 9454 };
const caps = (process.argv[2] || 'image-gen').split(',');
const only = process.argv[3] ? process.argv[3].split(',') : null;
const jobs = Object.entries(ADAPTERS).filter(([id]) => workers[id]?.enabled !== false && (!only || only.includes(id))).map(async ([id, adapter]) => {
  const out = [];
  for (const cap of caps) {
    try {
      const r = await ask(adapter, ports[id], PROBES[cap].prompt, { waitMs: 150000, pollMs: 1000, stablePolls: 3 });
      const scored = scoreProbe(cap, r.reply || '');
      if (r.ok) recordProbe(id, cap, scored);
      try { recordUsage(id, { via: 'probe', capability: cap, waitedMs: r.waitedMs }); } catch {}
      out.push({ worker: id, cap, ok: r.ok, timedOut: r.timedOut, success: scored.success, waitedMs: r.waitedMs, replyHead: String(r.reply || '').slice(0, 200).replace(/\s+/g, ' ') });
    } catch (e) { out.push({ worker: id, cap, ok: false, error: String(e.message || e).slice(0, 200) }); }
  }
  return out;
});
const results = (await Promise.all(jobs)).flat();
console.log(JSON.stringify(results, null, 2));