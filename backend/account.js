// Logging in with Discord, the player's own account, and getting old player pages back.
import { DAY, FIRST_CLAN, PLAYER_ID, archivePlayer, landOf, country, fail, hash, int, nickOf, optional, seal, text, token, unseal, LADDERS } from './lib.js';
import { drop, inherit } from './clans.js';
import { OPEN, WAR, forViewer } from './wars.js';
import { UNREAD, wipe } from './forum.js';
import { cleanupUser as cleanupMixes } from './mix.js';
import { QUEUE_STALE, cleanupUser as cleanupQueue } from './queue.js';

export const SESSION = '__Host-cb';
const STATE = '__Host-cb-login';
const LINK = /^(?:(?:invite|join)=[\w-]{10,64}|claim=(?:hid|pid):\d{1,12})$/; // what follows the # in a link
const SESSION_DAYS = 90;

export const readCookie = (req, name) => {
  const hit = (req.headers.get('cookie') || '').split(/;\s*/).find((p) => p.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
};
const setCookie = (name, value, age) => `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
const redirect = (to, ...cookies) => {
  const headers = new Headers({ location: to, 'cache-control': 'no-store' });
  cookies.forEach((ck) => headers.append('set-cookie', ck));
  return new Response(null, { status: 302, headers });
};

// DISCORD_URL is only set by the local server (dev.mjs), which stands in for Discord.
const discord = (env) => env.DISCORD_URL || 'https://discord.com';
const dec = (s) => { try { return decodeURIComponent(s || ''); } catch { return ''; } };
const back = (next) => (/^\/(?!api\/)(?:[\w-]+(?:\/[\w-]+){0,2}(?:\.html)?)?(\?[\w=&:%.+-]*)?$/.test(next || '') ? next : '/account');

// On a phone the Discord app takes over the log in and comes back in the phone's own browser, which may not be
// the one the invite was opened in. So the link's code (cookie cb-link, set by the page) travels along in `state`,
// encrypted as Discord sees it: that browser then gets the link too, and one more press logs in there.
export async function login(c) {
  const link = dec(readCookie(c.req, 'cb-link'));
  const state = token() + (LINK.test(link) ? await seal(c.env.DISCORD_CLIENT_SECRET, link) : '');
  const to = new URL(`${discord(c.env)}/oauth2/authorize`);
  to.search = new URLSearchParams({
    client_id: c.env.DISCORD_CLIENT_ID, response_type: 'code', scope: 'identify', // id and username, no e-mail
    redirect_uri: `${c.url.origin}/api/callback`, state, prompt: 'none',
  });
  return redirect(to.href, setCookie(STATE, `${state}.${encodeURIComponent(back(c.url.searchParams.get('next')))}`, 600));
}

export async function callback(c) {
  const q = c.url.searchParams;
  const [state, next] = (readCookie(c.req, STATE) || '').split(/\.(.*)/);
  const to = back(dec(next));
  const clear = setCookie(STATE, '', 0);
  if (q.get('error')) return redirect(to, clear); // pressed Cancel at Discord
  if (!state || state !== q.get('state') || !q.get('code')) {
    const link = await unseal(c.env.DISCORD_CLIENT_SECRET, (q.get('state') || '').slice(token().length));
    return redirect(link && LINK.test(link) ? `/account?login=again#${link}` : '/account?login=failed', clear);
  }

  const got = await fetch(`${discord(c.env)}/api/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${btoa(`${c.env.DISCORD_CLIENT_ID}:${c.env.DISCORD_CLIENT_SECRET}`)}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: `${c.url.origin}/api/callback` }),
  });
  const access = got.ok ? (await got.json()).access_token : null;
  const who = access ? await fetch(`${discord(c.env)}/api/users/@me`, { headers: { authorization: `Bearer ${access}` } }) : null;
  const d = who && who.ok ? await who.json() : null;
  if (!d || !/^\d{5,25}$/.test(d.id || '')) return redirect('/account?login=failed', clear);

  // Only the id and username are kept; Discord's token is dropped here. This is not an account yet:
  // that takes choosing an old player or creating a new one.
  const name = String(d.username || 'player').slice(0, 32);
  const user = await c.db.one(`INSERT INTO users (discord_id, discord_name, nick, created) VALUES (?, ?, ?, ?)
    ON CONFLICT (discord_id) DO UPDATE SET discord_name = excluded.discord_name RETURNING id, ready, banned`, d.id, name, name, c.now);
  if (user.banned) return redirect('/account?login=banned', clear);
  const session = token();
  await c.db.run('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)', await hash(session), user.id, c.now + SESSION_DAYS * DAY);
  // Whoever still has to say who they are goes there first, wherever they logged in
  return redirect(user.ready ? to : '/account', clear, setCookie(SESSION, session, SESSION_DAYS * DAY));
}

export async function logout(c) {
  await c.db.run('DELETE FROM sessions WHERE token_hash = ?', c.session);
  return new Response('{"ok":true}', { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'set-cookie': setCookie(SESSION, '', 0) } });
}

export async function me(c) {
  if (!c.user) return { user: null, ladders: LADDERS };
  const u = c.user;
  const [requests, players, clans, wars, invitations, mail, answers, todo, mixes, queued] = await Promise.all([
    c.db.all('SELECT player_id, refused FROM requests WHERE user_id = ? ORDER BY created', u.id),
    c.db.all('SELECT player_id FROM claims WHERE user_id = ? ORDER BY created', u.id),
    c.db.all(`SELECT k.id, k.name, k.tag, k.country, m.leader,
        (SELECT group_concat(lid) FROM standings s WHERE s.clan_id = k.id AND s.active = 1) AS lids,
        (SELECT count(*) FROM members x WHERE x.clan_id = k.id) AS members, (SELECT count(*) FROM members x WHERE x.clan_id = k.id AND x.leader = 1) AS leaders,
        CASE m.leader WHEN 1 THEN (SELECT count(*) FROM invitations i JOIN users u ON u.id = i.user_id WHERE i.clan_id = k.id AND i.asked = 1 AND u.banned = 0) ELSE 0 END AS asking
      FROM members m JOIN clans k ON k.id = m.clan_id
      WHERE m.user_id = ? AND k.removed = 0 ORDER BY k.name COLLATE NOCASE`, u.id),
    c.db.all(`${WAR} WHERE w.state IN (${OPEN}) AND (w.c1 IN (SELECT clan_id FROM members WHERE user_id = ?) OR w.c2 IN (SELECT clan_id FROM members WHERE user_id = ?)) ORDER BY w.at`, u.id, u.id),
    c.db.all('SELECT k.id, k.name, k.country, i.asked FROM invitations i JOIN clans k ON k.id = i.clan_id WHERE i.user_id = ? AND k.removed = 0 ORDER BY i.created', u.id),
    c.db.one('SELECT count(*) AS n FROM messages m JOIN users u ON u.id = m.sender WHERE m.receiver = ? AND m.seen = 0 AND u.ready = 1 AND u.banned = 0', u.id),
    c.db.one(`SELECT count(*) AS n ${UNREAD} WHERE x.user_id = ?`, u.id),
    c.owner
      ? c.db.one("SELECT (SELECT count(*) FROM requests r JOIN users u ON u.id = r.user_id WHERE r.refused = 0 AND u.banned = 0) + (SELECT count(*) FROM wars WHERE state = 'disputed') AS n")
      : c.warAdmin ? c.db.one("SELECT count(*) AS n FROM wars WHERE state = 'disputed'") : null,
    c.db.one("SELECT count(*) AS n FROM mixes WHERE status = 'open' AND updated >= ?", c.now - 4 * 3600),
    c.db.one(`SELECT count(*) AS n FROM queue_members m JOIN queue_parties p ON p.code = m.party_code JOIN users u ON u.id = m.user_id
      WHERE p.queued = 1 AND u.banned = 0 AND m.seen >= ?`, c.now - QUEUE_STALE),
    c.db.run('INSERT INTO visits (user_id, at) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET at = excluded.at WHERE at < excluded.at - 600', u.id, c.now), // every page asks for this one
  ]);
  return {
    user: { id: u.id, ready: !!u.ready, nick: u.nick, country: u.country, discord: u.discord_name, owner: c.owner, war_admin: c.warAdmin, todo: todo?.n, mail: mail.n, answers: answers.n, mixes: mixes.n, queue: queued.n },
    requests, invitations, players: players.map((p) => p.player_id), clans: clans.map((k) => ({ ...k, lids: (k.lids || '').split(',').filter(Boolean).map(Number) })), wars: wars.map((w) => forViewer(w, true)), ladders: LADDERS,
  };
}

// A nick nobody else with an account uses, so people can't pass for each other
export const freeNick = async (c, nick, id) => {
  const n = text(nick, 'The nick', 32);
  if (await c.db.one('SELECT 1 FROM users WHERE lower(nick) = lower(?) AND ready = 1 AND id <> ?', n, id)) fail('Someone already uses this nick.', 409);
  return n;
};

export async function update(c) {
  await c.db.run('UPDATE users SET nick = ?, country = ? WHERE id = ?', await freeNick(c, c.body.nick, c.user.id), country(c.body.country), c.user.id);
}

// Leaves every clan (the longest-standing member takes over where needed), then deletes everything
// about this person. Wars belong to clans, so they stay.
export async function remove(c) {
  await c.db.run('DELETE FROM sessions WHERE user_id = ?', c.user.id);
  for (const m of await c.db.all('SELECT clan_id FROM members WHERE user_id = ?', c.user.id)) await drop(c, m.clan_id, c.user.id, true);
  await cleanupMixes(c, c.user.id, true);
  await cleanupQueue(c, c.user.id, true);
  await wipe(c, 'user_id = ?', c.user.id); // their posts
  await c.db.batch([
    ['DELETE FROM sessions WHERE user_id = ?', c.user.id],
    ['DELETE FROM unread WHERE user_id = ?', c.user.id],
    ['DELETE FROM mix_ratings WHERE user_id = ?', c.user.id],
    ['DELETE FROM claims WHERE user_id = ?', c.user.id],
    ['DELETE FROM requests WHERE user_id = ?', c.user.id],
    ['DELETE FROM invitations WHERE user_id = ?', c.user.id],
    ['DELETE FROM placed WHERE player = ?', `user:${c.user.id}`],
    ['DELETE FROM names WHERE player = ?', `user:${c.user.id}`],
    ['DELETE FROM hidden WHERE player = ?', `user:${c.user.id}`],
    ['DELETE FROM messages WHERE sender = ? OR receiver = ?', c.user.id, c.user.id],
    ['DELETE FROM visits WHERE user_id = ?', c.user.id],
    ['DELETE FROM users WHERE id = ?', c.user.id],
  ]);
  return new Response('{"ok":true}', { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'set-cookie': setCookie(SESSION, '', 0) } });
}

// ---------- who you are: an old player, once the admin approves it, or a new one
export async function create(c) {
  const done = await c.db.run('UPDATE users SET nick = ?, country = ?, ready = 1 WHERE id = ? AND ready = 0', await freeNick(c, c.body.nick, c.user.id), country(c.body.country), c.user.id);
  if (!done) fail('You already have an account.', 409);
}

const MAX_WAITING = 3;
export async function request(c) {
  const note = optional(c.body.note, 'The note', 300);
  const { id } = (await archivePlayer(c, c.body.player)) || fail('Player not found.', 404);
  if (await c.db.one('SELECT 1 FROM claims WHERE player_id = ?', id)) fail('This old account already belongs to someone.', 409);
  const asked = await c.db.all('SELECT player_id, refused FROM requests WHERE user_id = ?', c.user.id);
  const same = asked.find((r) => r.player_id === id);
  if (same) fail(same.refused ? 'The admin did not approve this one.' : 'You already asked for this one.', 409);
  if (asked.filter((r) => !r.refused).length >= MAX_WAITING) fail('Wait until the admin has answered your other requests.');
  if (c.owner) return give(c, id, c.user.id); // the admin needs nobody's approval
  await c.db.run('INSERT OR IGNORE INTO requests (player_id, user_id, note, created) VALUES (?, ?, ?, ?)', id, c.user.id, note, c.now);
}

export async function withdraw(c) {
  await c.db.run('DELETE FROM requests WHERE player_id = ? AND user_id = ? AND refused = 0', String(c.body.player || ''), c.user.id);
}

// Makes an old player page someone's. Their first one also becomes their account: its nick and
// country. Anyone else who asked for the same page is refused. A link or a request can be older than the joining of
// its page into another (asked): that other one, the page there is now, is what they get.
export async function give(c, asked, who, nick) {
  const P = await archivePlayer(c, asked), own = nick || (P && await nickOf(c, P)), id = P?.id;
  if (!P || await c.db.one('SELECT 1 FROM claims WHERE player_id IN (?, ?)', id, asked)) fail('This old account already belongs to someone.', 409);
  await c.db.batch([
    ['INSERT INTO claims (player_id, user_id, created) VALUES (?, ?, ?)', id, who, c.now],
    ['DELETE FROM requests WHERE player_id IN (?, ?) AND user_id = ?', id, asked, who],
    ['UPDATE requests SET refused = 1 WHERE player_id IN (?, ?)', id, asked],
    ['DELETE FROM invites WHERE player_id IN (?, ?)', id, asked],
    ['UPDATE users SET created = ? WHERE ready = 0 AND id IN (SELECT user_id FROM requests WHERE player_id IN (?, ?))', c.now, id, asked],
    ['UPDATE users SET nick = ?, country = ?, ready = 1 WHERE id = ? AND ready = 0', String(own).slice(0, 32), await landOf(c, P), who],
  ]);
  for (const p of new Set([id, asked])) await inherit(c, p, who);
  return { player: id };
}

// A personal link from the admin: no choosing and no approval
const openInvite = async (c) => (await c.db.one('SELECT * FROM invites WHERE token_hash = ? AND expires > ?', await hash(c.body.token || ''), c.now))
  || fail('This link was already used or has expired. Ask for a new one.', 404);
export async function peekInvite(c) {
  return { nick: (await openInvite(c)).nick };
}
export async function useInvite(c) {
  const i = await openInvite(c);
  const taken = await c.db.one('SELECT 1 FROM users WHERE lower(nick) = lower(?) AND ready = 1 AND id <> ?', i.nick, c.user.id);
  return give(c, i.player_id, c.user.id, taken ? null : i.nick);
}

// Who an old player page belongs to now. Someone's old pages are one: the first they got stands for all, the others lead
// to it (moved), and it names them (also), with the clans they are no longer in by each
export async function player(c) {
  const id = c.url.searchParams.get('id') || '';
  const fresh = id.match(/^user:(\d{1,12})$/); // someone new here goes by their account, until they get an old page back
  if (!fresh && !PLAYER_ID.test(id)) fail('Unknown player.', 404);
  // Who has it, as part of the other questions, so they all go to the database at once: it can be far away
  const who = fresh ? '?' : '(SELECT x.user_id FROM claims x JOIN users u ON u.id = x.user_id WHERE x.player_id = ? AND u.banned = 0)', key = fresh ? Number(fresh[1]) : id;
  const [u, former, renamed, plays, added, called, heirs, pages, hidden, mixRanks] = await Promise.all([
    c.db.one(`SELECT id, nick, country, coalesce((SELECT at FROM visits WHERE user_id = users.id), created) AS seen, ${fresh ? '(SELECT player_id FROM claims WHERE user_id = users.id ORDER BY created, player_id LIMIT 1)' : 'NULL'} AS old FROM users WHERE id = ${who} AND banned = 0${fresh ? ' AND ready = 1' : ''}`, key),
    // The old clans they are no longer in: their page leaves those out
    fresh ? [] : c.db.all('SELECT clan_id FROM former WHERE player = ?', id),
    // What they are called in a clan since a member renamed them there, or as they chose themselves, which goes first: {clan: nick}
    c.db.all(`SELECT clan_id, nick FROM names WHERE player IN (?, 'user:' || ${who}) ORDER BY player LIKE 'user:%'`, id, key),
    c.db.all(`SELECT k.id, k.name, k.country, m.leader FROM members m JOIN clans k ON k.id = m.clan_id WHERE m.user_id = ${who} AND k.removed = 0 ORDER BY k.name COLLATE NOCASE`, key),
    fresh ? [] : c.db.all('SELECT k.id, k.name, k.country FROM added a JOIN clans k ON k.id = a.clan_id WHERE a.player = ? AND k.removed = 0 ORDER BY k.name COLLATE NOCASE', id),
    fresh ? null : c.db.one('SELECT nick FROM renames WHERE player = ?', id),
    fresh ? [] : c.db.all('SELECT clan_id FROM heirs WHERE player = ?', id),
    fresh ? [] : c.db.all(`SELECT player_id FROM claims WHERE user_id = ${who} ORDER BY created, player_id`, id),
    c.db.all(`SELECT DISTINCT clan_id FROM hidden WHERE player IN (?, 'user:' || ${who}) OR player IN (SELECT player_id FROM claims WHERE user_id = ${who})`, id, key, key),
    c.db.all(`SELECT r.mode, r.rating, r.w, r.l, r.d, r.streak,
        1 + (SELECT count(*) FROM mix_ratings r2 JOIN users u2 ON u2.id = r2.user_id
          WHERE r2.mode = r.mode AND u2.banned = 0 AND (r2.w + r2.l + r2.d) > 0
            AND (r2.rating > r.rating
              OR (r2.rating = r.rating AND r2.w > r.w)
              OR (r2.rating = r.rating AND r2.w = r.w AND r2.l < r.l)
              OR (r2.rating = r.rating AND r2.w = r.w AND r2.l = r.l AND lower(u2.nick) < lower(u.nick)))) AS rank
      FROM mix_ratings r JOIN users u ON u.id = r.user_id
      WHERE r.user_id = ${who} AND u.banned = 0 AND (r.w + r.l + r.d) > 0
      ORDER BY r.mode ASC`, key),
  ]);
  if (pages.length && pages[0].player_id !== id) return { moved: pages[0].player_id };
  const others = pages.slice(1).map((p) => p.player_id), marks = others.map(() => '?');
  const [out, given] = others.length ? await Promise.all([
    c.db.all(`SELECT player, clan_id FROM former WHERE player IN (${marks})`, ...others),
    c.db.all(`SELECT clan_id, nick FROM names WHERE player IN (${marks})`, ...others),
  ]) : [[], []];
  return {
    also: others.length ? others.map((x) => ({ id: x, left: out.filter((f) => f.player === x).map((f) => f.clan_id) })) : undefined,
    user: u && { id: u.id, nick: u.nick, country: u.country, seen: u.seen - (u.seen % 3600) }, old: u?.old || undefined, left: former.map((f) => f.clan_id), names: Object.fromEntries([...given, ...renamed].map((n) => [n.clan_id, n.nick])),
    clans: u ? plays : added, // nobody's yet, but a clan can have put them in
    leads: heirs.map((h) => h.clan_id), // made leader there, without an account yet
    hidden: hidden.map((h) => h.clan_id), // put away on their page
    nick: (!u && called?.nick) || undefined, // what the admin calls them, until the page is someone's
    mix_ladders: mixRanks.length ? mixRanks.map((r) => ({
      mode: r.mode, id: `mix-${r.mode}`,
      name: r.mode === 'realism' ? 'Objective Realism Mix' : 'Objective Default Mix',
      rank: r.rank, rating: r.rating, w: r.w, l: r.l, d: r.d, streak: r.streak,
    })) : undefined,
  };
}

// Puts a clan on a player's page away (on), or back among the others: everyone on their own page, the admin on any
const MAX_HIDDEN = 500;
export async function hide(c) {
  const clan = int(c.body.clan, 'The clan', 1, 1e12), fresh = String(c.body.player || '').match(/^user:(\d{1,12})$/);
  const P = fresh ? null : (await archivePlayer(c, c.body.player)) || fail('Player not found.', 404);
  const who = fresh ? Number(fresh[1]) : (await c.db.one('SELECT user_id FROM claims WHERE player_id = ?', P.id))?.user_id;
  if (who !== c.user.id && !c.owner) fail('This is someone else’s page.', 403);
  if (fresh && !await c.db.one('SELECT 1 FROM users WHERE id = ? AND ready = 1', who)) fail('Player not found.', 404);
  const key = who ? `user:${who}` : P.id;
  if (c.body.on) await c.db.run('INSERT OR IGNORE INTO hidden (player, clan_id) SELECT ?, ? WHERE (SELECT count(*) FROM hidden WHERE player = ?) < ?', key, clan, key, MAX_HIDDEN);
  else await c.db.run('DELETE FROM hidden WHERE clan_id = ? AND (player = ? OR player IN (SELECT player_id FROM claims WHERE user_id = ?))', clan, key, who || 0);
}

// For the search page: the nick each old player who is back uses today, or the admin gave their page, and the players who are new here
export async function nicks(c) {
  const [back, fresh, several] = await Promise.all([
    c.db.all(`SELECT x.player_id, u.nick FROM claims x JOIN users u ON u.id = x.user_id WHERE u.banned = 0
      UNION ALL SELECT r.player, r.nick FROM renames r WHERE NOT EXISTS (SELECT 1 FROM claims x JOIN users u ON u.id = x.user_id WHERE x.player_id = r.player AND u.banned = 0)`),
    c.db.all(`SELECT id, nick, country, (SELECT count(*) FROM members m JOIN clans k ON k.id = m.clan_id WHERE m.user_id = users.id AND k.removed = 0) AS clans
      FROM users WHERE ready = 1 AND banned = 0 AND NOT EXISTS (SELECT 1 FROM claims WHERE user_id = users.id)`),
    c.db.all(`SELECT x.player_id AS id, x.user_id AS who FROM claims x JOIN users u ON u.id = x.user_id WHERE u.banned = 0
      AND (SELECT count(*) FROM claims y WHERE y.user_id = x.user_id) > 1 ORDER BY x.user_id, x.created, x.player_id`),
  ]);
  // Several old pages are one player: [the page that stands for them, clans in all, the others]
  const joined = await Promise.all([...new Set(several.map((x) => x.who))].map(async (who) => {
    const ids = several.filter((x) => x.who === who).map((x) => x.id), pages = await Promise.all(ids.map((x) => archivePlayer(c, x)));
    return [ids[0], new Set(pages.flatMap((P) => P?.clans.map((k) => k.cid) || [])).size, ids.slice(1)];
  }));
  return { joined, nicks: back.map((r) => [r.player_id, r.nick]), fresh: fresh.map((r) => [`user:${r.id}`, r.nick, r.country, r.clans]) };
}

// For the front page: the old clans someone runs again, and the players who have their old account back, A to Z.
// Whoever has several old accounts is there once, by the first one they got
export async function returned(c) {
  const [clans, players] = await Promise.all([
    c.db.all('SELECT k.id, k.name, k.country FROM clans k WHERE k.id < ? AND k.removed = 0 AND EXISTS (SELECT 1 FROM members m WHERE m.clan_id = k.id AND m.leader = 1) ORDER BY k.name COLLATE NOCASE', FIRST_CLAN),
    c.db.all(`SELECT (SELECT player_id FROM claims WHERE user_id = u.id ORDER BY created, player_id LIMIT 1) AS id, u.nick, u.country
      FROM users u WHERE u.banned = 0 AND EXISTS (SELECT 1 FROM claims WHERE user_id = u.id) ORDER BY u.nick COLLATE NOCASE`),
  ]);
  return { clans, players };
}
