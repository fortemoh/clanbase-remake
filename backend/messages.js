// Private messages between two players with an account. On the site only the two of them can read them.
import { DAY, fail, lines } from './lib.js';

const SHOWN = 200; // the last ones of a conversation
const MAX_HOUR = 60, MAX_NEW = 20; // messages an hour, and people a day who never wrote to you; not for the admin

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
  const [who, messages] = await Promise.all([
    other(c, id),
    c.db.all(`SELECT id, sender = ? AS mine, text, sent, seen FROM messages WHERE (sender = ? AND receiver = ?) OR (sender = ? AND receiver = ?)
      ORDER BY id DESC LIMIT ${SHOWN}`, me, me, id, id, me),
  ]);
  return { who, messages: messages.reverse().map((m) => ({ id: m.id, mine: !!m.mine, text: m.text, sent: m.sent, unread: !m.mine && !m.seen })) };
}

export async function send(c, id) {
  const words = lines(c.body.text, 'The message', 1000);
  if (id === c.user.id) fail('That is you.');
  const [, n] = await Promise.all([
    other(c, id),
    c.owner ? { hour: 0, known: 1 } : c.db.one(`SELECT
      (SELECT count(*) FROM messages WHERE sender = ?1 AND sent > ?3 - 3600) AS hour,
      (SELECT count(*) FROM messages WHERE (sender = ?1 AND receiver = ?2) OR (sender = ?2 AND receiver = ?1)) AS known,
      (SELECT count(DISTINCT receiver) FROM messages m WHERE sender = ?1 AND sent > ?3 - ${DAY}
        AND NOT EXISTS (SELECT 1 FROM messages x WHERE x.sender = m.receiver AND x.receiver = ?1)) AS fresh`, c.user.id, id, c.now),
  ]);
  if (n.hour >= MAX_HOUR) fail('That is a lot of messages. Try again later.', 429);
  if (!n.known && n.fresh >= MAX_NEW) fail(`You can write to at most ${MAX_NEW} new people a day.`, 429);
  const row = await c.db.one('INSERT INTO messages (sender, receiver, text, sent) VALUES (?, ?, ?, ?) RETURNING id', c.user.id, id, words, c.now);
  return { message: { id: row.id, mine: true, text: words, sent: c.now, unread: false } };
}

// Read, up to the last one that was on the screen
export async function seen(c, id) {
  if (!Number.isInteger(c.body.last)) fail('Unreadable request.');
  await c.db.run('UPDATE messages SET seen = 1 WHERE receiver = ? AND sender = ? AND seen = 0 AND id <= ?', c.user.id, id, c.body.last);
}
