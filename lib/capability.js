/**
 * Capability matrix: per-worker measured ability scores.
 *
 * Probe tasks are standardized: the same prompt goes to every worker and
 * the result is scored (success / quality 1-5 / time / evidence path).
 * The matrix feeds routing (pickWorker prefers higher scores) and the
 * media routing for image / audio deliverables. Re-probe weekly.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function resolveMatrixFile(env = process.env) {
  const profileDir =
    env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', env.DSH_PROFILE || 'desktop');
  return path.join(profileDir, 'data', 'dsh-tongtianxia', 'capability-matrix.json');
}

export const PROBES = Object.freeze({
  'web-search': {
    prompt: '搜索并核实：2026 年 Node.js 最新 LTS 版本号是多少？只回复版本号与官方来源 URL，不要展开。',
    expect: /\d+\.\d+\.\d+/,
  },
  'code': {
    prompt: '写一个 Node.js 函数 dedupeByKey(rows, key)：按 key 字段去重并保留首次出现的行。只回复函数代码，不要解释。',
    expect: /function dedupeByKey|dedupeByKey\s*=|const dedupeByKey/,
  },
  'image-gen': {
    prompt: '生成一张 16:9 的 SVG 图片：一只卡通风格的猫坐在窗台上看雨，蓝色调。输出完整 SVG 源码（<svg> 开头），不要解释。',
    expect: /<svg/,
  },
  'audio-gen': {
    prompt: '用 Base64 或可下载的公开 TTS 链接方式提供：把「一统天下，工人池派发」这句话转成中文女声朗读音频。只回复音频内容（链接或 Base64 数据），不要解释。',
    expect: /(https?:\/\/|base64|data:audio)/i,
  },
});

export function readMatrix(file = resolveMatrixFile()) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data === 'object') return data;
  } catch {
    /* fall through */
  }
  return { version: 1, updatedAt: null, workers: {} };
}

export function writeMatrix(data, file = resolveMatrixFile()) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return data;
}

/** Score one probe result: success boolean + matched expectation. */
export function scoreProbe(capability, reply) {
  const probe = PROBES[capability];
  const text = String((reply || '').trim());
  if (!probe) return { capability, success: false, reason: 'unknown capability' };
  if (!text) return { capability, success: false, reason: 'empty reply' };
  const matched = probe.expect.test(text);
  return { capability, success: matched, matched: probe.expect.source, length: text.length };
}

/** Record a probe result into the matrix (keeps best + recent). */
export function recordProbe(workerId, capability, result, file = resolveMatrixFile()) {
  const matrix = readMatrix(file);
  const worker = matrix.workers[workerId] || { name: workerId, probedAt: {}, scores: {} };
  const entry = worker.scores[capability] || { success: 0, failure: 0, lastSuccess: null };
  if (result.success) {
    entry.success += 1;
    entry.lastSuccess = new Date().toISOString();
  } else {
    entry.failure += 1;
  }
  worker.scores[capability] = entry;
  worker.probedAt[capability] = new Date().toISOString();
  matrix.workers[workerId] = worker;
  matrix.updatedAt = new Date().toISOString();
  writeMatrix(matrix, file);
  return { worker: workerId, capability, ...result, totals: entry };
}

/** Routing hint: capability -> best worker by success rate. */
export function bestFor(matrix = readMatrix(), capability) {
  const rows = Object.entries(matrix.workers || {})
    .map(([id, w]) => ({ id, rate: (w.scores[capability] && w.scores[capability].success) || 0 }))
    .filter((r) => r.rate > 0)
    .sort((a, b) => b.rate - a.rate);
  return rows.length ? rows[0].id : null;
}