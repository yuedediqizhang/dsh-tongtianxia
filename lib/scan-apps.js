/** Scan locally installed AI desktop apps and match them to configured adapters. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ADAPTERS, readWorkers } from './adapters/index.js';

const KEYWORDS = {
  marvis: ['marvis'],
  workbuddy: ['workbuddy'],
  chatbox: ['chatbox'],
  doubao: ['豆包', 'doubao'],
  autoclaw: ['autoclaw', '智谱'],
  trae: ['trae'],
  raccoon: ['小浣熊', 'raccoon', '商汤'],
};

function listShortcuts() {
  const dirs = [
    path.join(os.homedir(), 'Desktop'),
    'C:/Users/Public/Desktop',
    path.join(process.env.APPDATA || '', 'Microsoft/Windows/Start Menu/Programs'),
    'C:/ProgramData/Microsoft/Windows/Start Menu/Programs',
  ];
  const names = [];
  const walk = (dir, depth) => {
    if (!dir || depth > 4) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.name.toLowerCase().endsWith('.lnk')) names.push(e.name.replace(/\.lnk$/i, ''));
    }
  };
  for (const d of dirs) walk(d, 0);
  return [...new Set(names)];
}

function exists(p) {
  try { return !!p && fs.existsSync(p); } catch { return false; }
}

export function scanInstalledApps() {
  const workers = readWorkers();
  const shortcuts = listShortcuts();
  const result = [];
  for (const [id, adapter] of Object.entries(ADAPTERS)) {
    const keys = KEYWORDS[id] || [id];
    const hits = shortcuts.filter((n) => keys.some((k) => n.toLowerCase().includes(k.toLowerCase())));
    const root = adapter.launch?.installRoot || '';
    const exePath = root ? path.join(root, adapter.launch.flatExe ? adapter.launch.exeName : '') : '';
    const installed = hits.length > 0 || (root ? exists(root) : false);
    const cfg = workers[id] || {};
    result.push({
      id, name: adapter.name, installed, installRoot: root, exeExists: adapter.launch.flatExe ? exists(exePath) : undefined,
      discoveredVia: hits.length ? hits : (installed ? ['installRoot'] : []),
      port: cfg.port || adapter.launch?.port || null, enabled: cfg.enabled !== false,
      connectEnabled: cfg.connect !== false,
      capabilities: adapter.capabilities || [], costTier: adapter.costTier ?? 0,
      model: adapter.modelPolicy?.current || null, modelNote: adapter.modelPolicy?.note || '',
    });
  }
  return result;
}
