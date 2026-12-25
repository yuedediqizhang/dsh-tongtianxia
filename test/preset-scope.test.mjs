import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ttx-preset-'));
process.env.DSH_PROFILE_DIR = profile;
process.env.DSH_TTX_NO_AUTOSTART = '1';
const dataDir = path.join(profile, 'data', 'dsh-tongtianxia');
fs.mkdirSync(dataDir, { recursive: true });
// Host panel switch OFF: the preset-scoped agent instance must still register all ttx_* tools.
fs.writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify({ enabled: false }));

const plugin = await import('../index.js');
const makeCtx = (names) => ({
  tools: { register: (definition) => { names.push(definition.name); return () => {}; } },
  effect: () => () => {},
  inject: () => {},
});
const agentTools = [];
plugin.apply(makeCtx(agentTools), { role: 'agent' });
assert.equal(agentTools.length, 16, 'agent role registers all 16 ttx_* tools');
for (const name of ['ttx_workers', 'ttx_plan', 'ttx_review', 'ttx_ask', 'ttx_gate', 'ttx_retry', 'ttx_queue', 'ttx_probe', 'ttx_enable', 'ttx_disable', 'ttx_launch', 'ttx_new_chat', 'ttx_quota']) assert.ok(agentTools.includes(name), 'missing ' + name);
const hostTools = [];
plugin.apply(makeCtx(hostTools), { role: 'host' });
assert.equal(hostTools.length, 0, 'host role must not register global ttx_* tools');

const patch = fs.readFileSync(path.join(here, '..', 'cordis.patch.yml'), 'utf8');
assert.match(patch, /- id: preset-tongtianxia/, 'bundle declares the 一统天下 preset');
assert.match(patch, /name: '@deepseek-ai\/dsh-agent-preset'/, 'preset uses the agent-preset plugin');
assert.match(patch, /- id: tool-ttx-agent[\s\S]*?name: '@local\/dsh-tongtianxia'[\s\S]*?role: agent/, 'preset mounts the plugin in agent role');
assert.match(patch, /- id: dsh-tongtianxia[\s\S]*?role: host/, 'bundle keeps the host plugin row');
assert.doesNotMatch(patch, /tongtianxia-guard/, 'old guard row is gone');
assert.ok(fs.existsSync(path.join(here, '..', 'preset', 'skills', 'tongtianxia', 'SKILL.md')), 'preset skill ships with the plugin');
const skill = fs.readFileSync(path.join(here, '..', 'preset', 'skills', 'tongtianxia', 'SKILL.md'), 'utf8');
assert.match(skill, /ttx_queue/, 'skill documents ttx_queue');
assert.match(skill, /ttx_probe/, 'skill documents ttx_probe');
console.log('preset-scope.test: all assertions passed');
