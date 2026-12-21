// The admin (OWNER_DISCORD_ID): old-account links, disputes, and closing clans or players.
import { DAY, FIRST_CLAN, PLAYER_ID, archivePlayer, fail, hash, int, token } from './lib.js';
import { drop } from './clans.js';
import { WAR, readResult, settle } from './wars.js';

const INVITE_DAYS = 30;

export async function overview(c) {
  const [disputes, invites, claims, clans, users] = await Promise.all([
    c.db.all(`${WAR} WHERE w.state = 'disputed' ORDER BY w.at`),
    c.db.all('SELECT player_id, expires FROM invites WHERE expires > ? ORDER BY expires DESC', c.now),
    c.db.all('SELECT player_id, user_id FROM claims ORDER BY created DESC'),
    c.db.all('SELECT k.id, k.name, k.country, k.removed, (SELECT count(*) FROM members m WHERE m.clan_id = k.id) AS members FROM clans k ORDER BY k.created DESC'),
    c.db.all('SELECT id, nick, country, discord_name AS discord, banned FROM users ORDER BY created DESC'),
  ]);
  return { disputes, invites, claims, clans, users };
}

// A one-time link that gives an old player page to whoever opens it; a new one replaces the last
export async function invite(c) {
  const id = c.body.player;
  const P = await archivePlayer(c, id);
  if (!P) fail('Player not found.', 404);
  if (await c.db.one('SELECT 1 FROM claims WHERE player_id = ?', id)) fail('This old account already belongs to someone.', 409);
  const t = token();
  await c.db.run('INSERT OR REPLACE INTO invites (token_hash, player_id, expires) VALUES (?, ?, ?)', await hash(t), id, c.now + INVITE_DAYS * DAY);
  return { nick: P.nick, link: `${c.url.origin}/account.html#invite=${t}` }; // after the #, so it never reaches a server log
}

const playerId = (c) => (PLAYER_ID.test(c.body.player || '') ? c.body.player : fail('Player not found.', 404));
export async function uninvite(c) { await c.db.run('DELETE FROM invites WHERE player_id = ?', playerId(c)); }
export async function unclaim(c) { await c.db.run('DELETE FROM claims WHERE player_id = ?', playerId(c)); }

// Close a clan (it disappears from the live pages; an old one goes back to its archived self),
// open it again, or make one of its members the leader.
export async function clan(c) {
  const id = int(c.body.id, 'The clan', 1, 1e12);
  if (c.body.do === 'close') {
    await c.db.batch([
      ["UPDATE wars SET state = 'cancelled' WHERE state IN ('challenge', 'accepted', 'reported', 'disputed') AND (c1 = ? OR c2 = ?)", id, id],
      ['UPDATE standings SET active = 0 WHERE clan_id = ?', id],
      ['DELETE FROM members WHERE clan_id = ?', id],
      ['UPDATE clans SET removed = 1 WHERE id = ?', id],
    ]);
  } else if (c.body.do === 'open') {
    // An old clan can be taken over again; a new one has nobody left, so it goes to the admin
    await c.db.batch([
      ['UPDATE clans SET removed = 0 WHERE id = ?', id],
      ['INSERT OR IGNORE INTO members (clan_id, user_id, leader, joined) SELECT id, ?, 1, ? FROM clans WHERE id = ? AND id >= ?', c.user.id, c.now, id, FIRST_CLAN],
    ]);
  } else if (c.body.do === 'leader') {
    const who = int(c.body.user, 'The player', 1, 1e12);
    if (!await c.db.one('SELECT 1 FROM members WHERE clan_id = ? AND user_id = ?', id, who)) fail('This player is not in the clan.');
    await c.db.run('UPDATE members SET leader = (user_id = ?) WHERE clan_id = ?', who, id);
  } else fail('Unknown action.');
}

export async function user(c) {
  const id = int(c.body.id, 'The player', 1, 1e12);
  if (id === c.user.id) fail('You can’t block yourself.');
  if (c.body.banned) {
    for (const m of await c.db.all('SELECT clan_id FROM members WHERE user_id = ?', id)) await drop(c, m.clan_id, id);
    await c.db.run('DELETE FROM sessions WHERE user_id = ?', id);
  }
  await c.db.run('UPDATE users SET banned = ? WHERE id = ?', c.body.banned ? 1 : 0, id);
}

// Sets or corrects a result, or calls the war off
export async function war(c) {
  const w = (await c.db.one('SELECT * FROM wars WHERE id = ?', int(c.body.id, 'The war', 1, 1e12))) || fail('War not found.', 404);
  if (!['accepted', 'reported', 'disputed', 'final'].includes(w.state)) fail('This war has no result to set.');
  if (c.body.cancel) await c.db.run("UPDATE wars SET state = 'cancelled', points = NULL, settled = NULL WHERE id = ?", w.id);
  else await settle(c, w, readResult(c.body.rounds, c.body.noshow));
}
