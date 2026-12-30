// Allied Assault mix lobbies (Objective Default & Objective Realism):
// Frontspawn-style slots, captains picking maps, random shuffle, player-only server details,
// mutual score confirmation, mutual cancel, room chat, Mix ELO, and optional Clan-takes-a-Team
// (Clan vs Mix and Clan vs Clan feeding the real ladders).
import { DAY, FIRST_WAR, LADDERS, fail, int, lines, optional, text } from './lib.js';
import { leaveSearch as leaveQueueSearch, voiceInfo } from './queue.js';

export const MIX_CLAN = 9999999; // virtual opponent in `wars` for Clan vs Mix matches (clans.removed = 4)
const K_MIX = 40;       // individual Mix ELO (+-20 equal, max +-40)
const K_CLAN_MIX = 50;  // Clan vs Mix ladder weight (+-25 equal, half a formal clan war)
const K_CLAN_WAR = 100; // Clan vs Clan ladder weight (+-50 equal, same as wars.js)
export const PARTY_ELO_STEP = 50; // effective ELO handicap per extra premade party member (+50 duo, +100 trio, +150 4-stack, +200 5-stack)
export const eloDelta = (r1, r2, result, k) => {
  const s = result === 1 ? 1 : result === 2 ? 0 : 0.5;
  return Math.round(k * (s - 1 / (1 + 10 ** ((r2 - r1) / 400)))) || 0;
};
export const MODES = {
  default: 'Objective Default',
  realism: 'Objective Realism',
};
export const MIX_LADDERS = {
  default: { id: 'mix-default', mode: 'default', name: 'Objective Default Mix' },
  realism: { id: 'mix-realism', mode: 'realism', name: 'Objective Realism Mix' },
};
export const STANDARD_MAPS = ['V2 Rocket Facility', 'The Bridge', 'The Hunt', 'VSUK Abbey', 'Harbor', 'St. Renan', 'Church Final'];
export const MORE_MAPS = [];
const ALL_MAPS = new Set([...STANDARD_MAPS, ...MORE_MAPS]);
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 20;
const MAX_MSGS = 100;
const MAX_CHAT_MIN = 30;
const MAX_CREATE_HOUR = 6;
const NUDGE_COOLDOWN = 10;
const OPEN_TTL = 4 * 3600;
const STARTED_TTL = DAY;
const DONE_TTL = 30 * DAY;
const AWAY_AFTER = 35;  // seconds without a heartbeat before marked away
const SEEN_STEP = 15;   // throttle presence writes to at most once every 15s per player
const isHere = (seen, now) => !!(seen && now - seen <= AWAY_AFTER);

const sideLimit = (size) => (size ? size / 2 : MAX_PLAYERS / 2);
const maxPlayers = (size) => (size || MAX_PLAYERS);
export const ladderFor = (mode, teamSize) => {
  if (teamSize < 2 || teamSize > 12) return null;
  if (teamSize <= 3) return mode === 'realism' ? 898 : 588;
  return mode === 'realism' ? 595 : 560;
};
const laddersForMode = (mode) => (mode === 'realism' ? [595, 898] : [560, 588]);
const validLids = (mode, size) => (size === 2 ? [] : size ? [ladderFor(mode, size / 2)].filter(Boolean) : laddersForMode(mode));

const readCode = (raw) => {
  const code = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9]{4,12}$/.test(code) ? code : fail('Mix not found.', 404);
};
const readMode = (v) => (Object.hasOwn(MODES, v) ? v : fail('Pick Objective Default or Objective Realism.'));
const readSize = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || (n !== 0 && (n < 2 || n > MAX_PLAYERS || n % 2))) fail('Pick a valid match size.');
  return n;
};
const readSide = (v) => (v === 'a' || v === 'b' ? v : fail('Pick Team A or Team B.'));
const readMap = (v) => {
  const s = v == null ? '' : String(v).trim();
  if (!ALL_MAPS.has(s)) fail('Pick a map.');
  return s;
};
const readServerAddr = (v) => {
  const s = optional(v, 'The server address', 80);
  if (!s) return null;
  if (/\s/.test(s) || !/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(s)) fail('Enter a server address like 1.2.3.4:12203.');
  return s;
};
const newCode = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
};

const find = async (c, rawCode) => (await c.db.one('SELECT * FROM mixes WHERE code = ?', readCode(rawCode))) || fail('Mix not found.', 404);
const mustOpen = (m) => {
  if (m.status === 'started' || m.status === 'done') fail('This mix has already started.', 409);
  if (m.status !== 'open') fail('This mix is closed.', 409);
};
const mustHost = (c, m) => {
  if (m.host_id !== c.user.id) fail('Only the host can do this.', 403);
};

const loadMembers = (c, code) => c.db.all(`SELECT m.user_id AS id, m.side, m.ready, m.joined, m.team_since, m.seen, m.party_size,
    u.nick, u.country, (SELECT player_id FROM claims WHERE user_id = u.id ORDER BY created, player_id LIMIT 1) AS player
  FROM mix_members m JOIN users u ON u.id = m.user_id
  WHERE m.mix_code = ? AND u.banned = 0 ORDER BY m.team_since, m.user_id`, code);

const captainOf = (members, side) => members.find((m) => m.side === side) || null;
const leadersOf = (mix, members) => new Set([mix.host_id, captainOf(members, 'a')?.id, captainOf(members, 'b')?.id].filter(Boolean));
const eventStmt = (code, msg, now) => ['INSERT INTO mix_messages (mix_code, user_id, text, sent) VALUES (?, NULL, ?, ?)', code, msg, now];
const bumpStmt = (code, now) => ['UPDATE mixes SET rev = rev + 1, updated = ? WHERE code = ?', now, code];
const fmtDelta = (d) => `${d >= 0 ? '+' : '−'}${Math.abs(d)}`;

// ---------- clan & rating helpers
const isClanMember = async (c, clanId, userId) => !!(await c.db.one('SELECT 1 FROM members WHERE clan_id = ? AND user_id = ?', clanId, userId));
const isClanLeader = async (c, clanId, userId) => !!(await c.db.one('SELECT 1 FROM members WHERE clan_id = ? AND user_id = ? AND leader = 1', clanId, userId));
const clanNameOf = async (c, clanId) => (await c.db.one('SELECT name FROM clans WHERE id = ?', clanId))?.name || 'that clan';

async function clanMembersSet(c, clanId, userIds) {
  if (!clanId || !userIds.length) return new Set();
  const rows = await c.db.all(`SELECT user_id FROM members WHERE clan_id = ? AND user_id IN (${userIds.map(() => '?')})`, clanId, ...userIds);
  return new Set(rows.map((r) => r.user_id));
}

async function activeLidsForClan(c, clanId, lids) {
  if (!clanId || !lids.length) return [];
  const rows = await c.db.all(`SELECT lid FROM standings WHERE clan_id = ? AND active = 1 AND lid IN (${lids.map(() => '?')})`, clanId, ...lids);
  return rows.map((r) => r.lid);
}

async function clanRating(c, clanId, lid) {
  if (!clanId || !lid) return 1000;
  const r = await c.db.one(`SELECT s.rating + coalesce((SELECT sum(points) FROM results WHERE clan = s.clan_id AND lid = s.lid), 0) AS rating
    FROM standings s WHERE s.clan_id = ? AND s.lid = ?`, clanId, lid);
  return r ? r.rating : 1000;
}

async function loadClanInfo(c, clanId, mode, size, teamSize) {
  if (!clanId) return null;
  const k = await c.db.one('SELECT id, name, country FROM clans WHERE id = ?', clanId);
  if (!k) return null;
  const exactLid = ladderFor(mode, teamSize || (size ? size / 2 : 0));
  let lid = exactLid;
  if (!lid) {
    const modeLids = laddersForMode(mode);
    const active = await activeLidsForClan(c, clanId, modeLids);
    lid = modeLids.find((l) => active.includes(l)) || modeLids[0];
  }
  const rating = await clanRating(c, clanId, lid);
  return { id: k.id, name: k.name, country: k.country, rating, lid };
}

async function loadRatings(c, userIds, mode) {
  const map = new Map();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return map;
  const rows = await c.db.all(`SELECT user_id, rating, w, l, d FROM mix_ratings WHERE mode = ? AND user_id IN (${ids.map(() => '?')})`, mode, ...ids);
  for (const r of rows) map.set(r.user_id, r);
  return map;
}

const avgMixRating = (list, ratings) => (list.length
  ? Math.round(list.reduce((sum, m) => sum + (ratings.get(m.id)?.rating ?? 1000), 0) / list.length)
  : null);
const avgEffRating = (list, ratings) => (list.length
  ? Math.round(list.reduce((sum, m) => sum + (ratings.get(m.id)?.rating ?? 1000) + Math.max(0, (m.party_size || 1) - 1) * PARTY_ELO_STEP, 0) / list.length)
  : null);

async function clearEmptyClanStmts(c, mix, side, remaining) {
  if (mix.status !== 'open' || (side !== 'a' && side !== 'b')) return [];
  const cid = side === 'a' ? mix.clan_a : mix.clan_b;
  if (!cid || remaining.some((m) => m.side === side)) return [];
  const col = side === 'a' ? 'clan_a' : 'clan_b';
  const name = await clanNameOf(c, cid);
  return [
    [`UPDATE mixes SET ${col} = NULL WHERE code = ?`, mix.code],
    eventStmt(mix.code, `${name} left Team ${side.toUpperCase()} (now Mix).`, c.now),
  ];
}

// Leaves every other open mix this user is currently in (passing host or deleting if empty).
export async function leaveOtherOpen(c, userId, keepCode = null) {
  const others = await c.db.all(`SELECT x.code, x.host_id, x.status, x.clan_a, x.clan_b FROM mix_members m JOIN mixes x ON x.code = m.mix_code
    WHERE m.user_id = ? AND x.status = 'open' AND (? IS NULL OR x.code <> ?)`, userId, keepCode, keepCode);
  for (const o of others) await dropFromMix(c, o, userId);
}

async function dropFromMix(c, mix, userId) {
  const leaving = await c.db.one('SELECT side FROM mix_members WHERE mix_code = ? AND user_id = ?', mix.code, userId);
  await c.db.run('DELETE FROM mix_members WHERE mix_code = ? AND user_id = ?', mix.code, userId);
  const rest = await c.db.all(`SELECT m.user_id AS id, m.side FROM mix_members m JOIN users u ON u.id = m.user_id
    WHERE m.mix_code = ? AND u.banned = 0 ORDER BY m.joined, m.user_id`, mix.code);
  if (!rest.length && mix.status === 'open') {
    await c.db.run('DELETE FROM mixes WHERE code = ?', mix.code);
    return true;
  }
  const stmts = await clearEmptyClanStmts(c, mix, leaving?.side, rest);
  if (mix.host_id === userId) {
    const nextHost = rest[0]?.id || null;
    stmts.push(['UPDATE mixes SET host_id = ?, rev = rev + 1, updated = ? WHERE code = ?', nextHost, c.now, mix.code]);
  } else {
    stmts.push(['UPDATE mixes SET rev = rev + 1, updated = ? WHERE code = ?', c.now, mix.code]);
  }
  await c.db.batch(stmts);
  return false;
}

// Called when an account is deleted or banned so open mixes never end up orphaned.
export async function cleanupUser(c, userId, deleted = false) {
  const open = await c.db.all(`SELECT x.code, x.host_id, x.status, x.clan_a, x.clan_b FROM mix_members m JOIN mixes x ON x.code = m.mix_code
    WHERE m.user_id = ? AND x.status = 'open'`, userId);
  for (const o of open) await dropFromMix(c, o, userId);
  if (deleted) {
    await c.db.batch([
      ['UPDATE mixes SET host_id = NULL WHERE host_id = ?', userId],
      ['DELETE FROM mix_members WHERE user_id = ?', userId],
      ['DELETE FROM mix_bans WHERE user_id = ?', userId],
      ['UPDATE mix_messages SET user_id = NULL WHERE user_id = ?', userId],
    ]);
  }
}

async function serialize(c, mix) {
  const meId = c.user?.id || null;
  const [members, msgs, bans, extraNicks, rawClans] = await Promise.all([
    loadMembers(c, mix.code),
    c.db.all(`SELECT m.id, m.user_id AS user, u.nick, m.text, m.sent
      FROM mix_messages m LEFT JOIN users u ON u.id = m.user_id AND u.banned = 0
      WHERE m.mix_code = ? ORDER BY m.id DESC LIMIT ${MAX_MSGS}`, mix.code),
    c.db.all('SELECT b.user_id AS id, u.nick FROM mix_bans b JOIN users u ON u.id = b.user_id WHERE b.mix_code = ? ORDER BY u.nick COLLATE NOCASE', mix.code),
    c.db.all('SELECT id, nick FROM users WHERE id IN (?, ?, ?, ?)', mix.host_id || 0, mix.score_by || 0, mix.score_confirmed_by || 0, mix.cancel_by || 0),
    meId ? c.db.all(`SELECT k.id, k.name, k.country, m.leader,
        (SELECT group_concat(lid) FROM standings s WHERE s.clan_id = k.id AND s.active = 1) AS lids
      FROM members m JOIN clans k ON k.id = m.clan_id
      WHERE m.user_id = ? AND k.removed = 0 ORDER BY k.name COLLATE NOCASE`, meId) : [],
  ]);

  const aMembers = members.filter((m) => m.side === 'a');
  const bMembers = members.filter((m) => m.side === 'b');
  const teamSize = mix.status === 'open' ? (mix.size ? mix.size / 2 : 0) : aMembers.length;

  const [ratings, clanA, clanB] = await Promise.all([
    loadRatings(c, members.map((m) => m.id), mix.mode),
    loadClanInfo(c, mix.clan_a, mix.mode, mix.size, teamSize),
    loadClanInfo(c, mix.clan_b, mix.mode, mix.size, teamSize),
  ]);

  const myClans = rawClans.map((k) => ({
    id: k.id, name: k.name, country: k.country, leader: !!k.leader,
    lids: k.lids ? k.lids.split(',').map(Number) : [],
  }));

  // Which of the viewer's led clans can claim Team A or Team B right now (zero guesswork in the UI)
  const claimable = { a: [], b: [] };
  const mine = members.find((m) => m.id === meId) || null;
  const banned = !!meId && bans.some((b) => b.id === meId);
  if (mix.status === 'open' && mix.size !== 2 && meId && !banned) {
    const needLids = validLids(mix.mode, mix.size);
    const led = myClans.filter((k) => k.leader && needLids.some((l) => k.lids.includes(l)));
    if (led.length) {
      const memberIds = members.map((m) => m.id);
      const pairs = memberIds.length
        ? await c.db.all(`SELECT clan_id, user_id FROM members WHERE clan_id IN (${led.map(() => '?')}) AND user_id IN (${memberIds.map(() => '?')})`, ...led.map((k) => k.id), ...memberIds)
        : [];
      const inClan = new Map();
      for (const p of pairs) {
        if (!inClan.has(p.clan_id)) inClan.set(p.clan_id, new Set());
        inClan.get(p.clan_id).add(p.user_id);
      }
      for (const [side, sideList, curClan, otherClan] of [['a', aMembers, mix.clan_a, mix.clan_b], ['b', bMembers, mix.clan_b, mix.clan_a]]) {
        if (curClan) continue;
        // A player already in the mix can only claim their own side; an outsider can only claim an empty side.
        if (mine && mine.side !== side) continue;
        if (!mine && (sideList.length > 0 || members.length >= maxPlayers(mix.size))) continue;
        for (const k of led) {
          if (k.id === otherClan) continue;
          const set = inClan.get(k.id);
          if (sideList.every((m) => set?.has(m.id))) claimable[side].push(k.id);
        }
      }
    }
  }

  const nickMap = new Map([...members.map((m) => [m.id, m.nick]), ...extraNicks.map((u) => [u.id, u.nick])]);
  const isHost = !!meId && mix.host_id === meId;
  const capA = captainOf(members, 'a'), capB = captainOf(members, 'b');
  const canSeeServer = (!!mine || c.warAdmin) && mix.status !== 'open';
  const exactLid = ladderFor(mix.mode, teamSize);

  return {
    code: mix.code,
    name: mix.name,
    mode: mix.mode,
    mode_label: MODES[mix.mode] || mix.mode,
    size: mix.size,
    max_players: maxPlayers(mix.size),
    state: mix.status,
    host_id: mix.host_id,
    host_nick: nickMap.get(mix.host_id) || 'Host',
    map_a: mix.map_a,
    map_b: mix.map_b,
    map_c: mix.map_c || null,
    clan_a: clanA,
    clan_b: clanB,
    war_id: mix.war_id || null,
    points_a: mix.points_a ?? null,
    points_b: mix.points_b ?? null,
    source: mix.source || null,
    side_a: mix.side_a || null,
    voice_room: mix.voice_room || null,
    voice: canSeeServer && mix.voice_room ? voiceInfo(c.env, mix.voice_room, mix.side_a) : null,
    can_set_server: mix.status === 'started' && (isHost || (mix.source === 'queue' && !!mine)),
    ladder: exactLid ? { id: exactLid, name: LADDERS[exactLid].name } : null,
    team_ratings: {
      a: clanA ? clanA.rating : avgMixRating(aMembers, ratings),
      b: clanB ? clanB.rating : avgMixRating(bMembers, ratings),
    },
    started_at: mix.started_at,
    rev: mix.rev,
    created: mix.created,
    updated: mix.updated,
    nudge: mix.nudge_at ? { at: mix.nudge_at, by: mix.nudge_by || 'Host' } : null,
    captains: { a: capA?.id || null, b: capB?.id || null },
    members: members.map((m) => ({
      id: m.id, nick: m.nick, country: m.country, player: m.player || `user:${m.id}`,
      side: m.side, ready: !!m.ready, joined: m.joined,
      here: isHere(m.seen, c.now),
      party_size: m.party_size || 1,
      rating: ratings.get(m.id)?.rating ?? 1000,
    })),
    present: members.filter((m) => isHere(m.seen, c.now)).map((m) => m.id).sort((a, b) => a - b).join(','),
    my_clans: myClans,
    claimable,
    bans: isHost || c.warAdmin ? bans : [],
    banned,
    me: meId,
    my_side: mine?.side || null,
    is_member: !!mine,
    is_host: isHost,
    is_owner: c.owner,
    is_war_admin: c.warAdmin,
    server: canSeeServer ? { addr: mix.server_addr || '', pass: mix.server_pass || '' } : null,
    score: mix.score_a != null ? {
      a: mix.score_a, b: mix.score_b, side: mix.score_side,
      by: mix.score_by, by_nick: nickMap.get(mix.score_by) || 'Player',
      confirmed: !!mix.score_confirmed_by,
      confirmed_by: mix.score_confirmed_by,
      confirmed_nick: mix.score_confirmed_by ? (nickMap.get(mix.score_confirmed_by) || 'Player') : null,
    } : null,
    cancel: mix.cancel_by ? {
      by: mix.cancel_by, by_nick: nickMap.get(mix.cancel_by) || 'Player', side: mix.cancel_side,
    } : null,
    messages: msgs.reverse().map((m) => ({ id: m.id, user: m.user, nick: m.nick || null, text: m.text, sent: m.sent, event: m.user == null })),
    maps: { standard: STANDARD_MAPS, more: MORE_MAPS },
    modes: MODES,
  };
}

// ---------- list, ladder & show
export async function list(c) {
  const rankQuery = `SELECT r.user_id AS id, r.rating, r.w, r.l, r.d, r.streak, u.nick, u.country,
      (SELECT player_id FROM claims WHERE user_id = u.id ORDER BY created, player_id LIMIT 1) AS player
    FROM mix_ratings r JOIN users u ON u.id = r.user_id
    WHERE r.mode = ? AND u.banned = 0 AND (r.w + r.l + r.d) > 0
    ORDER BY r.rating DESC, r.w DESC, r.l ASC, u.nick COLLATE NOCASE LIMIT 50`;
  const [rows, recent, rankDef, rankReal] = await Promise.all([
    c.db.all(`SELECT x.code, x.name, x.mode, x.size, x.status, x.host_id, x.map_a, x.map_b, x.map_c, x.source, x.side_a, x.started_at, x.updated, u.nick AS host_nick,
        x.clan_a, ca.name AS clan_a_name, ca.country AS clan_a_country,
        x.clan_b, cb.name AS clan_b_name, cb.country AS clan_b_country
      FROM mixes x LEFT JOIN users u ON u.id = x.host_id
        LEFT JOIN clans ca ON ca.id = x.clan_a LEFT JOIN clans cb ON cb.id = x.clan_b
      WHERE (x.status = 'open' AND x.updated >= ?) OR (x.status = 'started' AND x.updated >= ?)
      ORDER BY x.status = 'open' DESC, x.updated DESC LIMIT 50`, c.now - OPEN_TTL, c.now - STARTED_TTL),
    c.db.all(`SELECT x.code, x.name, x.mode, x.size, x.map_a, x.map_b, x.map_c, x.source, x.side_a, x.score_a, x.score_b, x.started_at, x.updated,
        x.war_id, x.points_a, x.points_b,
        x.clan_a, ca.name AS clan_a_name, ca.country AS clan_a_country,
        x.clan_b, cb.name AS clan_b_name, cb.country AS clan_b_country
      FROM mixes x LEFT JOIN clans ca ON ca.id = x.clan_a LEFT JOIN clans cb ON cb.id = x.clan_b
      WHERE x.status = 'done' AND x.updated >= ? ORDER BY x.updated DESC LIMIT 15`, c.now - DONE_TTL),
    c.db.all(rankQuery, 'default'),
    c.db.all(rankQuery, 'realism'),
  ]);
  const codes = [...rows, ...recent].map((r) => r.code);
  const allMembers = codes.length ? await c.db.all(`SELECT m.mix_code, m.user_id AS id, m.side, u.nick, u.country
    FROM mix_members m JOIN users u ON u.id = m.user_id
    WHERE m.mix_code IN (${codes.map(() => '?')}) AND u.banned = 0 ORDER BY m.team_since, m.user_id`, ...codes) : [];
  const byCode = new Map();
  for (const m of allMembers) {
    if (!byCode.has(m.mix_code)) byCode.set(m.mix_code, []);
    byCode.get(m.mix_code).push({ id: m.id, nick: m.nick, country: m.country, side: m.side });
  }
  const pack = ({ clan_a_name, clan_a_country, clan_b_name, clan_b_country, ...r }) => {
    const members = byCode.get(r.code) || [];
    return {
      ...r,
      clan_a: r.clan_a ? { id: r.clan_a, name: clan_a_name, country: clan_a_country } : null,
      clan_b: r.clan_b ? { id: r.clan_b, name: clan_b_name, country: clan_b_country } : null,
      mode_label: MODES[r.mode] || r.mode,
      max_players: maxPlayers(r.size),
      players: members.length,
      members,
    };
  };
  const packRank = (list) => list.map((r) => ({ ...r, player: r.player || `user:${r.id}` }));
  const open = rows.filter((r) => r.status === 'open').map(pack).sort((a, b) => b.players - a.players || b.updated - a.updated);
  const live = rows.filter((r) => r.status === 'started').map(pack);
  return {
    open,
    live,
    recent: recent.map(pack),
    rankings: { default: packRank(rankDef), realism: packRank(rankReal) },
    modes: MODES,
  };
}

export async function ladder(c, rawMode) {
  const mode = String(rawMode || '').toLowerCase();
  if (!Object.hasOwn(MIX_LADDERS, mode)) fail('Ladder not found.', 404);
  const [players, matches, totalRow] = await Promise.all([
    c.db.all(`SELECT r.user_id AS id, r.rating, r.w, r.l, r.d, r.streak, u.nick, u.country,
        (SELECT player_id FROM claims WHERE user_id = u.id ORDER BY created, player_id LIMIT 1) AS player
      FROM mix_ratings r JOIN users u ON u.id = r.user_id
      WHERE r.mode = ? AND u.banned = 0 AND (r.w + r.l + r.d) > 0
      ORDER BY r.rating DESC, r.w DESC, r.l ASC, u.nick COLLATE NOCASE LIMIT 1000`, mode),
    c.db.all(`SELECT x.code, x.name, x.mode, x.size, x.source, x.map_a, x.map_b, x.map_c, x.side_a, x.score_a, x.score_b,
        x.points_a, x.points_b, x.war_id, x.started_at, x.updated,
        x.clan_a, ca.name AS clan_a_name, ca.country AS clan_a_country,
        x.clan_b, cb.name AS clan_b_name, cb.country AS clan_b_country
      FROM mixes x LEFT JOIN clans ca ON ca.id = x.clan_a LEFT JOIN clans cb ON cb.id = x.clan_b
      WHERE x.status = 'done' AND x.mode = ? AND x.points_a IS NOT NULL AND NOT (x.clan_a IS NOT NULL AND x.clan_b IS NOT NULL)
      ORDER BY x.updated DESC LIMIT 200`, mode),
    c.db.one(`SELECT count(*) AS n FROM mixes
      WHERE status = 'done' AND mode = ? AND points_a IS NOT NULL AND NOT (clan_a IS NOT NULL AND clan_b IS NOT NULL)`, mode),
  ]);
  const codes = matches.map((m) => m.code);
  const mems = codes.length ? await c.db.all(`SELECT m.mix_code, m.user_id AS id, m.side, u.nick, u.country,
      (SELECT player_id FROM claims WHERE user_id = u.id ORDER BY created, player_id LIMIT 1) AS player
    FROM mix_members m JOIN users u ON u.id = m.user_id
    WHERE m.mix_code IN (${codes.map(() => '?')}) AND u.banned = 0
    ORDER BY m.team_since, m.user_id`, ...codes) : [];
  const byCode = new Map();
  for (const m of mems) {
    if (!byCode.has(m.mix_code)) byCode.set(m.mix_code, []);
    byCode.get(m.mix_code).push({ id: m.id, nick: m.nick, country: m.country, side: m.side, player: m.player || `user:${m.id}` });
  }
  return {
    mode,
    ladder: { ...MIX_LADDERS[mode], mode_label: MODES[mode], maps: STANDARD_MAPS },
    players: players.map((p) => ({ ...p, player: p.player || `user:${p.id}`, played: p.w + p.l + p.d })),
    matches: matches.map(({ clan_a_name, clan_a_country, clan_b_name, clan_b_country, ...m }) => {
      const roster = byCode.get(m.code) || [];
      return {
        ...m,
        clan_a: m.clan_a ? { id: m.clan_a, name: clan_a_name, country: clan_a_country } : null,
        clan_b: m.clan_b ? { id: m.clan_b, name: clan_b_name, country: clan_b_country } : null,
        team_a: roster.filter((r) => r.side === 'a'),
        team_b: roster.filter((r) => r.side === 'b'),
      };
    }),
    totals: { players: players.length, matches: totalRow?.n || 0 },
  };
}

export async function show(c, rawCode) {
  const code = readCode(rawCode);
  const v = c.url.searchParams.get('v');
  const p = c.url.searchParams.get('p');
  const bg = c.url.searchParams.get('bg') === '1';
  const [mix, seenRows] = await Promise.all([
    c.db.one('SELECT * FROM mixes WHERE code = ?', code),
    c.db.all('SELECT m.user_id, m.seen FROM mix_members m JOIN users u ON u.id = m.user_id WHERE m.mix_code = ? AND u.banned = 0', code),
  ]);
  if (!mix) fail('Mix not found.', 404);
  if (mix.status === 'open' || mix.status === 'started') {
    if (c.user && !bg) {
      const mine = seenRows.find((r) => r.user_id === c.user.id);
      if (mine && (!mine.seen || c.now - mine.seen >= SEEN_STEP)) {
        await c.db.run('UPDATE mix_members SET seen = ? WHERE mix_code = ? AND user_id = ?', c.now, mix.code, c.user.id);
        mine.seen = c.now;
      }
    }
    const nowHere = seenRows.filter((r) => isHere(r.seen, c.now)).map((r) => r.user_id).sort((a, b) => a - b).join(',');
    if (v && Number(v) === mix.rev && (p == null || p === nowHere)) return { unchanged: true, rev: mix.rev };
  } else if (v && Number(v) === mix.rev) {
    return { unchanged: true, rev: mix.rev };
  }
  return serialize(c, mix);
}

export async function away(c, rawCode) {
  const code = readCode(rawCode);
  await c.db.run('UPDATE mix_members SET seen = 0 WHERE mix_code = ? AND user_id = ? AND coalesce(seen, 0) > 0', code, c.user.id);
  return { ok: true };
}

// ---------- create & lobby actions
export async function create(c) {
  const mode = readMode(c.body.mode || 'default');
  const size = readSize(c.body.size ?? 8);
  let clanId = null, clanName = null;
  if (c.body.clan != null && c.body.clan !== '') {
    clanId = int(c.body.clan, 'The clan', 1, 1e12);
    if (size === 2) fail('1v1 mixes are not ranked for clans.');
    const k = await c.db.one(`SELECT k.id, k.name FROM members m JOIN clans k ON k.id = m.clan_id
      WHERE m.clan_id = ? AND m.user_id = ? AND m.leader = 1 AND k.removed = 0`, clanId, c.user.id);
    if (!k) fail('Only a leader of this clan can create a clan mix.', 403);
    const need = validLids(mode, size);
    const active = await activeLidsForClan(c, clanId, need);
    if (!active.length) {
      const label = need.length === 1 ? LADDERS[need[0]].name : `an ${MODES[mode]} ladder`;
      fail(`Join ${label} on ${k.name}’s page first.`);
    }
    clanName = k.name;
  }
  const name = optional(c.body.name, 'The mix name', 60) || (clanName ? `${clanName} mix` : `${c.user.nick}’s mix`).slice(0, 60);
  if (!c.owner) {
    const recent = await c.db.one('SELECT count(*) AS n FROM mixes WHERE host_id = ? AND created > ?', c.user.id, c.now - 3600);
    if (recent.n >= MAX_CREATE_HOUR) fail('You created too many mixes recently. Try again later.', 429);
  }
  await leaveOtherOpen(c, c.user.id);
  await leaveQueueSearch(c, c.user.id);
  let code;
  for (let i = 0; i < 5; i += 1) {
    const tryCode = newCode();
    const ok = await c.db.run(`INSERT OR IGNORE INTO mixes (code, name, mode, size, status, host_id, clan_a, map_a, map_b, rev, created, updated)
      VALUES (?, ?, ?, ?, 'open', ?, ?, 'V2 Rocket Facility', 'The Bridge', 1, ?, ?)`, tryCode, name, mode, size, c.user.id, clanId, c.now, c.now);
    if (ok) { code = tryCode; break; }
  }
  if (!code) fail('Could not create a mix. Try again.', 500);
  await c.db.run('INSERT INTO mix_members (mix_code, user_id, side, ready, joined, team_since, seen) VALUES (?, ?, ?, 0, ?, ?, ?)',
    code, c.user.id, 'a', c.now, c.now, c.now);
  return serialize(c, await find(c, code));
}

export async function setClan(c, rawCode) {
  const mix = await find(c, rawCode);
  mustOpen(mix);
  const side = readSide(c.body.side);
  const col = side === 'a' ? 'clan_a' : 'clan_b';
  const curClan = side === 'a' ? mix.clan_a : mix.clan_b;
  const otherClan = side === 'a' ? mix.clan_b : mix.clan_a;

  // Clear clan claim (returns side to Mix)
  if (c.body.clan == null || c.body.clan === '') {
    if (!curClan) return serialize(c, mix);
    if (mix.host_id !== c.user.id && !c.warAdmin && !(await isClanLeader(c, curClan, c.user.id))) {
      fail('Only the host or the clan’s leader can clear this clan.', 403);
    }
    const name = await clanNameOf(c, curClan);
    await c.db.batch([
      [`UPDATE mixes SET ${col} = NULL, rev = rev + 1, updated = ? WHERE code = ?`, c.now, mix.code],
      eventStmt(mix.code, `${c.user.nick} cleared ${name} from Team ${side.toUpperCase()} (now Mix).`, c.now),
    ]);
    return serialize(c, await find(c, mix.code));
  }

  // Claim side for a clan
  const clanId = int(c.body.clan, 'The clan', 1, 1e12);
  if (mix.size === 2) fail('1v1 mixes are not ranked for clans.');
  if (curClan === clanId) return serialize(c, mix);
  if (curClan) fail('This side is already claimed by a clan.', 409);
  if (otherClan === clanId) fail('A clan cannot take both sides.');

  const k = await c.db.one(`SELECT k.id, k.name FROM members m JOIN clans k ON k.id = m.clan_id
    WHERE m.clan_id = ? AND m.user_id = ? AND m.leader = 1 AND k.removed = 0`, clanId, c.user.id);
  if (!k) fail('Only a leader of this clan can claim a team.', 403);

  const need = validLids(mix.mode, mix.size);
  const active = await activeLidsForClan(c, clanId, need);
  if (!active.length) {
    const label = need.length === 1 ? LADDERS[need[0]].name : `an ${MODES[mix.mode]} ladder`;
    fail(`Join ${label} on ${k.name}’s page first.`);
  }

  const members = await loadMembers(c, mix.code);
  const onSide = members.filter((m) => m.side === side);
  const mine = members.find((m) => m.id === c.user.id);
  if (mine && mine.side !== side) fail('Switch to that team before claiming it for a clan.', 409);
  if (!mine && onSide.length > 0) fail('Join that team before claiming it for a clan.', 409);
  if (onSide.length) {
    const allowed = await clanMembersSet(c, clanId, onSide.map((m) => m.id));
    if (allowed.size < onSide.length) fail(`Everyone on Team ${side.toUpperCase()} must be in ${k.name}.`, 409);
  }

  const limit = sideLimit(mix.size);
  const stmts = [];
  if (!mine) {
    if (await c.db.one('SELECT 1 FROM mix_bans WHERE mix_code = ? AND user_id = ?', mix.code, c.user.id)) {
      fail('The host banned you from this mix.', 403);
    }
    if (onSide.length >= limit || members.length >= maxPlayers(mix.size)) fail(`Team ${side.toUpperCase()} is full.`, 409);
    await leaveOtherOpen(c, c.user.id, mix.code);
    await leaveQueueSearch(c, c.user.id);
    stmts.push(['INSERT OR IGNORE INTO mix_members (mix_code, user_id, side, ready, joined, team_since, seen) VALUES (?, ?, ?, 0, ?, ?, ?)', mix.code, c.user.id, side, c.now, c.now, c.now]);
  }

  stmts.push([`UPDATE mixes SET ${col} = ?, rev = rev + 1, updated = ? WHERE code = ?`, clanId, c.now, mix.code]);
  stmts.push(eventStmt(mix.code, `${c.user.nick} set Team ${side.toUpperCase()} to ${k.name}.`, c.now));
  await c.db.batch(stmts);
  return serialize(c, await find(c, mix.code));
}

export async function join(c, rawCode) {
  const mix = await find(c, rawCode);
  const members = await loadMembers(c, mix.code);
  const already = members.find((m) => m.id === c.user.id);
  if (already) return serialize(c, mix);
  mustOpen(mix);
  if (await c.db.one('SELECT 1 FROM mix_bans WHERE mix_code = ? AND user_id = ?', mix.code, c.user.id)) {
    fail('The host banned you from this mix.', 403);
  }
  if (members.length >= maxPlayers(mix.size)) fail('This mix is full.', 409);
  const limit = sideLimit(mix.size);
  const aCount = members.filter((m) => m.side === 'a').length;
  const bCount = members.filter((m) => m.side === 'b').length;
  const wanted = c.body.side ? readSide(c.body.side) : null;

  let side;
  if (wanted) {
    const cid = wanted === 'a' ? mix.clan_a : mix.clan_b;
    if (cid && !(await isClanMember(c, cid, c.user.id))) {
      fail(`Only members of ${await clanNameOf(c, cid)} can join Team ${wanted.toUpperCase()}.`, 403);
    }
    if ((wanted === 'a' ? aCount : bCount) >= limit) fail(`Team ${wanted.toUpperCase()} is full.`, 409);
    side = wanted;
  } else {
    const [inA, inB] = await Promise.all([
      mix.clan_a ? isClanMember(c, mix.clan_a, c.user.id) : true,
      mix.clan_b ? isClanMember(c, mix.clan_b, c.user.id) : true,
    ]);
    const canA = aCount < limit && inA;
    const canB = bCount < limit && inB;
    if (!canA && !canB) {
      if (aCount >= limit && bCount >= limit) fail('This mix is full.', 409);
      fail('Open slots are reserved for clan members.', 403);
    }
    if (canA && !canB) side = 'a';
    else if (canB && !canA) side = 'b';
    else if (mix.clan_a && !mix.clan_b) side = 'a'; // clan member auto-joins their clan's side
    else if (mix.clan_b && !mix.clan_a) side = 'b';
    else side = aCount <= bCount ? 'a' : 'b';
  }

  await leaveOtherOpen(c, c.user.id, mix.code);
  await leaveQueueSearch(c, c.user.id);
  await c.db.batch([
    ['INSERT OR IGNORE INTO mix_members (mix_code, user_id, side, ready, joined, team_since, seen) VALUES (?, ?, ?, 0, ?, ?, ?)', mix.code, c.user.id, side, c.now, c.now, c.now],
    bumpStmt(mix.code, c.now),
  ]);
  return serialize(c, await find(c, mix.code));
}

export async function leave(c, rawCode) {
  const mix = await find(c, rawCode);
  mustOpen(mix);
  const deleted = await dropFromMix(c, mix, c.user.id);
  if (deleted) return { code: mix.code, deleted: true };
  return serialize(c, await find(c, mix.code));
}

// Replays all remaining finished mixes in a mode chronologically to rebuild mix_ratings
// (rating, W-L-D, streak) from scratch — used when an admin voids/deletes a finished mix.
export async function recalcMixRatings(c, mode) {
  const done = await c.db.all(`SELECT code, mode, size, score_a, score_b, clan_a, clan_b, war_id, points_a, points_b
    FROM mixes WHERE status = 'done' AND mode = ? AND score_a IS NOT NULL AND score_b IS NOT NULL
    ORDER BY updated ASC, created ASC, code ASC`, mode);
  const codes = done.map((m) => m.code);
  const memRows = codes.length ? await c.db.all(`SELECT mix_code, user_id AS id, side, party_size
    FROM mix_members WHERE mix_code IN (${codes.map(() => '?')})`, ...codes) : [];
  const byCode = new Map();
  for (const r of memRows) {
    if (!byCode.has(r.mix_code)) byCode.set(r.mix_code, []);
    byCode.get(r.mix_code).push(r);
  }

  const ratings = new Map(); // user_id -> { rating, w, l, d, streak }
  const pointUpdates = [];
  for (const m of done) {
    const roster = byCode.get(m.code) || [];
    const aList = roster.filter((x) => x.side === 'a');
    const bList = roster.filter((x) => x.side === 'b');
    const teamSize = aList.length;
    if (teamSize < 2 || aList.length !== bList.length || (m.clan_a && m.clan_b)) continue;

    const result = m.score_a > m.score_b ? 1 : m.score_b > m.score_a ? 2 : 0;
    const lid = ladderFor(mode, teamSize);
    const baseA = avgMixRating(aList, ratings) ?? 1000;
    const baseB = avgMixRating(bList, ratings) ?? 1000;
    const [rA, rB] = await Promise.all([
      m.clan_a && lid ? clanRating(c, m.clan_a, lid) : avgEffRating(aList, ratings) ?? 1000,
      m.clan_b && lid ? clanRating(c, m.clan_b, lid) : avgEffRating(bList, ratings) ?? 1000,
    ]);

    const deltaA = m.clan_a ? eloDelta(rA, rB, result, K_CLAN_MIX) : eloDelta(rA, rB, result, K_MIX);
    const deltaB = m.clan_b ? -eloDelta(rA, rB, result, K_CLAN_MIX) : m.clan_a ? -eloDelta(rA, rB, result, K_MIX) : -deltaA;
    if (deltaA !== m.points_a || deltaB !== m.points_b) {
      pointUpdates.push(['UPDATE mixes SET points_a = ?, points_b = ? WHERE code = ?', deltaA, deltaB, m.code]);
    }

    const applySide = (list, baseSelf, effOpp, sideResult) => {
      const won = sideResult === 1 ? 1 : 0;
      const lost = sideResult === 2 ? 1 : 0;
      const drew = sideResult === 0 ? 1 : 0;
      for (const p of list) {
        const cur = ratings.get(p.id) || { rating: 1000, w: 0, l: 0, d: 0, streak: 0 };
        const pSize = Math.max(1, p.party_size || 1);
        const delta = eloDelta(baseSelf + (pSize - 1) * PARTY_ELO_STEP, effOpp, sideResult, K_MIX);
        cur.rating = Math.max(0, cur.rating + delta);
        cur.w += won;
        cur.l += lost;
        cur.d += drew;
        cur.streak = won ? (cur.streak > 0 ? cur.streak + 1 : 1) : lost ? (cur.streak < 0 ? cur.streak - 1 : -1) : 0;
        ratings.set(p.id, cur);
      }
    };
    if (!m.clan_a) applySide(aList, baseA, rB, result);
    if (!m.clan_b) applySide(bList, baseB, rA, result === 1 ? 2 : result === 2 ? 1 : 0);
  }

  const stmts = [['DELETE FROM mix_ratings WHERE mode = ?', mode]];
  for (const [uid, r] of ratings) {
    stmts.push(['INSERT INTO mix_ratings (user_id, mode, rating, w, l, d, streak) VALUES (?, ?, ?, ?, ?, ?, ?)',
      uid, mode, r.rating, r.w, r.l, r.d, r.streak]);
  }
  stmts.push(...pointUpdates);
  await c.db.batch(stmts);
}

export async function remove(c, rawCode) {
  const mix = await find(c, rawCode);
  if (!c.warAdmin) {
    mustHost(c, mix);
    mustOpen(mix);
  }
  const stmts = [
    ['DELETE FROM queue_match_players WHERE match_code IN (SELECT code FROM queue_matches WHERE mix_code = ?)', mix.code],
    ['DELETE FROM queue_matches WHERE mix_code = ?', mix.code],
    ['DELETE FROM mix_messages WHERE mix_code = ?', mix.code],
    ['DELETE FROM mix_bans WHERE mix_code = ?', mix.code],
    ['DELETE FROM mix_members WHERE mix_code = ?', mix.code],
    ['DELETE FROM mixes WHERE code = ?', mix.code],
  ];
  if (mix.war_id) {
    stmts.push(["UPDATE wars SET state = 'cancelled', points = NULL, settled = NULL WHERE id = ?", mix.war_id]);
  }
  await c.db.batch(stmts);
  if (mix.status === 'done' && !(mix.clan_a && mix.clan_b)) {
    await recalcMixRatings(c, mix.mode);
  }
  return { code: mix.code, deleted: true, voided: mix.status === 'done' };
}

export async function settings(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
  const name = c.body.name != null ? text(c.body.name, 'The mix name', 60) : mix.name;
  const mode = c.body.mode != null ? readMode(c.body.mode) : mix.mode;
  const size = c.body.size != null ? readSize(c.body.size) : mix.size;

  let nextClanA = mix.clan_a;
  let nextClanB = mix.clan_b;
  const events = [];
  if (mode !== mix.mode || size !== mix.size) {
    const need = validLids(mode, size);
    for (const [side, cid] of [['a', mix.clan_a], ['b', mix.clan_b]]) {
      if (!cid) continue;
      const ok = need.length > 0 && (await activeLidsForClan(c, cid, need)).length > 0;
      if (!ok) {
        if (side === 'a') nextClanA = null; else nextClanB = null;
        const cname = await clanNameOf(c, cid);
        events.push(eventStmt(mix.code, `${cname} cleared from Team ${side.toUpperCase()} (${size === 2 ? '1v1 is unranked' : 'not on this ladder'}).`, c.now));
      }
    }
  }

  const stmts = [
    ['UPDATE mixes SET name = ?, mode = ?, size = ?, clan_a = ?, clan_b = ?, rev = rev + 1, updated = ? WHERE code = ?', name, mode, size, nextClanA, nextClanB, c.now, mix.code],
    ...events,
  ];

  if (size !== mix.size) {
    const members = await loadMembers(c, mix.code);
    const ids = members.map((m) => m.id);
    const [setA, setB] = await Promise.all([
      nextClanA ? clanMembersSet(c, nextClanA, ids) : null,
      nextClanB ? clanMembersSet(c, nextClanB, ids) : null,
    ]);
    const limit = sideLimit(size);
    const byJoin = (a, b) => (a.id === mix.host_id ? -1 : b.id === mix.host_id ? 1 : a.joined - b.joined || a.id - b.id);
    const a = members.filter((m) => m.side === 'a').sort(byJoin);
    const b = members.filter((m) => m.side === 'b').sort(byJoin);
    const extra = [...members.filter((m) => !m.side), ...a.slice(limit), ...b.slice(limit)].sort(byJoin);
    const keepA = a.slice(0, limit), keepB = b.slice(0, limit);
    for (const m of extra) {
      const okA = keepA.length < limit && (!setA || setA.has(m.id));
      const okB = keepB.length < limit && (!setB || setB.has(m.id));
      let to = null;
      if (okA && (!okB || keepA.length <= keepB.length)) { to = 'a'; keepA.push(m); }
      else if (okB) { to = 'b'; keepB.push(m); }
      if (to !== m.side) stmts.push(['UPDATE mix_members SET side = ?, team_since = ? WHERE mix_code = ? AND user_id = ?', to, c.now, mix.code, m.id]);
    }
  }
  await c.db.batch(stmts);
  return serialize(c, await find(c, mix.code));
}

export async function switchSide(c, rawCode) {
  const mix = await find(c, rawCode);
  mustOpen(mix);
  const members = await loadMembers(c, mix.code);
  const mine = members.find((m) => m.id === c.user.id);
  if (!mine) fail('Join the mix first.', 403);
  const side = readSide(c.body.side);
  if (mine.side !== side) {
    const targetClan = side === 'a' ? mix.clan_a : mix.clan_b;
    if (targetClan && !(await isClanMember(c, targetClan, c.user.id))) {
      fail(`Only members of ${await clanNameOf(c, targetClan)} can join Team ${side.toUpperCase()}.`, 403);
    }
    const limit = sideLimit(mix.size);
    if (members.filter((m) => m.side === side).length >= limit) fail(`Team ${side.toUpperCase()} is full.`, 409);
    const rest = members.map((m) => (m.id === c.user.id ? { ...m, side } : m));
    await c.db.batch([
      ['UPDATE mix_members SET side = ?, team_since = ? WHERE mix_code = ? AND user_id = ?', side, c.now, mix.code, c.user.id],
      ...(await clearEmptyClanStmts(c, mix, mine.side, rest)),
      bumpStmt(mix.code, c.now),
    ]);
  }
  return serialize(c, await find(c, mix.code));
}

export async function ready(c, rawCode) {
  const mix = await find(c, rawCode);
  mustOpen(mix);
  const done = await c.db.run('UPDATE mix_members SET ready = ?, seen = ? WHERE mix_code = ? AND user_id = ?', c.body.ready ? 1 : 0, c.now, mix.code, c.user.id);
  if (!done) fail('Join the mix first.', 403);
  await c.db.run('UPDATE mixes SET rev = rev + 1, updated = ? WHERE code = ?', c.now, mix.code);
  return serialize(c, await find(c, mix.code));
}

export async function pickMap(c, rawCode) {
  const mix = await find(c, rawCode);
  mustOpen(mix);
  const side = readSide(c.body.side);
  const map = readMap(c.body.map);
  const members = await loadMembers(c, mix.code);
  const cap = captainOf(members, side);
  if (c.user.id !== mix.host_id && cap?.id !== c.user.id) fail('Only the host or this team’s captain can pick its map.', 403);
  const col = side === 'a' ? 'map_a' : 'map_b';
  await c.db.run(`UPDATE mixes SET ${col} = ?, rev = rev + 1, updated = ? WHERE code = ?`, map, c.now, mix.code);
  return serialize(c, await find(c, mix.code));
}

export async function movePlayer(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
  const who = int(c.body.user, 'The player', 1, 1e12);
  const side = readSide(c.body.side);
  const members = await loadMembers(c, mix.code);
  const target = members.find((m) => m.id === who);
  if (!target) fail('Player not in this mix.', 404);
  if (target.side !== side) {
    const targetClan = side === 'a' ? mix.clan_a : mix.clan_b;
    if (targetClan && !(await isClanMember(c, targetClan, who))) {
      fail(`Only members of ${await clanNameOf(c, targetClan)} can play on Team ${side.toUpperCase()}.`, 403);
    }
    const rest = members.map((m) => (m.id === who ? { ...m, side } : m));
    await c.db.batch([
      ['UPDATE mix_members SET side = ?, team_since = ? WHERE mix_code = ? AND user_id = ?', side, c.now, mix.code, who],
      ...(await clearEmptyClanStmts(c, mix, target.side, rest)),
      bumpStmt(mix.code, c.now),
    ]);
  }
  return serialize(c, await find(c, mix.code));
}

export async function shuffle(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
  if (mix.clan_a || mix.clan_b) fail('Clear clan teams before shuffling.');
  const members = await loadMembers(c, mix.code);
  if (members.length < 2) fail('Need at least two players to shuffle.');
  const limit = maxPlayers(mix.size);
  const pool = members.slice(0, limit);
  const oldA = new Set(pool.filter((m) => m.side === 'a').map((m) => m.id));
  const half = Math.ceil(pool.length / 2);
  const rand = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  let order = [...pool];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    order = [...pool];
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = rand(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    const newA = new Set(order.slice(0, half).map((m) => m.id));
    const same = newA.size === oldA.size && [...newA].every((id) => oldA.has(id));
    const mirror = newA.size === pool.length - oldA.size && [...newA].every((id) => !oldA.has(id));
    if (pool.length < 4 || (!same && !mirror)) break;
  }
  const stmts = order.map((m, i) => [
    'UPDATE mix_members SET side = ?, team_since = ? WHERE mix_code = ? AND user_id = ?',
    i < half ? 'a' : 'b', c.now + i, mix.code, m.id,
  ]);
  for (const extra of members.slice(limit)) {
    stmts.push(['UPDATE mix_members SET side = NULL, team_since = ? WHERE mix_code = ? AND user_id = ?', c.now, mix.code, extra.id]);
  }
  stmts.push(eventStmt(mix.code, `${c.user.nick} shuffled the teams.`, c.now));
  stmts.push(bumpStmt(mix.code, c.now));
  await c.db.batch(stmts);
  return serialize(c, await find(c, mix.code));
}

export async function setCaptain(c, rawCode) {
  const mix = await find(c, rawCode);
  mustOpen(mix);
  const who = int(c.body.user, 'The player', 1, 1e12);
  const members = await loadMembers(c, mix.code);
  const target = members.find((m) => m.id === who && (m.side === 'a' || m.side === 'b'));
  if (!target) fail('That player is not on a team.', 404);
  const cap = captainOf(members, target.side);
  if (c.user.id !== mix.host_id && cap?.id !== c.user.id) fail('Only the host or this team’s captain can pick a new captain.', 403);
  if (target.id !== cap?.id) {
    const earliest = Math.min(...members.filter((m) => m.side === target.side).map((m) => m.team_since));
    await c.db.batch([
      ['UPDATE mix_members SET team_since = ? WHERE mix_code = ? AND user_id = ?', earliest - 1, mix.code, target.id],
      bumpStmt(mix.code, c.now),
    ]);
  }
  return serialize(c, await find(c, mix.code));
}

export async function setHost(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
  const who = int(c.body.user, 'The player', 1, 1e12);
  const members = await loadMembers(c, mix.code);
  const target = members.find((m) => m.id === who);
  if (!target) fail('That player is not in this mix.', 404);
  if (target.id !== mix.host_id) {
    await c.db.batch([
      ['UPDATE mixes SET host_id = ?, rev = rev + 1, updated = ? WHERE code = ?', target.id, c.now, mix.code],
      eventStmt(mix.code, `${target.nick} is now the host.`, c.now),
    ]);
  }
  return serialize(c, await find(c, mix.code));
}

async function kickOrBan(c, rawCode, ban) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
  const who = int(c.body.user, 'The player', 1, 1e12);
  if (who === c.user.id) fail('Hand over the host role before leaving.');
  const members = await loadMembers(c, mix.code);
  const target = members.find((m) => m.id === who);
  if (!target) fail('Player not in this mix.', 404);
  const rest = members.filter((m) => m.id !== who);
  const stmts = [
    ['DELETE FROM mix_members WHERE mix_code = ? AND user_id = ?', mix.code, who],
    ...(ban ? [['INSERT OR IGNORE INTO mix_bans (mix_code, user_id) VALUES (?, ?)', mix.code, who]] : []),
    ...(await clearEmptyClanStmts(c, mix, target.side, rest)),
    eventStmt(mix.code, `${target.nick} was ${ban ? 'banned' : 'removed'} by ${c.user.nick}.`, c.now),
    bumpStmt(mix.code, c.now),
  ];
  await c.db.batch(stmts);
  return serialize(c, await find(c, mix.code));
}
export const kick = (c, code) => kickOrBan(c, code, false);
export const ban = (c, code) => kickOrBan(c, code, true);

export async function unban(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
  const who = int(c.body.user, 'The player', 1, 1e12);
  const done = await c.db.run('DELETE FROM mix_bans WHERE mix_code = ? AND user_id = ?', mix.code, who);
  if (!done) fail('This player is not banned.', 404);
  const u = await c.db.one('SELECT nick FROM users WHERE id = ?', who);
  await c.db.batch([
    eventStmt(mix.code, `${u?.nick || 'Player'} may join again.`, c.now),
    bumpStmt(mix.code, c.now),
  ]);
  return serialize(c, await find(c, mix.code));
}

export async function nudge(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
  const members = await loadMembers(c, mix.code);
  const waiting = members.filter((m) => !m.ready && m.id !== c.user.id);
  if (!waiting.length) fail('Everyone else is already ready.');
  if (mix.nudge_at && c.now - mix.nudge_at < NUDGE_COOLDOWN) fail('You just asked. Give them a few seconds.');
  const names = waiting.length === 1 ? waiting[0].nick : `${waiting.slice(0, -1).map((m) => m.nick).join(', ')} and ${waiting.at(-1).nick}`;
  await c.db.batch([
    ['UPDATE mix_members SET ready = 1 WHERE mix_code = ? AND user_id = ?', mix.code, c.user.id],
    ['UPDATE mixes SET nudge_at = ?, nudge_by = ?, rev = rev + 1, updated = ? WHERE code = ?', c.now, c.user.nick, c.now, mix.code],
    eventStmt(mix.code, `${c.user.nick} asked ${names} to ready up.`, c.now),
  ]);
  return { mix: await serialize(c, await find(c, mix.code)), message: `Asked ${names} to ready up.` };
}

export async function start(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  if (mix.status === 'started' || mix.status === 'done') return serialize(c, mix);
  mustOpen(mix);
  const members = await loadMembers(c, mix.code);
  const limit = maxPlayers(mix.size);
  if (members.length < 2) fail('You need at least two players to start.');
  if (members.length > limit) fail(`${members.length} players are in for ${limit} slots. Remove someone or make the mix bigger.`);
  if (members.some((m) => !m.side)) fail('Everyone needs a team first.');
  if (members.length % 2) fail('You need an even number of players to start.');
  const aList = members.filter((m) => m.side === 'a');
  const bList = members.filter((m) => m.side === 'b');
  if (aList.length !== bList.length) fail(`Teams are uneven (${aList.length}v${bList.length}). Move a player or shuffle first.`);
  if (members.some((m) => !m.ready && m.id !== c.user.id)) fail('Everyone must be ready before the mix can start.');

  let tag = '';
  if (mix.clan_a || mix.clan_b) {
    const lid = ladderFor(mix.mode, aList.length);
    if (!lid) fail('Clan matches require 2v2 or larger.');
    const names = { a: 'Mix', b: 'Mix' };
    for (const [side, cid, list] of [['a', mix.clan_a, aList], ['b', mix.clan_b, bList]]) {
      if (!cid) continue;
      const k = await c.db.one(`SELECT k.name FROM clans k JOIN standings s ON s.clan_id = k.id
        WHERE k.id = ? AND k.removed = 0 AND s.lid = ? AND s.active = 1`, cid, lid);
      if (!k) fail(`${await clanNameOf(c, cid)} is not active on ${LADDERS[lid].name}.`);
      const allowed = await clanMembersSet(c, cid, list.map((m) => m.id));
      if (allowed.size < list.length) fail(`Everyone on Team ${side.toUpperCase()} must be in ${k.name}.`);
      names[side] = k.name;
    }
    tag = ` · ${names.a} vs ${names.b}`;
  }

  await c.db.batch([
    ['UPDATE mix_members SET ready = 1 WHERE mix_code = ?', mix.code],
    ["UPDATE mixes SET status = 'started', started_at = ?, cancel_by = NULL, cancel_side = NULL, nudge_at = NULL, rev = rev + 1, updated = ? WHERE code = ?", c.now, c.now, mix.code],
    eventStmt(mix.code, `Match started (${aList.length}v${bList.length} · ${MODES[mix.mode]}${tag}).`, c.now),
  ]);
  return serialize(c, await find(c, mix.code));
}

export async function reopen(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  if (mix.source === 'queue') fail('Quick Queue matches cannot be reopened as a lobby.', 409);
  if (mix.status !== 'started' || mix.score_confirmed_by) fail('Only a live mix without a final score can go back to the lobby.', 409);
  await c.db.batch([
    ["UPDATE mixes SET status = 'open', started_at = NULL, score_by = NULL, score_side = NULL, score_a = NULL, score_b = NULL, cancel_by = NULL, cancel_side = NULL, rev = rev + 1, updated = ? WHERE code = ?", c.now, mix.code],
    eventStmt(mix.code, `${c.user.nick} took the mix back to the lobby.`, c.now),
  ]);
  return serialize(c, await find(c, mix.code));
}

// ---------- post-start: player-only server, mutual score, mutual cancel
export async function setServer(c, rawCode) {
  const mix = await find(c, rawCode);
  if (mix.source === 'queue') {
    if (!c.warAdmin && !(await c.db.one('SELECT 1 FROM mix_members WHERE mix_code = ? AND user_id = ?', mix.code, c.user.id))) {
      fail('Only players in this match can set the server.', 403);
    }
  } else {
    mustHost(c, mix);
  }
  if (mix.status !== 'started') fail('Start the mix before setting a server.', 409);
  const addr = readServerAddr(c.body.addr);
  const pass = addr ? optional(c.body.pass, 'The server password', 64) : null;
  await c.db.batch([
    ['UPDATE mixes SET server_addr = ?, server_pass = ?, rev = rev + 1, updated = ? WHERE code = ?', addr, pass, c.now, mix.code],
    eventStmt(mix.code, addr ? 'Server details updated (visible to players above).' : 'Server details cleared.', c.now),
  ]);
  return serialize(c, await find(c, mix.code));
}

export async function score(c, rawCode) {
  const mix = await find(c, rawCode);
  const members = await loadMembers(c, mix.code);
  const mine = members.find((m) => m.id === c.user.id);
  if (!mine || !mine.side) fail('Only players in this mix can enter the score.', 403);
  const a = int(c.body.a, 'Team A score', 0, 99);
  const b = int(c.body.b, 'Team B score', 0, 99);
  if (mix.status === 'done' && mix.score_confirmed_by && mix.score_a === a && mix.score_b === b) {
    return serialize(c, mix);
  }
  if (mix.status !== 'started') fail('Only a live mix takes a score.', 409);
  if (mix.map_c) {
    if (!((a === 2 && (b === 0 || b === 1)) || (b === 2 && (a === 0 || a === 1)))) {
      fail('For a BO3 match, enter maps won (2–0 or 2–1).');
    }
  } else if (!(a + b)) {
    fail('Enter the rounds both teams won.');
  }

  const [nameA, nameB] = await Promise.all([
    mix.clan_a ? clanNameOf(c, mix.clan_a) : 'Team A',
    mix.clan_b ? clanNameOf(c, mix.clan_b) : 'Team B',
  ]);
  const label = `${nameA} ${a} – ${b} ${nameB}`;
  const pending = mix.score_a != null && !mix.score_confirmed_by;
  if (pending && mix.score_a === a && mix.score_b === b) {
    if (mix.score_side !== mine.side) {
      const aList = members.filter((m) => m.side === 'a');
      const bList = members.filter((m) => m.side === 'b');
      const teamSize = aList.length;
      const lid = ladderFor(mix.mode, teamSize);
      const result = a > b ? 1 : b > a ? 2 : 0;
      const ranked = teamSize >= 2 && aList.length === bList.length;
      const isClanMatch = ranked && !!(mix.clan_a || mix.clan_b) && !!lid;
      const guard = [mix.code, a, b];
      const guardSql = "EXISTS (SELECT 1 FROM mixes WHERE code = ? AND status = 'started' AND score_confirmed_by IS NULL AND score_a = ? AND score_b = ?)";

      const stmts = [];
      let deltaA = null, deltaB = null;

      if (ranked) {
        const mixIds = [...(!mix.clan_a ? aList : []), ...(!mix.clan_b ? bList : [])].map((m) => m.id);
        const ratings = await loadRatings(c, mixIds, mix.mode);
        const baseA = avgMixRating(aList, ratings) ?? 1000;
        const baseB = avgMixRating(bList, ratings) ?? 1000;
        const [rA, rB] = await Promise.all([
          mix.clan_a && lid ? clanRating(c, mix.clan_a, lid) : avgEffRating(aList, ratings) ?? 1000,
          mix.clan_b && lid ? clanRating(c, mix.clan_b, lid) : avgEffRating(bList, ratings) ?? 1000,
        ]);

        if (mix.clan_a && mix.clan_b) {
          deltaA = eloDelta(rA, rB, result, K_CLAN_WAR);
          deltaB = -deltaA;
        } else if (mix.clan_a) {
          deltaA = eloDelta(rA, rB, result, K_CLAN_MIX);
          deltaB = -eloDelta(rA, rB, result, K_MIX);
        } else if (mix.clan_b) {
          deltaA = eloDelta(rA, rB, result, K_MIX);
          deltaB = -eloDelta(rA, rB, result, K_CLAN_MIX);
        } else {
          deltaA = eloDelta(rA, rB, result, K_MIX);
          deltaB = -deltaA;
        }

        // All-or-nothing atomic settle: war insert, mix_ratings, chat event, and mixes status flip in ONE batch
        if (isClanMatch) {
          const warPoints = mix.clan_a && mix.clan_b ? deltaA : mix.clan_a ? deltaA : -deltaB;
          const map1 = mix.map_a || mix.map_b || 'Mix';
          const map2 = mix.map_a && mix.map_b ? mix.map_b : null;
          stmts.push(["INSERT OR IGNORE INTO clans (id, name, join_token, removed, created) VALUES (?, 'Mix', '__mix_system__', 4, 0)", MIX_CLAN]);
          stmts.push([`INSERT INTO wars (id, lid, c1, c2, at, size, map1, map2, state, a1, b1, a2, b2, result, noshow, points, settled, created)
            SELECT (SELECT max(?, coalesce(max(id), 0) + 1) FROM wars), ?, ?, ?, ?, ?, ?, ?, 'final', ?, ?, 0, 0, ?, 0, ?, ?, ?
            WHERE ${guardSql}`,
            FIRST_WAR, lid, mix.clan_a || MIX_CLAN, mix.clan_b || MIX_CLAN, mix.started_at || c.now, teamSize,
            map1, map2, a, b, result, warPoints, c.now, c.now, ...guard]);
        }

        // Update individual Mix ELO & streak for every Mix side (never for a Clan side).
        // Premade party members carry a +50 effective ELO handicap per extra teammate so stacked
        // friends win fewer points and risk losing more points against solo players (solo teammates
        // matched alongside a party are not penalized).
        const applyMixSide = (list, baseSelf, effOpp, sideResult) => {
          const won = sideResult === 1 ? 1 : 0;
          const lost = sideResult === 2 ? 1 : 0;
          const drew = sideResult === 0 ? 1 : 0;
          const initStreak = won ? 1 : lost ? -1 : 0;
          const nextStreak = won ? 'CASE WHEN streak > 0 THEN streak + 1 ELSE 1 END'
            : lost ? 'CASE WHEN streak < 0 THEN streak - 1 ELSE -1 END' : '0';
          for (const m of list) {
            const pSize = Math.max(1, m.party_size || 1);
            const delta = eloDelta(baseSelf + (pSize - 1) * PARTY_ELO_STEP, effOpp, sideResult, K_MIX);
            stmts.push([`INSERT INTO mix_ratings (user_id, mode, rating, w, l, d, streak)
              SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${guardSql}
              ON CONFLICT (user_id, mode) DO UPDATE SET rating = max(0, rating + ?), w = w + ?, l = l + ?, d = d + ?, streak = ${nextStreak}`,
              m.id, mix.mode, Math.max(0, 1000 + delta), won, lost, drew, initStreak, ...guard, delta, won, lost, drew]);
          }
        };
        if (!mix.clan_a) applyMixSide(aList, baseA, rB, result);
        if (!mix.clan_b) applyMixSide(bList, baseB, rA, result === 1 ? 2 : result === 2 ? 1 : 0);
      }

      const eloNote = deltaA != null ? ` (${nameA} ${fmtDelta(deltaA)}, ${nameB} ${fmtDelta(deltaB)} ELO)` : '';
      stmts.push([`INSERT INTO mix_messages (mix_code, user_id, text, sent)
        SELECT ?, NULL, ?, ? WHERE ${guardSql}`,
        mix.code, `${c.user.nick} confirmed the score: ${label}.${eloNote}`, c.now, ...guard]);
      stmts.push([`UPDATE mixes
        SET status = 'done', score_confirmed_by = ?, war_id = ${isClanMatch ? '(SELECT max(id) FROM wars)' : 'NULL'},
            points_a = ?, points_b = ?, cancel_by = NULL, cancel_side = NULL, rev = rev + 1, updated = ?
        WHERE code = ? AND status = 'started' AND score_confirmed_by IS NULL AND score_a = ? AND score_b = ?`,
        c.user.id, deltaA, deltaB, c.now, ...guard]);

      await c.db.batch(stmts);
    }
    return serialize(c, await find(c, mix.code));
  }
  const other = mine.side === 'a' ? nameB : nameA;
  await c.db.batch([
    ['UPDATE mixes SET score_by = ?, score_side = ?, score_a = ?, score_b = ?, score_confirmed_by = NULL, rev = rev + 1, updated = ? WHERE code = ?', c.user.id, mine.side, a, b, c.now, mix.code],
    eventStmt(mix.code, `${c.user.nick} entered the score: ${label}. ${other} has to confirm.`, c.now),
  ]);
  return serialize(c, await find(c, mix.code));
}

export async function cancel(c, rawCode) {
  const mix = await find(c, rawCode);
  const answer = String(c.body.answer || '');
  if (!['ask', 'yes', 'no'].includes(answer)) fail('Invalid cancel action.');
  if (mix.status === 'cancelled') return serialize(c, mix);
  if (mix.status !== 'started') fail('Only a live mix can be cancelled.', 409);
  const members = await loadMembers(c, mix.code);
  const mine = members.find((m) => m.id === c.user.id);
  if (!mine || !mine.side) fail('Only players in this mix can cancel it.', 403);
  const leaders = leadersOf(mix, members);
  if (answer === 'ask' && !mix.cancel_by) {
    if (!leaders.has(c.user.id)) fail('Only the host or a team captain can ask to cancel.', 403);
    const otherCid = mine.side === 'a' ? mix.clan_b : mix.clan_a;
    const other = otherCid ? await clanNameOf(c, otherCid) : `Team ${mine.side === 'a' ? 'B' : 'A'}`;
    await c.db.batch([
      ['UPDATE mixes SET cancel_by = ?, cancel_side = ?, rev = rev + 1, updated = ? WHERE code = ?', c.user.id, mine.side, c.now, mix.code],
      eventStmt(mix.code, `${c.user.nick} asked to cancel this mix. ${other} has to agree.`, c.now),
    ]);
  } else if (!mix.cancel_by) {
    fail('Nobody is asking to cancel this mix.', 409);
  } else if (answer === 'no') {
    if (mine.side === mix.cancel_side && c.user.id !== mix.cancel_by && !leaders.has(c.user.id)) {
      fail('Only the player who asked, a captain, or the other team can call this off.', 403);
    }
    const msg = mine.side === mix.cancel_side ? `${c.user.nick} withdrew the cancel request.` : `${c.user.nick} wants to keep playing.`;
    await c.db.batch([
      ['UPDATE mixes SET cancel_by = NULL, cancel_side = NULL, rev = rev + 1, updated = ? WHERE code = ?', c.now, mix.code],
      eventStmt(mix.code, msg, c.now),
    ]);
  } else if (mine.side !== mix.cancel_side) {
    await c.db.batch([
      ["UPDATE mixes SET status = 'cancelled', cancel_by = NULL, cancel_side = NULL, rev = rev + 1, updated = ? WHERE code = ?", c.now, mix.code],
      eventStmt(mix.code, `${c.user.nick} agreed. Mix cancelled.`, c.now),
    ]);
  } else {
    fail('Someone on the other team has to agree.', 403);
  }
  return serialize(c, await find(c, mix.code));
}

// ---------- chat
export async function chat(c, rawCode) {
  const code = readCode(rawCode);
  const body = lines(c.body.text, 'The message', 500);
  const row = await c.db.one(`SELECT x.code,
      EXISTS(SELECT 1 FROM mix_members WHERE mix_code = x.code AND user_id = ?) AS member,
      (SELECT count(*) FROM mix_messages WHERE user_id = ? AND sent > ?) AS recent
    FROM mixes x WHERE x.code = ?`, c.user.id, c.user.id, c.now - 60, code);
  if (!row) fail('Mix not found.', 404);
  if (!row.member) fail('Join the mix before writing in chat.', 403);
  if (!c.owner && row.recent >= MAX_CHAT_MIN) fail('Slow down a bit.', 429);
  const [ins, , bump] = await c.db.batch([
    ['INSERT INTO mix_messages (mix_code, user_id, text, sent) VALUES (?, ?, ?, ?) RETURNING id', code, c.user.id, body, c.now],
    ['UPDATE mix_members SET seen = ? WHERE mix_code = ? AND user_id = ?', c.now, code, c.user.id],
    ['UPDATE mixes SET rev = rev + 1, updated = ? WHERE code = ? RETURNING rev', c.now, code],
  ]);
  return {
    rev: bump.results[0].rev,
    message: { id: ins.results[0].id, user: c.user.id, nick: c.user.nick, text: body, sent: c.now, event: false },
  };
}

// ---------- hourly cleanup (called from worker.scheduled)
export async function tidy(c) {
  await c.db.batch([
    ["DELETE FROM mixes WHERE status = 'open' AND updated < ?", c.now - OPEN_TTL],
    ["DELETE FROM mixes WHERE status = 'started' AND updated < ?", c.now - STARTED_TTL],
    ["DELETE FROM mixes WHERE status = 'cancelled' AND updated < ?", c.now - DONE_TTL],
  ]);
}
