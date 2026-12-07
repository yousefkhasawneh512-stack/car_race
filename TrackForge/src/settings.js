// All sizes are millimetres. The track sizes are STARTING GUESSES — no official
// spec for the orange 1:64 track was found. Measure one of your own track pieces
// with calipers, type the numbers into the Track panel, then print the test
// coupon and check the fit before printing a whole layout.
export const DEFAULT_SETTINGS = {
  trackWidth: 40,      // outside width of the track strip
  floorThick: 1.6,     // thickness of the driving surface
  wallHeight: 4.0,     // side-rail height above the driving surface
  wallThick: 1.4,      // side-rail thickness

  // Joints. "holes" = slot that a real track connector clips into,
  // "tab" = built-in tongue with a peg that slides under real track,
  // "plain" = flat end.
  startEnd: 'holes',
  endEnd: 'tab',
  holeLen: 8,          // slot length along the track
  holeWidth: 5,        // slot width across the track
  holeFromEnd: 10,     // distance from the track end to the slot centre
  tabLen: 22,          // how far the tongue sticks out
  tabWidth: 24,
  tabThick: 1.2,
  clearance: 0.2,      // printing tolerance taken off the peg

  // Stand-alone 1:1 connector (copy of the clip that joins two real track ends)
  connLen: 36,         // connector length along the track
  connWidth: 24,       // connector width
  connThick: 1.6,      // plate thickness
  pegHeight: 1.6,      // how far each peg reaches up into the track slot
  snapLip: 0,          // extra width at the peg tip so it snaps in (0 = plain peg)

  // Your real pieces, measured (0 = not measured; then the app's own sizes are used)
  realStraight: 0,     // length of one real straight piece
  realCurveRadius: 0,  // radius to the centre of a real curve piece
  realCurveAngle: 0,   // how many degrees one real curve piece turns
  realLoopHeight: 0,   // outside height of a real loop

  // Printer
  bedX: 220, bedY: 220, bedZ: 250,
  plaDensity: 1.24,    // g/cm³, typical published value for PLA

  // Physics (rough estimates — tune them to match your real car)
  rollLoss: 0.03,      // rolling resistance coefficient on the floor
  wallLoss: 0.10,      // friction when the car rubs a side wall
  launchSpeed: 0,      // m/s at the start if you use a launcher instead of a hill
  carMass: 35,         // g — weigh your car on a kitchen scale
  carArea: 5,          // cm² seen from the front (width × height of the car)
  carCd: 0.4,          // drag coefficient (estimate for a small toy car)
  carHalfTrack: 13,    // mm, half the distance between the centres of the left and right wheels (ruler; estimate for a ~30 mm wide car)
  tipRatio: 1.75,      // sideways ÷ down force at which the car tips over a wall (estimate: half the car width ÷ height of its centre of mass)
  restitution: 0.3,    // bounce on landing (estimate) — measure it with the drop test below: √(bounce ÷ drop)
  wheelDia: 10,        // mm — measure one wheel of your car
  wheelMass: 1,        // g, all four wheels (estimate: four 10 mm plastic wheels); spinning them up takes energy
  jointStep: 0.1,      // mm step between two joined pieces (about half a 0.2 mm print layer; feel it with a fingernail)
  plaModulus: 3400,    // MPa stiffness of printed PLA (PolyLite PLA data sheet: 3427 MPa in X-Y) — use your filament's
  plaLossFactor: 0.02, // internal damping of PLA at room temperature (estimate; it only costs a tiny bit of speed)
  safetyMargin: 20,    // % extra start height on top of the lowest that works
};

export const SETTING_GROUPS = [
  { title: 'Track size (measure yours)', keys: [
    ['trackWidth', 'Track width', 'mm'], ['floorThick', 'Floor thickness', 'mm'],
    ['wallHeight', 'Side wall height', 'mm'], ['wallThick', 'Side wall thickness', 'mm']] },
  { title: 'Joints to real track', keys: [
    ['startEnd', 'Piece start', 'end'], ['endEnd', 'Piece end', 'end'],
    ['holeLen', 'Slot length', 'mm'], ['holeWidth', 'Slot width', 'mm'],
    ['holeFromEnd', 'Slot centre from end', 'mm'], ['tabLen', 'Tab length', 'mm'],
    ['tabWidth', 'Tab width', 'mm'], ['tabThick', 'Tab thickness', 'mm'],
    ['clearance', 'Fit clearance', 'mm']] },
  { title: '1:1 connector', keys: [
    ['connLen', 'Connector length', 'mm'], ['connWidth', 'Connector width', 'mm'],
    ['connThick', 'Plate thickness', 'mm'], ['pegHeight', 'Peg height', 'mm'], ['snapLip', 'Snap lip', 'mm']] },
  { title: 'My real pieces (1:1, 0 = not measured)', keys: [
    ['realStraight', 'Straight piece length', 'mm'], ['realCurveRadius', 'Curve radius (centre)', 'mm'],
    ['realCurveAngle', 'Curve piece angle', '°'], ['realLoopHeight', 'Loop height', 'mm']] },
  { title: 'Printer', keys: [
    ['bedX', 'Bed X', 'mm'], ['bedY', 'Bed Y', 'mm'], ['bedZ', 'Max height', 'mm'],
    ['plaDensity', 'Filament density', 'g/cm³'], ['plaModulus', 'Filament stiffness (data sheet)', 'MPa'],
    ['plaLossFactor', 'Filament damping', '']] },
  { title: 'Test-run physics (measure what you can)', keys: [
    ['rollLoss', 'Rolling loss (calibrate below)', ''], ['wallLoss', 'Wall rub loss', ''],
    ['launchSpeed', 'Launcher speed', 'm/s'], ['carMass', 'Car weight', 'g'], ['carArea', 'Car front area', 'cm²'],
    ['carCd', 'Car drag coefficient', ''], ['carHalfTrack', 'Half wheel track (left–right wheel centres ÷ 2)', 'mm'], ['tipRatio', 'Tip-over ratio (tilt test below)', ''], ['restitution', 'Landing bounce (drop test below)', ''],
    ['wheelDia', 'Wheel diameter', 'mm'], ['wheelMass', 'Weight of all 4 wheels', 'g'], ['jointStep', 'Step at each joint', 'mm'],
    ['safetyMargin', 'Start height margin', '%']] },
];
