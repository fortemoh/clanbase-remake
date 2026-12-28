// The forums: new threads, and answers in those and in ClanBase's own, whose old posts stay as they are in the archive
// (mockups/data/forum). Everyone can read, everyone with an account can post. A post stays when others answered it:
// empty, and without its author. The posts of someone the admin blocked don't show.
import { DAY, archiveData, fail, lines, text } from './lib.js';

const MAX_TEXT = 4000, MAX_TITLE = 100;
const MAX_HOUR = 20, MAX_THREADS = 5; // posts an hour, and new threads a day

const isOld = (id) => /^00[0-9A-F]{6}$/.test(id);
const threadOf = (c, id) => (isOld(id) ? c.db.one('SELECT * FROM threads WHERE old = ?', id)
  : /^[1-9]\d{0,11}$/.test(id) ? c.db.one('SELECT * FROM threads WHERE id = ? AND old IS NULL', Number(id)) : null);

// ?game=aa: the threads someone posted in here, the last answered first
export async function list(c) {
  return { threads: await c.db.all(`SELECT coalesce(t.old, t.id) AS id, t.title, x.n - (o.id IS NOT NULL AND a.id IS NOT NULL) AS replies, a.nick AS starter, coalesce(o.sent, f.sent) AS first, l.sent AS last, b.nick AS by
    FROM (SELECT p.thread, count(*) AS n, min(p.id) AS first, max(p.id) AS last FROM posts p JOIN users u ON u.id = p.user_id AND u.banned = 0 GROUP BY p.thread) x
    JOIN threads t ON t.id = x.thread AND t.game = ?
    JOIN posts f ON f.id = x.first
    JOIN posts l ON l.id = x.last JOIN users b ON b.id = l.user_id
    LEFT JOIN posts o ON o.thread = t.id AND o.parent IS NULL LEFT JOIN users a ON a.id = o.user_id AND a.banned = 0
    ORDER BY x.last DESC LIMIT 1000`, c.url.searchParams.get('game') === 'sh' ? 'sh' : 'aa') };
}

// ?id=5, or an old thread's: what was posted in it here
export async function show(c) {
  const id = c.url.searchParams.get('id') || '';
  const t = await threadOf(c, id);
  if (!t) return isOld(id) ? { posts: [] } : fail('Thread not found.', 404);
  const posts = await c.db.all(`SELECT p.id, p.parent, p.sent, CASE WHEN u.id THEN p.edited END AS edited, CASE WHEN u.id THEN p.text ELSE '' END AS text, u.id AS user, u.nick, u.country,
    (SELECT player_id FROM claims WHERE user_id = u.id ORDER BY created, player_id LIMIT 1) AS player
    FROM posts p LEFT JOIN users u ON u.id = p.user_id AND u.banned = 0 WHERE p.thread = ? ORDER BY p.id`, t.id);
  if (!t.old && !posts.some((p) => p.user)) fail('Thread not found.', 404);
  return { game: t.game, title: t.title, posts };
}

const enough = async (c, fresh) => {
  const n = await c.db.one(`SELECT count(*) AS hour, (SELECT count(*) FROM posts WHERE user_id = ?1 AND parent IS NULL AND sent > ?2 - ${DAY}) AS threads FROM posts WHERE user_id = ?1 AND sent > ?2 - 3600`, c.user.id, c.now);
  if (n.hour >= MAX_HOUR) fail('That is a lot of posts. Try again later.', 429);
  if (fresh && n.threads >= MAX_THREADS) fail(`You can start at most ${MAX_THREADS} threads a day.`, 429);
};
const words = (c) => lines(c.body.text, 'The post', MAX_TEXT);
const heading = (c) => text(c.body.title, 'The title', MAX_TITLE);

export async function create(c) {
  const game = ['aa', 'sh'].includes(c.body.game) ? c.body.game : fail('Unknown forum.');
  const title = heading(c), said = words(c);
  await enough(c, true);
  const [t] = await c.db.batch([
    ['INSERT INTO threads (game, title) VALUES (?, ?) RETURNING id', game, title],
    ['INSERT INTO posts (thread, user_id, text, sent) VALUES ((SELECT max(id) FROM threads), ?, ?, ?)', c.user.id, said, c.now],
  ]);
  return { id: t.results[0].id };
}

// `parent` is the post it answers: its id, or -n for the nth one of an old thread
export async function reply(c) {
  const id = String(c.body.id || ''), { parent } = c.body, said = words(c);
  if (!Number.isInteger(parent) || !parent) fail('Unreadable request.');
  const t = await threadOf(c, id), T = isOld(id) ? await archiveData(c, `forum/${id}.json`) : null;
  if (!t && !T) fail('Thread not found.', 404);
  const there = parent < 0 ? T && T.posts[-parent - 1] : t && await c.db.one('SELECT p.user_id FROM posts p JOIN users u ON u.id = p.user_id AND u.banned = 0 WHERE p.id = ? AND p.thread = ?', parent, t.id);
  if (!there) fail('The post you answer is gone.', 404);
  await enough(c);
  const [, player] = parent < 0 ? there : []; // [nick, player id, ...]
  const whose = player ? (await c.db.one('SELECT user_id FROM claims WHERE player_id = ?', player))?.user_id : there.user_id;
  const add = 'INSERT INTO posts (thread, parent, user_id, text, sent) SELECT id, ?, ?, ?, ? FROM threads WHERE';
  const out = await c.db.batch([
    ...(T && !t ? [['INSERT OR IGNORE INTO threads (old, game, title) VALUES (?, ?, ?)', id, T.game, T.title || '']] : []),
    [`${add} ${T ? 'old' : 'id'} = ? RETURNING id`, parent, c.user.id, said, c.now, T ? id : t.id],
  ]);
  const row = out[T && !t ? 1 : 0].results[0];
  if (!row) fail('Thread not found.', 404);
  if (whose && whose !== c.user.id) await c.db.run('INSERT OR IGNORE INTO unread (post, user_id) VALUES (?, ?)', row.id, whose);
  return { id: row.id };
}

// The answers to you that you haven't seen, the last one first
export const UNREAD = 'FROM unread x JOIN posts p ON p.id = x.post JOIN users u ON u.id = p.user_id AND u.banned = 0';
export async function answers(c) {
  return { answers: await c.db.all(`SELECT p.id, coalesce(t.old, t.id) AS thread, t.title, u.nick AS by, p.sent ${UNREAD} JOIN threads t ON t.id = p.thread WHERE x.user_id = ? ORDER BY p.id DESC LIMIT 200`, c.user.id) };
}
export async function seen(c) {
  const { posts } = c.body;
  if (!Array.isArray(posts) || !posts.every(Number.isInteger)) fail('Unreadable request.');
  await c.db.run('DELETE FROM unread WHERE user_id = ? AND post IN (SELECT value FROM json_each(?))', c.user.id, JSON.stringify(posts));
}

export async function edit(c, id) {
  const p = (await c.db.one('SELECT thread, parent, text FROM posts WHERE id = ? AND user_id = ?', id, c.user.id)) || fail('This isn’t your post.', 403);
  const said = words(c), title = p.parent == null ? heading(c) : null;
  if (said !== p.text) await c.db.run('UPDATE posts SET text = ?, edited = ? WHERE id = ?', said, c.now, id);
  if (title) await c.db.run('UPDATE threads SET title = ? WHERE id = ?', title, p.thread);
}

// Empties posts, then removes the empty ones nobody answered and the threads that leaves without any
export async function wipe(c, where, ...args) {
  await c.db.run(`UPDATE posts SET user_id = NULL, text = '', edited = NULL WHERE ${where}`, ...args);
  await c.db.run('DELETE FROM unread WHERE post IN (SELECT id FROM posts WHERE user_id IS NULL)');
  while (await c.db.run('DELETE FROM posts WHERE user_id IS NULL AND NOT EXISTS (SELECT 1 FROM posts x WHERE x.parent = posts.id)'));
  await c.db.run('DELETE FROM threads WHERE NOT EXISTS (SELECT 1 FROM posts WHERE thread = threads.id)');
}

// Your own post, or for the admin anyone's: with the first one goes the whole thread
export async function remove(c, id) {
  const p = (await c.db.one('SELECT thread, parent, user_id FROM posts WHERE id = ?', id)) || fail('This post is gone.', 404);
  if (!c.owner && p.user_id !== c.user.id) fail('This isn’t your post.', 403);
  if (c.owner && p.parent == null) await c.db.run('DELETE FROM threads WHERE id = ?', p.thread);
  else await wipe(c, 'id = ?', id);
}
