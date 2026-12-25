/**
 * Generic CDP bridge core for dsh-tongtianxia (一统天下).
 *
 * Drives any Chromium/Electron desktop AI client over Chrome DevTools Protocol:
 * connect -> snapshot -> clear composer -> insertText -> verify -> click send ->
 * wait for a stable, non-placeholder reply -> read messages back.
 *
 * An adapter supplies: page matcher (which /json/list page to drive),
 * selectors (composer / send / stop / new-chat / message nodes) and a launch
 * spec (exe discovery, process name, port argument). Adding a new worker = one
 * adapter file + one registry entry; this core never changes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MAX_WAIT_MS = 24 * 60 * 60 * 1000; // safety ceiling for answers that take hours
const clampInt = (value, fallback, min, max) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
};

export const DEFAULT_CONFIG = Object.freeze({
  port: 9333,
  waitMs: 300000,
  readLimit: 30,
  launchWaitMs: 45000,
  pollMs: 1000,
  stablePolls: 3,
});

export function resolveConfig(raw = {}) {
  const env = process.env;
  return {
    port: clampInt(raw.port ?? env.DSH_TTX_PORT, DEFAULT_CONFIG.port, 1, 65535),
    exe: String(raw.exe || env.DSH_TTX_EXE || ''),
    installRoot: String(raw.installRoot || env.DSH_TTX_INSTALL_ROOT || ''),
    waitMs: clampInt(raw.waitMs, DEFAULT_CONFIG.waitMs, 1000, MAX_WAIT_MS),
    readLimit: clampInt(raw.readLimit, DEFAULT_CONFIG.readLimit, 1, 200),
    launchWaitMs: clampInt(raw.launchWaitMs, DEFAULT_CONFIG.launchWaitMs, 3000, 180000),
    pollMs: clampInt(raw.pollMs, DEFAULT_CONFIG.pollMs, 250, 5000),
    stablePolls: clampInt(raw.stablePolls, DEFAULT_CONFIG.stablePolls, 1, 20),
  };
}

// ---------------------------------------------------------------------------
// CDP transport
// ---------------------------------------------------------------------------

async function fetchJson(url, timeoutMs) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function probeCdp(port, timeoutMs = 2000) {
  try {
    return await fetchJson(`http://127.0.0.1:${port}/json/version`, timeoutMs);
  } catch {
    return null;
  }
}

async function findPage(port, matchPage, waitMs = 4000) {
  const started = Date.now();
  let lastError;
  do {
    try {
      const list = await fetchJson(`http://127.0.0.1:${port}/json/list`, 3000);
      const pages = list.filter((target) => target && target.type === 'page');
      const page = pages.find(matchPage);
      if (page && page.webSocketDebuggerUrl) return page;
      lastError = new Error('目标页面尚未加载');
    } catch (error) {
      lastError = error;
    }
    await sleep(300);
  } while (Date.now() - started < waitMs);
  throw new Error(`无法连接本机客户端的 CDP 端口 ${port}：${String((lastError && lastError.message) || lastError)}。`);
}

async function withPage(port, matchPage, fn, waitMs = 4000) {
  if (typeof globalThis.WebSocket !== 'function') {
    throw new Error('当前 DSH 运行时没有全局 WebSocket（需要 Node 22.4 及以上）。');
  }
  const target = await findPage(port, matchPage, waitMs);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP WebSocket 连接超时')), 5000);
    socket.addEventListener(
      'open',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    socket.addEventListener(
      'error',
      () => {
        clearTimeout(timer);
        reject(new Error('CDP WebSocket 连接失败'));
      },
      { once: true },
    );
  });
  let seq = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  });
  socket.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('CDP 连接已关闭'));
    pending.clear();
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (socket.readyState !== 1) {
        reject(new Error('CDP 连接不可用'));
        return;
      }
      const id = ++seq;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description || result.exceptionDetails.text || '页面脚本执行失败',
      );
    }
    return result.result ? result.result.value : undefined;
  };
  try {
    return await fn({ send, evaluate, target });
  } finally {
    try {
      socket.close();
    } catch {
      /* already closed */
    }
  }
}

// ---------------------------------------------------------------------------
// Page inspection (selectors come from the adapter)
// ---------------------------------------------------------------------------

const PLACEHOLDER_RE =
  /^(?:正在思考|思考中|正在工作中|正在生成|正在处理|等待模型响应|等待响应|正在等待|执行中|正在执行|加载中|正在分析中?|正在搜索|正在调用工具)[。.…！!\s]*$/;

export function isPlaceholder(text) {
  const collapsed = String(text || '').replace(new RegExp('\\s+', 'g'), '');
  if (!collapsed) return true;
  return PLACEHOLDER_RE.test(collapsed);
}

function snapshotExpr(selectors) {
  return `(() => {
    const S = ${JSON.stringify(selectors)};
    const norm = (v) => String(v == null ? '' : v).replace(new RegExp('\\u200b', 'g'), '').trim();
    const input = document.querySelector(S.INPUT);
    const sendButton = document.querySelector(S.SEND);
    const stopButton = document.querySelector(S.STOP);
    const cards = [...document.querySelectorAll(S.AGENT_CARD)];
    const users = [...document.querySelectorAll(S.USER_MSG)];
    const readCard = (card) => {
      const body = card.querySelector(S.ANSWER) || card.querySelector(S.ANSWER_FALLBACK);
      return norm(body ? body.innerText : '');
    };
    const params = (el) => {
      const out = {};
      try {
        const p = new URLSearchParams(el.getAttribute('dt-params') || '');
        for (const k of ['conversation_id', 'response_id', 'trace_id', 'task_id']) {
          const v = p.get(k);
          if (v) out[k] = v;
        }
      } catch {}
      return out;
    };
    const disabled = sendButton
      ? sendButton.disabled === true ||
        sendButton.getAttribute('aria-disabled') === 'true' ||
        String(sendButton.className || '').toLowerCase().includes('disabled')
      : null;
    const last = cards.length ? cards[cards.length - 1] : null;
    const isVisible = (el) => !!el && el.getClientRects().length > 0 && el.offsetWidth > 0 && el.offsetHeight > 0;
    const lazySend = !!S.LAZY_SEND;
    const stopVisible = isVisible(stopButton);
    const sendVisible = isVisible(sendButton);
    // Some clients keep the send button in the DOM while generating; a visible stop
    // button is the authoritative busy signal.
    const state = stopVisible ? 'busy' : sendVisible || (lazySend && !!input) ? 'idle' : 'unknown';
    return {
      url: location.href,
      title: document.title,
      ready: !!input && (!!sendButton || !!stopButton || lazySend),
      composer: input ? { found: true, text: input.tagName === 'TEXTAREA' || input.tagName === 'INPUT' ? norm(input.value) : norm(input.innerText) } : { found: false },
      sendButton: sendButton ? { found: true, disabled } : { found: false },
      stopButton: { found: !!stopButton, visible: stopVisible },
      busy: state === 'busy',
      state,
      counts: { users: users.length, agents: cards.length },
      lastAgent: last ? { text: readCard(last), usageText: norm(last.innerText).slice(0, 800), ...params(last) } : null,
    };
  })()`;
}

function readExpr(selectors) {
  return `((limit) => {
    const S = ${JSON.stringify(selectors)};
    const norm = (v) => String(v == null ? '' : v).replace(new RegExp('\\u200b', 'g'), '').trim();
    const nodes = [...document.querySelectorAll(S.USER_MSG + ',' + S.AGENT_CARD)];
    return {
      total: nodes.length,
      items: nodes.slice(-limit).map((node) => {
        if (node.matches(S.USER_MSG)) {
          const bubble = node.querySelector(S.USER_BUBBLE) || node;
          return { role: 'user', text: norm(bubble.innerText) };
        }
        const body = node.querySelector(S.ANSWER) || node.querySelector(S.ANSWER_FALLBACK);
        const out = { role: 'assistant', text: norm(body ? body.innerText : '') };
        try {
          const p = new URLSearchParams(node.getAttribute('dt-params') || '');
          const responseId = p.get('response_id');
          const conversationId = p.get('conversation_id');
          if (responseId) out.responseId = responseId;
          if (conversationId) out.conversationId = conversationId;
        } catch {}
        return out;
      }),
    };
  })`;
}

function preview(value, max = 200) {
  if (typeof value !== 'string') return value;
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function summarizeUi(ui) {
  const agent = ui.lastAgent || null;
  return {
    page: { title: ui.title || '', url: ui.url || '' },
    composer: { found: !!ui.composer?.found, empty: !(ui.composer && ui.composer.text) },
    sendButton: { found: !!ui.sendButton?.found, disabled: ui.sendButton ? ui.sendButton.disabled === true : null },
    stopButton: { found: !!ui.stopButton?.found },
    ready: !!ui.ready,
    busy: !!ui.busy,
    state: ui.state || 'unknown',
    counts: { users: (ui.counts && ui.counts.users) || 0, agents: (ui.counts && ui.counts.agents) || 0 },
    lastAgent: agent
      ? {
          text: preview(agent.text, 300) || '',
          usageText: agent.usageText || '',
          responseId: agent.response_id || null,
          conversationId: agent.conversation_id || null,
        }
      : null,
  };
}

export async function readUi(adapter, port, waitMs = 4000) {
  return withPage(port, adapter.pageMatcher, async ({ evaluate }) =>
    evaluate(snapshotExpr(adapter.selectors)), waitMs);
}

export async function status(adapter, port) {
  const version = await probeCdp(port, 2000);
  if (!version) {
    return {
      ok: false,
      reachable: false,
      port,
      error: `客户端 CDP 端口 ${port} 不可达；可能未启动或未带调试端口。可调用 ttx_launch 启动。`,
    };
  }
  const ui = await readUi(adapter, port, 5000);
  return { ok: true, reachable: true, port, browser: version.Browser || null, ui: summarizeUi(ui) };
}

/** Soft-cancel a stuck generation: click the visible stop button (mouse or JS), else send Escape. */
export async function cancelGeneration(adapter, port) {
  return withPage(port, adapter.pageMatcher, async ({ send, evaluate }) => {
    let clicked = false;
    try {
      const pt = await evaluate(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(adapter.selectors.STOP || '')})]; const el = els.find((x) => { const r = x.getBoundingClientRect(); return r.width > 2 && r.height > 2; }); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      if (pt) {
        if (adapter.useJsClick) {
          await evaluate(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(adapter.selectors.STOP || '')})]; const el = els.find((x) => { const r = x.getBoundingClientRect(); return r.width > 2 && r.height > 2; }); if (!el) return false; el.click(); return true; })()`);
        } else {
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        }
        clicked = true;
      }
    } catch { /* fall through to Escape */ }
    if (!clicked) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }
    return { ok: true, clicked };
  }, 2500);
}

export async function readMessages(adapter, port, limit = DEFAULT_CONFIG.readLimit) {
  const count = clampInt(limit, DEFAULT_CONFIG.readLimit, 1, 200);
  return withPage(port, adapter.pageMatcher, async ({ evaluate }) => {
    const data = await evaluate(`(${readExpr(adapter.selectors)})(${JSON.stringify(count)})`);
    const messages = Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : [];
    const total = Array.isArray(data) ? messages.length : data && typeof data.total === 'number' ? data.total : messages.length;
    return {
      ok: true,
      port,
      total,
      count: messages.length,
      truncated: total > messages.length,
      messages,
    };
  });
}

// ---------------------------------------------------------------------------
// Typing / sending / waiting
// ---------------------------------------------------------------------------

async function clearComposer(send) {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    modifiers: 2,
    key: 'a',
    code: 'KeyA',
    windowsVirtualKeyCode: 65,
  });
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    modifiers: 2,
    key: 'a',
    code: 'KeyA',
    windowsVirtualKeyCode: 65,
  });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
}

const collapse = (value) => String(value || '').replace(new RegExp('\\s+', 'g'), ' ').trim();

async function waitIdle(evaluate, selectors, timeoutMs = 30000) {
  const started = Date.now();
  let ui = await evaluate(snapshotExpr(selectors));
  while (ui.busy && Date.now() - started < timeoutMs) {
    await sleep(500);
    ui = await evaluate(snapshotExpr(selectors));
  }
  if (ui.busy) {
    throw new Error('客户端正在处理上一条任务；请等待完成，或稍后读取结果。');
  }
  return ui;
}

async function sendInPage(send, evaluate, adapter, message, options) {
  const selectors = adapter.selectors;
  const waitMs = clampInt(options.waitMs, DEFAULT_CONFIG.waitMs, 1000, MAX_WAIT_MS);
  const pollMs = clampInt(options.pollMs, DEFAULT_CONFIG.pollMs, 250, 5000);
  const stablePolls = clampInt(options.stablePolls, DEFAULT_CONFIG.stablePolls, 1, 20);

  let ui = await evaluate(snapshotExpr(selectors));
  if (!ui.composer.found) {
    throw new Error('页面中未找到输入框；界面可能未加载完成或版本改版，请先运行 ttx_status。');
  }
  ui = await waitIdle(evaluate, selectors, options.idleWaitMs ?? 30000);
  if (!ui.sendButton.found && !adapter.lazySend) {
    throw new Error('未找到发送按钮，且页面不处于生成状态；界面可能未加载完成或版本改版。');
  }

  let focused;
  if (adapter.focusClick) {
    // Some clients (e.g. AutoClaw) only commit typed text when the textarea got a real pointer click.
    const pt = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selectors.INPUT)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!pt) throw new Error('无法定位输入框');
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    await sleep(250);
    focused = await evaluate(`(() => document.querySelector(${JSON.stringify(selectors.INPUT)}) === document.activeElement)()`);
  } else {
    focused = await evaluate(
      `(() => { const el = document.querySelector(${JSON.stringify(selectors.INPUT)}); if (!el) return false; el.focus(); return true; })()`,
    );
  }
  if (!focused) throw new Error('无法聚焦输入框');
  if (ui.composer.text) {
    await clearComposer(send);
    await sleep(150);
  }

  await send('Input.insertText', { text: message });
  await sleep(400);
  let typed = await evaluate(snapshotExpr(selectors));
  if (collapse(typed.composer.text) !== collapse(message)) {
    await clearComposer(send);
    throw new Error('输入框中的内容与要发送的任务不一致，已取消发送以免发错任务。');
  }

  const button = await evaluate(`(() => {
    const b = [...document.querySelectorAll(${JSON.stringify(selectors.SEND)})].find(
      (x) => x.disabled !== true && x.getAttribute('aria-disabled') !== 'true' && x.getAttribute('data-disabled') !== 'true' && getComputedStyle(x).pointerEvents !== 'none',
    );
    if (!b) return null;
    const r = b.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!button) {
    await clearComposer(send);
    throw new Error('输入任务后发送按钮仍不可用；未发送。');
  }

  const before = typed;
  if (adapter.useJsClick) {
    // Some clients (e.g. Trae) ignore synthetic CDP mouse clicks on the send button.
    await evaluate(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(selectors.SEND)})].find((x) => x.disabled !== true && x.getAttribute('aria-disabled') !== 'true'); if (!b) return false; b.click(); return true; })()`);
  } else {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: button.x, y: button.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: button.x, y: button.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: button.x, y: button.y, button: 'left', clickCount: 1 });
  }

  const started = Date.now();
  let accepted = false;
  let stable = 0;
  let previousText = '';
  let previousId = '';
  let snapshot = before;
  while (Date.now() - started < waitMs) {
    await sleep(pollMs);
    snapshot = await evaluate(snapshotExpr(selectors));
    if (!accepted) {
      accepted =
        snapshot.counts.users > before.counts.users ||
        snapshot.counts.agents > before.counts.agents ||
        (snapshot.busy && snapshot.composer.found && snapshot.composer.text === '');
    }
    if (snapshot.counts.agents > before.counts.agents && snapshot.lastAgent) {
      const agent = snapshot.lastAgent;
      const responseId = agent.response_id || '';
      if (agent.text && !isPlaceholder(agent.text) && !snapshot.busy) {
        if (agent.text === previousText && responseId === previousId) stable += 1;
        else {
          stable = 0;
          previousText = agent.text;
          previousId = responseId;
        }
        if (stable >= stablePolls) {
          return {
            ok: true,
            sent: true,
            timedOut: false,
            reply: agent.text,
            usageText: agent.usageText || '',
            responseId: agent.response_id || null,
            conversationId: agent.conversation_id || null,
            agents: snapshot.counts.agents,
            users: snapshot.counts.users,
            waitedMs: Date.now() - started,
          };
        }
      } else {
        stable = 0;
        previousText = agent.text || '';
        previousId = responseId;
      }
    }
  }
  const agentAdded = snapshot.counts.agents > before.counts.agents;
  const agent = agentAdded ? snapshot.lastAgent : null;
  const partialReply = agent && agent.text && !isPlaceholder(agent.text) ? agent.text : null;
  return {
    ok: accepted,
    sent: accepted,
    timedOut: true,
    ...(accepted ? {} : { error: '点击发送后未观察到新的用户消息或助手卡片，发送可能未生效。' }),
    reply: partialReply,
    usageText: agent ? agent.usageText || '' : '',
    responseId: agent ? agent.response_id || null : null,
    conversationId: agent ? agent.conversation_id || null : null,
    agents: snapshot.counts.agents,
    users: snapshot.counts.users,
    waitedMs: Date.now() - started,
    hint: accepted
      ? '任务已发送但等待回复超时，客户端可能仍在执行；稍后可读取当前会话，不要立刻重复发送同一任务。'
      : '未能确认任务已发送；请先运行 ttx_status 查看界面状态，再决定是否重试。',
  };
}

export async function sendMessage(adapter, port, message, options = {}) {
  const body = typeof message === 'string' ? message : '';
  if (!body.trim()) throw new Error('text 不能为空');
  const resolved = resolveConfig(options);
  return withPage(port, adapter.pageMatcher, async ({ send, evaluate }) =>
    sendInPage(send, evaluate, adapter, body, resolved));
}

async function newChatInPage(send, evaluate, adapter, waitMs = 12000) {
  if (adapter.newChatHotkey) {
    await evaluate(`document.body.focus(); true`);
    const hk = adapter.newChatHotkey;
    await send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: hk.modifiers, key: hk.key, code: hk.code, windowsVirtualKeyCode: hk.windowsVirtualKeyCode });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: hk.modifiers, key: hk.key, code: hk.code, windowsVirtualKeyCode: hk.windowsVirtualKeyCode });
  } else {
    const clicked = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(adapter.selectors.NEW_CHAT)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!clicked) throw new Error('未找到「新建对话」按钮；界面可能改版。');
  }
  const started = Date.now();
  let ui = null;
  while (Date.now() - started < waitMs) {
    await sleep(250);
    ui = await evaluate(snapshotExpr(adapter.selectors));
    if (ui.composer.found && (ui.sendButton.found || adapter.lazySend) && ui.counts.users === 0 && ui.counts.agents === 0) {
      return { ok: true, created: true, ui: summarizeUi(ui), waitedMs: Date.now() - started };
    }
  }
  throw new Error(
    `已点击「新建对话」，但会话未在预期时间内清空（users=${ui?.counts?.users ?? '?'}, agents=${ui?.counts?.agents ?? '?'}）。`,
  );
}

export async function newChat(adapter, port) {
  return withPage(port, adapter.pageMatcher, async ({ send, evaluate }) => newChatInPage(send, evaluate, adapter));
}

export async function ask(adapter, port, message, options = {}) {
  const body = typeof message === 'string' ? message : '';
  if (!body.trim()) throw new Error('text 不能为空');
  const resolved = resolveConfig(options);
  return withPage(port, adapter.pageMatcher, async ({ send, evaluate }) => {
    const created = await newChatInPage(send, evaluate, adapter);
    const result = await sendInPage(send, evaluate, adapter, body, resolved);
    return { ...result, newChat: true, newChatWaitedMs: created.waitedMs };
  });
}

// ---------------------------------------------------------------------------
// Launch / restart with the debugging port (adapter supplies launch spec)
// ---------------------------------------------------------------------------

function findExe(launchSpec, config) {
  if (config.exe) return config.exe;
  if (!launchSpec || !launchSpec.installRoot) return '';
  try {
    if (launchSpec.flatExe) {
      const direct = path.join(launchSpec.installRoot, launchSpec.exeName || 'app.exe');
      if (fs.existsSync(direct)) return direct;
    }
    const dirs = fs
      .readdirSync(launchSpec.installRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[0-9]/.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const dir of dirs) {
      const exe = path.join(launchSpec.installRoot, dir, launchSpec.exeName || 'Marvis.exe');
      if (fs.existsSync(exe)) return exe;
    }
  } catch {
    /* fall through */
  }
  return '';
}

async function listRunning(processName) {
  try {
    const { stdout } = await execFileAsync('tasklist', ['/FI', `IMAGENAME eq ${processName}`, '/FO', 'CSV', '/NH'], {
      windowsHide: true,
      timeout: 8000,
    });
    return String(stdout)
      .split(new RegExp('\\r?\\n', 'g'))
      .filter((line) => line.includes('"' + processName + '"'));
  } catch {
    return [];
  }
}

async function waitReady(adapter, port, timeoutMs) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeoutMs) {
    const version = await probeCdp(port, 1500);
    if (version) {
      try {
        const ui = await readUi(adapter, port, 1500);
        if (ui.ready) return { version, ui };
        lastError = new Error('客户端已启动，但对话界面尚未就绪');
      } catch (error) {
        lastError = error;
      }
    }
    await sleep(500);
  }
  throw lastError || new Error('等待调试端口超时');
}

export async function launchApp(adapter, port, rawConfig = {}) {
  const config = resolveConfig({ ...rawConfig, port });
  const launchSpec = adapter.launch || {};
  const existing = await probeCdp(config.port, 2000);
  if (existing) {
    const ui = await readUi(adapter, config.port, 5000);
    return {
      ok: true,
      alreadyRunning: true,
      launched: false,
      port: config.port,
      browser: existing.Browser || null,
      ui: summarizeUi(ui),
    };
  }

  const exe = findExe(launchSpec, config);
  if (!exe || !fs.existsSync(exe)) {
    throw new Error(
      `未找到客户端可执行文件（installRoot=${launchSpec.installRoot || '(未配置)'}, exe=${config.exe || '(未配置)'})。`,
    );
  }
  const running = await listRunning(launchSpec.processName || 'Marvis.exe');
  if (running.length > 0) {
    throw new Error(
      `检测到 ${launchSpec.processName || '客户端'} 已在运行但未开 CDP 调试端口。请先手动完全退出（含托盘），再调用 ttx_launch；本插件不会替你结束进程。`,
    );
  }

  const useEnvPort = !!launchSpec.portEnv;
  const launchArgs = useEnvPort
    ? (Array.isArray(launchSpec.args) ? launchSpec.args : [])
    : [typeof launchSpec.portArg === 'function' ? launchSpec.portArg(config.port) : `--remote-debugging-port=${config.port}`];
  const argLine = launchArgs.join(' ');
  const envLines = useEnvPort ? `set "${launchSpec.portEnv}=${config.port}"\r\n` : '';
  const taskName = `dsh-ttx-launch-${config.port}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const launcher = path.join(os.tmpdir(), `${taskName}.cmd`);
  let schedulerError = null;
  let launchedVia = null;
  // The scheduled-task launcher is written ascii: skip it when the exe path has non-ASCII chars (e.g. 商汤小浣熊.exe) and spawn directly.
  if (/^[\x00-\x7F]*$/.test(exe)) {
  try {
    fs.writeFileSync(
      launcher,
      `@echo off\r\n${envLines}cd /d "${path.dirname(exe)}"\r\nstart "" "${exe}" ${argLine}\r\n`,
      'ascii',
    );
    await execFileAsync('schtasks', ['/delete', '/tn', taskName, '/f'], { windowsHide: true }).catch(() => undefined);
    await execFileAsync(
      'schtasks',
      ['/create', '/tn', taskName, '/tr', `"${launcher}"`, '/sc', 'once', '/st', '23:59', '/f'],
      { windowsHide: true, timeout: 15000 },
    );
    await execFileAsync('schtasks', ['/run', '/tn', taskName], { windowsHide: true, timeout: 15000 });
    launchedVia = 'schtasks';
  } catch (error) {
    schedulerError = error;
  }
  }

  if (!launchedVia) {
    let spawnError = null;
    const childEnv = { ...process.env };
    if (launchSpec.stripElectronEnv) {
      delete childEnv.ELECTRON_RUN_AS_NODE;
      delete childEnv.NODE_OPTIONS;
    }
    if (useEnvPort) childEnv[launchSpec.portEnv] = String(config.port);
    const child = spawn(exe, launchArgs, {
      cwd: path.dirname(exe),
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      env: childEnv,
    });
    child.on('error', (error) => {
      spawnError = error;
    });
    child.unref();
    await sleep(400);
    if (spawnError) {
      throw new Error(
        `无法启动客户端：计划任务方式失败（${String(schedulerError?.message || schedulerError)}），直接启动也失败（${spawnError.message}）。`,
      );
    }
    launchedVia = 'spawn';
  }

  const started = Date.now();
  try {
    const ready = await waitReady(adapter, config.port, config.launchWaitMs);
    return {
      ok: true,
      alreadyRunning: false,
      launched: true,
      method: launchedVia,
      port: config.port,
      exe,
      browser: ready.version.Browser || null,
      ui: summarizeUi(ready.ui),
      waitedMs: Date.now() - started,
    };
  } catch (error) {
    throw new Error(`已尝试启动客户端（${exe}），但 ${config.launchWaitMs}ms 内未就绪：${error.message}`);
  } finally {
    await execFileAsync('schtasks', ['/delete', '/tn', taskName, '/f'], { windowsHide: true }).catch(() => undefined);
    fs.rmSync(launcher, { force: true });
  }
}