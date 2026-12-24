/**
 * Task classification, worker routing and dispatch-brief assembly.
 *
 * The brief templates ARE the skill injection: every dispatch carries the
 * hard constraints inline, so a worker can never drift off-spec even without
 * reading the skill file.
 */

/**
 * Classify a task:
 *   T1 trivial  - single small file / one-shot question; no review needed.
 *   T2 standard - single deliverable or research; review on FIRST dispatch only.
 *   T3 critical - multi-file, irreversible, external publish, money or credentials;
 *                always double-reviewed (DSH draft + 2 workers, 2 rounds, >=2 votes).
 */
export function classifyTask(task) {
  const text = String(task || '');
  const signals = [];
  let level = 1;

  const has = (re) => { const m = text.match(re); if (m) signals.push(m[0]); return !!m; };

  const multiFile = has(/(多个文件|多个交付物|批量|一批|逐文件|多个项目)/) || (has(/文件/g) && (has(/和/g) || has(/与/g) || has(/、/)));
  const irreversible = has(/(删除|清空|覆盖|重置|卸载|格式化|不可逆)/);
  const external = has(/(发布|上线|部署到|推送|发送给|邮件|群消息|对外|公开)/);
  const paid = has(/(付费|购买|充值|订阅|下单)/);
  const credentials = has(/(密钥|令牌|密码|凭据|账号登录|扫码)/);
  const research = has(/(调研|研究|调查|对比|评测|资料|文档阅读)/);
  const code = has(/(代码|脚本|函数|实现|开发|编写|重构)/);

  if (multiFile || irreversible || external || paid || credentials) {
    level = 3;
  } else if (research || code) {
    level = 2;
  }

  return {
    level,
    levelName: level === 3 ? 'T3 critical' : level === 2 ? 'T2 standard' : 'T1 trivial',
    reviewRequired: level === 3 ? 'double' : level === 2 ? 'first-only' : 'none',
    signals,
  };
}

/** Pick a worker: idle + capable + quota-expiry + capability-matrix preference. */
export function pickWorker(pool, task, quotaView = {}, matrix = null, options = {}) {
  const text = String(task || '');
  const needs = [];
  if (/(调研|研究|搜索|资料)/.test(text)) needs.push('web-search');
  if (/(代码|脚本|实现|开发)/.test(text)) needs.push('code');
  if (/(图片|图像|画|生成图)/.test(text)) needs.push('image-gen');
  if (/(音频|语音|朗读|配音|声音)/.test(text)) needs.push('audio-gen');
  if (needs.length === 0) needs.push('code');

  const workers = matrix && matrix.workers ? matrix.workers : {};
  const matrixHits = (id, cap) => {
    const w = workers[id];
    if (!w || !w.scores || !w.scores[cap]) return 0;
    const s = w.scores[cap];
    return s.success > 0 ? s.success / Math.max(1, s.success + s.failure) : 0;
  };
  const staticallyCapable = (w, cap) => !w.capabilities || w.capabilities.includes(cap);
  const measured = (id, cap) => matrixHits(id, cap) > 0;

  const capable = (w) => needs.some((n) => staticallyCapable(w, n) || measured(w.id, n));

  // Cost policy is preference-only: free first, subscription-included next,
  // paid credits as automatic fallback. Paid use needs no per-task approval.
  const costTierOf = (w) => Number.isFinite(Number(w.costTier)) ? Number(w.costTier) : 0;
  const allIdleCapable = Object.values(pool || {}).filter((w) => {
    if (!w || w.enabled === false) return false;
    if (w.health && w.health.reachable === false) return false;
    if (w.health && w.health.busy) return false;
    return capable(w);
  });
  const candidates = allIdleCapable;

  if (candidates.length === 0) {
    return { worker: null, reason: 'no idle capable worker', needs };
  }

  const urgency = (id) => {
    const q = quotaView[id];
    const v = q ? q.expiryDays : null;
    return v === null || v === undefined || !Number.isFinite(Number(v)) ? 999 : Number(v);
  };
  const measuredScore = (id) => needs.reduce((sum, n) => sum + (measured(id, n) ? 1 : 0), 0);

  candidates.sort((a, b) => {
    // Free (0) before subscription-included (1) before paid credits (2).
    const ca = costTierOf(a);
    const cb = costTierOf(b);
    if (ca !== cb) return ca - cb;
    const ea = urgency(a.id);
    const eb = urgency(b.id);
    if (ea !== eb) return ea - eb;
    const ma = measuredScore(a.id);
    const mb = measuredScore(b.id);
    if (ma !== mb) return mb - ma;
    return String(a.name).localeCompare(String(b.name));
  });

  const chosen = candidates[0];
  const alternates = candidates.slice(1).map((w) => w.id);
  const freeAvailable = candidates.some((w) => costTierOf(w) === 0);
  return {
    worker: chosen.id,
    reason: freeAvailable ? 'free-first + expiry + measured score' : 'no free worker idle; automatic paid fallback',
    paidFallback: !freeAvailable && costTierOf(chosen) >= 2,
    alternates,
    needs,
    ranking: candidates.map((w) => ({ id: w.id, costTier: costTierOf(w), model: w.model || null, expiryDays: urgency(w.id), measuredScore: measuredScore(w.id) })),
  };
}
// ---------------------------------------------------------------------------
// Brief templates (skill injection, inline)
// ---------------------------------------------------------------------------

export function buildBrief(opts) {
  const task = String(opts.task || '');
  const level = String(opts.level || '2');
  const worker = opts.worker || '(chosen by lead)';
  const levelLabel = level === '3' ? 'T3 critical (double review required)' : level === '2' ? 'T2 standard' : 'T1 trivial';
  const lines = [];
  lines.push('[Dispatch Brief]');
  lines.push('Level: ' + levelLabel);
  lines.push('Worker: ' + worker);
  lines.push('');
  lines.push('[Hard Constraints - must obey]');
  lines.push('1. Prepare before work: before any substantive execution, complete the capability inventory (install only what is truly needed) + web research of official docs, then output the readiness report and wait for the lead to release you.');
  lines.push('2. The lead does not accept deliverables and draws no conclusions: you self-test and report evidence (command output / test exit codes / file paths); the final call belongs to the user.');
  lines.push('3. Single channel: handle one task at a time; never widen scope or run in parallel.');
  lines.push('4. Timeout is not failure: when blocked, report BLOCKED honestly with what is missing; never fabricate successful installs, searches or passing tests.');
  lines.push('5. Safety gate: stop and ask when money / admin rights / credentials / irreversible actions are needed; never decide or bypass on your own.');
  lines.push('6. never echo any secret, token or code in replies.');
  lines.push('');
  lines.push('[Final goal] ' + (opts.goal || task));
  if (opts.deliverables && opts.deliverables.length) {
    lines.push('[Deliverables]');
    for (const d of opts.deliverables) lines.push('- ' + d);
  }
  if (opts.constraints) {
    lines.push('[Constraints] ' + opts.constraints);
  }
  lines.push('');
  lines.push('[Final report format]');
  lines.push('1. Verdict (done / partial / blocked)');
  lines.push('2. Deliverables list (absolute paths + notes)');
  lines.push('3. Self-check results (per item PASS/FAIL + evidence summary)');
  lines.push('4. Open items, risks and suggestions');
  return lines.join('\n');
}