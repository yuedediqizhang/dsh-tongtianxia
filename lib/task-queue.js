/** Persistent task queue with quota-aware ordering. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { classifyTask, pickWorker } from './dispatch.js';

export function resolveQueueFile(env = process.env) {
  const profileDir = env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', env.DSH_PROFILE || 'desktop');
  return path.join(profileDir, 'data', 'dsh-tongtianxia', 'queue.json');
}

export function readQueue(file = resolveQueueFile()) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && Array.isArray(data.items)) return data;
    if (Array.isArray(data)) return { items: data };
  } catch {}
  return { items: [] };
}

export function writeQueue(queue, file = resolveQueueFile()) {
  const resolved = path.resolve(file);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const tmp = resolved + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(queue, null, 2), 'utf8');
  fs.renameSync(tmp, resolved);
  return queue;
}

export function enqueue(queue, item) {
  if (!item || !item.task || !String(item.task).trim()) throw new Error('task is required');
  const id = String(item.id || ('q-' + Date.now().toString(36)));
  const next = { items: [...(queue.items || [])] };
  if (next.items.some((x) => x.id === id)) throw new Error('duplicate task id: ' + id);
  next.items.push({ id, task: String(item.task), priority: Number(item.priority) || 0, createdAt: item.createdAt || new Date().toISOString(), status: 'pending' });
  return next;
}

export function removeTask(queue, id) {
  return { items: (queue.items || []).filter((x) => x.id !== id) };
}

/** Rank pending tasks by urgency of their matched worker, priority, level, age. */
export function rankQueue(queue, pool, quotaView = {}, matrix = null) {
  const rows = (queue.items || []).filter((x) => x.status === 'pending' || !x.status).map((item, index) => {
    const cls = classifyTask(item.task);
    let routing = { worker: null, ranking: [] };
    try { routing = pickWorker(pool || {}, item.task, quotaView || {}, matrix); } catch {}
    const top = (routing.ranking && routing.ranking[0]) || null;
    const urgencyDays = top && Number.isFinite(Number(top.expiryDays)) ? Number(top.expiryDays) : 999;
    const costTier = top && Number.isFinite(Number(top.costTier)) ? Number(top.costTier) : 9;
    return { id: item.id, task: item.task, priority: item.priority || 0, level: cls.level, worker: routing.worker, urgencyDays, costTier, createdAt: item.createdAt || '', index };
  });
  rows.sort((a, b) => {
    if (a.urgencyDays !== b.urgencyDays) return a.urgencyDays - b.urgencyDays;
    if (a.costTier !== b.costTier) return a.costTier - b.costTier;
    if (a.priority !== b.priority) return b.priority - a.priority;
    if (a.level !== b.level) return b.level - a.level;
    return String(a.createdAt).localeCompare(String(b.createdAt)) || a.index - b.index;
  });
  return rows;
}