# TrackForge

Describe a toy-car track in plain words and get a 3D model you can print, with
pieces that join real 1:64 orange track (the Hot Wheels® kind).

## Start it

Double-click **Start TrackForge.cmd**, or run:

```
node server.js
```

and open http://localhost:5178. It needs Node.js; `three` is installed with
`npm install` the first time.

## How to use it

1. **Describe the track**, e.g. *"start from a 60 cm tower, then a loop, a
   banked right turn, a 10 cm jump and the finish"*. Words it knows: start /
   tower, straight, turn left/right, banked, hairpin, s-curve, ramp up/down,
   bump, loop, jump, spiral / corkscrew, finish. Counts work too ("two loops",
   "3 bumps"). Sizes can be mm, cm, m or inches; a plain number means cm.
2. **Edit the pieces** in the list — click a piece to change its numbers,
   reorder or delete it, or click it in the 3D view.
3. **Test run** — a toy car drives the track using real gravity. It tells you if
   the car falls off a loop, runs out of speed or misses a jump. If you don't
   give the start height, it picks the lowest one that works, plus 20 %.
4. **Split to fit my printer** — cuts any piece that is too big for your bed
   into parts that join together (a jump becomes a kicker + a landing ramp).
5. **Download all pieces** — a zip of STL files in driving order, stands for
   raised track, spiral posts and a README with print notes.

## Fitting real track — measure first

No official measurements of the orange track were found, so the sizes in the
Settings panel are **starting guesses**. Measure a real piece with calipers
(width, floor thickness, wall height, and the connector slot), enter the
numbers, print the 6 cm **fit-test coupon**, and adjust until it clicks onto
your track. Each piece starts with a slot (for a real track connector) and ends
with a tab that slides under the next piece; both can be changed in Settings.

## Add-on stunt ramp

Say "stunt ramp" (or add one from the piece list). It's a kicker with its own
ribbed base that clips onto the end of any track. The car flies off it and lands
on the next piece. "Download add-on stunt ramp" gives you the ramp by itself.

Pieces too big for your printer are cut into parts automatically when you
download. Each part is its own STL file, and the parts clip together.

## 1:1 copies of your own track

Open **Measure my track (1:1)** for a diagram of what to measure. Enter your
real piece sizes under **My real pieces**: straight length, curve radius and
angle, and loop height. Then any straight, curve or loop you describe without a
size is built at exactly that size, and "a right turn" means one of your real
curve pieces. **Download 1:1 connectors** makes copies of the clip that joins
two track ends. They work for real↔real, real↔printed and printed↔printed joints.
The app can't copy a named Hot Wheels set from its name. It only knows the
sizes you measure.

## Good to know

- Physics losses (rolling, wall rub) are estimates. If your real car stops
  sooner than the test run says, raise them in Settings.
- Loops and the steep top of the start hill print standing up and need slicer
  supports. Typical settings: PLA, 0.2 mm layers, 15 % infill.
- Not affiliated with Mattel. Hot Wheels® is a trademark of Mattel.

## Files

- `src/parser.js` — words → pieces
- `src/geometry.js` — piece shapes, joints, splitting, stands
- `src/physics.js` — test-run simulation and automatic start height
- `src/export.js` — STL and zip writers
- `src/main.js` — 3D view and UI (three.js)
