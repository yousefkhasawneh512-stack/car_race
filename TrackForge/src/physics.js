// Test run of a 1:64 die-cast car along the track.
// Forces per unit of car mass, stepped along the track:
//  - gravity (exact),
//  - rolling + axle friction ∝ floor contact force (coefficient: measure it with
//    the "Calibrate with my car" test, which makes this the most accurate part),
//  - side-wall rubbing ∝ wall contact force in curves,
//  - air drag ½·ρ·Cd·A·v² using your car's weight and size,
//  - loops/crests: the car leaves the track when the floor would have to pull,
//  - flat curves: the car tips over the wall when sideways/down force is too big,
//  - jumps: real projectile flight, landing keeps the speed along the landing slope.
// Numbers that are estimates are labelled in Settings.
import { sub, dot, len, mul, add, norm } from './geometry.js';

const g = 9810; // mm/s²
const RHO = 1.2; // kg/m³, air at about 20 °C

export function simulate(placed, S, startSpeed = 0) {
  const pts = [];
  for (const pl of placed) for (const q of pl.drive) {
    const prev = pts[pts.length - 1];
    if (prev && len(sub(q.p, prev.p)) < 0.01 && !q.air) continue;
    pts.push(q);
  }
  // air drag per unit mass, in 1/mm (a = cDrag · v²)
  const cDrag = (0.5 * RHO * (S.carCd ?? 0.4) * ((S.carArea ?? 5) / 1e4)) / ((S.carMass ?? 35) / 1000) / 1000;
  const frames = [], entry = [], events = [];
  let v2 = (startSpeed * 1000) ** 2, time = 0, minTopMargin = Infinity, maxV = 0, maxTip = 0, maxTipPiece = -1, air = 0;
  const stats = () => ({ entrySpeeds: entry.map((v) => +(v ?? 0).toFixed(2)), topSpeed: +(maxV / 1000).toFixed(2), maxTipRatio: +maxTip.toFixed(2), maxTipPiece, airTime: +air.toFixed(2), events });
  const fail = (i, why) => ({ ok: false, why, at: pts[i].p, piece: pts[i].piece, frames, time, speed: Math.sqrt(Math.max(v2, 0)) / 1000, minTopMargin, ...stats() });
  frames.push({ p: pts[0].p, t: pts[0].t, u: pts[0].u, time });
  entry[pts[0].piece] = Math.sqrt(v2) / 1000;
  if (v2 <= 0 && pts.length > 1 && pts[1].p[1] >= pts[0].p[1] - 0.01) {
    return fail(0, 'The car has no speed at the start. Begin with a start hill, or set a launcher speed.');
  }
  const tipLimit = S.tipRatio ?? 1.75;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (b.piece !== a.piece && entry[b.piece] === undefined) entry[b.piece] = Math.sqrt(v2) / 1000;
    if (b.air) {
      // flight from a kicker to whatever is ahead
      const v = Math.sqrt(v2);
      const hd = norm([a.t[0], 0, a.t[2]]);
      const vh = v * Math.hypot(a.t[0], a.t[2]), vy = v * a.t[1];
      let landed = -1, tau = 0;
      const above = (p) => { // height of the flight path above point p (and the flight time to it)
        const t = dot(sub(p, a.p), hd) / vh;
        return [a.p[1] + vy * t - 0.5 * g * t * t - p[1], t];
      };
      for (let j = i + 1; j < pts.length && (j === i + 1 || !pts[j].air); j++) {
        const [hj, tj] = above(pts[j].p);
        if (hj <= 0.5) {
          if (j === i + 1) {
            if (hj < -6) return fail(j, 'Jump too short: the car hits the front of the landing. Add height before the jump or make the gap smaller.');
            tau = tj; landed = j; break;
          }
          // the car comes down between two track points: find exactly where
          const P = pts[j - 1], Q = pts[j];
          let lo = 0, hi = 1;
          for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (above(add(P.p, mul(sub(Q.p, P.p), m)))[0] > 0.5) lo = m; else hi = m; }
          const X = add(P.p, mul(sub(Q.p, P.p), hi));
          tau = above(X)[1];
          pts.splice(j, 0, { ...Q, p: X, air: false });
          landed = j; break;
        }
      }
      if (landed < 0) return fail(i, 'Jump too long: the car flies past the end of the landing. Make the gap bigger or the kicker flatter.');
      const steps = 12;
      for (let k = 1; k <= steps; k++) {
        const tt = (tau * k) / steps;
        const p = add(add(a.p, mul(hd, vh * tt)), [0, vy * tt - 0.5 * g * tt * tt, 0]);
        frames.push({ p, t: norm(add(mul(hd, vh), [0, vy - g * tt, 0])), u: [0, 1, 0], time: time + tt });
      }
      time += tau; air += tau;
      const L = pts[landed];
      for (let j = i + 1; j <= landed; j++) if (entry[pts[j].piece] === undefined) entry[pts[j].piece] = v / 1000;
      const vImp = add(mul(hd, vh), [0, vy - g * tau, 0]);
      const along = dot(vImp, L.t);
      const vAfter = Math.max(0, along) * (S.landingKeep ?? 0.85);
      if (dot(vImp, L.u) < -2500) events.push({ piece: L.piece, note: `hard landing (${(-dot(vImp, L.u) / 1000).toFixed(1)} m/s down) — the car may bounce or flip` });
      v2 = vAfter * vAfter;
      i = landed - 1;
      continue;
    }
    const d = sub(b.p, a.p), ds = len(d);
    if (ds < 1e-6) continue;
    const kappa = mul(sub(b.t, a.t), 1 / ds);
    const u = norm(add(a.u, b.u)), s = norm(add(a.s, b.s));
    const an = g * u[1] + v2 * dot(kappa, u);   // floor push needed per unit mass
    const al = g * s[1] + v2 * dot(kappa, s);   // wall push needed per unit mass
    if (u[1] < -0.3) minTopMargin = Math.min(minTopMargin, an / g);
    if (an < -0.02 * g && u[1] >= 0.3) { // short hop over a crest
      v2 -= 2 * g * (b.p[1] - a.p[1]); air += ds / Math.sqrt(Math.max(v2, 1));
      time += ds / Math.sqrt(Math.max(v2, 1)); frames.push({ p: b.p, t: b.t, u: b.u, time }); continue;
    }
    if (an < -0.02 * g && u[1] < 0.3) return fail(i, 'The car falls off here: not enough speed for this loop. Make the start higher or the loop smaller.');
    if (an > 0.2 * g) {
      const tip = Math.abs(al) / an;
      if (tip > maxTip) { maxTip = tip; maxTipPiece = a.piece; }
      if (tip > tipLimit) return fail(i, 'The car tips over the side wall in this curve: too fast for this radius. Add banking, make the radius bigger or lower the start.');
    }
    const loss = 2 * (S.rollLoss * Math.max(an, 0) + S.wallLoss * Math.abs(al) + cDrag * v2) * ds;
    const v2n = v2 - 2 * g * (b.p[1] - a.p[1]) - loss;
    if (v2n <= 0) return fail(i, 'The car runs out of speed here and rolls back. Make the start higher.');
    time += ds / ((Math.sqrt(v2) + Math.sqrt(v2n)) / 2);
    v2 = v2n;
    maxV = Math.max(maxV, Math.sqrt(v2));
    frames.push({ p: b.p, t: b.t, u: b.u, time });
  }
  return { ok: true, frames, time, speed: Math.sqrt(v2) / 1000, minTopMargin, ...stats() };
}

// Rolling coefficient from a simple test with the real car:
// let it roll from rest down a straight piece of real track propped up at
// height h (mm), track length L (mm) along the slope, and measure how far it
// rolls on the flat afterwards, d (mm). Energy: g·h = μ·g·(horizontal run + d).
export function calibrateRoll(h, L, d) {
  if (!(h > 0 && L > h && d >= 0)) return null;
  return h / (Math.sqrt(L * L - h * h) + d);
}

// Find the lowest start-hill height that gets the car to the finish, plus a safety margin.
export function autoStartHeight(pieces, S, layoutFn) {
  const idx = pieces.findIndex((p) => p.type === 'start' && (p.params?.auto ?? true));
  if (idx < 0) return null;
  let furthest = -1, furthestH = 40;
  const tryH = (h) => {
    const copy = pieces.map((p, i) => (i === idx ? { ...p, params: { ...p.params, height: h } } : p));
    const r = simulate(layoutFn(copy, S).placed, S, S.launchSpeed);
    const reached = r.ok ? Infinity : r.piece;
    if (reached > furthest) { furthest = reached; furthestH = h; }
    return r.ok;
  };
  const margin = 1 + (S.safetyMargin ?? 20) / 100;
  for (let h = 40; h <= 2000; h += 10) {
    if (!tryH(h)) continue;
    let best = Math.ceil((h * margin) / 10) * 10;        // extra for real-world differences
    while (best > h && !tryH(best)) best -= 10;           // jumps can overshoot if too high
    return best;
  }
  return furthestH; // nothing works: the height that got the car furthest, so the failure shown is the real problem
}
