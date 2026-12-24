/** Locate the optional zaoba checkout (used only for daily check-in integration). */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function candidateZaobaDirs(env = process.env) {
  const list = [];
  for (const key of ['DSH_ZAOBA_DIR', 'ZAOBA_DIR']) if (env[key]) list.push(env[key]);
  list.push(path.join(path.dirname(PLUGIN_ROOT), 'zaoba'));
  list.push(path.join(process.cwd(), 'zaoba'));
  list.push(path.join(os.homedir(), 'zaoba'));
  return list;
}

export function resolveZaobaDir(env = process.env) {
  for (const dir of candidateZaobaDirs(env)) {
    try {
      if (dir && fs.existsSync(path.join(dir, 'src', 'index.js'))) return dir;
    } catch { /* ignore */ }
  }
  return null;
}
