// Casual Allied Assault mix lobbies (Objective Default & Objective Realism):
// Frontspawn-style slots, captains picking maps, random shuffle, player-only server details,
// mutual score confirmation, mutual cancel, and room chat.
import { DAY, fail, int, lines, optional, text } from './lib.js';

export const MODES = {
  default: 'Objective Default',
  realism: 'Objective Realism',
};
export const STANDARD_MAPS = ['V2 Rocket Facility', 'The Bridge', 'The Hunt', 'St. Renan'];
export const MORE_MAPS = [
  'V2Shelter', 'VSUK-Abbey', 'Omaha Beach', 'Destroyed Village',
  'St. Lo', 'Brest', 'Harbor', 'Carentan', 'Crossroads', 'Remagen', 'Navarone',
];
const ALL_MAPS = new Set(['', ...STANDARD_MAPS, ...MORE_MAPS]);
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 20;
const MAX_MSGS = 100;
const MAX_CHAT_MIN = 30;
const MAX_CREATE_HOUR = 6;
const NUDGE_COOLDOWN = 10;
const OPEN_TTL = 4 * 3600;
const STARTED_TTL = DAY;
const DONE_TTL = 30 * DAY;

const sideLimit = (size) => (size ? size / 2 : MAX_PLAYERS / 2);
const maxPlayers = (size) => (size || MAX_PLAYERS);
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
  if (!ALL_MAPS.has(s)) fail('Unknown map.');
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

const loadMembers = (c, code) => c.db.all(`SELECT m.user_id AS id, m.side, m.ready, m.joined, m.team_since,
    u.nick, u.country, (SELECT player_id FROM claims WHERE user_id = u.id ORDER BY created, player_id LIMIT 1) AS player
  FROM mix_members m JOIN users u ON u.id = m.user_id
  WHERE m.mix_code = ? AND u.banned = 0 ORDER BY m.team_since, m.user_id`, code);

const captainOf = (members, side) => members.find((m) => m.side === side) || null;
const leadersOf = (mix, members) => new Set([mix.host_id, captainOf(members, 'a')?.id, captainOf(members, 'b')?.id].filter(Boolean));
const pickSide = (mix, members, wanted) => {
  const limit = sideLimit(mix.size);
  const a = members.filter((m) => m.side === 'a').length;
  const b = members.filter((m) => m.side === 'b').length;
  if (wanted) {
    if ((wanted === 'a' ? a : b) >= limit) fail(`Team ${wanted.toUpperCase()} is full.`, 409);
    return wanted;
  }
  if (a >= limit && b >= limit) fail('This mix is full.', 409);
  return a <= b ? 'a' : 'b';
};

const eventStmt = (code, msg, now) => ['INSERT INTO mix_messages (mix_code, user_id, text, sent) VALUES (?, NULL, ?, ?)', code, msg, now];
const bumpStmt = (code, now) => ['UPDATE mixes SET rev = rev + 1, updated = ? WHERE code = ?', now, code];

// Leaves every other open mix this user is currently in (passing host or deleting if empty).
async function leaveOtherOpen(c, userId, keepCode = null) {
  const others = await c.db.all(`SELECT x.code, x.host_id, x.status FROM mix_members m JOIN mixes x ON x.code = m.mix_code
    WHERE m.user_id = ? AND x.status = 'open' AND (? IS NULL OR x.code <> ?)`, userId, keepCode, keepCode);
  for (const o of others) await dropFromMix(c, o, userId);
}

async function dropFromMix(c, mix, userId) {
  await c.db.run('DELETE FROM mix_members WHERE mix_code = ? AND user_id = ?', mix.code, userId);
  const rest = await c.db.all(`SELECT m.user_id AS id FROM mix_members m JOIN users u ON u.id = m.user_id
    WHERE m.mix_code = ? AND u.banned = 0 ORDER BY m.joined, m.user_id`, mix.code);
  if (!rest.length && mix.status === 'open') {
    await c.db.run('DELETE FROM mixes WHERE code = ?', mix.code);
    return true;
  }
  if (mix.host_id === userId) {
    const nextHost = rest[0]?.id || null;
    await c.db.run('UPDATE mixes SET host_id = ?, rev = rev + 1, updated = ? WHERE code = ?', nextHost, c.now, mix.code);
  } else {
    await c.db.run('UPDATE mixes SET rev = rev + 1, updated = ? WHERE code = ?', c.now, mix.code);
  }
  return false;
}

// Called when an account is deleted or banned so open mixes never end up orphaned.
export async function cleanupUser(c, userId, deleted = false) {
  const open = await c.db.all(`SELECT x.code, x.host_id, x.status FROM mix_members m JOIN mixes x ON x.code = m.mix_code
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
  const [members, msgs, bans, extraNicks] = await Promise.all([
    loadMembers(c, mix.code),
    c.db.all(`SELECT m.id, m.user_id AS user, u.nick, m.text, m.sent
      FROM mix_messages m LEFT JOIN users u ON u.id = m.user_id AND u.banned = 0
      WHERE m.mix_code = ? ORDER BY m.id DESC LIMIT ${MAX_MSGS}`, mix.code),
    c.db.all('SELECT b.user_id AS id, u.nick FROM mix_bans b JOIN users u ON u.id = b.user_id WHERE b.mix_code = ? ORDER BY u.nick COLLATE NOCASE', mix.code),
    c.db.all('SELECT id, nick FROM users WHERE id IN (?, ?, ?, ?)', mix.host_id || 0, mix.score_by || 0, mix.score_confirmed_by || 0, mix.cancel_by || 0),
  ]);
  const nickMap = new Map([...members.map((m) => [m.id, m.nick]), ...extraNicks.map((u) => [u.id, u.nick])]);
  const meId = c.user?.id || null;
  const mine = members.find((m) => m.id === meId) || null;
  const isHost = !!meId && mix.host_id === meId;
  const capA = captainOf(members, 'a'), capB = captainOf(members, 'b');
  const banned = !!meId && bans.some((b) => b.id === meId);
  const canSeeServer = (!!mine || c.owner) && mix.status !== 'open';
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
    started_at: mix.started_at,
    rev: mix.rev,
    created: mix.created,
    updated: mix.updated,
    nudge: mix.nudge_at ? { at: mix.nudge_at, by: mix.nudge_by || 'Host' } : null,
    captains: { a: capA?.id || null, b: capB?.id || null },
    members: members.map((m) => ({
      id: m.id, nick: m.nick, country: m.country, player: m.player || `user:${m.id}`,
      side: m.side, ready: !!m.ready, joined: m.joined,
    })),
    bans: isHost || c.owner ? bans : [],
    banned,
    me: meId,
    my_side: mine?.side || null,
    is_member: !!mine,
    is_host: isHost,
    is_owner: c.owner,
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

// ---------- list & show
export async function list(c) {
  const [rows, recent] = await Promise.all([
    c.db.all(`SELECT x.code, x.name, x.mode, x.size, x.status, x.host_id, x.map_a, x.map_b, x.started_at, x.updated, u.nick AS host_nick
      FROM mixes x LEFT JOIN users u ON u.id = x.host_id
      WHERE (x.status = 'open' AND x.updated >= ?) OR (x.status = 'started' AND x.updated >= ?)
      ORDER BY x.status = 'open' DESC, x.updated DESC LIMIT 50`, c.now - OPEN_TTL, c.now - STARTED_TTL),
    c.db.all(`SELECT x.code, x.name, x.mode, x.size, x.map_a, x.map_b, x.score_a, x.score_b, x.started_at, x.updated
      FROM mixes x WHERE x.status = 'done' AND x.updated >= ? ORDER BY x.updated DESC LIMIT 15`, c.now - DONE_TTL),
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
  const pack = (r) => {
    const members = byCode.get(r.code) || [];
    return { ...r, mode_label: MODES[r.mode] || r.mode, max_players: maxPlayers(r.size), players: members.length, members };
  };
  const open = rows.filter((r) => r.status === 'open').map(pack).sort((a, b) => b.players - a.players || b.updated - a.updated);
  const live = rows.filter((r) => r.status === 'started').map(pack);
  return { open, live, recent: recent.map(pack), modes: MODES };
}

export async function show(c, rawCode) {
  const mix = await find(c, rawCode);
  const v = c.url.searchParams.get('v');
  if (v && Number(v) === mix.rev) return { unchanged: true, rev: mix.rev };
  return serialize(c, mix);
}

// ---------- create & lobby actions
export async function create(c) {
  const mode = readMode(c.body.mode || 'default');
  const size = readSize(c.body.size ?? 8);
  const name = optional(c.body.name, 'The mix name', 60) || `${c.user.nick}’s mix`.slice(0, 60);
  if (!c.owner) {
    const recent = await c.db.one('SELECT count(*) AS n FROM mixes WHERE host_id = ? AND created > ?', c.user.id, c.now - 3600);
    if (recent.n >= MAX_CREATE_HOUR) fail('You created too many mixes recently. Try again later.', 429);
  }
  await leaveOtherOpen(c, c.user.id);
  let code;
  for (let i = 0; i < 5; i += 1) {
    const tryCode = newCode();
    const ok = await c.db.run(`INSERT OR IGNORE INTO mixes (code, name, mode, size, status, host_id, map_a, map_b, rev, created, updated)
      VALUES (?, ?, ?, ?, 'open', ?, 'V2 Rocket Facility', 'The Bridge', 1, ?, ?)`, tryCode, name, mode, size, c.user.id, c.now, c.now);
    if (ok) { code = tryCode; break; }
  }
  if (!code) fail('Could not create a mix. Try again.', 500);
  await c.db.run('INSERT INTO mix_members (mix_code, user_id, side, ready, joined, team_since) VALUES (?, ?, ?, 0, ?, ?)',
    code, c.user.id, 'a', c.now, c.now);
  return serialize(c, await find(c, code));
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
  const wanted = c.body.side ? readSide(c.body.side) : null;
  const side = pickSide(mix, members, wanted);
  await leaveOtherOpen(c, c.user.id, mix.code);
  await c.db.batch([
    ['INSERT OR IGNORE INTO mix_members (mix_code, user_id, side, ready, joined, team_since) VALUES (?, ?, ?, 0, ?, ?)', mix.code, c.user.id, side, c.now, c.now],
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

export async function remove(c, rawCode) {
  const mix = await find(c, rawCode);
  if (!c.owner) {
    mustHost(c, mix);
    mustOpen(mix);
  }
  await c.db.run('DELETE FROM mixes WHERE code = ?', mix.code);
  return { code: mix.code, deleted: true };
}

export async function settings(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
  const name = c.body.name != null ? text(c.body.name, 'The mix name', 60) : mix.name;
  const mode = c.body.mode != null ? readMode(c.body.mode) : mix.mode;
  const size = c.body.size != null ? readSize(c.body.size) : mix.size;
  const stmts = [
    ['UPDATE mixes SET name = ?, mode = ?, size = ?, rev = rev + 1, updated = ? WHERE code = ?', name, mode, size, c.now, mix.code],
  ];
  if (size !== mix.size) {
    const members = await loadMembers(c, mix.code);
    const limit = sideLimit(size);
    const byJoin = (a, b) => (a.id === mix.host_id ? -1 : b.id === mix.host_id ? 1 : a.joined - b.joined || a.id - b.id);
    const a = members.filter((m) => m.side === 'a').sort(byJoin);
    const b = members.filter((m) => m.side === 'b').sort(byJoin);
    const extra = [...members.filter((m) => !m.side), ...a.slice(limit), ...b.slice(limit)].sort(byJoin);
    const keepA = a.slice(0, limit), keepB = b.slice(0, limit);
    for (const m of extra) {
      let to = null;
      if (keepA.length < limit && keepA.length <= keepB.length) { to = 'a'; keepA.push(m); }
      else if (keepB.length < limit) { to = 'b'; keepB.push(m); }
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
    pickSide(mix, members, side);
    await c.db.batch([
      ['UPDATE mix_members SET side = ?, team_since = ? WHERE mix_code = ? AND user_id = ?', side, c.now, mix.code, c.user.id],
      bumpStmt(mix.code, c.now),
    ]);
  }
  return serialize(c, await find(c, mix.code));
}

export async function ready(c, rawCode) {
  const mix = await find(c, rawCode);
  mustOpen(mix);
  const done = await c.db.run('UPDATE mix_members SET ready = ? WHERE mix_code = ? AND user_id = ?', c.body.ready ? 1 : 0, mix.code, c.user.id);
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
  const done = await c.db.run('UPDATE mix_members SET side = ?, team_since = ? WHERE mix_code = ? AND user_id = ?', side, c.now, mix.code, who);
  if (!done) fail('Player not in this mix.', 404);
  await c.db.run('UPDATE mixes SET rev = rev + 1, updated = ? WHERE code = ?', c.now, mix.code);
  return serialize(c, await find(c, mix.code));
}

export async function shuffle(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
  mustOpen(mix);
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
  const target = await c.db.one('SELECT u.nick FROM mix_members m JOIN users u ON u.id = m.user_id WHERE m.mix_code = ? AND m.user_id = ?', mix.code, who);
  if (!target) fail('Player not in this mix.', 404);
  const stmts = [
    ['DELETE FROM mix_members WHERE mix_code = ? AND user_id = ?', mix.code, who],
    ...(ban ? [['INSERT OR IGNORE INTO mix_bans (mix_code, user_id) VALUES (?, ?)', mix.code, who]] : []),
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
  const a = members.filter((m) => m.side === 'a').length;
  const b = members.filter((m) => m.side === 'b').length;
  if (a !== b) fail(`Teams are uneven (${a}v${b}). Move a player or shuffle first.`);
  if (members.some((m) => !m.ready && m.id !== c.user.id)) fail('Everyone must be ready before the mix can start.');
  await c.db.batch([
    ['UPDATE mix_members SET ready = 1 WHERE mix_code = ?', mix.code],
    ["UPDATE mixes SET status = 'started', started_at = ?, cancel_by = NULL, cancel_side = NULL, nudge_at = NULL, rev = rev + 1, updated = ? WHERE code = ?", c.now, c.now, mix.code],
    eventStmt(mix.code, `Match started (${a}v${b} · ${MODES[mix.mode]}).`, c.now),
  ]);
  return serialize(c, await find(c, mix.code));
}

export async function reopen(c, rawCode) {
  const mix = await find(c, rawCode);
  mustHost(c, mix);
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
  mustHost(c, mix);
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
  if (mix.status !== 'started') fail('Only a live mix takes a score.', 409);
  const members = await loadMembers(c, mix.code);
  const mine = members.find((m) => m.id === c.user.id);
  if (!mine || !mine.side) fail('Only players in this mix can enter the score.', 403);
  const a = int(c.body.a, 'Team A rounds', 0, 99);
  const b = int(c.body.b, 'Team B rounds', 0, 99);
  if (!(a + b)) fail('Enter the rounds both teams won.');
  const label = `Team A ${a} – ${b} Team B`;
  const pending = mix.score_a != null && !mix.score_confirmed_by;
  if (pending && mix.score_a === a && mix.score_b === b) {
    if (mix.score_side !== mine.side) {
      await c.db.batch([
        ["UPDATE mixes SET status = 'done', score_confirmed_by = ?, cancel_by = NULL, cancel_side = NULL, rev = rev + 1, updated = ? WHERE code = ?", c.user.id, c.now, mix.code],
        eventStmt(mix.code, `${c.user.nick} confirmed the score: ${label}.`, c.now),
      ]);
    }
    return serialize(c, await find(c, mix.code));
  }
  const other = mine.side === 'a' ? 'B' : 'A';
  await c.db.batch([
    ['UPDATE mixes SET score_by = ?, score_side = ?, score_a = ?, score_b = ?, score_confirmed_by = NULL, rev = rev + 1, updated = ? WHERE code = ?', c.user.id, mine.side, a, b, c.now, mix.code],
    eventStmt(mix.code, `${c.user.nick} entered the score: ${label}. Team ${other} has to confirm.`, c.now),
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
    const other = mine.side === 'a' ? 'B' : 'A';
    await c.db.batch([
      ['UPDATE mixes SET cancel_by = ?, cancel_side = ?, rev = rev + 1, updated = ? WHERE code = ?', c.user.id, mine.side, c.now, mix.code],
      eventStmt(mix.code, `${c.user.nick} asked to cancel this mix. Team ${other} has to agree.`, c.now),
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
  const mix = await find(c, rawCode);
  const body = lines(c.body.text, 'The message', 500);
  const isMember = await c.db.one('SELECT 1 FROM mix_members WHERE mix_code = ? AND user_id = ?', mix.code, c.user.id);
  if (!isMember) fail('Join the mix before writing in chat.', 403);
  if (!c.owner) {
    const n = await c.db.one('SELECT count(*) AS n FROM mix_messages WHERE user_id = ? AND sent > ?', c.user.id, c.now - 60);
    if (n.n >= MAX_CHAT_MIN) fail('Slow down a bit.', 429);
  }
  await c.db.batch([
    ['INSERT INTO mix_messages (mix_code, user_id, text, sent) VALUES (?, ?, ?, ?)', mix.code, c.user.id, body, c.now],
    bumpStmt(mix.code, c.now),
  ]);
  return serialize(c, await find(c, mix.code));
}

// ---------- hourly cleanup (called from worker.scheduled)
export async function tidy(c) {
  await c.db.batch([
    ["DELETE FROM mixes WHERE status = 'open' AND updated < ?", c.now - OPEN_TTL],
    ["DELETE FROM mixes WHERE status = 'started' AND updated < ?", c.now - STARTED_TTL],
    ["DELETE FROM mixes WHERE status IN ('done', 'cancelled') AND updated < ?", c.now - DONE_TTL],
  ]);
}
