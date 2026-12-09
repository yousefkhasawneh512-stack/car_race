// Turns a plain-English description into a list of track pieces.
// Example: "start from a 50 cm hill, then a loop, a banked right turn, a jump and a spiral down"
const NUMW = { a: 1, an: 1, one: 1, single: 1, two: 2, double: 2, twice: 2, three: 3, triple: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const UNITS = [
  [/^(mm|millimet(er|re)s?)$/, 1], [/^(cm|centimet(er|re)s?)$/, 10], [/^(m|met(er|re)s?)$/, 1000],
  [/^(in|inch|inches|")$/, 25.4], [/^(ft|foot|feet)$/, 304.8],
];
const NUM_RE = /(\d+(?:\.\d+)?)\s*(mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|met(?:er|re)s?|m\b|inch(?:es)?|in\b|"|ft\b|feet|foot|°|deg(?:rees?)?\b)?/g;
const ROLE_WORDS = {
  radius: 'radius', diameter: 'diameter', tall: 'height', high: 'height', height: 'height', drop: 'height',
  gap: 'gap', long: 'length', length: 'length', wide: 'radius', rise: 'height', up: 'height', down: 'height',
};
const NOUNS = '(loops?|turns?|curves?|bends?|corners?|jumps?|spirals?|corkscrews?|helix(?:es)?|bumps?|humps?|hills?|straights?|hairpins?|u-turns?|ramps?)';
const ADJ = '(?:(?:big|small|tight|wide|banked|sharp|gentle|long|short|huge|giant|mini|little|steep|high|tall|left|right|hard|massive|tiny|fast|crazy|double|triple)\\s+)*';

function measurements(cl) {
  const out = [];
  let m;
  NUM_RE.lastIndex = 0;
  while ((m = NUM_RE.exec(cl))) {
    const val = parseFloat(m[1]), u = m[2] || '';
    let kind = 'bare', mm = val * 10; // a bare number for a size means centimetres
    if (/^(°|deg)/.test(u)) kind = 'ang';
    else if (u) { kind = 'len'; mm = val * UNITS.find(([re]) => re.test(u))[1]; }
    // which word is it describing?
    let role = null, best = 30;
    for (const [w, r] of Object.entries(ROLE_WORDS)) {
      const re = new RegExp(`\\b${w}\\b`, 'g'); let k;
      while ((k = re.exec(cl))) {
        const dist = k.index > m.index ? k.index - (m.index + m[0].length) : m.index - (k.index + w.length);
        if (dist >= 0 && dist < best) { best = dist; role = r; }
      }
    }
    out.push({ val, mm, kind, role, idx: m.index, end: m.index + m[0].length });
  }
  return out;
}

function countOf(cl, ms) {
  let m = cl.match(new RegExp(`\\b(\\d+|${Object.keys(NUMW).join('|')})\\s+${ADJ}${NOUNS}\\b`));
  let n = 1;
  if (m) {
    n = NUMW[m[1]] ?? parseInt(m[1], 10);
    if (/^\d+$/.test(m[1])) { const at = cl.indexOf(m[0]); const i = ms.findIndex((x) => x.idx === at && x.kind === 'bare'); if (i >= 0) ms.splice(i, 1); }
  }
  const t = cl.match(/\b(?:x\s*(\d+)|(\d+)\s*(?:x|times)\b)/);
  if (t) { n = parseInt(t[1] || t[2], 10); const i = ms.findIndex((x) => x.val === n && x.kind === 'bare'); if (i >= 0) ms.splice(i, 1); }
  if (/\btwice\b/.test(cl)) n = 2;
  if (/\btwo times\b|\bdouble\b/.test(cl) && n === 1) n = 2;
  if (/\btriple\b|\bthree times\b/.test(cl) && n === 1) n = 3;
  return Math.max(1, Math.min(n, 20));
}

const pick = (ms, roles, kinds = ['len', 'bare']) => {
  const r = ms.find((x) => roles.includes(x.role) && kinds.includes(x.kind));
  return r || null;
};
const firstLen = (ms) => ms.find((x) => x.kind === 'len' || x.kind === 'bare') || null;

function sideOf(cl, fallback) { return /\bright\b/.test(cl) ? 'right' : /\bleft\b/.test(cl) ? 'left' : fallback; }

export function parseDescription(text) {
  const pieces = [], notes = [];
  const src = text.toLowerCase().replace(/[“”″]/g, '"').replace(/[’‘]/g, "'");
  const clauses = src
    .split(/(?<!\d)\.(?!\d)|[,;!?\n]+|\bthen\b|\bafter that\b|\bfollowed by\b|\bnext\b|\band\b|\bwith\b|\binto\b/)
    .map((s) => (s || '').trim()).filter(Boolean);
  let lastTurn = 'right';

  for (const cl of clauses) {
    const ms = measurements(cl);
    const n = countOf(cl, ms);
    const big = /\b(big|huge|giant|massive|tall|high|crazy)\b/.test(cl), small = /\b(small|mini|little|tiny|short)\b/.test(cl);
    const add = (type, params, times = n) => { for (let i = 0; i < times; i++) pieces.push({ type, params: { ...params } }); };

    if (/\b(connectors?|joiners?|clips?|recreate|replica|copy|1:1|1 to 1|one to one|real size|actual size)\b/.test(cl) &&
        !/\b(loops?|turns?|curves?|jumps?|spirals?|straights?|ramps?|bumps?)\b/.test(cl)) {
      notes.push(`“${cl}”: for 1:1 copies, measure your own pieces and enter them under “My real pieces” in Settings. Straights, curves and loops then come out the same size as yours. The 1:1 connector is under “Print it”.`);
    } else if (/\b(start|starting|launch(?:ing)? (?:tower|hill)|top|tower|begin)\b/.test(cl) && !/\bjump\b/.test(cl)) {
      const h = pick(ms, ['height']) || firstLen(ms);
      add('start', h ? { auto: false, height: Math.round(h.mm) } : { auto: true }, 1);
    } else if (/\b(finish|end|goal|stop|finish line)\b/.test(cl)) {
      add('finish', {}, 1);
    } else if (/\bloop/.test(cl)) {
      const r = pick(ms, ['radius']), dmt = pick(ms, ['diameter', 'height']) || (!r && firstLen(ms));
      add('loop', { radius: r ? r.mm : dmt ? dmt.mm / 2 : big ? 150 : small ? 80 : undefined });
    } else if (/\b(spiral|corkscrew|helix|helter|twist)/.test(cl)) {
      const turns = (cl.match(/(\d+(?:\.\d+)?)\s*(?:turns?|rounds?|times)/) || [])[1];
      const h = pick(ms, ['height']), r = pick(ms, ['radius']);
      const up = /\bup\b|\bclimb|\brising/.test(cl);
      const T = turns ? parseFloat(turns) : n > 1 ? n : 1;
      add('spiral', { dir: sideOf(cl, 'left'), turns: T, radius: r ? r.mm : big ? 200 : 150, rise: (h ? h.mm : 90 * T) * (up ? 1 : -1) }, 1);
    } else if (/\b(boosters?|boost|motori[sz]ed|motors?|powered|launchers? wheels?)\b/.test(cl)) {
      const d = pick(ms, ['diameter', 'wheel']);
      add('booster', { ...(d ? { wheelDia: Math.min(60, Math.max(20, d.mm)) } : {}), ...(big ? { wheelDia: 50, wheelWidth: 14 } : small ? { wheelDia: 30, wheelWidth: 8 } : {}) });
    } else if (/\b(stunt ramps?|kickers?|launch ramps?|add-?on ramps?|clip-?on ramps?|jump ramps?|ramp jumps?)\b/.test(cl)) {
      const g = pick(ms, ['gap', 'length']) || firstLen(ms), a = ms.find((x) => x.kind === 'ang');
      add('kicker', { ...(g ? { gap: g.mm } : {}), ...(a ? { angle: a.val } : {}), ...(big ? { angle: 22, length: 200 } : {}) });
    } else if (/\b(jumps?|gaps?|leaps?|fly)\b/.test(cl)) {
      const g = pick(ms, ['gap', 'length']) || firstLen(ms), a = ms.find((x) => x.kind === 'ang');
      add('jump', { gap: g ? g.mm : big ? 150 : small ? 50 : 80, ...(a ? { angle: a.val } : {}) });
    } else if (/\b(hairpins?|u-turns?|u turns?|180)\b/.test(cl)) {
      const side = sideOf(cl, lastTurn === 'right' ? 'left' : 'right'); lastTurn = side;
      add('curve', { dir: side, angle: 180, radius: 130, bank: /\bbank/.test(cl) ? 20 : 0 });
    } else if (/\b(s-curve|s curve|s-bend|s bend|chicane|zigzag|zig-zag|wiggle|snake)\b/.test(cl)) {
      for (let i = 0; i < n; i++) { add('curve', { dir: 'left', angle: 60, radius: 220 }, 1); add('curve', { dir: 'right', angle: 60, radius: 220 }, 1); }
    } else if (/\b(turns?|curves?|bends?|corners?|banked)\b/.test(cl)) {
      const a = ms.find((x) => x.kind === 'ang') || ms.find((x) => x.kind === 'bare' && x.val >= 15 && x.val <= 360 && !x.role);
      const r = pick(ms, ['radius'], ['len', 'bare']);
      const side = sideOf(cl, lastTurn === 'right' ? 'left' : 'right'); lastTurn = side;
      const bankM = cl.match(/bank(?:ed)?\s*(?:at|by)?\s*(\d+)/);
      const tight = /\b(tight|sharp|hard)\b/.test(cl), wide = /\b(wide|gentle|sweeping|big|long)\b/.test(cl);
      add('curve', {
        dir: side, angle: a ? a.val : undefined,
        radius: r && r !== a ? r.mm : tight ? 130 : wide ? 320 : undefined,
        bank: bankM ? +bankM[1] : /\bbank/.test(cl) ? 25 : 0,
      });
    } else if (/\b(ramps?|climb|uphill|downhill|descent|drop|dive|slope|incline|decline|down|up)\b/.test(cl)) {
      const h = pick(ms, ['height']) || firstLen(ms);
      const down = /\b(down|downhill|descent|drop|dive|decline)\b/.test(cl);
      const rise = (h ? h.mm : big ? 150 : 80) * (down ? -1 : 1);
      const L = pick(ms, ['length']);
      add('ramp', { rise: Math.round(rise), length: L && L !== h ? L.mm : Math.max(200, Math.abs(rise) * 3) });
    } else if (/\b(bumps?|humps?|hills?|crest|waves?|bumpy)\b/.test(cl)) {
      const h = pick(ms, ['height']) || firstLen(ms);
      add('hump', { height: h ? h.mm : big ? 50 : 25 });
    } else if (/\b(straights?|track|run|stretch|section|piece|road|drag|speed)\b/.test(cl)) {
      const L = pick(ms, ['length']) || firstLen(ms);
      add('straight', { length: L ? L.mm : /\blong\b/.test(cl) ? 500 : small ? 150 : undefined });
    } else {
      notes.push(`Skipped “${cl}” — try words like loop, turn, jump, ramp, spiral, bump, straight.`);
    }
  }
  return { pieces, notes };
}

// Make sure the layout starts with a hill and ends with a finish.
export function completeTrack(pieces, notes = []) {
  const out = [...pieces];
  if (!out.length || out[0].type !== 'start') {
    out.unshift({ type: 'start', params: { auto: true } });
    notes.push('Added a start hill at the beginning (its height is picked automatically so the car makes it to the end).');
  }
  if (out[out.length - 1].type !== 'finish') { out.push({ type: 'finish', params: {} }); notes.push('Added a finish gate at the end.'); }
  return out;
}
