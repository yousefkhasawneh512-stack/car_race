// Booster physics: two printed wheels, each driven by its own FA-130 toy motor through gears,
// pinch the car from the sides and throw it forward.
//
// Motor: Mabuchi FA-130RA-18100 at 3 V (two AA cells). Datasheet values:
//   no-load 12,300 rpm (0.15 A), stall torque 3.53 mN·m (2.10 A).
//   Torque falls in a straight line with speed: T(w) = Ts·(1 − w/w0).
// Between cars the wheels run up to their no-load speed (minus gear friction). Most of the push
// comes from the energy stored in the spinning wheels, not from the motor during the few
// milliseconds of contact. That is why real boosters use heavy wheels.
//
// Model while the wheel grips the car (no slip at the end of contact):
//   the car and the wheel rims exchange momentum, and the motor keeps adding torque.
//   Contact lasts while the car crosses the contact patch (about one wheel radius long).
// Assumptions, stated rather than measured: the pinch is firm enough to reach no slip
// (rubber O-ring tyres), gear efficiency 0.8 per stage (typical spur gear figure),
// solid printed PLA discs (density 1.24 g/cm³, PLA datasheet value).

export const MOTOR = { name: 'Mabuchi FA-130RA-18100 at 3 V', rpm0: 12300, stallTorque: 3.53e-3, volts: 3, noLoadA: 0.15, stallA: 2.10 };
const PLA = 1240; // kg/m³

// Wheel inertia of a solid printed disc (kg·m²) and its mass.
export function wheelOf(diaMm, widthMm) {
  const r = diaMm / 2000, m = PLA * Math.PI * r * r * (widthMm / 1000);
  return { r, m, I: 0.5 * m * r * r };
}

// Car speed after one pass through the booster.
// vIn m/s, carMass kg, P = { wheelDia mm, wheelWidth mm, gear (motor turns per wheel turn), stages }.
export function boost(vIn, carMass, P = {}) {
  const { wheelDia = 30, wheelWidth = 8, gear = 3, stages = 1 } = P;
  const eff = 0.8 ** stages;
  const wh = wheelOf(wheelDia, wheelWidth);
  const w0 = (MOTOR.rpm0 * 2 * Math.PI / 60) / gear;   // wheel no-load speed, rad/s
  const Ts = MOTOR.stallTorque * gear * eff;            // stall torque at the wheel
  const vRim = w0 * wh.r;                               // fastest the car can ever leave
  if (vIn >= vRim) return { vOut: vIn, vRim, note: 'Car is already faster than the wheel rims: no push (it is slowed a little in real life).' };
  // Step through the contact: two wheels, each pushing with the force friction must carry to
  // keep car and rim together, plus motor torque. Integrate in small time steps.
  const contact = wh.r;                                  // mm-scale patch ≈ one radius of travel
  let v = vIn, w = w0, x = 0, t = 0;
  const dt = 1e-5;
  const Ieq = wh.I / (wh.r * wh.r);                      // wheel inertia seen at the rim, kg
  while (x < contact && t < 0.2) {
    const motorF = Math.max(0, Ts * (1 - w / w0)) / wh.r; // motor push at the rim, per wheel
    // Grip forces car and rims to one speed: share momentum toward a common speed quickly.
    const rim = w * wh.r;
    const slip = rim - v;
    // Impulse that equalises speeds in this step (2 wheels).
    const Fgrip = slip > 0 ? slip / (dt * (1 / carMass + 1 / (2 * Ieq))) : 0;
    v += (Fgrip / carMass) * dt;
    w += ((2 * motorF - Fgrip) / (2 * Ieq)) * dt / wh.r;
    x += v * dt; t += dt;
  }
  return { vOut: Math.min(v, vRim), vRim, wheel: wh, contactMs: t * 1000 };
}
