/**
 * Quota ledger for the worker pool.
 *
 * Three sources merge into one view:
 *   1. Static knowledge table (daily grant / expiry policy per worker).
 *   2. Ledger file: what was claimed today, remaining estimate, notes.
 *   3. zaoba results.jsonl: today's real check-in status per platform.
 *
 * Dispatch order rule: workers whose quota expires soonest get the
 * biggest tasks first (过期优先消耗).
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { resolveZaobaDir } from './zaoba-dir.js';

export function resolveQuotaFile(env = process.env) {
  const profileDir =
    env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', env.DSH_PROFILE || 'desktop');
  return path.join(profileDir, 'data', 'dsh-tongtianxia', 'quota.json');
}

/** Static knowledge: what each worker grants daily and how it expires. */
export const QUOTA_KNOWLEDGE = Object.freeze({
  marvis: { daily: '10,000,000 计费 token（缓存免费+输入输出五折）', expiry: '每日重置', source: '官方固定权益' },
  chatbox: { daily: '免费计划约 10,000 tokens（Chatbox AI 基础档）', expiry: '每日 0 点重置', source: '公开资料' },
  workbuddy: { daily: '100 Credits', expiry: '月底清零', source: 'zaoba 实测' },
  zhipu: { daily: '每日登录积分', expiry: '当日', source: 'zaoba 实测' },
  doubao: { daily: '200 额度', expiry: '当日', source: 'zaoba 实测' },
  doubaowork: { daily: '200 额度', expiry: '当日', source: 'zaoba 实测' },
  minimax: { daily: '400 积分（第4/7天 1000）', expiry: '30 天可累积', source: 'zaoba 实测' },
  trae: { daily: '100 积分', expiry: '31 天可累积', source: 'zaoba 实测' },
  raccoon: { daily: '积分制（当前 8033 积分，每日打卡首轮免积分）', expiry: '以官方为准', source: '界面实测' },
  qoder: { daily: '100 Credits', expiry: '当日 10:00 窗口', source: 'zaoba 实测' },
});

const DEFAULT_LEDGER = Object.freeze({});

export function readLedger(file = resolveQuotaFile()) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data === 'object') return data;
  } catch {
    /* fall through */
  }
  return { ...DEFAULT_LEDGER };
}

export function writeLedger(data, file = resolveQuotaFile()) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return data;
}

/** Parse zaoba's results.jsonl; return today's status per platform id. */
export function zaobaToday(zaobaDir = resolveZaobaDir()) {
  const out = {};
  if (!zaobaDir) return out;
  try {
    const file = path.join(zaobaDir, 'data', 'results.jsonl');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
    const today = localDate();
    for (const line of lines) {
      try {
        const row = JSON.parse(line);
        if (row && row.date === today) out[row.id] = {
          status: row.status,
          detail: row.detail || '',
          dryRun: !!row.dryRun,
        };
      } catch {
        /* skip malformed line */
      }
    }
  } catch {
    /* zaoba not installed yet */
  }
  return out;
}

/** Derive days-until-expiry from the static expiry text (0 = today). */
export function expiryDaysOf(expiry) {
  const e = String(expiry || '');
  if (/每日|当日|每天/.test(e)) return 0;
  if (/月底/.test(e)) {
    const now = new Date();
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86400000));
  }
  const m = /(\d+)\s*天/.exec(e);
  if (m) return Number(m[1]);
  return null;
}

/** Local date string YYYY-MM-DD (not UTC — matches zaoba's local date field). */
export function localDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

/** Merge knowledge + ledger + zaoba into the dispatch view. */
export function buildQuotaView(ledger = readLedger(), zaoba = zaobaToday()) {
  const view = {};
  for (const [id, knowledge] of Object.entries(QUOTA_KNOWLEDGE)) {
    const entry = ledger[id] || {};
    view[id] = {
      daily: knowledge.daily,
      expiry: knowledge.expiry,
      source: knowledge.source,
      claimedToday: entry.claimedToday ?? null,
      dispatchCountToday: entry.dispatchCountToday ?? entry.claimedToday ?? null,
      creditsToday: entry.creditsToday ?? 0,
      remaining: entry.remaining ?? null,
      notes: entry.notes || '',
      zaobaToday: zaoba[id] || null,
      // Expiry urgency: sooner expiry sorts first for big tasks.
      expiryDays: entry.expiryDays ?? expiryDaysOf(knowledge.expiry),
    };
  }
  return view;
}

/** Parse the client's own usage line, e.g. WorkBuddy "已消耗 12.5". */
export function parseCreditsUsed(text) {
  const m = /(?:已消耗|本次消耗|消耗)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:credits?|积分)?/i.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

/** Record what a worker consumed today (dispatch-time bookkeeping). */
export function recordUsage(workerId, usage, file = resolveQuotaFile()) {
  const ledger = readLedger(file);
  const entry = ledger[workerId] || {};
  const today = localDate();
  if (entry.claimedDate !== today) {
    entry.claimedDate = today;
    entry.claimedToday = 0;
    entry.dispatchCountToday = 0;
    entry.creditsToday = 0;
  }
  entry.claimedToday = (entry.claimedToday || 0) + 1;
  entry.dispatchCountToday = (entry.dispatchCountToday || 0) + 1;
  const credits = usage && Number(usage.credits);
  if (Number.isFinite(credits) && credits >= 0) {
    entry.creditsToday = Number(((entry.creditsToday || 0) + credits).toFixed(4));
  }
  entry.lastUsage = usage || null;
  entry.updatedAt = new Date().toISOString();
  ledger[workerId] = entry;
  writeLedger(ledger, file);
  return entry;
}