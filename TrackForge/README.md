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

## 🎯 Goal tracks: a speed, a drag race, or a number of overtakes

Type a goal into "Describe your track" and press Build track:

- **"reach 10 km/h"** (or "top speed 3 m/s"): TrackForge finds the start-hill
  height that gives exactly that top speed with the full physics. Speeds are the
  toy car's **real** speed: 10 km/h is 2.78 m/s, from a drop of about 43 cm. Next
  to it you see the "full-size look", 64 times faster because the car is 1:64
  (10 km/h for the toy looks like 640 km/h for a real car). Other pieces in the
  description stay: "a loop then a bump, top speed 12 km/h" keeps the loop and bump.
- **"a drag race where cars reach 10 km/h"**: two identical lanes side by side.
  With identical cars it is a dead heat, and the app says so; your real cars decide it.
- **"a race with 3 overtakes"**: two lanes side by side, 25 mm apart, from the same
  start height. A bump slows a car for a moment, so the car in front gets the next
  bump and the lead swaps each time. The pieces come already cut to fit your printer,
  because every joint costs a little speed: the race you see is the race you print. The race is simulated with both cars and a
  pass only counts once the new leader is 1 cm ahead. Long, gentle bumps and a slow
  start work best (a fast car flies off a short tall bump). Up to about 13
  overtakes fit; if you ask for more, it builds as many as it can and tells you.

**Two different cars:** in Settings → "Car B" enter your second car's weight, front
area, drag, rolling loss, wheels and bounce (empty boxes = same as car A). Races,
overtakes and drag races then use both cars as they really are: a heavier or
lower-friction car gains ground by itself, and the builder uses that.

The result is a normal track you can change. With two lanes, the **Lane 1 / Lane 2**
buttons pick which lane you edit, and the race and the goal are checked again after
every change. The download has both lanes (`lane1_…`, `lane2_…`). Auto-fix is
switched off for races, because changing one lane changes who wins. The AI designer
understands the same goals: test_track checks them, and a design that misses the
goal is refused.

## Taller walls for spirals and tight curves

Curves and spirals have a **Wall height** setting (0 = the normal wall). A car in a
fast, tight turn tips over about its outer wheels. A normal 4 mm wall does not stop
that, because the wheel (5 mm radius) can climb it. A wall taller than the wheel
radius stops the wheel, and the car can only roll over the wall's top edge, which
needs much more force: the limit becomes half wheel track ÷ (centre-of-mass height −
wall height). A wall as tall as the car's centre of mass holds the car in, and the
side push then only rubs on the wall (that costs a little speed, as wall rub). With
the default car, 6 mm lets a 15 cm spiral after a loop work, and 8 mm holds the car
in completely. 🔧 Auto-fix raises walls by itself when that is the smallest fix.

To make it match your car, measure the **half wheel track** (distance between the
centres of the left and right wheels ÷ 2) with a ruler, and do the **tilt test** in
Settings: tilt a board with the car standing sideways on it until it tips. The app
works out your car's centre-of-mass height from the two numbers.

## ⚡ Booster (battery-powered)

A **Booster** piece throws the car forward with two spinning wheels, like the
motorised boosters on toy race sets. Add it from **Add piece**, or write
"booster" in the description ("start hill, a big booster, climb 200 mm up").
A track can even start with a booster instead of a hill.

- **Physics:** each wheel is turned by an FA-130 type 3 V toy motor through
  gears (values from the Mabuchi FA-130RA-18100 datasheet: 12,300 rpm with no
  load, 3.53 mN·m stalled). Most of the push comes from the weight of the
  spinning wheels, so bigger, thicker wheels push harder; a higher gear ratio
  means slower wheels. The test run says how fast the booster throws the car.
- **Printing:** the Booster track piece has its own housing with the motor
  pockets and axle posts. It sits about 13 mm deeper than plain track, so the
  rest of the track is lifted onto stands to match. **Download booster kit**
  gives the gears and wheels to print plus the shopping list and wiring
  (motors, 2 × AA battery holder with switch, O-ring tyres, 3 mm axles). The
  main download includes the kit too when your track has a booster.
- **Not tested on a real print yet:** the gear fit (1 mm teeth), and how hard
  the tyres grip (the physics assumes they don't slip). Print one booster and
  compare its speed with the test run.

## 💬 Chat with the AI designer

The AI designer is a chat. Describe a track, then keep talking: "make the loop
bigger", "add a jump", "why did it fail?", "how fast is it?". Questions get an
answer in words, using the real test-run numbers of the track on screen.
Changes and new tracks are test-run with the full physics before you see them,
exactly as before. Enter sends, Shift+Enter starts a new line.

There is one chat. Only the last 12 messages are kept (in your browser), so it
stays small; **New chat** forgets it.

- **In the app on your computer:** the free local AI (Ollama, `qwen2.5:7b`)
  or, if you add a key, Claude.
- **On the website:** a small free AI (Qwen2.5 1.5B) runs inside your own
  browser with [WebLLM](https://github.com/mlc-ai/web-llm). No server, no key.
  It needs WebGPU (recent Chrome or Edge on a computer) and a one-time
  download of 0.87 GB that your browser keeps; the page asks before
  downloading. It is much smaller than the app's AI, so it needs more tries;
  without WebGPU the page says so, and 🔧 Auto-fix still repairs tracks.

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
  The local AI learns as it goes: every design of its own that passes the full
  physics test is saved in `learned_designs.json` (this computer only), and the
  most similar ones are shown to it as worked examples next time. This teaches by
  example; it does not retrain the model itself.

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
- `src/goals.js` — goals: speed targets, two-lane races and overtake counting
- `src/booster.js` — booster physics (motor datasheet values, spinning-wheel push)
- `src/boosterparts.js` — booster gears, wheels, housing layout and kit README
- `src/learned.js` — the local AI's saved lessons (`learned_designs.json`, this computer only; the best design of each kind, at most 30)
- `src/aicore.js` — the AI designer's shared rules and checks (desktop and website)
- `src/webai.js` — the website's in-browser AI (WebLLM)
- `src/export.js` — STL and zip writers
- `src/main.js` — 3D view and UI (three.js)
