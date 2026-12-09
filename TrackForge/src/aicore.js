// Shared parts of the AI designer: the instructions, piece checks, test-report format and chat
// prompt. Pure JavaScript, so the desktop server (Claude, Ollama) and the website's in-browser
// model use exactly the same rules.
import { PIECES } from './geometry.js';
import { goalText } from './goals.js';

function catalog() {
  return Object.entries(PIECES).map(([type, def]) => {
    const ps = def.params.map((p) => p.kind === 'num'
      ? `${p.key} (${p.unit || 'number'}, ${p.min}…${p.max}, default ${p.def})`
      : p.kind === 'dir' ? `${p.key} ("left" | "right", default "${p.def}")` : `${p.key} (true/false, default ${p.def})`);
    return `- ${type} — ${def.label}: ${ps.join('; ')}`;
  }).join('\n');
}

export const SYSTEM = `You design gravity-powered tracks for 1:64 die-cast toy cars in TrackForge. The pieces you choose are 3D-printed and clip onto real orange toy-car track.

How a track works:
- A track is an ordered list of pieces; each starts where the previous one ends. Units are millimetres and degrees.
- The car has no motor. The first piece should be "start" (a hill) unless the user has a launcher. With {"auto": true} the app picks the lowest start height that works plus a safety margin; give a height and auto false only when the user asked for one.
- End with "finish" (it has a stop wall).
- "jump" = kicker + gap + landing in one piece. "kicker" = stunt ramp: the car flies off and lands on the NEXT piece, so put a straight (or more) after it.
- "booster" = two battery-powered spinning wheels that throw the car forward (two toy motors on AA batteries, bought, not printed). Heavier wheels (bigger wheelDia, wheelWidth) push harder; a higher gear ratio means slower wheels. Use one only when the user asks for a booster or motor, or when a track that must climb cannot do it on gravity alone. A track can start with a booster instead of a hill.
- "loop" side-steps by one track width so the exit passes beside the entry.
- "spiral" turns are stacked: the height change per turn must leave room for the car (about 40 mm + floor + walls), so keep |rise| / turns ≥ 70.
- "curve" dir left/right, angle and radius; "bank" tilts it so the car can corner faster without tipping over the 4 mm side wall.
- "curve" and "spiral" also take "wall" (mm, 0 = normal): taller side walls. A wall taller than the wheel radius stops the wheel climbing it, and one as tall as the car's centre of mass holds the car in tight, fast turns (the side push then rubs on the wall and costs a little speed). Taller walls need more room under any track above them.
- Parts that are too big for the printer are cut automatically when printing; you do not need to split them.

Piece catalogue (type: params):
${catalog()}

Your method:
1. Read the request and plan a layout.
2. Call test_track with the full piece list. It builds the track, test-runs the car with real physics (gravity, rolling resistance, wall rubbing, air drag, the energy to spin up the wheels, a small loss at every joint between pieces, loops, tip-over in curves, jump flights with bounces on landing) and checks for parts of the track hitting each other and for track that sags too much between its supports.
3. Read every problem and the speeds, change the design to fix them, and test again. Typical fixes: bank or widen curves where the car tips; more start height (or auto) where it runs out of speed; smaller loops or more speed for loops; flatter kickers or longer landings for jumps (a bounce higher than the side wall can throw the car out); move or reroute pieces that collide; track that sags is usually raised track passing over other track where no stand fits, so reroute it or shorten that stretch. Every joint costs a little speed, so fewer, longer pieces are slightly faster. "notes" in the report are information, not problems.
4. Keep going until test_track reports ok with no problems, then call submit_design with that exact piece list. If something the user insisted on cannot work, get as close as you can and say so honestly in submit_design.
Keep what the user asked for; do not silently drop features. Prefer designs that fit the space the user mentions.

Chat: the message may include the conversation so far and the track on screen.
- If the user asks a question ("why did it fail?", "how fast is it?"), answer in a few plain sentences WITHOUT calling any tool.
- If the user asks for a change ("make the loop bigger", "add a jump"), change the track on screen (keep everything else), then test_track and submit_design as usual.
- If the user asks for a new track, design one from scratch.

Modes:
- "custom": a new track from the user's description.
- "real": a track based on something real the user names, such as a race circuit, a road, a roller coaster or a place. Reproduce its character and the order and direction of its corners at a size that fits, and say what you simplified. Do not copy the design of a commercial toy track set (for example a branded store-bought set); if asked for one, design an original track with similar features instead and say so.
- "piece": the user wants one special track piece. Build it from the available piece types (a combination is fine), and test it between a start hill and a finish so its behaviour is proven. In submit_design, set focus to the index of the main piece.

Goals: if the request has a goal, the message says "Goal" and test_track checks it; a design is only ok once the goal is met.
- Speeds are the toy car's REAL speed (10 km/h = 2.78 m/s). Next to it, mention the "full-size look" (64 times faster, because the car is 1:64). The top speed mostly comes from the height of the drop: about v = √(2gh) less losses.
- Races, overtakes and drag races need two lanes: give the second lane as "lane2" (a piece list, the first lane is "pieces"). The lanes are built side by side, 25 mm apart, so keep both straight (no curves), the same length, and both starting from the same fixed start height (auto false). The car on lane2 is car B (its own weight, drag and rolling loss if the message gives them; otherwise the same as car A). Identical cars on identical lanes give a dead heat; a different car B gains or loses ground by itself, so use that too. An overtake is counted when the other car gets 10 mm or more ahead. A bump ("hump") slows a car for a moment, and long gentle bumps work best (a fast car flies off a short tall bump); put a bump in one lane and a straight of the SAME length in the other, alternating lanes, so the lead swaps each time. Slower cars (lower start) need smaller bumps.

Write short, plain sentences for the user (they may be young): what you built, what the test runs found and fixed, and anything they should know.`;

export function settingsNote(S) {
  const real = [];
  if (S.realStraight > 0) real.push(`a real straight piece is ${S.realStraight} mm long`);
  if (S.realCurveRadius > 0) real.push(`a real curve has a ${S.realCurveRadius} mm radius`);
  if (S.realCurveAngle > 0) real.push(`one real curve piece turns ${S.realCurveAngle}°`);
  if (S.realLoopHeight > 0) real.push(`a real loop is ${S.realLoopHeight} mm tall`);
  return `Track width ${S.trackWidth} mm, wall height ${S.wallHeight} mm. Printer bed ${S.bedX} × ${S.bedY} mm. Car ${S.carMass} g.` +
    (real.length ? ` The user's real track pieces: ${real.join(', ')}. Use those sizes when the user asks for real-size (1:1) pieces.` : '') +
    (S.launchSpeed > 0 ? ` The user has a launcher giving ${S.launchSpeed} m/s.` : '');
}

export const pieceSchema = {
  type: 'array', minItems: 1, maxItems: 80,
  items: {
    type: 'object', additionalProperties: false, required: ['type'],
    properties: { type: { type: 'string', enum: Object.keys(PIECES) }, params: { type: 'object' } },
  },
};

// Tool inputs stream in as they are written, so check them before use.
export function invalidPieces(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 80) return 'pieces must be a list of 1 to 80 pieces';
  for (const [i, p] of list.entries()) {
    if (!p || typeof p !== 'object' || !PIECES[p.type]) return `piece ${i} has an unknown type; allowed: ${Object.keys(PIECES).join(', ')}`;
    if (p.params !== undefined && (typeof p.params !== 'object' || Array.isArray(p.params))) return `piece ${i}: params must be an object`;
  }
  return null;
}

export function cleanPieces(list) {
  return list.map((p) => {
    const def = PIECES[p.type], params = {};
    for (const spec of def.params) {
      const v = p.params?.[spec.key];
      if (v === undefined) continue;
      if (spec.kind === 'num') { const n = Number(v); if (Number.isFinite(n)) params[spec.key] = Math.min(spec.max, Math.max(spec.min, n)); }
      else if (spec.kind === 'dir') params[spec.key] = v === 'right' ? 'right' : 'left';
      else params[spec.key] = !!v;
    }
    return { type: p.type, params };
  });
}

export function userMessage(mode, S, prompt, goal, carB) {
  const b = Object.entries(carB || {}).map(([k, v]) => `${k} ${v}`).join(', ');
  return `Mode: ${mode}\nSettings: ${settingsNote(S)}\n${b ? `Car B (races on lane2; other values as car A): ${b}\n` : ''}${goal ? `Goal (test_track checks it): ${goalText(goal)}\n` : ''}\nRequest: ${prompt}`;
}

export function shortReport(r) {
  const { resolvedPieces, ...rest } = r;
  return JSON.stringify({ ...rest, startHeightUsed: r.autoStartHeight });
}

// Chat: the short rolling conversation and the track on screen go in front of the new message,
// so "make the loop bigger" or "why did it fail?" refer to what the user is looking at.
export const CHAT_KEEP = 12;
export function chatPrompt(prompt, chat, current) {
  const turns = (Array.isArray(chat) ? chat : []).slice(-CHAT_KEEP)
    .map((m) => `${m.role === 'assistant' ? 'AI' : 'User'}: ${String(m.text || '').slice(0, 600)}`).join('\n');
  const track = Array.isArray(current) && current.length ? `\n\nTrack on screen now (change this one unless the user asks for a new track):\n${JSON.stringify(current).slice(0, 6000)}` : '';
  return `${turns ? `Conversation so far:\n${turns}\n\n` : ''}New message from the user: ${prompt}${track}`;
}
