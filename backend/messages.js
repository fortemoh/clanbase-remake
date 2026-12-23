// Private messages between two players with an account. On the site only the two of them can read them.
import { DAY, fail, lines } from './lib.js';

const SHOWN = 200; // the last ones of a conversation
const MAX_HOUR = 60, MAX_NEW = 20; // messages an hour, and people a day who never wrote to you

const other = async (c, id) => {
  if (id === c.user.id) fail('That is you.');
  return (await c.db.one(`SELECT id, nick, country, (SELECT player_id FROM claims WHERE user_id = users.id ORDER BY created, player_id LIMIT 1) AS player
    FROM users WHERE id = ? AND ready = 1 AND banned = 0`, id)) || fail('This player has no account here.', 404);
};

// Everyone you wrote with, the latest first: [{ id, nick, country, text, mine, sent, unread }]
export async function list(c) {
  const me = c.user.id;
  const people = await c.db.all(`SELECT u.id, u.nick, u.country, m.text, m.sender = ? AS mine, m.sent, p.unread
    FROM (SELECT CASE sender WHEN ? THEN receiver ELSE sender END AS who, max(id) AS last, sum(receiver = ? AND seen = 0) AS unread
      FROM messages WHERE sender = ? OR receiver = ? GROUP BY who) p
    JOIN messages m ON m.id = p.last JOIN users u ON u.id = p.who WHERE u.ready = 1 AND u.banned = 0 ORDER BY p.last DESC LIMIT 200`, me, me, me, me, me);
  return { people };
}

export async function show(c, id) {
  const me = c.user.id;
  const [who, messages, blocked] = await Promise.all([
    other(c, id),
    c.db.all(`SELECT id, sender = ? AS mine, text, sent, seen FROM messages WHERE (sender = ? AND receiver = ?) OR (sender = ? AND receiver = ?)
      ORDER BY id DESC LIMIT ${SHOWN}`, me, me, id, id, me),
    c.db.one('SELECT 1 AS yes FROM blocks WHERE user_id = ? AND blocked = ?', me, id),
  ]);
  return { who, blocked: !!blocked, messages: messages.reverse().map((m) => ({ id: m.id, mine: !!m.mine, text: m.text, sent: m.sent, unread: !m.mine && !m.seen })) };
}

export async function send(c, id) {
  const words = lines(c.body.text, 'The message', 1000);
  await other(c, id);
  const n = await c.db.one(`SELECT
    (SELECT count(*) FROM blocks WHERE user_id = ?1 AND blocked = ?2) AS mine, (SELECT count(*) FROM blocks WHERE user_id = ?2 AND blocked = ?1) AS theirs,
    (SELECT count(*) FROM messages WHERE sender = ?1 AND sent > ?3 - 3600) AS hour,
    (SELECT count(*) FROM messages WHERE (sender = ?1 AND receiver = ?2) OR (sender = ?2 AND receiver = ?1)) AS known,
    (SELECT count(DISTINCT receiver) FROM messages m WHERE sender = ?1 AND sent > ?3 - ${DAY}
      AND NOT EXISTS (SELECT 1 FROM messages x WHERE x.sender = m.receiver AND x.receiver = ?1)) AS fresh`, c.user.id, id, c.now);
  if (n.mine) fail('You blocked this player. Unblock them first.', 403);
  if (n.theirs) fail('This player doesn’t want messages from you.', 403);
  if (n.hour >= MAX_HOUR) fail('That is a lot of messages. Try again later.', 429);
  if (!n.known && n.fresh >= MAX_NEW) fail(`You can write to at most ${MAX_NEW} new people a day.`, 429);
  await c.db.run('INSERT INTO messages (sender, receiver, text, sent) VALUES (?, ?, ?, ?)', c.user.id, id, words, c.now);
}

// Read, up to the last one that was on the screen
export async function seen(c, id) {
  if (!Number.isInteger(c.body.last)) fail('Unreadable request.');
  await c.db.run('UPDATE messages SET seen = 1 WHERE receiver = ? AND sender = ? AND seen = 0 AND id <= ?', c.user.id, id, c.body.last);
}

export async function block(c, id) {
  if (c.body.on) {
    await other(c, id);
    await c.db.run('INSERT OR IGNORE INTO blocks (user_id, blocked) VALUES (?, ?)', c.user.id, id);
  } else await c.db.run('DELETE FROM blocks WHERE user_id = ? AND blocked = ?', c.user.id, id);
}
