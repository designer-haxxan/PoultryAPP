// Local test proxy for the Poultry Munshi copilot. Holds the DeepSeek key so it never reaches the browser.
//   node server/dev-proxy.mjs        (reads DEEPSEEK_API_KEY from .env.local or the environment)
// Production uses server/CopilotController.cs on the eposwala auth server instead; the request/response are the same.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env.local');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const KEY = process.env.DEEPSEEK_API_KEY;
const MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
const PORT = Number(process.env.PORT) || 8787;
const UPSTREAM = (process.env.DEEPSEEK_BASE || 'https://api.deepseek.com') + '/chat/completions';
const ALLOWED = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
if (!KEY) { console.error('DEEPSEEK_API_KEY is missing. Put it in .env.local'); process.exit(1); }

const send = (res, code, obj, origin) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin || '', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' });
  res.end(JSON.stringify(obj));
};

http.createServer(async (req, res) => {
  const origin = req.headers.origin && ALLOWED.test(req.headers.origin) ? req.headers.origin : '';
  if (req.method === 'OPTIONS') return send(res, 204, {}, origin);
  if (req.url === '/health') return send(res, 200, { ok: true, model: MODEL }, origin);
  if (req.method !== 'POST' || !/\/copilot$/.test(req.url)) return send(res, 404, { error: 'not_found' }, origin);
  let body = ''; for await (const c of req) { body += c; if (body.length > 1_500_000) return send(res, 413, { error: 'too_large' }, origin); }
  let j; try { j = JSON.parse(body); } catch { return send(res, 400, { error: 'bad_json' }, origin); }
  if (!Array.isArray(j.messages) || !j.messages.length) return send(res, 400, { error: 'missing_messages' }, origin);
  // The client never chooses the model or limits.
  const payload = { model: MODEL, messages: j.messages, tools: j.tools, tool_choice: j.tools ? 'auto' : undefined, temperature: Math.min(Number(j.temperature) || 0.2, 0.7), max_tokens: Math.min(Number(j.max_tokens) || 1600, 2500), stream: false };
  try {
    const r = await fetch(UPSTREAM, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` }, body: JSON.stringify(payload), signal: AbortSignal.timeout(90000) });
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = null; }
    if (!r.ok) { console.error('upstream', r.status, text.slice(0, 300).replace(KEY, '***')); return send(res, 502, { error: 'upstream_error', status: r.status }, origin); }
    return send(res, 200, data, origin);
  } catch (e) { console.error('proxy error:', e.message); return send(res, 502, { error: 'upstream_unreachable' }, origin); }
}).listen(PORT, '127.0.0.1', () => console.log(`Copilot dev proxy on http://localhost:${PORT} (model ${MODEL})`));
