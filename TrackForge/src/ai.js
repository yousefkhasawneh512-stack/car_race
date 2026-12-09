// AI track designer (runs in the local server, never in the browser).
// Claude designs a track, test-runs it with TrackForge's own physics, reads the
// flaws, fixes them, and only hands back a design that passes.
import Anthropic from '@anthropic-ai/sdk';
import { betaTool } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { analyzeTrack } from './analyze.js';
import { DEFAULT_SETTINGS } from './settings.js';

const MODEL = 'claude-opus-5-5';
import { parseGoal } from './goals.js';
import { SYSTEM, pieceSchema, invalidPieces, cleanPieces, userMessage, shortReport } from './aicore.js';
export * from './aicore.js';


// emit(event) sends progress to the page. Returns when the design is done.
export async function designTrack({ mode, prompt, settings, carB, apiKey, signal }, emit) {
  const S = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const client = apiKey ? new Anthropic({ apiKey }) : new Anthropic();
  let tests = 0, final = null;
  const goal = parseGoal(prompt);

  const testTool = betaTool({
    name: 'test_track',
    description: 'Build the track from the piece list and test-run the car with real physics. Piece numbers in problems and notes count from 1 (the first piece in your list is piece 1). Returns ok, a list of problems, test-run numbers (time, speeds entering each piece, loop force, tip-over ratio), size and printing info.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['pieces'], properties: { pieces: pieceSchema, lane2: { ...pieceSchema, description: 'Only for races: the second lane, built beside the first.' }, note: { type: 'string', description: 'One short sentence: what you changed in this version.' } } },
    eager_input_streaming: true,
    run: async ({ pieces, lane2, note }) => {
      if (signal?.aborted) throw new Error('stopped');
      const bad = invalidPieces(pieces) || (lane2 ? invalidPieces(lane2) : null);
      if (bad) return `Invalid input, nothing was tested: ${bad}`;
      tests++;
      const clean = cleanPieces(pieces), clean2 = lane2?.length ? cleanPieces(lane2) : null;
      const r = analyzeTrack(clean, S, { goal, lane2: clean2, carB });
      emit({ type: 'test', n: tests, note: note || '', ok: r.ok, problems: r.problems, testRun: r.testRun, size: r.size, race: r.race, goal: r.goal, pieces: clean, lane2: clean2 });
      return shortReport(r);
    },
  });

  const submitTool = betaTool({
    name: 'submit_design',
    description: 'Hand the final design to the user. The piece list is tested again; if it still has problems you must fix them, unless they cannot be fixed without breaking what the user asked for — then explain in known_issues.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['title', 'pieces', 'summary'],
      properties: {
        title: { type: 'string' }, pieces: pieceSchema, lane2: { ...pieceSchema, description: 'Only for races: the second lane.' },
        summary: { type: 'string', description: 'For the user: what you built, what the tests found and how you fixed it.' },
        known_issues: { type: 'string', description: 'Only if a problem cannot be fixed: what and why.' },
        focus: { type: 'integer', description: 'Piece mode: index of the main piece.' },
      },
    },
    eager_input_streaming: true,
    run: async ({ title, pieces, lane2, summary, known_issues, focus }) => {
      const bad = invalidPieces(pieces) || (lane2 ? invalidPieces(lane2) : null) || (typeof title !== 'string' || typeof summary !== 'string' ? 'title and summary must be text' : null);
      if (bad) return `Invalid input, not accepted: ${bad}`;
      const clean = cleanPieces(pieces), clean2 = lane2?.length ? cleanPieces(lane2) : null;
      const r = analyzeTrack(clean, S, { goal, lane2: clean2, carB });
      if (!r.ok && !known_issues) return `Not accepted, the test run still finds problems: ${r.problems.join(' | ')}. Fix them and test again, or explain in known_issues why they cannot be fixed.`;
      final = { title, pieces: clean, lane2: clean2, goal, summary, known_issues: known_issues || '', focus, report: { ok: r.ok, problems: r.problems, testRun: r.testRun, size: r.size, printing: r.printing, race: r.race, goal: r.goal } };
      emit({ type: 'final', ...final, tests });
      return 'Accepted. Finish with one short sentence to the user.';
    },
  });

  const runner = client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 32000,
    max_iterations: 24,
    stream: true,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // if the model declines, the API retries on a suitable model
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    tools: [testTool, submitTool],
    messages: [{ role: 'user', content: userMessage(mode, S, prompt, goal, carB) }],
  });

  for await (const stream of runner) {
    const message = await stream.finalMessage();
    if (signal?.aborted) break;
    if (message.stop_reason === 'refusal') { emit({ type: 'error', text: 'The AI declined this request. Try describing it differently.' }); return; }
    if (message.stop_reason === 'max_tokens') { emit({ type: 'error', text: 'The AI ran out of room in one reply. Try a simpler request.' }); return; }
    for (const block of message.content) if (block.type === 'text' && block.text.trim()) emit({ type: 'say', text: block.text });
    if (final && message.stop_reason === 'end_turn') break;
  }
  if (!final && !signal?.aborted) emit({ type: 'error', text: `The AI stopped after ${tests} test runs without a finished design. Try again or describe it more simply.` });
}

export function friendlyError(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'Your Claude API key was not accepted. Check it under “AI designer → API key”.';
  if (err instanceof Anthropic.PermissionDeniedError) return 'This API key is not allowed to use the model. Check your Anthropic account.';
  if (err instanceof Anthropic.RateLimitError) return 'Too many requests right now, or your API credit ran out. Wait a bit and try again.';
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach the Claude API. Check your internet connection.';
  if (err instanceof Anthropic.APIError) return `Claude API error ${err.status ?? ''}: ${err.message}`;
  if (/api key|api_key|apiKey|authentication|credentials/i.test(String(err?.message))) return 'No Claude API key yet. Add one under “AI designer → API key”.';
  return String(err?.message || err);
}
