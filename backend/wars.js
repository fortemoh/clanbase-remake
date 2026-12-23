// Wars: challenge, answer, result, and the rating points a result gives.
import { DAY, FIRST_WAR, LADDERS, fail, int, ladder, optional, text } from './lib.js';
import { mustLead, role } from './clans.js';

export const OPEN = "'challenge', 'accepted', 'reported', 'disputed'";
export const WAR = `SELECT w.*, a.name AS n1, a.country AS f1, b.name AS n2, b.country AS f2
  FROM wars w JOIN clans a ON a.id = w.c1 JOIN clans b ON b.id = w.c2`;
const MAX_SENT = 10; // unanswered challenges a clan can have out
const ANSWER_DAYS = 2; // a result counts when the other clan says nothing this long
const NOSHOW_AFTER = 15 * 60;

// The note and dispute text (which can hold a server address) are only for the two clans.
export const forViewer = ({ note, dispute, ...w }, inside) => (inside ? { ...w, note, dispute } : w);

// ---------- rating: Elo on ClanBase's scale, about +-50 between equal clans. A no-show moved a
// flat 10 points on ClanBase.
export const points = (r1, r2, result, noshow) => {
  if (noshow) return result === 1 ? 10 : -10;
  const score = result === 1 ? 1 : result === 2 ? 0 : 0.5;
  return Math.round(100 * (score - 1 / (1 + 10 ** ((r2 - r1) / 400)))) || 0;
};

// Makes a result final. A correction is worked out from the ratings of that moment, and later
// ratings follow by themselves, as standings add up the final wars.
const ratingBefore = async (c, w, clan) => {
  const r = await c.db.one(`SELECT rating + coalesce((SELECT sum(points) FROM results WHERE clan = s.clan_id AND lid = s.lid AND id <> ? AND (? IS NULL OR settled < ?)), 0) AS rating
    FROM standings s WHERE clan_id = ? AND lid = ?`, w.id, w.settled, w.settled, clan, w.lid);
  return r ? r.rating : 1000;
};
export async function settle(c, w, r) {
  const [r1, r2] = await Promise.all([ratingBefore(c, w, w.c1), ratingBefore(c, w, w.c2)]);
  const done = await c.db.run(`UPDATE wars SET state = 'final', a1 = ?, b1 = ?, a2 = ?, b2 = ?, result = ?, noshow = ?, points = ?, settled = coalesce(settled, ?)
    WHERE id = ? AND state = ? AND reported_at IS ?`, r.a1, r.b1, r.a2, r.b2, r.result, r.noshow, points(r1, r2, r.result, r.noshow), c.now, w.id, w.state, w.reported_at);
  if (!done) fail('This war has just changed. Look again.', 409);
}

// rounds: [c1 on map 1, c2 on map 1, c1 on map 2, c2 on map 2], or the clan (1 or 2) that did show up
export function readResult(rounds, showed) {
  if (showed) return { a1: null, b1: null, a2: null, b2: null, result: int(showed, 'The result', 1, 2), noshow: 1 };
  if (!Array.isArray(rounds) || rounds.length !== 4) fail('Fill in the rounds of both maps.');
  const [a1, b1, a2, b2] = rounds.map((n) => int(n, 'The number of rounds', 0, 30));
  if (!(a1 + b1) || !(a2 + b2)) fail('Fill in the rounds of both maps.');
  return { a1, b1, a2, b2, result: Math.sign(a1 + a2 - b1 - b2) === 1 ? 1 : a1 + a2 === b1 + b2 ? 0 : 2, noshow: 0 };
}

// ---------- who is asking
const find = async (c, id) => (await c.db.one(`${WAR} WHERE w.id = ?`, id)) || fail('War not found.', 404);
// The clan (its id) the player leads in this war. Someone who leads both acts for the one whose move it is.
const move = (w) => (w.state === 'challenge' ? w.turn : [w.c1, w.c2].find((k) => k !== (w.state === 'reported' ? w.reported_by : w.cancel_by)));
const leads = async (c, w) => {
  const mine = [];
  for (const clan of [w.c1, w.c2]) if ((await role(c, clan))?.leader) mine.push(clan);
  return mine.includes(move(w)) ? move(w) : mine[0] || null;
};
const side = async (c, w) => (await leads(c, w)) || fail('Only a leader of one of the two clans can do this.', 403);
const must = (ok, message) => { if (!ok) fail(message, 409); };
const changed = (n) => must(n, 'This war has just changed. Look again.');

export async function show(c, id) {
  const w = await find(c, id);
  const [m1, m2] = [await role(c, w.c1), await role(c, w.c2)];
  const inside = !!m1 || !!m2 || c.owner;
  if (!inside && ['challenge', 'declined', 'cancelled'].includes(w.state)) fail('War not found.', 404);
  const out = { war: forViewer(w, inside), ladder: ladder(w.lid), lead: await leads(c, w), owner: c.owner };
  if (['accepted', 'reported', 'disputed'].includes(w.state) && (out.lead || c.owner)) { // so the leaders can reach each other
    out.contacts = await c.db.all('SELECT m.clan_id, u.nick, u.discord_name AS discord FROM members m JOIN users u ON u.id = m.user_id WHERE m.leader = 1 AND m.clan_id IN (?, ?) ORDER BY u.nick', w.c1, w.c2);
  }
  return out;
}

// For the front page: what is about to be played, the last results, and the clans that are back
export async function latest(c) {
  const [next, last, clans] = await Promise.all([
    c.db.all(`${WAR} WHERE w.state = 'accepted' AND w.at > ? ORDER BY w.at LIMIT 10`, c.now - 2 * 3600),
    c.db.all(`${WAR} WHERE w.state = 'final' ORDER BY w.settled DESC, w.id DESC LIMIT 5`),
    c.db.all('SELECT k.id, k.name, k.country FROM clans k WHERE k.removed = 0 AND EXISTS (SELECT 1 FROM members m WHERE m.clan_id = k.id AND m.leader = 1) ORDER BY k.name COLLATE NOCASE'),
  ]);
  return { next: next.map((w) => forViewer(w, false)), last: last.map((w) => forViewer(w, false)), clans, ladders: LADDERS };
}

// ---------- arranging
const readTime = (c, v) => {
  if (!Number.isInteger(v)) fail('Pick a date and time.');
  if (v <= c.now) fail('Pick a time that is still to come.');
  if (v > c.now + 60 * DAY) fail('Pick a time within the next 60 days.');
  return v;
};
const readMap = (L, v) => (L.maps.includes(v) ? v : fail('Pick a map.'));

export async function challenge(c) {
  const b = c.body;
  const L = ladder(b.lid);
  const c1 = int(b.clan, 'The clan', 1, 1e12), c2 = int(b.opponent, 'The opponent', 1, 1e12);
  await mustLead(c, c1);
  if (c1 === c2) fail('Pick another clan.');
  const active = await c.db.all('SELECT s.clan_id FROM standings s JOIN clans k ON k.id = s.clan_id WHERE s.lid = ? AND s.active = 1 AND k.removed = 0 AND s.clan_id IN (?, ?)', b.lid, c1, c2);
  if (!active.some((s) => s.clan_id === c1)) fail(`Join ${L.name} first.`);
  if (!active.some((s) => s.clan_id === c2)) fail('That clan is not playing on this ladder.');
  const at = readTime(c, b.at), size = int(b.size, 'The team size', L.min, L.max), map1 = readMap(L, b.map), note = optional(b.note, 'The note', 300);
  const sent = await c.db.one("SELECT count(*) AS n FROM wars WHERE c1 = ? AND state = 'challenge'", c1);
  if (sent.n >= MAX_SENT) fail(`You have ${MAX_SENT} challenges waiting for an answer. Withdraw one first.`);
  const w = await c.db.one(`INSERT INTO wars (id, lid, c1, c2, at, size, map1, note, state, turn, created)
    SELECT max(?, coalesce(max(id), 0) + 1), ?, ?, ?, ?, ?, ?, ?, 'challenge', ?, ? FROM wars
    HAVING NOT EXISTS (SELECT 1 FROM wars WHERE lid = ? AND state IN ('challenge', 'accepted') AND ((c1 = ? AND c2 = ?) OR (c1 = ? AND c2 = ?))) RETURNING id`,
  FIRST_WAR, b.lid, c1, c2, at, size, map1, note, c2, c.now, b.lid, c1, c2, c2, c1);
  if (!w) fail('You already have a war planned with this clan on this ladder.', 409);
  return { id: w.id };
}

// Accept, or suggest another time. The challenged clan picks the second map either way.
export async function answer(c, id) {
  const w = await find(c, id);
  const mine = await side(c, w);
  must(w.state === 'challenge' && w.turn === mine, 'This challenge is not waiting for your answer.');
  const map2 = w.map2 || readMap(ladder(w.lid), c.body.map);
  if (map2 === w.map1) fail('Pick a different map than the other clan.');
  if (c.body.at != null) {
    changed(await c.db.run("UPDATE wars SET at = ?, map2 = ?, turn = ? WHERE id = ? AND state = 'challenge' AND turn = ?", readTime(c, c.body.at), map2, mine === w.c1 ? w.c2 : w.c1, id, mine));
  } else {
    must(w.at > c.now, 'This time has passed. Suggest another one.');
    changed(await c.db.run("UPDATE wars SET state = 'accepted', map2 = ?, turn = NULL WHERE id = ? AND state = 'challenge' AND turn = ? AND at = ?", map2, id, mine, w.at));
  }
}

// Declines or withdraws a challenge at once. Either clan can call an agreed war off: it's deleted, for both. Once it should have
// started they both have to say so, or a clan could get out of one it lost.
export async function cancel(c, id) {
  const w = await find(c, id);
  const mine = await side(c, w);
  if (w.state === 'challenge') {
    changed(await c.db.run("UPDATE wars SET state = ? WHERE id = ? AND state = 'challenge'", w.turn === mine ? 'declined' : 'cancelled', id));
  } else {
    must(w.state === 'accepted', 'This war can no longer be called off.');
    if (c.now >= w.at && (!w.cancel_by || w.cancel_by === mine)) {
      changed(await c.db.run("UPDATE wars SET cancel_by = ? WHERE id = ? AND state = 'accepted' AND cancel_by IS ?", mine, id, w.cancel_by));
      return;
    }
    changed(await c.db.run("DELETE FROM wars WHERE id = ? AND state = 'accepted'", id));
    return { gone: true };
  }
}

// ---------- results
export async function report(c, id) {
  const w = await find(c, id);
  const mine = await side(c, w);
  must(w.state === 'accepted' || (w.state === 'reported' && w.reported_by === mine), 'This war is not waiting for a result.');
  must(c.now >= w.at, 'This war has not started yet.');
  if (c.body.noshow) must(c.now >= w.at + NOSHOW_AFTER, 'Give them 15 minutes before reporting a no-show.');
  const r = readResult(c.body.rounds, c.body.noshow ? (mine === w.c1 ? 1 : 2) : 0);
  changed(await c.db.run(`UPDATE wars SET state = 'reported', reported_by = ?, reported_at = ?, a1 = ?, b1 = ?, a2 = ?, b2 = ?, result = ?, noshow = ?
    WHERE id = ? AND state = ? AND reported_at IS ?`, mine, c.now, r.a1, r.b1, r.a2, r.b2, r.result, r.noshow, id, w.state, w.reported_at));
}

const mayAnswerResult = async (c, w) => {
  const mine = await side(c, w);
  must(w.state === 'reported' && w.reported_by !== mine, 'There is no result for you to confirm.');
  must(c.body.reported_at === w.reported_at, 'The other clan has just changed the result. Look again.');
};
export async function confirm(c, id) {
  const w = await find(c, id);
  await mayAnswerResult(c, w);
  await settle(c, w, w);
}
export async function dispute(c, id) {
  const w = await find(c, id);
  await mayAnswerResult(c, w);
  changed(await c.db.run("UPDATE wars SET state = 'disputed', dispute = ? WHERE id = ? AND state = 'reported'", text(c.body.text, 'What went wrong', 500), id));
}

// ---------- every hour
export async function tidy(c) {
  await c.db.batch([
    ["UPDATE wars SET state = 'cancelled' WHERE state = 'challenge' AND at < ?", c.now - 2 * DAY],
    ["UPDATE wars SET state = 'cancelled' WHERE state = 'accepted' AND at < ?", c.now - 14 * DAY],
    ['DELETE FROM sessions WHERE expires < ?', c.now],
    ['DELETE FROM invites WHERE expires < ?', c.now],
    // Discord users who never became a player are not kept
    ['DELETE FROM users WHERE ready = 0 AND banned = 0 AND created < ? AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.user_id = users.id AND r.refused = 0)', c.now - 7 * DAY],
  ]);
  // A few at a time: the free plan allows 50 queries per run
  const due = await c.db.all("SELECT * FROM wars WHERE state = 'reported' AND reported_at <= ? ORDER BY reported_at LIMIT 12", c.now - ANSWER_DAYS * DAY);
  for (const w of due) {
    try { await settle(c, w, w); } catch (e) { console.error(w.id, e.message); }
  }
}
