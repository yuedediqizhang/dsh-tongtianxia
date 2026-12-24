/**
 * Review gate: DSH drafts the plan, workers review it.
 *
 * Flow: build plan -> send the SAME review request to 2 reviewers (workers,
 * or 1 worker + DSH self-review when the pool is thin) -> tally votes ->
 * fewer than 2 approvals triggers round 2 with a revised brief.
 */

export function buildReviewRequest({ brief, task, level, round, skillsText = '' }) {
  const lines = [];
  lines.push('[Review Request - round ' + (round || 1) + ']');
  lines.push('You are reviewing a dispatch plan BEFORE it is sent to a worker.');
  lines.push('Do NOT call tools, search the web, inspect files, run commands or start executing the task.');
  lines.push('Judge ONLY from the text in this request. Reply immediately with your verdict; do not send a preliminary progress message.');
  lines.push('Your reply MUST start with exactly one line: VERDICT: APPROVE or VERDICT: REJECT.');
  lines.push('');
  lines.push('[Task] ' + (task || '(see brief)'));
  lines.push('[Planned level] ' + (level || 'T2'));
  lines.push('');
  lines.push('[Dispatch brief under review]');
  lines.push(brief || '(none)');
  lines.push('');
  lines.push('[What to check]');
  lines.push('1. Is the task decomposed sensibly? Missing steps or blind spots?');
  lines.push('2. Are the deliverables concrete and verifiable?');
  lines.push('3. Are the constraints sufficient to prevent scope creep or damage?');
  lines.push('4. Is this worker actually capable of the core work?');
  lines.push('');
  lines.push('[Reply format]');
  lines.push('VERDICT: APPROVE or REJECT');
  lines.push('REASONS: (brief, concrete, actionable)');
  lines.push('SUGGESTIONS: (only if REJECT or improvement ideas)');
  if (skillsText) {
    lines.push('');
    lines.push(skillsText);
  }
  return lines.join('\n');
}

/** Tally votes: pass needs at least 2 APPROVE among the reviewers. */
export function tallyVotes(reviews) {
  const list = Array.isArray(reviews) ? reviews : [];
  const votes = list.map((r) => {
    const text = String((r && (r.reply || r.text)) || '');
    const verdict = /^VERDICT:\s*(APPROVE|REJECT)/im.exec(text);
    return {
      reviewer: (r && (r.worker || r.name)) || 'unknown',
      verdict: verdict ? verdict[1] : 'NO_VERDICT',
      raw: text.slice(0, 400),
    };
  });
  const approvals = votes.filter((v) => v.verdict === 'APPROVE').length;
  return {
    passed: approvals >= 2,
    approvals,
    total: votes.length,
    need: 2,
    votes,
  };
}