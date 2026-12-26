/**
 * Live pool view: per-worker health, shared by ttx_workers and the web API.
 */
import { ADAPTERS } from './adapters/index.js';
import { readWorkers } from './adapters/index.js';
import { status as bridgeStatus } from './bridge-core.js';

export async function buildPoolView() {
  const workers = readWorkers();
  const pool = {};
  for (const [id, adapter] of Object.entries(ADAPTERS)) {
    const cfg = workers[id] || {};
    const port = Number(cfg.port) || 9333;
    const enabled = cfg.enabled !== false;
    const connectEnabled = cfg.connect !== false;
    let health = null;
    // A switched-off worker must never be probed (that would look like a connection attempt).
    if (enabled && !connectEnabled) {
      health = { reachable: false, connectSwitchOff: true, error: '连接开关已关闭' };
    } else if (enabled) {
      try {
        const s = await bridgeStatus(adapter, port);
        health = {
          reachable: s.reachable,
          ready: s.ui && s.ui.ready,
          busy: s.ui && s.ui.busy,
          state: s.ui && s.ui.state,
          counts: s.ui && s.ui.counts,
        };
      } catch (error) {
        health = { reachable: false, error: String((error && error.message) || error) };
      }
    }
    pool[id] = {
      id,
      name: adapter.name,
      bridge: adapter.bridge,
      enabled,
      connectEnabled,
      port,
      capabilities: adapter.capabilities,
      costTier: adapter.costTier ?? 0,
      model: adapter.modelPolicy?.current || null,
      modelPolicy: adapter.modelPolicy || null,
      health,
    };
  }
  return pool;
}
