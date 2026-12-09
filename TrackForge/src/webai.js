// The website's free AI designer: a small language model that runs inside the visitor's own
// browser with WebLLM (needs WebGPU). No server and no key. The model is downloaded once
// (the browser keeps it) only after the visitor agrees. Every track it proposes goes through
// the same full physics test as on the desktop before it is shown.
import { SYSTEM, invalidPieces, cleanPieces, userMessage, shortReport, chatPrompt } from './aicore.js';
import { parseGoal } from './goals.js';

const WEBLLM = 'https://esm.run/@mlc-ai/web-llm@0.2.89';            // pinned version
export const WEB_MODEL = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';         // 0.87 GB download, ~1.6 GB graphics memory
const MODEL_FILES = `https://huggingface.co/mlc-ai/${WEB_MODEL}/resolve/main/ndarray-cache.json`;

export async function webgpuStatus() {
  if (!navigator.gpu) return { ok: false, why: 'This browser has no WebGPU, which the in-browser AI needs. Recent Chrome or Edge on a computer usually has it.' };
  try { const a = await navigator.gpu.requestAdapter(); return a ? { ok: true } : { ok: false, why: 'WebGPU is switched on but found no usable graphics card.' }; }
  catch (e) { return { ok: false, why: `WebGPU failed: ${e.message}` }; }
}

// Exact download size, from the model's own file list.
export async function modelDownloadBytes() {
  try { const j = await (await fetch(MODEL_FILES)).json(); return j.records.reduce((a, r) => a + r.nbytes, 0); } catch { return 0.87e9; }
}

let webllm = null, engine = null;
export const isCached = async () => { try { webllm ??= await import(WEBLLM); return await webllm.hasModelInCache(WEB_MODEL); } catch { return false; } };
export async function loadModel(onProgress) {
  if (engine) return engine;
  webllm ??= await import(WEBLLM);
  engine = await webllm.CreateMLCEngine(WEB_MODEL, { initProgressCallback: (p) => onProgress?.(p.progress ?? 0, p.text || '') },
    { context_window_size: 8192 }); // the instructions alone are ~1,800 tokens
  return engine;
}

const BROWSER_RULES = `

You are running in the visitor's web browser and have NO tools. Reply with exactly ONE JSON object and nothing else:
{"say": "one or two short sentences for the user", "title": "short name for the track", "pieces": [ {"type": "...", "params": {...}}, ... ]}
- To build or change a track, include "pieces" (the whole list). TrackForge test-runs it and replies with the report; fix the problems and send the whole list again until the report says "ok": true.
- To answer a question, leave out "pieces" and answer in "say".
- For a race on two lanes you may add "lane2" (a second piece list).`;

const parse = (t) => { try { return JSON.parse(t); } catch { const m = /\{[\s\S]*\}/.exec(t); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } } };

// analyze(pieces, S, opts) runs the physics test (in a worker); emit() sends the same events as the server.
export async function webDesign({ mode, prompt, chat, current, settings: S, carB, analyze, signal }, emit) {
  if (!engine) { emit({ type: 'error', text: 'The in-browser AI is not loaded yet.' }); return; }
  const goal = parseGoal(prompt);
  const messages = [
    { role: 'system', content: SYSTEM + BROWSER_RULES },
    { role: 'user', content: userMessage(mode, S, chatPrompt(prompt, chat, current), goal, carB) },
  ];
  if (/\?\s*$|^(why|how|what|which|is|are|can|does|do|explain)\b/i.test(prompt.trim()) && current?.length && !invalidPieces(current)) {
    messages[1].content += '\n\nTest run of the track on screen (use these numbers):\n' + shortReport(await analyze(cleanPieces(current), S, { carB })).slice(0, 2500);
  }
  let tests = 0, best = null;
  for (let turn = 0; turn < 8 && !signal?.aborted; turn++) {
    if (messages.length > 6) messages.splice(2, messages.length - 6); // keep the instructions, the request and the last two rounds (fits the 8k window)
    const r = await engine.chat.completions.create({ messages, temperature: 0.4, max_tokens: 1200, response_format: { type: 'json_object' } });
    const text = r.choices[0]?.message?.content || '';
    messages.push({ role: 'assistant', content: text });
    const j = parse(text);
    if (!j) { messages.push({ role: 'user', content: 'That was not valid JSON. Reply with one JSON object only.' }); continue; }
    if (!Array.isArray(j.pieces) || !j.pieces.length) {
      if (tests) { messages.push({ role: 'user', content: 'Send the whole fixed "pieces" list so it can be tested.' }); continue; }
      emit({ type: 'answer', text: String(j.say || '').trim() || '(no answer)' }); return;
    }
    if (j.say) emit({ type: 'say', text: String(j.say) });
    const bad = invalidPieces(j.pieces) || (j.lane2?.length ? invalidPieces(j.lane2) : null);
    if (bad) { messages.push({ role: 'user', content: `Invalid pieces, nothing was tested: ${bad}` }); continue; }
    const clean = cleanPieces(j.pieces), lane2 = j.lane2?.length ? cleanPieces(j.lane2) : null;
    const rep = await analyze(clean, S, { goal, lane2, carB });
    tests++;
    emit({ type: 'test', n: tests, note: '', ok: rep.ok, problems: rep.problems, testRun: rep.testRun, size: rep.size, race: rep.race, goal: rep.goal, pieces: clean, lane2 });
    if (rep.ok) {
      emit({ type: 'final', title: String(j.title || 'AI track'), pieces: clean, lane2, goal, summary: String(j.say || ''), known_issues: '', tests, report: { ok: true, problems: [], testRun: rep.testRun, size: rep.size, race: rep.race, goal: rep.goal } });
      return;
    }
    best = { j, clean, lane2, rep };
    messages.push({ role: 'user', content: `Test report (not ok yet, fix it and send the whole list again): ${shortReport(rep).slice(0, 2500)}` });
  }
  if (!signal?.aborted) emit({ type: 'error', text: `The in-browser AI stopped after ${tests} test runs without a passing design.${best ? ' Its last version is on screen: try 🔧 Auto-fix on it.' : ''}` });
}
export const _setEngineForTest = (e) => (engine = e); // node tests only
