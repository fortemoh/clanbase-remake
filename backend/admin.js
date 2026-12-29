// The admin (OWNER_DISCORD_ID): who is which old player, disputes, and closing clans or players.
import { DAY, FIRST_CLAN, PLAYER_ID, archiveClan, archivePlayer, country, fail, hash, int, optional, text, token } from './lib.js';
import { freeNick, give } from './account.js';
import { drop, enrol, role } from './clans.js';
import { cleanupUser as cleanupMixes } from './mix.js';
import { cleanupUser as cleanupQueue } from './queue.js';
import { WAR, readResult, settle } from './wars.js';

export async function overview(c) {
  if (!c.owner) {
    const [disputes, mixes] = await Promise.all([
      c.db.all(`${WAR} WHERE w.state = 'disputed' ORDER BY w.at`),
      c.db.all('SELECT code, name, mode, size, status, source, score_a, score_b, points_a, points_b, war_id, updated FROM mixes ORDER BY updated DESC LIMIT 30'),
    ]);
    return { disputes, mixes, war_admin: true };
  }
  const [disputes, requests, joins, invites, claims, clans, users, mixes] = await Promise.all([
    c.db.all(`${WAR} WHERE w.state = 'disputed' ORDER BY w.at`),
    c.db.all('SELECT r.player_id, r.user_id, r.note, u.discord_name AS discord, u.nick, u.ready FROM requests r JOIN users u ON u.id = r.user_id WHERE r.refused = 0 AND u.banned = 0 ORDER BY r.created'),
    // Everyone who asked to join a clan and has no answer from its leaders yet
    c.db.all(`SELECT i.clan_id, k.name, k.country, i.user_id, i.created FROM invitations i JOIN clans k ON k.id = i.clan_id JOIN users u ON u.id = i.user_id
      WHERE i.asked = 1 AND k.removed = 0 AND u.banned = 0 ORDER BY i.created`),
    c.db.all('SELECT player_id, nick, expires FROM invites WHERE expires > ? ORDER BY expires DESC', c.now),
    c.db.all('SELECT player_id, user_id FROM claims ORDER BY created DESC'),
    // (not the old clans nobody is in: they only have a row because someone left)
    c.db.all(`SELECT * FROM (SELECT k.id, k.name, k.country, k.removed, (SELECT count(*) FROM members m WHERE m.clan_id = k.id) AS members,
      (SELECT json_group_array(x.player_id) FROM members m JOIN claims x ON x.user_id = m.user_id WHERE m.clan_id = k.id) AS back,
      (SELECT json_group_array(player) FROM former WHERE clan_id = k.id) AS former, (SELECT json_group_array(player) FROM added WHERE clan_id = k.id) AS added,
      (SELECT json_group_object(player, section) FROM placed WHERE clan_id = k.id) AS placed, (SELECT json_group_array(player) FROM heirs WHERE clan_id = k.id) AS heirs
      FROM clans k WHERE k.removed <> 4 ORDER BY k.created DESC) WHERE members > 0 OR removed > 0 OR id >= ?`, FIRST_CLAN),
    c.db.all('SELECT id, nick, country, discord_name AS discord, ready, banned, war_admin, coalesce((SELECT at FROM visits WHERE user_id = users.id), created) AS seen FROM users ORDER BY created DESC'),
    c.db.all('SELECT code, name, mode, size, status, source, score_a, score_b, points_a, points_b, war_id, updated FROM mixes ORDER BY updated DESC LIMIT 30'),
  ]);
  return { disputes, requests, joins, invites, claims, users, mixes,
    clans: clans.map(({ back, former, added, placed, heirs, ...k }) => ({ ...k, added: JSON.parse(added), placed: JSON.parse(placed), heirs: JSON.parse(heirs), gone: [...JSON.parse(former), ...JSON.parse(back)] })) }; // gone: not to be counted as one of ClanBase's list
}

const playerId = (c) => (PLAYER_ID.test(c.body.player || '') ? c.body.player : fail('Player not found.', 404));

// Is this Discord user that old player?
export async function request(c) {
  const id = playerId(c), who = int(c.body.user, 'The player', 1, 1e12);
  if (!await c.db.one('SELECT 1 FROM requests WHERE player_id = ? AND user_id = ? AND refused = 0', id, who)) fail('This request is gone.', 404);
  if (c.body.approve) await give(c, id, who);
  else {
    await c.db.batch([
      ['UPDATE requests SET refused = 1 WHERE player_id = ? AND user_id = ?', id, who],
      ['UPDATE users SET created = ? WHERE id = ? AND ready = 0', c.now, who], // a week to see it and choose again
    ]);
  }
}

// A personal link that gives an old account to whoever logs in with it: once, within 30 days.
// A new link for the same player replaces the last one, which has to be asked for (`replace`): that one may
// have been sent already. The token itself is only shown now.
const INVITE_DAYS = 30;
export async function invite(c) {
  const { id } = (await archivePlayer(c, c.body.player)) || fail('Player not found.', 404);
  if (await c.db.one('SELECT 1 FROM claims WHERE player_id = ?', id)) fail('This old account already belongs to someone.', 409);
  const nick = text(c.body.nick, 'The nick', 32); // if someone has it by then, they get the old page's own nick
  const open = await c.db.one('SELECT nick FROM invites WHERE player_id = ? AND expires > ?', id, c.now);
  if (open && !c.body.replace) return { open: open.nick };
  const t = token();
  await c.db.run('INSERT OR REPLACE INTO invites (token_hash, player_id, nick, expires) VALUES (?, ?, ?, ?)', await hash(t), id, nick, c.now + INVITE_DAYS * DAY);
  return { nick, link: `${c.url.origin}/account#invite=${t}` }; // after the #, so it never reaches a server log
}
// Everyone in an old clan can make such a link for its old members
export async function clanInvite(c, id) {
  if (!await role(c, id)) fail('Only members of this clan can do this.', 403);
  const C = id < FIRST_CLAN && await archiveClan(c, id);
  const p = C && (C.roster || []).find((r) => r[0] && r[0] === c.body.player);
  if (!p || await c.db.one('SELECT 1 FROM former WHERE clan_id = ? AND player = ?', id, p[0])) fail('This player is not in the clan.');
  const named = await c.db.one('SELECT nick FROM names WHERE clan_id = ? AND player = ?', id, p[0]);
  const called = await c.db.one('SELECT nick FROM renames WHERE player = ?', p[0]);
  c.body.nick = String(named?.nick || called?.nick || p[1] || 'player').slice(0, 32);
  return invite(c);
}
export async function uninvite(c) { await c.db.run('DELETE FROM invites WHERE player_id = ?', playerId(c)); }

// Takes an old account back, drops them from old clans that came from it, and resets them if no account or clan stays.
export async function unclaim(c) {
  const id = playerId(c);
  const x = await c.db.one('SELECT user_id FROM claims WHERE player_id = ?', id);
  if (!x) return;
  await c.db.run('DELETE FROM claims WHERE player_id = ?', id);
  const [P, rest, mems] = await Promise.all([
    archivePlayer(c, id),
    c.db.all('SELECT player_id FROM claims WHERE user_id = ?', x.user_id),
    c.db.all('SELECT clan_id FROM members WHERE user_id = ? AND clan_id < ?', x.user_id, FIRST_CLAN),
  ]);
  const oldCids = new Set((P?.clans || []).map((k) => k.cid));
  const keepCids = new Set((await Promise.all(rest.map((r) => archivePlayer(c, r.player_id)))).flatMap((p) => (p?.clans || []).map((k) => k.cid)));
  for (const { clan_id } of mems) if (oldCids.has(clan_id) && !keepCids.has(clan_id)) await drop(c, clan_id, x.user_id, true);
  await c.db.run(`UPDATE users SET ready = 0, nick = discord_name, country = NULL, created = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM claims WHERE user_id = users.id)
    AND NOT EXISTS (SELECT 1 FROM members WHERE user_id = users.id)`, c.now, x.user_id);
}

// Close a clan (it disappears from the live pages; an old one goes back to its archived self),
// open it again, or make one of its members the leader.
export async function clan(c) {
  const id = int(c.body.id, 'The clan', 1, 1e12);
  if (c.body.do === 'close') {
    await c.db.batch([
      ["UPDATE wars SET state = 'cancelled' WHERE state IN ('challenge', 'accepted', 'reported', 'disputed') AND (c1 = ? OR c2 = ?)", id, id],
      ['UPDATE standings SET active = 2 WHERE clan_id = ? AND active = 1', id],
      ['DELETE FROM invitations WHERE clan_id = ?', id],
      ['DELETE FROM heirs WHERE clan_id = ?', id],
      ['DELETE FROM added WHERE clan_id = ?', id],
      ['DELETE FROM facts WHERE clan_id = ?', id],
      ['DELETE FROM members WHERE clan_id = ?', id],
      ['UPDATE clans SET removed = 1, join_token = ? WHERE id = ?', token(), id],
    ]);
  } else if (c.body.do === 'open') {
    // An old clan can be taken over again; a new one has nobody left, so it goes to the admin
    await c.db.batch([
      ['UPDATE clans SET removed = 0 WHERE id = ? AND removed IN (1, 2)', id],
      ['INSERT OR IGNORE INTO members (clan_id, user_id, leader, joined) SELECT id, ?, 1, ? FROM clans WHERE id = ? AND id >= ? AND removed = 0', c.user.id, c.now, id, FIRST_CLAN],
    ]);
  } else if (c.body.do === 'leader') {
    const who = int(c.body.user, 'The player', 1, 1e12);
    if (!await c.db.one('SELECT 1 FROM members WHERE clan_id = ? AND user_id = ?', id, who)) fail('This player is not in the clan.');
    await c.db.run('UPDATE members SET leader = (user_id = ?) WHERE clan_id = ?', who, id);
    if (id < FIRST_CLAN) await enrol(c, await archiveClan(c, id));
  } else fail('Unknown action.');
}

// Renames any player page: the account of whoever has it, or else the old page itself (without a nick it gets ClanBase's back)
export async function rename(c) {
  const fresh = String(c.body.player || '').match(/^user:(\d{1,12})$/), P = fresh ? null : (await archivePlayer(c, c.body.player)) || fail('Player not found.', 404);
  const who = fresh ? Number(fresh[1]) : (await c.db.one('SELECT user_id FROM claims WHERE player_id = ?', P.id))?.user_id;
  if (who) { c.body.id = who; return user(c); }
  const nick = optional(c.body.nick, 'The nick', 32);
  await c.db.batch([
    nick ? ['INSERT OR REPLACE INTO renames (player, nick) VALUES (?, ?)', P.id, nick] : ['DELETE FROM renames WHERE player = ?', P.id],
    ['UPDATE invites SET nick = ? WHERE player_id = ?', String(nick || P.nick || 'player').slice(0, 32), P.id], // a link that is out already
  ]);
}

// The same for the country: the account's, or for a page nobody has back the page's own
export async function land(c) {
  const to = country(c.body.country), fresh = String(c.body.player || '').match(/^user:(\d{1,12})$/);
  const P = fresh ? null : (await archivePlayer(c, c.body.player)) || fail('Player not found.', 404);
  const who = fresh ? Number(fresh[1]) : (await c.db.one('SELECT user_id FROM claims WHERE player_id = ?', P.id))?.user_id;
  if (who) { if (!await c.db.run('UPDATE users SET country = ? WHERE id = ? AND ready = 1', to, who)) fail('Player not found.', 404); }
  else if (to === (P.country || null)) await c.db.run('DELETE FROM flags WHERE player = ?', P.id);
  else await c.db.run('INSERT OR REPLACE INTO flags (player, country) VALUES (?, ?)', P.id, to || '');
}

// Renames a player, toggles war admin, blocks one or lets one back in
export async function user(c) {
  const id = int(c.body.id, 'The player', 1, 1e12);
  if (c.body.nick != null || c.body.player) {
    if (!await c.db.run('UPDATE users SET nick = ? WHERE id = ? AND ready = 1', await freeNick(c, c.body.nick, id), id)) fail('Player not found.', 404);
    return;
  }
  if (c.body.war_admin !== undefined) {
    if (id === c.user.id) fail('You already have full admin access.');
    if (!await c.db.run('UPDATE users SET war_admin = ? WHERE id = ? AND ready = 1 AND banned = 0', c.body.war_admin ? 1 : 0, id)) fail('Player not found.', 404);
    return;
  }
  if (id === c.user.id) fail('You can’t block yourself.');
  if (c.body.banned) {
    await c.db.batch([
      ['UPDATE users SET banned = 1, war_admin = 0 WHERE id = ?', id],
      ['DELETE FROM sessions WHERE user_id = ?', id],
    ]);
    for (const m of await c.db.all('SELECT clan_id FROM members WHERE user_id = ?', id)) await drop(c, m.clan_id, id);
    await cleanupMixes(c, id, false);
    await cleanupQueue(c, id, false);
  } else {
    await c.db.run('UPDATE users SET banned = 0 WHERE id = ?', id);
  }
}

// Sets or corrects a result, or calls the war off
export async function war(c) {
  const w = (await c.db.one('SELECT * FROM wars WHERE id = ?', int(c.body.id, 'The war', 1, 1e12))) || fail('War not found.', 404);
  if (!['accepted', 'reported', 'disputed', 'final'].includes(w.state)) fail('This war has no result to set.');
  if (c.body.cancel) await c.db.run("UPDATE wars SET state = 'cancelled', points = NULL, settled = NULL WHERE id = ?", w.id);
  else await settle(c, w, readResult(c.body.rounds, c.body.noshow));
}
