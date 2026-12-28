// Clans: registering, taking over an old one, members, and which ladders a clan plays in.
import { FACTS, FIRST_CLAN, LADDERS, PLAYER_ID, archiveClan, archivePlayer, archiveStanding, country, fail, int, ladder as openLadder, nickOf, optional, text, token } from './lib.js';
import { freeNick } from './account.js';
import { OPEN, WAR, forViewer } from './wars.js';

const MAX_LED = 5; // new clans one player can run at the same time

export const role = (c, clan, user = c.user) => (user ? c.db.one(
  'SELECT m.leader FROM members m JOIN clans k ON k.id = m.clan_id WHERE m.clan_id = ? AND m.user_id = ? AND k.removed = 0', clan, user.id) : null);
export const mustLead = async (c, clan) => {
  const r = await role(c, clan);
  if (!r || !r.leader) fail('Only a leader of this clan can do this.', 403);
};
// Everyone in a clan can add, rename, kick and arrange the member list; only its leaders do the rest, and only they can kick a leader
// (the admin can do all of it in every clan, without being in it)
const mustBeIn = async (c, clan) => {
  const r = await role(c, clan);
  return r?.leader ? r : await byAdmin(c, clan) ? { leader: 1 } : r || fail('Only members of this clan can do this.', 403);
};
const mustRun = async (c, clan) => (await mustBeIn(c, clan)).leader || fail('Only a leader of this clan can do this.', 403);
// Whether it's the admin; an old clan nobody has touched yet gets its row then
const byAdmin = async (c, id) => !!c.owner && opened(c, id);
async function opened(c, id) {
  const k = await c.db.one('SELECT removed FROM clans WHERE id = ?', id);
  if (k?.removed) fail(`This clan is closed.${c.owner ? ' Open it again on the admin page first.' : ''}`, 403);
  if (!k) {
    const C = id < FIRST_CLAN && await archiveClan(c, id);
    if (!C || C.id !== id || C.solo) fail('Clan not found.', 404);
    await c.db.batch([openOld(c, C)]);
  }
  return true;
}
const find = async (c, id, killed = 0) => (await c.db.one('SELECT * FROM clans WHERE id = ? AND removed IN (0, ?)', id, killed)) || fail('Clan not found.', 404);

// ---------- standings: what a clan started with, plus its final wars
export async function standings(c, where, ...args) {
  const [rows, results] = await Promise.all([
    c.db.all(`SELECT s.*, k.name, k.tag, k.country FROM standings s JOIN clans k ON k.id = s.clan_id WHERE k.removed = 0 AND s.${where} = ?`, ...args),
    c.db.all(`SELECT clan, lid, points, w, l FROM results WHERE ${where === 'lid' ? 'lid' : 'clan'} = ? ORDER BY settled DESC, id DESC`, ...args),
  ]);
  const byKey = new Map(rows.map((s) => [`${s.clan_id}|${s.lid}`, { ...s, run: null, live: 0 }]));
  results.forEach((r) => {
    const s = byKey.get(`${r.clan}|${r.lid}`);
    if (!s) return;
    s.rating += r.points;
    s.w += r.w; s.l += r.l; s.d += 1 - r.w - r.l;
    const sign = r.w - r.l;
    if (s.run === null) s.run = { sign, n: 0, open: true };
    if (s.run.open && sign === s.run.sign) s.run.n += 1; else s.run.open = false;
  });
  return [...byKey.values()].map((s) => {
    // A streak that covers every new war goes on from the archived one
    const old = s.run?.open && Math.sign(s.streak) === s.run.sign ? s.streak : 0;
    return { id: s.clan_id, lid: s.lid, name: s.name, tag: s.tag, country: s.country, active: s.active === 1 ? 1 : 0,
      rating: s.rating, w: s.w, l: s.l, d: s.d, streak: s.run ? s.run.sign * s.run.n + old : s.streak };
  });
}

// ---------- reading
export async function which(c) { // ?ids=1,2,3: which of these clans are back, run by someone, and left by the player who asks
  // Without ids, for the archive's own pages: the names and countries old clans have here, and which have a leader here (led); and who
  // has which old player page back, [page, account, nick, country], as the lists of old clans show them by the nick they use now; and the
  // old clans the admin closed (gone), which the pages leave out; and the countries the admin gave old players' pages (flags)
  if (!c.url.searchParams.has('ids')) {
    const [clans, back, gone, flags] = await Promise.all([
      c.db.all('SELECT id, name, tag, country, EXISTS (SELECT 1 FROM members m WHERE m.clan_id = clans.id AND m.leader = 1) AS led FROM clans WHERE id < ? AND removed IN (0, 3) ORDER BY id', FIRST_CLAN),
      c.db.all('SELECT x.player_id, u.id, u.nick, u.country FROM claims x JOIN users u ON u.id = x.user_id WHERE u.banned = 0 ORDER BY x.created, x.player_id'),
      c.db.all('SELECT id FROM clans WHERE id < ? AND removed = 1 ORDER BY id', FIRST_CLAN),
      c.db.all('SELECT player, country FROM flags ORDER BY player'),
    ]);
    return { clans: clans.map(({ led, ...k }) => (led ? { ...k, led } : k)), back: back.map((x) => [x.player_id, x.id, x.nick, x.country]), gone: gone.map((k) => k.id), flags: flags.map((x) => [x.player, x.country]) };
  }
  await c.login();
  const ids = (c.url.searchParams.get('ids') || '').split(',').filter((x) => /^\d{1,12}$/.test(x)).slice(0, 50).map(Number);
  if (!ids.length) return { clans: [] };
  return { clans: await c.db.all(`SELECT k.id, k.name, EXISTS (SELECT 1 FROM members m WHERE m.clan_id = k.id) AS taken,
    EXISTS (SELECT 1 FROM members m WHERE m.clan_id = k.id AND m.leader = 1) AS led, k.removed,
    EXISTS (SELECT 1 FROM former f JOIN claims x ON x.player_id = f.player WHERE f.clan_id = k.id AND x.user_id = ?) AS gone
    FROM clans k WHERE k.id IN (${ids.map(() => '?')})`, c.user?.id || 0, ...ids) };
}

export async function show(c, id) {
  const [k, mine, members, ladders, wars, invitations, former, heirs, names, added, list, facts] = await Promise.all([ // all at once: the database can be far away
    find(c, id, 2), // a killed clan still has its wars
    role(c, id),
    c.db.all(`SELECT u.id, u.nick, u.country, m.leader, (SELECT group_concat(player_id) FROM (SELECT player_id FROM claims x WHERE x.user_id = u.id ORDER BY x.created, x.player_id)) AS players
      FROM members m JOIN users u ON u.id = m.user_id WHERE m.clan_id = ? ORDER BY m.leader DESC, u.nick COLLATE NOCASE`, id),
    standings(c, 'clan_id', id),
    c.db.all(`${WAR} WHERE w.c1 = ? OR w.c2 = ? ORDER BY w.at DESC LIMIT 100`, id, id),
    c.user ? c.db.all('SELECT i.asked, u.id, u.nick, u.country FROM invitations i JOIN users u ON u.id = i.user_id WHERE i.clan_id = ? AND u.banned = 0 ORDER BY i.created', id) : [],
    c.db.all('SELECT player FROM former WHERE clan_id = ?', id),
    c.db.all('SELECT player FROM heirs WHERE clan_id = ?', id),
    c.db.all('SELECT player, nick FROM names WHERE clan_id = ?', id),
    c.db.all('SELECT player, nick, country FROM added WHERE clan_id = ?', id),
    sections(c, id),
    c.db.all('SELECT what, value FROM facts WHERE clan_id = ?', id),
  ]);
  const me = invitations.find((i) => i.id === c.user?.id);
  return {
    clan: { id: k.id, name: k.name, tag: k.tag, country: k.country, facts: Object.fromEntries(facts.map((f) => [f.what, f.value])), old: k.id < FIRST_CLAN, killed: !!k.removed, join: mine?.leader || c.owner ? k.join_token : undefined },
    role: mine ? (mine.leader ? 'leader' : 'member') : null,
    me: c.user?.id, ladders, ...list,
    members: members.map((m) => ({ ...m, players: (m.players || '').split(',').filter(Boolean) })),
    added, // old players without an account its members put in
    former: former.map((f) => f.player), // archived members who are no longer in the clan
    names: Object.fromEntries(names.map((n) => [n.player, n.nick])), // archived members its members renamed, and the nick of those with an account (user:<id>) who chose one for this clan
    heirs: heirs.map((h) => h.player), // archived members made leader: shown as one at once, and can run it once they are back
    mine: me ? (me.asked ? 'asked' : 'invited') : null, // you asked to join, or are invited
    invitations: mine?.leader || c.owner ? invitations : [],
    // Challenges are between the two clans; everyone sees agreed and played wars
    wars: wars.filter((w) => mine || !['challenge', 'declined', 'cancelled'].includes(w.state)).map((w) => forViewer(w, !!mine)),
    open: LADDERS,
  };
}

export async function ranking(c, lid) {
  const L = openLadder(lid);
  const [clans, wars] = await Promise.all([
    standings(c, 'lid', lid),
    c.db.all(`${WAR} WHERE w.lid = ? AND w.state IN ('accepted', 'reported', 'disputed', 'final') ORDER BY w.at DESC LIMIT 50`, lid),
  ]);
  return { ladder: { id: lid, ...L }, clans: clans.sort((a, b) => b.rating - a.rating), wars: wars.map((w) => forViewer(w, false)) };
}

// ---------- registering and taking over
const freeName = async (c, name, id = 0) => {
  if (await c.db.one('SELECT 1 FROM clans WHERE lower(name) = lower(?) AND removed = 0 AND id <> ?', name, id)) fail('There is already a clan with this name.', 409);
};

export async function create(c) {
  const name = text(c.body.name, 'The clan name', 40, 2);
  const tag = optional(c.body.tag, 'The tag', 12);
  const from = country(c.body.country);
  await freeName(c, name);
  const led = await c.db.one('SELECT count(*) AS n FROM members m JOIN clans k ON k.id = m.clan_id WHERE m.user_id = ? AND m.leader = 1 AND k.id >= ? AND k.removed = 0', c.user.id, FIRST_CLAN);
  if (led.n >= MAX_LED) fail(`You can run at most ${MAX_LED} clans.`);
  const [made] = await c.db.batch([
    ['INSERT INTO clans (id, name, tag, country, join_token, created) SELECT max(?, coalesce(max(id), 0) + 1), ?, ?, ?, ?, ? FROM clans RETURNING id', FIRST_CLAN, name, tag, from, token(), c.now],
    ['INSERT INTO members (clan_id, user_id, leader, joined) SELECT max(id), ?, 1, ? FROM clans', c.user.id, c.now],
  ]);
  return { id: made.results[0].id };
}

// Whether the player was in this old clan: listed by it, or on their own page (a few old memberships
// are only in one of the two)
async function wasIn(c, C) {
  const pages = await c.db.all('SELECT player_id FROM claims WHERE user_id = ?', c.user.id);
  if (pages.some((p) => (C.roster || []).some((r) => r[0] === p.player_id))) return true;
  for (const p of pages) if ((await archivePlayer(c, p.player_id))?.clans.some((x) => x.cid === C.id)) return true;
  return false;
}
const BACK_IN = 'DELETE FROM former WHERE clan_id = ? AND player IN (SELECT player_id FROM claims WHERE user_id = ?)';

// Old members with an account are in their old clans that someone runs, without having to join: when they get their
// old page (inherit), and when such a clan gets its leader (gather). Not in one they left or were kicked from.
const STAYED = 'NOT EXISTS (SELECT 1 FROM former f JOIN claims y ON y.player_id = f.player WHERE f.clan_id = k.id AND y.user_id = u.id)';
async function gather(c, C) {
  const listed = JSON.stringify((C.roster || []).map((r) => r[0]).filter(Boolean));
  await c.db.batch([
    [`INSERT OR IGNORE INTO members (clan_id, user_id, leader, joined) SELECT k.id, u.id, 0, ? FROM clans k, claims x JOIN users u ON u.id = x.user_id
      WHERE k.id = ? AND k.removed = 0 AND x.player_id IN (SELECT value FROM json_each(?)) AND u.banned = 0 AND ${STAYED}`, c.now, C.id, listed],
    NO_INVITATION(C.id),
  ]);
}
const NO_INVITATION = (id) => ['DELETE FROM invitations WHERE clan_id = ? AND user_id IN (SELECT user_id FROM members WHERE clan_id = ?)', id, id];

// An old clan goes to the first member who takes it over, old or added since; its other old members with an account are in it too.
// Puts it on every open ladder it played, unless a leader once took it off.
export async function enrol(c, C) {
  await gather(c, C);
  for (const lid of Object.keys(LADDERS).map(Number)) {
    const s = await archiveStanding(c, C, lid);
    if (!s) continue;
    await c.db.batch([
      ['INSERT OR IGNORE INTO standings (clan_id, lid, rating, w, l, d, streak, active) VALUES (?, ?, ?, ?, ?, ?, ?, 2)', C.id, lid, s.rating, s.w, s.l, s.d, s.streak],
      ['UPDATE standings SET active = 1 WHERE clan_id = ? AND lid = ? AND active = 2', C.id, lid],
    ]);
  }
}

const openOld = (c, C) => ['INSERT OR IGNORE INTO clans (id, name, tag, country, join_token, created) VALUES (?, ?, ?, ?, ?, ?)', C.id, C.name, C.tag || null, C.country || null, token(), c.now];
async function oldClan(c, what) { // the old clan someone wants to take over or change
  const C = await archiveClan(c, int(c.body.id, 'The clan', 1, FIRST_CLAN - 1));
  if (!C) fail('Clan not found.', 404);
  if (C.solo) fail('This was one player’s own 1on1 account, not a clan.');
  if (!await role(c, C.id) && !await wasIn(c, C)) fail(`Only its members can ${what} this clan.`, 403);
  const k = await c.db.one('SELECT removed FROM clans WHERE id = ?', C.id);
  if (k?.removed === 1) fail('The admin has closed this clan.', 403);
  if (k?.removed && what === 'change') fail('This clan was killed. Take it over first.', 403);
  return C;
}

// An old clan nobody runs: an old member with an account gets their row in it, and can change its member list. It stays
// without a leader and off its ladders until someone takes it over.
export async function edit(c) {
  if (c.owner) { // changes it from outside, unless it is their own old clan and they never left it
    const C = (await archiveClan(c, int(c.body.id, 'The clan', 1, FIRST_CLAN - 1))) || fail('Clan not found.', 404);
    await byAdmin(c, C.id);
    if (await wasIn(c, C)) {
      await c.db.run(`INSERT OR IGNORE INTO members (clan_id, user_id, leader, joined) SELECT k.id, u.id, 0, ? FROM clans k, users u
        WHERE k.id = ? AND u.id = ? AND NOT EXISTS (SELECT 1 FROM members m WHERE m.clan_id = k.id AND m.leader = 1) AND ${STAYED}`, c.now, C.id, c.user.id);
    }
    return { id: C.id };
  }
  const C = await oldClan(c, 'change');
  if (await role(c, C.id)) return { id: C.id };
  const [, joined] = await c.db.batch([openOld(c, C),
    [`INSERT INTO members (clan_id, user_id, leader, joined) SELECT ?, ?, 0, ? WHERE NOT EXISTS (SELECT 1 FROM members WHERE clan_id = ? AND leader = 1)`, C.id, c.user.id, c.now, C.id]]);
  if (!joined.meta.changes) fail('Someone already runs this clan. Join it on its page.', 409);
  await c.db.run(BACK_IN, C.id, c.user.id);
  return { id: C.id };
}

export async function take(c) {
  const C = await oldClan(c, 'take over');
  const [, , joined] = await c.db.batch([openOld(c, C),
    ['UPDATE clans SET removed = 0 WHERE id = ? AND removed = 2', C.id], // killed: back again
    // Its members without a leader don't run it, also those the admin added: the first of them, or of its old members, does
    [`INSERT INTO members (clan_id, user_id, leader, joined) SELECT ?, ?, 1, ? WHERE NOT EXISTS (SELECT 1 FROM members WHERE clan_id = ? AND leader = 1)
      ON CONFLICT (clan_id, user_id) DO UPDATE SET leader = 1`, C.id, c.user.id, c.now, C.id],
  ]);
  if (!joined.meta.changes) fail('Someone already runs this clan.', 409);
  await c.db.run(BACK_IN, C.id, c.user.id);
  await enrol(c, C);
  return { id: C.id };
}

export async function update(c, id) {
  await mustRun(c, id);
  const name = text(c.body.name, 'The clan name', 40, 2);
  await freeName(c, name, id);
  // Only what is sent changes; null puts back what ClanBase had
  const facts = Object.entries(c.body.facts && typeof c.body.facts === 'object' ? c.body.facts : {}).map(([what, v]) => {
    if (!Object.hasOwn(FACTS, what)) fail('Unknown field.');
    return [what, v === null ? null : FACTS[what](v)];
  });
  await c.db.batch([
    ['UPDATE clans SET name = ?, tag = ?, country = ? WHERE id = ?', name, optional(c.body.tag, 'The tag', 12), country(c.body.country), id],
    ...facts.map(([what, v]) => (v === null ? ['DELETE FROM facts WHERE clan_id = ? AND what = ?', id, what]
      : ['INSERT INTO facts (clan_id, what, value) VALUES (?, ?, ?) ON CONFLICT (clan_id, what) DO UPDATE SET value = excluded.value', id, what, v])),
  ]);
}

// ---------- members
const byLink = async (c) => (await c.db.one('SELECT id, name FROM clans WHERE join_token = ? AND removed = 0', String(c.body.token || ''))) || fail('This join link no longer works. Ask the clan for a new one.', 404);
export const peek = byLink;

export async function join(c) {
  const k = await byLink(c);
  await add(c, k.id);
  return { id: k.id };
}

async function add(c, clan, user = c.user) {
  if (!await role(c, clan, user)) {
    await c.db.run('INSERT OR IGNORE INTO members (clan_id, user_id, leader, joined) VALUES (?, ?, 0, ?)', clan, user.id, c.now);
  }
  await c.db.batch([['DELETE FROM invitations WHERE clan_id = ? AND user_id = ?', clan, user.id], [BACK_IN, clan, user.id]]);
}

// A player who wants to join asks, and a leader says yes (put). Invitations from before leaders could add anyone still work.
const invitation = (c, clan, user) => c.db.one('SELECT asked FROM invitations WHERE clan_id = ? AND user_id = ?', clan, user);
const MAX_ASKED = 5;

export async function ask(c, id) {
  await find(c, id);
  if (await role(c, id)) fail('You are already in this clan.');
  const i = await invitation(c, id, c.user.id);
  if (i && !i.asked) { await add(c, id); return { joined: true }; }
  if (!await c.db.one('SELECT 1 FROM members WHERE clan_id = ? AND leader = 1', id)) fail('Nobody runs this clan right now.');
  // An old member is still one, unless they left or were kicked
  if (id < FIRST_CLAN && !await c.db.one('SELECT 1 FROM former WHERE clan_id = ? AND player IN (SELECT player_id FROM claims WHERE user_id = ?)', id, c.user.id)) {
    const C = await archiveClan(c, id);
    if (C && await wasIn(c, C)) { await add(c, id); return { joined: true }; }
  }
  const n = await c.db.one('SELECT count(*) AS n FROM invitations WHERE user_id = ? AND asked = 1', c.user.id);
  if (!i && n.n >= MAX_ASKED) fail(`You can wait for at most ${MAX_ASKED} clans at a time.`);
  await c.db.run('INSERT OR IGNORE INTO invitations (clan_id, user_id, asked, created) VALUES (?, ?, 1, ?)', id, c.user.id, c.now);
  return { joined: false };
}
export async function unask(c, id) { // declines an invitation, or takes back asking
  await c.db.run('DELETE FROM invitations WHERE clan_id = ? AND user_id = ?', id, c.user.id);
}

// A member puts any player in the clan, without asking them; it is also how a leader says yes to one who asked
// to join. With an account they are a member at once. An old player nobody has back yet is listed (table added), and a member
// as soon as their old page is theirs.
const MAX_ADDED = 100;
export async function put(c, id) {
  await mustBeIn(c, id);
  const fresh = String(c.body.player || '').match(/^user:(\d{1,12})$/); // by account; else by old player page
  const P = fresh ? null : (await archivePlayer(c, c.body.player)) || fail('Player not found.', 404);
  const u = fresh ? await c.db.one('SELECT id, nick, banned FROM users WHERE id = ? AND ready = 1', Number(fresh[1]))
    : await c.db.one('SELECT u.id, u.nick, u.banned FROM claims x JOIN users u ON u.id = x.user_id WHERE x.player_id = ?', P.id);
  if (u ? u.banned : fresh) fail('Player not found.', 404);
  if (u) {
    if (await role(c, id, u)) fail(`${u.nick} is already in this clan.`);
    return add(c, id, u);
  }
  const C = id < FIRST_CLAN ? await archiveClan(c, id) : null;
  if ((C?.roster || []).some((r) => r[0] === P.id)) { // its own old member: back on the list
    const back = await c.db.run('DELETE FROM former WHERE clan_id = ? AND player = ?', id, P.id);
    const [{ placed }, heirs] = await Promise.all([sections(c, id), c.db.all('SELECT player FROM heirs WHERE clan_id = ?', id)]);
    const was = formerIn(C, placed, heirs.map((h) => h.player))(P.id); // among the former members: now with the others
    if (was) await c.db.run("INSERT OR REPLACE INTO placed (clan_id, player, section) VALUES (?, ?, '')", id, P.id);
    if (!back && !was) fail(`${P.nick} is already in this clan.`);
    return;
  }
  const n = await c.db.one('SELECT count(*) AS n, coalesce(sum(player = ?), 0) AS here FROM added WHERE clan_id = ?', P.id, id);
  if (n.here) fail(`${P.nick} is already in this clan.`);
  if (n.n >= MAX_ADDED) fail(`A clan can have at most ${MAX_ADDED} added players without an account.`);
  const done = await c.db.run('INSERT OR IGNORE INTO added (clan_id, player, nick, country) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM claims WHERE player_id = ?)',
    id, P.id, String(await nickOf(c, P)).slice(0, 32), P.country || null, P.id);
  if (!done) fail('This player has just come back. Try again.', 409);
}
export async function uninvite(c, id) { // refuses someone who asked, or withdraws an invitation
  await mustRun(c, id);
  await c.db.run('DELETE FROM invitations WHERE clan_id = ? AND user_id = ?', id, int(c.body.user, 'The player', 1, 1e12));
}

export async function renewLink(c, id) {
  await mustRun(c, id);
  const join = token();
  await c.db.run('UPDATE clans SET join_token = ? WHERE id = ?', join, id);
  return { join };
}

// Takes someone out of a clan. When its only leader goes, the longest-standing member becomes one;
// without anyone left, the clan leaves its ladders and its open wars are off.
export const drop = (c, clan, user, deleted = false) => c.db.batch([
  // (a deleted account leaves the old player as the archive had them)
  ['INSERT OR IGNORE INTO former (clan_id, player) SELECT ?, player_id FROM claims WHERE user_id = ? AND ? = 0 AND ? < ?', clan, user, deleted ? 1 : 0, clan, FIRST_CLAN],
  [`UPDATE members SET leader = 1 WHERE clan_id = ? AND user_id = (SELECT user_id FROM members WHERE clan_id = ? AND user_id <> ? ORDER BY joined, user_id LIMIT 1)
    AND EXISTS (SELECT 1 FROM members WHERE clan_id = ? AND user_id = ? AND leader = 1)
    AND NOT EXISTS (SELECT 1 FROM members WHERE clan_id = ? AND user_id <> ? AND leader = 1)`, clan, clan, user, clan, user, clan, user],
  ['DELETE FROM members WHERE clan_id = ? AND user_id = ?', clan, user],
  ["UPDATE wars SET state = 'cancelled' WHERE (state = 'challenge' OR (state = 'accepted' AND at > ?)) AND (c1 = ? OR c2 = ?) AND NOT EXISTS (SELECT 1 FROM members WHERE clan_id = ?)", c.now, clan, clan, clan],
  ['UPDATE standings SET active = 2 WHERE clan_id = ? AND active = 1 AND NOT EXISTS (SELECT 1 FROM members WHERE clan_id = ?)', clan, clan],
  ['DELETE FROM added WHERE clan_id = ? AND NOT EXISTS (SELECT 1 FROM members WHERE clan_id = ?)', clan, clan],
  ['DELETE FROM invitations WHERE clan_id = ? AND NOT EXISTS (SELECT 1 FROM members WHERE clan_id = ?)', clan, clan],
  ['UPDATE clans SET join_token = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM members WHERE clan_id = ?)', token(), clan, clan],
]);

export async function leave(c, id) {
  if (await role(c, id)) return void await drop(c, id, c.user.id);
  // Listed among its old members, without having joined again, whether someone runs it or not: off the list
  const C = id < FIRST_CLAN && await archiveClan(c, id);
  if (!C || C.solo || !await wasIn(c, C) || await c.db.one('SELECT 1 FROM clans WHERE id = ? AND removed > 0', C.id)) fail('You are not in this clan.');
  await c.db.batch([openOld(c, C), ['INSERT OR IGNORE INTO former (clan_id, player) SELECT ?, player_id FROM claims WHERE user_id = ?', C.id, c.user.id]]);
}

// Ends a clan: everyone is out, it leaves its ladders and its planned wars are off. Reported results
// still count. Its page says so. An old member can bring an old one back by taking it over, and whoever killed
// it has left it; a new one is gone for good (the admin can open it again). Killed by the admin, it is closed (removed = 1):
// an old one is then off the site, its page, the players' pages and the search too. The admin can do that with every clan,
// also one nobody runs, or that its leader killed.
export async function kill(c, id) {
  if (!c.owner || !await c.db.one('SELECT 1 FROM clans WHERE id = ? AND removed = 2', id)) await mustRun(c, id);
  await c.db.batch([
    c.owner ? ["UPDATE wars SET state = 'cancelled' WHERE state IN ('challenge', 'accepted') AND (c1 = ? OR c2 = ?)", id, id]
      : ["UPDATE wars SET state = 'cancelled' WHERE (state = 'challenge' OR (state = 'accepted' AND at > ?)) AND (c1 = ? OR c2 = ?)", c.now, id, id],
    ['UPDATE standings SET active = 2 WHERE clan_id = ? AND active = 1', id],
    ['DELETE FROM invitations WHERE clan_id = ?', id],
    ['DELETE FROM former WHERE clan_id = ?', id],
    ['INSERT OR IGNORE INTO former (clan_id, player) SELECT m.clan_id, x.player_id FROM members m JOIN claims x ON x.user_id = m.user_id WHERE m.clan_id = ? AND m.user_id = ? AND m.clan_id < ?', id, c.user.id, FIRST_CLAN],
    ['DELETE FROM added WHERE clan_id = ?', id],
    ['DELETE FROM heirs WHERE clan_id = ?', id],
    ['DELETE FROM sections WHERE clan_id = ?', id],
    ['DELETE FROM placed WHERE clan_id = ?', id],
    ['DELETE FROM facts WHERE clan_id = ?', id],
    ['DELETE FROM members WHERE clan_id = ?', id],
    ['UPDATE clans SET removed = ?, join_token = ? WHERE id = ?', c.owner ? 1 : 2, token(), id],
  ]);
}

// Makes an archived member a leader: right away with an account, else once their old page is theirs
async function lead(c, id, player) {
  if (!PLAYER_ID.test(player)) fail('This player has no page to come back to.');
  await c.db.run('INSERT OR IGNORE INTO heirs (clan_id, player) VALUES (?, ?)', id, player);
  const u = await c.db.one('SELECT u.id FROM claims x JOIN users u ON u.id = x.user_id WHERE x.player_id = ? AND u.banned = 0', player);
  if (u) await inherit(c, player, u.id);
}

// Someone is this old player now: they lead the clans that were waiting for them, also ones everyone left since,
// and are in the ones that put them in, and in their old ones that someone runs
export async function inherit(c, player, who) {
  const clans = await c.db.all('SELECT h.clan_id AS id FROM heirs h JOIN clans k ON k.id = h.clan_id WHERE h.player = ? AND k.removed = 0', player);
  for (const { id } of clans) {
    await c.db.batch([
      ['INSERT INTO members (clan_id, user_id, leader, joined) VALUES (?, ?, 1, ?) ON CONFLICT (clan_id, user_id) DO UPDATE SET leader = 1', id, who, c.now],
      ['DELETE FROM invitations WHERE clan_id = ? AND user_id = ?', id, who],
      [BACK_IN, id, who],
      ['DELETE FROM heirs WHERE clan_id = ? AND player = ?', id, player],
    ]);
    if (id < FIRST_CLAN) await enrol(c, await archiveClan(c, id));
  }
  await c.db.batch([
    [`INSERT OR IGNORE INTO members (clan_id, user_id, leader, joined) SELECT a.clan_id, ?, 0, ? FROM added a JOIN clans k ON k.id = a.clan_id
      WHERE a.player = ? AND k.removed = 0`, who, c.now, player],
    ['DELETE FROM invitations WHERE user_id = ? AND clan_id IN (SELECT clan_id FROM added WHERE player = ?)', who, player],
    ['DELETE FROM added WHERE player = ?', player],
  ]);
  const old = JSON.stringify(((await archivePlayer(c, player))?.clans || []).map((x) => x.cid));
  await c.db.batch([
    [`INSERT OR IGNORE INTO members (clan_id, user_id, leader, joined) SELECT k.id, u.id, 0, ? FROM clans k, users u
      WHERE u.id = ? AND u.banned = 0 AND k.id IN (SELECT value FROM json_each(?)) AND k.removed = 0
      AND EXISTS (SELECT 1 FROM members m WHERE m.clan_id = k.id AND m.leader = 1) AND ${STAYED}`, c.now, who, old],
    ['DELETE FROM invitations WHERE user_id = ? AND clan_id IN (SELECT clan_id FROM members WHERE user_id = ?)', who, who],
  ]);
}

// The nick someone with an account goes by in one clan only: chosen by themselves, or by the admin. Also in a clan of old that nobody
// runs here, which is only on their old pages
async function rename(c, id) {
  const who = int(c.body.user, 'The player', 1, 1e12);
  if (who !== c.user.id && !c.owner) fail('This player has an account and chooses their own nick.', 403);
  const [m, u, pages, former] = await Promise.all([role(c, id, { id: who }), c.db.one('SELECT nick FROM users WHERE id = ? AND ready = 1', who),
    c.db.all('SELECT player_id FROM claims WHERE user_id = ?', who), c.db.all('SELECT player FROM former WHERE clan_id = ? AND player IN (SELECT player_id FROM claims WHERE user_id = ?)', id, who)]);
  const old = id < FIRST_CLAN ? (await Promise.all(pages.map((x) => archivePlayer(c, x.player_id)))).flatMap((P) => (P?.clans || []).filter((k) => k.cid === id).map((k) => ({ ...k, by: P.id }))) : [];
  if (!u || !(m || old.some((k) => !former.some((f) => f.player === k.by)))) fail('This player is not in the clan.', 403);
  if (!m) await opened(c, id);
  const nick = c.body.nick ? await freeNick(c, c.body.nick, who) : '';
  // Nothing: the account's again, not what the clan called them before they had one, and the one of old on their page. The account's own
  // is only kept where their page would show another one
  const keep = nick && (nick !== u.nick || old.some((k) => k.nick !== nick));
  await c.db.batch([
    ['DELETE FROM names WHERE clan_id = ? AND (player = ? OR player IN (SELECT player_id FROM claims WHERE user_id = ?))', id, `user:${who}`, who],
    ...(keep ? [['INSERT INTO names (clan_id, player, nick) VALUES (?, ?, ?)', id, `user:${who}`, nick]] : []),
  ]);
}

export async function member(c, id) {
  if (c.body.do === 'rename' && c.body.user != null) return rename(c, id);
  const { leader } = await mustBeIn(c, id);
  if (!['rename', 'remove'].includes(c.body.do)) await mustRun(c, id);
  const spare = () => leader || fail('Only a leader can kick a leader.', 403);
  if (c.body.player != null) { // a member who has no account in the clan: archived, or put in by a leader
    const extra = await c.db.one('SELECT player, nick FROM added WHERE clan_id = ? AND player = ?', id, String(c.body.player));
    const C = !extra && id < FIRST_CLAN && await archiveClan(c, id);
    let p = extra ? [extra.player, extra.nick] : ((C && C.roster) || []).find((r) => (r[0] || `nick:${r[1]}`) === c.body.player);
    if (!p && C && c.owner && PLAYER_ID.test(c.body.player)) { // on their page only: a few clans' lists were never saved with them in it
      const P = await archivePlayer(c, c.body.player), k = P?.clans?.find((x) => x.cid === id);
      if (k) p = [P.id, k.nick];
    }
    if (!p || (!extra && await c.db.one('SELECT 1 FROM former WHERE clan_id = ? AND player = ?', id, c.body.player))) fail('This player is not in the clan.');
    if (c.body.do === 'leader') return lead(c, id, c.body.player);
    if (c.body.do === 'rename') {
      if (!p[0]) fail('This player has no page to come back to.');
      if (await c.db.one('SELECT 1 FROM claims WHERE player_id = ?', p[0])) fail('This player has an account and chooses their own nick.');
      const nick = optional(c.body.nick, 'The nick', 32); // nothing: the old one again
      if (!nick || nick === p[1]) await c.db.run('DELETE FROM names WHERE clan_id = ? AND player = ?', id, p[0]);
      else await c.db.run('INSERT OR REPLACE INTO names (clan_id, player, nick) VALUES (?, ?, ?)', id, p[0], nick);
      return;
    }
    if (!['member', 'remove'].includes(c.body.do)) fail('Unknown action.');
    // A leader here: who will be one once back, or, while nobody runs the clan, who was one on ClanBase
    if (await c.db.one('SELECT 1 FROM heirs WHERE clan_id = ? AND player = ?', id, c.body.player)
      || (!extra && p[4] && !await c.db.one('SELECT 1 FROM members WHERE clan_id = ? AND leader = 1', id))) spare();
    if (p[0] && await c.db.one('SELECT 1 FROM claims x JOIN members m ON m.user_id = x.user_id WHERE x.player_id = ? AND m.clan_id = ?', p[0], id)) {
      fail('This player has an account in this clan.');
    }
    await c.db.run('DELETE FROM heirs WHERE clan_id = ? AND player = ?', id, c.body.player);
    if (c.body.do === 'remove') {
      await c.db.batch(extra ? [['DELETE FROM added WHERE clan_id = ? AND player = ?', id, extra.player], ['DELETE FROM names WHERE clan_id = ? AND player = ?', id, extra.player]]
        : [['INSERT OR IGNORE INTO former (clan_id, player) VALUES (?, ?)', id, c.body.player]]);
    }
    return;
  }
  const who = int(c.body.user, 'The player', 1, 1e12);
  const m = (await c.db.one('SELECT leader FROM members WHERE clan_id = ? AND user_id = ?', id, who)) || fail('This player is not in the clan.');
  if (m.leader) spare();
  if (c.body.do === 'remove') await drop(c, id, who);
  else if (c.body.do === 'leader') {
    await c.db.run('UPDATE members SET leader = 1 WHERE clan_id = ? AND user_id = ?', id, who);
    if (id < FIRST_CLAN) await enrol(c, await archiveClan(c, id)); // it may be the clan's first: then it's on its old ladders again
  }
  else if (c.body.do === 'member') {
    const done = await c.db.run('UPDATE members SET leader = 0 WHERE clan_id = ? AND user_id = ? AND (SELECT count(*) FROM members WHERE clan_id = ? AND leader = 1) > 1', id, who, id);
    if (m.leader && !done) fail('Make someone else a leader first.');
  } else fail('Unknown action.');
}

// ---------- the sections of the member list
// {sections: [{key, name}], or null while nobody changed them (the page then shows ClanBase's), placed: {player: key}}
async function sections(c, id) {
  const [rows, placed] = await Promise.all([
    c.db.all('SELECT key, name, removed FROM sections WHERE clan_id = ? ORDER BY pos, key', id),
    c.db.all('SELECT player, section FROM placed WHERE clan_id = ?', id),
  ]);
  return { sections: rows.length ? rows.filter((s) => !s.removed).map(({ key, name }) => ({ key, name })) : null, placed: Object.fromEntries(placed.map((p) => [p.player, p.section])) };
}
// ClanBase's, as on the last saved page: numbered ones first, then as listed (sectionsOf in archive.js does the same)
function oldSections(C) {
  const all = new Map();
  for (const r of C?.roster || []) {
    const key = `${r[8] ?? ''}|${r[3] ?? ''}`;
    if (r[11] && key !== '|' && !all.has(key)) all.set(key, { key, no: r[8] ?? 1e9, name: `${r[8] ? `${r[8]}. ` : ''}${r[3] || 'Members'}` });
  }
  return [...all.values()].sort((a, b) => a.no - b.no);
}

// Which of an old clan's list are former members, by id: only in it on older saved pages, unless someone put them in the list here
// (placed) or made them leader, or no page has a later list; and who was dragged to them (formerIn in league.js does the same)
const FORMER = 'former';
export const idOf = (r) => r[0] || `nick:${r[1]}`;
export function formerIn(C, placed, heirs) {
  const latest = new Map((C?.roster || []).map((r) => [idOf(r), r[11]])), later = [...latest.values()].some(Boolean);
  return (x) => !heirs.includes(x) && (placed[x] != null ? placed[x] === FORMER : later && latest.get(x) === 0);
}

const MAX_SECTIONS = 60;
export async function section(c, id) {
  await mustBeIn(c, id);
  const C = id < FIRST_CLAN ? await archiveClan(c, id) : null;
  const now = await sections(c, id);
  const list = now.sections || oldSections(C);
  const key = String(c.body.section ?? '');
  const at = list.findIndex((s) => s.key === key);

  if (c.body.do === 'place') { // puts a member in a section, or in none; or with the former members, and one of those back in the list
    if (key && key !== FORMER && at < 0) fail('This section is gone. Reload the page.', 409);
    const who = String(c.body.player || ''), user = who.match(/^user:(\d{1,12})$/);
    if (user ? !await role(c, id, { id: Number(user[1]) })
      : !(C?.roster || []).some((r) => (r[0] || `nick:${r[1]}`) === who) && !await c.db.one('SELECT 1 FROM added WHERE clan_id = ? AND player = ?', id, who)) fail('This player is not in the clan.');
    if (key === FORMER && (user || (PLAYER_ID.test(who) && await c.db.one('SELECT 1 FROM claims x JOIN members m ON m.user_id = x.user_id WHERE x.player_id = ? AND m.clan_id = ?', who, id)))) {
      fail('They have an account, so they are in the clan until they leave or are kicked.');
    }
    // With an account also under their old pages, so they stay there whether they have it or not
    const keys = user ? [who, ...(await c.db.all('SELECT player_id FROM claims WHERE user_id = ?', Number(user[1]))).map((x) => x.player_id)] : [who];
    await c.db.batch(keys.map((k) => ['INSERT OR REPLACE INTO placed (clan_id, player, section) VALUES (?, ?, ?)', id, k, key]));
    return sections(c, id);
  }

  if (c.body.do !== 'add' && at < 0) fail('This section is gone. Reload the page.', 409);
  const name = ['add', 'rename'].includes(c.body.do) ? text(c.body.name, 'The name', 60) : '';
  if (list.some((s) => s.key !== key && s.name.toLowerCase() === name.toLowerCase())) fail('There is already a section with this name.', 409);
  // From here on the clan has its own
  if (!now.sections && list.length) await c.db.batch(list.map((s, i) => ['INSERT OR IGNORE INTO sections (clan_id, key, name, pos) VALUES (?, ?, ?, ?)', id, s.key, s.name, i]));
  if (c.body.do === 'add') {
    if (list.length >= MAX_SECTIONS) fail(`A clan can have at most ${MAX_SECTIONS} sections.`);
    await c.db.run(`INSERT INTO sections (clan_id, key, name, pos) SELECT ?, 'new:' || (count(*) + 1), ?, coalesce(max(pos), 0) + 1 FROM sections WHERE clan_id = ?`, id, name, id);
  } else if (c.body.do === 'rename') await c.db.run('UPDATE sections SET name = ? WHERE clan_id = ? AND key = ?', name, id, key);
  else if (c.body.do === 'remove') await c.db.run('UPDATE sections SET removed = 1 WHERE clan_id = ? AND key = ?', id, key); // who was in it is in none
  else if (c.body.do === 'up') {
    const order = list.map((s) => s.key);
    if (at) [order[at - 1], order[at]] = [order[at], order[at - 1]];
    await c.db.batch(order.map((k, i) => ['UPDATE sections SET pos = ? WHERE clan_id = ? AND key = ?', i, id, k]));
  } else fail('Unknown action.');
  return sections(c, id);
}

// ---------- ladders
export async function ladder(c, id) {
  await mustRun(c, id);
  const { lid, on } = c.body;
  const L = openLadder(lid);
  if (!on) {
    if (await c.db.one(`SELECT 1 FROM wars WHERE lid = ? AND (c1 = ? OR c2 = ?) AND state IN (${OPEN})`, lid, id, id)) fail('Finish or call off your open wars on this ladder first.');
    await c.db.run('UPDATE standings SET active = 0 WHERE clan_id = ? AND lid = ?', id, lid);
    return;
  }
  if (!await c.db.one('SELECT 1 FROM standings WHERE clan_id = ? AND lid = ?', id, lid)) {
    const C = id < FIRST_CLAN ? await archiveClan(c, id) : null;
    const s = (C && await archiveStanding(c, C, lid)) || { rating: 1000, w: 0, l: 0, d: 0, streak: 0 };
    await c.db.run('INSERT OR IGNORE INTO standings (clan_id, lid, rating, w, l, d, streak, active) VALUES (?, ?, ?, ?, ?, ?, ?, 0)', id, lid, s.rating, s.w, s.l, s.d, s.streak);
  }
  await c.db.run('UPDATE standings SET active = 1 WHERE clan_id = ? AND lid = ?', id, lid);
}
