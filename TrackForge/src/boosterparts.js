// Printable booster parts: motor pinion and the booster wheel with its gear.
// Each side of the booster: an FA-130 motor stands shaft-up, its pinion turns the gear under the
// booster wheel, and the wheel's rubber O-ring tyre grips the car through the gap in the wall.
//
// Motor sizes from the Mabuchi FA-130RA drawing: can 20.1 mm across the curve, 15.1 mm across
// the flats, 25.0 mm long; shaft 2.0 mm, sticking out 7.3 mm; 17 g.
// Gears: standard involute teeth, 20° pressure angle (the usual spur gear standard).
// Module 1 mm is our choice for FDM printing, chosen for print strength. It needs a test print.
import { MeshBuilder, triStats } from './geometry.js';

export const FA130 = { dia: 20.1, flats: 15.1, len: 25.0, shaft: 2.0, shaftOut: 7.3, mass: 17 };
export const GEAR = { module: 1, pressure: 20 * Math.PI / 180, pinionTeeth: 12, thick: 6 };
const FIT_PRESS = 0.1, FIT_FREE = 0.2; // mm: press fit on the motor shaft, free spin on the axle

// Solid of revolution about the y axis between an outer outline r(θ) and an inner hole radius.
// r(θ) must give one radius per angle (true for gears and plain discs).
export function ring(mb, rOut, rIn, y0, y1, N = 180) {
  const P = (r, a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
  for (let i = 0; i < N; i++) {
    const a0 = (2 * Math.PI * i) / N, a1 = (2 * Math.PI * (i + 1)) / N;
    const o0 = rOut(a0), o1 = rOut(a1);
    mb.quad(P(o0, a0, y0), P(o0, a0, y1), P(o1, a1, y1), P(o1, a1, y0));          // outside
    mb.quad(P(o0, a0, y1), P(rIn, a0, y1), P(rIn, a1, y1), P(o1, a1, y1));        // top
    mb.quad(P(o0, a0, y0), P(o1, a1, y0), P(rIn, a1, y0), P(rIn, a0, y0));        // bottom
    if (rIn > 0) mb.quad(P(rIn, a0, y0), P(rIn, a1, y0), P(rIn, a1, y1), P(rIn, a0, y1)); // hole
  }
}

const inv = (a) => Math.tan(a) - a;
// Involute gear outline as radius at polar angle θ.
export function gearOutline(teeth, m = GEAR.module, pa = GEAR.pressure) {
  const rp = (m * teeth) / 2, rb = rp * Math.cos(pa), ra = rp + m, rf = rp - 1.25 * m;
  const half = (r) => Math.PI / (2 * teeth) + inv(pa) - inv(Math.acos(Math.min(1, rb / r))); // tooth half-angle at r
  const rLow = Math.max(rb, rf);
  return (theta) => {
    const pitch = (2 * Math.PI) / teeth;
    let phi = Math.abs(((theta % pitch) + pitch) % pitch - pitch / 2); // angle from the nearest gap centre
    phi = pitch / 2 - phi;                                                 // angle from the tooth centre
    if (phi <= half(ra)) return ra;
    if (phi >= half(rLow)) return rf;
    let lo = rLow, hi = ra;
    for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (half(mid) > phi) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
}

// The parts for one side (print two of each). Sizes in mm.
export function boosterParts({ wheelDia = 40, wheelWidth = 12, gear = 3 } = {}, axle = 3) {
  const zp = GEAR.pinionTeeth, zg = Math.round(zp * gear);
  const pinion = new MeshBuilder();
  ring(pinion, gearOutline(zp), (FA130.shaft - FIT_PRESS) / 2, 0, GEAR.thick, 240);

  // wheel: gear at the bottom, then the wheel disc with a groove for an O-ring tyre
  const wheel = new MeshBuilder(), hole = (axle + FIT_FREE) / 2, R = wheelDia / 2;
  const groove = Math.min(2.5, wheelWidth / 4), cord = groove * 2; // O-ring cord ≈ twice the groove depth sits half out
  ring(wheel, gearOutline(zg), hole, 0, GEAR.thick, 360);
  const g0 = GEAR.thick + 0.5, mid = g0 + wheelWidth / 2;
  ring(wheel, () => Math.min(R, (GEAR.module * zg) / 2 - 1.25), hole, GEAR.thick, g0);                 // spacer
  ring(wheel, () => R, hole, g0, mid - cord / 2);
  ring(wheel, () => R - groove, hole, mid - cord / 2, mid + cord / 2);
  ring(wheel, () => R, hole, mid + cord / 2, g0 + wheelWidth);
  return {
    pinion: { mesh: pinion, teeth: zp },
    wheel: { mesh: wheel, teeth: zg, tyre: { innerDia: +(2 * (R - groove)).toFixed(1), cord: +cord.toFixed(1) } },
    centreDistance: (GEAR.module * (zp + zg)) / 2,
    ratio: zg / zp,
  };
}

export const partStats = (mb) => triStats(new Float32Array(mb.v));

// Where everything sits, in the booster piece's own frame: x along the track (wheel at x = mid),
// y up from the driving surface, z sideways (this is the +z side; the other side is mirrored).
// The wheel disc rides 1.5 mm above the floor at car-body height; its gear sits on top of it,
// outside the car's width; the motor stands below the pinion, shaft up, in a pocket in the base.
export function boosterLayout({ wheelDia = 40, wheelWidth = 12, gear = 3 } = {}, S) {
  const R = wheelDia / 2, groove = Math.min(2.5, wheelWidth / 4), tyreR = R - groove + 2 * groove;
  const contact = (S.carHalfTrack ?? 13) + 1;          // tyre reaches 1 mm in past the car's side to grip it
  const zW = contact + tyreR;                            // wheel axle
  const zp = GEAR.pinionTeeth, zg = Math.round(zp * gear);
  const zM = zW + (GEAR.module * (zp + zg)) / 2;       // motor shaft
  const disc0 = 1.5, gear0 = disc0 + wheelWidth + 0.5, gear1 = gear0 + GEAR.thick;
  const motorTop = gear1 - FA130.shaftOut, motorBot = motorTop - FA130.len, base = 2;
  return { R, tyreR, zW, zM, gearR: (GEAR.module * zg) / 2 + GEAR.module, disc0, gear0, gear1, motorTop, motorBot, baseBot: motorBot - base,
    below: -(motorBot - base) - (S.floorThick ?? 1.6) }; // how far the housing reaches under the track floor
}

// Everything for one booster: print files (housing comes with the track piece itself) and the
// shopping list and wiring notes. Motors, batteries, tyres and axles cannot be printed.
export function boosterKit(P = {}, S) {
  const p = { wheelDia: 40, wheelWidth: 12, gear: 3, ...P }, k = boosterParts(p), B = boosterLayout(p, S);
  const g = (mb) => +((partStats(mb).vol / 1000) * 1.24).toFixed(1); // grams of PLA (1.24 g/cm³), solid
  const axleLen = Math.ceil(B.disc0 - 0.5 - B.motorBot + 0.5 + (GEAR.thick + 0.5 + p.wheelWidth) + 2);
  const files = [
    { name: 'booster_pinion_x2.stl', tris: new Float32Array(k.pinion.mesh.v) },
    { name: 'booster_wheel_x2.stl', tris: new Float32Array(k.wheel.mesh.v) },
  ];
  const text = [
    'TrackForge booster kit', '======================', '',
    `Wheels ${p.wheelDia} mm × ${p.wheelWidth} mm, gears ${k.pinion.teeth}:${k.wheel.teeth} (ratio ${k.ratio}), axle-to-motor ${k.centreDistance} mm.`, '',
    'PRINT (two of each, one per side):',
    `  booster_pinion_x2.stl  ${k.pinion.teeth}-tooth gear for the motor shaft, ${g(k.pinion.mesh)} g each. Push it onto the shaft; the 1.9 mm hole grips the 2.0 mm shaft.`,
    `  booster_wheel_x2.stl   wheel with its ${k.wheel.teeth}-tooth gear, ${g(k.wheel.mesh)} g each. Print gear-side down; fit it gear-side UP.`,
    '  Print the wheels SOLID (100% infill): the push comes from the weight of the spinning wheels, and the physics assumes solid wheels.',
    '  The housing (motor pockets and axle posts) is part of the Booster track piece in the main download.',
    '  Gears use 1 mm teeth (module 1). Print one pair first and check they turn smoothly.', '',
    'BUY (these cannot be printed):',
    '  2 × FA-130 type 3 V toy motor (Mabuchi FA-130RA-18100, e.g. Tamiya 980112M). Can 20.1 × 15.1 mm, 25 mm long, 2 mm shaft.',
    '  1 × holder for 2 × AA batteries with an on/off switch, and 2 × AA batteries (2 × 1.5 V = 3 V, the motor\'s rated voltage).',
    `  2 × rubber O-ring, ${k.wheel.tyre.innerDia} mm inside × ${k.wheel.tyre.cord} mm thick (nitrile) — the tyres.`,
    `  2 × 3 mm steel rod, ${axleLen} mm long — the wheel axles. Press (or glue) into the axle posts.`,
    '  About 40 cm of thin wire.', '',
    'WIRING:',
    '  Battery holder + → both motors\' + tabs; battery holder − → both motors\' − tabs (the two motors side by side, "in parallel").',
    '  Switch on and look from above: the wheel on each side must turn so its edge next to the track moves the way the car goes.',
    '  The two wheels turn opposite ways. If one turns the wrong way, swap the two wires on that motor.',
    '  Each motor draws up to 2.1 A when blocked (datasheet), so switch off when not racing.', '',
    'Motor values used in the physics (Mabuchi FA-130RA-18100 datasheet, 3 V): 12,300 rpm with no load, 3.53 mN·m when stalled.',
  ].join('\r\n');
  return { files, text };
}
