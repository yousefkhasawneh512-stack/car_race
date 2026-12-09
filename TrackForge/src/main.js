import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PIECES, layoutTrack, buildPiece, buildStand, buildConnector, buildPostBars, postsGeometry, triStats, fitsBed, splitForBed, pieceParams, len, sub } from './geometry.js';
import { parseDescription, completeTrack } from './parser.js';
import { simulate, autoStartHeight, calibrateRoll } from './physics.js';
import { DEFAULT_SETTINGS, SETTING_GROUPS } from './settings.js';
import { toPrintSTL, makeZip, download } from './export.js';
import { boosterKit } from './boosterparts.js';
import { webgpuStatus, modelDownloadBytes, isCached, loadModel, webDesign } from './webai.js';
import { analyzeTrack } from './analyze.js';
import { autoFix, robustness } from './optimize.js';
import { parseGoal, goalText, speedText, race, checkGoal, makeDragRace, makeOvertakeRace, solveStartForSpeed, stripGoalWords, lanePitch, carBSettings, CAR_KEYS } from './goals.js';

const $ = (id) => document.getElementById(id);
const STORE = 'trackforge.v1';
const EXAMPLES = [
  'start from a 50 cm tower, then a loop, a banked right turn radius 60 cm, a 10 cm jump and the finish',
  'two loops, three bumps and a big jump',
  'a long straight, an s-curve, a ramp down 10 cm, a bump and the finish',
  'a 30 cm tall loop, a ramp down 10 cm, a banked left turn radius 80 cm, a jump',
];

// ---------------- state ----------------
const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
const state = {
  text: saved?.text ?? EXAMPLES[0],
  pieces: saved?.pieces ?? [],
  settings: { ...DEFAULT_SETTINGS, ...(saved?.settings || {}) },
  selected: -1,
  // Races: a second lane side by side. state.pieces is always the lane being edited, state.other the other one.
  other: saved?.other ?? null,
  editLane: saved?.editLane ?? 1,
  goal: saved?.goal ?? null,
  carB: saved?.carB ?? {}, // car B (red, lane 2): only the values that differ from car A
};
let layout = null, resolved = [], autoH = null, lastSim = null;
let otherLayout = null, otherResolved = [], raceInfo = null;
const save = () => localStorage.setItem(STORE, JSON.stringify({ text: state.text, pieces: state.pieces, settings: state.settings, other: state.other, editLane: state.editLane, goal: state.goal, carB: state.carB }));
const laneS = (lane) => (lane === 2 ? carBSettings(state.settings, state.carB) : state.settings); // settings with that lane's car
const laneZ = (lane) => (lane - 1) * lanePitch(state.settings);
const lanePieces = (lane) => (lane === state.editLane ? state.pieces : state.other);

// ---------------- 3D scene ----------------
const wrap = $('canvasWrap');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
wrap.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x20232a);
scene.fog = new THREE.Fog(0x20232a, 4000, 12000);
const camera = new THREE.PerspectiveCamera(45, 1, 5, 30000);
camera.position.set(900, 900, 1200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3127, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(800, 1600, 600);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.9 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.position.y = -0.5;
scene.add(ground);
const grid = new THREE.GridHelper(20000, 200, 0x6e5640, 0x7a5f45); grid.position.y = 0.2; scene.add(grid);

const trackGroup = new THREE.Group(); scene.add(trackGroup);
const standGroup = new THREE.Group(); scene.add(standGroup);
const otherGroup = new THREE.Group(), otherStands = new THREE.Group(); scene.add(otherGroup, otherStands);
const MAT = new THREE.MeshStandardMaterial({ color: 0xff6a10, roughness: 0.42, metalness: 0.02 });
const MAT_SEL = new THREE.MeshStandardMaterial({ color: 0xffb23f, roughness: 0.4, emissive: 0x552200 });
const MAT_BAD = new THREE.MeshStandardMaterial({ color: 0xff3b3b, roughness: 0.42 });
const MAT_STAND = new THREE.MeshStandardMaterial({ color: 0xbfc5cf, roughness: 0.6 });
const MAT_OTHER = new THREE.MeshStandardMaterial({ color: 0xd8641c, roughness: 0.5 }); // the lane not being edited

function geo(tris) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(tris, 3));
  g.computeVertexNormals();
  return g;
}

// a plain generic 1:64 toy car (about 70 mm long): blue on lane 1, red on lane 2
const makeCar = (color) => {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.4 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fd4ff, roughness: 0.1, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(68, 9, 28), paint); body.position.y = 9; g.add(body);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(18, 5, 26), paint); nose.position.set(30, 6.5, 0); g.add(nose);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(30, 9, 24), glass); cab.position.set(-4, 17, 0); g.add(cab);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(6, 2, 28), dark); wing.position.set(-32, 18, 0); g.add(wing);
  for (const [x, z] of [[22, 13], [22, -13], [-22, 13], [-22, -13]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 5, 18), dark);
    w.rotation.x = Math.PI / 2; w.position.set(x, 5.5, z); g.add(w);
  }
  g.traverse((o) => (o.castShadow = true));
  g.visible = false;
  scene.add(g);
  return g;
};
const car = makeCar(0x1e6bff), car2 = makeCar(0xe8262a);
const carOf = (lane) => (lane === 1 ? car : car2);
const failMark = new THREE.Mesh(new THREE.SphereGeometry(14, 20, 14), new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.8 }));
failMark.visible = false; scene.add(failMark);

function resize() {
  const r = wrap.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / Math.max(1, r.height);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(wrap);

// ---------------- building ----------------
function resolveList(list, S = state.settings) {
  const h = autoStartHeight(list, S, layoutTrack);
  return { h, list: list.map((p) => (p.type === 'start' && (p.params?.auto ?? true) && h ? { ...p, params: { ...p.params, height: h } } : p)) };
}
function resolvePieces() { const r = resolveList(state.pieces, laneS(state.editLane)); autoH = r.h; return r.list; }

// meshes and stands of one lane
function addLane(lay, group, sgroup, mat, pickable) {
  for (const pl of lay.placed) {
    const m = new THREE.Mesh(geo(pl.tris), pickable && pl.index === state.selected ? MAT_SEL : mat);
    const F = pl.frame; m.matrixAutoUpdate = false;
    m.matrix.makeBasis(new THREE.Vector3(...F.t), new THREE.Vector3(...F.u), new THREE.Vector3(...F.s)).setPosition(...F.o);
    m.castShadow = m.receiveShadow = true;
    if (pickable) m.userData.index = pl.index;
    pl.stats = triStats(pl.tris);
    pl.fit = fitsBed(pl.stats, state.settings, pl.type);
    group.add(m);
    if (pl.posts.length) {
      const pm = new THREE.Mesh(geo(postsGeometry(pl.posts)), MAT_STAND);
      pm.matrixAutoUpdate = false; pm.matrix.copy(m.matrix); pm.castShadow = true;
      sgroup.add(pm);
    }
  }
  const standGeos = new Map();
  for (const st of lay.stands) {
    if (!standGeos.has(st.h)) standGeos.set(st.h, geo(buildStand(st.h, state.settings)));
    const m = new THREE.Mesh(standGeos.get(st.h), MAT_STAND);
    m.position.set(...st.p); m.rotation.y = st.yaw; m.castShadow = true;
    sgroup.add(m);
  }
}

function rebuild(fit = false) {
  save();
  stopRun();
  trackGroup.clear(); standGroup.clear(); otherGroup.clear(); otherStands.clear();
  failMark.visible = false;
  $('result').className = 'result';
  otherLayout = null; raceInfo = null;
  renderLaneBar();
  if (!state.pieces.length) { layout = null; renderList(); renderStats(); return; }
  resolved = resolvePieces();
  layout = layoutTrack(resolved, state.settings);
  addLane(layout, trackGroup, standGroup, MAT, true);
  trackGroup.position.z = standGroup.position.z = laneZ(state.editLane);
  if (state.other?.length) {
    otherResolved = resolveList(state.other, laneS(3 - state.editLane)).list;
    otherLayout = layoutTrack(otherResolved, state.settings);
    addLane(otherLayout, otherGroup, otherStands, MAT_OTHER, false);
    otherGroup.position.z = otherStands.position.z = laneZ(3 - state.editLane);
    const lanes = state.editLane === 1 ? [resolved, otherResolved] : [otherResolved, resolved];
    raceInfo = race(lanes, state.settings, 10, null, laneS(2));
  }
  standGroup.visible = otherStands.visible = $('showStands').checked;
  const SE = laneS(state.editLane);
  lastSim = simulate(layout.placed, SE, SE.launchSpeed);
  renderList(); renderStats();
  if (fit) fitView();
}

function fitView() {
  const box = new THREE.Box3().setFromObject(trackGroup).union(new THREE.Box3().setFromObject(otherGroup));
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
  controls.target.copy(c);
  camera.position.copy(c).add(new THREE.Vector3(0.55, 0.6, 0.75).normalize().multiplyScalar(size * 1.05 + 300));
  sun.position.copy(c).add(new THREE.Vector3(800, 1800, 600)); sun.target.position.copy(c);
  const sc = sun.shadow.camera; const half = size * 0.7 + 300;
  sc.left = sc.bottom = -half; sc.right = sc.top = half; sc.far = 6000; sc.updateProjectionMatrix();
}

// ---------------- piece list ----------------
const partLabel = (pc) => pc.part ? ` <span class="muted">(${pc.part === 'kick' ? 'kicker' : 'landing'})</span>` : (pc.range ?` <span class="muted">(part ${Math.round(pc.range[0] * 100)}–${Math.round(pc.range[1] * 100)} %)</span>` : '');
const fmt = (v) => (Math.abs(v) >= 100 ? Math.round(v) : +v.toFixed(1));
function summary(type, P) {
  switch (type) {
    case 'start': return `${fmt(P.height)} mm high${P.auto ? ' (auto)' : ''}`;
    case 'straight': case 'finish': return `${fmt(P.length)} mm`;
    case 'curve': return `${P.dir} ${fmt(P.angle)}°, r ${fmt(P.radius)}${P.bank ? `, banked ${P.bank}°` : ''}${P.wall ? `, walls ${P.wall} mm` : ''}`;
    case 'ramp': return `${P.rise > 0 ? 'up' : 'down'} ${fmt(Math.abs(P.rise))} mm`;
    case 'hump': return `${fmt(P.height)} mm`;
    case 'loop': return `${fmt(P.radius * 2)} mm tall`;
    case 'spiral': return `${P.turns} turn ${P.dir}, ${P.rise > 0 ? 'up' : 'down'} ${fmt(Math.abs(P.rise))}${P.wall ? `, walls ${P.wall} mm` : ''}`;
    case 'jump': return `${fmt(P.gap)} mm gap`;
    case 'kicker': return `${fmt(P.angle)}° lip, lands ${fmt(P.gap)} mm on`;
    default: return '';
  }
}

function renderList() {
  const ol = $('pieces');
  ol.innerHTML = '';
  $('pieceCount').textContent = state.pieces.length ? `(${state.pieces.length})` : '';
  state.pieces.forEach((pc, i) => {
    const def = PIECES[pc.type];
    const P = pieceParams(resolved[i] || pc);
    const pl = layout?.placed[i];
    const li = document.createElement('li');
    if (i === state.selected) li.className = 'sel';
    if (pl && !pl.fit.ok) li.classList.add('bad');
    li.innerHTML = `<div class="ph"><span class="ic">${def.icon}</span><span class="nm">${i + 1}. ${def.label}${partLabel(pc)}<span class="sz">${summary(pc.type, P)}</span></span>
      <button data-a="up" title="Move up">▲</button><button data-a="down" title="Move down">▼</button>
      <button data-a="stl" title="Download this piece as STL">⬇</button><button data-a="del" title="Remove">✕</button></div>`;
    li.querySelector('.ph').onclick = (e) => {
      const a = e.target.dataset?.a;
      if (a === 'up' && i > 0) { [state.pieces[i - 1], state.pieces[i]] = [state.pieces[i], state.pieces[i - 1]]; state.selected = i - 1; }
      else if (a === 'down' && i < state.pieces.length - 1) { [state.pieces[i + 1], state.pieces[i]] = [state.pieces[i], state.pieces[i + 1]]; state.selected = i + 1; }
      else if (a === 'del') { state.pieces.splice(i, 1); state.selected = -1; }
      else if (a === 'stl') { if (pl) download(new Blob([toPrintSTL(pl.tris)]), fileName(i, pc.type)); return; }
      else state.selected = state.selected === i ? -1 : i;
      rebuild();
    };
    if (i === state.selected) {
      const box = document.createElement('div'); box.className = 'pp';
      for (const spec of def.params) {
        const lab = document.createElement('label'); lab.textContent = spec.label + (spec.unit ? ` (${spec.unit})` : '');
        let inp;
        if (spec.kind === 'bool') { inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = !!P[spec.key]; }
        else if (spec.kind === 'dir') { inp = document.createElement('select'); inp.innerHTML = '<option>left</option><option>right</option>'; inp.value = P[spec.key]; }
        else {
          inp = document.createElement('input'); inp.type = 'number'; inp.value = fmt(P[spec.key]);
          inp.min = spec.min; inp.max = spec.max; inp.step = spec.step || 1;
          if (pc.type === 'start' && spec.key === 'height' && P.auto) inp.disabled = true;
        }
        inp.onchange = () => {
          let v = spec.kind === 'bool' ? inp.checked : spec.kind === 'dir' ? inp.value : Math.min(spec.max, Math.max(spec.min, parseFloat(inp.value) || spec.def));
          pc.params = { ...pieceParams(resolved[i] || pc), ...pc.params, [spec.key]: v };
          rebuild();
        };
        box.append(lab, inp);
      }
      li.appendChild(box);
    }
    if (pl && !pl.fit.ok) {
      const w = document.createElement('div'); w.className = 'warn';
      w.textContent = `Too big for your printer: ${pl.fit.size.map((v) => Math.round(v)).join(' × ')} mm. Try “Split to fit my printer” or make it smaller.`;
      li.appendChild(w);
    }
    ol.appendChild(li);
  });
  for (const m of trackGroup.children) m.material = m.userData.index === state.selected ? MAT_SEL : MAT;
}

function renderStats() {
  if (!layout) { $('stats').innerHTML = 'Describe a track and press <b>Build track</b>.'; return; }
  let length = 0, vol = 0;
  for (const pl of layout.placed) {
    for (let i = 1; i < pl.drive.length; i++) length += len(sub(pl.drive[i].p, pl.drive[i - 1].p));
    vol += pl.stats.vol;
  }
  for (const st of layout.stands) vol += triStats(buildStand(st.h, state.settings)).vol;
  const grams = (vol / 1000) * state.settings.plaDensity;
  const sim = lastSim;
  $('stats').innerHTML = `Length <b>${(length / 1000).toFixed(2)} m</b> · Pieces <b>${layout.placed.length}</b> · Stands <b>${layout.stands.length}</b> · Plastic ≤ <b>${Math.round(grams)} g</b> (solid)` +
    (autoH ? ` · Start height <b>${autoH} mm</b>` : '') +
    ` · Prediction: <b style="color:${sim.ok ? 'var(--good)' : 'var(--bad)'}">${sim.ok ? 'car makes it' : 'car fails'}</b>` +
    ` · Top speed <b>${speedText(sim.topSpeed)}</b>` + goalStats();
}
const mark = (ok) => `<b style="color:${ok ? 'var(--good)' : 'var(--bad)'}">${ok ? '✔' : '✖'}</b>`;
const laneName = (n) => (n === 1 ? 'lane 1 (blue car)' : 'lane 2 (red car)');
// Two-lane race result and the goal, if there is one
function goalStats() {
  let html = '';
  if (raceInfo) {
    const r = raceInfo, w = r.winner;
    html += `<br>Race: <b>${w === 0 ? 'dead heat' : w > 0 ? `${laneName(w)} wins by ${r.gap.toFixed(3)} s` : 'neither car finishes'}</b> · <b>${r.leadChanges}</b> overtake${r.leadChanges === 1 ? '' : 's'}`;
  }
  if (state.goal) {
    const sim1 = raceInfo ? raceInfo.sims[0] : lastSim;
    const g = checkGoal(state.goal, sim1, raceInfo);
    html += `<br>Goal: ${esc(goalText(state.goal))} ${mark(!g.problems.length)}` + (g.problems.length ? ` <span class="muted">${esc(g.problems.join(' '))}</span>` : '');
  }
  return html;
}

// ---------------- lanes ----------------
function renderLaneBar() {
  const bar = $('laneBar');
  if (!state.other) {
    bar.innerHTML = '<button id="addLane" title="Add a second lane beside this one, to race two cars side by side">➕ Second lane (race)</button>';
    bar.querySelector('#addLane').onclick = () => { state.other = state.pieces.map((p) => ({ ...p, params: { ...p.params } })); rebuild(true); };
    return;
  }
  bar.innerHTML = `<span class="muted">Editing:</span> <button data-l="1" class="${state.editLane === 1 ? 'primary' : ''}">Lane 1 🔵</button>` +
    `<button data-l="2" class="${state.editLane === 2 ? 'primary' : ''}">Lane 2 🔴</button><button data-l="x" class="ghost" title="Remove lane 2">✕ lane 2</button>`;
  bar.onclick = (e) => {
    const l = e.target.dataset?.l; if (!l) return;
    if (l === 'x') { if (state.editLane === 2) state.pieces = state.other; state.other = null; state.editLane = 1; }
    else if (+l !== state.editLane) { [state.pieces, state.other] = [state.other, state.pieces]; state.editLane = +l; }
    state.selected = -1; rebuild();
  };
}

// ---------------- test run ----------------
let run = null;
// the result message sits just below the toolbar, which wraps to more rows in a narrow window
function placeResult() { const tb = document.querySelector('.toolbar'); $('result').style.top = `${tb.offsetTop + tb.offsetHeight + 8}px`; }
addEventListener('resize', placeResult);
function stopRun() { run = null; car.visible = car2.visible = false; $('hud').hidden = true; $('pause').disabled = $('step').disabled = true; }
function startRun() {
  if (!layout) return;
  const SE = laneS(state.editLane), SO = laneS(3 - state.editLane);
  const sim = simulate(layout.placed, SE, SE.launchSpeed);
  lastSim = sim; renderStats();
  failMark.visible = false;
  // simT is time inside the simulation; it moves at the chosen speed (1× = real time)
  const sims = { [state.editLane]: sim };
  if (otherLayout) sims[3 - state.editLane] = simulate(otherLayout.placed, SO, SO.launchSpeed);
  run = { sim, sims, simT: 0, last: performance.now(), paused: false };
  car.visible = !!sims[1]; car2.visible = !!sims[2]; $('hud').hidden = false;
  $('pause').disabled = $('step').disabled = false; $('pause').textContent = '⏸';
  const r = $('result');
  placeResult();
  const goal = state.goal ? checkGoal(state.goal, (raceInfo ? raceInfo.sims[0] : sim), raceInfo) : null;
  const goalLine = goal ? (goal.problems.length ? ` ✖ ${goal.problems.join(' ')}` : ` ✔ Goal met: ${goalText(state.goal)}.`) : '';
  if (otherLayout) {
    const ri = raceInfo, bad = [1, 2].filter((l) => !sims[l].ok);
    r.className = `result ${bad.length || (goal && goal.problems.length) ? 'bad' : 'ok'}`;
    r.textContent = bad.length
      ? bad.map((l) => `✖ ${laneName(l)}, piece ${sims[l].piece + 1}: ${sims[l].why}`).join(' ')
      : `🏁 ${ri.winner === 0 ? 'Dead heat' : `${laneName(ri.winner)[0].toUpperCase()}${laneName(ri.winner).slice(1)} wins by ${ri.gap.toFixed(3)} s`} (${ri.times.join(' s vs ')} s) with ${ri.leadChanges} overtake${ri.leadChanges === 1 ? '' : 's'}.` + goalLine;
  } else if (sim.ok) {
    r.className = `result ${goal?.problems.length ? 'bad' : 'ok'}`;
    r.textContent = `✔ The car makes it to the finish in ${sim.time.toFixed(2)} s. Top speed ${speedText(sim.topSpeed)}.` + goalLine;
  } else {
    r.className = 'result bad';
    r.textContent = `✖ Piece ${sim.piece + 1} (${PIECES[state.pieces[sim.piece].type].label}): ${sim.why}`;
  }
}
// put one car where its simulation says at time t; returns its speed
function placeCar(obj, sim, t, z) {
  const F = sim.frames;
  let i = 0;
  while (i < F.length - 2 && F[i + 1].time < t) i++;
  const a = F[i], b = F[Math.min(i + 1, F.length - 1)];
  const k = b.time > a.time ? Math.min(1, Math.max(0, (t - a.time) / (b.time - a.time))) : 1;
  obj.position.set(a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k + z);
  vT.set(...a.t).lerp(new THREE.Vector3(...b.t), k).normalize();
  vU.set(...a.u).lerp(new THREE.Vector3(...b.u), k);
  vS.crossVectors(vT, vU).normalize(); vU.crossVectors(vS, vT).normalize();
  tmpM.makeBasis(vT, vU, vS); obj.quaternion.setFromRotationMatrix(tmpM);
  return (a.v ?? 0) + ((b.v ?? 0) - (a.v ?? 0)) * k;
}
const tmpM = new THREE.Matrix4(), vT = new THREE.Vector3(), vU = new THREE.Vector3(), vS = new THREE.Vector3();
function animateRun(now) {
  if (!run) return;
  const { sim } = run, F = sim.frames;
  const slow = parseFloat($('slow').value);
  if (!run.paused) run.simT += Math.min(0.1, (now - run.last) / 1000) * slow;
  run.last = now;
  const t = run.simT, lanes = Object.keys(run.sims).map(Number);
  const end = Math.max(...lanes.map((l) => run.sims[l].time));
  const v = {};
  for (const l of lanes) v[l] = placeCar(carOf(l), run.sims[l], t, laneZ(l));
  const shownT = Math.min(t, end), kmhR = (x) => (x * 3.6).toFixed(1);
  const mode = run.paused ? 'paused' : slow === 1 ? 'real speed' : `slow motion ${slow === 0.1 ? '⅒' : slow === 0.25 ? '¼' : '½'}×`;
  $('hud').innerHTML = lanes.length === 1
    ? `${shownT.toFixed(2)} s · ${v[lanes[0]].toFixed(2)} m/s<small>${mode} · ${kmhR(v[lanes[0]])} km/h real · ≈ ${Math.round(v[lanes[0]] * 64 * 3.6)} km/h at full size</small>`
    : `${shownT.toFixed(2)} s · 🔵 ${v[1].toFixed(2)} · 🔴 ${v[2].toFixed(2)} m/s<small>${mode} · real toy speed (× 64 for the full-size look)</small>`;
  if ($('follow').checked) {
    controls.target.lerp(carOf(state.editLane).position, 0.15);
  }
  if (t > end + 0.05) {
    if (!sim.ok) { failMark.position.set(sim.at[0], sim.at[1], sim.at[2] + laneZ(state.editLane)); failMark.visible = true; state.selected = sim.piece; renderList(); }
    if (t > end + 1.5) { run = null; $('pause').disabled = $('step').disabled = true; }
  }
}

// ---------------- export ----------------
const fileName = (i, type, list = state.pieces) => `${String(i + 1).padStart(2, '0')}_${PIECES[type].label.toLowerCase().replace(/\s+/g, '_')}${list[i]?.part ? '_' + list[i].part : list[i]?.range ? '_part' : ''}.stl`;
function exportZip() {
  if (!layout) return;
  // pieces too big for the printer are cut into parts that clip together, each its own file
  if (layout.placed.some((pl) => !pl.fit.ok) || otherLayout?.placed.some((pl) => !pl.fit.ok)) $('splitBed').click();
  const S = state.settings, files = [], lines = [];
  lines.push('TrackForge print pack', '=====================', '');
  lines.push(`Track: ${state.text}`, '');
  if (state.goal) lines.push(`Goal: ${goalText(state.goal)}`, '');
  const lanes = otherLayout
    ? [1, 2].map((l) => (l === state.editLane ? { l, lay: layout, res: resolved, list: state.pieces } : { l, lay: otherLayout, res: otherResolved, list: state.other }))
    : [{ l: 0, lay: layout, res: resolved, list: state.pieces }];
  if (otherLayout) lines.push(`Two lanes: print both. Lay lane 2 beside lane 1 (start hills level with each other), ${lanePitch(S)} mm centre to centre (${lanePitch(S) - S.trackWidth} mm gap). Files for lane 1 start with lane1_, lane 2 with lane2_.`, '');
  for (const { l, lay, res, list } of lanes) exportLane(l ? `lane${l}_` : '', lay, res, list, files, lines);
  lines.push('', 'Joints: each piece starts with a slot (for a real track connector) and ends with a tab that slides under the next piece or under real track.');
  lines.push(`Track sizes used: width ${S.trackWidth} mm, floor ${S.floorThick} mm, walls ${S.wallHeight} mm high. Check them with the fit-test coupon first.`);
  if ([...state.pieces, ...(state.other || [])].some((p) => p.type === 'booster')) {
    files.push(...boosterKitFiles('booster_kit/'));
    lines.push('', 'Booster: its gears, wheels, shopping list and wiring are in the booster_kit folder (read BOOSTER_README.txt).');
  }
  files.push({ name: 'README.txt', data: new TextEncoder().encode(lines.join('\r\n')) });
  download(makeZip(files), 'trackforge_pieces.zip');
}
function exportLane(pre, layout, resolved, list, files, lines) {
  const S = state.settings;
  lines.push('Print settings that usually work: PLA, 0.2 mm layers (0.16 mm for a smoother driving surface), 15 % infill.');
  lines.push('Print the pieces lying flat (they already sit on the bed). Loops and spirals print standing up and need slicer supports.');
  lines.push('', `${pre ? `Lane ${pre[4]} pieces` : 'Pieces'} in driving order:`);
  layout.placed.forEach((pl, i) => {
    const name = pre + fileName(i, pl.type, list);
    files.push({ name, data: toPrintSTL(pl.tris) });
    const P = pieceParams(resolved[i]);
    lines.push(`  ${name}  —  ${summary(pl.type, P)}  —  ${pl.fit.size.map((v) => Math.round(v)).join(' x ')} mm${pl.fit.ok ? '' : '  (!) larger than your bed'}`);
  });
  layout.placed.forEach((pl, i) => {
    if (!pl.posts.length) return;
    const name = `${pre}${String(i + 1).padStart(2, '0')}_spiral_posts.stl`;
    files.push({ name, data: toPrintSTL(buildPostBars(pl.posts)) });
    lines.push(`  ${name}  —  ${pl.posts.length} posts for the spiral; glue them upright against the outside wall of every turn (see the 3D view)`);
  });
  const counts = new Map();
  for (const st of layout.stands) counts.set(st.h, (counts.get(st.h) || 0) + 1);
  if (counts.size) {
    lines.push('', `Stands${pre ? ` for lane ${pre[4]}` : ''} (raise the track; print the number shown):`);
    for (const [h, n] of [...counts].sort((a, b) => a[0] - b[0])) {
      const name = `${pre}stand_${h}mm.stl`;
      files.push({ name, data: toPrintSTL(buildStand(h, S)) });
      lines.push(`  ${name}  x${n}`);
    }
  }
}
function exportCoupon() {
  const b = buildPiece({ type: 'straight', params: { length: 20 } }, state.settings);
  download(new Blob([toPrintSTL(b.tris)]), 'fit_test_coupon.stl');
}

// ---------------- settings panel ----------------
function renderSettings() {
  const root = $('settings');
  root.innerHTML = '<h2>Settings</h2>';
  for (const grp of SETTING_GROUPS) {
    const h = document.createElement('h3'); h.textContent = grp.title; root.appendChild(h);
    const box = document.createElement('div'); box.className = 'pp';
    for (const [key, label, unit] of grp.keys) {
      const lab = document.createElement('label'); lab.textContent = label + (unit && unit !== 'end' ? ` (${unit})` : '');
      let inp;
      if (unit === 'end') {
        inp = document.createElement('select');
        inp.innerHTML = '<option value="holes">slot</option><option value="tab">tab</option><option value="plain">plain</option>';
        inp.value = state.settings[key];
      } else { inp = document.createElement('input'); inp.type = 'number'; inp.step = 'any'; inp.value = state.settings[key]; }
      inp.onchange = () => {
        state.settings[key] = unit === 'end' ? inp.value : (Number.isFinite(parseFloat(inp.value)) ? parseFloat(inp.value) : DEFAULT_SETTINGS[key]);
        rebuild();
      };
      box.append(lab, inp);
    }
    root.appendChild(box);
  }
  renderCarB(root);
  // calibration with the user's real car: the biggest step towards real-world accuracy
  const cal = document.createElement('div');
  cal.innerHTML = `<h3>Calibrate with my car</h3>
    <p class="hint" style="margin-top:0">Prop one real straight piece up so its top end is H mm high, let your car roll from the top (no push), and measure how far it rolls on the flat after it, D. Repeat 3 times and use the average.</p>
    <div class="pp"><label>Ramp height H (mm)</label><input id="calH" type="number" value="100">
    <label>Ramp length along the track (mm)</label><input id="calL" type="number" value="${state.settings.realStraight || 300}">
    <label>Roll-out on the flat D (mm)</label><input id="calD" type="number" placeholder="measure"></div>
    <button id="calGo" class="wide" style="margin-top:8px">Set rolling loss from my test</button><p class="hint" id="calOut"></p>`;
  root.appendChild(cal);
  cal.querySelector('#calGo').onclick = () => {
    const mu = calibrateRoll(+$('calH').value, +$('calL').value, +$('calD').value);
    if (!mu) { $('calOut').textContent = 'Check the numbers: the ramp length must be longer than its height, and D must be measured.'; return; }
    state.settings.rollLoss = +mu.toFixed(4);
    renderSettings(); rebuild();
    $('calOut').textContent = `Rolling loss set to ${mu.toFixed(4)} from your car.`;
  };
  // drop test for the landing bounce: restitution e = √(bounce height ÷ drop height)
  const drop = document.createElement('div');
  drop.innerHTML = `<h3>Drop test (landing bounce)</h3>
    <p class="hint" style="margin-top:0">Hold your car level H mm above a flat printed piece, let it fall on its wheels and watch (or film in slow motion) how high it bounces, B. Use the average of a few drops.</p>
    <div class="pp"><label>Drop height H (mm)</label><input id="dropH" type="number" value="100">
    <label>Bounce height B (mm)</label><input id="dropB" type="number" placeholder="measure"></div>
    <button id="dropGo" class="wide" style="margin-top:8px">Set landing bounce from my test</button><p class="hint" id="dropOut"></p>`;
  root.appendChild(drop);
  drop.querySelector('#dropGo').onclick = () => {
    const H = +$('dropH').value, B = +$('dropB').value;
    if (!(H > 0 && B >= 0 && B < H)) { $('dropOut').textContent = 'Check the numbers: the bounce must be lower than the drop.'; return; }
    state.settings.restitution = +Math.sqrt(B / H).toFixed(3);
    renderSettings(); rebuild();
    $('dropOut').textContent = `Landing bounce set to ${state.settings.restitution} from your car.`;
  };
  // tilt test for the tip-over ratio: tan(tipping angle) = half wheel track ÷ centre-of-mass height
  const tilt = document.createElement('div');
  tilt.innerHTML = `<h3>Tilt test (tip-over ratio)</h3>
    <p class="hint" style="margin-top:0">Put your car sideways across a flat board (a book cover works) with a strip of tape in front of its lower wheels so it cannot slide. Lift one edge slowly until the car tips over. Measure how high the edge is then, H, and the board length from the hinge to that edge, L.</p>
    <div class="pp"><label>Edge height H (mm)</label><input id="tiltH" type="number" placeholder="measure">
    <label>Board length L (mm)</label><input id="tiltL" type="number" value="200"></div>
    <button id="tiltGo" class="wide" style="margin-top:8px">Set tip-over ratio from my test</button><p class="hint" id="tiltOut"></p>`;
  root.appendChild(tilt);
  tilt.querySelector('#tiltGo').onclick = () => {
    const H = +$('tiltH').value, L = +$('tiltL').value;
    if (!(H > 0 && L > H)) { $('tiltOut').textContent = 'Check the numbers: the board must be longer than the edge height.'; return; }
    state.settings.tipRatio = +(H / Math.sqrt(L * L - H * H)).toFixed(3);
    renderSettings(); rebuild();
    $('tiltOut').textContent = `Tip-over ratio set to ${state.settings.tipRatio}; your car's centre of mass is about ${(state.settings.carHalfTrack / state.settings.tipRatio).toFixed(1)} mm high.`;
  };
  const reset = document.createElement('button'); reset.textContent = 'Reset to defaults'; reset.className = 'wide'; reset.style.marginTop = '10px';
  reset.onclick = () => { state.settings = { ...DEFAULT_SETTINGS }; renderSettings(); rebuild(); };
  root.appendChild(reset);
  const note = document.createElement('p'); note.className = 'hint';
  note.textContent = 'The track sizes are starting guesses. Measure a real piece of your track with calipers (or a ruler) and enter your numbers.';
  root.appendChild(note);
}

// ---------------- wiring ----------------
// Fill sizes the description left open with the user's measured real pieces.
const realCount = () => ['realStraight', 'realCurveRadius', 'realCurveAngle', 'realLoopHeight'].filter((k) => state.settings[k] > 0).length;
function withRealSizes(pc) {
  const S = state.settings, p = { ...pc.params };
  const fill = (key, v) => { if (p[key] === undefined && v > 0) p[key] = v; };
  if (pc.type === 'straight') fill('length', S.realStraight);
  if (pc.type === 'curve') { fill('radius', S.realCurveRadius); fill('angle', S.realCurveAngle); }
  // a real loop's outside height = 2 × centre radius + 2 × floor thickness
  if (pc.type === 'loop') fill('radius', S.realLoopHeight > 0 ? (S.realLoopHeight - 2 * S.floorThick) / 2 : 0);
  return { ...pc, params: p };
}

function exportConnectors() {
  const n = Math.max(1, Math.min(40, parseInt($('connCount').value, 10) || 1));
  const one = buildConnector(state.settings), S = state.settings;
  const cols = Math.ceil(Math.sqrt(n)), out = new Float32Array(one.length * n);
  for (let k = 0; k < n; k++) {
    const dx = (k % cols) * (S.connLen + 6), dz = Math.floor(k / cols) * (S.connWidth + 6);
    for (let i = 0; i < one.length; i += 3) { out[k * one.length + i] = one[i] + dx; out[k * one.length + i + 1] = one[i + 1]; out[k * one.length + i + 2] = one[i + 2] + dz; }
  }
  download(new Blob([toPrintSTL(out)]), `connector_1to1_x${n}.stl`);
}

// ---------------- AI designer ----------------
let aiCtrl = null;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function aiLog(html, cls = '') {
  const li = document.createElement('li'); li.className = cls; li.innerHTML = html;
  $('aiLog').appendChild(li); $('aiLog').scrollTop = 1e9; return li;
}
async function aiStatus() {
  try {
    const res = await fetch('/api/ai/status');
    if (!res.ok) throw new Error('no server');
    const r = await res.json();
    $('aiKeyState').textContent = r.hasKey ? '✔ saved' : '— needed';
    aiState = r;
    liveReload();
    const models = r.ollama?.models || [];
    $('aiModel').innerHTML = models.map((m) => `<option>${esc(m)}</option>`).join('');
    if (models.includes('qwen2.5:7b')) $('aiModel').value = 'qwen2.5:7b';
    // Use the user's last choice; otherwise the free local AI when there is no Claude key.
    const picked = localStorage.getItem(ENGINE_KEY);
    $('aiEngine').value = picked || (!r.hasKey && models.length ? 'local' : 'claude');
    showEngine();
    // the server starts Ollama by itself; give it a few seconds to wake up
    if (!r.ollama?.running && ++ollamaWaits <= 6) setTimeout(aiStatus, 2500);
  } catch { aiUnavailable(); }
}
let aiState = null, ollamaWaits = 0;
// Live reload (only when the local TrackForge server runs, never on the website): the page
// reloads when a file changes; the track is kept because it is saved in localStorage.
let liveOn = false;
function liveReload() {
  if (liveOn || !window.EventSource || new URLSearchParams(location.search).has('nolive')) return; liveOn = true; // ?nolive: headless screenshots (an open stream never lets the page settle)
  const es = new EventSource('/api/reload');
  let lost = false;
  es.onmessage = (e) => { if (e.data === 'reload') { save(); location.reload(); } };
  es.onerror = () => { lost = true; }; // server restarting: EventSource retries by itself
  es.onopen = () => { if (lost) { save(); location.reload(); } };
}
function showEngine() {
  const local = $('aiEngine').value === 'local', o = aiState?.ollama;
  $('aiKeyBox').hidden = local;
  if (!local && aiState && !aiState.hasKey) $('aiKeyBox').open = true;
  $('aiModel').hidden = !local || !o?.models?.length;
  $('aiLocalHint').hidden = !local;
  $('aiLocalHint').textContent = !o?.running && ollamaWaits <= 6 ? 'Starting the local AI…'
    : !o?.running
    ? 'Ollama is not running on this computer. To use a free local AI: install Ollama from ollama.com, then run “ollama pull qwen2.5:7b” (a model that can use tools, about 4.7 GB of disk). Local models are usually less clever than Claude, but every design still goes through the same full physics checks.'
    : !o.models.length ? 'Ollama is running but has no model. Run “ollama pull qwen2.5:7b” (about 4.7 GB).'
    : 'Runs on this computer. Slower and usually less clever than Claude; every design still goes through the same full physics checks.';
  $('aiGo').disabled = local && !o?.models?.length;
}
const ENGINE_KEY = 'trackforge.engine';
$('aiEngine').onchange = () => { localStorage.setItem(ENGINE_KEY, $('aiEngine').value); showEngine(); };
// The website copy has no server: a small free AI runs inside this browser (WebLLM, WebGPU).
let webMode = false, webBytes = 0;
const APP_LINK = '<a href="https://github.com/yousefkhasawneh512-stack/car_race/tree/main/TrackForge" target="_blank" rel="noopener">TrackForge app</a>';
async function aiUnavailable() {
  webMode = true;
  $('aiKeyBox').hidden = true; $('aiEngine').parentElement.hidden = true; $('aiLocalHint').hidden = false;
  const g = await webgpuStatus();
  if (!g.ok) {
    $('aiGo').disabled = true;
    $('aiLocalHint').innerHTML = `${esc(g.why)} Everything else works here, including 🔧 Auto-fix, which repairs a track without any AI. The ${APP_LINK} for your computer has a bigger free AI.`;
    return;
  }
  webBytes = await modelDownloadBytes();
  $('aiLocalHint').textContent = (await isCached())
    ? 'Free AI running in this browser (Qwen2.5 1.5B, already downloaded). Every design goes through the full physics test.'
    : `Free AI running in this browser. The first time, it needs a one-time download of ${(webBytes / 1e9).toFixed(2)} GB (your browser keeps it). Nothing is downloaded until you agree.`;
}
async function webRun(prompt, history) {
  if (!(await isCached()) && !confirm(`The free in-browser AI needs a one-time download of ${(webBytes / 1e9).toFixed(2)} GB (Qwen2.5 1.5B). Your browser keeps it for next time. Download it now?`)) {
    aiLog('Not downloaded. You can still use 🔧 Auto-fix, or press Send again to download.', 'muted'); return;
  }
  const bar = aiLog('Loading the AI…', 'muted');
  await loadModel((p, text) => { bar.textContent = `Loading the AI: ${Math.round(p * 100)}% — ${text}`; });
  bar.textContent = 'AI ready.';
  await webDesign({ mode: $('aiMode').value, prompt, chat: history, current: state.pieces?.length ? state.pieces : null, settings: state.settings, carB: state.carB,
    analyze: (pieces, S, opts) => inWorker('analyzeTrack', pieces, S, opts), signal: aiCtrl.signal }, onAiEvent);
}
async function aiDesign() {
  const prompt = $('aiPrompt').value.trim();
  if (!prompt) { aiLog('Tell the AI what you want first.', 'bad'); return; }
  const history = chat.slice();
  chatAdd('user', prompt); $('aiPrompt').value = '';
  aiReply = '';
  $('aiGo').disabled = true; $('aiStop').disabled = false;
  aiCtrl = new AbortController();
  aiLog('Designing… the AI plans a track, test-runs it and fixes what fails.', 'muted');
  try {
    if (webMode) { await webRun(prompt, history); throw { name: 'done' }; }
    const res = await fetch('/api/ai/design', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: aiCtrl.signal,
      body: JSON.stringify({ mode: $('aiMode').value, prompt, chat: history, current: state.pieces?.length ? state.pieces : null, settings: state.settings, carB: state.carB, engine: $('aiEngine').value, model: $('aiModel').value }),
    });
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, k); buf = buf.slice(k + 2);
        if (line.startsWith('data: ')) onAiEvent(JSON.parse(line.slice(6)));
      }
    }
  } catch (e) {
    if (e.name === 'done') {} else if (e.name !== 'AbortError') aiLog(esc(e.message), 'bad'); else aiLog('Stopped.', 'muted');
  }
  if (aiReply) chatAdd('assistant', aiReply, false);
  $('aiGo').disabled = false; $('aiStop').disabled = true; aiCtrl = null;
}
function onAiEvent(ev) {
  if (ev.type === 'say') aiLog(esc(ev.text), 'say');
  else if (ev.type === 'answer') { aiLog(esc(ev.text), 'say'); aiReply = ev.text; }
  else if (ev.type === 'test') {
    const t = ev.testRun || {};
    aiLog(`<b>Test run ${ev.n}</b> ${ev.ok ? '✔ passed' : '✖ found problems'}${ev.note ? ` — ${esc(ev.note)}` : ''}` +
      `<br><span class="muted">${t.finished ? `finished in ${t.timeSeconds} s, top speed ${t.topSpeed} m/s (${t.topSpeedKmhReal} km/h real)` : 'car did not finish'}${ev.race ? ` · race: ${ev.race.leadChanges} overtakes, ${esc(ev.race.winner)} wins` : ''}</span>` +
      (ev.problems?.length ? `<ul>${ev.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''), ev.ok ? 'ok' : 'bad');
    setLanes(ev.pieces, ev.lane2, ev.goal); state.selected = -1; rebuild(ev.n === 1); // show each version as it is tested
  } else if (ev.type === 'final') {
    setLanes(ev.pieces, ev.lane2, ev.goal ?? state.goal); state.selected = Number.isInteger(ev.focus) ? ev.focus : -1;
    rebuild(true);
    aiLog(`<b>Done: ${esc(ev.title)}</b> (after ${ev.tests} test runs)<br>${esc(ev.summary)}` +
      (ev.known_issues ? `<br><span class="bad">Known issue: ${esc(ev.known_issues)}</span>` : ''), ev.report?.ok ? 'ok' : 'bad');
    $('desc').value = `AI design: ${ev.title}`; state.text = $('desc').value; save();
    aiReply = `Built "${ev.title}" (${ev.report?.ok ? 'passes the test run' : 'still has problems'}): ${ev.summary}`;
  } else if (ev.type === 'error') aiLog(esc(ev.text), 'bad');
}
function setLanes(lane1, lane2, goal) {
  state.pieces = lane1; state.other = lane2?.length ? lane2 : null; state.editLane = 1;
  if (goal !== undefined) state.goal = goal || null;
}
$('aiGo').onclick = aiDesign;
$('aiStop').onclick = () => aiCtrl?.abort();
$('aiKeySave').onclick = async () => {
  await fetch('/api/ai/key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: $('aiKey').value }) });
  $('aiKey').value = ''; aiStatus();
};
aiStatus();

// Slow builders run in a background worker so the tab stays responsive.
// If workers are unavailable, they run here as before.
const JOBS = { makeOvertakeRace, makeDragRace, solveStartForSpeed, analyzeTrack };
let worker = null, jobId = 0;
const pending = new Map();
function inWorker(job, ...args) {
  try {
    if (!worker) {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { const p = pending.get(data.id); pending.delete(data.id); data.error ? p.bad(new Error(data.error)) : p.ok(data.result); };
      worker.onerror = (e) => { for (const p of pending.values()) p.bad(e); pending.clear(); worker = null; };
    }
    return new Promise((ok, bad) => { const id = ++jobId; pending.set(id, { ok, bad }); worker.postMessage({ id, job, args }); })
      .catch(() => JOBS[job](...args));
  } catch { return Promise.resolve(JOBS[job](...args)); }
}

// Goals in the description: "N overtakes" builds a two-lane race, "reach N km/h" solves the drop height.
async function describeGoal(goal) {
  const S = state.settings, notes = [];
  const speedNote = 'Speeds are the toy car\'s real speed; the full-size look is 64 times faster because the car is 1:64.';
  if (goal.overtakes !== undefined) {
    const r = await inWorker('makeOvertakeRace', goal.overtakes, S, { S2: laneS(2) });
    setLanes(r.lanes[0], r.lanes[1], { overtakes: goal.overtakes });
    notes.push(`Two lanes side by side, ${lanePitch(S) - S.trackWidth} mm apart, with the same start height. A bump slows a car for a moment, so the car in front gets the next bump and the lead swaps each time: ${r.overtakes} overtake${r.overtakes === 1 ? '' : 's'} in the test race.`);
    if (!r.ok) notes.push(r.note);
    notes.push(Object.keys(state.carB).length ? `Car B (red) is set up differently from car A (blue) in Settings → “Car B”, and the race uses both cars as set.` : 'Both cars are the same here. If your two real cars differ, enter car B in Settings → “Car B” and build again: weight, drag and rolling loss change who passes where.');
    notes.push('The pieces are already cut to fit your printer, so the race you see is the race you print (every joint costs a little speed). Change any piece and the race is checked again.');
    if (goal.topSpeed) notes.push('The speed goal was left out: the overtakes decide the start height here.');
    return notes;
  }
  if (goal.topSpeed) {
    const rest = parseDescription(stripGoalWords(state.text)).pieces.filter((p) => !['start', 'finish'].includes(p.type));
    let r;
    if (goal.dragRace || !rest.length) {
      const d = await inWorker('makeDragRace', goal.topSpeed, S);
      r = { ok: d.ok, pieces: d.lanes[0], top: d.top, height: d.height, note: d.note };
      setLanes(d.lanes[0], goal.dragRace ? d.lanes[1] : null, { topSpeed: goal.topSpeed, ...(goal.dragRace ? { dragRace: true } : {}) });
    } else {
      r = await inWorker('solveStartForSpeed', completeTrack(rest.map(withRealSizes), []), S, goal.topSpeed);
      setLanes(r.pieces, null, { topSpeed: goal.topSpeed });
    }
    notes.push(r.ok ? `The start hill is ${r.height} mm high, so the car reaches ${speedText(r.top)} at the bottom.` : (r.note || `The closest it gets is ${speedText(r.top)}.`));
    notes.push(speedNote);
    if (goal.dragRace) notes.push(Object.keys(state.carB).length ? 'Two identical lanes; car B is set up differently in Settings, so the race shows who wins.' : 'Two identical lanes and identical cars give a dead heat. Enter your second car in Settings → “Car B” to see who wins.');
    return notes;
  }
  // "drag race" with no speed: two identical lanes of what was described
  const { pieces, notes: n2 } = parseDescription(stripGoalWords(state.text));
  const list = completeTrack(pieces.length ? pieces.map(withRealSizes) : [{ type: 'straight', params: { length: 900 } }], n2);
  setLanes(list, list.map((p) => ({ ...p, params: { ...p.params } })), { dragRace: true });
  return [...n2, 'Two identical lanes side by side: with identical cars it is a dead heat, so the real cars decide it.'];
}

function describe(append, then) {
  state.text = $('desc').value;
  const goal = append ? null : parseGoal(state.text);
  if (goal) {
    $('notes').innerHTML = '<li>Working out the track for your goal…</li>';
    $('build').disabled = true;
    describeGoal(goal).then((notes) => {
      state.selected = -1; $('notes').innerHTML = notes.map((n) => `<li>${esc(n)}</li>`).join(''); rebuild(true); then?.();
    }, (e) => { $('notes').innerHTML = `<li>${esc(e.message || e)}</li>`; })
      .finally(() => { $('build').disabled = false; });
    return;
  }
  if (!append) { state.other = null; state.editLane = 1; state.goal = null; }
  const { pieces, notes } = parseDescription(state.text);
  if (!pieces.length) notes.unshift('I could not find any track pieces in that description.');
  let list = append ? [...state.pieces.filter((p, i) => !(p.type === 'finish' && i === state.pieces.length - 1)), ...pieces] : pieces;
  if (list.length) list = completeTrack(list, append ? [] : notes);
  state.pieces = list.map(withRealSizes); state.selected = -1;
  if (realCount()) notes.push(`Using your measured real piece sizes (1:1) wherever the description gave no size.`);
  $('notes').innerHTML = notes.map((n) => `<li>${n}</li>`).join('');
  rebuild(true); then?.();
}
$('desc').value = state.text;
$('build').onclick = () => describe(false);
$('append').onclick = () => describe(true);
$('examples').innerHTML = EXAMPLES.map((e, i) => `<button data-i="${i}">${e.length > 38 ? e.slice(0, 36) + '…' : e}</button>`).join('');
$('examples').onclick = (e) => { const i = e.target.dataset.i; if (i != null) { $('desc').value = EXAMPLES[i]; describe(false); } };
$('addType').innerHTML = Object.entries(PIECES).map(([k, v]) => `<option value="${k}">${v.icon} ${v.label}</option>`).join('');
$('addPiece').onclick = () => {
  const type = $('addType').value;
  const at = state.pieces.length && state.pieces[state.pieces.length - 1].type === 'finish' && type !== 'finish' ? state.pieces.length - 1 : state.pieces.length;
  state.pieces.splice(at, 0, withRealSizes({ type, params: {} })); state.selected = at; rebuild();
};
// ---------------- Auto-fix and robustness (built in, no AI key) ----------------
const escT = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const htmlList = (items) => `<ul>${items.map((x) => `<li>${escT(x)}</li>`).join('')}</ul>`;
function fixLog(html, cls = '') {
  const li = document.createElement('li'); li.className = cls; li.innerHTML = html;
  $('fixLog').appendChild(li); $('fixLog').scrollTop = 1e9; return li;
}
function showRobust(rb) {
  fixLog(`<b>Finishes in ${rb.finished} of ${rb.runs} runs</b> with the uncertain values (rolling, wall rub, weight, drag, bounce, print tolerance) changed a little each time.` +
    (rb.reasons.length ? htmlList(rb.reasons.slice(0, 3).map((r) => `${r.count}× ${r.text}`)) : ''), rb.finished / rb.runs >= 0.95 ? 'ok' : 'bad');
}
let fixCtrl = null;
$('autofix').onclick = async () => {
  if (fixCtrl) { fixCtrl.abort(); return; }
  if (!state.pieces.length) return;
  $('fixLog').innerHTML = '';
  if (state.other) {
    fixLog('Auto-fix works on one-lane tracks. In a race, changing one lane changes who wins, so edit the bumps yourself (the race is re-checked after every change) or describe the goal again, for example “a race with 3 overtakes”.', 'bad');
    return;
  }
  if (state.pieces.some((p) => p.range || p.part)) {
    fixLog('Auto-fix works on the whole track, before it is cut into parts. Build the track again, run Auto-fix, then split it (downloads are split automatically anyway).', 'bad');
    return;
  }
  fixCtrl = new AbortController(); $('autofix').textContent = '■ Stop';
  const prog = fixLog('Testing versions of your track with the full physics…', 'muted');
  try {
    const r = await autoFix(state.pieces, state.settings, {
      tries: 400, signal: fixCtrl.signal,
      onProgress: (p) => { prog.textContent = `${p.tests} versions tested · best so far: ${p.bestOk ? 'passes ✔' : 'not passing yet'}`; },
    });
    prog.textContent = `${r.tests} versions tested${fixCtrl.signal.aborted ? ' (stopped early)' : ''}.`;
    fixLog(`<b>Before:</b> ${r.before.ok ? 'passed' : `${r.before.problems.length} problem(s)`}` + (r.before.problems.length ? htmlList(r.before.problems) : ''), 'muted');
    if (r.changes.length) {
      fixLog(`<b>Changed:</b>${htmlList(r.changes)}`, 'say');
      state.pieces = r.pieces; state.selected = -1; rebuild(); save();
    } else fixLog(r.before.ok ? 'Nothing needed changing.' : 'No change of sizes helped.', 'muted');
    fixLog(`<b>After:</b> ${r.after.ok ? 'passes every check ✔' : 'still has problems. It needs a different layout (other pieces or another order): try the AI designer or change the pieces.'}` +
      (r.after.ok ? '' : htmlList(r.after.problems)), r.after.ok ? 'ok' : 'bad');
    if (r.after.ok) showRobust(robustness(state.pieces, state.settings));
  } finally { fixCtrl = null; $('autofix').textContent = '🔧 Auto-fix'; }
};
$('robust').onclick = () => {
  if (!state.pieces.length) return;
  $('fixLog').innerHTML = '';
  showRobust(robustness(state.pieces, state.settings));
};
const splitList = (list, res) => splitForBed(list.map((p, i) => (p.type === 'start' ? { ...p, params: { ...pieceParams(res[i] || p), auto: false } } : p)), state.settings);
// car B: the second car in a race; empty boxes mean "same as car A"
const CAR_LABELS = { carMass: ['Weight', 'g'], carArea: ['Front area', 'cm²'], carCd: ['Drag coefficient', ''], rollLoss: ['Rolling loss', ''], wallLoss: ['Wall rub loss', ''], wheelDia: ['Wheel diameter', 'mm'], wheelMass: ['Weight of all 4 wheels', 'g'], carHalfTrack: ['Half wheel track', 'mm'], tipRatio: ['Tip-over ratio', ''], restitution: ['Landing bounce', ''] };
function renderCarB(root) {
  const box = document.createElement('div');
  box.innerHTML = `<h3>Car B (red car, lane 2 in races)</h3><p class="hint" style="margin-top:0">Leave a box empty to use the same value as car A (the blue car, set above). Weigh and measure your second car the same way.</p>`;
  const pp = document.createElement('div'); pp.className = 'pp';
  for (const k of CAR_KEYS) {
    const lab = document.createElement('label'); lab.textContent = CAR_LABELS[k][0] + (CAR_LABELS[k][1] ? ` (${CAR_LABELS[k][1]})` : '');
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = 'any'; inp.placeholder = String(state.settings[k]);
    inp.value = state.carB[k] ?? '';
    inp.onchange = () => { const v = parseFloat(inp.value); if (Number.isFinite(v)) state.carB[k] = v; else delete state.carB[k]; rebuild(); };
    pp.append(lab, inp);
  }
  box.appendChild(pp); root.appendChild(box);
}
$('splitBed').onclick = () => {
  if (!state.pieces.length) return;
  if (state.other?.length) state.other = splitList(state.other, otherResolved);
  state.pieces = splitList(state.pieces, resolved); state.selected = -1; rebuild(); };
$('clear').onclick = () => { state.pieces = []; state.other = null; state.editLane = 1; state.goal = null; state.selected = -1; $('notes').innerHTML = ''; rebuild(); };
$('run').onclick = startRun;
$('pause').onclick = () => { if (!run) return; run.paused = !run.paused; $('pause').textContent = run.paused ? '▶' : '⏸'; };
$('step').onclick = () => { if (!run) return; run.paused = true; $('pause').textContent = '▶'; run.simT += 0.01; };
$('fit').onclick = fitView;
$('showStands').onchange = () => (standGroup.visible = otherStands.visible = $('showStands').checked);
$('exportZip').onclick = exportZip;
$('coupon').onclick = exportCoupon;
$('connector').onclick = exportConnectors;
$('stuntRamp').onclick = () => download(new Blob([toPrintSTL(buildPiece({ type: 'kicker', params: {} }, state.settings).tris)]), 'addon_stunt_ramp.stl');

const ray = new THREE.Raycaster(); let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = ray.intersectObjects(trackGroup.children)[0];
  state.selected = hit ? hit.object.userData.index : -1;
  renderList();
});

renderSettings();
resize();
const qs = new URLSearchParams(location.search);
if (qs.has('desc')) { $('desc').value = qs.get('desc'); describe(false, () => qs.has('run') && startRun()); }
else if (qs.has('example')) { $('desc').value = EXAMPLES[+qs.get('example')] || EXAMPLES[0]; describe(false); if (qs.has('split')) $('splitBed').click(); if (qs.has('run')) startRun(); }
else if (state.pieces.length) rebuild(true); else describe(false);
renderer.setAnimationLoop((now) => { animateRun(now); controls.update(); renderer.render(scene, camera); });
window.trackforge = { state, get layout() { return layout; }, get race() { return raceInfo; }, startRun, exportZip };

// Booster kit: gears, wheels and the shopping list for the first booster in the track (or default sizes).
function boosterKitFiles(prefix = '') {
  const pc = state.pieces.find((p) => p.type === 'booster') || state.other?.find((p) => p.type === 'booster');
  const k = boosterKit(pc ? pieceParams(pc) : {}, state.settings);
  return [...k.files.map((f) => ({ name: prefix + f.name, data: toPrintSTL(f.tris) })), { name: prefix + 'BOOSTER_README.txt', data: new TextEncoder().encode(k.text) }];
}
$('boosterKit').onclick = () => download(makeZip(boosterKitFiles()), 'trackforge_booster_kit.zip');

// One rolling chat with the AI designer: only the last few messages are kept (and sent),
// so it stays small; "New chat" forgets it.
const CHAT_KEY = 'trackforge.chat', CHAT_MAX = 12;
let chat = (() => { try { const c = JSON.parse(localStorage.getItem(CHAT_KEY)); return Array.isArray(c) ? c.slice(-CHAT_MAX) : []; } catch { return []; } })();
let aiReply = '';
function chatAdd(role, text, show = true) {
  chat.push({ role, text: String(text).slice(0, 600) });
  chat = chat.slice(-CHAT_MAX);
  try { localStorage.setItem(CHAT_KEY, JSON.stringify(chat)); } catch {}
  if (show) aiLog(esc(text), role === 'user' ? 'you' : 'say');
}
function chatShow() { for (const m of chat) aiLog(esc(m.text), m.role === 'user' ? 'you' : 'say'); }
$('aiNew').onclick = () => { chat = []; localStorage.removeItem(CHAT_KEY); $('aiLog').innerHTML = ''; aiLog('New chat. Describe a track, or ask about the one on screen.', 'muted'); };
$('aiPrompt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !$('aiGo').disabled) { e.preventDefault(); aiDesign(); } });
chatShow();
