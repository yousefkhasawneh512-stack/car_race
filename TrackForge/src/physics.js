// Test run of a 1:64 die-cast car along the track.
// Forces per unit of car mass, stepped along the track:
//  - gravity (exact),
//  - rolling + axle friction ∝ floor contact force (coefficient: measure it with
//    the "Calibrate with my car" test, which makes this the most accurate part),
//  - side-wall rubbing ∝ wall contact force in curves,
//  - air drag ½·ρ·Cd·A·v² using your car's weight and size,
//  - loops/crests: the car leaves the track when the floor would have to pull,
//  - curves: the car tips over when sideways ÷ down force passes a limit. With a normal wall
//    (no taller than the wheel radius, so the wheel can climb it) the car rolls about its outer
//    wheels: limit = b ÷ hc (the tip-over ratio; b = half the wheel track, hc = centre-of-mass
//    height = b ÷ tip-over ratio). A wall taller than the wheel radius stops the wheel, and the
//    car can only roll over the wall's top edge: limit = b ÷ (hc − wall). A wall as tall as the
//    centre of mass holds the car in; the wall then takes the side push (wall rub loss),
//  - jumps: real projectile flight; on landing the speed along the track is kept and the
//    speed into the track bounces back × restitution (measure it with the drop test),
//  - spinning up the wheels: kinetic energy ½·(m + I/r²)·v², wheels as solid discs,
//  - joints: a step of height h hit by a wheel of radius r keeps (1 − h/r) of the speed
//    (angular momentum about the step edge); steps up and down average to h/r of the energy,
//  - track flex: each span between supports bends like a beam (E·I of the U profile);
//    the plastic's internal damping takes π·η·½·F·δ of energy per span.
// Numbers that are estimates are labelled in Settings.
import { sub, dot, len, mul, add, norm } from './geometry.js';
import { boost } from './booster.js';

const g = 9810; // mm/s²
const b2wall = (q) => q.wall ?? Infinity;
const RHO = 1.2; // kg/m³, air at about 20 °C

// Bending stiffness E·I (N·mm²) and weight per mm (N/mm) of the U-shaped track profile.
export function trackBeam(S) {
  const W = S.trackWidth, tf = S.floorThick, tw = S.wallThick, hw = S.wallHeight;
  const A1 = W * tf, y1 = tf / 2, I1 = (W * tf ** 3) / 12;
  const A2 = 2 * tw * hw, y2 = tf + hw / 2, I2 = (2 * tw * hw ** 3) / 12;
  const A = A1 + A2, yc = (A1 * y1 + A2 * y2) / A;
  const I = I1 + A1 * (y1 - yc) ** 2 + I2 + A2 * (y2 - yc) ** 2;
  return { EI: (S.plaModulus ?? 3400) * I, w: (A * (S.plaDensity ?? 1.24) / 1000) * 9.81 / 1000 };
}

// Spans of raised track between two supports (a stand, the table, or a self-supporting
// piece: loop ring, spiral with posts, stunt-ramp base) and how far each one sags.
export function trackSag(placed, S) {
  const { EI, w } = trackBeam(S);
  const F = ((S.carMass ?? 35) / 1000) * 9.81; // N
  const rigid = new Set(['loop', 'spiral', 'kicker']);
  // supports along the track, in driving order: stands, track on the table, self-supporting pieces
  const marks = [];
  for (const pl of placed) {
    for (const s0 of pl.standS || []) marks.push({ s0, piece: pl.index });
    for (const q of pl.drive) {
      if (q.air) { marks.push({ s0: q.s0 - 1e-6, air: true }); continue; }
      const onTable = q.p[1] - S.floorThick < 12;
      if (onTable || rigid.has(pl.type)) marks.push({ s0: q.s0, onTable, piece: pl.index });
    }
  }
  marks.sort((a, b) => a.s0 - b.s0);
  const spans = [];
  let last = null;
  for (const m of marks) {
    if (m.air) { last = null; continue; } // no beam across a jump gap
    // both ends on the table: it lies on the table
    if (last && m.s0 - last.s0 > 1 && !(m.onTable && last.onTable)) {
      const L = m.s0 - last.s0;
      const dCar = (F * L ** 3) / (48 * EI), dSelf = (5 * w * L ** 4) / (384 * EI);
      spans.push({ s0: last.s0, s1: m.s0, L, dCar, dSelf, sag: dCar + dSelf, piece: m.piece });
    }
    last = m;
  }
  return spans;
}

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
  const mass = (S.carMass ?? 35) / 1000;                          // kg
  const k = (S.carMass ?? 35) / ((S.carMass ?? 35) + 0.5 * (S.wheelMass ?? 1)); // share of energy that moves the car (rest spins the wheels)
  const jointKeep = 1 - Math.min(0.5, (S.jointStep ?? 0.1) / ((S.wheelDia ?? 10) / 2)); // energy kept per joint
  const e = Math.min(0.95, Math.max(0, S.restitution ?? 0.3));
  const sag = trackSag(placed, S), eta = S.plaLossFactor ?? 0.02;
  const Fcar = mass * 9.81;
  let sagIdx = 0, sagLossJ = 0, joints = 0, jointLossJ = 0, maxBounce = 0, maxShare = 0;
  let v2 = (startSpeed * 1000) ** 2, time = 0, minTopMargin = Infinity, maxV = 0, maxTip = 0, maxTipPiece = -1, air = 0;
  const stats = () => ({ entrySpeeds: entry.map((v) => +(v ?? 0).toFixed(2)), topSpeed: +(maxV / 1000).toFixed(2), maxTipRatio: +maxTip.toFixed(2), maxTipShare: +maxShare.toFixed(2), maxTipPiece, airTime: +air.toFixed(2), events,
    joints, jointLossMJ: +(jointLossJ * 1000).toFixed(3), sagLossMJ: +(sagLossJ * 1000).toFixed(4), maxBounceMm: +maxBounce.toFixed(1), spans: sag });
  const ke = (vv2) => 0.5 * mass * (vv2 / 1e6) / k; // J, wheels included
  const fail = (i, why) => ({ ok: false, why, at: pts[i].p, piece: pts[i].piece, frames, time, speed: Math.sqrt(Math.max(v2, 0)) / 1000, minTopMargin, ...stats() });
  frames.push({ p: pts[0].p, t: pts[0].t, u: pts[0].u, time, v: Math.sqrt(v2) / 1000 });
  entry[pts[0].piece] = Math.sqrt(v2) / 1000;
  const boostAt = (q) => { // booster wheels throw the car forward (booster.js)
    const r = boost(Math.sqrt(Math.max(v2, 0)) / 1000, mass, q.boost);
    events.push({ type: 'boost', piece: q.piece, note: `booster throws the car from ${(Math.sqrt(Math.max(v2, 0)) / 1000).toFixed(2)} to ${r.vOut.toFixed(2)} m/s` });
    v2 = (r.vOut * 1000) ** 2;
  };
  const firstBoost = pts.findIndex((q) => q.boost);
  const used = new Set();
  if (firstBoost >= 0 && v2 <= 0 && pts.slice(0, firstBoost + 1).every((q) => Math.abs(q.p[1] - pts[0].p[1]) < 0.01)) { boostAt(pts[firstBoost]); used.add(firstBoost); } // car set down in a booster at the start
  if (v2 <= 0 && pts.length > 1 && pts[1].p[1] >= pts[0].p[1] - 0.01) {
    return fail(0, 'The car has no speed at the start. Begin with a start hill, or set a launcher speed.');
  }
  const tipLimit = S.tipRatio ?? 1.75, halfT = S.carHalfTrack ?? 13, hc = halfT / tipLimit, rWheel = (S.wheelDia ?? 10) / 2;
  const limitAt = (wall) => (wall <= rWheel ? tipLimit : wall >= hc ? Infinity : halfT / (hc - wall));

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (a.boost && !a.air && !used.has(i)) boostAt(a);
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
        frames.push({ p, t: norm(add(mul(hd, vh), [0, vy - g * tt, 0])), u: [0, 1, 0], time: time + tt, v: Math.hypot(vh, vy - g * tt) / 1000 });
      }
      time += tau; air += tau;
      const L = pts[landed];
      for (let j = i + 1; j <= landed; j++) if (entry[pts[j].piece] === undefined) entry[pts[j].piece] = v / 1000;
      const vImp = add(mul(hd, vh), [0, vy - g * tau, 0]);
      const vt = Math.max(0, dot(vImp, L.t)), vn = Math.max(0, -dot(vImp, L.u));
      if (vn > 2500) events.push({ piece: L.piece, note: `hard landing (${(vn / 1000).toFixed(1)} m/s down) — the car may flip`, serious: true });
      v2 = vt * vt;
      // bounces: each hop leaves with e × the speed it came down with, until the car settles
      const gn = g * Math.max(0.2, L.u[1]);
      let hopT = vn * e > 50 ? (2 * vn * e) / gn / (1 - e) : 0;
      const hopH = (vn * e) ** 2 / (2 * gn);
      i = landed - 1;
      // the car skims along the track while hopping: gravity along the track, no rolling losses.
      // Bouncing above the side wall only matters if the track turns away under the car meanwhile.
      const firstHop = (2 * vn * e) / gn;
      let hopped = 0, turnsUnder = false;
      while (hopT > 0 && i < pts.length - 2 && !pts[i + 1].air) {
        const A = pts[i], B = pts[i + 1], ds = len(sub(B.p, A.p));
        const dt = ds / Math.max(Math.sqrt(v2), 1);
        v2 = Math.max(1, v2 - 2 * g * (B.p[1] - A.p[1]));
        hopT -= dt; time += dt; air += dt; hopped += dt; i++;
        if (hopped < firstHop && dot(B.t, L.t) < Math.cos((5 * Math.PI) / 180)) turnsUnder = true;
        frames.push({ p: B.p, t: B.t, u: B.u, time, v: Math.sqrt(v2) / 1000 });
      }
      if (hopH > 1) {
        maxBounce = Math.max(maxBounce, hopH);
        const out = hopH > S.wallHeight && turnsUnder;
        events.push({ piece: L.piece, serious: out, note: `bounces ${hopH.toFixed(0)} mm high on landing` +
          (out ? ` while the track turns under it — higher than the ${S.wallHeight} mm side wall, so it can fly out. Land on a straight, or lower the jump speed` : '') });
      }
      continue;
    }
    const d = sub(b.p, a.p), ds = len(d);
    if (ds < 1e-6) continue;
    if (b.piece !== a.piece) { // a joint: the wheels bump over the small step between two pieces
      const before = v2; v2 *= jointKeep; joints++; jointLossJ += ke(before) - ke(v2);
    }
    while (sagIdx < sag.length && (sag[sagIdx].s0 + sag[sagIdx].s1) / 2 <= (b.s0 ?? -1)) { // the car crosses the middle of a sagging span
      const lossJ = Math.PI * eta * 0.5 * Fcar * (sag[sagIdx].dCar / 1000);
      sagLossJ += lossJ; v2 = Math.max(0, v2 - (lossJ / ke(1)) ); sagIdx++;
    }
    const kappa = mul(sub(b.t, a.t), 1 / ds);
    const u = norm(add(a.u, b.u)), s = norm(add(a.s, b.s));
    const an = g * u[1] + v2 * dot(kappa, u);   // floor push needed per unit mass
    const al = g * s[1] + v2 * dot(kappa, s);   // wall push needed per unit mass
    if (u[1] < -0.3) minTopMargin = Math.min(minTopMargin, an / g);
    if (an < -0.02 * g && u[1] >= 0.3) { // short hop over a crest
      v2 -= 2 * g * (b.p[1] - a.p[1]); air += ds / Math.sqrt(Math.max(v2, 1));
      time += ds / Math.sqrt(Math.max(v2, 1)); frames.push({ p: b.p, t: b.t, u: b.u, time, v: Math.sqrt(Math.max(v2, 0)) / 1000 }); continue;
    }
    if (an < -0.02 * g && u[1] < 0.3) return fail(i, 'The car falls off here: not enough speed for this loop. Make the start higher or the loop smaller.');
    if (an > 0.2 * g) {
      const tip = Math.abs(al) / an, lim = limitAt(Math.min(a.wall ?? S.wallHeight, b2wall(b))), share = tip / lim;
      if (tip > maxTip) maxTip = tip;
      if (share > maxShare) { maxShare = share; maxTipPiece = a.piece; }
      if (share > 1) return fail(i, `The car tips over the side wall in this curve: too fast for this radius. Add banking, make the radius bigger, give the curve taller walls (over ${Math.ceil(rWheel)} mm, the wheel radius, so the wheel cannot climb them; ${Math.ceil(hc)} mm, the car's centre of mass, holds it in) or lower the start.`);
    }
    const loss = 2 * (S.rollLoss * Math.max(an, 0) + S.wallLoss * Math.abs(al) + cDrag * v2) * ds;
    const v2n = v2 - k * (2 * g * (b.p[1] - a.p[1]) + loss);
    if (v2n <= 0) return fail(i, 'The car runs out of speed here and rolls back. Make the start higher.');
    time += ds / ((Math.sqrt(v2) + Math.sqrt(v2n)) / 2);
    v2 = v2n;
    maxV = Math.max(maxV, Math.sqrt(v2));
    frames.push({ p: b.p, t: b.t, u: b.u, time, v: Math.sqrt(v2) / 1000 });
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
