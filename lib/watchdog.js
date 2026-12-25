/** Persistent anti-stuck watchdog settings (default OFF) + pure threshold helpers. */
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_WATCHDOG = Object.freeze({
  enabled: false,
  stuckMs: 900000,
  checkIntervalMs: 60000,
  lastRecovery: null,
});

export function readWatchdog(file) {
  const def = { ...DEFAULT_WATCHDOG };
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (d && typeof d === 'object') return { ...def, ...d, enabled: d.enabled === true };
  } catch { /* miss -> defaults */ }
  return def;
}

export function writeWatchdog(file, cfg) {
  const next = { ...DEFAULT_WATCHDOG, ...cfg, enabled: cfg.enabled === true };
  const resolved = path.resolve(file);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const tmp = resolved + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmp, resolved);
  return next;
}

export function normalizeWatchdogPatch(patch) {
  const out = {};
  if (patch.enabled !== undefined) {
    if (typeof patch.enabled !== 'boolean') throw new Error('enabled 必须是 boolean');
    out.enabled = patch.enabled;
  }
  if (patch.stuckMs !== undefined) {
    const n = Number(patch.stuckMs);
    if (!Number.isFinite(n) || n < 60000) throw new Error('stuckMs 必须 >= 60000 毫秒');
    out.stuckMs = Math.round(n);
  }
  return out;
}

/** True when a worker has been observed busy continuously for at least stuckMs. */
export function shouldRecover(busySinceMs, nowMs = Date.now(), stuckMs = DEFAULT_WATCHDOG.stuckMs) {
  if (!Number.isFinite(busySinceMs)) return false;
  return nowMs - busySinceMs >= stuckMs;
}
