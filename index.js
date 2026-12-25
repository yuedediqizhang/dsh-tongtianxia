/**
 * dsh-tongtianxia (一统天下): DSH as the lead, a pool of AI desktop bots driven
 * over CDP through one generic bridge.
 *
 * The same package is mounted twice:
 *   - role=host (default): panel/bridge/background services only; never registers ttx_* tools.
 *   - role=agent (inside the 一统天下 preset): registers all 16 ttx_* tools scoped to that preset,
 *     always available to Agents using the preset (independent of the host panel switch).
 * Per-bot serialization keeps each client single-channel; different bots run in parallel.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { scanInstalledApps } from './lib/scan-apps.js';
import { resolveZaobaDir } from './lib/zaoba-dir.js';
import { readWatchdog, writeWatchdog, normalizeWatchdogPatch, shouldRecover } from './lib/watchdog.js';
import { autoConnectInstalled } from './lib/startup-connect.js';
import { ADAPTERS, getAdapter, readWorkers, writeWorkers } from './lib/adapters/index.js';
import {
  status as bridgeStatus,
  readMessages,
  sendMessage,
  newChat,
  ask,
  launchApp,
  cancelGeneration,
} from './lib/bridge-core.js';
import { resolveStateFile, readState, writeState, createApiHandler } from './lib/mode.js';
import { buildPoolView } from './lib/pool-view.js';
import { createGate, gateStatus, loadGate, saveGate, gateFileFor, authorizeDispatch, markDispatched } from './lib/dispatch-gate.js';
import { resolveRunsDir, buildPoolSnapshot, runReviewRounds } from './lib/orchestration.js';

const hashText = (text) => createHash('sha256').update(String(text)).digest('hex');
const execFileAsync = promisify(execFile);
const ZAOBA_DIR = resolveZaobaDir();
const CHECKIN_MAP = { workbuddy: 'workbuddy', trae: 'trae-cn' };
const localDay = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
async function runZaobaCheckin(workerId) {
  const zaobaId = CHECKIN_MAP[workerId];
  if (!zaobaId) return { ok: false, supported: false, message: '暂不支持自动签到：该应用没有接入 zaoba 签到通道' };
  if (!ZAOBA_DIR) return { ok: false, supported: false, message: '未找到可选组件 zaoba：把 zaoba 仓库放在插件同级目录，或设置环境变量 DSH_ZAOBA_DIR 指向它并重启 DSH 后，即可启用每日自动签到。' };
  let output = '';
  try {
    const r = await execFileAsync(process.execPath, ['src/index.js', 'run', '--only=' + zaobaId], { cwd: ZAOBA_DIR, timeout: 240000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
    output = String(r.stdout || '') + String(r.stderr || '');
  } catch (e) { output = String(e.stdout || '') + String(e.stderr || '') + String(e.message || ''); }
  let row = null;
  try {
    const lines = fs.readFileSync(path.join(ZAOBA_DIR, 'data', 'results.jsonl'), 'utf8').split(new RegExp('\\r?\\n')).filter(Boolean);
    for (const line of lines) { try { const o = JSON.parse(line); if (o && o.id === zaobaId && o.date === localDay()) row = o; } catch {} }
  } catch {}
  return { ok: !!(row && (row.status === 'success' || row.status === 'already')), supported: true, worker: workerId, status: row ? row.status : 'unknown', message: row ? row.detail : String(output).slice(-500) };
}
function resolveAutoClaimFile(stateFile = resolveStateFile()) { return path.join(path.dirname(stateFile), 'autoclaim.json'); }
function readAutoClaim(file) {
  const def = { enabled: !!resolveZaobaDir(), time: '08:00', lastRunDate: null, lastResult: null };
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && typeof d === 'object') return { ...def, ...d }; } catch {}
  return def;
}
function writeAutoClaim(file, cfg) {
  const next = { ...cfg }; const tmp = file + '.' + process.pid + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8'); fs.renameSync(tmp, file); return next;
}
const usageOf = async (r, via, extra = {}) => {
  let credits = null;
  try { credits = (await import('./lib/quota.js')).parseCreditsUsed(r && r.usageText); } catch {}
  return { via, waitedMs: r && r.waitedMs, ...(credits === null ? {} : { credits }), ...extra };
};

export const name = 'dsh-tongtianxia';
export const inject = ['tools'];

const OBJECT_OUTPUT = { type: 'object', additionalProperties: true };
const renderText = (value) => [
  { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
];
const fail = (error) => ({ ok: false, error: String((error && error.message) || error) });
const OFF_RESULT = () => ({
  ok: false,
  error: '一统天下桥接已在 DSH 左侧面板关闭；请在左侧栏「一统天下」面板开启后再使用。',
});

function resolveWorker(id) {
  if (!id || typeof id !== 'string') return null;
  const adapter = getAdapter(id);
  if (!adapter) return null;
  const workers = readWorkers();
  const cfg = workers[id];
  if (!cfg || cfg.enabled === false) return null;
  return { adapter, port: Number(cfg.port) || 9333 };
}

export function apply(ctx, rawConfig = {}) {
  // role='agent': mounted inside the 一统天下 preset; registers all ttx_* tools scoped to this preset.
  // role='host' (default): profile-wide panel/bridge/background only; never registers ttx_* tools.
  const role = rawConfig && rawConfig.role === 'agent' ? 'agent' : 'host';
  const isAgent = role === 'agent';
  const stateFile = resolveStateFile();
  const state = { enabled: isAgent ? true : readState(stateFile).enabled };
  const runsDir = path.join(resolveRunsDir(), 'live');
  fs.mkdirSync(runsDir, { recursive: true });
  const autoClaimFile = resolveAutoClaimFile(stateFile);
  const watchdogFile = path.join(path.dirname(stateFile), 'watchdog.json');
  const startupState = { running: false, lastRunAt: null, results: [], error: null };
  const autoStartOnBoot = process.env.DSH_TTX_NO_AUTOSTART !== '1';
  // Host-only background services (never duplicated in the preset-scoped agent instance).
  if (!isAgent) {
  let autoClaimRunning = false;
  const maybeAutoClaim = async () => {
    try {
      if (!state.enabled || autoClaimRunning) return;
      const cfg = readAutoClaim(autoClaimFile);
      if (!cfg.enabled) return;
      const now = new Date();
      const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      if (hhmm < cfg.time) return;
      if (cfg.lastRunDate === localDay()) return;
      autoClaimRunning = true;
      const results = {};
      for (const id of Object.keys(CHECKIN_MAP)) { results[id] = await runZaobaCheckin(id); }
      const latest = readAutoClaim(autoClaimFile);
      writeAutoClaim(autoClaimFile, { ...latest, lastRunDate: localDay(), lastResult: results });
    } catch {} finally { autoClaimRunning = false; }
  };
  const autoTimer = setInterval(maybeAutoClaim, 60000);
  try { autoTimer.unref?.(); } catch {}
  ctx.effect(() => () => clearInterval(autoTimer));

  // ---- Anti-stuck watchdog (switch default OFF, persisted in watchdog.json) ----
  const watchdogBusySince = new Map();
  const watchdogRecovering = new Set();
  let lastWatchdogCheck = 0;
  const getWorkerPort = (id) => Number(readWorkers()[id]?.port) || 9333;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const killPortOwner = async (port) => {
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
  };
  const recoverWorker = async (id, reason) => {
    if (watchdogRecovering.has(id)) return;
    const adapter = getAdapter(id);
    if (!adapter) return;
    watchdogRecovering.add(id);
    const port = getWorkerPort(id);
    const record = { worker: id, at: new Date().toISOString(), reason, action: 'soft-cancel', ok: false, error: null };
    try {
      let cancelled = false;
      try { const c = await cancelGeneration(adapter, port); cancelled = !!(c && c.ok); } catch {}
      await sleep(3000);
      let st = null; try { st = await bridgeStatus(adapter, port); } catch {}
      if (cancelled && st && st.ok && st.reachable && !st.ui?.busy) {
        record.ok = true;
      } else {
        record.action = 'restart';
        const killed = await killPortOwner(port);
        record.killedPids = killed;
        await sleep(1500);
        try { await launchApp(adapter, port); } catch (e) { record.error = String((e && e.message) || e); }
        await sleep(1500);
        try { const st2 = await bridgeStatus(adapter, port); record.ok = !!(st2 && st2.ok && st2.reachable); if (!record.ok) record.error = record.error || (st2 && st2.error) || '重连后仍不可达'; } catch (e) { record.error = record.error || String((e && e.message) || e); }
      }
    } catch (e) { record.error = String((e && e.message) || e); }
    try { console.warn('[dsh-tongtianxia] watchdog recovery', JSON.stringify(record)); } catch {}
    try { const cur = readWatchdog(watchdogFile); writeWatchdog(watchdogFile, { ...cur, lastRecovery: record }); } catch {}
    watchdogRecovering.delete(id);
  };
  const watchdogTick = async () => {
    try {
      const cfg = readWatchdog(watchdogFile);
      if (!cfg.enabled) { watchdogBusySince.clear(); return; }
      if (Date.now() - lastWatchdogCheck < Math.max(Number(cfg.checkIntervalMs) || 60000, 10000)) return;
      lastWatchdogCheck = Date.now();
      const workers = readWorkers();
      for (const id of Object.keys(ADAPTERS)) {
        if (watchdogRecovering.has(id)) continue;
        const wcfg = workers[id];
        if (!wcfg || wcfg.enabled === false) { watchdogBusySince.delete(id); continue; }
        const adapter = getAdapter(id);
        let st = null;
        try { st = await bridgeStatus(adapter, getWorkerPort(id)); } catch {}
        const busy = !!(st && st.ok && st.ui?.busy);
        if (!busy) { watchdogBusySince.delete(id); continue; }
        if (!watchdogBusySince.has(id)) { watchdogBusySince.set(id, Date.now()); continue; }
        if (shouldRecover(watchdogBusySince.get(id), Date.now(), cfg.stuckMs)) {
          watchdogBusySince.delete(id);
          await recoverWorker(id, '连续忙碌超过 ' + Math.round(Number(cfg.stuckMs) / 60000) + ' 分钟');
        }
      }
    } catch {}
  };
  const watchdogTimer = setInterval(watchdogTick, 30000);
  try { watchdogTimer.unref?.(); } catch {}
  ctx.effect(() => () => clearInterval(watchdogTimer));

  // ---- On plugin start: scan installed AI apps and connect them ----
  if (autoStartOnBoot) {
    const startupTimer = setTimeout(async () => {
      if (startupState.running) return;
      startupState.running = true; startupState.error = null;
      try {
        const results = await autoConnectInstalled({
          scan: scanInstalledApps(),
          getStatus: async (id) => bridgeStatus(getAdapter(id), getWorkerPort(id)),
          launch: async (id) => launchApp(getAdapter(id), getWorkerPort(id)),
          log: (m) => console.log('[dsh-tongtianxia] ' + m),
        });
        startupState.results = results;
        startupState.lastRunAt = new Date().toISOString();
      } catch (e) { startupState.error = String((e && e.message) || e); }
      finally { startupState.running = false; }
    }, 1200);
    try { startupTimer.unref?.(); } catch {}
    ctx.effect(() => () => clearTimeout(startupTimer));
  }
  }
  let activeDisposers = [];

  // One queue per worker: a client UI is single-channel, but different
  // workers may be driven in parallel by different DSH turns.
  const queues = new Map();
  const serialize = (workerId, fn) => {
    if (!queues.has(workerId)) queues.set(workerId, Promise.resolve());
    const run = queues.get(workerId).then(fn, fn);
    queues.set(workerId, run.catch(() => undefined));
    return run;
  };

  // Fail-closed: nothing may reach a worker desktop unless its persistent gate passed
  // and the text being sent is exactly the brief that was reviewed.
  const gateCheck = (taskId, text) => {
    if (!taskId) return { allowed: false, reason: '缺少 taskId：请先 ttx_plan(taskId) 建档，需要审核时再 ttx_review' };
    const file = gateFileFor(runsDir, taskId);
    const gate = loadGate(file);
    const auth = gate ? authorizeDispatch(gate, taskId) : { allowed: false, reason: '门禁不存在（未调用 ttx_plan/pTaskId 建档）' };
    if (!auth.allowed) return { allowed: false, reason: auth.reason, gate, file };
    if (!gate.briefHash || gate.briefHash !== hashText(text)) {
      return { allowed: false, reason: '派发文本与审核时的 brief 不一致（必须与 ttx_plan/ttx_review 的 brief 完全相同）', gate, file };
    }
    return { allowed: true, gate, file };
  };

  const toolDefs = [
    {
      name: 'ttx_status',
      description:
        '检查一统天下工人池健康状态。传 worker（如 marvis）查单个；不传查全部已启用工人：CDP 可达性、界面就绪、忙碌状态、消息数、最后回复预览。只读，不消耗额度。',
      parameters: {
        type: 'object',
        properties: {
          worker: { type: 'string', description: '工人 id（如 marvis）；省略 = 全部已启用工人' },
        },
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        const targets = resolveWorker(args && args.worker)
          ? [resolveWorker(args.worker)]
          : Object.values(ADAPTERS)
              .map((a) => resolveWorker(a.id))
              .filter(Boolean);
        const results = {};
        for (const t of targets) {
          try {
            results[t.adapter.id] = await bridgeStatus(t.adapter, t.port);
          } catch (error) {
            results[t.adapter.id] = { ok: false, reachable: false, error: error.message };
          }
        }
        return { ok: true, workers: results };
      },
    },
    {
      name: 'ttx_launch',
      description:
        '确保指定工人客户端已带 CDP 调试端口启动。已可连接时直接返回；未运行时自动查找 exe 并启动；若客户端已在运行但未开端口，报错并提示先手动完全退出（不会替你结束进程）。',
      parameters: {
        type: 'object',
        properties: {
          worker: { type: 'string', description: '工人 id（如 marvis）', required: true },
          port: { type: 'number', description: 'CDP 端口，覆盖注册表端口' },
        },
        required: ['worker'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) =>
        serialize(args.worker, async () => {
          if (!state.enabled) return OFF_RESULT();
          const t = resolveWorker(args.worker);
          if (!t) return { ok: false, error: `未知或未启用的工人：${args.worker}` };
          try {
            return await launchApp(t.adapter, args.port || t.port, { installRoot: t.adapter.launch?.installRoot });
          } catch (error) {
            return fail(error);
          }
        }),
    },
    {
      name: 'ttx_new_chat',
      description: '在指定工人客户端点击「新建对话」并等待会话清空；之后可用 ttx_send 续发。',
      parameters: {
        type: 'object',
        properties: { worker: { type: 'string', required: true } },
        required: ['worker'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) =>
        serialize(args.worker, async () => {
          if (!state.enabled) return OFF_RESULT();
          const t = resolveWorker(args.worker);
          if (!t) return { ok: false, error: `未知或未启用的工人：${args.worker}` };
          try {
            return await newChat(t.adapter, t.port);
          } catch (error) {
            return fail(error);
          }
        }),
    },
    {
      name: 'ttx_send',
      description:
        '在指定工人当前会话中输入并发送任务（同会话续发/返工）。**硬门禁**：必须带 taskId，且该任务门禁已通过、text 与审核时的 brief 完全一致，否则拒绝派发。超时返回 timedOut=true 与部分回复，不要立刻重发同一任务。同一工人同一时刻只处理一个调用；不同工人可并行。',
      parameters: {
        type: 'object',
        properties: {
          worker: { type: 'string', description: '工人 id（如 marvis）', required: true },
          taskId: { type: 'string', description: '任务 ID（必须已通过门禁或为免审任务）', required: true },
          text: { type: 'string', description: '完整任务文本（必须与 ttx_plan/ttx_review 的 brief 完全一致）', required: true },
          waitMs: { type: 'number', description: '等待最终回复毫秒数（默认 300000，1000–1800000）' },
        },
        required: ['worker', 'taskId', 'text'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) =>
        serialize(args.worker, async () => {
          if (!state.enabled) return OFF_RESULT();
          const t = resolveWorker(args.worker);
          if (!t) return { ok: false, error: `未知或未启用的工人：${args.worker}` };
          const g = gateCheck(args.taskId, args.text);
          if (!g.allowed) return { ok: false, blocked: true, taskId: args.taskId || null, error: '审核门禁未通过，禁止派发：' + g.reason, gate: g.gate ? gateStatus(g.gate) : null };
          try {
            const r = await sendMessage(t.adapter, t.port, args.text, { waitMs: args.waitMs });
            if (r && r.ok) { try { (await import('./lib/quota.js')).recordUsage(args.worker, await usageOf(r, 'send')); } catch {} saveGate(g.file, markDispatched(g.gate, args.worker, r)); }
            return r;
          } catch (error) {
            return fail(error);
          }
        }),
    },
    {
      name: 'ttx_ask',
      description:
        '为指定工人新开对话并发送任务、等待最终回复，一步完成。**硬门禁**：必须带 taskId，且该任务门禁已通过（或为免审 T1）、text 与审核时的 brief 完全一致，否则拒绝派发。',
      parameters: {
        type: 'object',
        properties: {
          worker: { type: 'string', description: '工人 id（如 marvis）', required: true },
          taskId: { type: 'string', description: '任务 ID（必须已通过门禁或为免审任务）', required: true },
          text: { type: 'string', description: '完整任务文本（必须与 ttx_plan 生成的 brief 完全一致）', required: true },
          waitMs: { type: 'number', description: '等待最终回复毫秒数（默认 300000）' },
        },
        required: ['worker', 'taskId', 'text'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) =>
        serialize(args.worker, async () => {
          if (!state.enabled) return OFF_RESULT();
          const t = resolveWorker(args.worker);
          if (!t) return { ok: false, error: `未知或未启用的工人：${args.worker}` };
          const g = gateCheck(args.taskId, args.text);
          if (!g.allowed) return { ok: false, blocked: true, taskId: args.taskId || null, error: '审核门禁未通过，禁止派发：' + g.reason, gate: g.gate ? gateStatus(g.gate) : null };
          try {
            const r = await ask(t.adapter, t.port, args.text, { waitMs: args.waitMs });
            if (r && r.ok) { try { (await import('./lib/quota.js')).recordUsage(args.worker, await usageOf(r, 'ask')); } catch {} saveGate(g.file, markDispatched(g.gate, args.worker, r)); }
            return r;
          } catch (error) {
            return fail(error);
          }
        }),
    },
    {
      name: 'ttx_read',
      description:
        '读取指定工人当前会话最近的消息（用户与助手按界面顺序），返回 total/count/truncated 与 messages；可用更大 limit 回看。只读，不消耗模型额度。',
      parameters: {
        type: 'object',
        properties: {
          worker: { type: 'string', description: '工人 id（如 marvis）', required: true },
          limit: { type: 'number', description: '返回最近多少条（默认 30，1–200）' },
        },
        required: ['worker'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        const t = resolveWorker(args && args.worker);
        if (!t) return { ok: false, error: `未知或未启用的工人：${args && args.worker}` };
        try {
          return await readMessages(t.adapter, t.port, args.limit);
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'ttx_workers',
      description:
        '列出工人注册表与池状态：每个工人的 id、名称、桥类型、能力、启用状态、CDP 可达性与界面忙碌状态。派发任务前先看这个选空闲工人。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async () => {
        if (!state.enabled) return OFF_RESULT();
        try {
          return { ok: true, pool: await buildPoolView() };
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'ttx_plan',
      description:
        '把任务变成可下发的派发单：先分级（T1 琐碎/T2 标准/T3 关键），再按能力+空闲+额度过期优先选工人，最后拼出含硬约束注入的派发单文本。分级结果提示是否需要审核（T3 双审）。主控派活前先调用它，拿到 brief 后经 ttx_ask 下发。',
      parameters: {
        type: 'object',
        properties: {
          task: { type: 'string', description: '用户原始任务描述', required: true },
          goal: { type: 'string', description: '一句话最终目标（可选）' },
          deliverables: { type: 'array', items: { type: 'string' }, description: '交付物清单（可选）' },
          constraints: { type: 'string', description: '硬约束（可选）' },
          taskId: { type: 'string', description: '任务 ID（提供时会创建/更新持久化审核门禁文件，ttx_ask/ttx_send 必须凭此 taskId 才能派发）' },
          firstDispatch: { type: 'boolean', description: '是否该任务首次派发（默认 true；T2 首次必须审核）' },
          allowPaid: { type: 'boolean', description: '兼容保留：收费模型无需逐项授权；路由始终免费优先，没有空闲免费工人时自动用收费模型兜底。' },
          skills: { type: 'array', items: { type: 'string' }, description: '额外强制注入的 skill id（可选；默认按任务关键词自动选择并注入）' },
          injectSkills: { type: 'boolean', description: '是否注入 skill（默认 true）' },
        },
        required: ['task'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        const { classifyTask, pickWorker, buildBrief } = await import('./lib/dispatch.js');
        const { buildQuotaView } = await import('./lib/quota.js');
        const { readMatrix } = await import('./lib/capability.js');
        try {
          const cls = classifyTask(args.task);
          const poolResult = await (async () => {
            const pool = {};
            for (const [id, adapter] of Object.entries(ADAPTERS)) {
              const cfg = readWorkers()[id] || {};
              const t = resolveWorker(id);
              let health = null;
              if (t) {
                try {
                  const s = await bridgeStatus(adapter, t.port);
                  health = { reachable: s.reachable, busy: s.ui?.busy };
                } catch { health = { reachable: false }; }
              }
              pool[id] = { id, name: adapter.name, enabled: cfg.enabled !== false, capabilities: adapter.capabilities, costTier: adapter.costTier ?? 0, model: adapter.modelPolicy?.current || null, health };
            }
            return pool;
          })();
          const quotaView = buildQuotaView();
          const matrix = readMatrix();
          const routing = pickWorker(poolResult, args.task, quotaView, matrix);
          let brief = buildBrief({
            task: args.task,
            level: String(cls.level),
            worker: routing.worker || '',
            goal: args.goal,
            deliverables: args.deliverables,
            constraints: args.constraints,
          });
          const { loadSkillCatalog, selectSkills, renderSkillInjection } = await import('./lib/skill-injection.js');
          const catalog = loadSkillCatalog();
          const chosenSkills = args.injectSkills === false ? [] : selectSkills(catalog, { text: args.task, phase: 'task', requested: args.skills || [] });
          if (chosenSkills.length) {
            brief = brief + '\n\n' + renderSkillInjection(chosenSkills);
          }
          const skillIds = chosenSkills.map((s) => s.id);
          let gate = null;
          let gateFile = null;
          if (args.taskId) {
            gateFile = gateFileFor(runsDir, args.taskId);
            gate = loadGate(gateFile) || createGate({ id: args.taskId, level: cls.level, firstDispatch: args.firstDispatch !== false });
            gate.briefHash = hashText(brief);
            gate.brief = brief;
            gate.task = args.task;
            gate.level = cls.level;
            gate.skills = skillIds;
            saveGate(gateFile, gate);
          }
          return { ok: true, taskId: args.taskId || null, classification: cls, routing, skillsInjected: skillIds, brief, gate: gate ? gateStatus(gate) : null };
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'ttx_probe',
      description:
        '用标准探针任务实测某个工人的能力并写入能力矩阵（永久保存）。capability 省略=跑全部标准探针（web-search/code/image-gen/audio-gen）。结果用于路由排序与媒体能力选择。会真实消耗工人额度。',
      parameters: {
        type: 'object',
        properties: {
          worker: { type: 'string', description: '工人 id（如 marvis）', required: true },
          capability: { type: 'string', description: 'web-search | code | image-gen | audio-gen；省略=全部' },
          waitMs: { type: 'number', description: '单个探针等待毫秒数（默认 180000）' },
        },
        required: ['worker'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        const { PROBES, scoreProbe, recordProbe } = await import('./lib/capability.js');
        const caps = args.capability ? [args.capability] : Object.keys(PROBES);
        const res = {};
        for (const cap of caps) {
          if (!PROBES[cap]) { res[cap] = { error: 'unknown capability' }; continue; }
          const t = resolveWorker(args.worker);
          if (!t) { res[cap] = { error: 'unknown or disabled worker: ' + args.worker }; break; }
          try {
            const r = await serialize(args.worker, () => ask(t.adapter, t.port, PROBES[cap].prompt, { waitMs: args.waitMs || 180000 }));
            const scored = scoreProbe(cap, (r && r.reply) || '');
            if (r && r.ok) {
              recordProbe(args.worker, cap, scored);
              try { (await import('./lib/quota.js')).recordUsage(args.worker, await usageOf(r, 'probe', { capability: cap })); } catch {}
            }
            res[cap] = { ...scored, sent: !!(r && r.sent), timedOut: !!(r && r.timedOut), waitedMs: r && r.waitedMs, replyHead: String((r && r.reply) || '').slice(0, 200) };
          } catch (error) {
            res[cap] = { error: String((error && error.message) || error) };
          }
        }
        return { ok: true, worker: args.worker, results: res };
      },
    },
    {
      name: 'ttx_quota',
      description:
        '查看工人额度台账：每个工人的每日发放额、过期策略、今日已领（zaoba 实测状态）、剩余额度估计。派发大任务前先看它，过期近的工人优先派重活。只读。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async () => {
        if (!state.enabled) return OFF_RESULT();
        const { buildQuotaView } = await import('./lib/quota.js');
        try {
          return { ok: true, quota: buildQuotaView() };
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'ttx_review',
      description:
        '双工人审核门禁（硬门禁，持久化）：把同一份审核请求发给 2 个不同的空闲工人，自动最多跑 2 轮；每轮记录投票，2 轮后累计 ≥2 APPROVE 才把门禁置为 passed。通过后用 ttx_ask 携带同一 taskId 与同一 brief 才会放行；未通过一律禁止派发。审核消耗工人额度。',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: '任务 ID（与 ttx_plan 相同的 taskId）', required: true },
          brief: { type: 'string', description: '待审的派发单全文', required: true },
          task: { type: 'string', description: '任务一句话（给审核者上下文）' },
          level: { type: 'string', description: 'T1 / T2 / T3' },
          firstDispatch: { type: 'boolean', description: '是否首次派发（默认 true）' },
          workers: { type: 'array', items: { type: 'string' }, description: '指定审核工人（默认从空闲工人中选 2 个）' },
          waitMs: { type: 'number', description: '单个审核等待毫秒数（默认 180000）' },
        },
        required: ['taskId', 'brief'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        try {
          const { classifyTask } = await import('./lib/dispatch.js');
          const cls = classifyTask(args.task || args.brief);
          const parsed = args.level ? Number(String(args.level).replace(/[^0-9]/g, '')) : NaN;
          const level = [1, 2, 3].includes(parsed) ? parsed : cls.level;
          const file = gateFileFor(runsDir, args.taskId);
          let gate = loadGate(file);
          if (!gate) gate = createGate({ id: args.taskId, level, firstDispatch: args.firstDispatch !== false });
          gate.level = level;
          gate.briefHash = hashText(args.brief);
          gate.brief = args.brief;
          gate.task = args.task || gate.task || '';
          if (gate.status === 'passed' || gate.status === 'dispatched') {
            return { ok: true, taskId: args.taskId, passed: true, gate: gateStatus(gate), note: 'already passed' };
          }
          const pool = await buildPoolSnapshot();
          const idle = Object.values(pool).filter((w) => w.enabled && w.health && w.health.reachable && !w.health.busy);
          const activeRound = gate.activeRound ? (gate.rounds || []).find((r) => r.id === gate.activeRound) : null;
          let chosen;
          if (activeRound) {
            // Resume: appendReviewRound requires every originally assigned reviewer.
            chosen = activeRound.reviewerIds.slice();
            const unavailable = chosen.filter((id) => !resolveWorker(id));
            if (unavailable.length) return { ok: false, blocked: true, taskId: args.taskId, gate: gateStatus(gate), error: '中断轮次的审核工人不可用：' + unavailable.join(',') };
          } else {
            const specified = Array.isArray(args.workers) ? args.workers.filter((id) => idle.some((w) => w.id === id)) : [];
            chosen = (specified.length ? specified : idle.map((w) => w.id)).filter((v, i, a) => a.indexOf(v) === i).slice(0, 2);
          }
          saveGate(file, gate);
          if (chosen.length < 2) {
            return { ok: false, blocked: true, taskId: args.taskId, gate: gateStatus(gate), error: '需要 2 个不同的空闲工人作为审核者；当前可用：' + (chosen.join(', ') || '无') };
          }
          const result = await runReviewRounds({
            gate, task: args.task || args.brief, plan: { classification: { level }, brief: args.brief }, workers: chosen, maxRounds: 2, file,
            sendReview: async (worker, request, round) => {
              const t = resolveWorker(worker);
              let res;
              try { res = await serialize(worker, () => ask(t.adapter, t.port, request, { waitMs: args.waitMs || 180000 })); }
              catch (e) { return { worker, verdict: 'REJECT', reply: 'review call failed: ' + String((e && e.message) || e) }; }
              if (res && res.ok) { try { (await import('./lib/quota.js')).recordUsage(worker, await usageOf(res, 'review', { round })); } catch {} }
              const text = String((res && res.reply) || '');
              const m = /^VERDICT:\s*(APPROVE|REJECT)/im.exec(text);
              return { worker, verdict: m ? m[1] : 'REJECT', reply: text.slice(0, 4000), timedOut: !!(res && res.timedOut) };
            },
          });
          return { ok: true, taskId: args.taskId, passed: result.passed, gate: gateStatus(result.gate), rounds: result.history.map((h) => ({ round: h.round, status: h.status, approvals: h.tally.approvals, votes: h.tally.votes.map((v) => ({ reviewer: v.reviewer, verdict: v.verdict })) })) };
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'ttx_gate',
      description:
        '只读查询某个 taskId 的审核门禁：当前状态、审核轮次、每轮投票、是否允许派发、是否有中断待恢复轮次。审核超时或进程重启后先用它查看，再决定是否重新 ttx_review。',
      parameters: {
        type: 'object',
        properties: { taskId: { type: 'string', description: '任务 ID', required: true } },
        required: ['taskId'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        try {
          const file = gateFileFor(runsDir, args.taskId);
          const gate = loadGate(file);
          if (!gate) return { ok: false, error: '门禁不存在：' + args.taskId };
          return {
            ok: true,
            taskId: args.taskId,
            gate: gateStatus(gate),
            resumable: !!gate.activeRound,
            rounds: (gate.rounds || []).map((r) => ({
              round: r.index,
              status: r.status,
              reviewers: (r.reviewers || []).map((v) => ({ worker: v.worker, verdict: v.verdict, replyHead: String(v.reply || '').slice(0, 300) })),
            })),
          };
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'ttx_retry',
      description:
        '换人重试：当某工人卡住/做不了（ttx_ask 超时无回复、或工人回复表示无法完成）时调用。自动从池中排除失败工人、按能力+成本+额度选出下一个空闲工人，用门禁里保存的原 brief 重新派发；记录到门禁 retries 与额度台账。重任务可能超过 1 小时，因此不暴露等待时长参数、不设 5 分钟短超时（内部只有 24 小时安全上限）。若已无可换工人返回 exhausted:true。',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: '任务 ID（必须已有门禁与保存的 brief）', required: true },
          failedWorker: { type: 'string', description: '失败/卡住的工人 id', required: true },
          reason: { type: 'string', description: '失败或卡住的证据/原因（写入门禁 retries）' },
        },
        required: ['taskId', 'failedWorker'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        try {
          const file = gateFileFor(runsDir, args.taskId);
          const gate = loadGate(file);
          if (!gate) return { ok: false, error: '门禁不存在：' + args.taskId };
          if (!gate.brief) return { ok: false, error: '门禁没有保存 brief（需重新 ttx_plan/ttx_review）' };
          { const auth = authorizeDispatch(gate, args.taskId); if (!auth.allowed) return { ok: false, blocked: true, taskId: args.taskId, error: '门禁未通过，禁止重试派发：' + auth.reason, gate: auth.status }; }
          const { chooseRetryWorker } = await import('./lib/failover.js');
          const { buildQuotaView } = await import('./lib/quota.js');
          const { readMatrix } = await import('./lib/capability.js');
          const pool = await buildPoolSnapshot();
          const excluded = (gate.retries || []).map((r) => r.failedWorker);
          const routing = chooseRetryWorker(pool, gate.task || gate.brief, args.failedWorker, buildQuotaView(), readMatrix(), excluded);
          if (!routing.worker) {
            return { ok: false, exhausted: true, taskId: args.taskId, excluded: [...excluded, args.failedWorker], error: '没有可替换的空闲工人' };
          }
          const t = resolveWorker(routing.worker);
          if (!t) return { ok: false, error: '目标工人不可用：' + routing.worker };
          // Heavy tasks can take well over an hour: wait on actual completion, not a 5-minute cutoff.
          const r = await serialize(routing.worker, () => ask(t.adapter, t.port, gate.brief, { waitMs: 24 * 60 * 60 * 1000 }));
          gate.retries = gate.retries || [];
          gate.retries.push({ failedWorker: args.failedWorker, reason: String(args.reason || '').slice(0, 500), replacement: routing.worker, at: new Date().toISOString(), sent: !!(r && r.ok) });
          if (r && r.ok) {
            saveGate(file, markDispatched(gate, routing.worker, r));
            try { (await import('./lib/quota.js')).recordUsage(routing.worker, await usageOf(r, 'retry', { replaces: args.failedWorker })); } catch {}
          } else {
            saveGate(file, gate);
          }
          return { ok: !!(r && r.ok), taskId: args.taskId, worker: routing.worker, routing, result: r, retries: gate.retries };
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'ttx_queue',
      description:
        '持久化任务队列（按每日可消耗额度排序）：action=add 入队（task 必填、id 可选、priority 可选）；action=list 列出按「匹配工人额度过期紧迫度 → 成本档 → 优先级 → 分级」排序的待办；action=remove 移除（id）；action=dispatch 自动派发（id 必填）：先 ttx_plan 建单，T2 首次/T3 自动 ttx_review 双工人审核，通过后 ttx_ask 派发；若超时且无回复则自动换人 ttx_retry 一次。成功/失败状态写回队列。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'list | add | remove | dispatch', required: true },
          id: { type: 'string', description: '任务 ID（add 可选，remove/dispatch 必填）' },
          task: { type: 'string', description: '任务描述（add 必填）' },
          priority: { type: 'number', description: '优先级，数字越大越优先（可选，默认 0）' },
          firstDispatch: { type: 'boolean', description: 'dispatch：是否首次派发（默认 true；T2 首次需要审核）' },
          waitMs: { type: 'number', description: 'dispatch：等待工人回复毫秒数（默认 300000）' },
          reviewWaitMs: { type: 'number', description: 'dispatch：审核时每个审核者等待毫秒数（默认 180000）' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        try {
          const { readQueue, writeQueue, enqueue, removeTask, rankQueue, resolveQueueFile } = await import('./lib/task-queue.js');
          const file = resolveQueueFile();
          let queue = readQueue(file);
          if (args.action === 'add') {
            queue = enqueue(queue, { id: args.id, task: args.task, priority: args.priority });
            writeQueue(queue, file);
            return { ok: true, added: queue.items[queue.items.length - 1], size: queue.items.length };
          }
          if (args.action === 'remove') {
            if (!args.id) return { ok: false, error: 'id is required for remove' };
            queue = removeTask(queue, args.id);
            writeQueue(queue, file);
            return { ok: true, size: queue.items.length };
          }
          if (args.action === 'list' || !args.action) {
            const { buildQuotaView } = await import('./lib/quota.js');
            const { readMatrix } = await import('./lib/capability.js');
            const pool = await buildPoolSnapshot();
            const items = rankQueue(queue, pool, buildQuotaView(), readMatrix());
            return { ok: true, size: items.length, items };
          }
          if (args.action === 'dispatch') {
            const item = queue.items.find((x) => x.id === args.id);
            if (!item) return { ok: false, error: 'task not found: ' + args.id };
            const find = (n) => toolDefs.find((t) => t.name === n);
            const setStatus = (status, extra = {}) => {
              queue = readQueue(file);
              queue.items = queue.items.map((x) => (x.id === item.id ? { ...x, status, ...extra } : x));
              writeQueue(queue, file);
            };
            const plan = await find('ttx_plan').execute({ task: item.task, taskId: item.id, firstDispatch: args.firstDispatch !== false });
            if (!plan || !plan.ok) { setStatus('plan_failed'); return { ok: false, stage: 'plan', taskId: item.id, error: plan && plan.error }; }
            let gate = plan.gate;
            if (!gate || !gate.dispatchAllowed) {
              const rev = await find('ttx_review').execute({ taskId: item.id, brief: plan.brief, task: item.task, firstDispatch: args.firstDispatch !== false, waitMs: args.reviewWaitMs || 180000 });
              gate = (rev && rev.gate) || gate;
              if (!rev || !rev.ok || !rev.passed) {
                setStatus('review_blocked');
                return { ok: false, stage: 'review', taskId: item.id, passed: false, gate, review: rev && (rev.rounds || rev.error), error: (rev && rev.error) || '审核未通过' };
              }
            }
            const ask = await find('ttx_ask').execute({ worker: plan.routing.worker, taskId: item.id, text: plan.brief, waitMs: args.waitMs || 300000 });
            let finalAsk = ask;
            let finalWorker = plan.routing.worker;
            let retried = null;
            if (ask && ask.ok && ask.timedOut && !ask.reply) {
              retried = await find('ttx_retry').execute({ taskId: item.id, failedWorker: plan.routing.worker, reason: 'ttx_queue dispatch: timed out without reply' });
              if (retried && retried.ok) { finalAsk = retried.result; finalWorker = retried.worker; }
            }
            const ok = !!(finalAsk && finalAsk.ok);
            setStatus(ok ? 'dispatched' : 'dispatch_failed', { worker: finalWorker, dispatchedAt: new Date().toISOString(), reply: String((finalAsk && finalAsk.reply) || '').slice(0, 500) });
            return { ok, stage: ok ? 'dispatched' : 'stalled', taskId: item.id, worker: finalWorker, routing: plan.routing, classification: plan.classification, result: finalAsk, retried: retried ? { ok: retried.ok, worker: retried.worker } : null, gate };
          }
          return { ok: false, error: 'unknown action: ' + args.action };
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'ttx_enable',
      description: '把工人加入池子（按 id 启用，如 workbuddy / doubao / minimax）。',
      parameters: {
        type: 'object',
        properties: { worker: { type: 'string', required: true } },
        required: ['worker'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        if (!getAdapter(args.worker)) return { ok: false, error: `未知工人：${args.worker}（适配器尚未实现）` };
        const workers = readWorkers();
        workers[args.worker] = { ...(workers[args.worker] || {}), enabled: true };
        writeWorkers(workers);
        return { ok: true, enabled: workers[args.worker].enabled };
      },
    },
    {
      name: 'ttx_disable',
      description: '把工人移出池子（按 id 停用）；不影响其客户端进程与登录态。',
      parameters: {
        type: 'object',
        properties: { worker: { type: 'string', required: true } },
        required: ['worker'],
        additionalProperties: false,
      },
      output: { schema: OBJECT_OUTPUT, render: (_args, value) => renderText(value) },
      execute: async (args) => {
        if (!state.enabled) return OFF_RESULT();
        if (!getAdapter(args.worker)) return { ok: false, error: `未知工人：${args.worker}` };
        const workers = readWorkers();
        workers[args.worker] = { ...(workers[args.worker] || {}), enabled: false };
        writeWorkers(workers);
        return { ok: true, enabled: workers[args.worker].enabled };
      },
    },
  ];

  const disposeTools = () => {
    const disposers = activeDisposers;
    activeDisposers = [];
    for (const dispose of disposers) {
      try {
        if (typeof dispose === 'function') dispose();
      } catch (error) {
        console.warn('[dsh-tongtianxia] 注销工具失败:', (error && error.message) || error);
      }
    }
  };
  if (isAgent) {
    // Preset-scoped mode: every ttx_* tool is always registered for Agents using this preset.
    activeDisposers = toolDefs.map((definition) => ctx.tools.register(definition));
    ctx.effect(() => () => disposeTools());
  }

  if (!isAgent) {
    // Host mode: panel/bridge only. ttx_* tools are NOT registered globally; they live in the preset.
    const setEnabled = async (next) => {
      const value = writeState(next, stateFile);
      state.enabled = value.enabled;
      return { enabled: state.enabled };
    };
    ctx.inject(['webServer'], (svcCtx) => {
    try {
      const webServer = svcCtx.get('webServer');
      if (!webServer || typeof webServer.register !== 'function') return;
      const handle = createApiHandler({
        getEnabled: () => state.enabled,
        setEnabled: async (next) => setEnabled(next),
        getPool: () => buildPoolView(),
        getQuota: async () => {
          const { buildQuotaView } = await import('./lib/quota.js');
          return buildQuotaView();
        },
        getScan: () => scanInstalledApps(),
        getAutoClaim: () => readAutoClaim(autoClaimFile),
        setAutoClaim: async (patch) => writeAutoClaim(autoClaimFile, { ...readAutoClaim(autoClaimFile), ...patch }),
        getWatchdog: () => readWatchdog(watchdogFile),
        setWatchdog: async (patch) => { const clean = normalizeWatchdogPatch(patch || {}); const cur = readWatchdog(watchdogFile); return writeWatchdog(watchdogFile, { ...cur, ...clean }); },
        getStartup: async () => ({ ...startupState, autoStart: autoStartOnBoot }),
        onAction: async (body) => {
          const type = String(body.type || '');
          const id = String(body.worker || '');
          const adapter = getAdapter(id);
          if (!adapter) return { ok: false, error: '未知应用：' + id };
          if (type === 'connect') {
            try {
              const workers = readWorkers();
              const port = Number(workers[id]?.port) || 9333;
              const launched = await launchApp(adapter, port);
              const st = await bridgeStatus(adapter, port);
              return { ok: !!(st && st.ok && st.reachable), worker: id, launched: !!launched?.launched, alreadyRunning: !!launched?.alreadyRunning, status: st.ok ? { reachable: true, busy: !!st.ui?.busy, state: st.ui?.state } : { reachable: false, error: st.error } };
            } catch (error) {
              return { ok: false, worker: id, error: String((error && error.message) || error) };
            }
          }
          if (type === 'checkin') {
            return await runZaobaCheckin(id);
          }
          return { ok: false, error: 'unknown action: ' + type };
        },
      });
      svcCtx.effect(() =>
        webServer.register({
          kind: 'prefix',
          path: '/ttx-bridge/api',
          handler: (req, res) => handle(req, res, '/ttx-bridge/api'),
        }),
      );
    } catch (error) {
      console.warn('[dsh-tongtianxia] 状态接口注册失败:', (error && error.message) || error);
    }
  });
  }
}