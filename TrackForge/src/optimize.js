// Built-in Auto-fix and robustness check: no AI model, no key, runs in the browser.
// Auto-fix tries hundreds of variations of the track's numbers (never its pieces, order,
// directions or angles) and keeps the one that passes every check with the biggest
// safety margin. Robustness reruns a design with the uncertain values varied.
import { PIECES, layoutTrack } from './geometry.js';
import { simulate } from './physics.js';
import { judge, resolveAuto } from './analyze.js';

// small seeded random generator, so a check gives the same answer every time
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
const num = (type, key) => PIECES[type].params.find((p) => p.key === key);

// What Auto-fix may change on each piece, within limits that keep what the user asked for.
function knobs(pieces, startLocked) {
  const out = [];
  const add = (i, key, lo, hi) => { const spec = num(pieces[i].type, key); out.push({ i, key, lo: Math.max(spec.min, lo), hi: Math.min(spec.max, hi), step: spec.step || 1 }); };
  pieces.forEach((p, i) => {
    const v = (k) => p.params[k] ?? num(p.type, k).def;
    switch (p.type) {
      case 'start': if (!startLocked) add(i, 'height', 40, 2000); break;
      case 'curve': add(i, 'radius', v('radius') * 0.6, v('radius') * 4); add(i, 'bank', 0, 45); add(i, 'wall', 0, 12); break;
      case 'spiral': add(i, 'radius', v('radius') * 0.8, v('radius') * 2); add(i, 'bank', 0, 40); add(i, 'wall', 0, 12); break;
      case 'loop': add(i, 'radius', v('radius') * 0.7, v('radius') * 1.3); break;
      case 'hump': add(i, 'height', v('height') * 0.4, v('height')); break;
      case 'jump': add(i, 'angle', 3, 30); break;
      case 'kicker': add(i, 'angle', 3, 30); add(i, 'length', 60, 400); break;
      case 'straight': if (pieces[i - 1]?.type === 'kicker') add(i, 'length', v('length'), v('length') * 2); break; // landing
    }
  });
  return out;
}

function margin(j, S) {
  const sim = j.sim;
  const tip = 1 - (sim.maxTipShare ?? 0);
  const loop = Number.isFinite(sim.minTopMargin) ? Math.min(1, (sim.minTopMargin - 0.25) / 0.75) : 1;
  const speed = Math.min(1, (sim.speed - 0.3) / 1);
  const sag = 1 - Math.max(0, ...(sim.spans || []).map((sp) => sp.sag / (sp.L / 250)));
  return Math.min(tip, loop, speed, sag);
}

function score(j, S, change) {
  // a 30 % margin on every check is plenty; past that, prefer changing less.
  // Passing designs also score for how often they still finish with the uncertain values varied.
  if (j.ok) return 1000 + 300 * Math.min(0.3, margin(j, S)) + 300 * (finishShare(j.layout.placed, S, 30) - 1) - 20 * change;
  // how far the car got, measured along the track, so "nearly made it" scores higher
  const total = j.layout.placed.reduce((a, pl) => a + pl.drive.length, 0);
  const reached = j.sim.ok ? 1 : Math.min(1, j.sim.frames.length / total);
  return 400 * reached - 40 * j.problems.length - 20 * change;
}

const changeOf = (ks, base, cand) => ks.reduce((a, k) => {
  const v0 = base[k.i].params[k.key] ?? num(base[k.i].type, k.key).def, v1 = cand[k.i].params[k.key] ?? v0;
  return a + Math.abs(v1 - v0) / (k.hi - k.lo || 1);
}, 0);

// Try `tries` variations. onProgress({tests, bestOk, bestScore}) is called as it goes.
export async function autoFix(pieces, S, { tries = 400, seed = 7, onProgress, signal } = {}) {
  const startI = pieces.findIndex((p) => p.type === 'start');
  const wasAuto = startI >= 0 && (pieces[startI].params?.auto ?? true);
  // work with a fixed start height while searching (the automatic one is slow to recompute)
  const base = (wasAuto ? resolveAuto(pieces, S).pieces : pieces).map((p) => ({ ...p, params: { ...p.params, ...(p.type === 'start' ? { auto: false } : {}) } }));
  if (startI >= 0 && base[startI].params.height === undefined) base[startI].params.height = num('start', 'height').def;
  const ks = knobs(base, !wasAuto);
  const r = rng(seed);
  let best = base, bestJ = judge(base, S), bestS = score(bestJ, S, 0), tests = 1;
  const before = bestJ;
  for (let k = 0; k < tries && ks.length; k++) {
    if (signal?.aborted) break;
    const scale = 0.35 * (1 - k / tries) + 0.04;
    const cand = best.map((p) => ({ ...p, params: { ...p.params } }));
    const moves = 1 + (r() < 0.3 ? 1 : 0);
    for (let m = 0; m < moves; m++) {
      const kn = ks[Math.floor(r() * ks.length)];
      const cur = cand[kn.i].params[kn.key] ?? num(cand[kn.i].type, kn.key).def;
      let v = r() < 0.1 ? kn.lo + r() * (kn.hi - kn.lo) : cur + gauss(r) * scale * (kn.hi - kn.lo);
      v = Math.round(Math.min(kn.hi, Math.max(kn.lo, v)) / kn.step) * kn.step;
      cand[kn.i].params[kn.key] = +v.toFixed(3);
    }
    const j = judge(cand, S); tests++;
    const s = score(j, S, changeOf(ks, base, cand));
    if (s >= bestS) { best = cand; bestJ = j; bestS = s; }
    if (k % 10 === 0) { onProgress?.({ tests, bestOk: bestJ.ok, bestScore: bestS }); await new Promise((res) => setTimeout(res, 0)); }
  }
  // finish with a sweep: each value across its whole allowed range, keeping the others
  for (let pass = 0; pass < 2 && !signal?.aborted; pass++) {
    for (const kn of ks) {
      for (let q = 0; q <= 10; q++) {
        const cand = best.map((p) => ({ ...p, params: { ...p.params } }));
        cand[kn.i].params[kn.key] = Math.round((kn.lo + ((kn.hi - kn.lo) * q) / 10) / kn.step) * kn.step;
        const j = judge(cand, S); tests++;
        const s = score(j, S, changeOf(ks, base, cand));
        if (s > bestS) { best = cand; bestJ = j; bestS = s; }
      }
      onProgress?.({ tests, bestOk: bestJ.ok, bestScore: bestS }); await new Promise((res) => setTimeout(res, 0));
    }
  }
  // give the start back its automatic height if that still passes
  let final = best;
  if (wasAuto) {
    const autoBack = best.map((p, i) => (i === startI ? { ...p, params: { ...p.params, auto: true } } : p));
    const re = resolveAuto(autoBack, S).pieces;
    const jr = judge(re, S);
    // keep the automatic height only if it is as safe as the one found (it is the lowest that works, plus a margin)
    if (!bestJ.ok || (jr.ok && finishShare(jr.layout.placed, S, 100) >= finishShare(bestJ.layout.placed, S, 100))) final = autoBack;
  }
  const changes = [];
  final.forEach((p, i) => {
    for (const [key, v] of Object.entries(p.params)) {
      const old = pieces[i].params?.[key] ?? (key === 'height' && p.type === 'start' ? base[i].params.height : num(p.type, key)?.def);
      if (key === 'auto' || typeof v !== 'number' || old === undefined || Math.abs(v - old) < 1e-6) continue;
      if (p.type === 'start' && wasAuto) continue; // described below
      const spec = num(p.type, key);
      changes.push(`Piece ${i + 1} (${PIECES[p.type].label}): ${spec.label.toLowerCase()} ${+(+old).toFixed(1)} → ${+v.toFixed(1)} ${spec.unit || ''}`.trim());
    }
  });
  if (wasAuto && !final[startI].params.auto) changes.push(`Piece ${startI + 1} (Start hill): automatic height ${base[startI].params.height} mm → fixed ${best[startI].params.height} mm (finishes more often when real values differ)`);
  return { pieces: final, ok: bestJ.ok, tests, changes, before: { ok: before.ok, problems: before.problems }, after: { ok: bestJ.ok, problems: bestJ.problems } };
}

// How sure is it? Rerun the design with the values we can't know exactly varied within
// their uncertainty, and count how often the car still finishes.
export const UNCERTAIN = [
  ['rollLoss', 0.75, 1.25, 'rolling loss'], ['wallLoss', 0.5, 1.5, 'wall rub'], ['carMass', 0.85, 1.15, 'car weight'],
  ['carCd', 0.7, 1.3, 'air drag'], ['carArea', 0.8, 1.2, 'car front area'], ['restitution', 0.5, 1.5, 'landing bounce'],
  ['jointStep', 0, 2, 'step at the joints (print tolerance)'], ['tipRatio', 0.9, 1.1, 'tip-over ratio'], ['wheelMass', 0.5, 1.5, 'wheel weight'],
];
function varied(S, r) {
  const Sv = { ...S };
  for (const [key, lo, hi] of UNCERTAIN) Sv[key] = (S[key] ?? 0) * (lo + r() * (hi - lo));
  Sv.restitution = Math.min(0.9, Sv.restitution);
  return Sv;
}
const finishes = (sim) => sim.ok && !(sim.events || []).some((e) => e.serious);
function finishShare(placed, S, runs) {
  const r = rng(5); let n = 0;
  for (let k = 0; k < runs; k++) { const Sv = varied(S, r); if (finishes(simulate(placed, Sv, Sv.launchSpeed))) n++; }
  return n / runs;
}
export function robustness(pieces, S, { runs = 100, seed = 11 } = {}) {
  const resolved = pieces.some((p) => p.type === 'start' && (p.params?.auto ?? true)) ? resolveAuto(pieces, S).pieces : pieces;
  const layout = layoutTrack(resolved, S); // the shape doesn't change, only the physics values
  const r = rng(seed), why = new Map();
  let finished = 0;
  for (let k = 0; k < runs; k++) {
    const Sv = varied(S, r);
    const sim = simulate(layout.placed, Sv, Sv.launchSpeed);
    if (finishes(sim)) finished++;
    else {
      const text = sim.ok ? `piece ${(sim.events.find((e) => e.serious).piece) + 1}: ${sim.events.find((e) => e.serious).note}` : `piece ${sim.piece + 1}: ${sim.why}`;
      why.set(text, (why.get(text) || 0) + 1);
    }
  }
  return { runs, finished, reasons: [...why.entries()].sort((a, b) => b[1] - a[1]).map(([text, count]) => ({ text, count })) };
}
