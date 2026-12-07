// Goal-based tracks: a speed to reach, or a two-lane race with a number of overtakes.
// Speeds are the toy car's REAL speed; the "full-size look" (× 64 scale) is shown next to it.
import { layoutTrack } from './geometry.js';
import { simulate } from './physics.js';
import { judge } from './analyze.js';

export const SCALE = 64;
export const kmh = (ms) => ms * 3.6;
export const speedText = (ms) => `${ms.toFixed(2)} m/s (${kmh(ms).toFixed(1)} km/h real, like ${Math.round(kmh(ms) * SCALE)} km/h for a full-size car)`;
export const LANE_GAP = 25; // mm of air between the two lanes

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, once: 1, twice: 2 };
const numOf = (s) => (s in WORDS ? WORDS[s] : Number(s));

// "reach 10 km/h", "top speed 3 m/s", "5 overtakes", "overtake 3 times", "drag race"
export function parseGoal(text) {
  const t = text.toLowerCase();
  const sp = t.match(/(\d+(?:\.\d+)?)\s*(km\s*\/?\s*h|kph|kmh|m\s*\/\s*s|mph)\b/);
  const ov = t.match(/(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:over\s*takes?|over\s*taking|passes|lead changes)/) ||
    t.match(/over\s*takes?\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|once|twice)(?:\s+times?)?/);
  const goal = {};
  if (sp) {
    const v = parseFloat(sp[1]), u = sp[2].replace(/\s/g, '');
    let ms = u.startsWith('m/') ? v : u === 'mph' ? v * 0.44704 : v / 3.6;
    if (/\b(scale|full[- ]?size|real[- ]?car|like a real)\b/.test(t)) ms /= SCALE; // asked for the full-size look
    goal.topSpeed = ms;
  }
  if (ov) goal.overtakes = numOf(ov[1]);
  if (/\bdrag[- ]?race\b/.test(t)) goal.dragRace = true;
  return Object.keys(goal).length ? goal : null;
}

// Position of a car along the race direction at time t (its frames are time-ordered).
function progressAt(sim, axis, origin, t) {
  const F = sim.frames;
  let lo = 0, hi = F.length - 1;
  if (t >= F[hi].time) return dotp(F[hi].p, axis, origin);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m].time <= t) lo = m; else hi = m; }
  const a = F[lo], b = F[hi], k = b.time > a.time ? (t - a.time) / (b.time - a.time) : 0;
  return dotp(a.p, axis, origin) + (dotp(b.p, axis, origin) - dotp(a.p, axis, origin)) * k;
}
const dotp = (p, ax, o) => (p[0] - o[0]) * ax[0] + (p[2] - o[2]) * ax[2];

// Race two lanes (each a list of pieces with a fixed start height) with identical cars.
// A lead change counts once the new leader is CLEAR mm ahead, so a near-tie is not an overtake.
export function race(lanes, S, CLEAR = 10, atX = null) {
  const sims = lanes.map((pcs) => simulate(layoutTrack(pcs, S).placed, S, S.launchSpeed));
  const [A, B] = sims;
  const f0 = A.frames[0].p, fN = A.frames[A.frames.length - 1].p;
  const L = Math.hypot(fN[0] - f0[0], fN[2] - f0[2]) || 1, axis = [(fN[0] - f0[0]) / L, 0, (fN[2] - f0[2]) / L];
  const oB = B.frames[0].p;
  const end = Math.max(A.time, B.time);
  let leader = 0, changes = 0, leadAtX = null;
  const passes = [];
  for (let t = 0; t <= end; t += 0.001) {
    const pa = progressAt(A, axis, f0, t), pb = progressAt(B, axis, oB, t), d = pa - pb;
    if (atX !== null && leadAtX === null && Math.max(pa, pb) >= atX) leadAtX = d;
    const now = d > CLEAR ? 1 : d < -CLEAR ? 2 : 0;
    if (now && now !== leader) {
      if (leader) { changes++; passes.push({ time: +t.toFixed(3), by: now }); }
      leader = now;
    }
  }
  const tEnd = Math.min(A.time, B.time), dEnd = progressAt(A, axis, f0, tEnd) - progressAt(B, axis, oB, tEnd);
  const finished = sims.map((s) => s.ok);
  const winner = A.ok && B.ok ? (Math.abs(A.time - B.time) < 0.0005 ? 0 : A.time < B.time ? 1 : 2) : A.ok ? 1 : B.ok ? 2 : -1;
  return { sims, finished, leadChanges: changes, passes, winner, times: sims.map((s) => +s.time.toFixed(3)), gap: +Math.abs(A.time - B.time).toFixed(3), leader, leadAtFinishMm: +Math.abs(dEnd).toFixed(1), leadAtX };
}

// Does the design meet the goal? Returns problems (empty = met) and a short report.
export function checkGoal(goal, sim, raceResult) {
  const problems = [], report = {};
  if (goal?.topSpeed) {
    const tol = Math.max(0.05, goal.topSpeed * 0.05);
    report.topSpeedGoal = { target: +goal.topSpeed.toFixed(2), reached: sim.topSpeed, met: Math.abs(sim.topSpeed - goal.topSpeed) <= tol };
    if (!report.topSpeedGoal.met) problems.push(`Goal: top speed ${speedText(goal.topSpeed)}, but the car reaches ${speedText(sim.topSpeed)}. ${sim.topSpeed < goal.topSpeed ? 'Make the drop higher or steeper' : 'Make the drop lower'}.`);
  }
  if (goal?.overtakes !== undefined) {
    if (!raceResult) problems.push(`Goal: ${goal.overtakes} overtakes needs two lanes side by side (give lane2).`);
    else {
      report.overtakeGoal = { target: goal.overtakes, counted: raceResult.leadChanges, met: raceResult.leadChanges === goal.overtakes };
      if (!report.overtakeGoal.met) problems.push(`Goal: ${goal.overtakes} overtakes, but the race has ${raceResult.leadChanges}. ${raceResult.leadChanges > goal.overtakes ? 'Make some bumps lower or turn one into a straight' : 'Each bump slows the car on that lane for a moment; alternate long gentle bumps between the lanes so the lead swaps each time'}.`);
    }
  }
  return { problems, report };
}

const fixedStart = (h, length = 450) => ({ type: 'start', params: { auto: false, height: h, length } });

// Drag race: two identical straight lanes; the start height is solved so the top speed hits the target.
export function makeDragRace(target, S, runLength = 900) {
  const lane = (h) => [fixedStart(h), { type: 'straight', params: { length: runLength } }, { type: 'finish', params: {} }];
  const top = (h) => simulate(layoutTrack(lane(h), S).placed, S, S.launchSpeed).topSpeed;
  let lo = 30, hi = 2000;
  if (top(hi) < target) return { ok: false, note: `Even a 2 m drop only reaches ${speedText(top(hi))}.`, lanes: [lane(hi), lane(hi)] };
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (top(m) < target) lo = m; else hi = m; }
  const h = Math.round(hi / 5) * 5;
  return { ok: true, height: h, top: top(h), lanes: [lane(h), lane(h)] };
}

// N-overtake race: N+1 sections; in each, one lane has a bump (slowing that car for a moment)
// and the other a straight of the same length. Bumps alternate lanes and grow, so the lead
// swaps every section. Heights are tuned one section at a time with the full physics.
export function makeOvertakeRace(n, S, opts = {}) {
  // Slow cars need only small bumps (a bump costs time ∝ h / v²) and stay on the track over the
  // crest (fast cars fly off it), so try the lowest start first and long gentle bumps.
  let best = null;
  for (const SEC of [400, 600, 900]) for (const startH of [150, 250, 400, 650, 1000, 1500]) {
    const r = overtakeTry(n, S, startH, SEC, opts);
    if (r.ok) return r;
    if (!best || r.overtakes > best.overtakes) best = r;
  }
  return best;
}

function overtakeTry(n, S, startH, SEC, { onStep } = {}) {
  const startLen = 450, A = [fixedStart(startH, startLen)], B = [fixedStart(startH, startLen)];
  const tail = [{ type: 'straight', params: { length: 400 } }, { type: 'finish', params: {} }];
  let lastH = 0;
  for (let k = 0; k <= n; k++) {
    const bumpLane = k % 2 === 0 ? A : B, flatLane = k % 2 === 0 ? B : A;
    let found = false;
    for (let h = 10; h <= 300; h += 5) {
      const a = [...A, ...(bumpLane === A ? [{ type: 'hump', params: { height: h, length: SEC } }] : [{ type: 'straight', params: { length: SEC } }]), ...tail];
      const b = [...B, ...(bumpLane === B ? [{ type: 'hump', params: { height: h, length: SEC } }] : [{ type: 'straight', params: { length: SEC } }]), ...tail];
      const r = race([a, b], S, 10, startLen + (k + 1) * SEC); // lead where the next section begins
      if (!r.finished[0] || !r.finished[1]) break;
      const want = bumpLane === A ? -1 : 1;
      // after section k the lead should have changed k times, with the bump lane now behind
      if (r.leadChanges === k && r.leadAtX * want >= 15) {
        bumpLane.push({ type: 'hump', params: { height: h, length: SEC } }); flatLane.push({ type: 'straight', params: { length: SEC } });
        lastH = h; found = true; onStep?.(k, h); break;
      }
    }
    if (!found) {
      const got = Math.max(0, k - 1);
      A.push(...tail); B.push(...tail);
      return { ok: false, overtakes: got, lanes: [A, B], note: `Only ${got} overtakes fit: after that the next bump would have to be so tall that the car flies off it or cannot get over it.` };
    }
  }
  A.push(...tail); B.push(...tail);
  const r = race([A, B], S);
  return { ok: r.leadChanges === n, overtakes: r.leadChanges, lanes: [A, B], race: r };
}

// Check a two-lane design (used by the AI tools and the page).
export function judgeRace(lanes, S, goal) {
  const j = lanes.map((l) => judge(l, S, null));
  const r = race(lanes, S);
  const g = checkGoal(goal, j[0].sim, r);
  const problems = [...j[0].problems.map((p) => `Lane 1: ${p}`), ...j[1].problems.map((p) => `Lane 2: ${p}`), ...g.problems];
  return { ok: problems.length === 0, problems, race: r, goal: g.report };
}

// One plain sentence describing a goal (for the AI and the page).
export function goalText(goal) {
  if (!goal) return '';
  const parts = [];
  if (goal.topSpeed) parts.push(`top speed ${speedText(goal.topSpeed)} (within 5%)`);
  if (goal.overtakes !== undefined) parts.push(`exactly ${goal.overtakes} overtakes (lead changes) between two cars racing on two lanes side by side`);
  if (goal.dragRace) parts.push('a drag race: two lanes side by side');
  return parts.join('; ');
}

// Centre-to-centre distance of the two lanes, mm.
export const lanePitch = (S) => S.trackWidth + LANE_GAP;

// Any track: find the start height that gives the target top speed (the toy's real speed).
export function solveStartForSpeed(pieces, S, target) {
  const list = pieces.map((p) => ({ ...p, params: { ...p.params } }));
  let si = list.findIndex((p) => p.type === 'start');
  if (si < 0) { list.unshift({ type: 'start', params: {} }); si = 0; }
  const withH = (h) => list.map((p, i) => (i === si ? { ...p, params: { ...p.params, auto: false, height: h } } : p));
  const top = (h) => simulate(layoutTrack(withH(h), S).placed, S, S.launchSpeed).topSpeed;
  let lo = 30, hi = 2000;
  if (top(hi) < target) return { ok: false, pieces: withH(hi), top: top(hi) };
  if (top(lo) > target) return { ok: false, pieces: withH(lo), top: top(lo) };
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (top(m) < target) lo = m; else hi = m; }
  const h = Math.round(hi / 5) * 5;
  return { ok: true, pieces: withH(h), top: top(h), height: h };
}

// Text with the goal words taken out, so the piece parser does not read "10 km" as a size.
export const stripGoalWords = (text) => text
  .replace(/(\d+(?:\.\d+)?)\s*(km\s*\/?\s*h|kph|kmh|m\s*\/\s*s|mph)\b/gi, ' ')
  .replace(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(over\s*takes?|over\s*taking|passes|lead changes)\b/gi, ' ')
  .replace(/\bover\s*takes?\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|once|twice)(\s+times?)?/gi, ' ')
  .replace(/\b(drag[- ]?race|top speed|reach(es)?|going|at least|full[- ]?size|scale)\b/gi, ' ');
