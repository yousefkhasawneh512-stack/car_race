// One full check of a track: build it, test-run the car, and look for flaws.
// Used by the AI designer (server) and can be used by the page.
import { PIECES, layoutTrack, triStats, fitsBed, pieceParams, len, sub, splitForBed } from './geometry.js';
import { simulate, autoStartHeight } from './physics.js';

// Track parts that pass through each other (or too close above each other for the car).
export function findCollisions(placed, S) {
  const pts = placed.flatMap((pl) => pl.drive.map((q) => ({ ...q, piece: pl.index })));
  let run = 0;
  pts.forEach((q, i) => { if (i) run += len(sub(q.p, pts[i - 1].p)); q.s0 = run; });
  const cell = 60, grid = new Map();
  const key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  pts.forEach((q, i) => { const k = key(q.p[0], q.p[2]); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  const clearance = 32 + S.floorThick + S.wallHeight; // room the car needs under a track above it
  const found = new Map();
  pts.forEach((q, i) => {
    const cx = Math.floor(q.p[0] / cell), cz = Math.floor(q.p[2] / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of grid.get(`${cx + dx},${cz + dz}`) || []) {
        if (j <= i) continue;
        const o = pts[j];
        if (Math.abs(o.s0 - q.s0) < 250) continue; // neighbours along the track
        if (q.u[1] < 0.5 || o.u[1] < 0.5) continue; // inside a loop the track passes itself by design
        const h = Math.hypot(o.p[0] - q.p[0], o.p[2] - q.p[2]);
        if (h < S.trackWidth + 4 && Math.abs(o.p[1] - q.p[1]) < clearance) {
          const k = `${Math.min(q.piece, o.piece)}-${Math.max(q.piece, o.piece)}`;
          if (!found.has(k)) found.set(k, { pieces: [q.piece, o.piece], at: q.p.map((v) => Math.round(v)), gapHeight: Math.round(Math.abs(o.p[1] - q.p[1])) });
        }
      }
    }
  });
  return [...found.values()];
}

export function resolveAuto(pieces, S) {
  const h = autoStartHeight(pieces, S, layoutTrack);
  return { autoHeight: h, pieces: pieces.map((p) => (p.type === 'start' && (p.params?.auto ?? true) && h ? { ...p, params: { ...p.params, height: h } } : p)) };
}

// The rules for a good track, shared by the full check, the AI and Auto-fix.
// pieces must already have their start height (no auto).
export function judge(resolved, S) {
  const layout = layoutTrack(resolved, S);
  const sim = simulate(layout.placed, S, S.launchSpeed);
  const collisions = findCollisions(layout.placed, S);
  const problems = [];
  if (!sim.ok) problems.push(`Test run failed at piece ${sim.piece + 1} (${resolved[sim.piece]?.type}): ${sim.why}`);
  for (const c of collisions) problems.push(`Pieces ${c.pieces[0] + 1} and ${c.pieces[1] + 1} hit each other near x=${c.at[0]} z=${c.at[2]} mm (height difference ${c.gapHeight} mm; the car needs about ${32 + S.floorThick + S.wallHeight} mm).`);
  for (const e of sim.events || []) if (e.serious) problems.push(`Piece ${e.piece + 1}: ${e.note}`);
  const sagging = (sim.spans || []).filter((sp) => sp.sag > sp.L / 250);
  for (const sp of sagging) problems.push(`Piece ${sp.piece + 1}: the track sags ${sp.sag.toFixed(1)} mm under the car between supports ${Math.round(sp.L)} mm apart (the usual limit is 1/250 of the gap, ${(sp.L / 250).toFixed(1)} mm). Move it so a stand fits underneath (no track below), shorten the gap or make the floor thicker.`);
  if (sim.ok && sim.speed < 0.3) problems.push(`The car only just reaches the finish (${sim.speed.toFixed(2)} m/s); small real-world differences could stop it.`);
  if (sim.ok && sim.maxTipRatio > 0.85 * (S.tipRatio ?? 1.75)) problems.push(`Piece ${sim.maxTipPiece + 1}: the car is close to tipping over the wall (ratio ${sim.maxTipRatio} of ${S.tipRatio ?? 1.75}).`);
  if (sim.ok && sim.minTopMargin < 0.25) problems.push(`A loop is only just made (floor force at the top ${sim.minTopMargin.toFixed(2)} g); aim for at least 0.25 g.`);
  return { layout, sim, collisions, problems, ok: sim.ok && problems.length === 0 };
}

export function analyzeTrack(pieces, S) {
  const bad = pieces.map((p, i) => (!PIECES[p?.type] ? i : -1)).filter((i) => i >= 0);
  if (bad.length) return { ok: false, problems: [`Unknown piece type at index ${bad.join(', ')}. Allowed: ${Object.keys(PIECES).join(', ')}`] };
  const { autoHeight, pieces: resolved } = resolveAuto(pieces, S);
  const { layout, sim, problems, ok } = judge(resolved, S);
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], length = 0, tooBig = 0, vol = 0;
  for (const pl of layout.placed) {
    for (let i = 0; i < pl.drive.length; i++) {
      const p = pl.drive[i].p;
      for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); }
      if (i) length += len(sub(p, pl.drive[i - 1].p));
    }
    const st = triStats(pl.tris); vol += st.vol;
    if (!fitsBed(st, S, pl.type).ok) tooBig++;
  }
  return {
    ok,
    problems,
    testRun: {
      finished: sim.ok, timeSeconds: +sim.time.toFixed(2), finishSpeed: +sim.speed.toFixed(2), topSpeed: sim.topSpeed,
      airTimeSeconds: sim.airTime, loopTopForceG: Number.isFinite(sim.minTopMargin) ? +sim.minTopMargin.toFixed(2) : null,
      worstTipRatio: sim.maxTipRatio, speedEnteringEachPiece: sim.entrySpeeds,
      joints: sim.joints, energyLostAtJointsMJ: sim.jointLossMJ, energyLostToTrackFlexMJ: sim.sagLossMJ,
      worstSagMm: (sim.spans || []).length ? +Math.max(...sim.spans.map((sp) => sp.sag)).toFixed(2) : 0,
      highestBounceMm: sim.maxBounceMm, notes: (sim.events || []).filter((e) => !e.serious).map((e) => `Piece ${e.piece + 1}: ${e.note}`),
    },
    autoStartHeight: autoHeight,
    size: { lengthOfTrack: Math.round(length), footprintX: Math.round(mx[0] - mn[0]), footprintZ: Math.round(mx[2] - mn[2]), height: Math.round(mx[1] - mn[1] + S.floorThick) },
    printing: { pieces: resolved.length, tooBigForBed: tooBig, partsAfterAutoSplit: tooBig ? splitForBed(resolved, S).length : resolved.length, plasticGramsSolid: Math.round((vol / 1000) * S.plaDensity) },
    resolvedPieces: resolved.map((p) => ({ type: p.type, params: pieceParams(p), ...(p.range ? { range: p.range } : {}) })),
  };
}
