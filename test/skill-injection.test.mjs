import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSkillCatalog, selectSkills, renderSkillInjection, BUILTIN_SKILLS_DIR } from '../lib/skill-injection.js';

const custom = fs.mkdtempSync(path.join(os.tmpdir(), 'ttx-skills-'));
fs.mkdirSync(path.join(custom, 'my-research'), { recursive: true });
const skillText = ['---', 'name: my-research', 'description: 自定义调研规范', 'triggers: 调研,研究,ASR', 'phase: task', '---', 'CUSTOM_RESEARCH_RULE: cite primary sources.'].join('\n');
fs.writeFileSync(path.join(custom, 'my-research', 'SKILL.md'), skillText, 'utf8');

const catalog = loadSkillCatalog([BUILTIN_SKILLS_DIR, custom]);
assert.ok(catalog.some((s) => s.id === 'worker-discipline'));
assert.ok(catalog.some((s) => s.id === 'my-research'));
const selected = selectSkills(catalog, { text: '调研 Windows ASR 方案', phase: 'task' });
const ids = selected.map((s) => s.id);
assert.ok(ids.includes('worker-discipline'), 'always-on discipline skill');
assert.ok(ids.includes('research-evidence'), 'builtin research skill');
assert.ok(ids.includes('my-research'), 'custom trigger skill');
const text = renderSkillInjection(selected);
assert.match(text, /Injected Skills/);
assert.match(text, /CUSTOM_RESEARCH_RULE/);

const codeIds = selectSkills(catalog, { text: '修复一个 Node.js 脚本 bug', phase: 'task' }).map((s) => s.id);
assert.ok(codeIds.includes('code-delivery'));
assert.ok(!codeIds.includes('research-evidence'));
const reviewIds = selectSkills(catalog, { text: 'review plan', phase: 'review' }).map((s) => s.id);
assert.ok(reviewIds.includes('reviewer-verdict'));
assert.ok(!reviewIds.includes('worker-discipline'));
assert.throws(() => selectSkills(catalog, { text: 'x', requested: ['missing-skill'] }), /unknown skill/i);
const forced = selectSkills(catalog, { text: '翻译', phase: 'task', requested: ['research-evidence'] }).map((s) => s.id);
assert.ok(forced.includes('research-evidence'));
console.log('skill-injection.test: all assertions passed');