// The ClanBase remake's backend: one Cloudflare Worker with one D1 (SQLite) database.
// The site's files are served straight from mockups/; this answers everything under /api/.
import { pageFor, shortAddress } from './pages.js';
import { isPreviewer, preview } from './preview.js';
import { file, isKept, page } from './site.js';
import * as account from './account.js';
import * as clans from './clans.js';
import * as wars from './wars.js';
import * as messages from './messages.js';
import * as forum from './forum.js';
import * as mix from './mix.js';
import * as queue from './queue.js';
import * as admin from './admin.js';
import { Fail, db, fail, hash, now } from './lib.js';

// [method, path, who may call it, handler]. "login": logged in with Discord; "user": also has an account
// (an old player the admin approved, or a new one); "all": the same answer for everyone, so who asks isn't looked up; "kept": also kept until something changes. ":id" matches a number, passed to the handler.
const ROUTES = [
  ['GET', '/api/login', 'any', account.login],
  ['GET', '/api/callback', 'any', account.callback],
  ['POST', '/api/logout', 'login', account.logout],
  ['GET', '/api/me', 'any', account.me],
  ['POST', '/api/me', 'user', account.update],
  ['POST', '/api/me/delete', 'login', account.remove],
  ['POST', '/api/hide', 'user', account.hide],
  ['POST', '/api/account', 'login', account.create],
  ['POST', '/api/request', 'login', account.request],
  ['POST', '/api/request/withdraw', 'login', account.withdraw],
  ['POST', '/api/invite', 'login', account.useInvite],
  ['POST', '/api/invite/peek', 'any', account.peekInvite],
  ['GET', '/api/player', 'all', account.player],
  ['GET', '/api/nicks', 'kept', account.nicks],
  ['GET', '/api/back', 'kept', account.returned],

  ['GET', '/api/clans', 'kept', clans.which],
  ['POST', '/api/clans', 'user', clans.create],
  ['POST', '/api/clans/take', 'user', clans.take],
  ['POST', '/api/clans/edit', 'user', clans.edit],
  ['POST', '/api/clans/join', 'user', clans.join],
  ['POST', '/api/clans/peek', 'any', clans.peek],
  ['GET', '/api/clans/:id', 'any', clans.show],
  ['POST', '/api/clans/:id', 'user', clans.update],
  ['POST', '/api/clans/:id/ask', 'user', clans.ask],
  ['POST', '/api/clans/:id/unask', 'user', clans.unask],
  ['POST', '/api/clans/:id/add', 'user', clans.put],
  ['POST', '/api/clans/:id/uninvite', 'user', clans.uninvite],
  ['POST', '/api/clans/:id/old-invite', 'user', admin.clanInvite],
  ['POST', '/api/clans/:id/leave', 'user', clans.leave],
  ['POST', '/api/clans/:id/kill', 'user', clans.kill],
  ['POST', '/api/clans/:id/member', 'user', clans.member],
  ['POST', '/api/clans/:id/section', 'user', clans.section],
  ['POST', '/api/clans/:id/link', 'user', clans.renewLink],
  ['POST', '/api/clans/:id/ladder', 'user', clans.ladder],
  ['GET', '/api/ladders/:id', 'kept', clans.ranking],
  ['GET', '/api/mix-ladders/:code', 'kept', mix.ladder],

  ['POST', '/api/wars', 'user', wars.challenge],
  ['GET', '/api/wars/:id', 'any', wars.show],
  ['POST', '/api/wars/:id/answer', 'user', wars.answer],
  ['POST', '/api/wars/:id/cancel', 'user', wars.cancel],
  ['POST', '/api/wars/:id/report', 'user', wars.report],
  ['POST', '/api/wars/:id/confirm', 'user', wars.confirm],
  ['POST', '/api/wars/:id/dispute', 'user', wars.dispute],

  ['GET', '/api/messages', 'user', messages.list],
  ['GET', '/api/messages/:id', 'user', messages.show],
  ['POST', '/api/messages/:id', 'user', messages.send],
  ['POST', '/api/messages/:id/seen', 'user', messages.seen],

  ['GET', '/api/forum', 'kept', forum.list],
  ['POST', '/api/forum', 'user', forum.create],
  ['GET', '/api/thread', 'all', forum.show],
  ['POST', '/api/thread', 'user', forum.reply],
  ['GET', '/api/answers', 'user', forum.answers],
  ['POST', '/api/answers/seen', 'user', forum.seen],
  ['POST', '/api/posts/:id', 'user', forum.edit],
  ['POST', '/api/posts/:id/delete', 'user', forum.remove],

  ['GET', '/api/mixes', 'kept', mix.list],
  ['POST', '/api/mixes', 'user', mix.create],
  ['GET', '/api/mixes/:code', 'any', mix.show],
  ['POST', '/api/mixes/:code/join', 'user', mix.join],
  ['POST', '/api/mixes/:code/leave', 'user', mix.leave],
  ['POST', '/api/mixes/:code/delete', 'user', mix.remove],
  ['POST', '/api/mixes/:code/settings', 'user', mix.settings],
  ['POST', '/api/mixes/:code/side', 'user', mix.switchSide],
  ['POST', '/api/mixes/:code/ready', 'user', mix.ready],
  ['POST', '/api/mixes/:code/map', 'user', mix.pickMap],
  ['POST', '/api/mixes/:code/clan', 'user', mix.setClan],
  ['POST', '/api/mixes/:code/move', 'user', mix.movePlayer],
  ['POST', '/api/mixes/:code/shuffle', 'user', mix.shuffle],
  ['POST', '/api/mixes/:code/captain', 'user', mix.setCaptain],
  ['POST', '/api/mixes/:code/host', 'user', mix.setHost],
  ['POST', '/api/mixes/:code/kick', 'user', mix.kick],
  ['POST', '/api/mixes/:code/ban', 'user', mix.ban],
  ['POST', '/api/mixes/:code/unban', 'user', mix.unban],
  ['POST', '/api/mixes/:code/nudge', 'user', mix.nudge],
  ['POST', '/api/mixes/:code/start', 'user', mix.start],
  ['POST', '/api/mixes/:code/reopen', 'user', mix.reopen],
  ['POST', '/api/mixes/:code/server', 'user', mix.setServer],
  ['POST', '/api/mixes/:code/score', 'user', mix.score],
  ['POST', '/api/mixes/:code/cancel', 'user', mix.cancel],
  ['POST', '/api/mixes/:code/chat', 'user', mix.chat],
  ['POST', '/api/mixes/:code/away', 'user', mix.away],

  ['GET', '/api/queue', 'any', queue.status],
  ['POST', '/api/queue/join', 'user', queue.join],
  ['POST', '/api/queue/leave', 'user', queue.leave],
  ['POST', '/api/queue/pop', 'user', queue.popNow],
  ['POST', '/api/queue/party', 'user', queue.party],
  ['POST', '/api/queue/accept', 'user', queue.accept],
  ['POST', '/api/queue/veto', 'user', queue.veto],

  ['GET', '/api/admin', 'war_admin', admin.overview],
  ['POST', '/api/admin/request', 'owner', admin.request],
  ['POST', '/api/admin/invite', 'owner', admin.invite],
  ['POST', '/api/admin/uninvite', 'owner', admin.uninvite],
  ['POST', '/api/admin/unclaim', 'owner', admin.unclaim],
  ['POST', '/api/admin/clan', 'owner', admin.clan],
  ['POST', '/api/admin/user', 'owner', admin.user],
  ['POST', '/api/admin/rename', 'owner', admin.rename],
  ['POST', '/api/admin/country', 'owner', admin.land],
  ['POST', '/api/admin/war', 'war_admin', admin.war],
].map(([method, path, who, run]) => ({
  method, who, run,
  num: [...path.matchAll(/:(id|code)/g)].map((m) => m[1] === 'id'),
  path: new RegExp(`^${path.replace(':id', '(\\d{1,12})').replace(':code', '([A-Za-z0-9]{4,12})')}$`),
}));

export const isOwner = (env, user) => !!user && !!env.OWNER_DISCORD_ID && user.discord_id === env.OWNER_DISCORD_ID;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});

// The lists every page asks for read much of the database, and its free plan allows so many rows a day. So an answer that
// is the same for everyone stays at Cloudflare until something changes: each change raises `stamp`, which is part of its
// address there. Ten minutes at most, for changes made in the database by hand. (On your own computer there is no such place.)
async function kept(c, ctx, answer) {
  const store = globalThis.caches?.default;
  if (!store || (c.url.pathname === '/api/clans' && c.url.searchParams.has('ids'))) return json(await answer()); // ?ids=: about who asks
  const now = await c.db.one('SELECT n FROM stamp');
  const at = `${c.url.origin}${c.url.pathname}?game=${c.url.searchParams.get('game') === 'sh' ? 'sh' : 'aa'}&n=${now?.n}&v=${c.env.VERSION?.id || ''}`;
  const had = await store.match(at);
  if (had) return json(await had.json());
  const out = await answer();
  const put = store.put(at, new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' } }));
  if (ctx?.waitUntil) ctx.waitUntil(put); else await put;
  return json(out);
}
const changed = (c) => c.db.run('UPDATE stamp SET n = n + 1').catch(() => {});
const QUIET = /^\/api\/(messages|answers|logout|queue\b|clans\/peek|invite\/peek|mixes\/[A-Za-z0-9]+\/(chat|ready|side|move|shuffle|captain|nudge|server|unban|away))\b/; // changes nothing in those lists

// A page with the menu around it for people, a few words for a missing file
async function notFound(env, url) {
  const res = /\.(?!html$)\w+$/.test(url.pathname) ? null : await page(env, url, '404', 404);
  return res?.status === 404 && res.headers.has('content-type') ? res : new Response('Not found', { status: 404 });
}

async function readBody(req, url) {
  // Only our own pages may change anything: browsers always send Origin with a POST.
  if (req.headers.get('origin') !== url.origin) fail('This request did not come from the site.', 403);
  const raw = await req.text();
  if (raw.length > 10000) fail('That is too much text.', 413);
  try {
    const body = JSON.parse(raw || '{}');
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* falls through */ }
  return fail('Unreadable request.');
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.protocol === 'http:' && url.hostname !== 'localhost') { // log in cookies only work over https
      url.protocol = 'https:';
      return Response.redirect(url.href, 301);
    }
    const ours = !url.pathname.startsWith('/api/');
    if (/^www\.|\.workers\.dev$/.test(url.hostname) && (ours || url.pathname === '/api/login')) { // the site lives at one address, so one log in
      return Response.redirect(`https://mohbase.com${url.pathname}${url.search}`, 302);
    }
    if (ours) {
      if (isKept(url.pathname)) return file(env, req, url);
      const short = shortAddress(url), name = url.pathname === '/' ? '' : pageFor(url.pathname);
      if (short) return Response.redirect(new URL(short, url).href, 302);
      if (name == null) return notFound(env, url);
      const res = await page(env, url, name);
      return isPreviewer(req) && res.ok ? new Response(await preview(env, url, await res.text()), res) : res;
    }
    try {
      const here = ROUTES.filter((r) => r.path.test(url.pathname));
      const route = here.find((r) => r.method === req.method);
      if (!route) fail(here.length ? 'Not allowed.' : 'Not found.', here.length ? 405 : 404);

      const c = { env, ctx, req, url, db: db(env), now: now(), user: null, session: null };
      c.login = async () => {
        const cookie = account.readCookie(req, account.SESSION);
        if (cookie) {
          c.session = await hash(cookie);
          c.user = await c.db.one('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND u.banned = 0', c.session, c.now);
        }
        c.owner = isOwner(env, c.user);
        c.warAdmin = c.owner || Boolean(c.user?.war_admin && c.user?.ready);
      };
      const all = ['all', 'kept'].includes(route.who);
      if (!all) await c.login();
      if (!all && route.who !== 'any' && !c.user) fail('Log in first.', 401);
      if (route.who === 'user' && !c.user.ready) fail('Choose your player first.', 403);
      if (route.who === 'owner' && !c.owner) fail('Only the admin can do this.', 403);
      if (route.who === 'war_admin' && !c.warAdmin) fail('Only a war admin can do this.', 403);
      c.body = req.method === 'POST' ? await readBody(req, url) : {};

      const run = () => route.run(c, ...route.path.exec(url.pathname).slice(1).map((x, i) => (route.num[i] ? Number(x) : x)));
      if (route.who === 'kept') return await kept(c, ctx, run);
      const out = await run();
      if (req.method === 'POST' && !QUIET.test(url.pathname)) await changed(c);
      return out instanceof Response ? out : json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof Fail) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong. Try again.' }, 500);
    }
  },

  // Every hour: results nobody answered become final, dead challenges and old sessions go.
  async scheduled(event, env) {
    const c = { env, db: db(env), now: now() };
    await wars.tidy(c);
    await mix.tidy(c);
    await queue.tidy(c);
    await changed(c);
  },
};
