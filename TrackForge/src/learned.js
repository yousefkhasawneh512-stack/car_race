// The local AI learns from its own good work: every design that passes the full physics test
// is saved here (learned_designs.json, on this computer only). Next time, the most similar
// saved designs are shown to the model as worked examples. This teaches by example; it does
// not change the model's weights.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'learned_designs.json');
const KEEP = 40, SHOW = 3;

export function loadLearned() {
  try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(d) ? d : []; } catch { return []; }
}

const words = (t) => new Set(String(t).toLowerCase().match(/[a-z0-9]+/g) || []);

// Save a design only if it passed every check (no "known issues" excuse).
export function remember({ prompt, mode, pieces, lane2, tests, model, testRun }) {
  const all = loadLearned().filter((d) => d.prompt !== prompt);
  all.push({ prompt: String(prompt).slice(0, 400), mode, pieces, lane2: lane2 || undefined, tests, model, topSpeed: testRun?.topSpeedKmh, at: new Date().toISOString() });
  fs.writeFileSync(FILE, JSON.stringify(all.slice(-KEEP)));
  return Math.min(all.length, KEEP);
}

// The saved designs whose request shares the most words with this one.
export function examplesFor(prompt, mode) {
  const w = words(prompt);
  return loadLearned()
    .map((d) => ({ d, score: [...words(d.prompt)].filter((x) => w.has(x)).length + (d.mode === mode ? 0.5 : 0) + 1 / (d.tests || 1) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, SHOW)
    .map(({ d }) => d);
}

export function examplesText(list) {
  if (!list.length) return '';
  return '\n\nDesigns that passed the full physics test for earlier requests (learn from them; do not copy blindly):\n' +
    list.map((d, i) => `Example ${i + 1}, asked: "${d.prompt}" — passed after ${d.tests} test run(s):\n${JSON.stringify({ pieces: d.pieces, ...(d.lane2 ? { lane2: d.lane2 } : {}) })}`).join('\n');
}
