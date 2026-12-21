// The whole site on your own computer: node backend/dev.mjs, then http://localhost:8790
// Uses backend/.dev.sqlite (delete it to start over) and a pretend Discord with a few players.
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import worker from './worker.js';
import { assets, openDb, workerFirst } from './local.mjs';

const PORT = Number(process.env.PORT) || 8790;
const PLAYERS = [['100001', 'admin'], ['100002', 'player2'], ['100003', 'player3'], ['100004', 'player4']];
const env = {
  DB: openDb(fileURLToPath(new URL('./.dev.sqlite', import.meta.url))), ASSETS: assets, OWNER_DISCORD_ID: '100001',
  DISCORD_URL: `http://localhost:${PORT}/pretend-discord`, DISCORD_CLIENT_ID: 'local', DISCORD_CLIENT_SECRET: 'local',
};
const json = (x) => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } });

async function pretendDiscord(req, url) {
  const path = url.pathname.slice('/pretend-discord'.length);
  if (path === '/oauth2/authorize') {
    const q = url.searchParams;
    const to = (id) => `/api/callback?${new URLSearchParams({ code: id, state: q.get('state') })}`;
    return new Response(`<!doctype html><title>Pretend Discord</title><body style="font:16px/2 sans-serif;padding:40px"><h1>Pretend Discord</h1>${PLAYERS.map(([id, n]) => `<p><a href="${to(id).replace(/&/g, '&amp;')}">Log in as ${n}</a></p>`).join('')}`, { headers: { 'content-type': 'text/html' } });
  }
  if (path === '/api/oauth2/token') return json({ access_token: new URLSearchParams(await req.text()).get('code') });
  const id = (req.headers.get('authorization') || '').replace('Bearer ', '');
  return json({ id, username: Object.fromEntries(PLAYERS)[id] });
}

http.createServer(async (q, s) => {
  const chunks = [];
  for await (const x of q) chunks.push(x);
  const req = new Request(`http://localhost:${PORT}${q.url}`, { method: q.method, headers: q.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
  const url = new URL(req.url);
  let res;
  if (url.pathname.startsWith('/pretend-discord/')) res = await pretendDiscord(req, url);
  else {
    res = workerFirst(url.pathname) ? null : await assets.fetch(req);
    if (!res || res.status === 404) res = await worker.fetch(req, env);
  }
  const headers = Object.fromEntries(res.headers);
  const cookies = res.headers.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  s.writeHead(res.status, headers);
  s.end(Buffer.from(await res.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
setInterval(() => worker.scheduled({}, env), 60000);
