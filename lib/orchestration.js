import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADAPTERS } from './adapters/index.js';
import { status as bridgeStatus } from './bridge-core.js';
import { readLedger, writeLedger, buildQuotaView } from './quota.js';
import { readMatrix } from './capability.js';
import { classifyTask, pickWorker, buildBrief } from './dispatch.js';
import { buildReviewRequest, tallyVotes } from './review.js';
import { loadSkillCatalog, selectSkills, renderSkillInjection } from './skill-injection.js';
import { createGate, beginReviewRound, appendReviewRound, gateStatus, authorizeDispatch, markDispatched, loadGate, saveGate, gateFileFor } from './dispatch-gate.js';
import { detectStall, pickFallback, buildRedispatch } from './failover.js';
import { ask, sendMessage } from './bridge-core.js';
import { readWorkers } from './adapters/index.js';

export function resolveRunsDir(env = process.env) {
  const profileDir = env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', env.DSH_PROFILE || 'desktop');
  return path.join(profileDir, 'data', 'dsh-tongtianxia', 'runs');
}

function poolSnapshot() {
  const configured = readWorkers();
  const pool = {};
  for (const [id, adapter] of Object.entries(ADAPTERS)) {
    const cfg = configured[id] || {};
    const enabled = cfg.enabled !== false;
    const target = enabled ? { adapter, port: Number(cfg.port) || 9333 } : null;
    let health = null;
    if (target) {
      try {
        const s = null; // health is refreshed asynchronously by buildPoolSnapshot below
        void s;
      } catch {}
    }
    pool[id] = { id, name: adapter.name, enabled, capabilities: adapter.capabilities, health: { reachable: enabled, busy: false } };
  }
  return pool;
}

export async function buildPoolSnapshot() {
  const configured = readWorkers();
  const pool = {};
  for (const [id, adapter] of Object.entries(ADAPTERS)) {
    const cfg = configured[id] || {};
    const enabled = cfg.enabled !== false;
    let health = null;
    if (enabled) {
      try {
        const s = await bridgeStatus(adapter, Number(cfg.port) || 9333);
        health = { reachable: !!s.reachable, busy: !!s.ui?.busy };
      } catch (error) { health = { reachable: false, error: String(error?.message || error) }; }
    }
    pool[id] = { id, name: adapter.name, enabled, capabilities: adapter.capabilities, health };
  }
  return pool;
}

export function planTask(input, context = {}) {
  const classification = classifyTask(input.task);
  const routing = pickWorker(context.pool || {}, input.task, context.quota || {}, context.matrix || { workers: {} });
  const brief = buildBrief({ task: input.task, goal: input.goal, level: String(classification.level), worker: routing.worker || '', deliverables: input.deliverables, constraints: input.constraints });
  return { classification, routing, brief };
}

export function ensureGateForPlan(input, plan, file) {
  const firstDispatch = input.firstDispatch !== false;
  let gate = loadGate(file);
  if (!gate) gate = createGate({ id: input.taskId, level: plan.classification.level, firstDispatch });
  else if (gate.id !== input.taskId) throw new Error('existing gate task id mismatch');
  saveGate(file, gate);
  return gate;
}

export async function reviewOneRound({ gate, file, plan, task, workers, waitMs, sendReview }) {
  const begun = beginReviewRound(gate, workers);
  saveGate(file, begun.gate);
  const reviewSkills = selectSkills(loadSkillCatalog(), { text: String(task || ''), phase: 'review' });
  const request = buildReviewRequest({ brief: plan.brief, task, level: 'T' + plan.classification.level, round: begun.round.index, skillsText: renderSkillInjection(reviewSkills, 'Reviewer Skills') });
  const reviews = [];
  for (const worker of begun.round.reviewerIds) {
    try { reviews.push(await sendReview(worker, request, waitMs)); }
    catch (error) { reviews.push({ worker, verdict: 'NO_VERDICT', reply: String(error?.message || error) }); }
  }
  const tally = tallyVotes(reviews);
  const nextGate = appendReviewRound(begun.gate, { roundId: begun.round.id, reviewers: reviews });
  saveGate(file, nextGate);
  return { gate: nextGate, tally, reviews, request };
}

/** Run up to two review rounds, persisting each completed vote set. */
export async function runReviewRounds({ gate, task, plan, workers, maxRounds = 2, file, sendReview }) {
  let current = gate;
  const history = [];
  let guard = 0;
  while (current.status !== 'passed' && current.status !== 'dispatched' && current.status !== 'rejected' && guard < maxRounds + 1) {
    guard += 1;
    let begun;
    let resumed = false;
    if (current.activeRound) {
      // A previous review process was interrupted (timeout/kill) after opening the round.
      // Reuse the orphaned round; votes already collected in memory were lost with that
      // process, so all assigned reviewers are asked again in fresh conversations.
      const orphan = (current.rounds || []).find((r) => r.id === current.activeRound);
      if (!orphan) throw new Error('active round id does not match any round');
      begun = { gate: current, round: orphan };
      resumed = true;
    } else {
      begun = beginReviewRound(current, workers);
    }
    current = begun.gate;
    if (file) saveGate(file, current);
    const roundIndex = begun.round.index;
    const reviewSkills = selectSkills(loadSkillCatalog(), { text: String(task || ''), phase: 'review' });
    const request = buildReviewRequest({ brief: plan.brief, task, level: 'T' + plan.classification.level, round: roundIndex, skillsText: renderSkillInjection(reviewSkills, 'Reviewer Skills') });
    const reviews = [];
    for (const worker of begun.round.reviewerIds) {
      try { reviews.push(await sendReview(worker, request, roundIndex)); }
      catch (error) { reviews.push({ worker, verdict: 'REJECT', reply: 'review dispatch failed: ' + String(error?.message || error) }); }
    }
    const tally = tallyVotes(reviews);
    current = appendReviewRound(current, { roundId: begun.round.id, reviewers: reviews });
    if (file) saveGate(file, current);
    history.push({ round: roundIndex, resumed, reviews, tally, status: current.status });
  }
  return { gate: current, history, passed: current.status === 'passed' };
}
export async function dispatchWithGate({ gate, taskId, worker, adapter, port, brief, waitMs, file, useAsk = true, send }) {
  const auth = authorizeDispatch(gate, taskId);
  if (!auth.allowed) return { ok: false, blocked: true, error: auth.reason, gate: gateStatus(gate) };
  const result = typeof send === 'function' ? await send(worker, adapter, brief, waitMs) : useAsk ? await ask(adapter, port, brief, { waitMs }) : await sendMessage(adapter, port, brief, { waitMs });
  if (!result || !result.ok || !result.sent) return { ok: false, dispatched: false, result };
  const nextGate = markDispatched(gate, worker, result);
  if (file) saveGate(file, nextGate);
  const ledger = readLedger();
  const entry = ledger[worker] || {};
  entry.lastDispatch = { taskId, at: new Date().toISOString(), responseId: result.responseId || null };
  ledger[worker] = entry;
  writeLedger(ledger);
  return { ok: true, dispatched: true, result, gate: gateStatus(nextGate) };
}

export async function dispatchWithFailover({ taskId, plan, pool, adapters, quota, matrix, brief, waitMs = 300000, maxAttempts = 2, send }) {
  const failures = [];
  let routing = plan.routing;
  let worker = routing.worker;
  for (let attempt = 1; attempt <= maxAttempts && worker; attempt += 1) {
    const adapter = adapters[worker];
    if (!adapter) return { ok: false, blocked: true, reason: 'adapter missing', worker, failures };
    let result;
    try { result = await send(worker, adapter, brief, waitMs); }
    catch (error) { result = { ok: false, sent: false, error: String(error?.message || error) }; }
    const stall = detectStall(result, waitMs);
    if (!stall.stalled) return { ok: true, worker, partial: !!stall.partial, result, failures };
    failures.push({ worker, reason: stall.reason, timedOut: !!result?.timedOut, reply: String(result?.reply || '').slice(0, 1200) });
    const fallback = pickFallback(routing, worker, pool);
    worker = fallback.worker;
    routing = { ...routing, alternates: (routing.alternates || []).filter((id) => id !== worker) };
    if (worker) brief = buildRedispatch({ brief, failedWorker: failures[failures.length - 1].worker, stall, round: attempt });
  }
  return { ok: false, blocked: true, reason: 'workers exhausted or stalled', failures };
}