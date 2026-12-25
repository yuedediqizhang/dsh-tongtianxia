import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ttx-profile-'));
process.env.DSH_PROFILE_DIR = profile;
process.env.DSH_TTX_NO_AUTOSTART = '1'; // unit tests must not launch real desktop clients
const dataDir = path.join(profile, 'data', 'dsh-tongtianxia');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify({ enabled: true }));
// Keep this unit test deterministic: no accidental calls to other live desktop clients.
fs.writeFileSync(path.join(dataDir, 'workers.json'), JSON.stringify({ marvis: { enabled: true, port: 9333 }, workbuddy: { enabled: false }, chatbox: { enabled: false }, doubao: { enabled: false }, autoclaw: { enabled: false }, trae: { enabled: false }, raccoon: { enabled: false } }));

const defs = new Map();
const ctx = {
  tools: { register: (d) => { defs.set(d.name, d); return () => defs.delete(d.name); } },
  effect: () => () => {},
  inject: () => {},
};
const plugin = await import('../index.js');
plugin.apply(ctx, { role: 'agent' });
assert.equal(defs.size, 16, '16 tools registered (agent role)');
for (const name of ['ttx_status','ttx_launch','ttx_new_chat','ttx_send','ttx_ask','ttx_read','ttx_workers','ttx_plan','ttx_probe','ttx_quota','ttx_review','ttx_enable','ttx_disable','ttx_gate','ttx_retry','ttx_queue']) {
  assert.ok(defs.has(name), 'missing tool ' + name);
}
const call = (name, args) => defs.get(name).execute(args);

// T1: plan creates a gate that allows dispatch without review
const t1 = await call('ttx_plan', { task: '把这段英文翻译成中文', taskId: 't1', firstDispatch: true });
assert.equal(t1.ok, true);
assert.equal(t1.classification.level, 1);
assert.equal(t1.gate.dispatchAllowed, true);
assert.ok(t1.brief.includes('Prepare before work'));
assert.ok(t1.skillsInjected.includes('worker-discipline'), 'discipline skill injected');
assert.ok(t1.brief.includes('## Injected Skills'), 'brief contains skill section');
assert.ok(t1.brief.includes('### skill: worker-discipline'), 'brief contains skill body');
const gateFile = path.join(dataDir, 'runs', 'live', 'gates', 't1.json');
assert.ok(fs.existsSync(gateFile), 'gate persisted');
const gateRead = await call('ttx_gate', { taskId: 't1' });
assert.equal(gateRead.ok, true);
assert.equal(gateRead.gate.id, 't1');
assert.equal(gateRead.gate.dispatchAllowed, true);
const gateMissing = await call('ttx_gate', { taskId: 'missing' });
assert.equal(gateMissing.ok, false);

// Missing taskId must be blocked before any worker call
const blockedNoId = await call('ttx_ask', { worker: 'marvis', text: 'hello' });
assert.equal(blockedNoId.blocked, true);
assert.match(blockedNoId.error, /taskId|门禁/);
assert.equal(blockedNoId.ok, false);

// T2 research task: gate requires review; dispatch blocked
const t2 = await call('ttx_plan', { task: '调研 2026 年 Windows 本地语音转文字方案', taskId: 't2' });
assert.equal(t2.classification.level, 2);
assert.equal(t2.gate.reviewRequired, true);
assert.ok(t2.skillsInjected.includes('research-evidence'), 'research skill auto-selected');
assert.ok(t2.brief.includes('# 调研取证规范'), 'research skill body embedded');
assert.equal(t2.gate.dispatchAllowed, false);
const blockedT2 = await call('ttx_ask', { worker: 'marvis', taskId: 't2', text: t2.brief });
assert.equal(blockedT2.blocked, true);
assert.equal(blockedT2.gate.dispatchAllowed, false);

// Unknown taskId blocked
const unknown = await call('ttx_ask', { worker: 'marvis', taskId: 'nope', text: 'x' });
assert.equal(unknown.blocked, true);

// T1 gate: mismatching text blocked (briefHash mismatch)
const mismatch = await call('ttx_ask', { worker: 'marvis', taskId: 't1', text: 'some other text' });
assert.equal(mismatch.blocked, true);
assert.match(mismatch.error, /不一致/);

// T2 review with only one worker must refuse (needs two distinct reviewers)
const rev = await call('ttx_review', { taskId: 't2', brief: t2.brief, task: '调研' });
assert.equal(rev.ok, false);
assert.equal(rev.blocked, true);
assert.match(rev.error, /2 个不同|2 个不同的空闲工人/);

console.log('tools.test: all assertions passed');
const forcedSkill = await call('ttx_plan', { task: '把这段英文翻译成中文', taskId: 't-force', skills: ['code-delivery'] });
assert.ok(forcedSkill.skillsInjected.includes('code-delivery'), 'requested skill force-injected');
let unknownSkill;
try { unknownSkill = await call('ttx_plan', { task: '翻译', taskId: 't-bad', skills: ['no-such-skill'] }); } catch (e) { unknownSkill = { ok: false, error: String(e.message || e) }; }
assert.equal(unknownSkill.ok, false);
const noSkill = await call('ttx_plan', { task: '调研 ASR 方案', taskId: 't-noskill', injectSkills: false });
assert.equal(noSkill.skillsInjected.length, 0);
assert.ok(!noSkill.brief.includes('## Injected Skills'));
console.log('tools.skill-injection: all assertions passed');