// Stand-ins for what Cloudflare gives the worker, so it runs on Node alone: the D1 calls it uses,
// over node:sqlite, and the static files. Used by dev.mjs and the tests.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { isKept } from './site.js';

const SITE = fileURLToPath(new URL('../mockups/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

export function openDb(file = ':memory:') {
  const sql = new DatabaseSync(file);
  sql.exec('PRAGMA foreign_keys = ON');
  sql.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').replace(/^CREATE (TABLE|VIEW|TRIGGER|(?:UNIQUE )?INDEX) /gm, 'CREATE $1 IF NOT EXISTS ')); // an older copy gets the tables it misses
  const exec = (query, args) => {
    const st = sql.prepare(query);
    if (!st.columns().length) return { results: [], meta: { changes: Number(st.run(...args).changes) } };
    const results = st.all(...args).map((r) => ({ ...r }));
    return { results, meta: { changes: Number(sql.prepare('SELECT changes() AS n').get().n) } };
  };
  const statement = (query, args = []) => ({
    bind: (...a) => statement(query, a),
    first: async () => exec(query, args).results[0] ?? null,
    all: async () => exec(query, args),
    run: async () => exec(query, args),
    now: () => exec(query, args),
  });
  return {
    sql,
    prepare: (query) => statement(query),
    batch: async (list) => {
      sql.exec('BEGIN');
      try { const out = list.map((s) => s.now()); sql.exec('COMMIT'); return out; } catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
  };
}

// What the worker answers before the files, as run_worker_first in wrangler.toml
export const workerFirst = (path) => isKept(path) || ['/', '/account', '/messages', '/challenge', '/admin', '/404'].includes(path) || path.startsWith('/api/') || /^\/(archive(-.*)?|team|war)(\.html)?$/.test(path);

const IGNORED = readFileSync(join(SITE, '.assetsignore'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')); // not on the live site
export const assets = {
  local: true,
  async fetch(req) {
    const url = new URL(req.url);
    let path = normalize(decodeURIComponent(url.pathname));
    // Pages go without .html, as in wrangler.toml
    if (path.endsWith('.html')) return new Response(null, { status: 307, headers: { location: path.replace(/(index)?\.html$/, '') + url.search } });
    if (path === '/') path = '/index.html'; else if (!extname(path)) path += '.html';
    if (path.includes('..') || path.includes('/.')) return new Response('Not found', { status: 404 });
    if (IGNORED.includes(path.slice(1))) return new Response('Not found', { status: 404 });
    try {
      const body = await readFile(join(SITE, path)), etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;
      return new Response(body, { headers: { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-cache', etag } });
    } catch { return new Response('Not found', { status: 404 }); }
  },
};
