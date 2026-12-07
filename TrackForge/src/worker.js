// Runs the slow track builders off the page's main thread, so the tab never freezes
// ("Page not responding") while a big race or speed goal is worked out.
import { makeOvertakeRace, makeDragRace, solveStartForSpeed } from './goals.js';

const JOBS = { makeOvertakeRace, makeDragRace, solveStartForSpeed };

self.onmessage = ({ data: { id, job, args } }) => {
  try { self.postMessage({ id, result: JOBS[job](...args) }); }
  catch (e) { self.postMessage({ id, error: String(e?.message || e) }); }
};
