# TrackForge

Describe a toy-car track in plain words and get a 3D model you can print, with
pieces that join real 1:64 orange track (the Hot Wheels® kind).

## Start it

Double-click **Start TrackForge.cmd**, or run:

```
node server.js
```

and open http://localhost:5178. It needs Node.js; `three` and the Anthropic SDK are
installed with `npm install` the first time.

## How to use it

1. **Describe the track**, e.g. *"start from a 50 cm tower, then a loop, a
   banked right turn radius 60 cm, a 10 cm jump and the finish"*. Words it knows: start /
   tower, straight, turn left/right, banked, hairpin, s-curve, ramp up/down,
   bump, loop, jump, spiral / corkscrew, finish. Counts work too ("two loops",
   "3 bumps"). Sizes can be mm, cm, m or inches; a plain number means cm.
2. **Edit the pieces** in the list — click a piece to change its numbers,
   reorder or delete it, or click it in the 3D view.
3. **Test run** — a toy car drives the track with gravity, rolling resistance,
   wall rubbing, air drag, the energy it takes to spin up the wheels, a small
   bump at every joint, and bounces when it lands a jump. It also works out how
   much the printed track bends under the car between its supports. It tells
   you if the car falls off a loop, runs out of speed, tips over in a curve,
   misses a jump, bounces out or lands too hard, whether the track sags too much,
   and whether parts of the track hit each other. Watch it at **1× (real
   speed)** or in slow motion (½×, ¼×, ⅒×), pause it, or step forward 1/100 s
   at a time; the time and speed show live in the corner. If you don't
   give the start height, it picks the lowest one that works, plus 20 %.
4. **Split to fit my printer** — cuts any piece that is too big for your bed
   into parts that join together (a jump becomes a kicker + a landing ramp).
5. **Download all pieces** — a zip of STL files in driving order, stands for
   raised track, spiral posts and a README with print notes.

## 🔧 Auto-fix and 🎲 How sure is it? (built in, no AI key)

**Auto-fix** takes your track and tries about 500 versions of its numbers: start
height, curve radius and banking, loop size, bump height, kicker angle and
length, and landing length. It never changes your pieces, their order, or the
direction and angle of your turns. Every version gets the full test run
(including flex, joints, wheels and bounces) and the collision check. It keeps
the one that passes with a sensible safety margin and changes the least. You
see the progress, the problems before, the list of changes, and the result.
If no change of sizes helps, it says so: the track then needs different pieces.
It runs in your browser in a few seconds, on the website too.

**How sure is it?** runs the track 100 times with the values nobody knows
exactly (rolling loss, wall rub, car weight, air drag, landing bounce, the step
at the joints from print tolerance, tip-over ratio, wheel weight) changed a
little each time. It reports something like "finishes in 96 of 100 runs" and
the most common reason a run failed. Auto-fix also uses this, so it prefers
designs that keep working when the real car differs a bit.

## AI designer

Pick what you want in the **AI designer** box:

- **Custom track**: describe your own idea ("a fast desk track with two loops
  and a jump that fits in 1.5 m × 60 cm").
- **Based on something real**: a race circuit, a road, a roller coaster or a
  place. It keeps the order and direction of the corners at a size that fits,
  and says what it simplified. It won't copy a store-bought toy set; it makes an
  original track with similar features instead.
- **One special track piece**: it builds the piece and proves it works between
  a start hill and a finish.

The AI (Claude) designs the track, then test-runs it with the same physics as
the ▶ Test run button. It reads every problem, fixes the design and tests again.
It only hands it over once a test run passes, or it tells you plainly what
could not be fixed. Each test shows up in the list as it happens.

Choose which AI designs it:

- **Claude** (best results): needs an Anthropic API key (console.anthropic.com).
  Paste it under **AI designer → API key**.
- **Local AI on this computer** (free, no key): needs
  [Ollama](https://ollama.com) and a model that can use tools, for example
  `ollama pull qwen2.5:7b` (about 4.7 GB of disk). Local models are usually less
  clever than Claude, but their designs go through exactly the same physics
  checks. If one gets stuck, run 🔧 Auto-fix on its last version.

For Claude, the key is saved only on this computer in
`anthropic_key.txt` and is never sent to the browser. Each design uses some API
credit.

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

- Rolling loss depends on your car. To match it, use **Settings → Calibrate
  with my car**: prop a straight piece up H mm, let the car roll down, measure
  how far it rolls on the flat (D), and enter the numbers. The rolling loss is
  then worked out from your car. Wall rub and drag are still estimates.
- **Drop test** (Settings): drop your car from H mm onto a printed piece and see
  how high it bounces (B). The landing bounce is set to √(B ÷ H).
- Measure and enter your car's wheel diameter and the step you feel at a joint.
  Filament stiffness comes from your filament's data sheet (default: PolyLite
  PLA, about 3,400 MPa). Track sag uses a beam resting on two supports and the
  usual engineering limit of 1/250 of the gap; the speed lost to the plastic
  bending is tiny and is shown in the AI's test report.
- No simulator includes every law of physics. These are the effects that matter
  for a toy car on plastic track.
- Loops and the steep top of the start hill print standing up and need slicer
  supports. Typical settings: PLA, 0.2 mm layers, 15 % infill.
- Not affiliated with Mattel. Hot Wheels® is a trademark of Mattel.

## Files

- `src/parser.js` — words → pieces
- `src/geometry.js` — piece shapes, joints, splitting, stands
- `src/physics.js` — test-run simulation and automatic start height
- `src/analyze.js` — full check of a track: test run, collisions, near-misses
- `src/ai.js` — Claude designer (runs in `server.js`, never in the browser)
- `src/localai.js` — local designer through Ollama (also in `server.js`)
- `src/optimize.js` — Auto-fix and the robustness check (in the browser)
- `src/export.js` — STL and zip writers
- `src/main.js` — 3D view and UI (three.js)
