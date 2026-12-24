/** Persisted review gate. A gate is opened per task/dispatch attempt. */
import fs from 'node:fs';
import path from 'node:path';

const clone = (value) => JSON.parse(JSON.stringify(value));
const nowIso = () => new Date().toISOString();

export function createGate({ id, level, firstDispatch = true, maxRounds = 2, approvalsNeeded = 2 } = {}) {
  const numericLevel = Number(level);
  if (!id || ![1, 2, 3].includes(numericLevel)) throw new TypeError('id and level 1/2/3 are required');
  const reviewRequired = numericLevel === 3 || (numericLevel === 2 && firstDispatch);
  return {
    id: String(id),
    level: numericLevel,
    firstDispatch: !!firstDispatch,
    reviewRequired,
    maxRounds: Math.max(2, Math.trunc(maxRounds || 2)),
    approvalsNeeded: Math.max(2, Math.trunc(approvalsNeeded || 2)),
    status: reviewRequired ? 'review_pending' : 'ready',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    rounds: [],
    dispatch: null,
  };
}

export function beginReviewRound(gate, reviewerIds) {
  if (!gate || !gate.reviewRequired) throw new Error('review is not required for this task');
  if (gate.status === 'passed' || gate.status === 'dispatched') throw new Error('review gate already passed');
  if (gate.status === 'rejected') throw new Error('review gate is rejected');
  const ids = Array.isArray(reviewerIds) ? reviewerIds.map((id) => String(id || '').trim()) : [];
  if (ids.some((id) => !id) || new Set(ids).size < 2) throw new Error('two distinct reviewers are required');
  if (gate.activeRound) throw new Error('review round already in flight');
  const current = Number(gate.rounds && gate.rounds.length) || 0;
  if (current >= gate.maxRounds) throw new Error('maximum review rounds reached');
  const next = clone(gate);
  const round = { id: String(next.id) + ':round:' + String(current + 1), index: current + 1, createdAt: nowIso(), reviewerIds: ids, status: 'in_flight', reviewers: [] };
  next.rounds.push(round);
  next.activeRound = round.id;
  next.status = 'review_pending';
  next.updatedAt = nowIso();
  return { gate: next, round: clone(round) };
}

export function appendReviewRound(gate, round) {
  if (!gate || !gate.reviewRequired) throw new Error('review is not required for this task');
  if (gate.status === 'passed' || gate.status === 'dispatched') throw new Error('review gate already passed');
  if (gate.status === 'rejected') throw new Error('review gate is rejected');
  const active = gate.rounds && gate.rounds.find((r) => r.id === gate.activeRound);
  if (!active) throw new Error('no active round');
  if (!round || round.roundId !== active.id) throw new Error('round id mismatch');
  const submitted = Array.isArray(round.reviewers) ? round.reviewers : [];
  const ids = submitted.map((r) => String((r && r.worker) || '').trim());
  if (ids.some((id) => !id) || new Set(ids).size < 2) throw new Error('two distinct reviewers are required');
  if (submitted.some((r) => !['APPROVE', 'REJECT'].includes(r.verdict))) throw new Error('each reviewer must return APPROVE or REJECT');
  if (active.reviewerIds.some((id) => !ids.includes(id))) throw new Error('all assigned reviewers must submit a vote');
  const next = clone(gate);
  const target = next.rounds.find((r) => r.id === next.activeRound);
  target.reviewers = submitted.map((r) => ({ worker: String(r.worker), verdict: r.verdict, reply: String(r.reply || '').slice(0, 4000) }));
  target.status = 'completed';
  next.activeRound = null;
  next.updatedAt = nowIso();
  const approvals = next.rounds.flatMap((r) => r.reviewers).filter((r) => r.verdict === 'APPROVE').length;
  if (next.rounds.length >= 2 && approvals >= next.approvalsNeeded) next.status = 'passed';
  else if (next.rounds.length >= next.maxRounds) next.status = 'rejected';
  else next.status = 'review_pending';
  return next;
}

export function gateStatus(gate) {
  const rounds = Array.isArray(gate && gate.rounds) ? gate.rounds : [];
  const approvals = rounds.flatMap((r) => Array.isArray(r.reviewers) ? r.reviewers : []).filter((r) => r.verdict === 'APPROVE').length;
  const noReviewNeeded = gate && gate.reviewRequired === false;
  const passed = gate && gate.status === 'passed';
  const dispatched = gate && gate.status === 'dispatched';
  return {
    id: gate && gate.id,
    status: gate && gate.status,
    reviewRequired: !!(gate && gate.reviewRequired),
    reviewRounds: rounds.length,
    approvals,
    approvalsNeeded: gate && gate.approvalsNeeded,
    dispatchAllowed: !!(noReviewNeeded || passed || dispatched),
  };
}

/** Fail-closed authorization used immediately before any worker dispatch. */
export function authorizeDispatch(gate, taskId) {
  if (!gate || gate.id !== String(taskId)) return { allowed: false, reason: 'gate missing or task id mismatch' };
  const status = gateStatus(gate);
  if (!status.dispatchAllowed) return { allowed: false, reason: 'review gate has not passed', status };
  return { allowed: true, reason: 'gate passed', status };
}
export function markDispatched(gate, worker, response = {}) {
  if (!gateStatus(gate).dispatchAllowed) throw new Error('review gate has not passed');
  const next = clone(gate);
  next.status = 'dispatched';
  next.dispatch = { worker: String(worker), responseId: response.responseId || null, conversationId: response.conversationId || null, at: nowIso() };
  next.updatedAt = nowIso();
  return next;
}

export function saveGate(file, gate) {
  const resolved = path.resolve(file);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const tmp = resolved + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(gate, null, 2), 'utf8');
  fs.renameSync(tmp, resolved);
  return gate;
}

export function loadGate(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

export function gateFileFor(runDir, taskId) {
  const safe = String(taskId || '').replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safe) throw new TypeError('taskId is required');
  return path.join(runDir, 'gates', safe + '.json');
}