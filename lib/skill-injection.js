/**
 * Task-level skill injection: select skill manuals by task phase/keywords and
 * embed their full text into the dispatch brief before it is sent to a worker.
 * Works for any desktop client, because the skill arrives as plain text in
 * the task itself (no client-side installation required).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BUILTIN_SKILLS_DIR = path.resolve(HERE, '..', 'skills');

function parseSkillFile(id, text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { id, description: '', triggers: [], phase: 'task', always: false, body: text.trim() };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const triggers = (meta.triggers || '').split(/[,，]/).map((s) => s.trim()).filter((s) => s && s !== '*');
  return {
    id: meta.name || id,
    description: meta.description || '',
    triggers,
    phase: meta.phase || 'task',
    always: meta.always === 'true',
    body: m[2].trim(),
  };
}

export function loadSkillCatalog(dirs = [BUILTIN_SKILLS_DIR]) {
  const out = [];
  for (const dir of dirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(dir, entry.name, 'SKILL.md');
      if (!fs.existsSync(file)) continue;
      try {
        out.push({ ...parseSkillFile(entry.name, fs.readFileSync(file, 'utf8')), dir });
      } catch {
        /* skip unreadable skill */
      }
    }
  }
  return out;
}

export function selectSkills(catalog, { text = '', phase = 'task', requested = [] } = {}) {
  const byId = new Map(catalog.map((s) => [s.id, s]));
  const unknown = (requested || []).filter((id) => !byId.has(id));
  if (unknown.length) throw new Error('unknown skill(s): ' + unknown.join(', '));
  const t = String(text || '').toLowerCase();
  const picked = new Map();
  for (const id of requested || []) picked.set(id, byId.get(id));
  for (const s of catalog) {
    if ((s.phase || 'task') !== phase) continue;
    if (s.always || s.triggers.some((k) => t.includes(k.toLowerCase()))) picked.set(s.id, s);
  }
  return Array.from(picked.values());
}

export function renderSkillInjection(skills, title = 'Injected Skills') {
  if (!skills || skills.length === 0) return '';
  const lines = ['## ' + title];
  for (const s of skills) {
    lines.push('### skill: ' + s.id);
    lines.push(s.body);
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}