// node --test backend/test.mjs
import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import worker from './worker.js';
import { points } from './wars.js';
import { archiveClan, archiveStanding, unseal } from './lib.js';
import { formerIn, idOf } from './clans.js';
import { assets, openDb } from './local.mjs';
import vm from 'node:vm';
import { clanFacts, dataVersion, oldNicks, oldStandings, sitemap } from './extract.mjs';
import { DATA_V } from './version.js';

const SITE = 'https://cb.test';
const HOUR = 3600, DAY = 86400;
const PSTN = 'hid:2647486'; // was in inCredible Gaming (1561766) and Insomnia (1207493)
const BOOMER = 'hid:3047641'; // was in inCredible Gaming
const ICR = 1561766;
const SWE = 322463; // the Swedish team, with sections
let env, clock;

// Stands in for Discord: the code is the player's id, or "bad"
mock.method(globalThis, 'fetch', async (url, init = {}) => {
  const path = new URL(url).pathname;
  if (path === '/api/oauth2/token') {
    const code = init.body.get('code');
    return code === 'bad' ? new Response('{}', { status: 400 }) : Response.json({ access_token: code });
  }
  const id = init.headers.authorization.slice(7);
  return Response.json({ id, username: `user${id}`, global_name: 'A Real Name' });
});
mock.method(Date, 'now', () => clock * 1000);
mock.method(console, 'error', () => {});

beforeEach(() => {
  clock = 1800000000;
  env = { DB: openDb(), ASSETS: assets, OWNER_DISCORD_ID: '11111', DISCORD_CLIENT_ID: 'x', DISCORD_CLIENT_SECRET: 'y' };
  // Cloudflare's cache, in every test: a list that isn't read again after a change would show
  const had = new Map();
  globalThis.caches = { default: {
    async match(at) { const x = had.get(at); return x && x.until > clock ? new Response(x.body) : undefined; },
    async put(at, res) { had.set(at, { body: await res.text(), until: clock + Number(res.headers.get('cache-control').match(/max-age=(\d+)/)[1]) }); },
  } };
});

const call = (path, { cookie, body, method, origin = SITE } = {}) => worker.fetch(new Request(`${SITE}/api/${path}`, {
  method: method || (body ? 'POST' : 'GET'), body: body && JSON.stringify(body),
  headers: { ...(cookie ? { cookie } : {}), ...(body && origin ? { origin } : {}) },
}), env);

const cookieOf = (res, name) => res.headers.getSetCookie().map((x) => x.split(';')[0]).find((x) => x.startsWith(`${name}=`));
// Logs in, and creates a new account unless `fresh`: then it's still to choose who it is
async function login(id, { code = id, fresh = false } = {}) {
  const start = await call('login');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const res = await call(`callback?code=${code}&state=${state}`, { cookie: cookieOf(start, '__Host-cb-login') });
  const cookie = cookieOf(res, '__Host-cb');
  const go = async (path, body) => {
    const r = await call(path, { cookie, body });
    return { status: r.status, ...(await r.json()) };
  };
  const ok = async (path, body) => {
    const r = await go(path, body);
    assert.equal(r.status, 200, `${path}: ${r.error}`);
    return r;
  };
  const no = async (status, path, body) => {
    const r = await go(path, body);
    assert.equal(r.status, status, `${path} should be refused, got ${r.status} ${JSON.stringify(r)}`);
    return r.error;
  };
  const user = cookie && (await ok('me')).user;
  if (user && !user.ready && !fresh) await ok('account', { nick: `user${id}` });
  return { cookie, res, ok, no, id: user ? user.id : null };
}
// Asks for an old account, which the admin approves
async function become(who, admin, player) {
  await who.ok('request', { player, note: 'It is me' });
  await admin.ok('admin/request', { player, user: who.id, approve: true });
}
async function clanOf(leader, name, lid = 595) {
  const { id } = await leader.ok('clans', { name, tag: 'T', country: 'Belgium' });
  if (lid) await leader.ok(`clans/${id}/ladder`, { lid, on: true });
  return id;
}
// Two clans on Objective Realism, each with a leader
async function pair() {
  const [a, b] = [await login('22222'), await login('33333')];
  return { a, b, A: await clanOf(a, 'Alpha'), B: await clanOf(b, 'Bravo') };
}
const dare = (A, B, more = {}) => ({ lid: 595, clan: A, opponent: B, at: clock + HOUR, size: 6, map: 'The Hunt', note: 'server 1.2.3.4', ...more });
async function agreed(p) {
  const { id } = await p.a.ok('wars', dare(p.A, p.B));
  await p.b.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  clock += 2 * HOUR;
  return id;
}
const standing = async (who, lid, clan) => (await who.ok(`ladders/${lid}`)).clans.find((x) => x.id === clan);

// ---------- log in
test('log in stores only the Discord id and username', async () => {
  const a = await login('22222');
  const u = env.DB.sql.prepare('SELECT * FROM users').get();
  assert.equal(u.discord_id, '22222');
  assert.equal(u.nick, 'user22222');
  assert.ok(!JSON.stringify(u).includes('Real Name'));
  assert.match(a.res.headers.getSetCookie().join(), /HttpOnly; Secure; SameSite=Lax/);
  assert.ok(!JSON.stringify(env.DB.sql.prepare('SELECT * FROM sessions').all()).includes(a.cookie.split('=')[1]), 'the session token itself is not stored');
  await login('22222');
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM users').get().n, 1);
});

test('log in asks Discord for identify only and refuses a wrong state or code', async () => {
  const start = await call('login?next=/war/5');
  assert.equal(new URL(start.headers.get('location')).searchParams.get('scope'), 'identify');
  const forged = await call('callback?code=22222&state=other', { cookie: cookieOf(start, '__Host-cb-login') });
  assert.match(forged.headers.get('location'), /login=failed/);
  assert.equal(cookieOf(forged, '__Host-cb'), undefined);
  assert.match((await call('callback?code=22222&state=x')).headers.get('location'), /login=failed/);
  assert.equal((await login('1', { code: 'bad' })).cookie, undefined);
});

test('after log in you return to a page of this site only, or first choose your player', async () => {
  const fresh = await login('22222', { fresh: true });
  assert.equal(fresh.res.headers.get('location'), '/account');
  await fresh.ok('account', { nick: 'Someone' });
  for (const [next, want] of [['/war/5', '/war/5'], ['/clan/5/matches?ladder=595', '/clan/5/matches?ladder=595'], ['/', '/'], ['https://evil.test/', '/account'], ['//evil.test/a', '/account'], ['/api/logout', '/account']]) {
    const start = await call(`login?next=${encodeURIComponent(next)}`);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const res = await call(`callback?code=22222&state=${state}`, { cookie: cookieOf(start, '__Host-cb-login') });
    assert.equal(res.headers.get('location'), want);
  }
});

test('an invite survives a log in that ends in another browser', async () => {
  const admin = await login('11111');
  const link = (await admin.ok('admin/invite', { player: PSTN, nick: 'pstN' })).link.split('#')[1];
  const start = await call('login', { cookie: `cb-link=${encodeURIComponent(link)}` });
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  assert.ok(!state.includes(link.split('=')[1]), 'Discord does not get to see the code');
  const other = await call(`callback?code=22222&state=${state}`); // no cookie: another browser
  assert.equal(other.headers.get('location'), `/account?login=again#${link}`);
  assert.equal(cookieOf(other, '__Host-cb'), undefined, 'not logged in by an address someone else can make');
  const same = await call(`callback?code=22222&state=${state}`, { cookie: cookieOf(start, '__Host-cb-login') });
  assert.ok(cookieOf(same, '__Host-cb'), 'and in the same browser it just works');

  const failed = async (path) => (await call(path)).headers.get('location');
  assert.equal(await failed(`callback?code=22222&state=${state.slice(0, -3)}${state.endsWith('AAA') ? 'BBB' : 'AAA'}`), '/account?login=failed');
  const plain = new URL((await call('login', { cookie: 'cb-link=javascript:x' })).headers.get('location')).searchParams.get('state');
  assert.equal(plain.length, 32, 'only links of our own are taken along');
  assert.equal(await failed(`callback?code=22222&state=${plain}`), '/account?login=failed');
  clock += 2 * HOUR;
  assert.equal(await failed(`callback?code=22222&state=${state}`), '/account?login=failed');
});

test('log in happens at mohbase.com, also when started at the first address', async () => {
  const site = 'https://mohbase.com';
  const moved = await worker.fetch(new Request('https://clanbase-remake.clanbasemoh.workers.dev/api/login?next=/war/5'), env);
  assert.equal(moved.headers.get('location'), `${site}/api/login?next=/war/5`);
  const start = await worker.fetch(new Request(moved.headers.get('location')), env);
  const to = new URL(start.headers.get('location'));
  assert.equal(to.searchParams.get('redirect_uri'), `${site}/api/callback`);
  const res = await worker.fetch(new Request(`${site}/api/callback?code=22222&state=${to.searchParams.get('state')}`, { headers: { cookie: cookieOf(start, '__Host-cb-login') } }), env);
  const cookie = cookieOf(res, '__Host-cb');
  const post = (origin) => worker.fetch(new Request(`${site}/api/logout`, { method: 'POST', body: '{}', headers: { cookie, origin } }), env);
  assert.equal((await post('https://clanbase-remake.clanbasemoh.workers.dev')).status, 403);
  assert.equal((await post(site)).status, 200);
});

test('an insecure address goes to the secure one', async () => {
  const res = await worker.fetch(new Request('http://mohbase.com/api/login?next=/war/5'), env);
  assert.deepEqual([res.status, res.headers.get('location')], [301, 'https://mohbase.com/api/login?next=/war/5']);
});

test('every page has a short address, and the older ones lead there', async () => {
  const at = (path, host = 'mohbase.com') => worker.fetch(new Request(`https://${host}${path}`), env);
  for (const [path, name] of Object.entries({
    '/': 'home', '/search': 'search', '/search?q=x': 'search', '/clan/5': 'clan', '/clan/5/matches': 'clan', '/player/5': 'player', '/player/p5': 'player', '/player/u5': 'player', '/ladder/560': 'ladder',
    '/match/5': 'match', '/forum': 'forum', '/forum/spearhead': 'forum', '/thread/IyEwnzr_': 'thread', '/allied-assault': 'home', '/spearhead': 'home', '/war/5': 'war', '/challenge': 'challenge', '/challenge?clan=5&ladder=595': 'challenge', '/messages': 'messages', '/messages/5': 'messages',
  })) {
    const res = await at(path);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), new RegExp(`data-(page|archive)="${name}"`), path);
  }
  for (const [old, short] of Object.entries({
    '/archive-player.html?id=hid:5': '/player/5', '/archive-player?id=pid%3A5': '/player/p5', '/archive-player': '/search', '/archive-clan.html?id=5&view=matches&ladder=595': '/clan/5/matches?ladder=595',
    '/archive-clan?view=log': '/search', '/archive-ladder.html?id=560': '/ladder/560', '/archive-match?id=5': '/match/5', '/archive-thread.html?id=00FF75E6': '/thread/00FF75E6', '/archive-forum?game=sh': '/forum/spearhead',
    '/archive.html': '/allied-assault', '/archive?game=sh&cups=EuroCup': '/spearhead?cups=EuroCup', '/archive?game=bt': '/allied-assault', '/archive-search?type=players&q=a+b': '/search?q=a+b', '/archive-search.html?q=x': '/search?q=x', '/clans': '/search', '/players?q=x': '/search?q=x', '/clans/': '/search',
    '/team.html?id=5&dare=6&ladder=595': '/clan/5?dare=6&ladder=595', '/team/5?dare=6&ladder=595': '/clan/5?dare=6&ladder=595', '/team/5/': '/clan/5', '/war?id=5': '/war/5', '/player/5/': '/player/5', '/team?id=//evil.test': '/account',
  })) {
    const res = await at(old);
    assert.deepEqual([res.status, res.headers.get('location')], [302, `https://mohbase.com${short}`], old);
  }
  for (const path of ['/nothing', '/constructor', '/player/x', '/clan/5/secret', '/clan', '/ladder.html', '/breakthrough', '/team/x']) {
    const res = await at(path);
    assert.equal(res.status, 404, path);
    assert.match(await res.text(), /data-page="404"/, path);
  }
  for (const path of ['/data/nothing.json', '/img/nothing.png']) assert.equal(await (await at(path)).text(), 'Not found', path);
  for (const host of ['www.mohbase.com', 'clanbase-remake.clanbasemoh.workers.dev']) assert.equal((await at('/player/5?a=b', host)).headers.get('location'), 'https://mohbase.com/player/5?a=b');
  // None of the pages or scripts still uses an old one
  const dir = new URL('../mockups/', import.meta.url), mockups = ['ladder.html', 'clan.html', 'match.html', 'player.html'];
  for (const f of readdirSync(dir).filter((x) => /\.(js|html)$/.test(x) && !mockups.includes(x))) {
    assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /(href="|href = [`']|replace\([`'])(\.\/|[a-z-]+[?#"'`])/, f);
  }
  // Cloudflare sends a page past the worker, so without versions (site.js), unless its address is in this list
  const first = JSON.parse(readFileSync(new URL('./wrangler.toml', import.meta.url), 'utf8').match(/run_worker_first = (\[[^\]]*\])/)[1]);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.html') && !mockups.includes(x) && x !== 'index.html')) {
    const path = `/${f.slice(0, -5)}`;
    assert.ok(first.some((x) => x === path || (x.endsWith('*') && path.startsWith(x.slice(0, -1)))), `${path} is not in run_worker_first`);
  }
});

test('sessions end at log out and after 90 days', async () => {
  const a = await login('22222'), again = await login('22222');
  await a.ok('logout', {});
  assert.equal((await a.ok('me')).user, null);
  assert.ok((await again.ok('me')).user);
  clock += 91 * DAY;
  assert.equal((await again.ok('me')).user, null);
});

test('changes need a log in and must come from the site itself', async () => {
  const a = await login('22222');
  assert.equal((await call('clans', { body: { name: 'Alpha' } })).status, 401);
  for (const origin of [null, 'https://evil.test']) {
    assert.equal((await call('clans', { cookie: a.cookie, body: { name: 'Alpha' }, origin })).status, 403);
  }
  assert.equal((await call('clans', { cookie: a.cookie, method: 'DELETE' })).status, 405);
});

// ---------- who you are
test('logging in creates no account: you choose an old player or create one', async () => {
  const a = await login('22222', { fresh: true });
  const me = await a.ok('me');
  assert.equal(me.user.ready, false);
  for (const [path, body] of [['clans', { name: 'Alpha' }], ['me', { nick: 'x' }], ['clans/join', { token: 'x' }], ['wars', {}]]) {
    assert.match(await a.no(403, path, body), /Choose your player/);
  }
  await a.no(400, 'account', { nick: ' ' });
  await a.ok('account', { nick: 'Newcomer', country: 'Belgium' });
  assert.equal((await a.ok('me')).user.nick, 'Newcomer');
  await a.no(409, 'account', { nick: 'Again' });
  await a.ok('clans', { name: 'Alpha' });
});

test('an old player is yours once the admin approves, with its nick and country', async () => {
  const admin = await login('11111');
  const [a, b] = [await login('22222', { fresh: true }), await login('33333', { fresh: true })];
  await a.ok('request', { player: PSTN, note: 'We played kO in 2005' });
  await b.ok('request', { player: PSTN });
  assert.equal((await a.ok('me')).user.ready, false, 'asking is not enough');
  await a.no(403, 'clans', { name: 'Alpha' });
  await a.no(403, 'admin/request', { player: PSTN, user: a.id, approve: true });
  await a.no(409, 'request', { player: PSTN });

  assert.equal((await admin.ok('me')).user.todo, 2);
  const [first] = (await admin.ok('admin')).requests;
  assert.deepEqual([first.player_id, first.discord, first.note], [PSTN, 'user22222', 'We played kO in 2005']);
  await admin.ok('admin/request', { player: PSTN, user: a.id, approve: true });
  const me = await a.ok('me');
  assert.deepEqual([me.user.ready, me.user.nick, me.user.country, me.players, me.requests], [true, 'pstN', 'Canada', [PSTN], []]);
  assert.equal((await b.ok(`player?id=${PSTN}`)).user.nick, 'pstN');
  await a.ok('me', { nick: 'pstN again', country: '' });
  assert.equal((await b.ok(`player?id=${PSTN}`)).user.nick, 'pstN again', 'the old page goes by the nick used today');
  assert.deepEqual((await b.ok('nicks')).nicks, [[PSTN, 'pstN again']]);
  assert.deepEqual((await b.ok('nicks')).fresh.map((r) => r[0]), [`user:${admin.id}`], 'who has an account without an old page');
  assert.equal((await b.ok(`player?id=user:${admin.id}`)).user.nick, 'user11111', 'someone new has a page too');
  assert.equal((await b.ok(`player?id=user:${b.id}`)).user, null, 'but not before choosing');
  assert.equal((await b.ok(`player?id=user:${a.id}`)).old, PSTN, 'which leads to the old one once they have it back');
  await a.ok('me', { nick: 'pstN', country: 'Canada' });

  // the other one who asked is refused, and still has to choose
  const other = await b.ok('me');
  assert.deepEqual([other.user.ready, other.requests], [false, [{ player_id: PSTN, refused: 1 }]]);
  await b.no(409, 'request', { player: PSTN });
});

test('a refused request can not be repeated, a withdrawn one can', async () => {
  const admin = await login('11111');
  const a = await login('22222', { fresh: true });
  await a.ok('request', { player: PSTN });
  await a.ok('request/withdraw', { player: PSTN });
  await admin.no(404, 'admin/request', { player: PSTN, user: a.id, approve: true });
  await a.ok('request', { player: PSTN });
  await admin.ok('admin/request', { player: PSTN, user: a.id, approve: false });
  await a.ok('request/withdraw', { player: PSTN });
  assert.match(await a.no(409, 'request', { player: PSTN }), /did not approve/);
  await a.no(404, 'request', { player: 'hid:1' });
  await a.no(404, 'request', { player: '../x' });
  await a.no(400, 'request', { player: BOOMER, note: 'x'.repeat(301) });
});

test('an old page that moved to another player leads to that player', async () => {
  const admin = await login('11111');
  const [a, b] = [await login('22222', { fresh: true }), await login('33333', { fresh: true })];
  env.ASSETS = { fetch: async (req) => (new URL(req.url).pathname === '/data/p/7.json' ? Response.json({ 'pid:7': { moved: PSTN } }) : assets.fetch(req)) };
  await a.ok('request', { player: 'pid:7' });
  await admin.ok('admin/request', { player: PSTN, user: a.id, approve: true });
  const me = await a.ok('me');
  assert.deepEqual([me.user.nick, me.players], ['pstN', [PSTN]]);
  await b.no(409, 'request', { player: 'pid:7' }); // the same person's page, already given back
});

test('a personal link or a request made before its page was joined into another gives that other page', async () => {
  const admin = await login('11111');
  const page = (P) => { env.ASSETS = { fetch: async (req) => (new URL(req.url).pathname === '/data/p/7.json' ? Response.json({ 'pid:7': P }) : assets.fetch(req)) }; };
  const alone = { nick: 'other', country: null, nicks: [], games: ['aa'], clans: [] };
  const link = async (player, nick) => (await admin.ok('admin/invite', { player, nick })).link.split('#invite=')[1];
  const owner = async () => (await admin.ok(`player?id=${PSTN}`)).user?.nick;

  page(alone);
  const [a, b] = [await login('22222', { fresh: true }), await login('33333', { fresh: true })];
  const [old, main] = [await link('pid:7', 'other'), await link(PSTN, 'pstN')];
  await b.ok('request', { player: 'pid:7' });
  page({ moved: PSTN });
  assert.equal((await a.ok('invite', { token: old })).player, PSTN);
  const me = await a.ok('me');
  assert.deepEqual([me.user.nick, me.players, await owner()], ['other', [PSTN], 'other']);
  await b.no(404, 'invite', { token: main }); // both links are used up
  assert.deepEqual((await b.ok('me')).requests.map((r) => r.refused), [1], 'who else asked for it is refused');

  await admin.ok('admin/unclaim', { player: PSTN });
  page(alone);
  const d = await login('44444', { fresh: true });
  await d.ok('request', { player: 'pid:7' });
  page({ moved: PSTN });
  await admin.ok('admin/request', { player: 'pid:7', user: d.id, approve: true });
  const now = await d.ok('me');
  assert.deepEqual([now.user.nick, now.players, now.requests], ['pstN', [PSTN], []]);
});

test('a personal link gives an old account at log in, without choosing or approval, once', async () => {
  const admin = await login('11111');
  const [a, b] = [await login('22222', { fresh: true }), await login('33333', { fresh: true })];
  const link = async (body) => (await admin.ok('admin/invite', { ...body, replace: true })).link.split('#invite=')[1];
  await a.no(403, 'admin/invite', { player: PSTN, nick: 'pstN' });
  await admin.no(404, 'admin/invite', { player: 'hid:1', nick: 'x' });
  await admin.no(400, 'admin/invite', { player: PSTN, nick: ' ' });
  const old = await link({ player: PSTN, nick: 'pstN' });
  assert.deepEqual(await admin.ok('admin/invite', { player: PSTN, nick: 'pstN' }), { status: 200, open: 'pstN' }, 'a sent link is not replaced by accident');
  const token = await link({ player: PSTN, nick: 'PositioN' });
  assert.ok(!JSON.stringify(env.DB.sql.prepare('SELECT * FROM invites').all()).includes(token), 'only its hash is stored');
  assert.ok(!JSON.stringify(await admin.ok('admin')).includes(token));
  await a.no(404, 'invite', { token: old }); // replaced by the newer one
  assert.equal((await (await call('invite/peek', { body: { token } })).json()).nick, 'PositioN');
  assert.equal((await call('invite', { body: { token } })).status, 401);
  await b.ok('request', { player: PSTN });
  await a.ok('invite', { token });
  const me = await a.ok('me');
  assert.deepEqual([me.user.ready, me.user.nick, me.user.country, me.players], [true, 'PositioN', 'Canada', [PSTN]]);
  await b.no(404, 'invite', { token });
  assert.equal((await b.ok('me')).requests[0].refused, 1);
  await admin.no(409, 'admin/invite', { player: PSTN, nick: 'pstN' });
});

test('everyone in an old clan can make a personal link for its old members, nobody else', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333', { fresh: true }), await login('44444')];
  const path = `clans/${ICR}/old-invite`;
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  await x.no(403, path, { player: BOOMER });
  await x.ok('clans/join', { token: (await a.ok(`clans/${ICR}`)).clan.join });
  assert.equal((await x.ok(`clans/${ICR}`)).role, 'member');
  await x.no(400, path, { player: 'hid:1' });
  await x.no(409, path, { player: PSTN });
  const { link } = await x.ok(path, { player: BOOMER, nick: 'Something else' });
  assert.notEqual((await a.ok(path, { player: BOOMER })).open, 'Something else', 'by its own nick; not replaced by accident');
  await b.ok('invite', { token: link.split('#invite=')[1] });
  assert.deepEqual((await b.ok('me')).players, [BOOMER]);
  await x.ok(`clans/${ICR}/leave`, {});
  await x.no(403, path, { player: 'hid:2160278' });
  await a.ok(`clans/${ICR}/member`, { player: 'hid:2160278', do: 'remove' });
  await a.no(400, path, { player: 'hid:2160278' }); // kicked
});

test('which old players are back, and as whom', async () => {
  const [admin, a] = [await login('11111'), await login('22222', { fresh: true })];
  await become(a, admin, PSTN);
  const back = async () => (await (await call('clans')).json()).back; // for everyone: the lists of old clans show today's nick
  assert.deepEqual(await back(), [[PSTN, a.id, 'pstN', (await a.ok('me')).user.country]]);
  await a.ok('me', { nick: 'pstN today', country: 'Canada' });
  assert.deepEqual(await back(), [[PSTN, a.id, 'pstN today', 'Canada']]);
  await a.ok('me', { nick: 'pstN', country: 'Canada' });
});

test('personal links expire, can be withdrawn, and add to an account that exists', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333', { fresh: true })];
  const link = async (player, nick) => (await admin.ok('admin/invite', { player, nick })).link.split('#invite=')[1];
  const gone = await link(PSTN, 'pstN');
  await admin.ok('admin/uninvite', { player: PSTN });
  await a.no(404, 'invite', { token: gone });
  await a.ok('invite', { token: await link(PSTN, 'pstN') });
  assert.deepEqual([(await a.ok('me')).user.nick, (await a.ok('me')).players], ['user22222', [PSTN]], 'keeps their own nick');
  const token = await link(BOOMER, 'boomeR');
  await a.ok('me', { nick: 'BOOMER' }); // taken in the meantime: they get the old page's own nick
  await b.ok('invite', { token });
  assert.equal((await b.ok('me')).user.nick, '(-o-) Ninjask #291');
  await admin.ok('admin/unclaim', { player: BOOMER });
  const late = await link(BOOMER, 'bmz');
  clock += 31 * DAY;
  await b.no(404, 'invite', { token: late });
});

test('players change their nick, the admin can too, and nobody takes a nick in use', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  await a.ok('me', { nick: 'BrianDJ', country: 'Netherlands' });
  assert.equal((await a.ok('me')).user.nick, 'BrianDJ');
  await a.ok('me', { nick: 'BRIANDJ', country: 'Netherlands' }); // one's own, written another way
  assert.match(await b.no(409, 'me', { nick: 'briandj' }), /already uses/);
  assert.match(await (await login('44444', { fresh: true })).no(409, 'account', { nick: 'BrianDJ' }), /already uses/);
  await b.no(400, 'me', { nick: '  ' });
  await b.no(403, 'admin/user', { id: a.id, nick: 'Silly' });
  await admin.no(409, 'admin/user', { id: b.id, nick: 'BrianDJ' });
  await admin.ok('admin/user', { id: b.id, nick: 'Raven' });
  assert.equal((await b.ok('me')).user.nick, 'Raven');
});

test('a player with an account can add more old accounts, and keeps their nick', async () => {
  const [admin, a] = [await login('11111'), await login('22222')];
  await a.ok('me', { nick: 'Mine', country: 'Belgium' });
  await become(a, admin, PSTN);
  await become(a, admin, BOOMER);
  const me = await a.ok('me');
  assert.deepEqual([me.user.nick, me.user.country, me.players.length], ['Mine', 'Belgium', 2]);
  const P = Object.keys(JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/p/3.json`))).text())).slice(0, 4);
  for (const player of P.slice(0, 3)) await a.ok('request', { player });
  await a.no(400, 'request', { player: P[3] }); // three at a time
});

test('the admin gets an old account at once, and can take accounts back', async () => {
  const admin = await login('11111', { fresh: true });
  await admin.ok('request', { player: PSTN });
  assert.equal((await admin.ok('me')).user.nick, 'pstN');
  const a = await login('22222', { fresh: true });
  await become(a, admin, BOOMER);
  await a.no(403, 'admin/unclaim', { player: PSTN });
  await admin.ok('admin/unclaim', { player: BOOMER });
  const me = await a.ok('me');
  assert.deepEqual([me.user.ready, me.user.nick, me.players], [false, 'user22222', []], 'chooses again');
  await a.ok('request', { player: BOOMER });
});

test('the other nicknames people can search for are those of the current archive', async () => {
  const file = await (await assets.fetch(new Request(`${SITE}/old-nicks.json`))).json();
  assert.deepEqual(file, oldNicks(), 'run: node backend/extract.mjs');
  const facts = await (await assets.fetch(new Request(`${SITE}/clan-facts.json`))).json();
  assert.deepEqual(facts, clanFacts(), 'run: node backend/extract.mjs');
  assert.ok(facts.awards[164499].length > 5 && facts.awards[164499].every((a) => /MoH|Objective|Realism|Deathmatch|TDM/i.test(a[1])), 'no awards for other games on a player\'s page');
  assert.deepEqual(await (await assets.fetch(new Request(`${SITE}/old-standings.json`))).json(), JSON.parse(JSON.stringify(oldStandings())), 'run: node backend/extract.mjs');
  assert.equal(await (await assets.fetch(new Request(`${SITE}/sitemap.txt`))).text(), sitemap(), 'run: node backend/extract.mjs');
  assert.equal(DATA_V, dataVersion(), 'the data has changed, run: node backend/extract.mjs');
  assert.ok(file[BOOMER].includes('boomeR'));
});

test('someone who logs in but never chooses is forgotten after a week', async () => {
  const admin = await login('11111');
  await login('22222', { fresh: true });
  const b = await login('33333', { fresh: true });
  await b.ok('request', { player: PSTN });
  clock += 8 * DAY;
  await worker.scheduled({}, env);
  assert.deepEqual(env.DB.sql.prepare('SELECT discord_id FROM users ORDER BY id').all().map((u) => u.discord_id), ['11111', '33333']);
  await admin.ok('admin/request', { player: PSTN, user: b.id, approve: false }); // answered late, still seen
  clock += 6 * DAY;
  await worker.scheduled({}, env);
  assert.equal((await b.ok('me')).requests[0].refused, 1);
  clock += 2 * DAY;
  await worker.scheduled({}, env);
  assert.equal((await b.ok('me')).user, null);
});

test('no admin exists while OWNER_DISCORD_ID is not set', async () => {
  delete env.OWNER_DISCORD_ID;
  await (await login('11111')).no(403, 'admin');
});

// ---------- old clans
test('a member the admin added does not run the clan, but they or an old member can take it over', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333'), await login('44444')];
  await become(a, admin, PSTN);
  env.DB.sql.exec(`INSERT INTO clans (id, name, join_token, created) VALUES (${ICR}, 'inCredible Gaming', 'made-by-hand', 1);
    INSERT INTO members (clan_id, user_id, leader, joined) VALUES (${ICR}, ${x.id}, 0, 1)`);
  const [k] = (await a.ok(`clans?ids=${ICR}`)).clans;
  assert.deepEqual([k.taken, k.led], [1, 0]);
  await x.no(403, `clans/${ICR}`, { name: 'Mine now' });
  await b.no(403, 'clans/take', { id: ICR });
  await a.ok('clans/take', { id: ICR });
  assert.deepEqual((await a.ok(`clans/${ICR}`)).members.map((m) => [m.id, m.leader]), [[a.id, 1], [x.id, 0]]);
  await x.no(409, 'clans/take', { id: ICR });

  await admin.ok(`clans/${MQ}/add`, { player: `user:${x.id}` });
  await b.no(403, 'clans/take', { id: MQ });
  assert.equal((await x.ok('me')).clans.find((k) => k.id === MQ).leaders, 0);
  await x.ok('clans/take', { id: MQ });
  assert.equal((await x.ok(`clans/${MQ}`)).role, 'leader');
  assert.ok((await x.ok(`clans/${MQ}`)).ladders.some((s) => s.active), 'on the ladders it played, as with an old member');
});

test('an old member takes over an old clan, with its old rating; others need its link', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333'), await login('44444')];
  await become(a, admin, PSTN);
  await become(b, admin, BOOMER);
  await x.no(403, 'clans/take', { id: ICR });
  assert.equal((await a.ok('clans/take', { id: 1556699 })).id, ICR, 'a merged account leads to the clan it was merged into');
  await b.no(409, 'clans/take', { id: ICR });
  await b.no(403, `clans/${ICR}/ladder`, { lid: 560, on: true });

  const L = await (await assets.fetch(new Request(`${SITE}/data/l/560.json`))).json();
  const old = L.all.find((r) => r[1] === ICR);
  const s = await standing(a, 560, ICR);
  assert.ok(old, 'the archive ranks this clan');
  assert.deepEqual([s.rating, s.w, s.l, s.d], old.slice(5, 9));
  await b.no(403, `clans/${ICR}`, { name: 'Other name' });
  await a.ok(`clans/${ICR}`, { name: 'Other name', tag: 'on', country: 'Belgium' });
  assert.deepEqual((({ name, tag, country }) => [name, tag, country])((await b.ok(`clans/${ICR}`)).clan), ['Other name', 'on', 'Belgium'], 'its leader renames an old clan too');
  assert.equal((await b.ok('clans')).clans.find((k) => k.id === ICR).name, 'Other name', 'everywhere');

  const link = (await a.ok(`clans/${ICR}`)).clan.join;
  assert.equal((await b.ok(`clans/${ICR}`)).clan.join, undefined, 'only leaders see the join link');
  await x.ok('clans/join', { token: link });
  assert.equal((await x.ok(`clans/${ICR}`)).role, 'member');
});

test('a leader puts Discord, YouTube, a website and IRC on the clan’s page, or takes them off', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  await become(a, admin, PSTN);
  await become(b, admin, BOOMER);
  await a.ok('clans/take', { id: ICR });
  const k = { name: 'inCredible Gaming', tag: 'x', country: 'Belgium' }, facts = async () => (await b.ok(`clans/${ICR}`)).clan.facts;
  assert.deepEqual(await facts(), {}, 'what ClanBase had until then');
  await b.no(403, `clans/${ICR}`, { ...k, facts: { site: 'https://example.com' } });
  for (const [what, put, kept] of [['discord', 'discord.gg/abc', 'https://discord.gg/abc'], ['discord', 'https://discord.com/invite/abc', 'https://discord.com/invite/abc'],
    ['youtube', '@ttommeh', 'https://www.youtube.com/@ttommeh'], ['youtube', 'https://youtu.be/abc', 'https://youtu.be/abc'], ['site', 'http://example.com:8080/a?b=c', 'http://example.com:8080/a?b=c'], ['irc', ' #x ', '#x']]) {
    await a.ok(`clans/${ICR}`, { ...k, facts: { [what]: put } });
    assert.equal((await facts())[what], kept);
  }
  const all = { discord: 'https://discord.com/invite/abc', irc: '#x', site: 'http://example.com:8080/a?b=c', youtube: 'https://youtu.be/abc' };
  await a.ok(`clans/${ICR}`, k);
  assert.deepEqual(await facts(), all, 'a change of something else keeps them');
  for (const [what, bad] of [...['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'hello', 'two words.com', 'https://me:pass@example.com', 'https://1.2.3.4', `https://example.com/${'x'.repeat(200)}`].map((x) => ['site', x]),
    ['discord', 'https://example.com/discord.gg/abc'], ['discord', 'https://discord.gg.example.com/abc'], ['discord', 'https://discord.gg'], ['discord', 'javascript:alert(1)'], ['youtube', 'https://discord.gg/abc'], ['youtube', 'https://www.youtube.com/'],
    ['modified', ''], ['irc', 'x'.repeat(61)], ['name', 'x'], ['constructor', 'x']]) await a.no(400, `clans/${ICR}`, { ...k, facts: { [what]: bad } });
  assert.deepEqual(await facts(), all);
  await admin.ok(`clans/${ICR}`, { ...k, facts: { irc: '', site: null } });
  assert.deepEqual(await facts(), { discord: all.discord, irc: '', youtube: all.youtube }, 'off the page, and ClanBase’s own back');
  await a.ok(`clans/${ICR}/kill`, {});
  assert.deepEqual((await b.ok(`clans/${ICR}`)).clan.facts, {});
});

const MQ = 631365, EMPEROR = 'hid:2160278'; // -move Quickly!-, ranked on all three ladders; also in inCredible Gaming
const on = async (who, clan) => Object.fromEntries((await who.ok(`clans/${clan}`)).ladders.map((s) => [s.lid, s.active]));

test('an old clan is on the ladders it played as soon as someone takes it over', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  await become(a, admin, EMPEROR);
  await a.ok('clans/take', { id: MQ });
  assert.deepEqual(await on(a, MQ), { 560: 1, 588: 1, 595: 1, 898: 1 });
  for (const [lid, want] of Object.entries(oldStandings())) {
    const s = await standing(a, lid, MQ);
    assert.deepEqual([s.rating, s.w, s.l, s.d, s.streak], want[MQ]);
  }
  const B = await clanOf(b, 'Bravo');
  await b.ok('wars', dare(B, MQ)); // can be challenged at once
  assert.deepEqual(await on(b, B), { 595: 1 }, 'a new clan only plays where it joined');
});

test('a hidden rating keeps its place, and a missing record is counted from the saved matches', async () => {
  const c = { env, url: new URL(SITE) };
  const get = async (id, lid) => archiveStanding(c, await archiveClan(c, id), lid);
  const all = JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/l/595.json`))).text()).all;
  const i = all.findIndex((r) => r[1] === 1740064); // PURE!, first when its last ranking was saved
  assert.equal(all[i][5], null);
  assert.equal((await get(1247512, 595)).rating, 1900, 'Team VaKarM: what number 2 had, as the ranking shows it');
  const first = (await get(1740064, 595)).rating; // what number 2 had that day, in its place between the others
  assert.ok(first >= all[i + 1][5] && first <= all[i - 1][5], `${all[i - 1][5]} ${first} ${all[i + 1][5]}`);
  const forte = await get(9000001, 560);
  assert.equal(forte.rating, 1612);
  assert.ok(forte.w + forte.l + forte.d > 50, JSON.stringify(forte));
  assert.equal(await get(1617925, 560), null, 'deathz never played Objective Default');
});

test('ScrimBase: its clans, players and matches are in the archive, and lead to each other', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
  const files = new Map(), data = (f) => files.get(f) || files.set(f, read(`mockups/data/${f}.json`)).get(f);
  const clan = (id) => { const C = data(`c/${id % 500}`)[id]; return C?.merged_into ? clan(C.merged_into) : C; };
  const canonId = (id) => { const C = id && data(`c/${id % 500}`)[id]; return C?.merged_into ? canonId(C.merged_into) : id; };
  const player = (id) => { const P = data(`p/${id.slice(4) % 200}`)[id]; return P?.moved ? player(P.moved) : P; };
  const S = read('tools/scrimbase.json'), ids = read('tools/scrimbase_ids.json');
  for (const kind of Object.values(ids)) assert.equal(new Set(Object.values(kind)).size, Object.keys(kind).length, 'one id each');
  for (const id of [9000001, ICR, 1276714, 1771341]) assert.ok(!S.clans[id] && !clan(id).matches.some((m) => m[0] >= 50000000 && m[0] < 100000000), `${id} stays as it was, by request`);
  for (const [id, k] of Object.entries(S.clans)) {
    const C = clan(id);
    assert.ok(C.matches.length >= (k.new ? 5 : 1) || !k.new, k.name);
    for (const [who, nick] of k.members) {
      assert.ok(player(who).clans.some((c) => clan(c.cid) === C), `${nick} has ${C.name} on their page`);
      assert.ok(C.roster.some((r) => r[0] && player(r[0]) === player(who)), `${nick} is on the list of ${C.name}`);
    }
  }
  for (const m of S.matches) {
    m.c.forEach((id, i) => { if (id) assert.ok(clan(id), m.n[i]); if (m.own[i] && m.lid) assert.ok(clan(id).matches.some((x) => x[0] === m.id), `${m.id} on ${m.n[i]}`); });
    if (!m.lid) continue;
    const M = data(`m/${m.id % 1000}`)[m.id];
    assert.deepEqual([M.lid, M.s1, M.s2, M.c1, M.c2].map((x) => x ?? null), [m.lid, ...m.s, ...m.c.map(canonId)].map((x) => x ?? null));
    for (const line of M.cup?.lineups || []) for (const [nick, who] of line.players) if (who) assert.ok(player(who), nick);
  }
  for (const lid of [560, 588, 595, 898]) {
    const L = data(`l/${lid}`);
    assert.equal(Object.values(L.match_years).reduce((a, b) => a + b, 0), Object.keys(L.match_years).reduce((n, y) => n + data(`lm/${lid}-${y}`).length, 0));
    assert.equal(new Set(L.all.map((r) => r[1])).size, L.all.length, 'every clan once');
  }
});

test('ScrimBase\'s cups of 2020 have a page, their matches are with both clans, and the awards lead to them', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../mockups/data/${f}.json`, import.meta.url), 'utf8'));
  const clan = (id) => read(`c/${id % 500}`)[id], names = read('ladders'), index = read('index').ladders;
  for (const cup of JSON.parse(readFileSync(new URL('../tools/scrimbase_cups.json', import.meta.url), 'utf8'))) {
    const L = read(`l/${cup.lid}`), rows = read(`lm/${cup.lid}-2020`);
    assert.deepEqual([names[cup.lid][0], L.match_total, rows.length, index.find((x) => x.id === cup.lid).matches], [cup.name, ...Array(3).fill(cup.matches.length)]);
    assert.equal(L.snaps.length ? L.snaps[0].rows.length : 0, Object.values(cup.groups).flat().length);
    for (const [place, cid] of L.top) {
      const award = clan(cid).awards.find((a) => a[2] === cup.name && a[1] === 'Premier');
      if (cid !== 9000001) assert.deepEqual([award[3], award[5]], [cup.lid, ['1st', '2nd', '3rd'][place - 1]]); // Forte's page stays as it was
    }
    for (const r of rows) {
      const M = read(`m/${r[0] % 1000}`)[r[0]];
      assert.deepEqual([M.lid, M.c1, M.c2, M.s1, M.s2, M.result], [cup.lid, r[2], r[4], r[6], r[7], r[8]]);
      for (const cid of [M.c1, M.c2]) if (cid && cid !== 9000001) assert.ok(clan(cid).matches.some((m) => m[0] === r[0]), `${cid} ${r[0]}`);
    }
  }
  assert.ok(!clan(9000001).matches.some((m) => m[2] >= 9100001));
});

test('match list report flags only light up when a written report or comments exist', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../mockups/data/${f}.json`, import.meta.url), 'utf8'));
  // Ladder 2166 has warinfo boilerplate only (no written reports or comments): all Report flags must be 0
  const cup2166 = read('lm/2166-2005');
  assert.ok(cup2166.length > 0 && cup2166.every((r) => r[10] === 0), '2166 generic warinfo rows should not be flagged as reports');
  // Ladder 560 (2005): check bitmask against actual match shard contents (report=1, comments=2, lineups=4 only when 1|2)
  const lad560 = read('lm/560-2005');
  let sawFlagged = 0, sawLineupsOnly = 0;
  for (const r of lad560) {
    const M = read(`m/${r[0] % 1000}`)[r[0]];
    const c = M?.cup || {};
    const hasReport = Boolean(c.report || c.reports?.length);
    const hasComments = Boolean(c.comments?.length || c.talk);
    const hasLineups = Boolean(c.lineups?.some((s) => s.players?.length));
    const expected = hasReport || hasComments ? ((hasReport ? 1 : 0) | (hasComments ? 2 : 0) | (hasLineups ? 4 : 0)) : 0;
    assert.equal(r[10], expected, `match ${r[0]} report flag`);
    if (expected) sawFlagged += 1;
    if (hasLineups && !hasReport && !hasComments) sawLineupsOnly += 1;
  }
  assert.ok(sawFlagged > 0, '560-2005 should still have real reports/comments flagged');
  // Check ScrimBase ladder matches (lineups-only stay 0; matches with ScrimBase comments get flag 2 or 6)
  const scrim2017 = read('lm/560-2017');
  let sawScrimLineupsOnly = 0, sawScrimComments = 0;
  for (const r of scrim2017) {
    const M = read(`m/${r[0] % 1000}`)[r[0]];
    const c = M?.cup || {};
    const hasReport = Boolean(c.report || c.reports?.length);
    const hasComments = Boolean(c.comments?.length || c.talk);
    const hasLineups = Boolean(c.lineups?.some((s) => s.players?.length));
    const expected = hasReport || hasComments ? ((hasReport ? 1 : 0) | (hasComments ? 2 : 0) | (hasLineups ? 4 : 0)) : 0;
    assert.equal(r[10], expected, `scrimbase match ${r[0]} report flag`);
    if (hasLineups && !hasReport && !hasComments) sawScrimLineupsOnly += 1;
    if (hasComments) sawScrimComments += 1;
  }
  assert.ok(sawLineupsOnly + sawScrimLineupsOnly > 0, 'lineups-only matches remain unflagged in Report column');
  assert.ok(sawScrimComments > 0, 'ScrimBase matches with comments are flagged');
  // report_years metadata on ladder/cup JSON drives the "With reports" toggle
  assert.equal(read('l/2166').report_years, undefined, '2166 has no report_years');
  const ry560 = read('l/560').report_years;
  assert.equal(ry560['2005'], sawFlagged, '560-2005 report_years matches flagged count');
  assert.equal(ry560['2017'], sawScrimComments, '560-2017 report_years matches ScrimBase comment count');
  assert.equal(Object.values(read('l/595').report_years).reduce((a, b) => a + b, 0), 3900);
  // Clan shards carry sparse C.reports maps for clan /matches views
  assert.equal(read(`c/${404889 % 500}`)[404889].reports, undefined, '404889 has no reports');
  const repMatch = lad560.find((r) => r[10] > 0);
  for (const cid of [repMatch[2], repMatch[4]]) {
    const C = read(`c/${cid % 500}`)[cid];
    if (C && !C.merged_into && C.matches.some((m) => m[0] === repMatch[0])) {
      assert.equal(C.reports?.[repMatch[0]], repMatch[10], `clan ${cid} carries report flag for match ${repMatch[0]}`);
    }
  }
});

test('the cups of 2025 are with the clans that won them, and with who played in them', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../mockups/${f}.json`, import.meta.url), 'utf8'));
  const clan = (id) => read(`data/c/${id % 500}`)[id], player = (id) => read(`data/p/${id.slice(4) % 200}`)[id];
  const facts = read('clan-facts'), icons = read('data/cups'), [KNIGHTS, FORTE, QUINAS] = [1771341, 9000001, 9001001];
  const won = (id) => clan(id).awards.filter((a) => a[4] === '2025').map((a) => [a[2], a[5]]);
  assert.deepEqual(won(KNIGHTS), [['MoHAA Spring Cup 2025 - Default', '1st'], ['MoHAA Cup 2025 - Objective Realism', '1st']]);
  assert.deepEqual(won(FORTE), [['MoHAA Spring Cup 2025 - Default', '2nd']]);
  assert.deepEqual(won(QUINAS), [['MoHAA Cup 2025 - Objective Realism', '2nd']]);
  const forteCups = clan(FORTE).awards.filter((a) => a[0]?.startsWith('smallcup')).map((a) => [a[2], a[5]]);
  assert.deepEqual(forteCups, [
    ['MoHAA Spring Cup 2025 - Default', '2nd'],
    ['MoHAA MGL Fall 2021 - Default', '1st'],
    ['MoHAA MGL Spring 2021 - Default', '2nd'],
    ['MoHAA MGL Spring 2021 - Realism', '2nd'],
    ['MoHAA Summer Cup 2020 - Default', '1st'],
  ]);
  for (const id of [KNIGHTS, FORTE, QUINAS]) {
    assert.equal(facts.awards[id].filter((a) => a[4] === '2025').length, won(id).length, 'on the players\' pages too');
    assert.match(icons[id][1], /MoHAA (?:Spring )?Cup 2025/);
  }
  assert.deepEqual(clan(QUINAS).roster.map((r) => r[1]), ['rage^', 'nash', 'striker', 'snizzle']);
  const fourKings = clan(1750854);
  assert.deepEqual(icons[1750854], ['smallcup.gif', 'Winner EuroCup XVI - CS:Source']);
  assert.ok(fourKings.awards.some((a) => a[0] === 'smallcup.gif' && a[2] === 'EuroCup XVI - CS:Source' && a[4] === '2008'));
  assert.deepEqual(fourKings.roster.map((r) => r[1]), ['jeNuwiN', 'madSpunK', 'mh', 'monkE', 'ShaQ', 'ZaG', 'NicholaisoN']);
  for (const [id] of clan(QUINAS).roster) assert.ok(player(id).clans.some((c) => c.cid === QUINAS), `${id} has Quinas on their page`);
  // Who was in The Knights on ClanBase only gets a cup of 2025 when they played in it (playerBoxes in archive.js goes by the last year)
  const lately = clan(KNIGHTS).roster.filter((r) => player(r[0]).clans.find((c) => c.cid === KNIGHTS).last > '2014').map((r) => r[0]);
  assert.deepEqual(lately.sort(), ['hid:2612606', 'hid:3047641']);
});

test('a clan lists a person once, also with another sign in their nick on an older page', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
  const pages = new Map(), page = (id) => { const n = Number(id.slice(4)) % 200; return (pages.get(n) || pages.set(n, read(`mockups/data/p/${n}.json`)).get(n))[id]; };
  for (const [gone, kept] of ['same_members', 'same_players', 'named_players'].flatMap((list) => Object.entries(read(`tools/${list}.json`)))) {
    const to = page(gone).moved;
    assert.ok(to && !page(to).moved, `${gone} leads to a page`);
    assert.equal(to, page(kept).moved || kept, gone);
  }
  for (const f of readdirSync(new URL('../mockups/data/c/', import.meta.url))) {
    for (const [cid, C] of Object.entries(read(`mockups/data/c/${f}`))) {
      const ids = (C.roster || []).map((r) => r[0]).filter(Boolean);
      assert.equal(new Set(ids).size, ids.length, `clan ${cid} lists someone twice`);
    }
  }
  const princey = read(`mockups/data/c/${503584 % 500}.json`)[503584].roster.filter((r) => /princey/i.test(r[1]));
  assert.deepEqual(princey.map((r) => [r[0], r[11]]), [['hid:2532270', 1]]);
});

test('a ladder its leader left stays off, also after the clan changes hands; one that went off with the clan comes back', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  await a.ok(`clans/${ICR}/ladder`, { lid: 595, on: false });
  await a.ok(`clans/${ICR}/leave`, {});
  assert.deepEqual(await on(a, ICR), { 560: 0, 588: 0, 595: 0, 898: 0 }, 'nobody runs it');
  await become(b, admin, BOOMER);
  await b.ok('clans/take', { id: ICR });
  assert.deepEqual(await on(b, ICR), { 560: 1, 588: 1, 595: 0, 898: 1 });
  await b.ok(`clans/${ICR}/kill`, {});
  await b.ok('clans/take', { id: ICR });
  assert.deepEqual(await on(b, ICR), { 560: 1, 588: 1, 595: 0, 898: 1 });
  await b.ok(`clans/${ICR}/ladder`, { lid: 595, on: true });
  assert.equal((await standing(b, 595, ICR)).rating, oldStandings()[595][ICR][0]);
});

test('someone back in two old clans has both on their ladders', async () => {
  const [admin, a] = [await login('11111'), await login('22222')];
  await become(a, admin, EMPEROR);
  await a.ok('clans/take', { id: MQ });
  await a.ok('clans/take', { id: ICR });
  const [first, second] = [await on(a, MQ), await on(a, ICR)];
  assert.deepEqual([first[560], second[560], second[595]], [1, 1, 1]);
});

test('2on2 and 3on3 are one ladder', async () => {
  const { a, b, A, B } = await pair();
  for (const [who, clan] of [[a, A], [b, B]]) await who.ok(`clans/${clan}/ladder`, { lid: 898, on: true });
  await a.no(400, 'wars', dare(A, B, { lid: 898, size: 4 }));
  await a.no(400, `clans/${A}/ladder`, { lid: 2248, on: true }); // the old 3on3 ladder's own id
  const { id } = await a.ok('wars', dare(A, B, { lid: 898, size: 3 }));
  assert.equal((await b.ok(`wars/${id}`)).ladder.name, 'Objective Realism 2on2 & 3on3');
  // The Knights were in both: the higher rating, 1462 in 3on3, and both records together
  const s = await archiveStanding({ env, url: new URL(SITE) }, await archiveClan({ env, url: new URL(SITE) }, 1771341), 898);
  assert.deepEqual([s.rating, s.w, s.l, s.d], [1462, 185 + 83, 19 + 11, 12 + 2]);
});

test('old members are members: in it at once with an account, until they leave or are kicked', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  await become(a, admin, PSTN);
  await become(b, admin, BOOMER);
  await a.ok('clans/take', { id: ICR });
  const C = JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/c/${ICR % 500}.json`))).text())[ICR];
  const other = C.roster.map((r) => r[0]).find((id) => id && ![PSTN, BOOMER].includes(id));
  assert.deepEqual((await b.ok(`clans/${ICR}`)).former, []);
  assert.equal((await b.ok(`clans/${ICR}`)).role, 'member', 'was here when it came back');
  assert.deepEqual((await a.ok(`clans/${ICR}`)).members.find((m) => m.id === b.id).players, [BOOMER]);
  await a.ok(`clans/${ICR}/member`, { user: b.id, do: 'remove' });
  assert.deepEqual((await b.ok(`clans/${ICR}`)).former, [BOOMER], 'kicked: off the list');
  assert.equal((await b.ok(`clans/${ICR}/ask`, {})).joined, false, 'and has to ask now');
  await a.ok(`clans/${ICR}/add`, { player: BOOMER });
  assert.deepEqual((await b.ok(`clans/${ICR}`)).former, [], 'back on it');

  await a.no(400, `clans/${ICR}/member`, { player: 'hid:1', do: 'remove' });
  await a.ok(`clans/${ICR}/member`, { player: other, do: 'remove' }); // someone who isn't on the site
  assert.deepEqual((await a.ok(`clans/${ICR}`)).former, [other]);
  await b.ok('me/delete', {});
  assert.deepEqual((await a.ok(`clans/${ICR}`)).former, [other], 'deleting an account is not leaving the clan');
});

test('an old member who gets their page back is in their old clans that someone runs, not in the others', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  const clans = async (who) => (await who.ok('me')).clans.map((k) => [k.id, k.leader]);
  await become(a, admin, EMPEROR);
  await a.ok('clans/take', { id: ICR });
  await a.ok('clans/edit', { id: MQ }); // nobody runs this one
  await become(b, admin, PSTN);
  assert.deepEqual(await clans(b), [[ICR, 0]]);
  await a.ok('clans/take', { id: MQ });
  const inMQ = (JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/c/${MQ % 500}.json`))).text())[MQ].roster).some((r) => r[0] === PSTN);
  assert.equal((await clans(b)).some(([id]) => id === MQ), inMQ);
  // Left once, they stay out, also when they add another old account
  await b.ok(`clans/${ICR}/leave`, {});
  await become(b, admin, BOOMER);
  assert.ok(!(await clans(b)).some(([id]) => id === ICR));
});

test('an old member who was kicked before coming back is not in the clan', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  await a.ok(`clans/${ICR}/member`, { player: BOOMER, do: 'remove' });
  await become(b, admin, BOOMER);
  assert.deepEqual((await b.ok('me')).clans.filter((k) => k.id === ICR), []);
});

test('an old member can leave a clan that is back', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333'), await login('44444')];
  await become(a, admin, PSTN);
  await become(b, admin, BOOMER);
  await a.ok('clans/take', { id: ICR });
  const gone = async (who) => (await who.ok(`clans?ids=${ICR}`)).clans[0].gone;
  assert.deepEqual([await gone(b), (await (await call(`clans?ids=${ICR}`)).json()).clans[0].gone], [0, 0]);
  await x.no(400, `clans/${ICR}/leave`, {}); // never in it
  await b.ok(`clans/${ICR}/leave`, {});
  assert.deepEqual((await a.ok(`clans/${ICR}`)).former, [BOOMER]);
  assert.deepEqual([await gone(b), await gone(a)], [1, 0], 'only they left');
  assert.equal((await b.ok(`clans/${ICR}/ask`, {})).joined, false, 'and has to ask to come back');
  assert.deepEqual((await a.ok('me')).clans.map((k) => [k.members, k.leaders]), [[1, 1]]);
});

test('a leader can make any old member leader, also one who is not back yet', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333', { fresh: true }), await login('44444')];
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  const make = (player, what) => ({ player, do: what });
  const leaders = async () => (await a.ok(`clans/${ICR}`)).members.filter((m) => m.leader).map((m) => m.id).sort();

  await x.no(403, `clans/${ICR}/member`, make(BOOMER, 'leader'));
  await a.no(400, `clans/${ICR}/member`, make('hid:1', 'leader'));
  await a.ok(`clans/${ICR}/member`, make(BOOMER, 'leader'));
  assert.deepEqual((await a.ok(`clans/${ICR}`)).heirs, [BOOMER]);
  assert.deepEqual((await x.ok(`clans/${ICR}`)).heirs, [BOOMER], 'everyone sees who leads it');
  assert.deepEqual((await (await call(`clans/${ICR}`)).json()).heirs, [BOOMER], 'also without logging in');
  await a.ok(`clans/${ICR}/member`, make(BOOMER, 'member'));
  assert.deepEqual((await a.ok(`clans/${ICR}`)).heirs, [], 'taken back');
  await a.ok(`clans/${ICR}/member`, make(BOOMER, 'leader'));
  await a.ok(`clans/${ICR}/member`, make(BOOMER, 'remove'));
  assert.deepEqual((await a.ok(`clans/${ICR}`)).heirs, [], 'kicked');
  await a.no(400, `clans/${ICR}/member`, make(BOOMER, 'leader'));
  env.DB.sql.exec('DELETE FROM former');

  // The old leader may even be gone by then: the clan is back on its ladders with the new one
  await a.ok(`clans/${ICR}/member`, make(BOOMER, 'leader'));
  await a.ok(`clans/${ICR}/leave`, {});
  assert.equal((await on(a, ICR))[560], 0);
  await become(b, admin, BOOMER);
  assert.deepEqual(await leaders(), [b.id]);
  assert.equal((await on(a, ICR))[560], 1);
  assert.deepEqual((await b.ok(`clans/${ICR}`)).heirs, []);

  // Someone with an account leads at once
  const other = 'hid:2160278';
  await become(x, admin, other);
  await b.ok(`clans/${ICR}/member`, make(other, 'leader'));
  assert.deepEqual(await leaders(), [b.id, x.id].sort());
});

test('a leader renames an old member without an account, in that clan only', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333', { fresh: true }), await login('44444')];
  const path = `clans/${ICR}/member`;
  const names = async () => (await x.ok(`clans/${ICR}`)).names;
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  await x.no(403, path, { player: BOOMER, do: 'rename', nick: 'Boom' });
  await a.no(400, path, { player: 'hid:1', do: 'rename', nick: 'Boom' });
  await a.no(400, path, { player: BOOMER, do: 'rename', nick: 'x'.repeat(33) });
  await a.ok(path, { player: BOOMER, do: 'rename', nick: ' Boom ' });
  assert.deepEqual(await names(), { [BOOMER]: 'Boom' });
  assert.deepEqual((await (await call(`player?id=${BOOMER}`)).json()).names, { [ICR]: 'Boom' }, 'also on their page');
  await a.ok(path, { player: BOOMER, do: 'rename', nick: '' });
  assert.deepEqual(await names(), {}, 'the original one again');
  await a.ok(path, { player: BOOMER, do: 'rename', nick: 'Boom' });
  const { link } = await a.ok(`clans/${ICR}/old-invite`, { player: BOOMER });
  await b.ok('invite', { token: link.split('#invite=')[1] });
  assert.equal((await b.ok('me')).user.nick, 'Boom', 'and comes back by that name');
  await a.no(400, path, { player: BOOMER, do: 'rename', nick: 'Other' });
});

test('the admin edits a player’s clans from their page', async () => {
  const [admin, x] = [await login('11111'), await login('44444')];
  const page = async (id) => (await call(`player?id=${id}`)).json();
  const data = (x) => JSON.parse(readFileSync(new URL(`../mockups/data/${x}.json`, import.meta.url)));
  // Someone whose page has a clan that is on no saved list of it
  const has = (cid, id) => (data(`c/${cid % 500}`)[cid]?.roster || []).some((r) => r[0] === id);
  let who, cid;
  for (let n = 0; n < 200 && !who; n++) for (const [id, P] of Object.entries(data(`p/${n}`))) { const k = (P.clans || []).find((c) => c.cid < 9000000 && !has(c.cid, id)); if (k) { [who, cid] = [id, k.cid]; break; } }
  for (const [id, player] of [[ICR, BOOMER], [cid, who]]) {
    const path = `clans/${id}/member`;
    await x.no(403, path, { player, do: 'remove' });
    await admin.ok(path, { player, do: 'rename', nick: 'Boom' });
    assert.equal((await page(player)).names[id], 'Boom');
    await admin.ok(path, { player, do: 'remove' });
    assert.deepEqual((await page(player)).left, [id]);
    await admin.no(400, path, { player, do: 'remove' });
  }
  await admin.no(400, `clans/${ICR}/member`, { player: who, do: 'remove' }); // not a clan of theirs
});

test('the admin changes a player’s country, and a clan’s new one is known everywhere', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333', { fresh: true })];
  const lists = async () => (await call('clans')).json(), set = (player, country) => admin.ok('admin/country', { player, country });
  await a.no(403, 'admin/country', { player: BOOMER, country: 'Israel' });
  await admin.no(400, 'admin/country', { player: BOOMER, country: '<b>' });
  await admin.no(404, 'admin/country', { player: 'hid:1', country: 'Israel' });
  await set(BOOMER, 'Israel');
  assert.deepEqual((await lists()).flags, [[BOOMER, 'Israel']]);
  await set(BOOMER, '');
  assert.deepEqual((await lists()).flags, [[BOOMER, '']], 'none shown');
  await set(BOOMER, 'Israel');
  // Back on the site it is the country of their account, which the admin can change too
  const { link } = await admin.ok('admin/invite', { player: BOOMER, nick: 'Boomer' });
  await b.ok('invite', { token: link.split('#invite=')[1] });
  assert.equal((await b.ok('me')).user.country, 'Israel');
  await set(BOOMER, 'Finland');
  assert.equal((await b.ok('me')).user.country, 'Finland');
  assert.equal((await lists()).back.find((x) => x[0] === BOOMER)[3], 'Finland');
  // A page as ClanBase had it needs no note of its own
  const P = JSON.parse(readFileSync(new URL(`../mockups/data/p/${PSTN.slice(4) % 200}.json`, import.meta.url)))[PSTN];
  await set(PSTN, 'Iceland');
  await set(PSTN, P.country);
  assert.ok(!(await lists()).flags.some((x) => x[0] === PSTN));
  await admin.ok('clans/edit', { id: ICR });
  const k = (await admin.ok(`clans/${ICR}`)).clan;
  await admin.ok(`clans/${ICR}`, { name: k.name, tag: k.tag || '', country: 'Finland' });
  assert.equal((await lists()).clans.find((x) => x.id === ICR).country, 'Finland');
  await admin.ok(`clans/${ICR}`, { name: k.name, tag: k.tag || '', country: 'C.I.S.' }); // as ClanBase wrote it
});

test('someone back on the site renames themselves in an old clan nobody runs, and so does the admin', async () => {
  const [admin, a, x] = [await login('11111'), await login('22222'), await login('44444')];
  const INS = 1207493, path = `clans/${INS}/member`, names = async () => (await (await call(`player?id=${PSTN}`)).json()).names;
  await x.no(403, path, { user: x.id, do: 'rename', nick: 'me too' }); // was never in it
  await become(a, admin, PSTN);
  const nick = (await a.ok('me')).user.nick;
  await a.ok(path, { user: a.id, do: 'rename', nick: 'ins.pstN' });
  assert.deepEqual(await names(), { [INS]: 'ins.pstN' });
  assert.equal((await x.ok(`clans/${INS}`)).names[`user:${a.id}`], 'ins.pstN', 'on the clan\'s page too');
  await x.no(403, path, { user: a.id, do: 'rename', nick: 'no' });
  await admin.ok(path, { user: a.id, do: 'rename', nick: 'INS pstN' });
  assert.deepEqual(await names(), { [INS]: 'INS pstN' });
  // By the nick of their account, where ClanBase had another one
  const old = JSON.parse(readFileSync(new URL(`../mockups/data/p/${PSTN.slice(4) % 200}.json`, import.meta.url)))[PSTN].clans.find((k) => k.nick !== nick && k.cid !== INS && k.cid < 9000000);
  await a.ok(`clans/${old.cid}/member`, { user: a.id, do: 'rename', nick });
  assert.equal((await names())[old.cid], nick);
  await a.ok(path, { user: a.id, do: 'rename', nick: '' });
  assert.equal((await names())[INS], undefined, 'the original one again');
  await admin.ok(path, { player: PSTN, do: 'remove' });
  await a.no(403, path, { user: a.id, do: 'rename', nick: 'back' }); // out of it
});

test('players put clans away on their own page, the admin on any', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333', { fresh: true })];
  const away = async (id) => (await (await call(`player?id=${id}`)).json()).hidden;
  await admin.ok('hide', { player: BOOMER, clan: ICR, on: true }); // nobody has it yet
  assert.deepEqual(await away(BOOMER), [ICR]);
  await a.no(403, 'hide', { player: BOOMER, clan: ICR, on: false });
  await a.no(400, 'hide', { player: `user:${a.id}`, clan: 'x', on: true });
  await a.no(404, 'hide', { player: 'hid:1', clan: ICR, on: true });
  await a.ok('hide', { player: `user:${a.id}`, clan: ICR, on: true });
  assert.deepEqual(await away(`user:${a.id}`), [ICR]);
  // It stays so once the page is someone's, and they can put it back
  const { link } = await admin.ok('admin/invite', { player: BOOMER, nick: 'Boomer' });
  await b.ok('invite', { token: link.split('#invite=')[1] });
  assert.deepEqual(await away(BOOMER), [ICR]);
  await b.ok('hide', { player: BOOMER, clan: 1207493, on: true });
  await b.ok('hide', { player: BOOMER, clan: 1207493, on: true });
  assert.deepEqual((await away(BOOMER)).sort(), [1207493, ICR].sort());
  await b.ok('hide', { player: BOOMER, clan: ICR, on: false });
  assert.deepEqual(await away(BOOMER), [1207493]);
  await a.no(403, 'hide', { player: BOOMER, clan: 1207493, on: false });
  await b.ok('me/delete', {});
  assert.deepEqual(await away(BOOMER), [], 'gone with the account');
});

test('everyone with an account can go by another nick in one clan', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333'), await login('44444')];
  const path = `clans/${ICR}/member`;
  const names = async () => (await x.ok(`clans/${ICR}`)).names;
  const page = async (id) => (await (await call(`player?id=${id}`)).json()).names;
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  await a.ok(path, { player: BOOMER, do: 'rename', nick: 'Boom' });
  await become(b, admin, BOOMER); // a member now
  const nick = (await b.ok('me')).user.nick;
  await b.ok(path, { user: b.id, do: 'rename', nick: ' b00m ' });
  assert.deepEqual(await names(), { [`user:${b.id}`]: 'b00m' }, 'instead of what the clan called them');
  assert.deepEqual(await page(BOOMER), { [ICR]: 'b00m' });
  assert.equal((await b.ok('me')).user.nick, nick, 'the account keeps its nick');

  await a.no(403, path, { user: b.id, do: 'rename', nick: 'Other' });
  await admin.ok(path, { user: b.id, do: 'rename', nick: 'iCr.b00m' }); // the admin can, and it stays in this clan
  assert.deepEqual([await names(), await page(BOOMER), (await b.ok('me')).user.nick], [{ [`user:${b.id}`]: 'iCr.b00m' }, { [ICR]: 'iCr.b00m' }, nick]);
  await x.no(403, path, { user: x.id, do: 'rename', nick: 'Other' });
  await b.no(409, path, { user: b.id, do: 'rename', nick: (await a.ok('me')).user.nick.toUpperCase() });
  await b.no(400, path, { user: b.id, do: 'rename', nick: 'x'.repeat(33) });
  await a.ok(path, { user: a.id, do: 'rename', nick: 'boss' }); // a leader too
  assert.equal((await names())[`user:${a.id}`], 'boss');
  for (const [same, kept] of [['', undefined], [nick, nick]]) { // the account's own is kept: their page would show the one of old
    await b.ok(path, { user: b.id, do: 'rename', nick: 'b00m' });
    await b.ok(path, { user: b.id, do: 'rename', nick: same });
    assert.equal((await names())[`user:${b.id}`], kept);
  }

  // Someone new here, without an old page; and nothing stays when the account goes
  const mine = await clanOf(x, 'Mine', null);
  await x.ok(`clans/${mine}/member`, { user: x.id, do: 'rename', nick: 'me' });
  assert.deepEqual(await page(`user:${x.id}`), { [mine]: 'me' });
  await a.ok('me/delete', {});
  assert.equal((await names())[`user:${a.id}`], undefined);
});

test('an old member changes a clan nobody runs without becoming its leader', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333'), await login('44444')];
  await become(a, admin, PSTN);
  await become(b, admin, BOOMER);
  const look = async () => a.ok(`clans/${ICR}`), roles = async () => (await look()).members.map((m) => [m.id, m.leader]).sort((p, q) => p[0] - q[0]);
  await x.no(403, 'clans/edit', { id: ICR });
  await a.ok('clans/edit', { id: ICR });
  await a.ok('clans/edit', { id: ICR }); // once more changes nothing
  assert.deepEqual([await roles(), (await look()).ladders.filter((s) => s.active)], [[[a.id, 0]], []], 'a member, and off the ladders');
  assert.deepEqual((await b.ok('back')).clans, [], 'not back yet');

  const C = JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/c/${ICR % 500}.json`))).text())[ICR];
  const chief = C.roster.find((r) => r[0] && r[4]), other = C.roster.find((r) => r[0] && !r[4] && ![PSTN, BOOMER].includes(r[0]))[0];
  await a.ok(`clans/${ICR}/member`, { player: other, do: 'rename', nick: 'Boom' });
  await a.ok(`clans/${ICR}/member`, { player: other, do: 'remove' });
  await a.ok(`clans/${ICR}/add`, { player: `user:${x.id}` });
  assert.deepEqual([(await look()).former, await roles()], [[other], [[a.id, 0], [x.id, 0]]]);
  if (chief) await a.no(403, `clans/${ICR}/member`, { player: chief[0], do: 'remove' }); // its leader on ClanBase

  await b.ok('clans/edit', { id: ICR });
  await a.ok(`clans/${ICR}/leave`, {});
  assert.ok((await roles()).every(([, leader]) => !leader), 'leaving makes nobody leader');
  await a.ok('clans/take', { id: ICR });
  assert.deepEqual((await roles()).filter(([, leader]) => leader), [[a.id, 1]]);
  await b.ok(`clans/${ICR}/leave`, {});
  await b.no(409, 'clans/edit', { id: ICR }); // run by someone: they ask to join
});

test('an old member leaves a clan nobody runs, and can come back', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333'), await login('44444')];
  await become(a, admin, PSTN);
  await become(b, admin, BOOMER);
  await x.no(400, `clans/${ICR}/leave`, {}); // never in it
  await a.ok(`clans/${ICR}/leave`, {});
  const K = await b.ok(`clans/${ICR}`);
  assert.deepEqual([K.former, K.members, K.ladders], [[PSTN], [], []]);
  assert.deepEqual([(await a.ok(`clans?ids=${ICR}`)).clans[0].gone, (await b.ok(`clans?ids=${ICR}`)).clans[0].gone], [1, 0]);
  assert.deepEqual((await admin.ok('admin')).clans, [], 'nothing for the admin to look at');
  await b.ok('clans/take', { id: ICR });
  assert.deepEqual((await b.ok(`clans/${ICR}`)).former, [PSTN], 'still out when someone else takes it over');
  await b.ok(`clans/${ICR}/kill`, {});
  await a.no(400, `clans/${ICR}/leave`, {}); // nobody is in it any more
  await a.ok('clans/take', { id: ICR });
  assert.deepEqual((await a.ok(`clans/${ICR}`)).former, [BOOMER], 'only who killed it is still out');
});

test("a player's page knows which old clans they left", async () => {
  const [admin, a] = [await login('11111'), await login('22222')];
  const page = async () => (await (await call(`player?id=${PSTN}`)).json()).left;
  assert.deepEqual(await page(), []);
  await become(a, admin, PSTN);
  await a.ok(`clans/${ICR}/leave`, {});
  assert.deepEqual(await page(), [ICR]);
  await a.ok('clans/edit', { id: ICR });
  assert.deepEqual(await page(), [], 'back in it');
});

test('the admin changes any clan without being in it, also an old one nobody runs', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333'), await login('44444')];
  await x.no(403, `clans/${ICR}/add`, { player: 'hid:2160278' });
  await x.no(403, 'clans/edit', { id: ICR });
  await admin.ok('clans/edit', { id: ICR });
  const OUT = 'hid:2501109';
  await admin.ok(`clans/${ICR}/add`, { player: OUT });
  await admin.ok(`clans/${ICR}/member`, { player: BOOMER, do: 'rename', nick: 'Boom' });
  await admin.ok(`clans/${ICR}/member`, { player: PSTN, do: 'remove' });
  await admin.ok(`clans/${ICR}`, { name: 'iCr', tag: 'x', country: 'Belgium' });
  let T = await admin.ok(`clans/${ICR}`);
  assert.deepEqual([T.role, T.members, T.added.map((p) => p.player), T.names, T.former, T.clan.name], [null, [], [OUT], { [BOOMER]: 'Boom' }, [PSTN], 'iCr']);
  assert.ok(T.clan.join && !(await x.ok(`clans/${ICR}`)).clan.join);

  // One without any row yet, and one that someone else runs
  await admin.ok(`clans/${MQ}/add`, { player: `user:${x.id}` });
  await admin.ok(`clans/${MQ}/member`, { user: x.id, do: 'leader' });
  assert.equal((await x.ok(`clans/${MQ}`)).role, 'leader');
  const back = (await x.ok(`clans/${MQ}`)).ladders.filter((l) => l.active).map((l) => l.lid);
  assert.ok(back.length, 'its first leader, however they became one, puts it on its old ladders');
  await x.ok(`clans/${MQ}/ladder`, { lid: back[0], on: false });
  await admin.ok(`clans/${MQ}/add`, { player: `user:${a.id}` });
  await x.ok(`clans/${MQ}/member`, { user: a.id, do: 'leader' });
  assert.deepEqual((await x.ok(`clans/${MQ}`)).ladders.filter((l) => l.active).map((l) => l.lid), back.slice(1), 'another leader does not undo leaving one');
  await admin.no(404, 'clans/999999/add', { player: PSTN });
  const A = await clanOf(a, 'Alpha');
  await admin.ok(`clans/${A}/add`, { player: `user:${b.id}` });
  await admin.ok(`clans/${A}/member`, { user: b.id, do: 'leader' });
  await admin.ok(`clans/${A}/member`, { user: a.id, do: 'remove' });
  assert.deepEqual((await admin.ok(`clans/${A}`)).members.map((m) => [m.id, m.leader]), [[b.id, 1]]);
  const B = await clanOf(a, 'Bravo');
  await admin.no(403, 'wars', dare(A, B)); // challenges are still the clan's own
  await admin.ok('admin/clan', { id: A, do: 'close' });
  await admin.no(403, `clans/${A}/add`, { player: PSTN });
});

test('the admin is a member of their own old clans, like everyone else', async () => {
  const [admin, b] = [await login('11111'), await login('33333')];
  await admin.ok('request', { player: PSTN }); // needs nobody's approval
  await become(b, admin, BOOMER);
  const who = async () => (await b.ok(`clans/${ICR}`)).members.map((m) => [m.id, m.leader]);
  await admin.ok('clans/edit', { id: MQ }); // was never in this one
  assert.deepEqual((await b.ok(`clans/${MQ}`)).members, []);
  await admin.ok('clans/edit', { id: ICR });
  await admin.ok('clans/edit', { id: ICR });
  assert.deepEqual(await who(), [[admin.id, 0]]);
  await admin.ok(`clans/${ICR}/member`, { user: admin.id, do: 'rename', nick: 'pstN^' });
  await admin.ok(`clans/${ICR}/leave`, {});
  await admin.ok('clans/edit', { id: ICR });
  assert.deepEqual(await who(), [], 'left it, so from outside');
  await b.ok('clans/take', { id: ICR });
  await admin.ok('clans/edit', { id: ICR });
  assert.deepEqual(await who(), [[b.id, 1]]);
});

test('everyone sees the names old clans go by here, not the new or closed ones', async () => {
  const [admin, a] = [await login('11111'), await login('22222')];
  const list = async (q = '') => (await (await call(`clans${q}`)).json()).clans;
  assert.deepEqual(await list(), []);
  await clanOf(a, 'Alpha', null);
  await admin.ok('clans/edit', { id: ICR }); // nobody runs it
  await admin.ok(`clans/${ICR}`, { name: '5 gubbar', tag: '5g', country: 'Sweden' });
  assert.deepEqual(await list(), [{ id: ICR, name: '5 gubbar', tag: '5g', country: 'Sweden' }]);
  assert.deepEqual(await list('?ids='), []);
  await admin.ok('admin/clan', { id: ICR, do: 'close' });
  assert.deepEqual(await list(), []);
});

test('a player\'s own 1on1 account is not a clan: not in the search or among their clans, and not taken over', async () => {
  const [admin, a] = [await login('11111'), await login('22222')];
  await become(a, admin, PSTN);
  assert.match(await a.no(400, 'clans/take', { id: 867216 }), /1on1 account/);
  assert.match(await a.no(400, 'clans/edit', { id: 867216 }), /1on1 account/);
  await admin.no(404, 'clans/edit', { id: 867216 });
  const read = async (f) => (await assets.fetch(new Request(`${SITE}/data/${f}`))).json();
  assert.ok(!(await read('search-clans.json')).some((r) => r[0] === 867216));
  const P = (await read(`p/${2647486 % 200}.json`))[PSTN];
  assert.deepEqual([P.clans.some((c) => c.cid === 867216), P.solo.map((c) => c.cid)], [false, [867216]]);
  assert.equal((await read('search-players.json')).find((r) => r[0] === PSTN)[3], P.clans.length);

  // One that was back already is hidden (removed = 3), with everything it has: only the 1on1 rankings still call it by its new name
  env.DB.sql.exec(`INSERT INTO clans (id, name, join_token, removed, created) VALUES (867216, 'pstN', 'x', 3, 1); INSERT INTO members (clan_id, user_id, leader, joined) VALUES (867216, ${a.id}, 0, 1)`);
  assert.deepEqual([(await a.ok('me')).clans, (await a.ok(`player?id=${PSTN}`)).clans], [[], []]);
  assert.deepEqual((await (await call('clans')).json()).clans, [{ id: 867216, name: 'pstN', tag: null, country: null }]);
  await a.no(404, 'clans/867216');
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM members WHERE clan_id = 867216').get().n, 1);
});

test('a clan everyone left can be taken over again', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  await a.ok(`clans/${ICR}/leave`, {});
  await become(b, admin, BOOMER);
  await b.ok('clans/take', { id: ICR });
  assert.equal((await b.ok(`clans/${ICR}`)).role, 'leader');
});

// ---------- new clans
test('a new clan starts at 1.000 and its creator leads it', async () => {
  const a = await login('22222');
  const id = await clanOf(a, 'Alpha');
  assert.ok(id >= 10000000);
  assert.equal((await standing(a, 595, id)).rating, 1000);
  assert.equal((await a.ok(`clans/${id}`)).role, 'leader');
  await a.no(409, 'clans', { name: 'ALPHA' });
  await a.no(400, 'clans', { name: ' ' });
  await a.no(400, 'clans', { name: 'x'.repeat(41) });
  await a.no(400, `clans/${id}/ladder`, { lid: 559, on: true });
});

test('one player can run five new clans, not more', async () => {
  const a = await login('22222');
  for (let i = 0; i < 5; i += 1) await clanOf(a, `Clan ${i}`, 0);
  await a.no(400, 'clans', { name: 'Clan 6' });
});

test('a player can be in two clans on the same ladder, and lead both sides of a war', async () => {
  const { a, b, A, B } = await pair();
  await a.ok('clans/join', { token: (await b.ok(`clans/${B}`)).clan.join });
  await b.ok(`clans/${B}/member`, { user: a.id, do: 'leader' });
  assert.deepEqual((await a.ok('me')).clans.map((k) => [k.id, k.leader, k.lids]), [[A, 1, [595]], [B, 1, [595]]]);

  const { id } = await a.ok('wars', dare(A, B));
  assert.equal((await a.ok(`wars/${id}`)).lead, B, 'it is up to Bravo');
  await a.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  clock += 2 * HOUR;
  assert.equal((await a.ok(`wars/${id}`)).lead, A);
  await a.ok(`wars/${id}/report`, { rounds: [10, 4, 9, 5] });
  const { war, lead } = await a.ok(`wars/${id}`);
  assert.deepEqual([war.reported_by, lead], [A, B]);
  await a.ok(`wars/${id}/confirm`, { reported_at: war.reported_at });
  assert.equal((await a.ok(`wars/${id}`)).war.state, 'final');
});

test('every member adds, renames and kicks, but no leader', async () => {
  const { a, A, b } = await pair();
  const [x, y] = [await login('44444'), await login('55555')];
  const inside = async () => (await a.ok(`clans/${A}`)).members.map((m) => m.id);
  await a.ok(`clans/${A}/add`, { player: `user:${x.id}` });
  await x.ok(`clans/${A}/add`, { player: `user:${y.id}` });
  await x.ok(`clans/${A}/add`, { player: PSTN });
  await x.ok(`clans/${A}/member`, { player: PSTN, do: 'rename', nick: 'Boss' });
  assert.deepEqual((await a.ok(`clans/${A}`)).names, { [PSTN]: 'Boss' });
  await x.no(403, `clans/${A}/member`, { player: PSTN, do: 'leader' });
  await x.no(403, `clans/${A}/member`, { user: x.id, do: 'leader' });
  await x.no(403, `clans/${A}/member`, { user: a.id, do: 'remove' });
  await a.ok(`clans/${A}/member`, { player: PSTN, do: 'leader' });
  assert.deepEqual((await x.ok(`clans/${A}`)).heirs, [PSTN]);
  await x.no(403, `clans/${A}/member`, { player: PSTN, do: 'remove' }); // leads it once back
  await a.ok(`clans/${A}/member`, { player: PSTN, do: 'member' });
  await x.ok(`clans/${A}/member`, { player: PSTN, do: 'remove' });
  await x.ok(`clans/${A}/member`, { user: y.id, do: 'remove' });
  assert.deepEqual(await inside(), [a.id, x.id]);
  await b.no(403, `clans/${A}/add`, { player: `user:${b.id}` });
  await y.no(403, `clans/${A}/member`, { user: x.id, do: 'remove' });
});

test('the sections of a member list are ClanBase\'s until someone changes them, and everyone in the clan can', async () => {
  const [admin, a, x] = [await login('11111'), await login('22222'), await login('44444')];
  const C = JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/c/${SWE % 500}.json`))).text())[SWE];
  const [spare, other] = C.roster.filter((r) => r[3] === 'Retired').map((r) => r[0]);
  const me = C.roster.find((r) => r[3] === 'Medal of Honor : Default' && r[0].startsWith('hid'))[0];
  const now = async () => { const r = await a.ok(`clans/${SWE}`); return { names: r.sections?.map((s) => s.name), placed: r.placed, sections: r.sections }; };
  const go = (who, body) => who.ok(`clans/${SWE}/section`, body);
  await become(a, admin, me);
  await a.ok('clans/edit', { id: SWE }); // nobody runs it: they are a member
  assert.deepEqual(await now(), { names: undefined, placed: {}, sections: null });

  // Moving someone needs no sections of its own yet
  await go(a, { do: 'place', player: spare, section: '|Medal of Honor : Spearhead' });
  assert.deepEqual(await now(), { names: undefined, placed: { [spare]: '|Medal of Honor : Spearhead' }, sections: null });
  await x.no(403, `clans/${SWE}/section`, { do: 'add', name: 'Mine' });
  await a.no(409, `clans/${SWE}/section`, { do: 'place', player: spare, section: '|Nothing' });
  await a.no(400, `clans/${SWE}/section`, { do: 'place', player: 'hid:1', section: '' });

  // Then: ClanBase's in their order, and the new one last
  const old = [...new Set(C.roster.filter((r) => r[11] && r[3]).map((r) => r[3]))];
  const { sections } = await go(a, { do: 'add', name: 'Coaches' });
  assert.deepEqual(sections.map((s) => s.name), [...old, 'Coaches']);
  const coaches = sections.at(-1).key;
  await a.no(409, `clans/${SWE}/section`, { do: 'add', name: 'coaches' });
  await go(a, { do: 'up', section: coaches });
  await go(a, { do: 'rename', section: '|Retired', name: 'Legends' });
  assert.deepEqual((await now()).names, [...old.slice(0, -1), 'Coaches', old.at(-1)].map((n) => (n === 'Retired' ? 'Legends' : n)));
  await go(a, { do: 'place', player: other, section: '' });
  // With an account: wherever they were put holds for their old page too
  await go(a, { do: 'place', player: `user:${a.id}`, section: coaches });
  assert.deepEqual((await now()).placed, { [spare]: '|Medal of Honor : Spearhead', [other]: '', [me]: coaches, [`user:${a.id}`]: coaches });
  await go(a, { do: 'remove', section: coaches });
  assert.ok(!(await now()).names.includes('Coaches'));
  await a.no(409, `clans/${SWE}/section`, { do: 'place', player: spare, section: coaches });
  const again = (await go(a, { do: 'add', name: 'Coaches' })).sections.at(-1).key;
  assert.notEqual(again, coaches, 'an empty new one');
  await admin.ok(`clans/${SWE}/section`, { do: 'remove', section: again });

  // Killed, it is as ClanBase had it
  await a.ok('clans/take', { id: SWE });
  await a.ok(`clans/${SWE}/kill`, {});
  await a.ok('clans/take', { id: SWE });
  assert.deepEqual(await now(), { names: undefined, placed: {}, sections: null });
});

test('who is only on older pages of a clan is a former member, and whoever edits the clan can put them back in the list', async () => {
  const [admin, a, x] = [await login('11111'), await login('22222'), await login('44444')];
  const C = JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/c/${ICR % 500}.json`))).text())[ICR];
  const [one, two, three] = C.roster.filter((r) => !r[11] && r[0]).map((r) => r[0]), here = C.roster.find((r) => r[11] && ![PSTN, BOOMER].includes(r[0]))[0];
  const list = async () => { const T = await a.ok(`clans/${ICR}`); return [one, two, three, here].map((id) => formerIn(C, T.placed, T.heirs)(id)); };
  const place = (player, section) => ({ do: 'place', player, section });
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  assert.deepEqual(await list(), [true, true, true, false]);

  // Dragged up by a leader and by the admin, or added by name; and made leader
  await x.no(403, `clans/${ICR}/section`, place(one, ''));
  await a.ok(`clans/${ICR}/section`, place(one, ''));
  await admin.ok(`clans/${ICR}/add`, { player: two });
  await a.no(400, `clans/${ICR}/add`, { player: two }); // in it already
  await a.no(400, `clans/${ICR}/add`, { player: here });
  await a.ok(`clans/${ICR}/member`, { player: three, do: 'leader' });
  assert.deepEqual(await list(), [false, false, false, false]);

  // And the other way; not someone with an account, who is in the clan
  await admin.ok(`clans/${ICR}/section`, place(one, 'former'));
  await a.ok(`clans/${ICR}/section`, place(here, 'former'));
  assert.deepEqual(await list(), [true, false, false, true]);
  await a.no(400, `clans/${ICR}/section`, place(`user:${a.id}`, 'former'));
  await a.ok(`clans/${ICR}/add`, { player: here });
  assert.deepEqual(await list(), [true, false, false, false]);

  // Kicked, and added again: with the others
  await a.ok(`clans/${ICR}/member`, { player: one, do: 'remove' });
  await a.ok(`clans/${ICR}/add`, { player: one });
  assert.deepEqual(await list(), [false, false, false, false]);
  const row = (await admin.ok('admin')).clans.find((k) => k.id === ICR);
  assert.deepEqual([row.placed[one], row.heirs], ['', [three]], 'for the number of members on the admin page');
});

test('the pages and the server agree on who is a former member', async () => {
  const league = readFileSync(new URL('../mockups/league.js', import.meta.url), 'utf8');
  const theirs = vm.runInNewContext(`${league.match(/const FORMER = 'former';\n\s*const formerIn = [\s\S]*?\n  };\n/)[0]}; formerIn`, { window: {} });
  const seen = { former: 0, later: 0, none: 0 };
  for (const f of readdirSync(new URL('../mockups/data/c/', import.meta.url)).slice(0, 60)) {
    for (const C of Object.values(JSON.parse(readFileSync(new URL(`../mockups/data/c/${f}`, import.meta.url), 'utf8')))) {
      const ids = (C.roster || []).map(idOf);
      if (!ids.length) continue;
      const placed = { [ids[0]]: '', [ids.at(-1)]: 'former' }, heirs = ids.slice(1, 2);
      for (const T of [{ placed: {}, heirs: [] }, { placed, heirs }]) {
        const ours = ids.map(formerIn(C, T.placed, T.heirs));
        assert.deepEqual(ids.map((x) => theirs(C.roster, T)([x])), ours, C.name);
        if (T.heirs.length || ids.length < 2) continue;
        const n = ours.filter(Boolean).length;
        assert.ok(n < ids.length, 'never everyone');
        seen[n ? 'former' : C.roster.some((r) => r[11]) ? 'later' : 'none'] += 1;
      }
    }
  }
  assert.ok(Object.values(seen).every(Boolean), JSON.stringify(seen));
});

test('a new clan can have sections too', async () => {
  const { a, b, A } = await pair();
  await a.no(409, `clans/${A}/section`, { do: 'rename', section: '', name: 'x' });
  const { sections } = await a.ok(`clans/${A}/section`, { do: 'add', name: 'Main' });
  await a.no(400, `clans/${A}/section`, { do: 'place', player: `user:${b.id}`, section: sections[0].key });
  await a.ok(`clans/${A}/section`, { do: 'place', player: `user:${a.id}`, section: sections[0].key });
  assert.deepEqual((await a.ok(`clans/${A}`)).placed, { [`user:${a.id}`]: sections[0].key });
  await a.ok('me/delete', {});
  assert.deepEqual((await b.ok(`clans/${A}`)).placed, {});
});

test('only leaders do the rest', async () => {
  const { a, A, b, B } = await pair();
  const x = await login('44444');
  await x.ok('clans/join', { token: (await a.ok(`clans/${A}`)).clan.join });
  for (const [path, body] of [['member', { user: a.id, do: 'remove' }], ['link', {}], ['ladder', { lid: 595, on: false }], ['', { name: 'New' }]]) {
    await x.no(403, `clans/${A}${path && `/${path}`}`, body);
    await b.no(403, `clans/${A}${path && `/${path}`}`, body);
  }
  await x.no(403, 'wars', dare(A, B));
  await a.no(400, `clans/${A}/member`, { user: a.id, do: 'member' }); // the last leader
  await a.ok(`clans/${A}/member`, { user: x.id, do: 'leader' });
  await x.ok('wars', dare(A, B));
  const before = (await a.ok(`clans/${A}`)).clan.join;
  await a.ok(`clans/${A}/link`, {});
  await b.no(404, 'clans/join', { token: before });
});

test('when the last leader goes, the longest-standing member takes over; an empty clan stops playing', async () => {
  const { a, b, A, B } = await pair();
  const x = await login('44444');
  const { id } = await b.ok('wars', dare(B, A));
  await x.ok('clans/join', { token: (await a.ok(`clans/${A}`)).clan.join });
  await a.ok(`clans/${A}/leave`, {});
  assert.equal((await x.ok(`clans/${A}`)).role, 'leader');
  assert.equal((await b.ok(`wars/${id}`)).war.state, 'challenge');
  await x.ok(`clans/${A}/leave`, {});
  assert.equal((await b.ok(`wars/${id}`)).war.state, 'cancelled');
  await b.no(400, 'wars', dare(B, A));
});

test('a leader adds any player with an account, without asking them', async () => {
  const { a, b, A } = await pair();
  const [admin, x, old] = [await login('11111'), await login('44444'), await login('55555')];
  await become(old, admin, PSTN);
  const put = `clans/${A}/add`, inside = async () => (await a.ok(`clans/${A}`)).members.map((m) => m.id);
  await b.no(403, put, { player: `user:${x.id}` });
  for (const player of ['user:999', 'hid:1', 'x', null, `user:${(await login('66666', { fresh: true })).id}`]) await a.no(404, put, { player });
  await a.ok(put, { player: `user:${x.id}` });
  await a.ok(put, { player: PSTN }); // by their old page
  assert.deepEqual(new Set(await inside()), new Set([a.id, x.id, old.id]));
  assert.equal((await x.ok(`clans/${A}`)).role, 'member');
  assert.deepEqual((await old.ok('me')).clans.map((k) => k.id), [A]);
  await a.no(400, put, { player: `user:${x.id}` });
  await a.no(400, put, { player: PSTN });
  await x.ok(`clans/${A}/leave`, {});
  assert.deepEqual(new Set(await inside()), new Set([a.id, old.id]), 'they can leave');
  await admin.ok('admin/user', { id: x.id, banned: true });
  await a.no(404, put, { player: `user:${x.id}` });
});

test('a leader adds an old player nobody has back: listed, and a member once their page is given back', async () => {
  const { a, b, A, B } = await pair();
  const admin = await login('11111');
  const look = async (clan = A) => a.ok(`clans/${clan}`);
  await a.ok(`clans/${A}/add`, { player: PSTN });
  await b.ok(`clans/${B}/add`, { player: PSTN });
  assert.deepEqual((await look()).added, [{ player: PSTN, nick: 'pstN', country: 'Canada' }]);
  assert.equal((await look()).members.length, 1);
  assert.match((await shared(`/clan/${A}`)).about, /2 members/);
  assert.deepEqual((await a.ok(`player?id=${PSTN}`)).clans.map((k) => k.name), ['Alpha', 'Bravo'], 'their page says so');
  await a.no(400, `clans/${A}/add`, { player: PSTN });

  // No personal link, which would give the old account away without the admin
  await a.no(400, `clans/${A}/old-invite`, { player: PSTN });
  // Renamed, made leader and kicked like the clan's own old members
  await a.ok(`clans/${A}/member`, { player: PSTN, do: 'rename', nick: 'Boss' });
  assert.deepEqual((await look()).names, { [PSTN]: 'Boss' });
  await a.ok(`clans/${A}/member`, { player: PSTN, do: 'remove' });
  assert.deepEqual([(await look()).added, (await look()).names, (await look()).former], [[], {}, []]);
  await a.no(400, `clans/${A}/member`, { player: PSTN, do: 'leader' });
  await a.ok(`clans/${A}/add`, { player: PSTN });
  await a.ok(`clans/${A}/member`, { player: PSTN, do: 'leader' });

  const x = await login('44444', { fresh: true });
  await become(x, admin, PSTN);
  assert.deepEqual((await x.ok('me')).clans.map((k) => [k.name, k.leader]), [['Alpha', 1], ['Bravo', 0]]);
  assert.deepEqual([(await look()).added, (await look(B)).added], [[], []]);
});

test('a leader of an old clan adds players from outside it, and brings its own old members back', async () => {
  const admin = await login('11111'), a = await login('22222');
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  const outside = 'hid:2501109';
  await a.no(400, `clans/${ICR}/add`, { player: BOOMER }); // listed already
  await a.ok(`clans/${ICR}/member`, { player: BOOMER, do: 'remove' });
  await a.ok(`clans/${ICR}/add`, { player: BOOMER });
  await a.ok(`clans/${ICR}/add`, { player: outside });
  let T = await a.ok(`clans/${ICR}`);
  assert.deepEqual([T.former, T.added.map((p) => p.player)], [[], [outside]]);
  await a.no(400, `clans/${ICR}/old-invite`, { player: outside });
  await a.ok(`clans/${ICR}/old-invite`, { player: BOOMER });
  await a.ok(`clans/${ICR}/leave`, {});
  T = await a.ok(`clans/${ICR}`);
  assert.deepEqual(T.added, [], 'nobody left: only its own old members stay');
});

test('an invitation from before still works', async () => {
  const { a, b, A } = await pair();
  const x = await login('44444');
  const invited = () => env.DB.sql.prepare('INSERT INTO invitations (clan_id, user_id, asked, created) VALUES (?, ?, 0, 1)').run(A, x.id);
  invited();
  assert.deepEqual((await x.ok('me')).invitations.map((i) => [i.id, i.asked]), [[A, 0]]);
  assert.equal((await x.ok(`clans/${A}`)).mine, 'invited');
  await x.ok(`clans/${A}/unask`, {});
  assert.equal((await x.ok('me')).invitations.length, 0);
  invited();
  assert.equal((await x.ok(`clans/${A}/ask`, {})).joined, true);
  assert.equal((await x.ok(`clans/${A}`)).role, 'member');
  assert.equal((await a.ok(`clans/${A}`)).invitations.length, 0);
  assert.equal((await b.ok(`clans/${A}`)).role, null);
});

test('the admin sees everyone who waits to join a clan, and can answer them', async () => {
  const { a, A, b, B } = await pair();
  const admin = await login('11111'), x = await login('44444'), y = await login('55555');
  await x.ok(`clans/${A}/ask`, {});
  clock += 5;
  await y.ok(`clans/${B}/ask`, {});
  await x.ok(`clans/${B}/ask`, {});
  const joins = async () => (await admin.ok('admin')).joins.map((j) => [j.clan_id, j.user_id]);
  assert.deepEqual((await joins()).sort(), [[A, x.id], [B, y.id], [B, x.id]].sort());
  assert.deepEqual((await joins())[0], [A, x.id], 'who waits longest first');
  await a.no(403, 'admin');
  await admin.ok(`clans/${A}/add`, { player: `user:${x.id}` });
  await admin.ok(`clans/${B}/uninvite`, { user: x.id });
  assert.deepEqual([(await x.ok(`clans/${A}`)).role, (await x.ok(`clans/${B}`)).role, await joins()], ['member', null, [[B, y.id]]]);
  await admin.ok('admin/user', { id: y.id, banned: true });
  assert.deepEqual(await joins(), []);
});

test('a player asks to join, and a leader accepts or refuses', async () => {
  const { a, b, A } = await pair();
  const x = await login('44444'), y = await login('55555');
  assert.equal((await x.ok(`clans/${A}/ask`, {})).joined, false);
  await y.ok(`clans/${A}/ask`, {});
  assert.equal((await a.ok('me')).clans[0].asking, 2);
  assert.equal((await a.ok(`clans/${A}`)).invitations.length, 2);
  assert.equal((await b.ok(`clans/${A}`)).invitations.length, 0, 'only its leaders see who asks');
  await x.no(403, `clans/${A}/add`, { player: `user:${x.id}` }); // can't let themselves in
  await a.ok(`clans/${A}/add`, { player: `user:${x.id}` });
  await a.ok(`clans/${A}/uninvite`, { user: y.id });
  assert.deepEqual([(await x.ok(`clans/${A}`)).role, (await y.ok(`clans/${A}`)).role, (await y.ok(`clans/${A}`)).mine], ['member', null, null]);
  await b.ok(`clans/${A}/ask`, {}); // leading another clan on this ladder is fine
  await a.ok(`clans/${A}/add`, { player: `user:${b.id}` });
  assert.equal((await b.ok(`clans/${A}`)).role, 'member');
  assert.deepEqual((await a.ok(`clans/${A}`)).invitations, []);
});

test('kicked and leaving players are out, and can be added again', async () => {
  const { a, A } = await pair();
  const x = await login('44444');
  for (const out of [() => a.ok(`clans/${A}/member`, { user: x.id, do: 'remove' }), () => x.ok(`clans/${A}/leave`, {})]) {
    await a.ok(`clans/${A}/add`, { player: `user:${x.id}` });
    assert.equal((await x.ok(`clans/${A}`)).role, 'member');
    await out();
    assert.equal((await x.ok(`clans/${A}`)).role, null);
  }
});

test('a leader kills a clan: everyone is out and planned wars are off, reported results still count', async () => {
  const p = await pair();
  const x = await login('44444');
  await p.a.ok(`clans/${p.A}/add`, { player: `user:${x.id}` });
  await p.a.ok(`clans/${p.A}/add`, { player: PSTN });
  const played = await agreed(p);
  await p.b.ok(`wars/${played}/report`, { rounds: [5, 9, 5, 9] });
  const { id } = await p.a.ok('wars', dare(p.A, p.B, { at: clock + HOUR }));
  await x.no(403, `clans/${p.A}/kill`, {});
  await p.b.no(403, `clans/${p.A}/kill`, {});
  await p.a.ok(`clans/${p.A}/kill`, {});
  assert.deepEqual((await p.a.ok(`clans/${p.A}`)).added, []);
  assert.equal((await p.a.ok('me')).clans.length, 0);
  assert.equal((await x.ok('me')).clans.length, 0);
  assert.equal((await p.b.ok(`wars/${id}`)).war.state, 'cancelled');
  await p.b.no(400, 'wars', dare(p.B, p.A));
  const dead = await p.b.ok(`clans/${p.A}`);
  assert.deepEqual([dead.clan.killed, dead.members.length], [true, 0]);
  await x.no(404, `clans/${p.A}/ask`, {});
  clock += 3 * DAY;
  await worker.scheduled({}, env);
  assert.equal((await standing(p.b, 595, p.B)).w, 1);
  await p.a.ok('clans', { name: 'Alpha' }); // the name is free again
});

test('a killed old clan is no longer active, whoever killed it is out, and an old member can bring it back', async () => {
  const [admin, a, b, x] = [await login('11111'), await login('22222'), await login('33333'), await login('44444')];
  await become(a, admin, PSTN);
  await become(b, admin, BOOMER);
  await a.ok('clans/take', { id: ICR });
  assert.equal((await b.ok(`clans/${ICR}`)).role, 'member');
  await a.ok(`clans/${ICR}/kill`, {});
  const dead = await b.ok(`clans/${ICR}`);
  assert.deepEqual([dead.clan.killed, dead.members, dead.former, dead.role, dead.ladders.some((s) => s.active)], [true, [], [PSTN], null, false]);
  assert.deepEqual([(await a.ok('me')).clans, (await b.ok('me')).clans], [[], []]);
  assert.deepEqual([(await a.ok(`player?id=${PSTN}`)).left, (await b.ok(`player?id=${BOOMER}`)).left], [[ICR], []], 'gone from the page of who killed it only');
  assert.deepEqual([(await a.ok('clans')).clans, (await a.ok('back')).clans], [[], []]);
  await b.no(403, 'clans/edit', { id: ICR });
  await admin.no(403, 'clans/edit', { id: ICR });
  await b.no(400, `clans/${ICR}/leave`, {});
  await x.no(403, 'clans/take', { id: ICR });
  await b.ok('clans/take', { id: ICR });
  const again = await b.ok(`clans/${ICR}`);
  assert.deepEqual([again.clan.killed, again.role, again.members.map((m) => m.id), again.ladders.some((s) => s.active)], [false, 'leader', [b.id], true]);
  await b.ok(`clans/${ICR}/kill`, {});
  await a.ok('clans/take', { id: ICR }); // also who left it
  assert.equal((await a.ok(`clans/${ICR}`)).role, 'leader');
  await admin.ok('admin/clan', { id: ICR, do: 'close' });
  await b.no(403, 'clans/take', { id: ICR });
});

test('the admin kills any clan: it is off the site, until the admin opens it again', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  const state = async (id) => { const r = await admin.ok('clans'); return [r.gone.includes(id), r.clans.some((k) => k.id === id)]; };
  await become(a, admin, PSTN);
  await a.no(403, `clans/${SWE}/kill`, {});
  await admin.ok(`clans/${SWE}/kill`, {}); // nobody has touched it before
  assert.deepEqual(await state(SWE), [true, false]);
  await a.no(404, `clans/${SWE}`);
  await admin.no(403, `clans/${SWE}/kill`, {}); // it is closed already

  // Someone else's, with a war planned; and one its leader has killed
  const p = await pair(), war = await agreed(p);
  await admin.ok(`clans/${p.A}/kill`, {});
  assert.deepEqual([(await p.b.ok(`wars/${war}`)).war.state, (await p.a.ok('me')).clans], ['cancelled', []]);
  await a.ok('clans/take', { id: ICR });
  await a.ok(`clans/${ICR}/kill`, {});
  await b.no(403, `clans/${ICR}/kill`, {});
  assert.deepEqual(await state(ICR), [false, false]);
  await admin.ok(`clans/${ICR}/kill`, {});
  assert.deepEqual(await state(ICR), [true, false]);
  await a.no(403, 'clans/take', { id: ICR });

  await admin.ok('admin/clan', { id: ICR, do: 'open' });
  await a.ok('clans/take', { id: ICR });
  assert.equal((await a.ok(`clans/${ICR}`)).role, 'leader');
});

test('a player\'s page says which clans they lead', async () => {
  const admin = await login('11111');
  const see = async (id) => (await call(`player?id=${id}`)).json(), led = async () => (await admin.ok('clans')).clans.find((k) => k.id === ICR)?.led;
  const old = async (id) => JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/p/${Number(id.slice(4)) % 200}.json`))).text())[id].clans.filter((k) => k.leader).map((k) => k.cid);
  assert.ok((await old(PSTN)).includes(ICR) && !(await old(BOOMER)).includes(ICR), 'as on the clan\'s old list');
  await admin.ok(`clans/${ICR}/member`, { player: BOOMER, do: 'leader' });
  assert.deepEqual([(await see(BOOMER)).leads, (await see(PSTN)).leads, await led()], [[ICR], [], undefined], 'made leader, without an account yet');
  const b = await login('22222', { fresh: true });
  await become(b, admin, BOOMER);
  const page = await see(BOOMER);
  assert.deepEqual([page.leads, page.clans.map((k) => [k.id, k.leader]), await led()], [[], [[ICR, 1]], 1], 'with one: led by them, so no longer by who led it on ClanBase');
});

test('the admin renames any player page, also one nobody has back', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222', { fresh: true }), await login('33333')];
  const see = async (id = BOOMER) => (await call(`player?id=${id}`)).json();
  const old = JSON.parse(await (await assets.fetch(new Request(`${SITE}/data/p/${Number(BOOMER.slice(4)) % 200}.json`))).text())[BOOMER].nick;
  await a.no(403, 'admin/rename', { player: BOOMER, nick: 'x' });
  await admin.no(404, 'admin/rename', { player: 'hid:1', nick: 'x' });
  await admin.no(400, 'admin/rename', { player: BOOMER, nick: 'x'.repeat(33) });
  await admin.ok('admin/rename', { player: BOOMER, nick: ' Boom ' });
  assert.equal((await see()).nick, 'Boom');
  assert.deepEqual((await b.ok('nicks')).nicks, [[BOOMER, 'Boom']], 'found by it');
  await admin.ok('admin/invite', { player: BOOMER, nick: 'Boom' });
  await admin.ok('admin/rename', { player: BOOMER, nick: 'Boomer' });
  assert.equal((await admin.ok('admin')).invites[0].nick, 'Boomer', 'a link that is out already');
  await admin.ok('admin/rename', { player: BOOMER, nick: '' });
  assert.deepEqual([(await see()).nick, (await b.ok('nicks')).nicks, (await admin.ok('admin')).invites[0].nick], [undefined, [], old], 'the original again');
  await admin.ok('admin/rename', { player: BOOMER, nick: 'Boom' });
  await become(a, admin, BOOMER);
  assert.deepEqual([(await see()).user.nick, (await see()).nick], ['Boom', undefined], 'theirs, by that nick');
  await admin.ok('admin/rename', { player: BOOMER, nick: 'Kaboom' });
  assert.equal((await see()).user.nick, 'Kaboom', 'the account goes along');
  assert.deepEqual((await b.ok('nicks')).nicks, [[BOOMER, 'Kaboom']]);
  await admin.no(400, 'admin/rename', { player: BOOMER, nick: '' });
  await admin.ok('admin/rename', { player: `user:${b.id}`, nick: 'Newbie' });
  assert.equal((await see(`user:${b.id}`)).user.nick, 'Newbie');
  await admin.no(409, 'admin/rename', { player: BOOMER, nick: 'newbie' });
});

test('the old accounts of one player are one: the first they got stands for all, until one is taken back', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  const page = async (id) => (await call(`player?id=${id}`)).json(), joined = async () => (await (await call('nicks')).json()).joined;
  const clansOf = (id) => JSON.parse(readFileSync(new URL(`../mockups/data/p/${Number(id.slice(4)) % 200}.json`, import.meta.url)))[id].clans.map((k) => k.cid);
  await become(a, admin, PSTN);
  assert.deepEqual([(await page(PSTN)).also, (await page(PSTN)).moved, await joined()], [undefined, undefined, []]);
  clock += 60;
  await become(a, admin, BOOMER);
  await become(b, admin, 'hid:2160278');
  assert.deepEqual(await page(BOOMER), { moved: PSTN });
  assert.deepEqual((await page(PSTN)).also, [{ id: BOOMER, left: [] }]);
  assert.deepEqual(await joined(), [[PSTN, new Set([...clansOf(PSTN), ...clansOf(BOOMER)]).size, [BOOMER]]]);
  assert.deepEqual([(await page('hid:2160278')).moved, (await page('hid:2160278')).also], [undefined, undefined]);
  // Both were in this clan: they are in it once, by the page that stands for them, and leave it with both
  await a.ok('clans/take', { id: ICR });
  assert.deepEqual((await b.ok(`clans/${ICR}`)).members.find((m) => m.id === a.id).players, [PSTN, BOOMER]);
  const one = await shared('/player/3047641'), same = await shared('/player/2647486');
  assert.deepEqual([one.title, one.about], [same.title, same.about], 'a shared link too');
  await a.ok(`clans/${ICR}/leave`, {});
  const now = await page(PSTN);
  assert.deepEqual([now.left, now.also], [[ICR], [{ id: BOOMER, left: [ICR] }]]);
  // Taken back: apart again
  await admin.ok('admin/unclaim', { player: PSTN });
  assert.deepEqual([(await page(BOOMER)).moved, (await page(BOOMER)).also, (await page(PSTN)).user, await joined()], [undefined, undefined, null, []]);
  await admin.ok('admin/user', { id: a.id, banned: true });
  assert.equal((await page(BOOMER)).moved, undefined);
});

test('the front page gets the old clans someone runs and the players who are back, once each', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  const look = async () => { const r = await (await call('back')).json(); return [r.clans.map((k) => k.id), r.players.map((p) => p.id)]; };
  assert.deepEqual(await look(), [[], []]);
  await become(a, admin, PSTN);
  await clanOf(b, 'New here', 0);
  assert.deepEqual(await look(), [[], [PSTN]], 'new players and clans are not back');
  await a.ok('clans/take', { id: ICR });
  await a.ok('request', { player: BOOMER });
  await admin.ok('admin/request', { player: BOOMER, user: a.id, approve: true });
  assert.deepEqual(await look(), [[ICR], [PSTN]], 'someone with two old accounts is there once');
  assert.deepEqual(Object.keys((await (await call('back')).json()).players[0]), ['id', 'nick', 'country'], 'no Discord name');
  await a.ok(`clans/${ICR}/leave`, {});
  assert.deepEqual((await look())[0], []);
});

// ---------- arranging wars
test('challenge, second map, accept', async () => {
  const { a, b, A, B } = await pair();
  const { id } = await a.ok('wars', dare(A, B));
  assert.ok(id >= 100000000);
  await a.no(409, `wars/${id}/answer`, { map: 'The Bridge' }); // not theirs to accept
  await b.no(400, `wars/${id}/answer`, {}); // needs a map
  await b.no(400, `wars/${id}/answer`, { map: 'The Hunt' }); // the challenger's map
  await b.no(400, `wars/${id}/answer`, { map: 'Omaha Beach' }); // not on this ladder
  await b.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  const w = (await a.ok(`wars/${id}`)).war;
  assert.deepEqual([w.state, w.map1, w.map2, w.turn], ['accepted', 'The Hunt', 'The Bridge', null]);
});

test('suggesting another time passes the turn back and forth', async () => {
  const { a, b, A, B } = await pair();
  const { id } = await a.ok('wars', dare(A, B));
  await b.ok(`wars/${id}/answer`, { map: 'The Bridge', at: clock + 5 * HOUR });
  await b.no(409, `wars/${id}/answer`, {});
  await a.ok(`wars/${id}/answer`, { at: clock + 6 * HOUR });
  clock += 7 * HOUR;
  assert.match(await b.no(409, `wars/${id}/answer`, {}), /passed/);
  await b.ok(`wars/${id}/answer`, { at: clock + HOUR });
  await a.ok(`wars/${id}/answer`, {});
  assert.equal((await a.ok(`wars/${id}`)).war.state, 'accepted');
});

test('challenges are checked', async () => {
  const { a, A, B } = await pair();
  for (const bad of [{ at: clock - 1 }, { at: clock + 61 * DAY }, { at: 'soon' }, { size: 3 }, { size: 13 }, { map: 'V2Shelter' }, { map: null }, { opponent: A }, { opponent: 5 }, { lid: 560 }, { lid: 1 }, { note: 'x'.repeat(301) }]) {
    await a.no(400, 'wars', dare(A, B, bad));
  }
  await a.ok('wars', dare(A, B));
  await a.no(409, 'wars', dare(A, B)); // one at a time
});

test('decline, withdraw, and call off: at once before the war, by both clans after its start', async () => {
  const { a, b, A, B } = await pair();
  let { id } = await a.ok('wars', dare(A, B));
  await b.ok(`wars/${id}/cancel`, {});
  assert.equal((await a.ok(`wars/${id}`)).war.state, 'declined');
  ({ id } = await a.ok('wars', dare(A, B)));
  await a.ok(`wars/${id}/cancel`, {});
  assert.equal((await a.ok(`wars/${id}`)).war.state, 'cancelled');
  ({ id } = await a.ok('wars', dare(A, B)));
  await b.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  await a.no(400, `clans/${A}/ladder`, { lid: 595, on: false }); // not with a war still on
  assert.equal((await a.ok(`wars/${id}/cancel`, {})).gone, true);
  await a.no(404, `wars/${id}`);
  assert.ok(!(await b.ok(`clans/${B}`)).wars.some((w) => w.id === id && w.state === 'accepted'));
  await a.ok(`clans/${A}/ladder`, { lid: 595, on: false });
  await a.ok(`clans/${A}/ladder`, { lid: 595, on: true });
  // One that should have started: both have to say so
  ({ id } = await a.ok('wars', dare(A, B)));
  await b.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  clock += HOUR;
  assert.equal((await a.ok(`wars/${id}/cancel`, {})).gone, undefined);
  await a.ok(`wars/${id}/cancel`, {}); // asking again changes nothing
  assert.equal((await b.ok(`wars/${id}`)).war.state, 'accepted');
  assert.equal((await b.ok(`wars/${id}/cancel`, {})).gone, true);
  await b.no(404, `wars/${id}`);
});

test('notes, usernames and open challenges stay between the two clans', async () => {
  const p = await pair();
  const x = await login('44444');
  const { id } = await p.a.ok('wars', dare(p.A, p.B));
  await x.no(404, `wars/${id}`);
  assert.equal((await x.ok(`clans/${p.A}`)).wars.length, 0);
  assert.equal((await p.b.ok(`wars/${id}`)).war.note, 'server 1.2.3.4');
  assert.equal((await p.b.ok(`wars/${id}`)).contacts, undefined, 'no usernames before the war is agreed');
  await p.b.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  assert.equal((await p.a.ok(`wars/${id}`)).contacts.length, 2);
  for (const path of [`wars/${id}`, `clans/${p.A}`, 'ladders/595', `player?id=${PSTN}`]) {
    const seen = JSON.stringify(await x.ok(path));
    assert.ok(!seen.includes('1.2.3.4'), path);
    assert.ok(!seen.includes('discord'), path);
  }
  await x.no(403, `wars/${id}/cancel`, {});
});

// ---------- messages
test('two players write to each other, and nobody else reads it', async () => {
  const [a, b, x] = [await login('22222'), await login('33333'), await login('44444')];
  const fresh = await login('55555', { fresh: true });
  assert.equal((await call('messages')).status, 401);
  await fresh.no(403, 'messages');
  await a.no(404, `messages/${fresh.id || 999}`, { text: 'hi' });
  await a.no(400, `messages/${a.id}`, { text: 'hi' });
  await a.no(400, `messages/${b.id}`, { text: ' \n ' });
  await a.no(400, `messages/${b.id}`, { text: 'x'.repeat(1001) });
  const sentMsg = await a.ok(`messages/${b.id}`, { text: '  Hello\u202e <b>you</b>\r\n\n\n\nsecond line ' });
  assert.equal(sentMsg.message.mine, true);
  assert.equal(sentMsg.message.text, 'Hello <b>you</b>\n\nsecond line');
  assert.ok(sentMsg.message.id > 0);
  clock += 5;
  await a.ok(`messages/${b.id}`, { text: 'Still there?' });
  assert.deepEqual([(await a.ok('me')).user.mail, (await b.ok('me')).user.mail, (await x.ok('me')).user.mail], [0, 2, 0]);
  const T = await b.ok(`messages/${a.id}`);
  assert.deepEqual(T.messages.map((m) => [m.text, m.mine, m.unread]), [['Hello <b>you</b>\n\nsecond line', false, true], ['Still there?', false, true]]);
  assert.equal(T.who.nick, 'user22222');
  assert.deepEqual(Object.keys(T.who), ['id', 'nick', 'country', 'player'], 'no Discord name');
  assert.equal((await b.ok('me')).user.mail, 2, 'asking for them is not reading them');
  await b.ok(`messages/${a.id}/seen`, { last: T.messages[0].id });
  assert.equal((await b.ok('me')).user.mail, 1, 'only what was on the screen');
  await a.ok(`messages/${b.id}/seen`, { last: T.messages[1].id });
  assert.equal((await b.ok('me')).user.mail, 1, 'the sender cannot do that for them');
  await b.ok(`messages/${a.id}/seen`, { last: T.messages[1].id });
  await b.ok(`messages/${a.id}`, { text: 'Yes' });
  await x.ok(`messages/${a.id}`, { text: 'Me too' });
  assert.deepEqual((await a.ok('messages')).people.map((p) => [p.nick, p.text, p.mine, p.unread]), [['user44444', 'Me too', 0, 1], ['user33333', 'Yes', 0, 1]]);
  await b.ok(`messages/${a.id}`, { text: 'Again' });
  assert.deepEqual((await a.ok('messages')).people.map((p) => p.nick), ['user33333', 'user44444'], 'whoever writes last is on top');
  assert.deepEqual((await x.ok(`messages/${b.id}`)).messages, []);
  assert.deepEqual((await x.ok('messages')).people.map((p) => p.nick), ['user22222']);
  await a.ok('me/delete', {});
  assert.deepEqual([(await b.ok('messages')).people, env.DB.sql.prepare('SELECT count(*) n FROM messages').get().n], [[], 0], 'gone with the account');
});

test('nobody can write to everyone, except the admin', async () => {
  const [admin, a, b] = [await login('11111'), await login('22222'), await login('33333')];
  await a.ok(`messages/${b.id}`, { text: 'one' });
  await a.ok(`messages/${b.id}`, { text: 'two' });
  for (let i = 0; i < 25; i++) env.DB.sql.exec(`INSERT INTO users (discord_id, discord_name, nick, ready, created) VALUES ('n${i}', 'n${i}', 'n${i}', 1, 1)`);
  const others = env.DB.sql.prepare("SELECT id FROM users WHERE nick LIKE 'n%'").all().map((u) => u.id);
  for (const id of others.slice(0, 19)) await a.ok(`messages/${id}`, { text: 'hi' });
  await a.no(429, `messages/${others[19]}`, { text: 'hi' });
  await a.ok(`messages/${b.id}`, { text: 'someone you wrote with before' });
  await b.ok(`messages/${a.id}`, { text: 'an answer' });
  await a.ok(`messages/${others[19]}`, { text: 'whoever answers no longer counts' });
  for (let i = 0; i < 37; i++) await a.ok(`messages/${b.id}`, { text: `${i}` });
  await a.no(429, `messages/${b.id}`, { text: 'too many' });
  clock += HOUR + 1;
  await a.ok(`messages/${b.id}`, { text: 'later' });
  for (const id of others) await admin.ok(`messages/${id}`, { text: 'hi' });
  for (let i = 0; i < 40; i++) await admin.ok(`messages/${others[0]}`, { text: `${i}` });
  await admin.no(400, `messages/${others[0]}`, { text: 'x'.repeat(1001) });
  await admin.ok('admin/user', { id: a.id, banned: true });
  assert.deepEqual([(await b.ok('me')).user.mail, (await b.ok('messages')).people], [0, []], 'whoever the admin blocks is gone here too');
});

// ---------- forums
const OLD_THREAD = '00FF7DAB';
const threads = async (who, game = 'aa') => (await who.ok(`forum?game=${game}`)).threads;
const rows = (t) => env.DB.sql.prepare(`SELECT count(*) n FROM ${t}`).get().n;

test('a new thread, answers and answers to those, for everyone to read', async () => {
  const [a, b, fresh] = [await login('22222'), await login('33333'), await login('44444', { fresh: true })];
  assert.equal((await call('forum', { body: { game: 'aa', title: 'Hi', text: 'x' } })).status, 401);
  await fresh.no(403, 'forum', { game: 'aa', title: 'Hi', text: 'x' });
  for (const bad of [{ game: 'cod' }, { title: ' ' }, { text: '\n' }, { title: 'x'.repeat(101) }, { text: 'x'.repeat(4001) }]) await a.no(400, 'forum', { game: 'aa', title: 'Hi', text: 'x', ...bad });
  const { id } = await a.ok('forum', { game: 'aa', title: 'Who still\nplays?', text: ' One <b>two</b>\r\n\n\n\nthree\u202e ' });
  clock += 60;
  const first = (await a.ok(`thread?id=${id}`)).posts[0].id;
  const r1 = (await b.ok('thread', { id: String(id), parent: first, text: 'Me' })).id;
  await a.ok('thread', { id, parent: r1, text: 'Good' });
  for (const parent of [r1 + 9, -1]) await b.no(404, 'thread', { id, parent, text: 'x' });
  for (const parent of [null, 0, 'x']) await b.no(400, 'thread', { id, parent, text: 'x' });
  await b.no(404, 'thread', { id: id + 5, parent: first, text: 'x' });
  const T = await (await call(`thread?id=${id}`)).json();
  assert.deepEqual([T.game, T.title, T.posts.map((p) => [p.parent, p.nick, p.text])], ['aa', 'Who still plays?', [[null, 'user22222', 'One <b>two</b>\n\nthree'], [first, 'user33333', 'Me'], [r1, 'user22222', 'Good']]]);
  assert.ok(!JSON.stringify(T).includes('discord'));
  assert.deepEqual(await threads(a), [{ id, title: 'Who still plays?', replies: 2, starter: 'user22222', first: clock - 60, last: clock, by: 'user22222' }]);
  assert.deepEqual(await threads(a, 'sh'), []);
  for (const x of [id + 1, '0', 'x', '']) await a.no(404, `thread?id=${x}`);
});

test("ClanBase's old threads can be answered, and stay as they are", async () => {
  const [a, b, admin] = [await login('22222'), await login('33333'), await login('11111')];
  assert.deepEqual((await a.ok(`thread?id=${OLD_THREAD}`)).posts, []);
  const T = JSON.parse(readFileSync(new URL(`../mockups/data/forum/${OLD_THREAD}.json`, import.meta.url)));
  await a.no(404, 'thread', { id: OLD_THREAD, parent: -(T.posts.length + 1), text: 'x' });
  await a.no(404, 'thread', { id: '00FFFFFF', parent: -1, text: 'x' });
  assert.equal(rows('threads'), 0);
  const x = (await a.ok('thread', { id: OLD_THREAD, parent: -T.posts.length, text: 'Years later' })).id;
  await b.ok('thread', { id: OLD_THREAD, parent: x, text: 'Indeed' });
  const [t, ...more] = await threads(a, T.game);
  assert.deepEqual([t.id, t.title, t.replies, t.starter, t.by, more.length, rows('threads')], [OLD_THREAD, T.title, 2, null, 'user33333', 0, 1]);
  await a.no(404, 'thread?id=1'); // it has one address
  await admin.ok(`posts/${x}/delete`, {}); // only that post
  assert.deepEqual((await a.ok(`thread?id=${OLD_THREAD}`)).posts.map((p) => [p.parent, p.nick, p.text]), [[-T.posts.length, null, ''], [x, 'user33333', 'Indeed']]);
});

test('your own posts can be changed and deleted, by the admin everyone\'s', async () => {
  const [a, b, admin] = [await login('22222'), await login('33333'), await login('11111')];
  const { id } = await a.ok('forum', { game: 'sh', title: 'Tpyo', text: 'one' });
  const see = async () => (await a.ok(`thread?id=${id}`)).posts;
  const first = (await see())[0].id, r = (await b.ok('thread', { id, parent: first, text: 'two' })).id;
  await b.no(403, `posts/${first}`, { title: 'Mine', text: 'x' });
  await admin.no(403, `posts/${first}`, { title: 'Mine', text: 'x' });
  await b.no(403, `posts/${first}/delete`, {});
  await a.no(400, `posts/${first}`, { text: 'no title' });
  await a.ok(`posts/${first}`, { title: 'Typo', text: 'one' });
  assert.deepEqual([(await a.ok(`thread?id=${id}`)).title, (await see())[0].edited], ['Typo', null], 'only the title changed');
  await b.ok(`posts/${r}`, { title: 'not theirs to change', text: 'two!' });
  assert.deepEqual([(await a.ok(`thread?id=${id}`)).title, (await see())[1].text, (await see())[1].edited], ['Typo', 'two!', clock]);

  await a.ok(`posts/${first}/delete`, {}); // answered: the answer stays
  assert.deepEqual((await see()).map((p) => [p.nick, p.text, p.user]), [[null, '', null], ['user33333', 'two!', b.id]]);
  assert.deepEqual((await threads(a, 'sh')).map((t) => [t.starter, t.replies]), [[null, 1]]);
  await a.no(404, 'thread', { id, parent: first, text: 'to nobody' });
  await b.ok(`posts/${r}/delete`, {}); // the last one: nothing is left of the thread
  assert.deepEqual([rows('threads'), rows('posts')], [0, 0]);
  await b.no(404, `posts/${r}/delete`, {});

  const next = await a.ok('forum', { game: 'sh', title: 'Spam', text: 'one' });
  assert.ok(next.id > id, 'an address is never used twice');
  const p = (await a.ok(`thread?id=${next.id}`)).posts[0].id;
  await b.ok('thread', { id: next.id, parent: p, text: 'two' });
  await admin.ok(`posts/${p}/delete`, {}); // with every answer
  assert.deepEqual([rows('threads'), rows('posts')], [0, 0]);
});

test('the posts of who is blocked or has left are gone, others\' stay', async () => {
  const [a, b, admin] = [await login('22222'), await login('33333'), await login('11111')];
  const { id } = await a.ok('forum', { game: 'aa', title: 'Mine', text: 'one' });
  const { id: alone } = await a.ok('forum', { game: 'aa', title: 'Nobody answers', text: 'one' });
  const first = (await a.ok(`thread?id=${id}`)).posts[0].id;
  await b.ok('thread', { id, parent: first, text: 'two' });
  await admin.ok('admin/user', { id: a.id, banned: true });
  assert.deepEqual((await threads(b)).map((t) => [t.id, t.starter, t.replies]), [[id, null, 1]]);
  assert.deepEqual((await b.ok(`thread?id=${id}`)).posts.map((p) => [p.nick, p.text]), [[null, ''], ['user33333', 'two']]);
  await b.no(404, `thread?id=${alone}`);
  await admin.ok('admin/user', { id: a.id, banned: false });
  assert.equal((await threads(b)).length, 2, 'back with them');
  await (await login('22222')).ok('me/delete', {});
  assert.deepEqual(env.DB.sql.prepare('SELECT user_id, text FROM posts ORDER BY id').all().map((p) => [p.user_id, p.text]), [[null, ''], [b.id, 'two']]);
  assert.deepEqual((await threads(b)).map((t) => t.id), [id]);
});

test('you hear of answers to your posts, also to those from ClanBase, until you have seen them', async () => {
  const [a, b, admin] = [await login('22222'), await login('33333'), await login('11111')];
  const n = async (who) => (await who.ok('me')).user.answers;
  const list = async (who) => (await who.ok('answers')).answers.map((x) => [x.thread, x.by, x.id]);
  const { id } = await a.ok('forum', { game: 'aa', title: 'Mine', text: 'one' });
  const first = (await a.ok(`thread?id=${id}`)).posts[0].id;
  const r1 = (await b.ok('thread', { id, parent: first, text: 'two' })).id;
  await a.ok('thread', { id, parent: first, text: 'to myself' });
  const r2 = (await a.ok('thread', { id, parent: r1, text: 'three' })).id;
  assert.deepEqual([await n(a), await list(a), await n(b), await list(b), await n(admin)], [1, [[id, 'user33333', r1]], 1, [[id, 'user22222', r2]], 0]);
  assert.equal((await call('answers')).status, 401);
  for (const posts of [undefined, 'x', ['x']]) await a.no(400, 'answers/seen', { posts });
  await a.ok('answers/seen', { posts: [r1, r2] });
  assert.deepEqual([await n(a), await n(b)], [0, 1], 'only your own');
  await admin.ok('admin/user', { id: a.id, banned: true });
  assert.deepEqual([await n(b), await list(b)], [0, []]);
  await admin.ok('admin/user', { id: a.id, banned: false });
  assert.equal(await n(b), 1);
  const back = await login('22222');
  await back.ok(`posts/${r2}/delete`, {});
  assert.deepEqual([await n(b), rows('unread')], [0, 0]);

  // An old thread: the answer is for who has the old account back
  const T = JSON.parse(readFileSync(new URL(`../mockups/data/forum/${OLD_THREAD}.json`, import.meta.url)));
  const at = T.posts.findIndex((p) => p[1]), nobody = T.posts.findIndex((p) => !p[1] || p[1] !== T.posts[at][1]);
  await become(b, admin, T.posts[at][1]);
  await back.ok('thread', { id: OLD_THREAD, parent: -(nobody + 1), text: 'to someone who is not here' });
  assert.equal(rows('unread'), 0);
  await back.ok('thread', { id: OLD_THREAD, parent: -(at + 1), text: 'to you, years later' });
  assert.deepEqual((await list(b)).map((x) => x.slice(0, 2)), [[OLD_THREAD, 'user22222']]);
  await b.ok('me/delete', {});
  assert.equal(rows('unread'), 0);
});

test('nobody can fill the forums', async () => {
  const a = await login('22222');
  let id;
  for (let i = 0; i < 5; i++) ({ id } = await a.ok('forum', { game: 'aa', title: `${i}`, text: 'x' }));
  await a.no(429, 'forum', { game: 'aa', title: 'six', text: 'x' });
  const parent = (await a.ok(`thread?id=${id}`)).posts[0].id;
  for (let i = 0; i < 15; i++) await a.ok('thread', { id, parent, text: 'x' });
  await a.no(429, 'thread', { id, parent, text: 'x' });
  clock += HOUR + 1;
  await a.ok('thread', { id, parent, text: 'x' });
});

test("a player's page says when they were last here", async () => {
  const [admin, a] = [await login('11111'), await login('22222')];
  await become(a, admin, PSTN);
  const seen = async (id = PSTN) => (await (await call(`player?id=${id}`)).json()).user.seen;
  const hour = (t) => t - (t % HOUR);
  assert.equal(await seen(), hour(clock));
  const visits = () => env.DB.sql.prepare('SELECT at FROM visits WHERE user_id = ?').get(a.id).at;
  const first = visits();
  clock += 300;
  await a.ok('me');
  assert.equal(visits(), first, 'not written down with every page');
  clock += 3 * DAY;
  await admin.ok('me');
  assert.equal(await seen(), hour(first), 'someone else looking is no visit');
  await a.ok('me');
  assert.equal(await seen(), hour(clock));
  assert.equal((await admin.ok('admin')).users.find((u) => u.id === a.id).seen, clock, 'the admin sees the time');
  env.DB.sql.exec('DELETE FROM visits');
  assert.ok(await seen() > 0, 'from before this was kept: when they came');
  assert.equal((await (await call('player?id=hid:2612606')).json()).user, null);
});

// ---------- links shared on Discord
const DISCORD = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const shared = async (path, agent = DISCORD, headers = {}) => {
  const html = await (await worker.fetch(new Request(SITE + path, { headers: { 'user-agent': agent, ...headers } }), env)).text();
  const tag = (k) => html.match(new RegExp(`<meta property="og:${k}" content="([^"]*)">`))?.[1];
  return { html, title: tag('title'), about: tag('description'), image: tag('image') };
};
test("a clan's preview counts its old members, as its page does: not the former ones", async () => {
  const [admin, a, x] = [await login('11111'), await login('22222'), await login('44444')];
  await become(a, admin, PSTN);
  await a.ok('clans/take', { id: ICR });
  const roster = (await archiveClan({ env, url: new URL(SITE) }, ICR)).roster, listed = roster.filter((r) => r[11]), once = roster.find((r) => !r[11] && r[0])[0];
  const members = async () => Number((await shared(`/clan/${ICR}`)).about.match(/(\d+) members/)[1]);
  assert.equal(await members(), listed.length, 'someone back counts once');
  await x.ok('clans/join', { token: (await a.ok(`clans/${ICR}`)).clan.join });
  assert.equal(await members(), listed.length + 1);
  await a.ok(`clans/${ICR}/member`, { player: listed.find((r) => r[0] !== PSTN)[0], do: 'remove' });
  assert.equal(await members(), listed.length, 'and someone kicked no longer');
  await a.ok(`clans/${ICR}/section`, { do: 'place', player: once, section: '' });
  assert.equal(await members(), listed.length + 1, 'a former member who was put in the list does');
});

test('a shared link to an old clan has the name it goes by here', async () => {
  const admin = await login('11111'), INS = 1207493, C = await archiveClan({ env, url: new URL(SITE) }, INS);
  assert.match((await shared(`/clan/${INS}`)).title, new RegExp(C.name));
  await admin.ok('clans/edit', { id: INS });
  await admin.ok(`clans/${INS}`, { name: 'Sleepless', tag: '', country: 'Iceland' });
  const { title, about } = await shared(`/clan/${INS}`);
  assert.match(title, /Sleepless/);
  assert.match(about, /^Iceland/);
});

test('a shared link shows what the page is about', async () => {
  const p = await pair();
  const player = await shared('/player/2612606');
  assert.equal(player.title, 'Inco^');
  assert.match(player.about, /^France · \d+ clans\nClans: /);
  assert.match(player.image, /\/img\/clanbase\.png\?v=\d+$/);
  assert.match(player.html, /"twitter:card" content="summary"/);
  const home = await shared('/');
  assert.match(home.image, /\/img\/banner\.png\?v=\d+$/, 'the front page has the big picture');
  assert.match(home.html, /"twitter:card" content="summary_large_image"/);
  for (const [{ html, image }, size] of [[player, '512x512'], [home, '1200x630']]) {
    const r = await assets.fetch(new Request(image)), png = new DataView(await r.arrayBuffer());
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.equal(`${png.getUint32(16)}x${png.getUint32(20)}`, size);
    assert.equal(['width', 'height'].map((k) => html.match(new RegExp(`og:image:${k}" content="(\\d+)"`))[1]).join('x'), size);
  }
  assert.equal((await shared('/player/3014732')).title, 'SnideR', 'a page that moved');
  assert.match((await shared('/clan/9000001')).about, /🥇 MoHAA MGL Fall 2021 - Default/);
  assert.match((await shared('/clan/9000001')).html, /<meta name="description" content="[^"]*Winner MoHAA MGL Fall 2021 - Default/, 'in words for search engines');
  assert.match((await shared('/clan/1001236')).about, /Winner second league/, "a lower league's says so");
  assert.match((await shared('/clan/283902')).about, /1,720 matches/, 'clan preview counts full archived ladder matches played');
  assert.match((await shared('/clan/283902/matches')).about, /1,720 matches/, 'clan matches subview preview counts full archived matches played');
  assert.match((await shared('/ladder/595')).about, /open now.*\n🥇 .+ \(1\.000\)/);
  assert.match((await shared(`/clan/${p.A}`)).about, /Belgium · 1 member\nObjective Realism: 1\.000/);
  assert.equal((await shared('/match/1291005')).title, 'FF 10–30 The Dalay Lamas Clan');
  assert.match((await shared('/')).title, /ClanBase/);
  assert.match((await shared('/account')).title, /Log in/);
  const { id } = await p.a.ok('forum', { game: 'sh', title: 'Who plays?', text: 'x' });
  assert.deepEqual([(await shared(`/thread/${id}`)).title, (await shared(`/thread/${id}`)).about], ['Who plays?', 'Spearhead forum · by user22222 · 15 Jan 2027']);
  assert.notEqual((await shared('/thread/00FF7DAB')).title, (await shared('/')).title);
  assert.match((await shared('/player/2612606')).html, /<meta name="description" content="France · \d+ clans\. Clans: /);
  for (const path of ['/player/999', '/clan/3', '/war/3', '/thread/x', '/ladder/3', '/match/3']) assert.equal((await shared(path)).title, (await shared('/')).title, path);
});
test('a shared link shows nothing that is not for everyone, and a browser gets the page as it is', async () => {
  const p = await pair();
  const { id } = await p.a.ok('wars', dare(p.A, p.B));
  assert.equal((await shared(`/war/${id}`, DISCORD, { cookie: p.a.cookie })).title, (await shared('/')).title);
  await p.b.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  const war = await shared(`/war/${id}`);
  assert.match(war.title, / vs /);
  for (const path of [`/war/${id}`, `/clan/${p.A}`, '/ladder/595']) {
    const { html } = await shared(path);
    assert.ok(!html.includes('1.2.3.4') && !html.includes('user1'), path);
  }
  const evil = await clanOf(await login('55555'), '"><script>alert(1)</script>$&');
  const { html, title } = await shared(`/clan/${evil}`);
  assert.ok(!html.includes('<script>alert'));
  assert.equal(title, '&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;$&amp;');
  assert.equal((await shared('/player/2612606', 'Mozilla/5.0 Firefox/150.0')).title, undefined);
});

// ---------- results
test('one clan reports, the other confirms, both ratings move', async () => {
  const p = await pair();
  const { id } = await p.a.ok('wars', dare(p.A, p.B));
  await p.b.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  await p.a.no(409, `wars/${id}/report`, { rounds: [9, 5, 8, 6] }); // not played yet
  clock += 2 * HOUR;
  for (const rounds of [[9, 5, 8], [9, 5, 0, 0], [9, 5, -1, 6], [9, 5, 1.5, 6], [31, 0, 1, 1], '9']) await p.a.no(400, `wars/${id}/report`, { rounds });
  await p.a.ok(`wars/${id}/report`, { rounds: [9, 5, 8, 6] });
  const at = (await p.a.ok(`wars/${id}`)).war.reported_at;
  await p.a.no(409, `wars/${id}/confirm`, { reported_at: at }); // not by themselves
  await p.b.ok(`wars/${id}/confirm`, { reported_at: at });
  await p.b.no(409, `wars/${id}/confirm`, { reported_at: at }); // not twice
  await p.b.no(409, `wars/${id}/report`, { rounds: [0, 14, 0, 14] });
  const [A, B] = [await standing(p.a, 595, p.A), await standing(p.a, 595, p.B)];
  assert.deepEqual([A.rating, A.w, A.l, A.streak], [1050, 1, 0, 1]);
  assert.deepEqual([B.rating, B.w, B.l, B.streak], [950, 0, 1, -1]);
});

test('a result changed just before it is confirmed is not confirmed', async () => {
  const p = await pair();
  const id = await agreed(p);
  await p.a.ok(`wars/${id}/report`, { rounds: [9, 5, 8, 6] });
  const seen = (await p.b.ok(`wars/${id}`)).war.reported_at;
  clock += 5;
  await p.a.ok(`wars/${id}/report`, { rounds: [14, 0, 14, 0] });
  await p.b.no(409, `wars/${id}/confirm`, { reported_at: seen });
});

test('without an answer a result counts after 48 hours', async () => {
  const p = await pair();
  const id = await agreed(p);
  await p.b.ok(`wars/${id}/report`, { rounds: [7, 7, 7, 7] });
  clock += 47 * HOUR;
  await worker.scheduled({}, env);
  assert.equal((await p.a.ok(`wars/${id}`)).war.state, 'reported');
  clock += HOUR;
  await worker.scheduled({}, env);
  const w = (await p.a.ok(`wars/${id}`)).war;
  assert.deepEqual([w.state, w.result, w.points], ['final', 0, 0]);
  assert.equal((await standing(p.a, 595, p.A)).d, 1);
});

test('a no-show can be reported after 15 minutes and moves 10 points', async () => {
  const p = await pair();
  const { id } = await p.a.ok('wars', dare(p.A, p.B));
  await p.b.ok(`wars/${id}/answer`, { map: 'The Bridge' });
  clock += HOUR + 60;
  await p.b.no(409, `wars/${id}/report`, { noshow: true });
  clock += 15 * 60;
  await p.b.ok(`wars/${id}/report`, { noshow: true });
  await p.a.ok(`wars/${id}/confirm`, { reported_at: clock });
  assert.equal((await standing(p.a, 595, p.B)).rating, 1010);
  assert.equal((await standing(p.a, 595, p.A)).rating, 990);
});

test('a dispute waits for the admin, who can correct the result later too', async () => {
  const p = await pair();
  const admin = await login('11111');
  const id = await agreed(p);
  await p.a.ok(`wars/${id}/report`, { rounds: [14, 0, 14, 0] });
  await p.b.no(400, `wars/${id}/dispute`, { reported_at: clock, text: '' });
  await p.b.ok(`wars/${id}/dispute`, { reported_at: clock, text: 'We won this' });
  clock += 3 * DAY;
  await worker.scheduled({}, env);
  assert.equal((await p.a.ok(`wars/${id}`)).war.state, 'disputed');
  await p.b.no(403, 'admin/war', { id, rounds: [0, 14, 0, 14] });
  assert.equal((await admin.ok('admin')).disputes[0].dispute, 'We won this');
  await admin.ok('admin/war', { id, rounds: [0, 14, 0, 14] });
  assert.equal((await standing(p.a, 595, p.B)).rating, 1050);

  const next = await agreed(p); // 950 against 1050
  await p.a.ok(`wars/${next}/report`, { rounds: [8, 6, 8, 6] });
  await p.b.ok(`wars/${next}/confirm`, { reported_at: clock });
  assert.equal((await standing(p.a, 595, p.A)).rating, 950 + 64);
  await admin.ok('admin/war', { id, rounds: [14, 0, 14, 0] }); // the first one was right after all
  const A = await standing(p.a, 595, p.A);
  assert.deepEqual([A.rating, A.w, A.l, A.streak], [1050 + 64, 2, 0, 2]);
  await admin.ok('admin/war', { id, cancel: true });
  assert.equal((await standing(p.a, 595, p.A)).w, 1);
});

test('wars nobody follows up on are called off', async () => {
  const p = await pair();
  const id = await agreed(p);
  clock += 15 * DAY;
  await worker.scheduled({}, env);
  assert.equal((await p.a.ok(`wars/${id}`)).war.state, 'cancelled');
});

test('rating points', () => {
  assert.equal(points(1000, 1000, 1, 0), 50);
  assert.equal(points(1000, 1000, 0, 0), 0);
  assert.equal(points(1400, 1000, 1, 0), 9);
  assert.equal(points(1400, 1000, 2, 0), -91);
  assert.equal(points(1400, 1000, 0, 0), -41);
  assert.equal(points(1400, 1000, 2, 1), -10);
});

// ---------- the admin, and leaving
test('the admin closes and reopens clans, and blocks players', async () => {
  const p = await pair();
  const admin = await login('11111');
  const { id } = await p.a.ok('wars', dare(p.A, p.B));
  await p.b.no(403, 'admin/clan', { id: p.A, do: 'close' });
  await admin.ok('admin/clan', { id: p.A, do: 'close' });
  await p.a.no(404, `clans/${p.A}`);
  assert.equal((await p.b.ok(`wars/${id}`)).war.state, 'cancelled');
  assert.equal(await standing(p.b, 595, p.A), undefined);
  await admin.ok('admin/clan', { id: p.A, do: 'open' });
  assert.equal((await admin.ok(`clans/${p.A}`)).role, 'leader');
  await admin.no(400, 'admin/user', { id: admin.id, banned: true });
  await admin.ok('admin/user', { id: p.b.id, banned: true });
  assert.equal((await p.b.ok('me')).user, null);
  assert.match((await login('33333')).res.headers.get('location'), /login=banned/);
});

test('deleting an account removes everything about the person, not the war results', async () => {
  const p = await pair();
  const admin = await login('11111');
  await become(p.a, admin, PSTN);
  const id = await agreed(p);
  await p.a.ok(`wars/${id}/report`, { rounds: [9, 5, 8, 6] });
  await p.b.ok(`wars/${id}/confirm`, { reported_at: clock });
  await p.a.ok('me/delete', {});
  assert.equal((await p.a.ok('me')).user, null);
  for (const t of ['users', 'sessions', 'claims', 'requests', 'invitations', 'members', 'clans', 'wars']) {
    const rows = JSON.stringify(env.DB.sql.prepare(`SELECT * FROM ${t}`).all());
    assert.ok(!rows.includes('22222') && !rows.includes(PSTN), t);
  }
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM members WHERE user_id = ?').get(p.a.id).n, 0);
  assert.equal((await p.b.ok(`wars/${id}`)).war.state, 'final');
  await become(p.b, admin, PSTN); // free to be asked for again
});

test('the lists everyone gets are read once, and again after a change', async () => {
  const p = await pair();
  const asked = [], { prepare } = env.DB;
  env.DB.prepare = (sql) => { asked.push(sql); return prepare(sql); };
  const reads = async (path, who) => { asked.length = 0; const r = who ? await who.ok(path) : await (await call(path)).json(); return [asked.length, r]; };
  for (const path of ['clans', 'back', 'nicks', 'ladders/595', 'forum', 'forum?game=sh']) {
    const [first, one] = await reads(path), [again, two] = await reads(path, p.b);
    assert.ok(first > 1, path);
    assert.deepEqual([again, asked[0]], [1, 'SELECT n FROM stamp'], path);
    assert.deepEqual({ status: 200, ...one }, two, path);
  }
  assert.notDeepEqual((await reads('forum'))[1], undefined);
  await p.a.ok(`messages/${p.b.id}`, { text: 'hi' }); // in none of them
  assert.equal((await reads('ladders/595'))[0], 1);
  await p.a.ok(`clans/${p.A}`, { name: 'Alpha II', tag: 'T', country: 'Belgium' });
  const [n, L] = await reads('ladders/595');
  assert.ok(n > 1 && L.clans.some((k) => k.name === 'Alpha II'));
  assert.equal((await reads('ladders/595?x=1'))[0], 1, 'an address made up by someone is not another list');
  env.VERSION = { id: 'next' };
  assert.ok((await reads('ladders/595'))[0] > 1, 'a new version of the site reads them again');
  env.DB.sql.prepare('UPDATE clans SET name = ? WHERE id = ?').run('By hand', p.A);
  clock += 601;
  assert.ok((await reads('ladders/595'))[1].clans.some((k) => k.name === 'By hand'), 'after ten minutes also what was changed in the database by hand');
  // ?ids= is about who asks
  await reads(`clans?ids=${p.A}`, p.a);
  assert.ok(asked.some((x) => x.includes('sessions')));
});

// ---------- opening pages fast (site.js, mockups/early.js)
const get = (path) => worker.fetch(new Request(SITE + path), env);
const KEPT = /immutable/;

test('browsers keep scripts, stylesheets and data by their version, and nothing else', async () => {
  for (const path of ['/', '/clan/503584', '/account', '/challenge', '/admin', '/war/5', '/nothing-here']) {
    const res = await get(path), html = await res.text();
    assert.doesNotMatch(res.headers.get('cache-control'), KEPT);
    assert.match(html, /<script>window\.cbSite=\{"v":"\w+","open":\[\d/, path);
    assert.doesNotMatch(html, /src="\/early\.js"/);
    const linked = [...html.matchAll(/(?:href|src)="(\/[a-z]+\.(?:css|js)[^"]*)"/g)].map((m) => m[1]);
    assert.ok(linked.length >= 4, path);
    for (const file of linked) {
      assert.match(file, /\?v=\w{12}$/);
      const r = await get(file);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('cache-control'), KEPT, file);
    }
  }
  assert.match((await get(`/data/ladders.json?v=${DATA_V}`)).headers.get('cache-control'), KEPT);
  assert.match((await get(`/old-nicks.json?v=${DATA_V}`)).headers.get('cache-control'), KEPT);
  // From another version of the site, just after a deploy, or without one
  for (const path of ['/archive.js', '/archive.js?v=202612222018', `/archive.js?v=${DATA_V}`, '/data/ladders.json', '/data/ladders.json?v=older', '/data/none.json?v=' + DATA_V]) {
    assert.doesNotMatch((await get(path)).headers.get('cache-control') || '', KEPT, path);
  }
});

// Runs mockups/early.js as the page at `path` does
function early(path, { answers = {}, kept = {}, site = { v: 'x', open: [560] } } = {}) {
  const asked = [], on = {};
  const store = Object.create({ getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }, setItem(k, v) { this[k] = v; }, removeItem(k) { delete this[k]; } });
  Object.assign(store, kept);
  const window = { cbSite: site };
  vm.runInNewContext(readFileSync(new URL('../mockups/early.js', import.meta.url), 'utf8'), {
    window, location: new URL(path, SITE), sessionStorage: store, navigator: {}, URL, setTimeout, clearTimeout,
    document: { addEventListener: (type, run) => { on[type] = run; } },
    fetch: async (url) => { asked.push(url); const a = answers[url]; return a === undefined ? new Response('', { status: 500 }) : new Response(a); },
  });
  return { window, asked, store, on };
}

test('a page asks at once for the files it reads', async () => {
  const has = async (path, file, id) => {
    const { asked } = early(path);
    assert.ok(asked.includes(`/data/${file}?v=x`), `${path}: ${asked}`);
    for (const url of asked.filter((x) => !x.startsWith('/api/'))) assert.equal((await assets.fetch(new Request(SITE + url))).status, 200, url);
    if (id) assert.ok((await (await assets.fetch(new Request(`${SITE}/data/${file}`))).json())[id], `${id} in ${file}`);
    return asked.filter((x) => x.startsWith('/api/')).join(' ');
  };
  assert.equal(await has('/clan/503584', 'c/84.json', 503584), '/api/me /api/clans /api/clans/503584');
  assert.equal(await has('/clan/503584/matches', 'ladders.json'), '/api/me /api/clans /api/clans/503584');
  assert.equal(await has('/player/2647486', 'p/86.json', PSTN), `/api/me /api/clans /api/player?id=${PSTN}`);
  assert.match(await has('/player/p9000001', 'p/1.json', 'pid:9000001'), /id=pid:9000001$/);
  assert.equal(await has('/ladder/560', 'l/560.json'), '/api/me /api/clans /api/ladders/560');
  assert.equal(await has('/ladder/766', 'l/766.json'), '/api/me /api/clans');
  assert.equal(await has('/match/1276001', 'm/1.json', 1276001), '/api/me /api/clans');
  assert.match(await has('/thread/00FF7DAB', 'forum/00FF7DAB.json'), /thread\?id=00FF7DAB$/);
  assert.match(await has('/forum', 'forum-index.json'), /forum\?game=aa$/);
  assert.match(await has('/forum/spearhead', 'forum-index-sh.json'), /forum\?game=sh$/);
  assert.deepEqual(early('/thread/5').asked.filter((x) => x.includes('/forum/') || x.includes('thread')), ['/api/thread?id=5']); // started here
  await has('/allied-assault', 'index.json');
  await has('/spearhead', 'index-sh.json');
  assert.match(await has('/search', 'search-players.json'), /nicks$/);
  assert.equal(await has('/', 'cups.json'), '/api/me /api/back');
  assert.deepEqual(early('/clan/10000001').asked.filter((x) => x.includes('/c/')), []); // new here
});

test('the lighter way: files without the worker, and nothing ahead of time', async () => {
  const toml = execFileSync('sh', [new URL('./lean.sh', import.meta.url).pathname], { encoding: 'utf8' });
  const first = JSON.parse(toml.match(/^run_worker_first = (\[[^\]]*\])/m)[1].replace(/,\s*\]$/, ']'));
  assert.deepEqual([first.includes('/'), first.includes('/account'), first.some((x) => /data|\.js$|\.css$|\.json$/.test(x))], [true, true, false]);
  assert.match(toml, /^\[vars\]\nLEAN = "1"\nDISCORD_CLIENT_ID/m);
  const point = async (cbSite) => {
    const { asked, on } = early('/', { site: cbSite }), a = { origin: SITE, pathname: '/clan/5' }, n = asked.length;
    on.pointerover({ target: { closest: () => a } });
    await new Promise((done) => setTimeout(done, 120));
    const pointed = asked.length - n;
    on.pointerdown({ target: { closest: () => a } });
    return [pointed > 0, asked.length > n];
  };
  assert.deepEqual([await point({ v: 'x', open: [560] }), await point({ v: 'x', open: [560], lean: 1 })], [[true, true], [false, true]]);
});

test('a page is drawn with the last answer of the league, and again when today\'s is another', async () => {
  const names = '{"clans":[]}', renamed = '{"clans":[{"id":5}]}';
  let { window: w, store } = early('/clan/5', { answers: { '/api/clans': renamed, '/api/me': '{"user":null}' }, kept: { 'cb clans': names } });
  assert.equal(JSON.stringify(await w.cbLive('clans')), names);
  assert.equal(await w.cbNews(), true);
  assert.equal(JSON.stringify(await w.cbLive('clans')), renamed);
  assert.equal(await w.cbNews(), false);
  assert.equal(store['cb clans'], renamed);

  ({ window: w, store } = early('/clan/5', { answers: { '/api/clans': names }, kept: { 'cb clans': names, 'cb clans/5': '{"clan":1}' } }));
  await w.cbLive('clans');
  assert.equal(JSON.stringify(await w.cbLive('clans/5')), '{"clan":1}');
  assert.equal(await w.cbNews(), false); // the same, or no answer today
  assert.equal(await w.cbLive('clans/6'), null);
  w.cbForget();
  assert.deepEqual(Object.keys(store), []);
});

test('audit fixes: started wars survive kill/leave, strict ladder ids, cache hygiene, active member guard, unclaim, join_token rotation, solo leave, and early.js hover', async () => {
  // H1: killing or leaving a clan after an accepted war starts does not cancel the war
  const p = await pair();
  const startedWar = await agreed(p);
  const w1 = (await p.a.ok(`wars/${startedWar}`)).war;
  clock = w1.at + 60;
  await p.a.ok(`clans/${p.A}/leave`, {}); // sole member leaves -> clan empty
  assert.equal((await p.b.ok(`wars/${startedWar}`)).war.state, 'accepted', 'leaving after start does not dodge the war');
  await p.b.ok(`wars/${startedWar}/report`, { rounds: [10, 4, 10, 4] });
  assert.equal((await p.b.ok(`wars/${startedWar}`)).war.state, 'reported');

  const c1 = await login('66661'), c2 = await login('66662');
  const C1 = await clanOf(c1, 'Gamma', 595), C2 = await clanOf(c2, 'Delta', 595);
  const wKill = await agreed({ a: c1, b: c2, A: C1, B: C2 });
  const atKill = (await c1.ok(`wars/${wKill}`)).war.at;
  clock = atKill + 60;
  await c1.ok(`clans/${C1}/kill`, {});
  assert.equal((await c2.ok(`wars/${wKill}`)).war.state, 'accepted', 'leader killing clan after start does not dodge the war');

  // H2: prototype property names and string ladder ids are rejected
  for (const bad of ['constructor', 'toString', '595', null]) {
    await c2.no(400, `clans/${C2}/ladder`, { lid: bad, on: true });
    await c2.no(400, 'wars', { clan: C2, opponent: p.B, lid: bad, at: clock + DAY, size: 5, map1: 'The Bridge' });
  }

  // H3: ?ids= only bypasses edge cache on /api/clans; peek & failed POSTs do not bump stamp
  const asked = [], { prepare } = env.DB;
  env.DB.prepare = (sql) => { asked.push(sql); return prepare(sql); };
  const reads = async (path) => { asked.length = 0; await (await call(path)).json(); return asked.length; };
  await reads('nicks');
  assert.equal(await reads('nicks?ids=1'), 1, '?ids= on /api/nicks stays cached');
  const beforeStamp = env.DB.sql.prepare('SELECT n FROM stamp').get().n;
  await call('clans/peek', { method: 'POST', headers: { origin: SITE, 'content-type': 'application/json' }, body: JSON.stringify({ token: 'nope' }) });
  await c2.no(400, `clans/${C2}/ladder`, { lid: 'constructor', on: true });
  await c2.ok('logout', {});
  assert.equal(env.DB.sql.prepare('SELECT n FROM stamp').get().n, beforeStamp, 'peek, failed POSTs, and logout do not bust edge cache');
  env.DB.prepare = prepare;

  // H4: non-leader cannot mark an active claimed leader as former via archived player id or section place
  const [admin, a, b] = [await login('11111'), await login('55551'), await login('55552')];
  await become(a, admin, PSTN);
  await become(b, admin, BOOMER);
  await a.ok('clans/take', { id: ICR });
  await b.no(400, `clans/${ICR}/member`, { player: PSTN, do: 'remove' });
  await b.no(400, `clans/${ICR}/section`, { do: 'place', player: PSTN, section: 'former' });
  assert.deepEqual((await a.ok(`clans/${ICR}`)).former, []);

  // M6: join_token rotates on kill, close, and empty drop; empty drop clears invitations
  const tok1 = (await a.ok(`clans/${ICR}`)).clan.join_token;
  const outsider = await login('55553');
  await outsider.ok(`clans/${ICR}/ask`, {});
  await a.ok(`clans/${ICR}/leave`, {});
  await b.ok(`clans/${ICR}/leave`, {}); // now empty
  await outsider.no(404, 'clans/peek', { token: tok1 });
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM invitations WHERE clan_id = ?').get(ICR).n, 0);
  await a.ok('clans/take', { id: ICR });
  const tok2 = (await a.ok(`clans/${ICR}`)).clan.join_token;
  await a.ok(`clans/${ICR}/kill`, {});
  await a.ok('clans/take', { id: ICR });
  await outsider.no(404, 'clans/peek', { token: tok2 });
  const tok3 = (await a.ok(`clans/${ICR}`)).clan.join_token;
  await admin.ok('admin/clan', { id: ICR, do: 'close' });
  await admin.ok('admin/clan', { id: ICR, do: 'open' });
  await outsider.no(404, 'clans/peek', { token: tok3 });

  // M2: admin unclaim drops user from old clans inherited from that player and resets them
  await a.ok('clans/take', { id: ICR });
  await admin.ok('admin/unclaim', { player: PSTN });
  const aMe = await a.ok('me');
  assert.deepEqual([aMe.user.ready, aMe.clans], [false, []], 'unclaim drops inherited old clans and resets user');
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM members WHERE clan_id = ? AND user_id = ?').get(ICR, a.id).n, 0);

  // M7: leaving a solo 1on1 account does not insert it into clans
  const soloUser = await login('55554');
  await become(soloUser, admin, PSTN);
  await soloUser.no(400, 'clans/867216/leave', {});
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM clans WHERE id = 867216').get().n, 0);

  // H6: early.js hover prefetch skips /war and /messages API endpoints
  const { asked: warmed, on } = early('/');
  const n0 = warmed.length;
  on.pointerdown({ target: { closest: () => ({ origin: SITE, pathname: '/messages/5' }) } });
  on.pointerdown({ target: { closest: () => ({ origin: SITE, pathname: '/war/100000001' }) } });
  assert.deepEqual(warmed.slice(n0), [], 'hovering /messages and /war does not prefetch private APIs');
});

test('hardening pass: security headers, safe cookies/seal, banned filtering, closed clan previews, forum unread, sitemap, and early.js JSON safety', async () => {
  // M8: security headers on HTML pages and cache-control on logout/delete
  const homeRes = await worker.fetch(new Request(`${SITE}/`), env);
  assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(homeRes.headers.get('x-frame-options'), 'DENY');
  assert.equal(homeRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(homeRes.headers.get('strict-transport-security') || '', /^max-age=31536000/);
  assert.equal(homeRes.headers.get('vary'), 'User-Agent');

  const tmp = await login('77771');
  const outRes = await call('logout', { cookie: tmp.cookie, body: {} });
  assert.equal(outRes.headers.get('cache-control'), 'no-store');
  assert.equal(outRes.headers.get('x-content-type-options'), 'nosniff');

  // L1: malformed % in cookies does not throw 500; unseal fails closed with empty secret
  assert.equal((await call('login', { cookie: 'cb-link=%E0%A4%A' })).status, 302);
  assert.equal((await call('callback?error=access_denied', { cookie: '__Host-cb-login=abc.%E0%A4%A' })).status, 302);
  assert.equal(await unseal('', 'anything'), null);
  assert.equal(await unseal('y', ''), null);

  // L2: banned users are hidden from clan asking counts, invitations, and admin request counts
  const [admin, lead, bad, freshBad] = [await login('11111'), await login('77772'), await login('77773'), await login('77774', { fresh: true })];
  const K = await clanOf(lead, 'GuardClan');
  await bad.ok(`clans/${K}/ask`, {});
  await freshBad.ok('request', { player: PSTN, note: 'hi' });
  assert.equal((await lead.ok('me')).clans.find((x) => x.id === K).asking, 1);
  assert.equal((await admin.ok('me')).user.todo, 1);
  await admin.ok('admin/user', { id: bad.id, banned: true });
  await admin.ok('admin/user', { id: freshBad.id, banned: true });
  assert.equal((await lead.ok('me')).clans.find((x) => x.id === K).asking, 0);
  assert.deepEqual((await lead.ok(`clans/${K}`)).invitations, []);
  assert.equal((await admin.ok('me')).user.todo, 0);
  assert.deepEqual((await admin.ok('admin')).requests, []);

  // L3: closed old clan (removed = 1) and killed new clan (removed = 2) fall back to HOME preview
  const homeTitle = (await shared('/')).title;
  const oldLead = await login('77775');
  await become(oldLead, admin, PSTN);
  await oldLead.ok('clans/take', { id: ICR });
  await admin.ok('admin/clan', { id: ICR, do: 'close' });
  assert.equal((await shared(`/clan/${ICR}`)).title, homeTitle, 'closed old clan has no preview');
  assert.equal((await shared(`/clan/${ICR}/matches`)).title, homeTitle, 'closed old clan subview has no preview');
  await lead.ok(`clans/${K}/kill`, {});
  assert.equal((await shared(`/clan/${K}`)).title, homeTitle, 'killed new clan has no preview');

  // L5: leaving a new clan does not pollute former; admin open does not reopen a solo (removed = 3) clan
  const K2 = await clanOf(oldLead, 'FreshClan');
  await oldLead.ok(`clans/${K2}/leave`, {});
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM former WHERE clan_id = ?').get(K2).n, 0);
  env.DB.sql.prepare("INSERT INTO clans (id, name, join_token, removed, created) VALUES (867216, 'Solo', 'tok-solo', 3, 1)").run();
  await admin.ok('admin/clan', { id: 867216, do: 'open' });
  assert.equal(env.DB.sql.prepare('SELECT removed FROM clans WHERE id = 867216').get().removed, 3);

  // M5 & M9: forum reply writes exact unread row, and account delete removes unread rows + sets no-store
  const [f1, f2] = [await login('77776'), await login('77777')];
  const { id: tid } = await f1.ok('forum', { game: 'aa', title: 'Test', text: 'first' });
  const firstPost = (await f1.ok(`thread?id=${tid}`)).posts[0].id;
  const { id: replyId } = await f2.ok('thread', { id: String(tid), parent: firstPost, text: 'second' });
  assert.deepEqual(env.DB.sql.prepare('SELECT post, user_id FROM unread WHERE user_id = ?').all(f1.id).map((r) => [r.post, r.user_id]), [[replyId, f1.id]]);
  const delRes = await call('me/delete', { cookie: f1.cookie, body: {} });
  assert.equal(delRes.headers.get('cache-control'), 'no-store');
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM unread WHERE user_id = ?').get(f1.id).n, 0);

  // L10: sitemap excludes merged ladders 2248 and 2249
  const sm = sitemap();
  assert.ok(!sm.includes('/ladder/2248\n') && !sm.includes('/ladder/2249\n'), 'merged ladders excluded from sitemap');

  // M12: early.js survives corrupt sessionStorage and non-JSON API responses
  const { window: w, store } = early('/clan/5', { answers: { '/api/clans': '<html>502</html>', '/api/me': '{"user":null}' }, kept: { 'cb clans': '{broken' } });
  assert.equal(await w.cbLive('clans'), null);
  assert.equal(store['cb clans'], undefined, 'corrupt cache cleared and non-JSON response not stored');
});

test('mix lobbies: create, slots, captains, maps, shuffle, kick/ban, nudge, start, server privacy, mutual score & cancel, ?v= polling, preview, and cleanup', async () => {
  const [admin, a, b, c, d] = [await login('11111'), await login('88801'), await login('88802'), await login('88803'), await login('88804')];

  // Create rejects invalid mode/size
  await a.no(400, 'mixes', { mode: 'tdm', size: 8 });
  await a.no(400, 'mixes', { mode: 'default', size: 5 });

  // Create a 2v2 Objective Realism mix
  const m = await a.ok('mixes', { mode: 'realism', size: 4, name: 'Evening Mix' });
  assert.equal(m.state, 'open');
  assert.equal(m.mode_label, 'Objective Realism');
  assert.equal(m.members.length, 1);
  assert.equal(m.members[0].side, 'a');
  assert.equal(m.captains.a, a.id);

  // Open mix appears in list and in /api/me open mixes count
  assert.equal((await a.ok('mixes')).open.length, 1);
  assert.equal((await b.ok('me')).user.mixes, 1);

  // Cheap ?v= polling returns unchanged when rev & presence match; /away and timeout flip presence without busting stamp
  assert.equal(m.members[0].here, true);
  const same = await a.ok(`mixes/${m.code}?v=${m.rev}&p=${encodeURIComponent(m.present)}`);
  assert.deepEqual([same.unchanged, same.rev], [true, m.rev]);
  const stampBeforeAway = env.DB.sql.prepare('SELECT n FROM stamp').get().n;
  await a.ok(`mixes/${m.code}/away`, {});
  assert.equal(env.DB.sql.prepare('SELECT n FROM stamp').get().n, stampBeforeAway, '/away does not bust global edge cache');
  const seenAway = await b.ok(`mixes/${m.code}?v=${m.rev}&p=${encodeURIComponent(m.present)}`);
  assert.equal(seenAway.unchanged, undefined, 'presence change triggers fresh state on poll');
  assert.equal(seenAway.members.find((x) => x.id === a.id).here, false, 'player marked away after /away');
  const backHere = await a.ok(`mixes/${m.code}?v=${m.rev}&p=${encodeURIComponent(seenAway.present)}`);
  assert.equal(backHere.members.find((x) => x.id === a.id).here, true, 'returning to page clears away');
  clock += 40;
  const timedOut = await b.ok(`mixes/${m.code}?v=${m.rev}&p=${encodeURIComponent(backHere.present)}`);
  assert.equal(timedOut.members.find((x) => x.id === a.id).here, false, 'player times out to away after 35s without poll');
  await a.ok(`mixes/${m.code}`); // a returns before joining flow continues

  // Players join & pick sides; Team B captain picks Team B's map (not Team A's)
  await b.ok(`mixes/${m.code}/join`, { side: 'b' });
  await c.ok(`mixes/${m.code}/join`, { side: 'a' });
  await d.ok(`mixes/${m.code}/join`, { side: 'b' });
  await b.ok(`mixes/${m.code}/map`, { side: 'b', map: 'The Hunt' });
  await b.no(403, `mixes/${m.code}/map`, { side: 'a', map: 'The Bridge' });
  await c.no(403, `mixes/${m.code}/map`, { side: 'a', map: 'The Bridge' });
  await a.ok(`mixes/${m.code}/captain`, { user: c.id });
  await c.ok(`mixes/${m.code}/map`, { side: 'a', map: 'VSUK Abbey' });
  await c.ok(`mixes/${m.code}/map`, { side: 'a', map: 'Harbor' });
  await c.ok(`mixes/${m.code}/map`, { side: 'a', map: 'St. Renan' });
  await c.no(400, `mixes/${m.code}/map`, { side: 'a', map: '' });
  await c.no(400, `mixes/${m.code}/map`, { side: 'a', map: 'Omaha Beach' });

  // Random shuffle keeps 2v2 and changes teams
  const beforeA = new Set((await a.ok(`mixes/${m.code}`)).members.filter((x) => x.side === 'a').map((x) => x.id));
  const shuf = await a.ok(`mixes/${m.code}/shuffle`, {});
  const afterA = new Set(shuf.members.filter((x) => x.side === 'a').map((x) => x.id));
  assert.equal(afterA.size, 2);
  assert.ok(!([...afterA].every((id) => beforeA.has(id)) || [...afterA].every((id) => !beforeA.has(id))), 'shuffle avoids repeating same split');

  // Kick, ban, unban
  await a.ok(`mixes/${m.code}/ban`, { user: d.id });
  await d.no(403, `mixes/${m.code}/join`, {});
  await a.ok(`mixes/${m.code}/unban`, { user: d.id });
  await d.ok(`mixes/${m.code}/join`, {});

  // Put clean teams for deterministic assertions: a+c on A, b+d on B
  await a.ok(`mixes/${m.code}/move`, { user: a.id, side: 'a' });
  await a.ok(`mixes/${m.code}/move`, { user: c.id, side: 'a' });
  await a.ok(`mixes/${m.code}/move`, { user: b.id, side: 'b' });
  await a.ok(`mixes/${m.code}/move`, { user: d.id, side: 'b' });

  // Start blocked until everyone else is ready; nudge works with 10s cooldown & auto-readies host
  await a.no(400, `mixes/${m.code}/start`, {});
  const nudged = await a.ok(`mixes/${m.code}/nudge`, {});
  assert.match(nudged.message, /Asked/);
  await a.no(400, `mixes/${m.code}/nudge`, {}); // cooldown
  await b.ok(`mixes/${m.code}/ready`, { ready: true });
  await c.ok(`mixes/${m.code}/ready`, { ready: true });
  await d.ok(`mixes/${m.code}/ready`, { ready: true });

  // Start locks teams; host cannot delete a started mix; undo start works
  const live = await a.ok(`mixes/${m.code}/start`, {});
  assert.equal(live.state, 'started');
  await a.no(409, `mixes/${m.code}/delete`, {});
  assert.equal((await a.ok(`mixes/${m.code}/reopen`, {})).state, 'open');
  await a.ok(`mixes/${m.code}/start`, {});

  // Server IP/password is strictly for players in the mix (and never in OG preview!)
  await a.ok(`mixes/${m.code}/server`, { addr: '1.2.3.4:12203', pass: 'secret99' });
  assert.deepEqual((await b.ok(`mixes/${m.code}`)).server, { addr: '1.2.3.4:12203', pass: 'secret99' });
  const outsider = await login('88805');
  assert.equal((await outsider.ok(`mixes/${m.code}`)).server, null, 'non-member never receives server credentials');
  assert.equal((await (await call(`mixes/${m.code}`)).json()).server, null, 'guest never receives server credentials');
  const prev = await shared(`/mix/${m.code}`);
  assert.match(prev.title, /Evening Mix/);
  assert.ok(!prev.html.includes('1.2.3.4') && !prev.html.includes('secret99'), 'OG preview never leaks server IP/pass');

  // Chat: members can post (lightweight response with rev + message), outsider cannot; bg=1 poll preserves away status without writing seen
  const chatRes = await b.ok(`mixes/${m.code}/chat`, { text: 'glhf' });
  assert.equal(chatRes.message.text, 'glhf');
  assert.equal(chatRes.message.user, b.id);
  assert.equal(chatRes.message.event, false);
  assert.ok(chatRes.rev > 0 && chatRes.message.id > 0);
  await outsider.no(403, `mixes/${m.code}/chat`, { text: 'spam' });
  await a.ok(`mixes/${m.code}/away`, {});
  const bgPoll = await a.ok(`mixes/${m.code}?bg=1`);
  assert.equal(bgPoll.members.find((x) => x.id === a.id).here, false, 'bg=1 poll preserves away status');

  // Mutual score confirmation
  await a.ok(`mixes/${m.code}/score`, { a: 14, b: 6 });
  assert.equal((await c.ok(`mixes/${m.code}/score`, { a: 14, b: 6 })).state, 'started', 'same team cannot self-confirm');
  const done = await b.ok(`mixes/${m.code}/score`, { a: 14, b: 6 });
  assert.equal(done.state, 'done');
  assert.equal(done.score.confirmed, true);
  assert.equal((await a.ok('mixes')).recent.length, 1);

  // Mutual cancel permissions on a second mix
  const m2 = await a.ok('mixes', { mode: 'default', size: 2 });
  await b.ok(`mixes/${m2.code}/join`, { side: 'b' });
  await b.ok(`mixes/${m2.code}/ready`, { ready: true });
  await a.ok(`mixes/${m2.code}/start`, {});
  await a.ok(`mixes/${m2.code}/cancel`, { answer: 'ask' });
  await a.no(403, `mixes/${m2.code}/cancel`, { answer: 'yes' });
  assert.equal((await b.ok(`mixes/${m2.code}/cancel`, { answer: 'yes' })).state, 'cancelled');

  // Leaving empty open mix deletes it; joining another open mix leaves the first
  const m3 = await a.ok('mixes', { mode: 'default', size: 4 });
  const m4 = await b.ok('mixes', { mode: 'default', size: 4 });
  await a.ok(`mixes/${m4.code}/join`, {});
  assert.equal((await call(`mixes/${m3.code}`)).status, 404, 'abandoned empty mix auto-deleted');
  assert.equal((await b.ok(`mixes/${m4.code}/leave`, {})).host_id, a.id, 'host passed to remaining member');

  // Admin can delete any mix; hourly cron tidies expired open mixes
  await admin.ok(`mixes/${m2.code}/delete`, {});
  assert.equal((await call(`mixes/${m2.code}`)).status, 404);
  clock += 5 * HOUR;
  await worker.scheduled({}, env);
  assert.equal((await call(`mixes/${m4.code}`)).status, 404, 'idle open mix expired by hourly cron');

  // early.js skips hovering /mix/CODE to save D1 reads
  const { asked: warmed, on } = early('/');
  const n0 = warmed.length;
  on.pointerdown({ target: { closest: () => ({ origin: SITE, pathname: `/mix/${m.code}` }) } });
  assert.deepEqual(warmed.slice(n0), [], 'hovering /mix/CODE does not prefetch room state');
});

test('mix ELO and clan teams: Mix vs Mix, Clan vs Mix, Clan vs Clan, roster enforcement, and invisible Mix sentinel clan', async () => {
  const admin = await login('11111');
  const [a1, a2, b1, b2, m1, m2] = await Promise.all([
    login('91001'), login('91002'), login('91003'), login('91004'), login('91005'), login('91006'),
  ]);

  // Set up two clans active on Realism 2on2 & 3on3 (898)
  const A = await clanOf(a1, 'AlphaClan', 898);
  const B = await clanOf(b1, 'BetaClan', 898);
  await a2.ok('clans/join', { token: (await a1.ok(`clans/${A}`)).clan.join });
  await b2.ok('clans/join', { token: (await b1.ok(`clans/${B}`)).clan.join });

  // 1) Mix vs Mix (2v2 Default) updates individual mix_ratings (K=40 -> +-20 equal); 1v1 stays unranked
  const mm = await m1.ok('mixes', { mode: 'default', size: 4, name: 'Pub 2v2' });
  await m2.ok(`mixes/${mm.code}/join`, { side: 'a' });
  await b1.ok(`mixes/${mm.code}/join`, { side: 'b' });
  await b2.ok(`mixes/${mm.code}/join`, { side: 'b' });
  for (const u of [m2, b1, b2]) await u.ok(`mixes/${mm.code}/ready`, { ready: true });
  await m1.ok(`mixes/${mm.code}/start`, {});
  await m1.ok(`mixes/${mm.code}/score`, { a: 12, b: 8 });
  const mmDone = await b1.ok(`mixes/${mm.code}/score`, { a: 12, b: 8 });
  assert.equal(mmDone.state, 'done');
  assert.equal(mmDone.war_id, null, 'Mix vs Mix does not write to clan wars');
  assert.deepEqual([mmDone.points_a, mmDone.points_b], [20, -20]);
  const list1 = await m1.ok('mixes');
  assert.equal(list1.rankings.default.length, 4);
  assert.equal(list1.rankings.default[0].rating, 1020);
  assert.equal(list1.rankings.realism.length, 0);

  // 1v1 stays unranked (no rating change, no clans allowed)
  await a1.no(400, 'mixes', { mode: 'realism', size: 2, clan: A });
  const solo = await m1.ok('mixes', { mode: 'default', size: 2 });
  await m2.ok(`mixes/${solo.code}/join`, { side: 'b' });
  await m2.ok(`mixes/${solo.code}/ready`, { ready: true });
  await m1.ok(`mixes/${solo.code}/start`, {});
  await m1.ok(`mixes/${solo.code}/score`, { a: 10, b: 2 });
  const soloDone = await m2.ok(`mixes/${solo.code}/score`, { a: 10, b: 2 });
  assert.deepEqual([soloDone.points_a, soloDone.points_b, soloDone.war_id], [null, null, null]);
  assert.equal((await m1.ok('mixes')).rankings.default.find((r) => r.id === m1.id).rating, 1020, '1v1 does not affect mix ELO');

  // 2) Clan vs Mix (2v2 Realism on ladder 898): clan ladder ELO (K=50 -> +25) + Mix players' Realism ELO (K=40 -> -20)
  await a1.no(400, 'mixes', { mode: 'default', size: 4, clan: A }); // Alpha isn't on Default 2v2 (588)
  const cm = await a1.ok('mixes', { mode: 'realism', size: 4, clan: A });
  assert.equal(cm.clan_a.id, A);
  assert.equal(cm.clan_b, null);
  assert.equal(cm.ladder.id, 898);

  // Roster enforcement & smart auto-join
  await m1.no(403, `mixes/${cm.code}/join`, { side: 'a' });
  const m1Joined = await m1.ok(`mixes/${cm.code}/join`, {});
  assert.equal(m1Joined.my_side, 'b', 'non-member auto-joins open Mix side');
  const a2Joined = await a2.ok(`mixes/${cm.code}/join`, {});
  assert.equal(a2Joined.my_side, 'a', 'clan member auto-joins their clan side');
  await m2.ok(`mixes/${cm.code}/join`, { side: 'b' });
  await m1.no(403, `mixes/${cm.code}/side`, { side: 'a' });
  await a1.no(400, `mixes/${cm.code}/shuffle`, {});
  await a1.no(403, `mixes/${cm.code}/move`, { user: m1.id, side: 'a' });
  // Beta leader cannot claim Team B while non-Beta players sit on Team B
  await b1.no(409, `mixes/${cm.code}/clan`, { side: 'b', clan: B });

  for (const u of [a2, m1, m2]) await u.ok(`mixes/${cm.code}/ready`, { ready: true });
  await a1.ok(`mixes/${cm.code}/start`, {});
  await a1.ok(`mixes/${cm.code}/score`, { a: 14, b: 6 });
  // Concurrent double-confirm from both opposing Mix players settles atomically once
  const [cmDone1, cmDone2] = await Promise.all([
    m1.ok(`mixes/${cm.code}/score`, { a: 14, b: 6 }),
    m2.ok(`mixes/${cm.code}/score`, { a: 14, b: 6 }),
  ]);
  const cmDone = cmDone1.state === 'done' ? cmDone1 : cmDone2;
  assert.equal(cmDone.state, 'done');
  assert.ok(cmDone.war_id >= 100000000, 'Clan vs Mix creates a ladder war');
  assert.deepEqual([cmDone.points_a, cmDone.points_b], [25, -20]);
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM wars WHERE c1 = ? AND c2 = 9999999').get(A).n, 1, 'concurrent confirm creates exactly one war');
  assert.equal(cmDone.messages.filter((msg) => msg.text.includes('confirmed the score')).length, 1, 'concurrent confirm logs exactly one event');

  // Verify real ladder standings, war page, invisible sentinel clan 9999999, and mix_ratings isolation
  const war = (await a1.ok(`wars/${cmDone.war_id}`)).war;
  assert.deepEqual([war.lid, war.c1, war.c2, war.n2, war.state, war.a1, war.b1, war.a2, war.b2, war.points],
    [898, A, 9999999, 'Mix', 'final', 14, 6, 0, 0, 25]);
  const lad898 = await a1.ok('ladders/898');
  assert.equal(lad898.clans.find((k) => k.id === A).rating, 1025);
  assert.equal(lad898.clans.find((k) => k.id === A).w, 1);
  assert.ok(!lad898.clans.some((k) => k.id === 9999999), 'Mix sentinel never appears on ladder rankings');
  assert.equal((await call('clans/9999999')).status, 404, '/api/clans/9999999 returns 404');
  assert.ok(!(await admin.ok('admin')).clans.some((k) => k.id === 9999999), 'Mix sentinel hidden from admin overview');
  assert.ok(!(await a1.ok('clans')).clans.some((k) => k.id === 9999999), 'Mix sentinel hidden from archive overlay');

  const realRanks = (await a1.ok('mixes')).rankings.realism;
  assert.deepEqual(realRanks.map((r) => [r.id, r.rating, r.l]), [[m1.id, 980, 1], [m2.id, 980, 1]], 'only Mix side gets Realism mix_ratings (K=40)');

  // 2b) Mix (Team A) vs Clan (Team B): sign check when Clan is on Team B
  const mc = await m1.ok('mixes', { mode: 'realism', size: 4 });
  await m2.ok(`mixes/${mc.code}/join`, { side: 'a' });
  await b1.ok(`mixes/${mc.code}/clan`, { side: 'b', clan: B });
  await b2.ok(`mixes/${mc.code}/join`, {});
  for (const u of [m2, b1, b2]) await u.ok(`mixes/${mc.code}/ready`, { ready: true });
  await m1.ok(`mixes/${mc.code}/start`, {});
  await m1.ok(`mixes/${mc.code}/score`, { a: 13, b: 7 }); // Mix (980) beats Beta (1000)
  const mcDone = await b1.ok(`mixes/${mc.code}/score`, { a: 13, b: 7 });
  assert.ok(mcDone.points_a > 20 && mcDone.points_b < -25, 'Mix (A) gains K=40, Clan (B) loses K=50');
  const mcWar = (await b1.ok(`wars/${mcDone.war_id}`)).war;
  assert.deepEqual([mcWar.c1, mcWar.c2, mcWar.points], [9999999, B, -mcDone.points_b]);
  assert.equal((await b1.ok('ladders/898')).clans.find((k) => k.id === B).rating, 1000 + mcDone.points_b);

  // 3) Clan vs Clan (K=100, exact ClanBase ladder weight): Beta leader claims empty Team B in 1 click
  const cc = await a1.ok('mixes', { mode: 'realism', size: 4, clan: A });
  await a2.ok(`mixes/${cc.code}/join`, {});
  const betaView = await b1.ok(`mixes/${cc.code}`);
  assert.deepEqual(betaView.claimable, { a: [], b: [B] });
  await a1.no(400, `mixes/${cc.code}/clan`, { side: 'b', clan: A }); // cannot take both sides
  const claimed = await b1.ok(`mixes/${cc.code}/clan`, { side: 'b', clan: B });
  assert.deepEqual([claimed.clan_a.id, claimed.clan_b.id, claimed.my_side], [A, B, 'b']);
  await m1.no(403, `mixes/${cc.code}/join`, {}); // both sides clan-locked
  await b1.no(403, `mixes/${cc.code}/clan`, { side: 'a', clan: null }); // Beta leader cannot clear Alpha
  await b2.ok(`mixes/${cc.code}/join`, {});
  const ccPreview = await shared(`/mix/${cc.code}`);
  assert.match(ccPreview.html, /AlphaClan vs BetaClan/);

  const betaBefore = (await a1.ok('ladders/898')).clans.find((k) => k.id === B).rating;
  for (const u of [a2, b1, b2]) await u.ok(`mixes/${cc.code}/ready`, { ready: true });
  await a1.ok(`mixes/${cc.code}/start`, {});
  await b1.ok(`mixes/${cc.code}/score`, { a: 7, b: 13 });
  const ccDone = await a1.ok(`mixes/${cc.code}/score`, { a: 7, b: 13 });
  assert.equal(ccDone.state, 'done');
  assert.ok(ccDone.war_id >= 100000000);
  // Alpha (1025) lost to Beta (~974) at K=100 -> Alpha loses ~57, Beta gains ~57
  assert.ok(ccDone.points_a < -50 && ccDone.points_b === -ccDone.points_a);
  const ladAfter = await a1.ok('ladders/898');
  assert.equal(ladAfter.clans.find((k) => k.id === A).rating, 1025 + ccDone.points_a);
  assert.equal(ladAfter.clans.find((k) => k.id === B).rating, betaBefore + ccDone.points_b);
  assert.equal((await a1.ok('mixes')).rankings.realism.length, 2, 'Clan vs Clan does not touch individual mix_ratings');

  // 4) Edge guards: cannot hijack opposing side or non-empty side as outsider; mode/size change & empty leave clear clan
  const edge = await a1.ok('mixes', { mode: 'realism', size: 4, clan: A });
  await m1.ok(`mixes/${edge.code}/join`, { side: 'b' });
  const a1View = await a1.ok(`mixes/${edge.code}`);
  assert.deepEqual(a1View.claimable, { a: [], b: [] }, 'player already on Team A cannot claim opposing Team B');
  await b1.no(409, `mixes/${edge.code}/clan`, { side: 'b', clan: B }); // outsider cannot claim non-empty Team B
  const switchedMode = await a1.ok(`mixes/${edge.code}/settings`, { mode: 'default' });
  assert.equal(switchedMode.clan_a, null, 'switching to a mode without clan ladder clears clan claim');
  await a1.ok(`mixes/${edge.code}/settings`, { mode: 'realism' });
  await a1.no(409, `mixes/${edge.code}/clan`, { side: 'b', clan: A }); // already on Team A -> cannot claim opposing Team B
  await a1.ok(`mixes/${edge.code}/clan`, { side: 'a', clan: A });
  await a1.ok(`mixes/${edge.code}/leave`, {}); // a1 was sole player on Team A; m1 stays on Team B
  const afterLeave = await m1.ok(`mixes/${edge.code}`);
  assert.equal(afterLeave.clan_a, null, 'leaving empty clan side auto-clears clan claim');
  assert.equal(afterLeave.host_id, m1.id);
});

test('quick queue: blind privacy, multi-select, ELO balance, concurrent ready check, 5-map 1-2-1 veto + side pick, BO1 mix handoff, and Mix ELO settle', async () => {
  const [p1, p2, p3, p4, outsider] = await Promise.all([
    login('92001'), login('92002'), login('92003'), login('92004'), login('92005'),
  ]);

  // Seed distinct Default Mix ELOs: p1=1400, p2=1300, p3=1000, p4=900
  // Balanced split MUST pair (p1 1400 + p4 900 = 2300) vs (p2 1300 + p3 1000 = 2300)
  for (const [u, r] of [[p1, 1400], [p2, 1300], [p3, 1000], [p4, 900]]) {
    env.DB.sql.prepare("INSERT INTO mix_ratings (user_id, mode, rating, w, l, d) VALUES (?, 'default', ?, 1, 0, 0)").run(u.id, r);
  }
  env.MIX_VOICE_URLS = JSON.stringify([['https://discord.com/channels/1/101', 'https://discord.com/channels/1/102']]);

  // Invalid preferences rejected
  await p1.no(400, 'queue/join', { modes: [], sizes: [2] });
  await p1.no(400, 'queue/join', { modes: ['default'], sizes: [9] });
  await p1.no(400, 'queue/join', { modes: ['default'], sizes: [2], formats: [] });
  await p1.no(400, 'queue/join', { modes: ['default'], sizes: [2], formats: [4] });

  // p1..p3 queue for 2v2 Default with default formats [1, 2]; p4 selects 1-map only -> seamlessly matches into 1-map BO1!
  const stamp0 = env.DB.sql.prepare('SELECT n FROM stamp').get().n;
  await p1.ok('queue/join', { modes: ['default'], sizes: [2] });
  await p2.ok('queue/join', { modes: ['default', 'realism'], sizes: [2] });
  const q3 = await p3.ok('queue/join', { modes: ['default'], sizes: [2] });
  assert.equal(q3.counts.total, 3);
  assert.equal(q3.counts.by_mode.default, 3);
  assert.equal(q3.counts.by_mode.realism, 1);
  assert.equal(q3.counts.by_format[1], 3);
  assert.equal(q3.counts.by_format[2], 3);
  assert.equal(q3.match, null);
  assert.equal((await outsider.ok('me')).user.queue, 3, '/api/me exposes anonymous queue count');
  assert.equal(env.DB.sql.prepare('SELECT n FROM stamp').get().n, stamp0, 'queue joins do not bust global edge cache');

  // Strict blind anonymity while queuing: guest and queued player see NO other player names/IDs
  const guestQ = await (await call('queue')).json();
  assert.equal(guestQ.counts.total, 3);
  assert.equal(guestQ.party, null);
  assert.ok(!JSON.stringify(guestQ).includes('user9200'), 'guest never sees queued player identities');
  assert.ok(!JSON.stringify(q3).includes('user92001') && !JSON.stringify(q3).includes('user92002'), 'queued player never sees other queued players');

  // 4th player joins with 1-map only -> 2v2 BO1 pops immediately into Ready Check with p4 already pre-accepted!
  const popped = await p4.ok('queue/join', { modes: ['default'], sizes: [2], formats: [1] });
  assert.equal(popped.match.status, 'ready');
  assert.equal(popped.match.team_size, 2);
  assert.equal(popped.match.map_count, 1);
  assert.equal(popped.match.total, 4);
  assert.equal(popped.match.accepted_count, 1, 'joining player who popped match is auto-accepted');
  assert.equal(popped.match.me_accepted, true);
  const mCode = popped.match.code;
  assert.ok(!JSON.stringify(popped.match).includes('user9200'), 'Ready Check reveals zero player names');

  // Outsider cannot accept someone else's Ready Check
  await outsider.no(403, 'queue/accept', { match: mCode, accept: true });

  // Remaining 3 waiting players accept concurrently (p4 needs no second click) -> atomically enters blind Map Veto!
  await Promise.all([p1, p2, p3].map((u) => u.ok('queue/accept', { match: mCode, accept: true })));
  const views = await Promise.all([p1, p2, p3, p4].map((u) => u.ok('queue')));
  for (const v of views) {
    assert.equal(v.match.status, 'veto');
    assert.equal(v.match.phase, 'ban');
    assert.equal(v.match.opponent_count, 2);
    assert.equal(v.match.teammates.length, 2);
  }

  // Verify ELO-balanced teams: p1 (1400) paired with p4 (900); p2 (1300) paired with p3 (1000)
  const p1TeamIds = new Set(views[0].match.teammates.map((t) => t.id));
  const p2TeamIds = new Set(views[1].match.teammates.map((t) => t.id));
  assert.deepEqual(p1TeamIds, new Set([p1.id, p4.id]), 'ELO balancer splits 1400+900 onto one team');
  assert.deepEqual(p2TeamIds, new Set([p2.id, p3.id]), 'ELO balancer splits 1300+1000 onto the other team');

  // Strict opponent privacy during veto: p1's response never contains p2 or p3's nicks!
  assert.ok(!JSON.stringify(views[0]).includes('user92002') && !JSON.stringify(views[0]).includes('user92003'), 'opponents stay hidden during map veto');
  assert.equal((await p1.ok('mixes')).live.length, 0, 'mix room does not exist yet during veto');

  // Captains are p1 (1400) and p2 (1300); find which is Team A and Team B
  const capA = views[0].match.my_side === 'a' ? p1 : p2;
  const capB = views[0].match.my_side === 'a' ? p2 : p1;
  const nonCap = p3;
  assert.equal((await capA.ok('queue')).match.is_captain, true);
  assert.equal((await capB.ok('queue')).match.is_captain, true);
  assert.equal((await nonCap.ok('queue')).match.is_captain, false);

  // Wrong captain / non-captain cannot ban
  await capB.no(403, 'queue/veto', { match: mCode, map: 'Harbor' });
  await nonCap.no(403, 'queue/veto', { match: mCode, map: 'Harbor' });

  // 5-map 1-2-1 veto: A bans 1, B bans 2, A bans 1 (leaves final map 'The Bridge'), B picks starting side
  assert.deepEqual(guestQ.maps, ['V2 Rocket Facility', 'The Bridge', 'The Hunt', 'VSUK Abbey', 'Harbor']);
  assert.equal((await capA.ok('queue')).match.turn_bans_left, 1);
  await capA.no(400, 'queue/veto', { match: mCode, map: 'Pipeline' });
  await capA.no(400, 'queue/veto', { match: mCode, map: 'Church Final' });
  await capA.no(400, 'queue/veto', { match: mCode, map: 'St. Renan' });

  // Team A bans 1 -> switches to Team B (2 bans in a row)
  let vetoState = await capA.ok('queue/veto', { match: mCode, map: 'Harbor' });
  assert.equal(vetoState.match.turn_side, 'b');
  assert.equal(vetoState.match.turn_bans_left, 2);
  await capA.no(403, 'queue/veto', { match: mCode, map: 'VSUK Abbey' });

  // Team B bans 2 in a row -> switches to Team A (final ban)
  vetoState = await capB.ok('queue/veto', { match: mCode, map: 'VSUK Abbey' });
  assert.equal(vetoState.match.turn_side, 'b');
  assert.equal(vetoState.match.turn_bans_left, 1);
  vetoState = await capB.ok('queue/veto', { match: mCode, map: 'The Hunt' });
  assert.equal(vetoState.match.turn_side, 'a');
  assert.equal(vetoState.match.turn_bans_left, 1);
  await capB.no(403, 'queue/veto', { match: mCode, map: 'V2 Rocket Facility' });

  // Team A makes final ban (choosing 'The Bridge' from last 2 maps); Team B picks starting side
  vetoState = await capA.ok('queue/veto', { match: mCode, map: 'V2 Rocket Facility' });
  assert.equal(vetoState.match.phase, 'side');
  assert.equal(vetoState.match.final_map, 'The Bridge');
  assert.equal(vetoState.match.turn_side, 'b');

  // Team A cannot pick starting side; Team B picks Axis (so Team A starts Allies)
  await capA.no(403, 'queue/veto', { match: mCode, side: 'allies' });
  const liveState = await capB.ok('queue/veto', { match: mCode, side: 'axis' });
  assert.equal(liveState.match, null);
  assert.ok(liveState.live_mix?.mix_code, 'veto completion creates live Mix room');
  const mixCode = liveState.live_mix.mix_code;
  assert.ok(env.DB.sql.prepare('SELECT n FROM stamp').get().n > stamp0, 'creating live mix bumps global stamp');

  // Inspect resulting BO1 Quick Mix room
  const room = await p4.ok(`mixes/${mixCode}`);
  assert.equal(room.state, 'started');
  assert.equal(room.source, 'queue');
  assert.equal(room.map_a, 'The Bridge');
  assert.equal(room.map_b, '');
  assert.equal(room.side_a, 'allies');
  assert.equal(room.voice_room, 1);
  assert.equal(room.voice.a.url, 'https://discord.com/channels/1/101');
  assert.equal(room.can_set_server, true, 'any player in Quick Mix can set server');

  // Quick Mix cannot be reopened as a lobby; any player (even non-captain p4) can set server; voice/server stay private
  await capA.no(409, `mixes/${mixCode}/reopen`, {});
  await p4.ok(`mixes/${mixCode}/server`, { addr: '9.8.7.6:12203', pass: 'qqpass' });
  const outRoom = await outsider.ok(`mixes/${mixCode}`);
  assert.deepEqual([outRoom.server, outRoom.voice], [null, null], 'outsider never sees server or voice channels');
  const prev = await shared(`/mix/${mixCode}`);
  assert.ok(!prev.html.includes('9.8.7.6') && !prev.html.includes('discord.com/channels'), 'OG preview never leaks server or voice URLs');

  // Settle Quick Mix via mutual score confirmation -> updates Default Mix ELO (K=40)
  await capA.ok(`mixes/${mixCode}/score`, { a: 13, b: 9 });
  const done = await capB.ok(`mixes/${mixCode}/score`, { a: 13, b: 9 });
  assert.equal(done.state, 'done');
  assert.deepEqual([done.points_a, done.points_b], [20, -20], 'equal-ELO Quick Mix awards +-20 Mix ELO');
});

test('quick queue: party queuing, grace countdown vs bigger match, pop_now vote, dodge cooldown + honest requeue, veto auto-timeout, webhook ping, and cleanup', async () => {
  const [admin, brian, johnie, s1, s2, s3, s4] = await Promise.all([
    login('11111'), login('93001'), login('93002'), login('93003'), login('93004'), login('93005'), login('93006'),
  ]);

  // 1) Party flow: Brian creates party, Johnie joins via code, non-leader cannot start queue or change prefs
  const pCreated = await brian.ok('queue/party', { action: 'create', modes: ['default', 'realism'], sizes: [2, 3, 4] });
  assert.equal(pCreated.party.shared, true);
  assert.equal(pCreated.party.members.length, 1);
  const pCode = pCreated.party.code;

  const pJoined = await johnie.ok('queue/party', { action: 'join', code: pCode });
  assert.equal(pJoined.party.members.length, 2);
  assert.equal(pJoined.party.is_leader, false);
  await johnie.no(403, 'queue/join', { modes: ['default'], sizes: [2, 3] });
  await johnie.no(403, 'queue/party', { action: 'prefs', modes: ['default'], sizes: [2, 3] });

  // Brian starts queue for party (2v2, 3v3, 4v4); s1 + s2 join for (2v2, 3v3) -> triggers 45s grace countdown!
  await brian.ok('queue/join', { modes: ['default', 'realism'], sizes: [2, 3, 4] });
  await s1.ok('queue/join', { modes: ['default'], sizes: [2, 3] });
  const qGrace = await s2.ok('queue/join', { modes: ['default'], sizes: [2, 3] });
  assert.equal(qGrace.match, null, '2v2 waits in grace countdown when >50% also want 3v3/4v4');
  assert.equal(qGrace.grace.team_size, 2);
  assert.equal(qGrace.grace.needed, 4);

  // s3 + s4 join for 3v3 only -> 3v3 pops IMMEDIATELY (no waiting for 4v4 since only 2/6 want 4v4)!
  await s3.ok('queue/join', { modes: ['default'], sizes: [3] });
  const q3v3 = await s4.ok('queue/join', { modes: ['default'], sizes: [3] });
  assert.equal(q3v3.match.status, 'ready');
  assert.equal(q3v3.match.team_size, 3);
  assert.equal(q3v3.match.total, 6);

  // Verify Brian & Johnie landed on the SAME team in the 3v3 match
  const bRow = env.DB.sql.prepare('SELECT side FROM queue_match_players WHERE match_code = ? AND user_id = ?').get(q3v3.match.code, brian.id);
  const jRow = env.DB.sql.prepare('SELECT side FROM queue_match_players WHERE match_code = ? AND user_id = ?').get(q3v3.match.code, johnie.id);
  assert.equal(bRow.side, jRow.side, 'party members always stay on the same team');

  // 2) Ready Check explicit decline: s4 declines -> ONLY s4 gets 120s cooldown; Brian+Johnie and s1..s3 requeue at front!
  await brian.ok('queue/accept', { match: q3v3.match.code, accept: true });
  const afterDecline = await s4.ok('queue/accept', { match: q3v3.match.code, accept: false });
  assert.equal(afterDecline.match, null);
  assert.ok(afterDecline.cooldown.remaining > 100, 'decliner receives dodge cooldown');
  await s4.no(429, 'queue/join', { modes: ['default'], sizes: [2] });

  // Honest players (Brian+Johnie, s1, s2, s3 = 5 players) are back in queue; Brian's party is still intact and queued!
  const bAfter = await brian.ok('queue');
  assert.equal(bAfter.party.queued, true, 'honest party auto-requeued at front of queue');
  assert.equal(bAfter.recent_abort.requeued, true);
  assert.equal(bAfter.grace.team_size, 2, '4 of the 5 honest players immediately form a 2v2 grace candidate');

  // 3) Partial pop_now votes + grace timeout: voters are pre-accepted (no second Accept click!); only non-voter s2 gets Ready Check & times out
  const v1 = await brian.ok('queue/pop', { vote: true });
  assert.equal(v1.grace.votes, 1);
  assert.equal(v1.grace.my_vote, true);
  assert.equal((await johnie.ok('queue')).grace.my_vote, false, 'party pop_now vote is per player');
  await johnie.ok('queue/pop', { vote: true });
  const v3 = await s1.ok('queue/pop', { vote: true });
  assert.equal(v3.grace.votes, 3);
  assert.equal(v3.match, null, 'waits until all 4 vote or grace expires');

  // Grace timer expires -> pops into Ready Check with Brian, Johnie, s1 ALREADY accepted (3/4); only s2 must accept!
  clock += 46;
  const poppedAfterGrace = await brian.ok('queue');
  assert.equal(poppedAfterGrace.match.status, 'ready');
  assert.equal(poppedAfterGrace.match.team_size, 2);
  assert.equal(poppedAfterGrace.match.accepted_count, 3, 'all 3 Start-now voters are pre-accepted');
  assert.equal(poppedAfterGrace.match.me_accepted, true);
  assert.equal((await s2.ok('queue')).match.me_accepted, false, 'non-voter still must accept');

  // s2 AFKs past 45s Ready Check deadline -> ONLY s2 gets cooldown; Brian, Johnie, s1 had zero extra clicks and get no cooldown!
  clock += 46;
  const s2State = await s2.ok('queue');
  assert.ok(s2State.cooldown.remaining > 100, 'AFK player gets cooldown on Ready Check timeout');
  const bRematch = await brian.ok('queue');
  assert.equal(bRematch.cooldown, null, 'pre-accepted voters receive no cooldown');
  // Since s3 only had size 3, Brian+Johnie (2) + s1 (1) stay in queue (total 4 with s3)
  assert.equal(bRematch.counts.total, 4); // Brian, Johnie, s1, s3

  // 4) Mutual exclusion with custom open lobby & stale pruning & unanimous pop_now skipping Ready Check straight to veto!
  // Joining an open custom lobby cleanly stops queue search for s3
  const custom = await s3.ok('mixes', { mode: 'default', size: 4 });
  assert.equal((await s3.ok('queue')).party, null, 'creating custom mix leaves active solo queue');
  assert.ok(custom.code);

  // Advance cooldown so s4 & s2 can play; test unanimous Start-now skipping Ready Check directly into Map Veto!
  clock += 130;
  assert.equal((await s1.ok('queue')).counts.total, 0, 'stale queued entries >120s automatically pruned');
  // Optional Discord webhook fires anonymously when 3/4 (1 player short for 2v2)
  const pings = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://discord.com/api/webhooks/')) {
      pings.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    }
    return origFetch(url, init);
  };
  env.MIX_QUEUE_WEBHOOK = 'https://discord.com/api/webhooks/123/abc';
  try {
    await brian.ok('queue/join', { modes: ['realism'], sizes: [2, 3] });
    await s1.ok('queue/join', { modes: ['realism'], sizes: [2, 3] });
  } finally {
    globalThis.fetch = origFetch;
  }
  assert.equal(pings.length, 1, 'anonymous webhook ping fired when 1 player short');
  assert.match(pings[0].content, /1 more player.*2v2 Objective Realism/);
  assert.ok(!pings[0].content.includes('user9300'), 'webhook ping contains zero player names');

  // 4th player joins with [2, 3] -> grace starts -> all 4 click Start 2v2 now -> SKIPS Ready Check and jumps straight into Map Veto!
  const qGraceAuto = await s2.ok('queue/join', { modes: ['realism'], sizes: [2, 3] });
  assert.equal(qGraceAuto.match, null);
  assert.equal(qGraceAuto.grace.team_size, 2);
  await brian.ok('queue/pop', { vote: true });
  await johnie.ok('queue/pop', { vote: true });
  await s1.ok('queue/pop', { vote: true });
  const straightToVeto = await s2.ok('queue/pop', { vote: true });
  assert.equal(straightToVeto.match.status, 'veto', 'unanimous Start-now skips Ready Check and goes straight to Map Veto');
  assert.equal(straightToVeto.match.phase, 'ban');
  assert.equal(straightToVeto.match.turn_side, 'a');
  assert.equal(straightToVeto.match.turn_bans_left, 1);

  // Jump clock 10 minutes -> veto auto-advances all 4 bans + side pick into live Mix!
  clock += 600;
  const afterAuto = await brian.ok('queue');
  assert.equal(afterAuto.match, null);
  assert.ok(afterAuto.live_mix?.mix_code, 'veto auto-timeout finishes bans + side pick and creates live mix');

  // Banning a queued user removes them from queue cleanly; hourly cron tidies expired rows
  await s4.ok('queue/join', { modes: ['default'], sizes: [2] });
  assert.equal((await admin.ok('queue')).counts.total, 1);
  await admin.ok('admin/user', { id: s4.id, banned: true });
  assert.equal((await admin.ok('queue')).counts.total, 0, 'banning user removes them from queue');
  clock += 2 * DAY;
  await worker.scheduled({}, env);

  // early.js prefetches /api/queue on /mix load, but does NOT prefetch /api/queue on link hover
  const { asked: warmed, on } = early('/');
  const n0 = warmed.length;
  on.pointerdown({ target: { closest: () => ({ origin: SITE, pathname: '/mix' }) } });
  assert.ok(!warmed.slice(n0).some((u) => u.includes('/api/queue')), 'hovering /mix does not prefetch /api/queue');
});

test('mix player ladders: Default & Realism pages, rankings, streaks, match log, player profile ranks, previews, and prefetch', async () => {
  const [admin, p1, p2, p3, p4] = await Promise.all([
    login('11111'), login('94001'), login('94002'), login('94003'), login('94004'),
  ]);

  // Unknown mix ladder returns 404; valid routes serve archive-ladder HTML and short-address redirect works
  assert.equal((await call('mix-ladders/tdm')).status, 404);
  for (const slug of ['mix-default', 'mix-realism']) {
    const r = await worker.fetch(new Request(`${SITE}/ladder/${slug}`), env);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /data-archive="ladder"/);
  }
  const redir = await worker.fetch(new Request(`${SITE}/archive-ladder.html?id=mix-realism`), env);
  assert.equal(redir.status, 302);
  assert.equal(new URL(redir.headers.get('location')).pathname, '/ladder/mix-realism');

  // early.js prefetches /api/mix-ladders/{default,realism} without hitting /data/l/NaN.json
  const eDef = early('/ladder/mix-default');
  assert.ok(eDef.asked.includes('/api/mix-ladders/default'));
  assert.ok(!eDef.asked.some((u) => u.includes('/data/l/')));
  const eReal = early('/ladder/mix-realism');
  assert.ok(eReal.asked.includes('/api/mix-ladders/realism'));

  const playMix = async (mode, a, b, sa, sb, name) => {
    const m = await a[0].ok('mixes', { mode, size: a.length + b.length, name });
    for (const u of a.slice(1)) await u.ok(`mixes/${m.code}/join`, { side: 'a' });
    for (const u of b) await u.ok(`mixes/${m.code}/join`, { side: 'b' });
    for (const u of [...a.slice(1), ...b]) await u.ok(`mixes/${m.code}/ready`, { ready: true });
    await a[0].ok(`mixes/${m.code}/start`, {});
    await a[0].ok(`mixes/${m.code}/score`, { a: sa, b: sb });
    return b[0].ok(`mixes/${m.code}/score`, { a: sa, b: sb });
  };

  // Play 2 Default mixes (p1+p2 win twice -> streak +2, p3+p4 lose twice -> streak -2) + 1 Realism mix (p3+p4 win -> streak +1) + 1v1 unranked
  await playMix('default', [p1, p2], [p3, p4], 13, 7, 'Def #1');
  await playMix('default', [p1, p2], [p3, p4], 13, 10, 'Def #2');
  await playMix('realism', [p3, p4], [p1, p2], 13, 5, 'Real #1');
  await playMix('default', [p1], [p3], 10, 2, '1v1 unranked');

  // Verify Default Mix Ladder API
  const defLad = await p1.ok('mix-ladders/default');
  assert.equal(defLad.ladder.id, 'mix-default');
  assert.equal(defLad.ladder.name, 'Objective Default Mix');
  assert.equal(defLad.totals.players, 4);
  assert.equal(defLad.totals.matches, 2, 'unranked 1v1 excluded from ladder matches');
  assert.equal(defLad.players[0].streak, 2);
  assert.equal(defLad.players[3].streak, -2);
  assert.ok(defLad.players[0].rating > 1030 && defLad.players[3].rating < 970);
  assert.equal(defLad.matches[0].name, 'Def #2');
  assert.equal(defLad.matches[0].team_a.length, 2);

  // Verify Realism Mix Ladder API is completely separate
  const realLad = await p1.ok('mix-ladders/realism');
  assert.equal(realLad.ladder.id, 'mix-realism');
  assert.equal(realLad.totals.players, 4);
  assert.equal(realLad.totals.matches, 1);
  assert.equal(realLad.players[0].rating, 1020);
  assert.equal(realLad.players[0].streak, 1);
  assert.ok([p3.id, p4.id].includes(realLad.players[0].id));

  // Draw resets win/loss streak to 0
  await playMix('realism', [p3, p4], [p1, p2], 10, 10, 'Real Draw');
  const realAfterDraw = await p1.ok('mix-ladders/realism');
  assert.equal(realAfterDraw.players.find((x) => x.id === p3.id).streak, 0, 'draw resets streak to 0');

  // Player profile API returns both Mix ladder ranks
  const prof1 = await p1.ok(`player?id=user:${p1.id}`);
  assert.equal(prof1.mix_ladders.length, 2);
  const p1Def = prof1.mix_ladders.find((l) => l.mode === 'default');
  const p1Real = prof1.mix_ladders.find((l) => l.mode === 'realism');
  assert.equal(p1Def.id, 'mix-default');
  assert.ok(p1Def.rank <= 2 && p1Def.streak === 2);
  assert.equal(p1Real.id, 'mix-realism');
  assert.ok(p1Real.rank >= 3);

  // Shared OG link preview renders Mix ladder title and top players
  const prevDef = await shared('/ladder/mix-default');
  assert.match(prevDef.html, /Objective Default Mix/);
  assert.match(prevDef.html, /user94001/);

  // Banning a player hides them from the Mix ladder
  await admin.ok('admin/user', { id: p1.id, banned: true });
  const defAfterBan = await p2.ok('mix-ladders/default');
  assert.ok(!defAfterBan.players.some((x) => x.id === p1.id), 'banned player hidden from Mix ladder');
});

test('quick queue party ELO risk: premade parties win less and lose more vs solos, solo teammate unpenalized, duo vs duo balanced', async () => {
  const [d1, d2, s1, s2, s3, s4, d3, d4] = await Promise.all([
    login('95001'), login('95002'), login('95003'), login('95004'),
    login('95005'), login('95006'), login('95007'), login('95008'),
  ]);

  // 1) 2v2: Duo (d1+d2) vs 2 Solos (s1, s2) — equal 1000 ELO each
  const party1 = await d1.ok('queue/party', { action: 'create', modes: ['default'], sizes: [2] });
  await d2.ok('queue/party', { action: 'join', code: party1.party.code });
  await d1.ok('queue/join', { modes: ['default'], sizes: [2] });
  await s1.ok('queue/join', { modes: ['default'], sizes: [2] });
  const pop1 = await s2.ok('queue/join', { modes: ['default'], sizes: [2] });
  await Promise.all([d1, d2, s1].map((u) => u.ok('queue/accept', { match: pop1.match.code, accept: true })));
  clock += 600; // auto-finish veto into live Quick Mix
  const mix1Code = (await d1.ok('queue')).live_mix.mix_code;
  const room1 = await d1.ok(`mixes/${mix1Code}`);
  const duoSide = room1.members.find((m) => m.id === d1.id).side;
  assert.equal(room1.members.find((m) => m.id === d1.id).party_size, 2);
  assert.equal(room1.members.find((m) => m.id === d2.id).party_size, 2);
  assert.equal(room1.members.find((m) => m.id === s1.id).party_size, 1);

  // Duo wins -> Duo gains LESS (+17 vs normal +20), Solos lose LESS (-17)
  const winScore = duoSide === 'a' ? { a: 13, b: 8 } : { a: 8, b: 13 };
  await d1.ok(`mixes/${mix1Code}/score`, winScore);
  const done1 = await s1.ok(`mixes/${mix1Code}/score`, winScore);
  const lad1 = await d1.ok('mix-ladders/default');
  assert.equal(lad1.players.find((p) => p.id === d1.id).rating, 1017, 'winning duo gains +17 instead of +20');
  assert.equal(lad1.players.find((p) => p.id === d2.id).rating, 1017);
  assert.equal(lad1.players.find((p) => p.id === s1.id).rating, 983, 'losing solos lose -17 instead of -20');
  assert.equal(done1.state, 'done');

  // 2) 2v2: Fresh Duo (d3+d4) LOSES to 2 fresh Solos (s3, s4) -> Duo loses MORE (-23), Solos gain MORE (+23)
  const party2 = await d3.ok('queue/party', { action: 'create', modes: ['realism'], sizes: [2] });
  await d4.ok('queue/party', { action: 'join', code: party2.party.code });
  await d3.ok('queue/join', { modes: ['realism'], sizes: [2] });
  await s3.ok('queue/join', { modes: ['realism'], sizes: [2] });
  const pop2 = await s4.ok('queue/join', { modes: ['realism'], sizes: [2] });
  await Promise.all([d3, d4, s3].map((u) => u.ok('queue/accept', { match: pop2.match.code, accept: true })));
  clock += 600;
  const mix2Code = (await d3.ok('queue')).live_mix.mix_code;
  const room2 = await d3.ok(`mixes/${mix2Code}`);
  const duo2Side = room2.members.find((m) => m.id === d3.id).side;
  const loseScore = duo2Side === 'a' ? { a: 7, b: 13 } : { a: 13, b: 7 };
  await d3.ok(`mixes/${mix2Code}/score`, loseScore);
  await s3.ok(`mixes/${mix2Code}/score`, loseScore);
  const lad2 = await d3.ok('mix-ladders/realism');
  assert.equal(lad2.players.find((p) => p.id === d3.id).rating, 977, 'losing duo loses -23 instead of -20');
  assert.equal(lad2.players.find((p) => p.id === d4.id).rating, 977);
  assert.equal(lad2.players.find((p) => p.id === s3.id).rating, 1023, 'upsetting solos gain +23 instead of +20');

  // 3) 3v3: Duo + 1 Solo teammate vs 3 Solos -> solo teammate on Duo's side is NOT penalized (+20), Duo gets +17, opp solos get -18
  const [x1, x2, x3, y1, y2, y3] = await Promise.all([
    login('95101'), login('95102'), login('95103'), login('95104'), login('95105'), login('95106'),
  ]);
  const p3 = await x1.ok('queue/party', { action: 'create', modes: ['realism'], sizes: [3] });
  await x2.ok('queue/party', { action: 'join', code: p3.party.code });
  await x1.ok('queue/join', { modes: ['realism'], sizes: [3] });
  for (const u of [x3, y1, y2]) await u.ok('queue/join', { modes: ['realism'], sizes: [3] });
  const pop3 = await y3.ok('queue/join', { modes: ['realism'], sizes: [3] });
  await Promise.all([x1, x2, x3, y1, y2].map((u) => u.ok('queue/accept', { match: pop3.match.code, accept: true })));
  clock += 600;
  const mix3Code = (await x1.ok('queue')).live_mix.mix_code;
  const room3 = await x1.ok(`mixes/${mix3Code}`);
  const xSide = room3.members.find((m) => m.id === x1.id).side;
  const soloAlly = room3.members.find((m) => m.side === xSide && m.party_size === 1);
  const oppSolo = room3.members.find((m) => m.side !== xSide);
  const xWin = xSide === 'a' ? { a: 13, b: 9 } : { a: 9, b: 13 };
  await x1.ok(`mixes/${mix3Code}/score`, xWin);
  await (oppSolo.id === x3.id ? x3 : oppSolo.id === y1.id ? y1 : oppSolo.id === y2.id ? y2 : y3).ok(`mixes/${mix3Code}/score`, xWin);
  const lad3 = await x1.ok('mix-ladders/realism');
  assert.equal(lad3.players.find((p) => p.id === x1.id).rating, 1017, 'duo players gain +17');
  assert.equal(lad3.players.find((p) => p.id === soloAlly.id).rating, 1020, 'solo teammate matched with duo is not penalized (+20)');
  assert.equal(lad3.players.find((p) => p.id === oppSolo.id).rating, 982, 'opposing solos facing duo+solo lose less (-18)');
});

test('admin void & delete finished mix: recalculates Mix ELO/streaks and cancels linked clan war', async () => {
  const [admin, a1, a2, m1, m2] = await Promise.all([
    login('11111'), login('96001'), login('96002'), login('96003'), login('96004'),
  ]);
  const A = await clanOf(a1, 'VoidClan', 898);
  await a2.ok('clans/join', { token: (await a1.ok(`clans/${A}`)).clan.join });

  // 1) Two Default Mix vs Mix games: m1+m2 beat a1+a2 twice (ratings move twice, streak +2 / -2)
  const playDef = async (name) => {
    const mx = await m1.ok('mixes', { mode: 'default', size: 4, name });
    await m2.ok(`mixes/${mx.code}/join`, { side: 'a' });
    await a1.ok(`mixes/${mx.code}/join`, { side: 'b' });
    await a2.ok(`mixes/${mx.code}/join`, { side: 'b' });
    for (const u of [m2, a1, a2]) await u.ok(`mixes/${mx.code}/ready`, { ready: true });
    await m1.ok(`mixes/${mx.code}/start`, {});
    await m1.ok(`mixes/${mx.code}/score`, { a: 13, b: 5 });
    return a1.ok(`mixes/${mx.code}/score`, { a: 13, b: 5 });
  };
  const g1 = await playDef('Fake Game 1');
  const g2 = await playDef('Real Game 2');

  // Non-admin host cannot delete a finished mix
  await m1.no(409, `mixes/${g1.code}/delete`, {});
  assert.ok((await admin.ok('admin')).mixes.some((x) => x.code === g1.code), '/api/admin lists recent mixes');

  // Admin voids Fake Game 1 -> Real Game 2 is replayed cleanly from 1000 ELO (+20 / -20, streak 1 / -1)
  const del1 = await admin.ok(`mixes/${g1.code}/delete`, {});
  assert.deepEqual([del1.code, del1.deleted, del1.voided], [g1.code, true, true]);
  assert.equal((await call(`mixes/${g1.code}`)).status, 404);
  const ladAfter1 = await m1.ok('mix-ladders/default');
  assert.equal(ladAfter1.totals.matches, 1);
  assert.equal(ladAfter1.players.find((p) => p.id === m1.id).rating, 1020);
  assert.equal(ladAfter1.players.find((p) => p.id === m1.id).w, 1);
  assert.equal(ladAfter1.players.find((p) => p.id === m1.id).streak, 1);
  assert.equal(ladAfter1.players.find((p) => p.id === a1.id).rating, 980);
  assert.equal(ladAfter1.players.find((p) => p.id === a1.id).streak, -1);

  // Admin voids Real Game 2 as well -> Default Mix ladder returns completely empty
  await admin.ok(`mixes/${g2.code}/delete`, {});
  const ladEmpty = await m1.ok('mix-ladders/default');
  assert.equal(ladEmpty.totals.players, 0);
  assert.equal(ladEmpty.totals.matches, 0);

  // 2) Clan vs Mix on Realism (898): admin voiding deletes mix, cancels linked war, and reverts BOTH clan & player ELO!
  const cm = await a1.ok('mixes', { mode: 'realism', size: 4, clan: A, name: 'Fake Clan vs Mix' });
  await a2.ok(`mixes/${cm.code}/join`, {});
  await m1.ok(`mixes/${cm.code}/join`, {});
  await m2.ok(`mixes/${cm.code}/join`, {});
  for (const u of [a2, m1, m2]) await u.ok(`mixes/${cm.code}/ready`, { ready: true });
  await a1.ok(`mixes/${cm.code}/start`, {});
  await a1.ok(`mixes/${cm.code}/score`, { a: 13, b: 2 });
  const cmDone = await m1.ok(`mixes/${cm.code}/score`, { a: 13, b: 2 });
  assert.equal((await a1.ok('ladders/898')).clans.find((k) => k.id === A).rating, 1025);
  assert.equal((await m1.ok('mix-ladders/realism')).players.find((p) => p.id === m1.id).rating, 980);

  await admin.ok(`mixes/${cm.code}/delete`, {});
  assert.equal((await a1.ok('ladders/898')).clans.find((k) => k.id === A).rating, 1000, 'clan ladder rating reverted');
  assert.equal((await a1.ok('ladders/898')).clans.find((k) => k.id === A).w, 0, 'clan ladder win reverted');
  assert.equal((await admin.ok(`wars/${cmDone.war_id}`)).war.state, 'cancelled', 'linked war cancelled');
  assert.equal((await m1.ok('mix-ladders/realism')).totals.players, 0, 'mix player rating reverted');
});

test('war admin: can settle/cancel wars and void mixes, cannot approve accounts or manage clans/users', async () => {
  const [admin, wa, u1, u2, u3, u4, fresh] = await Promise.all([
    login('11111'), login('97001'), login('97002'), login('97003'), login('97004'), login('97005'),
    login('97006', { fresh: true }),
  ]);
  const A = await clanOf(u1, 'AlphaWar'), B = await clanOf(u2, 'BravoWar');

  // Before promotion: wa has no admin access
  const meBefore = (await wa.ok('me')).user;
  assert.equal(meBefore.owner, false);
  assert.equal(meBefore.war_admin, false);
  assert.equal(meBefore.todo, undefined);
  await wa.no(403, 'admin');
  await wa.no(403, 'admin/war', { id: 1, cancel: true });

  // Owner cannot toggle war_admin on self or on an unready user
  await admin.no(400, 'admin/user', { id: admin.id, war_admin: false });
  await admin.no(404, 'admin/user', { id: fresh.id, war_admin: true });

  // Owner grants war_admin to wa
  await admin.ok('admin/user', { id: wa.id, war_admin: true });
  assert.equal((await admin.ok('admin')).users.find((u) => u.id === wa.id).war_admin, 1);

  // Pending account claim request: owner sees todo=1, war_admin sees todo=0 and cannot see or approve it
  await fresh.ok('request', { player: PSTN, note: 'Claiming my old account' });
  assert.equal((await admin.ok('me')).user.todo, 1);
  const meWa = (await wa.ok('me')).user;
  assert.equal(meWa.owner, false);
  assert.equal(meWa.war_admin, true);
  assert.equal(meWa.todo, 0, 'war admin todo excludes account requests');

  const waOverview = await wa.ok('admin');
  assert.equal(waOverview.war_admin, true);
  assert.deepEqual(waOverview.disputes, []);
  assert.deepEqual(waOverview.mixes, []);
  for (const hidden of ['requests', 'joins', 'invites', 'claims', 'clans', 'users']) {
    assert.equal(waOverview[hidden], undefined, `war admin /api/admin omits ${hidden}`);
  }

  // Owner-only endpoints remain 403 for war_admin
  await wa.no(403, 'admin/request', { player: PSTN, user: fresh.id, approve: true });
  await wa.no(403, 'admin/invite', { player: BOOMER });
  await wa.no(403, 'admin/uninvite', { player: BOOMER });
  await wa.no(403, 'admin/unclaim', { player: PSTN });
  await wa.no(403, 'admin/clan', { id: A, do: 'close' });
  await wa.no(403, 'admin/user', { id: u1.id, banned: true });
  await wa.no(403, 'admin/user', { id: u1.id, war_admin: true });
  await wa.no(403, 'admin/rename', { player: PSTN, nick: 'Nope' });
  await wa.no(403, 'admin/country', { player: PSTN, country: 'France' });

  // War admin cannot delete another user's forum post
  const { id: threadId } = await u1.ok('forum', { game: 'aa', title: 'Test topic', text: 'Hello world' });
  const postId = (await u1.ok(`thread?id=${threadId}`)).posts[0].id;
  await wa.no(403, `posts/${postId}/delete`, {});

  // Clan war dispute: war admin sees dispute + contacts, settles score, and can cancel war
  const warId = await agreed({ a: u1, b: u2, A, B });
  await u1.ok(`wars/${warId}/report`, { rounds: [13, 5, 13, 7] });
  const reportedAt = (await u2.ok(`wars/${warId}`)).war.reported_at;
  await u2.ok(`wars/${warId}/dispute`, { text: 'Wrong score reported', reported_at: reportedAt });

  assert.equal((await wa.ok('me')).user.todo, 1, 'war admin todo counts disputed wars');
  assert.equal((await admin.ok('me')).user.todo, 2, 'owner todo counts both requests and disputes');
  assert.ok((await wa.ok('admin')).disputes.some((d) => d.id === warId));

  const warView = await wa.ok(`wars/${warId}`);
  assert.equal(warView.owner, false);
  assert.equal(warView.war_admin, true);
  assert.equal(warView.war.dispute, 'Wrong score reported');
  assert.equal(warView.contacts.length, 2, 'war admin sees clan leader Discord contacts');

  await wa.ok('admin/war', { id: warId, rounds: [13, 8, 13, 10] });
  const settled = (await wa.ok(`wars/${warId}`)).war;
  assert.equal(settled.state, 'final');
  assert.equal(settled.result, 1);
  assert.equal((await wa.ok('me')).user.todo, 0);

  await wa.ok('admin/war', { id: warId, cancel: true });
  assert.equal((await wa.ok(`wars/${warId}`)).war.state, 'cancelled');

  // Mix moderation: war admin can void & delete a finished mix and revert Mix ELO
  const mx = await u1.ok('mixes', { mode: 'default', size: 4, name: 'War Admin Void Test' });
  await u3.ok(`mixes/${mx.code}/join`, { side: 'a' });
  await u2.ok(`mixes/${mx.code}/join`, { side: 'b' });
  await u4.ok(`mixes/${mx.code}/join`, { side: 'b' });
  for (const u of [u3, u2, u4]) await u.ok(`mixes/${mx.code}/ready`, { ready: true });
  await u1.ok(`mixes/${mx.code}/start`, {});
  await u1.ok(`mixes/${mx.code}/score`, { a: 13, b: 6 });
  await u2.ok(`mixes/${mx.code}/score`, { a: 13, b: 6 });

  const mixView = await wa.ok(`mixes/${mx.code}`);
  assert.equal(mixView.is_owner, false);
  assert.equal(mixView.is_war_admin, true);
  assert.ok((await wa.ok('admin')).mixes.some((x) => x.code === mx.code));

  const del = await wa.ok(`mixes/${mx.code}/delete`, {});
  assert.deepEqual([del.code, del.deleted, del.voided], [mx.code, true, true]);
  assert.equal((await u1.ok('mix-ladders/default')).totals.players, 0, 'mix ELO reverted after war admin void');

  // Owner revoking war_admin immediately removes access; banning clears war_admin too
  await admin.ok('admin/user', { id: wa.id, war_admin: false });
  assert.equal((await wa.ok('me')).user.war_admin, false);
  await wa.no(403, 'admin');
  await wa.no(403, 'admin/war', { id: warId, cancel: true });

  await admin.ok('admin/user', { id: wa.id, war_admin: true });
  await admin.ok('admin/user', { id: wa.id, banned: true });
  await admin.ok('admin/user', { id: wa.id, banned: false });
  assert.equal((await admin.ok('admin')).users.find((u) => u.id === wa.id).war_admin, 0, 'banning clears war_admin');
});

test('quick queue 2-map option: default [1,2] prefers 2 maps, incompatible formats wait, A ban -> B ban -> A pick -> B pick, and auto-timeout', async () => {
  const [p1, p2, p3, p4, p5, p6, p7, p8] = await Promise.all([
    login('98001'), login('98002'), login('98003'), login('98004'),
    login('98005'), login('98006'), login('98007'), login('98008'),
  ]);
  env.MIX_VOICE_URLS = JSON.stringify([['https://discord.com/channels/1/201', 'https://discord.com/channels/1/202']]);

  // Incompatible formats ([1]-only vs [2]-only) do NOT match each other
  await p1.ok('queue/join', { modes: ['realism'], sizes: [2], formats: [1] });
  await p2.ok('queue/join', { modes: ['realism'], sizes: [2], formats: [1] });
  await p3.ok('queue/join', { modes: ['realism'], sizes: [2], formats: [2] });
  const splitQ = await p4.ok('queue/join', { modes: ['realism'], sizes: [2], formats: [2] });
  assert.equal(splitQ.match, null, '1-map-only and 2-map-only players do not match');
  assert.equal(splitQ.counts.by_format[1], 2);
  assert.equal(splitQ.counts.by_format[2], 2);

  // Switch p1 & p2 via party prefs to [1, 2] -> tie-breaker prefers 2 maps when all 4 allow it!
  await p1.ok('queue/party', { action: 'prefs', formats: [1, 2] });
  const popped = await p2.ok('queue/party', { action: 'prefs', formats: [1, 2] });
  assert.equal(popped.match.status, 'ready');
  assert.equal(popped.match.map_count, 2, '2 maps preferred when all matched players allow 2 maps');
  const mCode = popped.match.code;

  await Promise.all([p1, p3, p4].map((u) => u.ok('queue/accept', { match: mCode, accept: true })));
  const views = await Promise.all([p1, p2, p3, p4].map((u) => u.ok('queue')));
  assert.equal(views[0].match.status, 'veto');
  assert.equal(views[0].match.map_count, 2);
  assert.equal(views[0].match.phase, 'ban');
  assert.equal(views[0].match.turn_side, 'a');
  assert.equal(views[0].match.turn_bans_left, 1);

  const capA = [p1, p2, p3, p4].find((_, i) => views[i].match.is_captain && views[i].match.my_side === 'a');
  const capB = [p1, p2, p3, p4].find((_, i) => views[i].match.is_captain && views[i].match.my_side === 'b');

  // 2-map veto: A bans 1 -> B bans 1 -> A picks Map 1 -> B picks Map 2 (no side pick step)
  let st = await capA.ok('queue/veto', { match: mCode, map: 'Harbor' });
  assert.equal(st.match.phase, 'ban');
  assert.equal(st.match.turn_side, 'b');
  await capA.no(403, 'queue/veto', { match: mCode, map: 'VSUK Abbey' });

  st = await capB.ok('queue/veto', { match: mCode, map: 'VSUK Abbey' });
  assert.equal(st.match.phase, 'pick', 'transitions to pick phase after 1 ban each');
  assert.equal(st.match.turn_side, 'a');
  assert.deepEqual(st.match.maps_left, ['V2 Rocket Facility', 'The Bridge', 'The Hunt']);

  // B cannot pick on A's turn; A cannot pick a banned map
  await capB.no(403, 'queue/veto', { match: mCode, map: 'The Bridge' });
  await capA.no(400, 'queue/veto', { match: mCode, map: 'Harbor' });

  // A picks Map 1 -> B picks Map 2
  st = await capA.ok('queue/veto', { match: mCode, map: 'V2 Rocket Facility' });
  assert.equal(st.match.phase, 'pick');
  assert.equal(st.match.turn_side, 'b');
  assert.equal(st.match.final_map, 'V2 Rocket Facility');
  assert.deepEqual(st.match.maps_left, ['The Bridge', 'The Hunt']);
  await capB.no(400, 'queue/veto', { match: mCode, map: 'V2 Rocket Facility' });

  const live = await capB.ok('queue/veto', { match: mCode, map: 'The Bridge' });
  assert.equal(live.match, null);
  assert.equal(live.live_mix.map_count, 2);
  assert.equal(live.live_mix.map, 'V2 Rocket Facility');
  assert.equal(live.live_mix.map_b, 'The Bridge');

  // Resulting live Mix room has both maps, no side_a, and neutral voice room labels
  const room = await p1.ok(`mixes/${live.live_mix.mix_code}`);
  assert.equal(room.source, 'queue');
  assert.equal(room.map_a, 'V2 Rocket Facility');
  assert.equal(room.map_b, 'The Bridge');
  assert.equal(room.side_a, null);
  assert.equal(room.voice.a.label, 'Mix 1 — Team A');
  assert.equal(room.voice.b.label, 'Mix 1 — Team B');

  // Settle 2-map Quick Mix score -> updates Realism Mix ELO
  await capA.ok(`mixes/${room.code}/score`, { a: 15, b: 13 });
  const done = await capB.ok(`mixes/${room.code}/score`, { a: 15, b: 13 });
  assert.equal(done.state, 'done');
  assert.deepEqual([done.points_a, done.points_b], [20, -20]);

  // Default formats ([1, 2] omitted) on 4 fresh players -> pops as 2 maps and auto-timeout completes both bans + both picks
  await p5.ok('queue/join', { modes: ['default'], sizes: [2] });
  await p6.ok('queue/join', { modes: ['default'], sizes: [2] });
  await p7.ok('queue/join', { modes: ['default'], sizes: [2] });
  const pop2 = await p8.ok('queue/join', { modes: ['default'], sizes: [2] });
  assert.equal(pop2.match.map_count, 2);
  await Promise.all([p5, p6, p7].map((u) => u.ok('queue/accept', { match: pop2.match.code, accept: true })));
  clock += 600;
  const autoLive = await p5.ok('queue');
  assert.equal(autoLive.match, null);
  assert.equal(autoLive.live_mix.map_count, 2);
  assert.ok(autoLive.live_mix.map && autoLive.live_mix.map_b && autoLive.live_mix.map !== autoLive.live_mix.map_b, 'auto-timeout picks two distinct maps');
});

test('quick queue BO3 option: 3 default players + 1 BO3 player pop BO3, A ban -> B ban -> A pick -> B pick -> automatic Map 3 decider, 2-0/2-1 scoring & auto-timeout', async () => {
  const [p1, p2, p3, p4, p5, p6, p7, p8] = await Promise.all([
    login('99001'), login('99002'), login('99003'), login('99004'),
    login('99005'), login('99006'), login('99007'), login('99008'),
  ]);

  // 3 players with default formats [1, 2, 3] + 1 player wanting BO3 only [3] -> pops BO3 seamlessly!
  await p1.ok('queue/join', { modes: ['default'], sizes: [2] });
  await p2.ok('queue/join', { modes: ['default'], sizes: [2] });
  const q3 = await p3.ok('queue/join', { modes: ['default'], sizes: [2] });
  assert.deepEqual(q3.counts.by_format, { 1: 3, 2: 3, 3: 3 });
  const popped = await p4.ok('queue/join', { modes: ['default'], sizes: [2], formats: [3] });
  assert.equal(popped.match.status, 'ready');
  assert.equal(popped.match.map_count, 3);
  const mCode = popped.match.code;

  await Promise.all([p1, p2, p3].map((u) => u.ok('queue/accept', { match: mCode, accept: true })));
  const views = await Promise.all([p1, p2, p3, p4].map((u) => u.ok('queue')));
  const capA = [p1, p2, p3, p4].find((_, i) => views[i].match.is_captain && views[i].match.my_side === 'a');
  const capB = [p1, p2, p3, p4].find((_, i) => views[i].match.is_captain && views[i].match.my_side === 'b');

  // 5-map BO3 veto: A bans Harbor, B bans VSUK Abbey, A picks V2, B picks Bridge -> The Hunt is automatically Map 3 decider!
  await capA.ok('queue/veto', { match: mCode, map: 'Harbor' });
  const afterBans = await capB.ok('queue/veto', { match: mCode, map: 'VSUK Abbey' });
  assert.equal(afterBans.match.phase, 'pick');
  assert.equal(afterBans.match.turn_side, 'a');
  await capA.ok('queue/veto', { match: mCode, map: 'V2 Rocket Facility' });
  const live = await capB.ok('queue/veto', { match: mCode, map: 'The Bridge' });
  assert.equal(live.match, null);
  assert.equal(live.live_mix.map_count, 3);
  assert.equal(live.live_mix.map, 'V2 Rocket Facility');
  assert.equal(live.live_mix.map_b, 'The Bridge');
  assert.equal(live.live_mix.map_c, 'The Hunt', 'remaining 5th map automatically becomes Map 3 decider');

  // Live BO3 room + OG preview show all 3 maps
  const room = await p1.ok(`mixes/${live.live_mix.mix_code}`);
  assert.equal(room.map_a, 'V2 Rocket Facility');
  assert.equal(room.map_b, 'The Bridge');
  assert.equal(room.map_c, 'The Hunt');
  assert.equal(room.side_a, null);
  const prev = await shared(`/mix/${room.code}`);
  assert.match(prev.html, /V2 Rocket Facility \/ The Bridge \/ The Hunt/);

  // BO3 score validation: only 2-0, 2-1, 0-2, 1-2 accepted (no draws or round totals)
  await capA.no(400, `mixes/${room.code}/score`, { a: 13, b: 9 });
  await capA.no(400, `mixes/${room.code}/score`, { a: 1, b: 1 });
  await capA.no(400, `mixes/${room.code}/score`, { a: 2, b: 2 });
  await capA.ok(`mixes/${room.code}/score`, { a: 2, b: 1 });
  const done = await capB.ok(`mixes/${room.code}/score`, { a: 2, b: 1 });
  assert.equal(done.state, 'done');
  assert.deepEqual([done.points_a, done.points_b], [20, -20]);
  const lad = await p1.ok('mix-ladders/default');
  assert.equal(lad.matches[0].map_c, 'The Hunt', 'Mix ladder match log includes BO3 decider map');

  // BO3 tie-breaker: [1, 3] prefers BO3 over 1 map, and auto-timeout picks 3 distinct maps
  for (const u of [p5, p6, p7]) await u.ok('queue/join', { modes: ['realism'], sizes: [2], formats: [1, 3] });
  const pop2 = await p8.ok('queue/join', { modes: ['realism'], sizes: [2], formats: [1, 3] });
  assert.equal(pop2.match.map_count, 3, 'BO3 beats 1 map on tie');
  await Promise.all([p5, p6, p7].map((u) => u.ok('queue/accept', { match: pop2.match.code, accept: true })));
  clock += 600;
  const autoBo3 = await p5.ok('queue');
  assert.equal(autoBo3.live_mix.map_count, 3);
  assert.equal(new Set([autoBo3.live_mix.map, autoBo3.live_mix.map_b, autoBo3.live_mix.map_c]).size, 3, 'BO3 auto-timeout produces 3 distinct maps');
});
