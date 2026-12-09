// The local AI learns from its own good work: every design that passes the full physics test
// is saved here (learned_designs.json, on this computer only). Next time, the most similar
// saved designs are shown to the model as worked examples. This teaches by example; it does
// not change the model's weights.
// The file stays small: one design per kind of track (the same set of piece types), keeping
// the better one (fewer test runs needed), at most KEEP in all.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'learned_designs.json');
const KEEP = 30, SHOW = 3;

export function loadLearned() {
  try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(d) ? d : []; } catch { return []; }
}

const words = (t) => new Set(String(t).toLowerCase().match(/[a-z0-9]+/g) || []);
// "kind" of a design: which piece types it uses (lane 2 included), e.g. "curve+finish+loop+start"
export const kindOf = (d) => [...new Set([...(d.pieces || []), ...(d.lane2 || [])].map((p) => p.type))].sort().join('+');
const better = (a, b) => (a.tests || 99) < (b.tests || 99) || ((a.tests || 99) === (b.tests || 99) && a.pieces.length <= b.pieces.length);

// Save a design only if it passed every check. `fixed` = the problem the first test found,
// so the example also shows a fix that worked.
export function remember({ prompt, mode, pieces, lane2, tests, model, testRun, fixed }) {
  const d = { prompt: String(prompt).slice(0, 300), mode, pieces, lane2: lane2 || undefined, tests, model, topSpeed: testRun?.topSpeed,
    fixed: fixed ? String(fixed).slice(0, 200) : undefined, at: new Date().toISOString() };
  d.kind = kindOf(d);
  let all = loadLearned().map((x) => ({ ...x, kind: x.kind || kindOf(x) }));
  const same = all.find((x) => x.kind === d.kind);
  if (same && !better(d, same)) return { count: all.length, kept: false };
  all = all.filter((x) => x.kind !== d.kind);
  all.push(d);
  fs.writeFileSync(FILE, JSON.stringify(all.slice(-KEEP)));
  return { count: Math.min(all.length, KEEP), kept: true };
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
    list.map((d, i) => `Example ${i + 1}, asked: "${d.prompt}" — passed after ${d.tests} test run(s)${d.fixed ? `; the first test found "${d.fixed}" and this version fixed it` : ''}:\n${JSON.stringify({ pieces: d.pieces, ...(d.lane2 ? { lane2: d.lane2 } : {}) })}`).join('\n');
}
