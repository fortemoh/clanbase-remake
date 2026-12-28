// How the site's own files are sent, so pages open fast. Scripts, stylesheets and the archive's data are asked for by
// their version (?v=): a browser then keeps them for good and never asks again. The pages are asked for every time and
// name the versions of today, so a deploy reaches everyone at once.
// For files of the site the version is Cloudflare's own mark of their contents (the ETag), for the data DATA_V.
import { DATA_V } from './version.js'; // written by extract.mjs
import { LADDERS } from './lib.js';

const LINKED = ['/style.css', '/league.css', '/partials.js', '/league.js', '/archive.js', '/mix.js']; // by the pages
export const isKept = (path) => LINKED.includes(path) || path.startsWith('/data/') || path === '/old-nicks.json' || path === '/clan-facts.json';

const mark = (res) => (res.headers.get('etag') || '').replace(/^W\/|"/g, '').slice(0, 12);

// Just after a deploy a new page can still get an old file, or the other way round: that one isn't kept
export async function file(env, req, url) {
  const res = await env.ASSETS.fetch(req);
  const v = url.searchParams.get('v');
  if (!v || !(res.ok || res.status === 304) || v !== (LINKED.includes(url.pathname) ? mark(res) : DATA_V)) return res;
  const out = new Response(res.body, res);
  out.headers.set('cache-control', 'public, max-age=31536000, immutable');
  return out;
}

let parts; // the versions and early.js, the same for as long as this version of the site runs (on your own computer you change them)
async function readParts(env, url) {
  const [early, ...marks] = await Promise.all([
    env.ASSETS.fetch(new Request(new URL('/early.js', url))).then((r) => (r.ok ? r.text() : '')),
    ...LINKED.map((path) => env.ASSETS.fetch(new Request(new URL(path, url), { method: 'HEAD' })).then(mark)),
  ]);
  const site = JSON.stringify({ v: DATA_V, open: Object.keys(LADDERS).map(Number), ...(env.LEAN ? { lean: 1 } : {}) }); // LEAN: see the README
  return { v: new Map(LINKED.map((path, i) => [path, marks[i]])), early: early && `<script>window.cbSite=${site};\n${early.replace(/^\s*\/\/.*\n/gm, '')}</script>` };
}

// A page, with those versions in its links and early.js in the page itself
export async function page(env, url, name, status) {
  const [res, p] = await Promise.all([env.ASSETS.fetch(new Request(new URL(`/${name}`, url))), parts || readParts(env, url)]);
  if (!res.ok) return res;
  if (!env.ASSETS.local && p.early && [...p.v.values()].every(Boolean)) parts = p;
  const html = (await res.text())
    .replace(/(href|src)="(\/[a-z]+\.(?:css|js))"/g, (link, at, path) => (p.v.get(path) ? `${at}="${path}?v=${p.v.get(path)}"` : link))
    .replace('<script src="/early.js"></script>', (tag) => p.early || tag);
  return new Response(html, {
    status: status || res.status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'strict-transport-security': 'max-age=31536000; includeSubDomains',
      vary: 'User-Agent',
    },
  });
}
