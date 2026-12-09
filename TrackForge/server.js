// Small local web server for TrackForge: node server.js  ->  http://localhost:5178
// It also runs the AI designer, so your API key never goes to the browser.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5178;
const KEY_FILE = path.join(root, 'anthropic_key.txt'); // optional; ANTHROPIC_API_KEY works too
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

const readKey = () => { try { return fs.readFileSync(KEY_FILE, 'utf8').trim() || null; } catch { return null; } };
const readBody = (req) => new Promise((ok, bad) => {
  let s = ''; req.on('data', (c) => { s += c; if (s.length > 2e6) req.destroy(); });
  req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { bad(e); } }); req.on('error', bad);
});
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

// Live reload: open pages reload when a file changes. If code the server itself runs changes
// (server.js or the modules the AI imports), the server exits with code 3 and
// "Start TrackForge.cmd" starts it again; the pages reconnect and reload.
const reloadClients = new Set();
const PAGE_ONLY = new Set(['index.html', 'styles.css', path.join('src', 'main.js'), path.join('src', 'export.js')]);
let pending = null, restart = false;
function changed(rel) {
  if (!rel || rel.includes('node_modules') || rel.endsWith('anthropic_key.txt') || rel.startsWith('.')) return;
  if (!/\.(js|html|css)$/.test(rel)) return;
  if (!PAGE_ONLY.has(rel)) restart = true;
  clearTimeout(pending);
  pending = setTimeout(() => {
    for (const c of reloadClients) c.write('data: reload\n\n');
    if (restart && process.env.TRACKFORGE_SUPERVISED) { console.log('Code changed: restarting…'); setTimeout(() => process.exit(3), 100); }
    restart = false;
  }, 200);
}
try {
  fs.watch(root, (e, f) => f && changed(String(f)));
  fs.watch(path.join(root, 'src'), (e, f) => f && changed(path.join('src', String(f))));
} catch (e) { console.log('Live reload is off:', e.message); }

async function api(req, res, url) {
  if (url === '/api/reload') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': live reload\n\n');
    reloadClients.add(res);
    res.on('close', () => reloadClients.delete(res));
    return;
  }
  if (url === '/api/ai/status') {
    const { ollamaStatus } = await import('./src/localai.js');
    return json(res, 200, { hasKey: !!(readKey() || process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN), ollama: await ollamaStatus() });
  }
  if (url === '/api/ai/key' && req.method === 'POST') {
    const { key } = await readBody(req);
    if (key) fs.writeFileSync(KEY_FILE, String(key).trim()); else fs.rmSync(KEY_FILE, { force: true });
    return json(res, 200, { ok: true });
  }
  if (url === '/api/ai/design' && req.method === 'POST') {
    const body = await readBody(req);
    const { designTrack, friendlyError, chatPrompt } = await import('./src/ai.js');
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const ctrl = new AbortController();
    res.on('close', () => ctrl.abort());
    const emit = (ev) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(ev)}\n\n`); };
    try {
      const job = { mode: body.mode, prompt: String(body.prompt || '').slice(0, 4000), settings: body.settings, carB: body.carB, signal: ctrl.signal };
      const chat = Array.isArray(body.chat) ? body.chat.slice(-12) : [], current = Array.isArray(body.current) ? body.current : null;
      if (body.engine === 'local') await (await import('./src/localai.js')).designTrackLocal({ ...job, model: body.model, chat, current }, emit);
      else await designTrack({ ...job, prompt: chat.length || current ? chatPrompt(job.prompt, chat, current) : job.prompt, apiKey: readKey() }, emit);
    } catch (err) {
      if (!ctrl.signal.aborted) emit({ type: 'error', text: friendlyError(err) });
    }
    emit({ type: 'done' });
    return res.end();
  }
  json(res, 404, { error: 'unknown' });
}

http.createServer(async (req, res) => {
  let url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (url.startsWith('/api/')) {
    try { return await api(req, res, url); } catch (e) { if (!res.headersSent) return json(res, 500, { error: String(e.message) }); return res.end(); }
  }
  if (url === '/') url = '/index.html';
  if (url.endsWith('anthropic_key.txt')) { res.writeHead(403); return res.end(); }
  let file = url.startsWith('/vendor/three/')
    ? path.join(root, 'node_modules', 'three', url.slice('/vendor/three/'.length))
    : path.join(root, url);
  file = path.normalize(file);
  if (!file.startsWith(root) || file.includes(`${path.sep}node_modules${path.sep}@anthropic-ai`)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`TrackForge running at http://localhost:${PORT}`);
  import('./src/localai.js').then((m) => m.ensureOllama()).catch(() => {}); // free local AI, no setup
});
