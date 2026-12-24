import { pickWorker } from './dispatch.js';
/**
 * Stall detection and worker fallback.
 *
 * A worker is stalled when: the send was accepted but the reply never
 * stabilized within waitMs (timedOut with no partial reply), the UI stays
 * busy far beyond the expected window, or the reply is a placeholder / error.
 * Recovery: re-dispatch to the next capable idle worker (alternates from
 * pickWorker) with the SAME brief plus a stall note; two consecutive stalls
 * on different workers escalate to the user with both failure receipts.
 */

export function detectStall(result, expectedMs = 300000) {
  if (!result) return { stalled: true, reason: 'no result' };
  if (result.ok === false) return { stalled: true, reason: result.error || 'execution error' };
  if (result.timedOut === true) {
    if (result.reply) return { stalled: false, partial: true, reason: 'reply partial but stable enough to read' };
    return { stalled: true, reason: 'timed out with no partial reply' };
  }
  if (result.sent === false) return { stalled: true, reason: 'send not confirmed' };
  if (result.waitedMs > expectedMs) return { stalled: true, reason: 'waited beyond expected window' };
  return { stalled: false, reason: 'ok' };
}

/** Pick the fallback worker: alternates first, then any other idle capable worker. */
export function pickFallback(routing, failedWorker, pool) {
  const alternates = (routing && routing.alternates) || [];
  const candidates = alternates.filter((id) => id !== failedWorker);
  if (candidates.length > 0) return { worker: candidates[0], via: 'alternate' };
  const idle = Object.values(pool || {}).filter((w) => {
    if (!w || !w.enabled || w.id === failedWorker) return false;
    if (w.health && (w.health.reachable === false || w.health.busy)) return false;
    return true;
  });
  if (idle.length > 0) return { worker: idle[0].id, via: 'idle-scan' };
  return { worker: null, via: 'none' };
}

/** Build the re-dispatch brief: original brief + stall evidence appended. */
export function buildRedispatch({ brief, failedWorker, stall, round }) {
  const lines = [];
  lines.push('[Re-dispatch after stall - round ' + (round || 1) + ']');
  lines.push('Previous worker ' + failedWorker + ' stalled: ' + (stall && stall.reason));
  lines.push('The task below is unchanged. Do NOT redo completed parts;');
  lines.push('continue from wherever the previous attempt stopped, and report what was already done.');
  lines.push('');
  lines.push(brief || '(original brief missing)');
  return lines.join('\n');
}

/**
 * Choose a replacement worker after a stall/refusal. Excludes the failed worker
 * (and any explicitly excluded ids), then applies normal capability/cost/expiry routing.
 */
export function chooseRetryWorker(pool, task, failedWorker, quotaView = {}, matrix = null, exclude = []) {
  const excluded = new Set([failedWorker, ...(Array.isArray(exclude) ? exclude : [])]);
  const copy = {};
  for (const [id, w] of Object.entries(pool || {})) {
    if (excluded.has(id) || !w) continue;
    copy[id] = w;
  }
  return pickWorker(copy, task, quotaView, matrix);
}