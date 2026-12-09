// Track geometry: every piece is a centre-line path with a U-shaped cross
// section swept along it, plus straight joint zones at each end.
// Units: millimetres. Local piece frame: x = forward, y = up, z = right.
import { boosterLayout, ring, FA130 } from './boosterparts.js';

// ---------- tiny vector helpers ----------
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const smooth = (f) => f * f * (3 - 2 * f);
const clamp01 = (f) => Math.max(0, Math.min(1, f));
const DEG = Math.PI / 180;
const Y = [0, 1, 0];

// rotate a vector about the vertical axis; positive yaw turns left (+x towards -z)
export function rotY(v, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

// ---------- mesh builder ----------
export class MeshBuilder {
  constructor() { this.v = []; this.xf = null; }
  tri(a, b, c) {
    if (this.xf) { a = this.xf(a); b = this.xf(b); c = this.xf(c); }
    this.v.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // box in a frame: local (x,y,z) -> o + t*x + u*y + s*z
  box(fr, x0, x1, y0, y1, z0, z1) {
    const P = (x, y, z) => add(add(add(fr.o, mul(fr.t, x)), mul(fr.u, y)), mul(fr.s, z));
    const c = (i, j, k) => P(i ? x1 : x0, j ? y1 : y0, k ? z1 : z0);
    this.quad(c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0));
    this.quad(c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1));
    this.quad(c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1));
    this.quad(c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0));
    this.quad(c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0));
    this.quad(c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1));
  }
}
export const levelFrame = (o, yaw) => ({ o, t: rotY([1, 0, 0], yaw), u: [0, 1, 0], s: rotY([0, 0, 1], yaw) });

// U profile in (side, up); counter-clockwise
function profile(S) {
  const W = S.trackWidth / 2, tf = S.floorThick, h = S.wallHeight, tw = S.wallThick;
  return [[-W, -tf], [W, -tf], [W, h], [W - tw, h], [W - tw, 0], [-W + tw, 0], [-W + tw, h], [-W, h]];
}
const CAP = [[0, 1, 4], [0, 4, 5], [1, 2, 3], [1, 3, 4], [0, 5, 6], [0, 6, 7]];

function sweep(mb, pts, S, capStart, capEnd) {
  const pr = profile(S);
  const rings = pts.map((f) => pr.map(([x, y]) => add(add(f.p, mul(f.s, x)), mul(f.u, y))));
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < pr.length; j++) {
      const k = (j + 1) % pr.length;
      mb.quad(rings[i][j], rings[i + 1][j], rings[i + 1][k], rings[i][k]);
    }
  }
  const r0 = rings[0], r1 = rings[rings.length - 1];
  if (capStart) for (const [a, b, c] of CAP) mb.tri(r0[a], r0[b], r0[c]);
  if (capEnd) for (const [a, b, c] of CAP) mb.tri(r1[a], r1[c], r1[b]);
}

// sample a path: posFn(f) -> point, f in [0,1]. RANGE lets a piece be cut into parts.
let RANGE = [0, 1];
function samplePath(posFn, n0, S, opt = {}) {
  const pts = [], [r0, r1] = RANGE;
  const n = Math.max(1, Math.ceil(n0 * (r1 - r0)));
  for (let i = 0; i <= n; i++) {
    const f = r0 + ((r1 - r0) * i) / n, e = 1e-4;
    let p = posFn(f);
    const t = norm(sub(posFn(Math.min(1, f + e)), posFn(Math.max(0, f - e))));
    let s = opt.sideFn ? opt.sideFn(f, t) : norm(cross(t, Y));
    let u = cross(s, t);
    const b = (opt.bankFn ? opt.bankFn(f) : 0) * DEG;
    if (b) {
      s = norm(add(mul(s, Math.cos(b)), mul(u, Math.sin(b))));
      u = cross(s, t);
      p = add(p, [0, (S.trackWidth / 2) * Math.abs(Math.sin(b)), 0]); // keep the low edge above ground
    }
    pts.push({ p, t, s, u, f });
  }
  return pts;
}
const envelope = (f) => smooth(clamp01(f / 0.25)) * smooth(clamp01((1 - f) / 0.25));

// ---------- piece catalogue ----------
const num = (key, label, unit, def, min, max, step) => ({ key, label, unit, def, min, max, step, kind: 'num' });
const bool = (key, label, def) => ({ key, label, def, kind: 'bool' });
const dir = (key, label, def) => ({ key, label, def, kind: 'dir' });

export const PIECES = {
  start: {
    label: 'Start hill', icon: '⛰', params: [
      bool('auto', 'Auto height (just tall enough)', true),
      num('height', 'Height', 'mm', 300, 30, 2000, 10), num('length', 'Slope length', 'mm', 450, 100, 2000, 10)],
    core(P) {
      const L = P.length, H = P.height, total = L;
      // steep-ish at the top so the car rolls by itself, level at the bottom
      const pos = (f) => [total * f, -H * (0.5 * (2 * f - f * f) + 0.5 * smooth(f)), 0];
      return {
        segs: [{ pts: (S) => samplePath(pos, Math.ceil(total / 8), S), startJoint: false, endJoint: true }],
        endP: [total, -H, 0], endYaw: 0,
        decor(mb, S) { // back stop so the car rests at the top
          const W = S.trackWidth / 2;
          mb.box(levelFrame([0, 0, 0], 0), -4, 0, -S.floorThick, S.wallHeight + 22, -W, W);
        },
      };
    },
  },
  straight: {
    label: 'Straight', icon: '━', params: [num('length', 'Length', 'mm', 300, 20, 3000, 10)],
    core(P) {
      return { segs: [{ pts: (S) => samplePath((f) => [P.length * f, 0, 0], 1, S), startJoint: true, endJoint: true }], endP: [P.length, 0, 0], endYaw: 0 };
    },
  },
  booster: {
    // Two motor-driven wheels pinch the car from the sides (physics in booster.js).
    // The motors, AA batteries and tyres are bought; the housing and gears are printed.
    label: 'Booster', icon: '⚡', params: [num('wheelDia', 'Booster wheel diameter', 'mm', 40, 20, 60, 1),
      num('wheelWidth', 'Booster wheel thickness', 'mm', 12, 4, 20, 1), num('gear', 'Gear ratio (motor turns per wheel turn)', '', 3, 1, 10, 0.5)],
    core(P) {
      const L = 120, g0 = L / 2 - P.wheelDia / 2, g1 = L / 2 + P.wheelDia / 2;
      const run = (a, b) => (S) => samplePath((f) => [a + (b - a) * f, 0, 0], 1, S);
      return {
        // side walls are left open where the wheels reach in to grip the car
        segs: [{ pts: run(0, g0), startJoint: true }, { pts: run(g0, g1), wall: 0 }, { pts: run(g1, L), endJoint: true }],
        endP: [L, 0, 0], endYaw: 0,
        decor(mb, S) { // housing under and beside the track: base, motor pockets, wheel axle posts
          const B = boosterLayout(P, S), F = levelFrame([0, 0, 0], 0), m = L / 2, W = S.trackWidth / 2;
          const px = FA130.flats / 2 + 0.15, pz = FA130.dia / 2 + 0.15, t = 2;   // motor pocket (0.3 mm clearance)
          const hx = Math.max(B.R + 3, px + t);
          for (const s of [1, -1]) {
            const Z = (a, b) => (s > 0 ? [a, b] : [-b, -a]);
            mb.box(F, m - hx, m + hx, B.baseBot, B.motorBot, ...Z(0, B.zM + pz + t));                 // base plate
            mb.box(F, m - hx, m + hx, B.motorBot, -S.floorThick, ...Z(W - 6, W));                    // rail under the track edge
            mb.box(F, m - px - t, m + px + t, B.motorBot, B.motorBot + 12, ...Z(B.zM - pz - t, B.zM - pz)); // motor pocket walls
            mb.box(F, m - px - t, m + px + t, B.motorBot, B.motorBot + 12, ...Z(B.zM + pz, B.zM + pz + t));
            mb.box(F, m - px - t, m - px, B.motorBot, B.motorBot + 12, ...Z(B.zM - pz, B.zM + pz));
            mb.box(F, m + px, m + px + t, B.motorBot, B.motorBot + 12, ...Z(B.zM - pz, B.zM + pz));
            const prev = mb.xf, cz = s * B.zW;                                                      // axle post, 3 mm axle pressed in
            mb.xf = (v) => { const w = [v[0] + m, v[1], v[2] + cz]; return prev ? prev(w) : w; };
            ring(mb, () => 4, 1.45, B.motorBot, B.disc0 - 0.5, 48);
            mb.xf = prev;
          }
        },
      };
    },
  },
  curve: {
    label: 'Curve', icon: '↶', params: [dir('dir', 'Direction', 'left'),
      num('angle', 'Angle', '°', 90, 5, 360, 5), num('radius', 'Radius', 'mm', 200, 80, 1500, 10), num('bank', 'Banking', '°', 0, 0, 45, 1), num('wall', 'Wall height (0 = normal)', 'mm', 0, 0, 30, 1)],
    core(P) {
      const d = P.dir === 'right' ? -1 : 1, A = P.angle * DEG, R = P.radius;
      const pos = (f) => { const a = A * f; return [R * Math.sin(a), 0, -d * R * (1 - Math.cos(a))]; };
      return {
        segs: [{ pts: (S) => samplePath(pos, Math.max(4, Math.ceil(A * R / 8)), S, { bankFn: (f) => d * P.bank * envelope(f) }), startJoint: true, endJoint: true }],
        endP: pos(1), endYaw: d * A,
      };
    },
  },
  ramp: {
    label: 'Ramp', icon: '⟋', params: [num('rise', 'Rise (minus = down)', 'mm', 80, -1500, 1500, 5), num('length', 'Length', 'mm', 300, 60, 3000, 10)],
    core(P) {
      const pos = (f) => [P.length * f, P.rise * smooth(f), 0];
      return { segs: [{ pts: (S) => samplePath(pos, Math.ceil(P.length / 8), S), startJoint: true, endJoint: true }], endP: pos(1), endYaw: 0 };
    },
  },
  hump: {
    label: 'Bump', icon: '⌒', params: [num('height', 'Height', 'mm', 30, 5, 300, 5), num('length', 'Length', 'mm', 260, 60, 2000, 10)],
    core(P) {
      const pos = (f) => [P.length * f, P.height * (1 - Math.cos(2 * Math.PI * f)) / 2, 0];
      return { segs: [{ pts: (S) => samplePath(pos, Math.ceil(P.length / 6), S), startJoint: true, endJoint: true }], endP: pos(1), endYaw: 0 };
    },
  },
  loop: {
    label: 'Loop', icon: '➰', params: [num('radius', 'Radius', 'mm', 100, 50, 400, 5)],
    core(P) {
      const R = P.radius;
      return {
        segs: [{
          pts: (S) => {
            const lat = S.trackWidth + 8; // side step so the exit passes beside the entry
            const pos = (f) => { const a = 2 * Math.PI * f; return [R * Math.sin(a), R * (1 - Math.cos(a)), lat * smooth(f)]; };
            return samplePath(pos, 180, S, { sideFn: (f, t) => norm(sub([0, 0, 1], mul(t, t[2]))) });
          }, startJoint: true, endJoint: true,
        }],
        endP: null, // depends on settings, filled in finalize
        endPFn: (S) => [0, 0, S.trackWidth + 8], endYaw: 0,
      };
    },
  },
  spiral: {
    label: 'Spiral', icon: '🌀', params: [dir('dir', 'Direction', 'left'),
      num('turns', 'Turns', '', 1, 0.25, 5, 0.25), num('radius', 'Radius', 'mm', 150, 80, 600, 10),
      num('rise', 'Height change (minus = down)', 'mm', -120, -1500, 1500, 10), num('bank', 'Banking', '°', 12, 0, 40, 1), num('wall', 'Wall height (0 = normal)', 'mm', 0, 0, 30, 1)],
    core(P) {
      const d = P.dir === 'right' ? -1 : 1, A = 2 * Math.PI * P.turns, R = P.radius;
      const pos = (f) => { const a = A * f; return [R * Math.sin(a), P.rise * smooth(f), -d * R * (1 - Math.cos(a))]; };
      return {
        segs: [{ pts: (S) => samplePath(pos, Math.ceil(A * R / 8), S, { bankFn: (f) => d * P.bank * envelope(f) }), startJoint: true, endJoint: true }],
        endP: pos(1), endYaw: d * A, noStands: true,
        posts(S) { // posts on the outside that hold every turn of the spiral
          if (P.turns < 0.75) return [];
          const ys = []; for (let i = 0; i <= 200; i++) ys.push(pos(i / 200)[1]);
          const bottom = Math.min(...ys) - S.floorThick;
          const rr = R + S.trackWidth / 2 + 4, out = [];
          for (let k = 0; k < 6; k++) {
            const phi = (k * Math.PI) / 3;
            const hs = [];
            for (let a = phi; a <= A; a += 2 * Math.PI) if (a > 0.08 * A && a < 0.92 * A) hs.push(pos(a / A)[1]);
            if (!hs.length) continue;
            out.push({ c: [rr * Math.sin(phi), 0, -d * R + d * rr * Math.cos(phi)], y0: bottom, y1: Math.max(...hs) + S.wallHeight + 8 });
          }
          return out;
        },
        decor(mb, S) {
          for (const p of this.posts(S)) mb.box(levelFrame(p.c, 0), -4, 4, p.y0, p.y1, -4, 4);
        },
      };
    },
  },
  jump: {
    label: 'Jump', icon: '⤴', params: [num('gap', 'Gap', 'mm', 80, 20, 600, 5), num('angle', 'Kicker angle', '°', 12, 3, 45, 1)],
    core(P) {
      const Lk = 140, G = P.gap, Ll = Math.round(140 + 0.8 * G), k = Math.tan(P.angle * DEG);
      const hk = (k * Lk) / 2, hl = hk - 3;
      const kick = (f) => [Lk * f, (k * (Lk * f) ** 2) / (2 * Lk), 0];
      const land = (f) => [Lk + G + Ll * f, hl * (1 - f) ** 2, 0];
      return {
        segs: [
          { pts: (S) => samplePath(kick, 40, S), startJoint: true, endJoint: false },
          { pts: (S) => samplePath(land, 40, S), startJoint: false, endJoint: true, air: true },
        ],
        endP: land(1), endYaw: 0,
        decor(mb, S, part) {
          const W = S.trackWidth / 2, g = -S.floorThick, F = levelFrame([0, 0, 0], 0);
          if (part !== 'land') mb.box(F, Lk - 14, Lk - 2, g, kick((Lk - 14) / Lk)[1] - S.floorThick, -W, W);
          if (part !== 'kick') mb.box(F, Lk + G + 2, Lk + G + 14, g, land(14 / Ll)[1] - S.floorThick, -W, W);
          if (!part) mb.box(F, Lk - 14, Lk + G + 14, g, g + 2, -W, W); // base plate keeps the gap exact
        },
      };
    },
  },
  kicker: {
    label: 'Stunt ramp', icon: '🛹', params: [num('length', 'Length', 'mm', 160, 60, 400, 10),
      num('angle', 'End angle', '°', 15, 3, 45, 1), num('gap', 'Distance to landing', 'mm', 120, 0, 800, 10)],
    core(P) {
      // a clip-on kicker with its own ribbed base; the car flies off its end and
      // lands on whatever piece comes next (placed "gap" further on, on the ground)
      const L = P.length, k = Math.tan(P.angle * DEG);
      const pos = (f) => [L * f, (k * (L * f) ** 2) / (2 * L), 0];
      return {
        segs: [{ pts: (S) => samplePath(pos, Math.ceil(L / 6), S), startJoint: true, endJoint: false }],
        noStands: true, airAfter: true,
        endFn: () => ({ o: [L + P.gap, 0, 0], t: [1, 0, 0], u: [0, 1, 0], s: [0, 0, 1] }),
        decor(mb, S) {
          const W = S.trackWidth / 2, g = -S.floorThick, F = levelFrame([0, 0, 0], 0);
          mb.box(F, 0, L, g - 2, g, -W - 6, W + 6);                      // base plate
          for (let x = 20; x <= L - 2; x += 18) {                       // ribs up to the floor
            const top = pos(Math.min(x, L - 2) / L)[1] - S.floorThick;
            if (top > g + 0.5) mb.box(F, x - 3, x, g, top, -W, W);
          }
        },
      };
    },
  },
  finish: {
    label: 'Finish', icon: '🏁', params: [num('length', 'Length', 'mm', 200, 80, 1000, 10)],
    core(P) {
      const L = P.length;
      return {
        segs: [{ pts: (S) => samplePath((f) => [L * f, 0, 0], 1, S), startJoint: true, endJoint: false }],
        endP: [L, 0, 0], endYaw: 0,
        decor(mb, S) {
          const W = S.trackWidth / 2, g = -S.floorThick, F = levelFrame([0, 0, 0], 0), m = L / 2;
          mb.box(F, L, L + 4, g, S.wallHeight + 18, -W, W);                    // end stop
          mb.box(F, m - 3, m + 3, g, 95, -W - 7, -W - 1); mb.box(F, m - 3, m + 3, g, 95, W + 1, W + 7); // arch posts
          mb.box(F, m - 3, m + 3, 95, 112, -W - 7, W + 7);                     // banner
          mb.box(F, -1, m + 3, g, g + 2, -W - 7, -W); mb.box(F, -1, m + 3, g, g + 2, W, W + 7);       // feet tie posts to track
        },
      };
    },
  },
};

export function pieceParams(piece) {
  const out = {};
  for (const p of PIECES[piece.type].params) out[p.key] = piece.params?.[p.key] ?? p.def;
  return out;
}

export const zoneLen = (S) => Math.max(S.holeFromEnd + S.holeLen / 2 + 4, 14);

// joint zone, local x in [0, Z]; side 'start' has its joint at x=0, 'end' at x=Z
function zone(mb, fr, side, S) {
  const Z = zoneLen(S), W = S.trackWidth / 2, tf = S.floorThick, h = S.wallHeight, tw = S.wallThick;
  const mode = side === 'start' ? S.startEnd : S.endEnd;
  const xj = side === 'start' ? 0 : Z, dir = side === 'start' ? 1 : -1;
  mb.box(fr, 0, Z, 0, h, -W, -W + tw);
  mb.box(fr, 0, Z, 0, h, W - tw, W);
  if (mode === 'holes') {
    const xc = xj + dir * S.holeFromEnd, x1 = xc - S.holeLen / 2, x2 = xc + S.holeLen / 2, hw = S.holeWidth / 2;
    mb.box(fr, 0, x1, -tf, 0, -W, W);
    mb.box(fr, x2, Z, -tf, 0, -W, W);
    mb.box(fr, x1, x2, -tf, 0, -W, -hw);
    mb.box(fr, x1, x2, -tf, 0, hw, W);
  } else {
    mb.box(fr, 0, Z, -tf, 0, -W, W);
  }
  if (mode === 'tab') {
    const a = xj - dir * S.tabLen, b = xj + dir * Z * 0.8, tw2 = S.tabWidth / 2;
    mb.box(fr, Math.min(a, b), Math.max(a, b), -tf - S.tabThick, -tf, -tw2, tw2);
    const xp = xj - dir * S.holeFromEnd, pl = S.holeLen / 2 - S.clearance, pw = S.holeWidth / 2 - S.clearance;
    mb.box(fr, xp - pl, xp + pl, -tf, -tf + tf * 0.9, -pw, pw);
  }
}

// frames: o = origin, t = forward, u = up, s = right
const ID = { o: [0, 0, 0], t: [1, 0, 0], u: [0, 1, 0], s: [0, 0, 1] };
const fW = (F, v) => add(add(add(F.o, mul(F.t, v[0])), mul(F.u, v[1])), mul(F.s, v[2]));
const dW = (F, v) => add(add(mul(F.t, v[0]), mul(F.u, v[1])), mul(F.s, v[2]));
const fL = (F, v) => { const d = sub(v, F.o); return [dot(d, F.t), dot(d, F.u), dot(d, F.s)]; };
const dL = (F, v) => [dot(v, F.t), dot(v, F.u), dot(v, F.s)];
const frameOf = (q) => ({ o: q.p, t: q.t, u: q.u, s: q.s });
const mapQ = (q, fp, fd) => ({ ...q, p: fp(q.p), t: fd(q.t), u: fd(q.u), s: fd(q.s) });

// Build a piece (or one printable part of it) in its own frame.
// Stands in for MeshBuilder when only the car's path is needed (physics): makes no triangles.
class NoMesh { constructor() { this.v = []; this.xf = null; } tri() {} quad() {} box() {} }

export function buildPiece(piece, S, mesh = true) {
  const P = pieceParams(piece);
  if (P.wall > S.wallHeight) S = { ...S, wallHeight: P.wall }; // taller side walls on this piece
  const core = PIECES[piece.type].core(P);
  const Z = zoneLen(S);
  const [f0, f1] = piece.range || [0, 1];
  const whole = f0 === 0 && f1 === 1 && !piece.part;
  const sampleSegs = (r) => {
    RANGE = r;
    try { return core.segs.map((sg) => ({ ...sg, pts: sg.pts(S) })); } finally { RANGE = [0, 1]; }
  };
  let segs = sampleSegs([f0, f1]);
  const cutIn = f0 > 0 && !piece.part, cutOut = f1 < 1 && !piece.part;
  let cutStart = null, cutEnd = null; // exact path frames at the cuts
  if (piece.part) { // a jump printed as two parts: the kicker, then the landing ramp
    segs = piece.part === 'kick' ? [{ ...segs[0], endJoint: false }] : [{ ...segs[1], air: true }];
  } else if (!whole) {
    // A cut part: the joint zone takes the place of the first/last Z mm of the
    // path, and both sides of a cut share the exact path frame at the cut, so
    // the finished track keeps its shape.
    const pts = segs[0].pts;
    cutStart = pts[0]; cutEnd = pts[pts.length - 1];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i].p, pts[i - 1].p)));
    const fAt = (d) => { // path parameter at arc distance d from the part start
      let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
      const k = (d - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-9);
      return pts[i - 1].f + (pts[i].f - pts[i - 1].f) * Math.min(1, Math.max(0, k));
    };
    const total = cum[cum.length - 1];
    segs = sampleSegs([cutIn ? fAt(Z) : f0, cutOut ? fAt(total - Z) : f1]);
    if (cutIn) segs[0].startJoint = true;
    if (cutOut) segs[segs.length - 1].endJoint = true;
  }
  // a part that starts mid-piece is expressed in the frame of its cut
  const F0 = cutIn ? frameOf(cutStart) : ID;
  const off = segs[0].startJoint && !cutIn ? Z : 0;
  const toPart = (v) => add(fL(F0, v), [off, 0, 0]);
  const mapPart = (q) => mapQ(q, toPart, (d) => dL(F0, d));
  for (const sg of segs) sg.pts = sg.pts.map(mapPart);
  const mb = mesh ? new MeshBuilder() : new NoMesh();
  const drive = [];
  if (segs[0].startJoint) {
    zone(mb, ID, 'start', S);
    drive.push({ ...ID, p: [0, 0, 0] });
  }
  segs.forEach((sg) => {
    sweep(mb, sg.pts, sg.wall != null ? { ...S, wallHeight: sg.wall } : S, true, true); // a segment can set its own wall height (booster gap)
    sg.pts.forEach((q, i) => drive.push(i === 0 && sg.air ? { ...q, air: true } : q));
  });
  const lastSeg = segs[segs.length - 1], lq = lastSeg.pts[lastSeg.pts.length - 1];
  let end = frameOf(lq);
  if (cutOut) {
    end = frameOf(mapPart(cutEnd));
    zone(mb, { ...end, o: sub(end.o, mul(end.t, Z)) }, 'end', S);
    drive.push({ p: end.o, t: end.t, u: end.u, s: end.s });
  } else if (lastSeg.endJoint) {
    zone(mb, end, 'end', S);
    end = { ...end, o: add(end.o, mul(end.t, Z)) };
    drive.push({ p: end.o, t: end.t, u: end.u, s: end.s });
  }
  if (piece.part === 'kick') end = { ...ID, o: [off, 0, 0] }; // the landing part is placed in the same frame
  if (core.decor && (whole || piece.part || (piece.type === 'start' && f0 === 0))) {
    mb.xf = toPart;
    core.decor(mb, S, piece.part);
    mb.xf = null;
  }
  // a spiral cut into parts gets its posts as separate bars to glue on
  const posts = core.posts && !whole && f0 === 0 ? core.posts(S).map((p) => ({ ...p, c: toPart(p.c), y0: p.y0, y1: p.y1 })) : [];
  if (core.endFn) { const e = core.endFn(); end = { ...e, o: toPart(e.o) }; } // e.g. stunt ramp: next piece is the landing
  return { tris: new Float32Array(mb.v), drive, end, noStands: !!core.noStands, airAfter: !!core.airAfter, posts, params: P };
}

// Path-only pieces for physics, remembered per settings object (races test the same pieces many times).
const pathCache = new WeakMap();
function pathPiece(pc, S) {
  let m = pathCache.get(S);
  if (!m) { m = new Map(); pathCache.set(S, m); }
  const key = JSON.stringify(pc);
  let b = m.get(key);
  if (!b) { b = buildPiece(pc, S, false); if (m.size > 2000) m.clear(); m.set(key, b); }
  return b;
}

// Place all pieces one after another. opts.mesh = false skips the printable triangles
// (tris comes back empty); the path the car drives is exactly the same.
export function layoutTrack(pieces, S, { mesh = true } = {}) {
  let F = ID, airBefore = false;
  const placed = pieces.map((pc, index) => {
    const b = mesh ? buildPiece(pc, S) : pathPiece(pc, S);
    const W = F;
    const wall = Math.max(S.wallHeight, b.params.wall || 0);
    const drive = b.drive.map((q) => ({ ...mapQ(q, (v) => fW(W, v), (d) => dW(W, d)), piece: index, wall }));
    if (pc.type === 'booster') {
      drive[drive.length >> 1].boost = { wheelDia: b.params.wheelDia, wheelWidth: b.params.wheelWidth, gear: b.params.gear };
      const below = boosterLayout(b.params, S).below; drive.forEach((q) => (q.below = below)); // housing reaches under the floor
    }
    if (index > 0 && airBefore) drive[0].air = true; // the car arrives through the air
    airBefore = b.airAfter;
    const out = { ...b, index, frame: W, drive, type: pc.type };
    F = { o: fW(W, b.end.o), t: norm(dW(W, b.end.t)), u: norm(dW(W, b.end.u)), s: norm(dW(W, b.end.s)) };
    return out;
  });
  // lift everything so the lowest track bottom sits on the table
  let minY = Infinity;
  for (const pl of placed) for (const q of pl.drive) minY = Math.min(minY, q.p[1] - S.floorThick - (q.below || 0));
  const lift = -minY;
  for (const pl of placed) {
    pl.frame = { ...pl.frame, o: add(pl.frame.o, [0, lift, 0]) };
    pl.drive.forEach((q) => (q.p = add(q.p, [0, lift, 0])));
  }
  return { placed, lift, stands: findStands(placed, S) };
}

// Supports under raised track that has nothing else underneath it.
function findStands(placed, S) {
  const all = placed.flatMap((p) => p.drive);
  let run = 0;
  all.forEach((q, i) => { if (i) run += len(sub(q.p, all[i - 1].p)); q.s0 = run; });
  const stands = [];

  const STEP = 110; // mm between stands
  let nextS = STEP;  // where along the track the next stand should go
  for (const pl of placed) {
    pl.standS = [];
    const endS = pl.drive[pl.drive.length - 1].s0;
    if (pl.noStands) { nextS = endS + STEP; continue; }
    for (let i = 1; i < pl.drive.length; i++) {
      const a = pl.drive[i - 1], q = pl.drive[i];
      const seg = q.s0 - a.s0;
      if (q.air || seg <= 0) continue;
      // long straight sections have few points, so stands are placed along the segment
      while (nextS <= q.s0) {
        const s0 = Math.max(nextS, a.s0), f = (s0 - a.s0) / seg;
        const p = add(a.p, mul(sub(q.p, a.p), f)), bottom = p[1] - S.floorThick - (q.below || 0); // a booster's housing stands on its own base
        const ok = q.u[1] >= 0.6 && bottom >= 12 &&
          !all.some((o) => Math.abs(o.s0 - s0) > 250 && o.p[1] < p[1] - 8 && Math.hypot(o.p[0] - p[0], o.p[2] - p[2]) < S.trackWidth + 12);
        if (ok) {
          stands.push({ p: [p[0], 0, p[2]], yaw: Math.atan2(-q.t[2], q.t[0]), h: Math.ceil(bottom / 2) * 2, s0 });
          pl.standS.push(s0);
          nextS = s0 + STEP;
        } else nextS = s0 + 10; // no room here (low, steep or track below): try a little further on
      }
    }
  }
  return stands;
}

// Stand-alone connector: a plate that sits under two track ends meeting at x=0,
// with one peg going up into each end's slot. Printed plate-down, pegs up.
export function buildConnector(S) {
  const mb = new MeshBuilder(), F = levelFrame([0, 0, 0], 0);
  const L = S.connLen / 2, W = S.connWidth / 2, t = S.connThick;
  const pl = S.holeLen / 2 - S.clearance, pw = S.holeWidth / 2 - S.clearance, h = S.pegHeight;
  mb.box(F, -L, L, 0, t, -W, W);
  for (const sx of [-1, 1]) {
    const xc = sx * S.holeFromEnd;
    mb.box(F, xc - pl, xc + pl, t, t + h, -pw, pw);
    if (S.snapLip > 0) { // a lip on the outer side of the peg tip that hooks over the slot edge
      const xo = xc + sx * pl, lip = S.snapLip;
      mb.box(F, Math.min(xo, xo + sx * lip), Math.max(xo, xo + sx * lip), t + h * 0.6, t + h, -pw, pw);
    }
  }
  return new Float32Array(mb.v);
}

// spiral posts laid flat for printing, side by side
export function buildPostBars(posts) {
  const mb = new MeshBuilder(), F = levelFrame([0, 0, 0], 0);
  posts.forEach((p, i) => mb.box(F, 0, p.y1 - p.y0, 0, 8, i * 14, i * 14 + 8));
  return new Float32Array(mb.v);
}
export function postsGeometry(posts) {
  const mb = new MeshBuilder();
  for (const p of posts) mb.box(levelFrame(p.c, 0), -4, 4, p.y0, p.y1, -4, 4);
  return new Float32Array(mb.v);
}

export function buildStand(h, S) {
  const mb = new MeshBuilder(), F = levelFrame([0, 0, 0], 0), W = S.trackWidth / 2;
  mb.box(F, -15, 15, 0, 3, -W - 6, W + 6);
  mb.box(F, -5, 5, 3, Math.max(4, h - 3), -5, 5);
  mb.box(F, -6, 6, Math.max(3, h - 3), h, -W - 4.5, W + 4.5);
  mb.box(F, -6, 6, h, h + 6, -W - 4.5, -W - 0.4);
  mb.box(F, -6, 6, h, h + 6, W + 0.4, W + 4.5);
  return new Float32Array(mb.v);
}

export function triStats(tris) {
  let vol = 0;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tris.length; i += 9) {
    const a = [tris[i], tris[i + 1], tris[i + 2]], b = [tris[i + 3], tris[i + 4], tris[i + 5]], c = [tris[i + 6], tris[i + 7], tris[i + 8]];
    vol += dot(a, cross(b, c)) / 6;
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); }
  }
  return { vol, min: mn, max: mx, size: sub(mx, mn) };
}

// Does a part fit the printer in any orientation? (box check, a thin part may also lie diagonally)
export function fitsBed(stats, S, type) {
  const d = stats.size;
  const rect = (a, b) => (a <= S.bedX && b <= S.bedY) || (a <= S.bedY && b <= S.bedX) ||
    (Math.min(a, b) < 0.3 * Math.min(S.bedX, S.bedY) && (a + b) / Math.SQRT2 <= Math.min(S.bedX, S.bedY));
  const orient = type === 'loop' ? [[0, 2, 1], [0, 1, 2], [1, 2, 0]] : [[0, 2, 1]]; // track prints flat, loops may stand
  const ok = orient.some(([i, j, k]) => d[k] <= S.bedZ && rect(d[i], d[j]));
  return { ok, size: [d[0], d[2], d[1]] };
}

const UNSPLITTABLE = new Set(['jump', 'finish', 'kicker']);
// Cut every piece that is too big into equal parts that each fit the bed.
export function splitForBed(pieces, S) {
  const out = [];
  for (const pc of pieces) {
    const [f0, f1] = pc.range || [0, 1];
    if (pc.type === 'jump' && !pc.part && !fitsBed(triStats(buildPiece(pc, S).tris), S, pc.type).ok) {
      out.push({ ...pc, part: 'kick' }, { ...pc, part: 'land' });
      continue;
    }
    if (UNSPLITTABLE.has(pc.type) || pc.part) { out.push(pc); continue; }
    let n = 1;
    const partOk = (n) => {
      for (let k = 0; k < n; k++) {
        const r = [f0 + ((f1 - f0) * k) / n, f0 + ((f1 - f0) * (k + 1)) / n];
        if (!fitsBed(triStats(buildPiece({ ...pc, range: r }, S).tris), S, pc.type).ok) return false;
      }
      return true;
    };
    while (n < 16 && !partOk(n)) n++;
    for (let k = 0; k < n; k++) out.push({ ...pc, params: { ...pc.params }, range: n === 1 ? pc.range : [f0 + ((f1 - f0) * k) / n, f0 + ((f1 - f0) * (k + 1)) / n] });
  }
  return out;
}
