/** Adapter registry: id -> adapter. New workers register here. */
import { marvisAdapter } from './marvis.js';
import { workbuddyAdapter } from './workbuddy.js';
import { chatboxAdapter } from './chatbox.js';
import { doubaoAdapter } from './doubao.js';
import { autoclawAdapter } from './autoclaw.js';
import { traeAdapter } from './trae.js';
import { raccoonAdapter } from './raccoon.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const ADAPTERS = Object.freeze({ marvis: marvisAdapter, workbuddy: workbuddyAdapter, chatbox: chatboxAdapter, doubao: doubaoAdapter, autoclaw: autoclawAdapter, trae: traeAdapter, raccoon: raccoonAdapter });

export function getAdapter(id) {
  return ADAPTERS[id] || null;
}

export function resolveWorkersFile(env = process.env) {
  const profileDir =
    env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', env.DSH_PROFILE || 'desktop');
  return path.join(profileDir, 'data', 'dsh-tongtianxia', 'workers.json');
}

export const DEFAULT_WORKERS = Object.freeze({
  marvis: { enabled: true, connect: true, port: 9333 },
  workbuddy: { enabled: true, connect: true, port: 9440 },
  chatbox: { enabled: true, connect: true, port: 9450 },
  doubao: { enabled: true, connect: true, port: 9451 },
  autoclaw: { enabled: true, connect: true, port: 9452 },
  trae: { enabled: true, connect: true, port: 9453 },
  raccoon: { enabled: true, connect: true, port: 9454 },
});

/** Read workers.json merged over per-adapter defaults (missing fields fall back, never mis-port). */
export function readWorkers(file = resolveWorkersFile()) {
  const merged = {};
  for (const [id, cfg] of Object.entries(DEFAULT_WORKERS)) merged[id] = { ...cfg };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data === 'object') {
      for (const [id, cfg] of Object.entries(data)) {
        if (!cfg || typeof cfg !== 'object') continue;
        merged[id] = { ...(merged[id] || {}), ...cfg };
      }
    }
  } catch {
    /* fall through to defaults */
  }
  return merged;
}
export function writeWorkers(data, file = resolveWorkersFile()) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return data;
}

export function enabledSet(file = resolveWorkersFile()) {
  const workers = readWorkers(file);
  return new Set(
    Object.entries(workers).filter(([, cfg]) => cfg && cfg.enabled !== false).map(([id]) => id),
  );
}

export function listAdapters() {
  return Object.values(ADAPTERS).map((a) => ({
    id: a.id,
    name: a.name,
    bridge: a.bridge,
    capabilities: a.capabilities,
    enabled: enabledSet().has(a.id),
  }));
}
