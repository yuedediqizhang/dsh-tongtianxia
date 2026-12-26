/**
 * Per-worker persistent connection switch (一统天下).
 *
 * Every adapter owns one boolean in workers.json: `connect`.
 *   connect: true  -> the worker may be connected (launch its client with a CDP
 *                     port at boot, on panel toggle, or via ttx_launch).
 *   connect: false -> the worker is never connected: boot auto-connect skips it,
 *                     the watchdog ignores it, ttx_* refuses it, and turning it
 *                     off disconnects it right away (kills the process that owns
 *                     its CDP port).
 * Missing field means true, so existing workers.json files keep working.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getAdapter, readWorkers, writeWorkers } from './adapters/index.js';
import { launchApp, status as bridgeStatus } from './bridge-core.js';

const execFileAsync = promisify(execFile);
const portOf = (cfg, adapter) => Number(cfg && cfg.port) || Number(adapter && adapter.launch && adapter.launch.port) || 9333;

/** True unless the worker explicitly turned its switch off. Unknown ids are false. */
export function isConnectEnabled(id, file = undefined) {
  const cfg = readWorkers(file)[id];
  if (!cfg) return false;
  return cfg.connect !== false;
}

/** Persist one switch. Returns the stored row (or null for an unknown worker). */
export function setConnectFlag(id, enabled, file = undefined) {
  const workers = readWorkers(file);
  if (!workers[id]) return null;
  workers[id] = { ...workers[id], connect: enabled === true };
  writeWorkers(workers, file);
  return workers[id];
}

/** Snapshot of every adapter's switch, for the panel. */
export function readConnectMap(file = undefined) {
  const workers = readWorkers(file);
  const out = {};
  for (const [id, cfg] of Object.entries(workers)) out[id] = !cfg || cfg.connect !== false;
  return out;
}

/** PIDs listening on a TCP port (Windows netstat), then killed /T /F. */
export async function killPortOwner(port) {
  const pids = new Set();
  try {
    const { stdout } = await execFileAsync('netstat', ['-ano'], { windowsHide: true, maxBuffer: 3 * 1024 * 1024 });
    for (const line of String(stdout).split(/\r?\n/)) {
      const m = line.trim().match(/^TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)/i);
      if (m && Number(m[1]) === Number(port)) pids.add(Number(m[2]));
    }
  } catch {}
  for (const pid of pids) {
    try { await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15000 }); } catch {}
  }
  return [...pids];
}

/** Launch (or reuse) the client with its CDP port and report whether it answers. */
export async function connectWorker(id, { file = undefined } = {}) {
  const adapter = getAdapter(id);
  if (!adapter) return { ok: false, worker: id, error: '未知应用：' + id };
  const cfg = readWorkers(file)[id] || {};
  const port = portOf(cfg, adapter);
  try {
    const launched = await launchApp(adapter, port, { installRoot: adapter.launch && adapter.launch.installRoot });
    let st = null;
    try { st = await bridgeStatus(adapter, port); } catch {}
    const reachable = !!(st && st.ok && st.reachable);
    return {
      ok: reachable,
      worker: id,
      port,
      launched: !!(launched && launched.launched),
      alreadyRunning: !!(launched && launched.alreadyRunning),
      connected: reachable,
      status: st && st.ok
        ? { reachable: true, busy: !!(st.ui && st.ui.busy), state: st.ui && st.ui.state }
        : { reachable: false, error: (st && st.error) || 'CDP 端口不可达' },
    };
  } catch (error) {
    return { ok: false, worker: id, port, connected: false, error: String((error && error.message) || error) };
  }
}

/**
 * Flip one switch: persist first, then act.
 *   on  -> launch (or reuse) the client with its CDP port and verify it answers.
 *   off -> kill whatever owns that CDP port, so the client is really disconnected.
 * Returns the action result plus connectEnabled, so the panel can show the truth.
 */
export async function toggleConnect(id, enabled, { file = undefined } = {}) {
  const adapter = getAdapter(id);
  if (!adapter) return { ok: false, worker: id, error: '未知应用：' + id };
  const stored = setConnectFlag(id, enabled, file);
  if (!stored) return { ok: false, worker: id, error: '未知应用：' + id };
  if (enabled) {
    const on = await connectWorker(id, { file });
    return { ...on, worker: id, connectEnabled: true, persisted: true };
  }
  const off = await disconnectWorker(id, { file });
  return { ...off, worker: id, connectEnabled: false, persisted: true };
}

/** Turn the connection off now: kill whatever owns the CDP port. */
export async function disconnectWorker(id, { file = undefined } = {}) {
  const adapter = getAdapter(id);
  if (!adapter) return { ok: false, worker: id, error: '未知应用：' + id };
  const cfg = readWorkers(file)[id] || {};
  const port = portOf(cfg, adapter);
  try {
    const killedPids = await killPortOwner(port);
    return { ok: true, worker: id, port, connected: false, killedPids, killed: killedPids.length > 0 };
  } catch (error) {
    return { ok: false, worker: id, port, error: String((error && error.message) || error) };
  }
}
