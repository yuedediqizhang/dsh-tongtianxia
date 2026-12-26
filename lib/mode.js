/**
 * Persistent global switch for 一统天下 (profile-wide).
 * State lives in the DSH profile data directory so every session, subagent
 * and browser tab sees the same value.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function resolveStateFile(env = process.env) {
  const profileDir =
    env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', env.DSH_PROFILE || 'desktop');
  return path.join(profileDir, 'data', 'dsh-tongtianxia', 'state.json');
}

export function readState(file = resolveStateFile()) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { enabled: data && data.enabled === true };
  } catch {
    return { enabled: false };
  }
}

export function writeState(enabled, file = resolveStateFile()) {
  const value = { enabled: enabled === true, updatedAt: new Date().toISOString() };
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return { enabled: value.enabled };
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sameOrigin(req) {
  const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : '';
  if (!origin) return true;
  try {
    return new URL(origin).host === String(req.headers?.host || '');
  } catch {
    return false;
  }
}

/**
 * HTTP handler for /ttx-bridge/api:
 *   GET  /state -> { ok, value: { enabled } }
 *   POST /state { enabled: boolean } -> { ok, value: { enabled } }
 *   GET  /pool  -> { ok, value: pool } (live worker health)
 *   GET  /quota -> { ok, value: quota } (quota ledger view)
 */
export function createApiHandler({ getEnabled, setEnabled, getPool, getQuota, getScan, onAction, getAutoClaim, setAutoClaim, getWatchdog, setWatchdog, getStartup, getConnect, setConnect }) {
  return async function handle(req, res, basePath = '/ttx-bridge/api') {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      let sub = url.pathname.startsWith(basePath) ? url.pathname.slice(basePath.length) : url.pathname;
      if (!sub || sub === '/') sub = '/state';

      if (req.method === 'GET' && sub === '/state') {
        sendJson(res, 200, { ok: true, value: { enabled: !!getEnabled() } });
        return;
      }
      if (req.method === 'GET' && sub === '/pool') {
        try {
          const pool = await (getPool ? getPool() : {});
          sendJson(res, 200, { ok: true, value: pool });
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String((error && error.message) || error) });
        }
        return;
      }
      if (req.method === 'GET' && sub === '/watchdog') {
        try { sendJson(res, 200, { ok: true, value: getWatchdog ? await getWatchdog() : { enabled: false, stuckMs: 900000 } }); }
        catch (error) { sendJson(res, 500, { ok: false, error: String((error && error.message) || error) }); }
        return;
      }
      if (req.method === 'POST' && sub === '/watchdog') {
        if (!sameOrigin(req)) { sendJson(res, 403, { ok: false, error: '跨站请求已拒绝' }); return; }
        const mediaType = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (mediaType !== 'application/json') { sendJson(res, 415, { ok: false, error: '请求必须使用 Content-Type: application/json' }); return; }
        try {
          const body = await readJsonBody(req);
          if (!body || (body.enabled !== undefined && typeof body.enabled !== 'boolean') || (body.stuckMs !== undefined && (!Number.isFinite(Number(body.stuckMs)) || Number(body.stuckMs) < 60000))) {
            sendJson(res, 400, { ok: false, error: '参数无效：enabled 需为布尔，stuckMs 需 >= 60000' });
            return;
          }
          if (typeof setWatchdog !== 'function') { sendJson(res, 501, { ok: false, error: 'not configured' }); return; }
          const value = await setWatchdog(body);
          sendJson(res, 200, { ok: true, value });
        } catch (error) { sendJson(res, 500, { ok: false, error: String((error && error.message) || error) }); }
        return;
      }
      if (req.method === 'GET' && sub === '/startup') {
        try { sendJson(res, 200, { ok: true, value: getStartup ? await getStartup() : {} }); }
        catch (error) { sendJson(res, 500, { ok: false, error: String((error && error.message) || error) }); }
        return;
      }
      // Per-application connection switch: GET = persisted map, POST = flip one.
      if (req.method === 'GET' && sub === '/connect') {
        try { sendJson(res, 200, { ok: true, value: getConnect ? await getConnect() : {} }); }
        catch (error) { sendJson(res, 500, { ok: false, error: String((error && error.message) || error) }); }
        return;
      }
      if (req.method === 'POST' && sub === '/connect') {
        if (!sameOrigin(req)) { sendJson(res, 403, { ok: false, error: '跨站请求已拒绝' }); return; }
        const mediaType = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (mediaType !== 'application/json') { sendJson(res, 415, { ok: false, error: '请求必须使用 Content-Type: application/json' }); return; }
        if (typeof setConnect !== 'function') { sendJson(res, 501, { ok: false, error: 'connect handler not configured' }); return; }
        try {
          const body = await readJsonBody(req);
          const worker = String((body && body.worker) || '');
          if (!worker || typeof (body && body.enabled) !== 'boolean') {
            sendJson(res, 400, { ok: false, error: '参数无效：worker 必填，enabled 需为布尔' });
            return;
          }
          const value = await setConnect(worker, body.enabled);
          sendJson(res, 200, { ok: true, value: value || {} });
        } catch (error) { sendJson(res, 500, { ok: false, error: String((error && error.message) || error) }); }
        return;
      }
      if (req.method === 'GET' && sub === '/autoclaim') {
        try { sendJson(res, 200, { ok: true, value: getAutoClaim ? await getAutoClaim() : { enabled: false, time: '08:00' } }); }
        catch (error) { sendJson(res, 500, { ok: false, error: String((error && error.message) || error) }); }
        return;
      }
      if (req.method === 'POST' && sub === '/autoclaim') {
        if (!sameOrigin(req)) { sendJson(res, 403, { ok: false, error: '跨站请求已拒绝' }); return; }
        const mediaType = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (mediaType !== 'application/json') { sendJson(res, 415, { ok: false, error: '请求必须使用 Content-Type: application/json' }); return; }
        try {
          const body = await readJsonBody(req);
          if (!body || (body.enabled !== undefined && typeof body.enabled !== 'boolean') || (body.time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.time)))) {
            sendJson(res, 400, { ok: false, error: '参数无效：enabled 需为布尔，time 需为 HH:MM' });
            return;
          }
          if (typeof setAutoClaim !== 'function') { sendJson(res, 501, { ok: false, error: 'not configured' }); return; }
          const value = await setAutoClaim({ ...(body.enabled === undefined ? {} : { enabled: body.enabled }), ...(body.time === undefined ? {} : { time: String(body.time) }) });
          sendJson(res, 200, { ok: true, value });
        } catch (error) { sendJson(res, 500, { ok: false, error: String((error && error.message) || error) }); }
        return;
      }
      if (req.method === 'GET' && sub === '/scan') {
        try {
          const scan = await (getScan ? getScan() : []);
          sendJson(res, 200, { ok: true, value: scan });
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String((error && error.message) || error) });
        }
        return;
      }
      if (req.method === 'POST' && sub === '/action') {
        if (!sameOrigin(req)) {
          sendJson(res, 403, { ok: false, error: '跨站请求已拒绝' });
          return;
        }
        const mediaType = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (mediaType !== 'application/json') {
          sendJson(res, 415, { ok: false, error: '请求必须使用 Content-Type: application/json' });
          return;
        }
        if (typeof onAction !== 'function') {
          sendJson(res, 501, { ok: false, error: 'action handler not configured' });
          return;
        }
        try {
          const body = await readJsonBody(req);
          const result = await onAction(body || {});
          sendJson(res, 200, result || { ok: false, error: 'empty action result' });
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String((error && error.message) || error) });
        }
        return;
      }
      if (req.method === 'GET' && sub === '/quota') {
        try {
          const quota = await (getQuota ? getQuota() : {});
          sendJson(res, 200, { ok: true, value: quota });
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String((error && error.message) || error) });
        }
        return;
      }
      if (req.method === 'POST' && sub === '/state') {
        if (!sameOrigin(req)) {
          sendJson(res, 403, { ok: false, error: '跨站请求已拒绝' });
          return;
        }
        const mediaType = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (mediaType !== 'application/json') {
          sendJson(res, 415, { ok: false, error: '请求必须使用 Content-Type: application/json' });
          return;
        }
        const body = await readJsonBody(req);
        if (!body || typeof body.enabled !== 'boolean') {
          sendJson(res, 400, { ok: false, error: 'enabled 必须是 boolean' });
          return;
        }
        const value = await setEnabled(body.enabled);
        sendJson(res, 200, { ok: true, value: { enabled: !!value.enabled } });
        return;
      }
      sendJson(res, 404, { ok: false, error: 'not found' });
    } catch (error) {
      sendJson(res, 500, { ok: false, error: String((error && error.message) || error) });
    }
  };
}
