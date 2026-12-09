// Optional local AI designer through Ollama (https://ollama.com): runs fully on this computer,
// no API key. Only used if the user has installed Ollama and a model that can call tools.
// Same tools and the same full physics checks as the Claude designer; usually lower quality.
import { SYSTEM, pieceSchema, invalidPieces, cleanPieces, shortReport, userMessage, chatPrompt } from './ai.js';
import { parseGoal } from './goals.js';
import { analyzeTrack } from './analyze.js';
import { DEFAULT_SETTINGS } from './settings.js';
import { remember, examplesFor, examplesText } from './learned.js';

const HOST = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '').replace(/^(?!https?:\/\/)/, 'http://');

// Is Ollama running, and which models does it have?
// Start Ollama in the background if it is installed but not running, so the local AI needs no setup.
let startTried = false;
export async function ensureOllama() {
  if ((await ollamaStatus()).running || startTried) return;
  startTried = true;
  const { spawn } = await import('node:child_process');
  const fs = await import('node:fs');
  const exe = [process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Programs\\Ollama\\ollama.exe`, 'ollama'].find((p) => p === 'ollama' || fs.existsSync(p));
  try {
    const child = spawn(exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {}); child.unref();
  } catch { /* not installed: the page explains how to get it */ }
}

export async function ollamaStatus() {
  try {
    const r = await fetch(`${HOST}/api/tags`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return { running: false, models: [] };
    const { models = [] } = await r.json();
    return { running: true, models: models.map((m) => m.name) };
  } catch { return { running: false, models: [] }; }
}

const tools = [
  { type: 'function', function: { name: 'test_track', description: 'Build the track and test-run the car with real physics. Piece numbers in problems count from 1. Returns ok, problems and test-run numbers.',
    parameters: { type: 'object', required: ['pieces'], properties: { pieces: pieceSchema, lane2: pieceSchema, note: { type: 'string', description: 'What you changed in this version.' } } } } },
  { type: 'function', function: { name: 'submit_design', description: 'Hand the final design to the user. It is tested again and refused if it still has problems, unless known_issues explains why they cannot be fixed.',
    parameters: { type: 'object', required: ['title', 'pieces', 'summary'], properties: { title: { type: 'string' }, pieces: pieceSchema, lane2: pieceSchema, summary: { type: 'string' }, known_issues: { type: 'string' }, focus: { type: 'integer' } } } } },
];

export async function designTrackLocal({ mode, prompt, settings, carB, model, chat, current, signal }, emit) {
  const S = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const st = await ollamaStatus();
  if (!st.running) { emit({ type: 'error', text: 'The local AI needs Ollama running on this computer (ollama.com). It is not running.' }); return; }
  const use = model && st.models.includes(model) ? model : st.models[0];
  if (!use) { emit({ type: 'error', text: 'Ollama has no model yet. Install one that can use tools, for example: ollama pull qwen2.5:7b (about 4.7 GB).' }); return; }
  emit({ type: 'say', text: `Using the local model ${use}.` });
  const goal = parseGoal(prompt);
  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: userMessage(mode, S, chatPrompt(prompt, chat, current), goal, carB) + factsAbout(prompt, current, S, carB) + examplesText(examplesFor(prompt, mode)) },
  ];
  let tests = 0, final = null, firstProblem = null;
  for (let turn = 0; turn < 24 && !signal?.aborted; turn++) {
    const res = await fetch(`${HOST}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ model: use, messages, tools, stream: false, options: { temperature: 0.4, num_ctx: 16384 } }),
    });
    if (!res.ok) {
      const t = await res.text();
      emit({ type: 'error', text: /does not support tools/i.test(t) ? `The model ${use} can't use tools. Install one that can, for example qwen2.5:7b.` : `Ollama error ${res.status}: ${t.slice(0, 200)}` });
      return;
    }
    const { message } = await res.json();
    messages.push(message);
    if (message.content?.trim()) emit({ type: 'say', text: message.content.trim() });
    const calls = message.tool_calls || [];
    if (!calls.length) {
      if (final) return;
      // a question answered in words: no track to build or test
      if (!tests && turn === 0 && isQuestion(prompt) && message.content?.trim()) { emit({ type: 'answer', text: message.content.trim() }); return; }
      messages.push({ role: 'user', content: 'Use the test_track tool to test your design, then submit_design when it passes.' });
      continue;
    }
    for (const call of calls) {
      const name = call.function?.name;
      let args = call.function?.arguments ?? {};
      if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
      let out;
      const bad = invalidPieces(args.pieces) || (args.lane2?.length ? invalidPieces(args.lane2) : null);
      const lane2 = args.lane2?.length && !bad ? cleanPieces(args.lane2) : null;
      if (name === 'test_track') {
        if (bad) out = `Invalid input, nothing was tested: ${bad}`;
        else {
          tests++;
          const clean = cleanPieces(args.pieces), r = analyzeTrack(clean, S, { goal, lane2, carB });
          emit({ type: 'test', n: tests, note: args.note || '', ok: r.ok, problems: r.problems, testRun: r.testRun, size: r.size, race: r.race, goal: r.goal, pieces: clean, lane2 });
          if (!r.ok && !firstProblem) firstProblem = r.problems[0];
          out = shortReport(r);
        }
      } else if (name === 'submit_design') {
        if (bad || typeof args.title !== 'string' || typeof args.summary !== 'string') out = `Invalid input, not accepted: ${bad || 'title and summary must be text'}`;
        else {
          const clean = cleanPieces(args.pieces), r = analyzeTrack(clean, S, { goal, lane2, carB });
          if (!r.ok && !args.known_issues) out = `Not accepted, the test run still finds problems: ${r.problems.join(' | ')}. Fix them and test again.`;
          else {
            final = { title: args.title, pieces: clean, lane2, goal, summary: args.summary, known_issues: args.known_issues || '', focus: args.focus, report: { ok: r.ok, problems: r.problems, testRun: r.testRun, size: r.size, printing: r.printing, race: r.race, goal: r.goal } };
            emit({ type: 'final', ...final, tests });
            if (r.ok) { try { const m = remember({ prompt, mode, pieces: clean, lane2, tests, model: use, testRun: r.testRun, fixed: firstProblem }); emit({ type: 'say', text: m.kept ? `Saved as a lesson for next time (${m.count} learned designs, the best of each kind).` : 'A better design of this kind is already saved as a lesson.' }); } catch {} }
            out = 'Accepted.';
          }
        }
      } else out = `Unknown tool ${name}. Use test_track or submit_design.`;
      messages.push({ role: 'tool', tool_name: name, content: out });
    }
    if (final) return;
  }
  if (!final && !signal?.aborted) emit({ type: 'error', text: `The local AI stopped after ${tests} test runs without a finished design. Try the 🔧 Auto-fix button on its last version, or the Claude designer.` });
}

// "why did it fail?", "how fast is it" — a question, not a request to build something
export const isQuestion = (t) => /\?\s*$/.test(t.trim()) || /^(why|how|what|which|is|are|can|could|does|do|will|would|should|explain|tell me)\b/i.test(t.trim());

// For a question about the track on screen, give the model the real test-run results so it
// answers from the physics instead of guessing.
function factsAbout(prompt, current, S, carB) {
  if (!isQuestion(prompt) || !Array.isArray(current) || !current.length || invalidPieces(current)) return '';
  try { return '\n\nTest run of the track on screen (use these numbers in your answer):\n' + shortReport(analyzeTrack(cleanPieces(current), S, { carB })).slice(0, 3000); } catch { return ''; }
}
