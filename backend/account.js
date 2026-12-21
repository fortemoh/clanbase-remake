// Logging in with Discord, the player's own account, and getting old player pages back.
import { DAY, PLAYER_ID, archivePlayer, country, fail, hash, text, token, LADDERS } from './lib.js';
import { drop } from './clans.js';
import { OPEN, WAR, forViewer } from './wars.js';

export const SESSION = '__Host-cb';
const STATE = '__Host-cb-login';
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
const back = (next) => (/^\/[a-z-]+\.html(\?[\w=&-]*)?$/.test(next || '') ? next : '/account.html');

export async function login(c) {
  const state = token();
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
  const to = back(decodeURIComponent(next || ''));
  const clear = setCookie(STATE, '', 0);
  if (q.get('error')) return redirect(to, clear); // pressed Cancel at Discord
  if (!state || state !== q.get('state') || !q.get('code')) return redirect('/account.html?login=failed', clear);

  const got = await fetch(`${discord(c.env)}/api/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${btoa(`${c.env.DISCORD_CLIENT_ID}:${c.env.DISCORD_CLIENT_SECRET}`)}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: `${c.url.origin}/api/callback` }),
  });
  const access = got.ok ? (await got.json()).access_token : null;
  const who = access ? await fetch(`${discord(c.env)}/api/users/@me`, { headers: { authorization: `Bearer ${access}` } }) : null;
  const d = who && who.ok ? await who.json() : null;
  if (!d || !/^\d{5,25}$/.test(d.id || '')) return redirect('/account.html?login=failed', clear);

  // Only the id and username are kept; Discord's token is dropped here.
  const name = String(d.username || 'player').slice(0, 32);
  const user = await c.db.one(`INSERT INTO users (discord_id, discord_name, nick, created) VALUES (?, ?, ?, ?)
    ON CONFLICT (discord_id) DO UPDATE SET discord_name = excluded.discord_name RETURNING id, banned`, d.id, name, name, c.now);
  if (user.banned) return redirect('/account.html?login=banned', clear);
  const session = token();
  await c.db.run('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)', await hash(session), user.id, c.now + SESSION_DAYS * DAY);
  return redirect(to, clear, setCookie(SESSION, session, SESSION_DAYS * DAY));
}

export async function logout(c) {
  await c.db.run('DELETE FROM sessions WHERE token_hash = ?', c.session);
  return new Response('{"ok":true}', { headers: { 'content-type': 'application/json', 'set-cookie': setCookie(SESSION, '', 0) } });
}

export async function me(c) {
  if (!c.user) return { user: null };
  const u = c.user;
  const [players, clans, wars] = await Promise.all([
    c.db.all('SELECT player_id FROM claims WHERE user_id = ? ORDER BY created', u.id),
    c.db.all(`SELECT k.id, k.name, k.tag, k.country, m.leader FROM members m JOIN clans k ON k.id = m.clan_id
      WHERE m.user_id = ? AND k.removed = 0 ORDER BY k.name COLLATE NOCASE`, u.id),
    c.db.all(`${WAR} WHERE w.state IN (${OPEN}) AND (w.c1 IN (SELECT clan_id FROM members WHERE user_id = ?) OR w.c2 IN (SELECT clan_id FROM members WHERE user_id = ?)) ORDER BY w.at`, u.id, u.id),
  ]);
  return {
    user: { id: u.id, nick: u.nick, country: u.country, discord: u.discord_name, owner: c.owner },
    players: players.map((p) => p.player_id), clans, wars: wars.map((w) => forViewer(w, true)), ladders: LADDERS,
  };
}

export async function update(c) {
  await c.db.run('UPDATE users SET nick = ?, country = ? WHERE id = ?', text(c.body.nick, 'Your nick', 32), country(c.body.country), c.user.id);
}

// Leaves every clan (the longest-standing member takes over where needed), then deletes everything
// about this person. Wars belong to clans, so they stay.
export async function remove(c) {
  for (const m of await c.db.all('SELECT clan_id FROM members WHERE user_id = ?', c.user.id)) await drop(c, m.clan_id, c.user.id);
  await c.db.batch([
    ['DELETE FROM sessions WHERE user_id = ?', c.user.id],
    ['DELETE FROM claims WHERE user_id = ?', c.user.id],
    ['DELETE FROM users WHERE id = ?', c.user.id],
  ]);
  return new Response('{"ok":true}', { headers: { 'content-type': 'application/json', 'set-cookie': setCookie(SESSION, '', 0) } });
}

// ---------- old player pages
const openInvite = async (c) => {
  const h = await hash(c.body.token || '');
  const inv = await c.db.one('SELECT * FROM invites WHERE token_hash = ? AND expires > ?', h, c.now);
  return inv || fail('This link was already used or has expired. Ask for a new one.', 404);
};

export async function peekInvite(c) {
  const inv = await openInvite(c);
  const P = await archivePlayer(c, inv.player_id);
  return { player: inv.player_id, nick: P ? P.nick : inv.player_id };
}

export async function acceptInvite(c) {
  const inv = await openInvite(c);
  const P = await archivePlayer(c, inv.player_id);
  // In one go, so a link can't be used twice; the claim's key keeps a page to one person.
  const [claimed] = await c.db.batch([
    ['INSERT OR IGNORE INTO claims (player_id, user_id, created) SELECT player_id, ?, ? FROM invites WHERE token_hash = ?', c.user.id, c.now, inv.token_hash],
    ['DELETE FROM invites WHERE token_hash = ?', inv.token_hash],
  ]);
  if (!claimed.meta.changes) fail('This old account already belongs to someone.', 409);
  // Someone who hasn't chosen a nick yet gets the old one
  if (P && c.user.nick === c.user.discord_name) {
    await c.db.run('UPDATE users SET nick = ?, country = coalesce(country, ?) WHERE id = ?', String(P.nick || c.user.nick).slice(0, 32), P.country || null, c.user.id);
  }
  return { player: inv.player_id };
}

// Who an old player page belongs to now
export async function player(c) {
  const id = c.url.searchParams.get('id') || '';
  if (!PLAYER_ID.test(id)) fail('Unknown player.', 404);
  const u = await c.db.one('SELECT u.id, u.nick, u.country FROM claims x JOIN users u ON u.id = x.user_id WHERE x.player_id = ? AND u.banned = 0', id);
  if (!u) return { user: null };
  return {
    user: { nick: u.nick, country: u.country },
    clans: await c.db.all('SELECT k.id, k.name, k.country, m.leader FROM members m JOIN clans k ON k.id = m.clan_id WHERE m.user_id = ? AND k.removed = 0 ORDER BY k.name COLLATE NOCASE', u.id),
  };
}
