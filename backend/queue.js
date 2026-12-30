// CS-style blind Quick Queue matchmaking for Allied Assault mixes:
// Multi-select modes (Default/Realism), team sizes (2v2..5v5), & formats (1 map FT13 / 2 maps / BO3),
// solo or party queuing, anonymous live queue counts, low-pop grace countdown,
// ELO-balanced team partitioning, Ready Check with dodge cooldown + honest-player requeue,
// blind 5-map captain veto (1-map: A 1 ban -> B 2 bans -> A 1 ban -> B side; 2-map/BO3: A ban -> B ban -> A pick -> B pick [+ decider]),
// and atomic handoff into a live Mix room (/mix/<code>).
import { DAY, fail, int } from './lib.js';
import { MODES, PARTY_ELO_STEP, leaveOtherOpen } from './mix.js';

export const QUEUE_SIZES = [2, 3, 4, 5]; // team sizes: 2v2, 3v3, 4v4, 5v5
export const QUEUE_FORMATS = [1, 2, 3];  // 1 = BO1 First to 13, 2 = 2 maps, 3 = BO3 (first to 2 map wins)
const DEFAULT_FORMATS = [1, 2, 3];
const FORMAT_ORDER = [2, 3, 1];          // tie-breaker when all matched players allow multiple formats: 2 maps > BO3 > 1 map
const formatRank = (n) => FORMAT_ORDER.indexOf(n);
export const QUEUE_MAPS = ['V2 Rocket Facility', 'The Bridge', 'The Hunt', 'VSUK Abbey', 'Harbor'];
export const VETO_BAN_ORDER = ['a', 'b', 'b', 'a']; // 5-map BO1: A bans 1, B bans 2, A bans 1 (decider), B picks side
const vetoTurnAt = (banCount) => VETO_BAN_ORDER[banCount] ?? (banCount % 2 === 0 ? 'a' : 'b');
export const MAX_PARTY = 5;
export const QUEUE_STALE = 120;      // seconds without poll before queued player times out
export const PARTY_TTL = 2 * 3600;   // idle unqueued party cleanup
export const MATCH_TTL = DAY;        // finished/aborted queue_matches cleanup
export const GRACE_SEC = 45;         // grace window when >50% of matched players also want a larger size
export const READY_SEC = 45;         // Ready Check accept window
export const BAN_SEC = 25;           // seconds per captain map ban before auto-ban
export const SIDE_SEC = 20;          // seconds for captain side pick before auto-pick
export const DODGE_COOLDOWN = 120;   // 2-minute cooldown for declining or timing out of Ready Check
const SEEN_STEP = 15;                // throttle heartbeat writes to at most once every 15s
const VOICE_ROOMS = 6;               // static Discord voice room pairs (Mix 1..6)
const WEBHOOK_COOLDOWN = 600;        // 10 min between anonymous Discord queue pings
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const randInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const newCode = (len = 6) => [...crypto.getRandomValues(new Uint8Array(len))].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
const readCode = (raw, label = 'Not found.') => {
  const code = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9]{4,12}$/.test(code) ? code : fail(label, 404);
};

const parseModes = (raw) => {
  const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const list = [...new Set(arr.map((x) => String(x || '').trim()).filter((x) => Object.hasOwn(MODES, x)))].sort();
  if (!list.length) fail('Pick at least one mode (Objective Default or Objective Realism).');
  return list;
};

const parseSizes = (raw, minSize = 1) => {
  const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const list = [...new Set(arr.map((x) => Number(x)).filter((n) => QUEUE_SIZES.includes(n) && n >= minSize))].sort((a, b) => a - b);
  if (!list.length) fail(minSize > 2 ? `Pick at least one match size of ${minSize}v${minSize} or larger for your party.` : 'Pick at least one match size.');
  return list;
};

const parseFormats = (raw) => {
  const arr = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const list = [...new Set(arr.map((x) => Number(x)).filter((n) => QUEUE_FORMATS.includes(n)))].sort((a, b) => a - b);
  if (!list.length) fail('Pick at least one map format (1 map, 2 maps, or BO3).');
  return list;
};

const shortMode = (m) => (m === 'realism' ? 'Realism' : 'Default');

// Optional static Discord voice channel links configured via env.MIX_VOICE_URLS
// Format: [["https://discord.com/channels/...", "https://discord.com/channels/..."], ...]
export function voiceInfo(env, room, sideA) {
  if (!room || room < 1) return null;
  let urls = [];
  if (env?.MIX_VOICE_URLS) {
    try {
      const parsed = JSON.parse(env.MIX_VOICE_URLS);
      if (Array.isArray(parsed)) {
        urls = parsed.map((pair) => (Array.isArray(pair) ? pair.slice(0, 2).map((u) => (typeof u === 'string' && /^https:\/\/(discord\.gg|discord\.com)\//.test(u) ? u : null)) : [null, null]));
      }
    } catch { /* ignore invalid config */ }
  }
  const pair = urls[room - 1] || [null, null];
  const labelA = sideA ? ` (${sideA === 'axis' ? 'Axis' : 'Allies'})` : '';
  const labelB = sideA ? ` (${sideA === 'axis' ? 'Allies' : 'Axis'})` : '';
  return {
    room,
    a: { label: `Mix ${room} — Team A${labelA}`, url: pair[0] || null },
    b: { label: `Mix ${room} — Team B${labelB}`, url: pair[1] || null },
  };
}

// ---------- matching & ELO partition algorithm
// Finds two disjoint subsets A and B of `groups` with sum(A) === S and sum(B) === S.
// Primary objective: minimize sum of wait-order ranks (prioritizes longest-waiting groups).
// Secondary objective: minimize |sumElo(A) - sumElo(B)| (splits strongest players evenly across teams).
export function findBalancedMatch(groups, teamSize) {
  const pool = groups.filter((g) => g.size <= teamSize).slice(0, 14);
  if (pool.reduce((s, g) => s + g.size, 0) < teamSize * 2) return null;
  const n = pool.length;
  const suffix = new Array(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) suffix[i] = suffix[i + 1] + pool[i].size;

  let bestRank = Infinity;
  let bestDiff = Infinity;
  let bestA = null;
  let bestB = null;
  const curA = [];
  const curB = [];

  const dfs = (i, sA, sB, eA, eB, rankSum, anyChosen) => {
    const need = teamSize * 2 - sA - sB;
    if (need === 0) {
      const diff = Math.abs(eA - eB);
      if (rankSum < bestRank || (rankSum === bestRank && diff < bestDiff)) {
        bestRank = rankSum;
        bestDiff = diff;
        bestA = [...curA];
        bestB = [...curB];
      }
      return;
    }
    if (i >= n || suffix[i] < need || rankSum > bestRank) return;
    const g = pool[i];
    const nextRank = rankSum + i;
    if (nextRank <= bestRank) {
      if (sA + g.size <= teamSize) {
        curA.push(g);
        dfs(i + 1, sA + g.size, sB, eA + g.eloSum, eB, nextRank, true);
        curA.pop();
      }
      // Symmetry break: first chosen group always goes into Team A
      if (anyChosen && sB + g.size <= teamSize) {
        curB.push(g);
        dfs(i + 1, sA, sB + g.size, eA, eB + g.eloSum, nextRank, true);
        curB.pop();
      }
    }
    if (suffix[i + 1] >= need) {
      dfs(i + 1, sA, sB, eA, eB, rankSum, anyChosen);
    }
  };

  dfs(0, 0, 0, 0, 0, 0, false);
  return bestA ? { groupsA: bestA, groupsB: bestB, eloDiff: bestDiff } : null;
}

const pickCaptain = (players) => [...players].sort((a, b) => b.rating - a.rating || a.joined - b.joined || a.id - b.id)[0];

async function loadActiveQueuedGroups(c) {
  const [parties, members, ratings, busy, cooled] = await Promise.all([
    c.db.all('SELECT code, leader_id, shared, modes, sizes, formats, queued_at, pop_now FROM queue_parties WHERE queued = 1 ORDER BY queued_at ASC, code ASC'),
    c.db.all(`SELECT m.user_id AS id, m.party_code, m.joined, m.seen, m.pop_now, u.nick, u.country
      FROM queue_members m JOIN queue_parties p ON p.code = m.party_code JOIN users u ON u.id = m.user_id
      WHERE p.queued = 1 AND u.banned = 0 ORDER BY m.joined ASC, m.user_id ASC`),
    c.db.all(`SELECT r.user_id, r.mode, r.rating FROM mix_ratings r
      WHERE r.user_id IN (SELECT m.user_id FROM queue_members m JOIN queue_parties p ON p.code = m.party_code WHERE p.queued = 1)`),
    c.db.all(`SELECT DISTINCT p.user_id FROM queue_match_players p JOIN queue_matches m ON m.code = p.match_code
      WHERE m.status IN ('ready', 'veto')`),
    c.db.all('SELECT user_id FROM queue_cooldowns WHERE until > ?', c.now),
  ]);

  const busySet = new Set(busy.map((r) => r.user_id));
  const coolSet = new Set(cooled.map((r) => r.user_id));
  const eloMap = new Map();
  for (const r of ratings) eloMap.set(`${r.user_id}:${r.mode}`, r.rating);

  const byParty = new Map();
  for (const m of members) {
    if (!byParty.has(m.party_code)) byParty.set(m.party_code, []);
    byParty.get(m.party_code).push({
      id: m.id, nick: m.nick, country: m.country, joined: m.joined, seen: m.seen, pop_now: !!m.pop_now,
      rating_default: eloMap.get(`${m.id}:default`) ?? 1000,
      rating_realism: eloMap.get(`${m.id}:realism`) ?? 1000,
    });
  }

  const groups = [];
  for (const p of parties) {
    const mems = byParty.get(p.code) || [];
    if (!mems.length || mems.length > MAX_PARTY) continue;
    if (mems.some((m) => c.now - m.seen > QUEUE_STALE || busySet.has(m.id) || coolSet.has(m.id))) continue;
    const modes = p.modes.split(',').filter((x) => Object.hasOwn(MODES, x));
    const sizes = p.sizes.split(',').map(Number).filter((n) => QUEUE_SIZES.includes(n) && n >= mems.length);
    const formats = String(p.formats || '1,2,3').split(',').map(Number).filter((n) => QUEUE_FORMATS.includes(n));
    if (!modes.length || !sizes.length || !formats.length) continue;
    groups.push({
      code: p.code, leader_id: p.leader_id, shared: !!p.shared,
      modes, sizes, formats, queued_at: p.queued_at || c.now,
      pop_votes: mems.filter((m) => m.pop_now).length,
      size: mems.length, members: mems,
    });
  }
  return groups;
}

// Finds the best matchable candidate across sizes (largest first: 5v5 -> 4v4 -> 3v3 -> 2v2), modes, and formats (2 maps > BO3 > 1 map on tie).
function pickBestCandidate(groups) {
  for (const teamSize of [...QUEUE_SIZES].sort((a, b) => b - a)) {
    const hits = [];
    for (const mode of Object.keys(MODES)) {
      for (const mapCount of FORMAT_ORDER) {
        const eligible = groups
          .filter((g) => g.modes.includes(mode) && g.sizes.includes(teamSize) && g.formats.includes(mapCount) && g.size <= teamSize)
          .map((g) => {
            const partyBonus = Math.max(0, g.size - 1) * PARTY_ELO_STEP;
            return {
              ...g,
              eloSum: g.members.reduce((s, m) => s + (mode === 'realism' ? m.rating_realism : m.rating_default) + partyBonus, 0),
            };
          });
        const found = findBalancedMatch(eligible, teamSize);
        if (!found) continue;
        const chosen = [...found.groupsA, ...found.groupsB];
        const oldest = Math.min(...chosen.map((g) => g.queued_at));
        hits.push({ mode, teamSize, mapCount, ...found, chosen, oldest, poolPlayers: eligible.reduce((s, g) => s + g.size, 0) });
      }
    }
    if (hits.length) {
      hits.sort((a, b) => a.oldest - b.oldest || formatRank(a.mapCount) - formatRank(b.mapCount) || b.poolPlayers - a.poolPlayers || a.mode.localeCompare(b.mode));
      return hits[0];
    }
  }
  return null;
}

// ---------- lazy maintenance & timeouts (Workers are request-driven)
async function pruneStale(c) {
  const staleParties = await c.db.all(`SELECT DISTINCT p.code, p.shared FROM queue_parties p
    LEFT JOIN queue_members m ON m.party_code = p.code
    WHERE p.queued = 1 AND (m.user_id IS NULL OR m.seen < ?)`, c.now - QUEUE_STALE);
  const stmts = [];
  for (const p of staleParties) {
    if (!p.shared) stmts.push(['DELETE FROM queue_parties WHERE code = ?', p.code]);
    else {
      stmts.push(['UPDATE queue_parties SET queued = 0, pop_now = 0, updated = ? WHERE code = ?', c.now, p.code]);
      stmts.push(['UPDATE queue_members SET pop_now = 0 WHERE party_code = ?', p.code]);
    }
  }
  if (stmts.length) {
    stmts.push(['UPDATE queue_state SET rev = rev + 1 WHERE id = 1']);
    await c.db.batch(stmts);
  }
}

async function abortReadyMatch(c, match, declinerId = null) {
  const players = await c.db.all('SELECT * FROM queue_match_players WHERE match_code = ?', match.code);
  if (!players.length) return { flipped: false, offenderIds: new Set() };
  const guardSql = declinerId
    ? "EXISTS (SELECT 1 FROM queue_matches WHERE code = ? AND status = 'ready')"
    : "EXISTS (SELECT 1 FROM queue_matches WHERE code = ? AND status = 'ready' AND deadline <= ?)";
  const guard = declinerId ? [match.code] : [match.code, c.now];

  // Explicit decline punishes only the decliner; timeout punishes everyone who didn't accept.
  const offenders = declinerId
    ? players.filter((p) => p.user_id === declinerId)
    : players.filter((p) => p.accepted !== 1);
  const offenderIds = new Set(offenders.map((p) => p.user_id));
  const offenderParties = new Set(offenders.map((p) => p.party_code));

  const stmts = [];
  if (declinerId) {
    stmts.push([`UPDATE queue_match_players SET accepted = -1 WHERE match_code = ? AND user_id = ? AND ${guardSql}`, match.code, declinerId, ...guard]);
  }
  for (const o of offenders) {
    const reason = declinerId ? 'Declined match' : 'Missed Ready Check';
    stmts.push([`INSERT INTO queue_cooldowns (user_id, until, reason)
      SELECT ?, ?, ? WHERE ${guardSql}
      ON CONFLICT (user_id) DO UPDATE SET until = max(until, excluded.until), reason = excluded.reason`,
      o.user_id, c.now + DODGE_COOLDOWN, reason, ...guard]);
  }

  // Return honest parties (where nobody offended) to the front of the queue with their original queued_at.
  const honestByParty = new Map();
  for (const p of players) {
    if (offenderParties.has(p.party_code)) continue;
    if (!honestByParty.has(p.party_code)) honestByParty.set(p.party_code, p.orig_queued_at);
  }
  for (const [pcode, origAt] of honestByParty) {
    stmts.push([`UPDATE queue_parties SET queued = 1, queued_at = ?, pop_now = 0, updated = ?
      WHERE code = ? AND ${guardSql}`, origAt, c.now, pcode, ...guard]);
    stmts.push([`UPDATE queue_members SET seen = ?, pop_now = 0 WHERE party_code = ? AND ${guardSql}`, c.now, pcode, ...guard]);
  }
  // Remove unshared solo entries for offenders so they aren't left dangling
  for (const pcode of offenderParties) {
    stmts.push([`DELETE FROM queue_parties WHERE code = ? AND shared = 0 AND ${guardSql}`, pcode, ...guard]);
  }

  stmts.push([`UPDATE queue_state SET rev = rev + 1 WHERE id = 1 AND ${guardSql}`, ...guard]);
  stmts.push([declinerId
    ? "UPDATE queue_matches SET status = 'aborted', rev = rev + 1, updated = ? WHERE code = ? AND status = 'ready'"
    : "UPDATE queue_matches SET status = 'aborted', rev = rev + 1, updated = ? WHERE code = ? AND status = 'ready' AND deadline <= ?",
    c.now, ...guard]);

  const res = await c.db.batch(stmts);
  const flipped = res[res.length - 1]?.meta?.changes === 1;
  return { flipped, offenderIds };
}

async function pickFreeVoiceRoom(c) {
  const used = await c.db.all("SELECT DISTINCT voice_room FROM mixes WHERE status = 'started' AND voice_room IS NOT NULL");
  const taken = new Set(used.map((r) => r.voice_room));
  for (let i = 1; i <= VOICE_ROOMS; i += 1) {
    if (!taken.has(i)) return i;
  }
  return 1 + randInt(VOICE_ROOMS);
}

async function finalizeVetoToMix(c, match, mapA, mapB, mapC, sideA, bansJson) {
  const players = await c.db.all(`SELECT p.*, u.nick FROM queue_match_players p JOIN users u ON u.id = p.user_id
    WHERE p.match_code = ? ORDER BY p.side, p.rating DESC, p.user_id ASC`, match.code);
  const room = await pickFreeVoiceRoom(c);
  const guardSql = "EXISTS (SELECT 1 FROM queue_matches WHERE code = ? AND status = 'veto' AND rev = ?)";
  const guard = [match.code, match.rev];

  let mixCode = null;
  for (let i = 0; i < 6; i += 1) {
    const tryCode = newCode(6);
    if (!(await c.db.one('SELECT 1 FROM mixes WHERE code = ?', tryCode))) { mixCode = tryCode; break; }
  }
  if (!mixCode) fail('Could not create match room. Try again.', 500);

  const isBo3 = Boolean(mapC);
  const isTwoMaps = Boolean(mapB) && !isBo3;
  const name = `Quick ${match.team_size}v${match.team_size} · ${shortMode(match.mode)}`;
  const aSideLbl = sideA === 'axis' ? 'Axis' : 'Allies';
  const bSideLbl = sideA === 'axis' ? 'Allies' : 'Axis';

  const stmts = [
    [`INSERT INTO mixes (code, name, mode, size, status, host_id, map_a, map_b, map_c, source, side_a, voice_room, started_at, rev, created, updated)
      SELECT ?, ?, ?, ?, 'started', ?, ?, ?, ?, 'queue', ?, ?, ?, 1, ?, ? WHERE ${guardSql}`,
      mixCode, name, match.mode, match.team_size * 2, match.cap_a, mapA, mapB || '', mapC || null, sideA || null, room, c.now, c.now, c.now, ...guard],
  ];

  // Ensure captains have earliest team_since on their side so mix.js identifies them identically;
  // also record each player's premade party size so stacked parties carry higher ELO risk.
  const partySizes = new Map();
  for (const p of players) partySizes.set(p.party_code, (partySizes.get(p.party_code) || 0) + 1);
  players.forEach((p, idx) => {
    const isCap = (p.side === 'a' && p.user_id === match.cap_a) || (p.side === 'b' && p.user_id === match.cap_b);
    const ts = isCap ? c.now - 10 : c.now + idx;
    const pSize = partySizes.get(p.party_code) || 1;
    stmts.push([`INSERT INTO mix_members (mix_code, user_id, side, ready, joined, team_since, seen, party_size)
      SELECT ?, ?, ?, 1, ?, ?, ?, ? WHERE ${guardSql}`,
      mixCode, p.user_id, p.side, c.now, ts, c.now, pSize, ...guard]);
  });

  const formatNote = isBo3 ? 'BO3 — first to 2 map wins' : isTwoMaps ? '2 maps' : 'BO1 First to 13';
  const mapsNote = isBo3
    ? `Maps: 1) ${mapA} (Team A pick), 2) ${mapB} (Team B pick), 3) ${mapC} (Decider). Voice: Mix ${room}.`
    : isTwoMaps
      ? `Maps: ${mapA} (Team A pick) & ${mapB} (Team B pick). Voice: Mix ${room}.`
      : `Map: ${mapA} (Team A starts ${aSideLbl}, Team B starts ${bSideLbl}). Voice: Mix ${room}.`;

  stmts.push([`INSERT INTO mix_messages (mix_code, user_id, text, sent)
    SELECT ?, NULL, ?, ? WHERE ${guardSql}`,
    mixCode, `Quick Match started (${match.team_size}v${match.team_size} · ${MODES[match.mode]} · ${formatNote}).`, c.now, ...guard]);
  stmts.push([`INSERT INTO mix_messages (mix_code, user_id, text, sent)
    SELECT ?, NULL, ?, ? WHERE ${guardSql}`,
    mixCode, mapsNote, c.now, ...guard]);

  // Clean up unshared solo entries for matched players; shared parties remain intact (queued = 0)
  const partyCodes = [...new Set(players.map((p) => p.party_code))];
  for (const pcode of partyCodes) {
    stmts.push([`DELETE FROM queue_parties WHERE code = ? AND shared = 0 AND ${guardSql}`, pcode, ...guard]);
  }

  stmts.push([`UPDATE queue_matches
    SET status = 'live', phase = 'done', bans = ?, final_map = ?, final_map_b = ?, final_map_c = ?, side_a = ?, mix_code = ?, rev = rev + 1, updated = ?
    WHERE code = ? AND status = 'veto' AND rev = ?`,
    bansJson, mapA, mapB || null, mapC || null, sideA || null, mixCode, c.now, ...guard]);
  stmts.push(['UPDATE stamp SET n = n + 1 WHERE EXISTS (SELECT 1 FROM mixes WHERE code = ?)', mixCode]);

  await c.db.batch(stmts);
  return mixCode;
}

async function advanceExpiredMatches(c) {
  let requeuedAny = false;
  // 1. Expired Ready Checks
  const expiredReady = await c.db.all("SELECT * FROM queue_matches WHERE status = 'ready' AND deadline <= ?", c.now);
  for (const m of expiredReady) {
    const { flipped } = await abortReadyMatch(c, m, null);
    if (flipped) requeuedAny = true;
  }

  // 2. Expired Veto Turns (auto-ban / auto-pick map / auto-pick side so matches never stall)
  const expiredVeto = await c.db.all("SELECT * FROM queue_matches WHERE status = 'veto' AND deadline <= ?", c.now);
  for (const initial of expiredVeto) {
    let m = initial;
    for (let guardStep = 0; guardStep < QUEUE_MAPS.length + 3; guardStep += 1) {
      if (!m || m.status !== 'veto' || c.now < m.deadline) break;
      const bans = JSON.parse(m.bans || '[]');
      const bannedSet = new Set(bans.map((b) => b.map));
      const isMultiMap = (m.map_count || 1) >= 2;
      if (m.phase === 'ban') {
        const left = QUEUE_MAPS.filter((mp) => !bannedSet.has(mp));
        if (isMultiMap) {
          if (bans.length >= 2 || left.length <= 3) {
            await c.db.run(`UPDATE queue_matches SET phase = 'pick', turn_side = 'a', deadline = ?, rev = rev + 1, updated = ?
              WHERE code = ? AND status = 'veto' AND rev = ?`, m.deadline + BAN_SEC, c.now, m.code, m.rev);
          } else {
            const picked = left[randInt(left.length)];
            const nextBans = [...bans, { map: picked, side: m.turn_side, auto: true }];
            if (nextBans.length >= 2) {
              await c.db.run(`UPDATE queue_matches SET bans = ?, phase = 'pick', turn_side = 'a', deadline = ?, rev = rev + 1, updated = ?
                WHERE code = ? AND status = 'veto' AND rev = ?`, JSON.stringify(nextBans), m.deadline + BAN_SEC, c.now, m.code, m.rev);
            } else {
              await c.db.run(`UPDATE queue_matches SET bans = ?, turn_side = 'b', deadline = ?, rev = rev + 1, updated = ?
                WHERE code = ? AND status = 'veto' AND rev = ?`, JSON.stringify(nextBans), m.deadline + BAN_SEC, c.now, m.code, m.rev);
            }
          }
        } else if (left.length <= 1) {
          await c.db.run(`UPDATE queue_matches SET phase = 'side', turn_side = ?, final_map = ?, deadline = ?, rev = rev + 1, updated = ?
            WHERE code = ? AND status = 'veto' AND rev = ?`, m.turn_side, left[0] || QUEUE_MAPS[0], m.deadline + SIDE_SEC, c.now, m.code, m.rev);
        } else {
          const picked = left[randInt(left.length)];
          const nextBans = [...bans, { map: picked, side: m.turn_side, auto: true }];
          const remain = left.filter((mp) => mp !== picked);
          if (remain.length === 1) {
            const sideTurn = m.turn_side === 'a' ? 'b' : 'a';
            await c.db.run(`UPDATE queue_matches SET bans = ?, final_map = ?, phase = 'side', turn_side = ?, deadline = ?, rev = rev + 1, updated = ?
              WHERE code = ? AND status = 'veto' AND rev = ?`, JSON.stringify(nextBans), remain[0], sideTurn, m.deadline + SIDE_SEC, c.now, m.code, m.rev);
          } else {
            const nextTurn = vetoTurnAt(nextBans.length);
            await c.db.run(`UPDATE queue_matches SET bans = ?, turn_side = ?, deadline = ?, rev = rev + 1, updated = ?
              WHERE code = ? AND status = 'veto' AND rev = ?`, JSON.stringify(nextBans), nextTurn, m.deadline + BAN_SEC, c.now, m.code, m.rev);
          }
        }
        m = await c.db.one('SELECT * FROM queue_matches WHERE code = ?', m.code);
      } else if (m.phase === 'pick') {
        const left = QUEUE_MAPS.filter((mp) => !bannedSet.has(mp) && mp !== m.final_map);
        const picked = left[randInt(left.length)] || QUEUE_MAPS.find((mp) => mp !== m.final_map) || QUEUE_MAPS[0];
        if (!m.final_map) {
          await c.db.run(`UPDATE queue_matches SET final_map = ?, turn_side = 'b', deadline = ?, rev = rev + 1, updated = ?
            WHERE code = ? AND status = 'veto' AND rev = ?`, picked, m.deadline + BAN_SEC, c.now, m.code, m.rev);
          m = await c.db.one('SELECT * FROM queue_matches WHERE code = ?', m.code);
        } else {
          const decider = m.map_count === 3 ? (left.find((mp) => mp !== picked) || QUEUE_MAPS.find((mp) => mp !== m.final_map && mp !== picked) || '') : '';
          await finalizeVetoToMix(c, m, m.final_map, picked, decider, null, m.bans || '[]');
          break;
        }
      } else {
        const autoSide = randInt(2) ? 'allies' : 'axis';
        const sideA = m.turn_side === 'a' ? autoSide : (autoSide === 'allies' ? 'axis' : 'allies');
        await finalizeVetoToMix(c, m, m.final_map || QUEUE_MAPS[0], '', '', sideA, m.bans || '[]');
        break;
      }
    }
  }
  return requeuedAny;
}

async function maybePingDiscord(c, groups, qs) {
  const url = c.env?.MIX_QUEUE_WEBHOOK;
  if (!url || !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(url)) return;
  if (c.now - (qs?.last_ping || 0) < WEBHOOK_COOLDOWN) return;
  // Find any (mode, teamSize, mapCount) that is exactly 1 player short of a full match
  let near = null;
  for (const teamSize of [...QUEUE_SIZES].sort((a, b) => b - a)) {
    for (const mode of Object.keys(MODES)) {
      for (const mapCount of FORMAT_ORDER) {
        const n = groups
          .filter((g) => g.modes.includes(mode) && g.sizes.includes(teamSize) && g.formats.includes(mapCount) && g.size <= teamSize)
          .reduce((s, g) => s + g.size, 0);
        if (n === teamSize * 2 - 1) { near = { mode, teamSize, n }; break; }
      }
      if (near) break;
    }
    if (near) break;
  }
  if (!near) return;
  const claimed = await c.db.run('UPDATE queue_state SET last_ping = ? WHERE id = 1 AND last_ping <= ?', c.now, c.now - WEBHOOK_COOLDOWN);
  if (!claimed) return;
  const payload = {
    content: `Quick Mix queue needs **1 more player** for **${near.teamSize}v${near.teamSize} ${MODES[near.mode]}**! Join at https://mohbase.com/mix`,
  };
  const req = fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }).catch(() => {});
  if (c.ctx?.waitUntil) c.ctx.waitUntil(req);
}

// Runs matching loop: pops any ready matches (respecting grace window) and returns active grace info if holding.
// Players who actively clicked "Start XvX now" for this grace match or triggered the match pop are pre-accepted;
// if all matched players are already accepted, the match skips Ready Check and starts straight in Map Veto.
async function tryMatch(c, allowPing = false, triggerUserId = null) {
  for (let round = 0; round < 5; round += 1) {
    const [qs, groups] = await Promise.all([
      c.db.one('SELECT * FROM queue_state WHERE id = 1'),
      loadActiveQueuedGroups(c),
    ]);
    const cand = pickBestCandidate(groups);
    if (!cand) {
      if (qs?.grace_key) {
        await c.db.batch([
          ['UPDATE queue_members SET pop_now = 0 WHERE pop_now = 1 AND EXISTS (SELECT 1 FROM queue_state WHERE id = 1 AND rev = ?)', qs.rev],
          ['UPDATE queue_state SET grace_key = NULL, grace_until = NULL, rev = rev + 1 WHERE id = 1 AND rev = ?', qs.rev],
        ]);
      }
      if (allowPing) await maybePingDiscord(c, groups, qs);
      return null;
    }

    const totalPlayers = cand.teamSize * 2;
    const wantBiggerPlayers = cand.chosen
      .filter((g) => g.sizes.some((s) => s > cand.teamSize))
      .reduce((s, g) => s + g.size, 0);
    const graceKey = `${cand.mode}:${cand.teamSize}:${cand.mapCount}`;
    const sameGrace = qs?.grace_key === graceKey;
    const popVotes = sameGrace ? cand.chosen.reduce((s, g) => s + g.pop_votes, 0) : 0;
    const allPopNow = popVotes === totalPlayers;
    const needsGrace = cand.teamSize < Math.max(...QUEUE_SIZES) && wantBiggerPlayers > totalPlayers / 2 && !allPopNow;

    if (needsGrace) {
      if (sameGrace && qs.grace_until) {
        if (c.now < qs.grace_until) {
          return {
            key: graceKey, mode: cand.mode, team_size: cand.teamSize, map_count: cand.mapCount, until: qs.grace_until,
            chosenCodes: new Set(cand.chosen.map((g) => g.code)),
            votes: popVotes,
            needed: totalPlayers,
          };
        }
        // Grace timer elapsed -> fall through and pop!
      } else {
        const until = c.now + GRACE_SEC;
        await c.db.batch([
          ['UPDATE queue_members SET pop_now = 0 WHERE pop_now = 1 AND EXISTS (SELECT 1 FROM queue_state WHERE id = 1 AND rev = ?)', qs.rev],
          ['UPDATE queue_state SET grace_key = ?, grace_until = ?, rev = rev + 1 WHERE id = 1 AND rev = ?', graceKey, until, qs.rev],
        ]);
        return {
          key: graceKey, mode: cand.mode, team_size: cand.teamSize, map_count: cand.mapCount, until,
          chosenCodes: new Set(cand.chosen.map((g) => g.code)),
          votes: 0,
          needed: totalPlayers,
        };
      }
    }

    // Pop match atomically! Coin-flip which half is Team A (first ban/pick) vs Team B.
    const flip = randInt(2) === 1;
    const groupsA = flip ? cand.groupsB : cand.groupsA;
    const groupsB = flip ? cand.groupsA : cand.groupsB;
    const mapPlayer = (g) => g.members.map((m) => ({
      ...m, party_code: g.code, orig_queued_at: g.queued_at,
      rating: cand.mode === 'realism' ? m.rating_realism : m.rating_default,
      preAccepted: Boolean((m.pop_now && sameGrace) || (triggerUserId && m.id === triggerUserId)),
    }));
    const teamA = groupsA.flatMap(mapPlayer);
    const teamB = groupsB.flatMap(mapPlayer);
    const capA = pickCaptain(teamA);
    const capB = pickCaptain(teamB);
    const allAccepted = teamA.every((p) => p.preAccepted) && teamB.every((p) => p.preAccepted);
    const initStatus = allAccepted ? 'veto' : 'ready';
    const initDeadline = c.now + (allAccepted ? BAN_SEC : READY_SEC);

    const matchCode = newCode(8);
    const partyCodes = cand.chosen.map((g) => g.code);
    const qMarks = partyCodes.map(() => '?').join(',');
    const guardSql = `EXISTS (SELECT 1 FROM queue_state WHERE id = 1 AND rev = ?)
      AND (SELECT count(*) FROM queue_parties WHERE queued = 1 AND code IN (${qMarks})) = ?`;
    const guard = [qs.rev, ...partyCodes, partyCodes.length];

    const stmts = [
      [`INSERT INTO queue_matches (code, mode, team_size, map_count, status, cap_a, cap_b, turn_side, phase, bans, deadline, rev, created, updated)
        SELECT ?, ?, ?, ?, ?, ?, ?, 'a', 'ban', '[]', ?, 1, ?, ? WHERE ${guardSql}`,
        matchCode, cand.mode, cand.teamSize, cand.mapCount, initStatus, capA.id, capB.id, initDeadline, c.now, c.now, ...guard],
    ];
    for (const [side, list] of [['a', teamA], ['b', teamB]]) {
      for (const p of list) {
        stmts.push([`INSERT INTO queue_match_players (match_code, user_id, party_code, side, rating, accepted, orig_queued_at)
          SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${guardSql}`,
          matchCode, p.id, p.party_code, side, p.rating, p.preAccepted ? 1 : 0, p.orig_queued_at, ...guard]);
      }
    }
    stmts.push([`UPDATE queue_parties SET queued = 0, pop_now = 0, updated = ?
      WHERE code IN (${qMarks}) AND ${guardSql}`, c.now, ...partyCodes, ...guard]);
    stmts.push([`UPDATE queue_members SET pop_now = 0
      WHERE party_code IN (${qMarks}) AND ${guardSql}`, ...partyCodes, ...guard]);
    stmts.push(['UPDATE queue_state SET grace_key = NULL, grace_until = NULL, rev = rev + 1 WHERE id = 1 AND rev = ?', qs.rev]);

    const res = await c.db.batch(stmts);
    if (res[res.length - 1]?.meta?.changes !== 1) continue; // lost race; loop and re-check
  }
  return null;
}

// ---------- serialize response (strict privacy guarantees!)
async function buildState(c, graceInfo = null) {
  const meId = c.user?.id || null;
  const [groups, activeMatchesRow, cooldownRow, myMember, activeMatchRow, recentLive, recentAbort] = await Promise.all([
    loadActiveQueuedGroups(c),
    c.db.one("SELECT count(*) AS n FROM queue_matches WHERE status IN ('ready', 'veto')"),
    meId ? c.db.one('SELECT until, reason FROM queue_cooldowns WHERE user_id = ? AND until > ?', meId, c.now) : null,
    meId ? c.db.one('SELECT party_code, pop_now FROM queue_members WHERE user_id = ?', meId) : null,
    meId ? c.db.one(`SELECT m.*, p.side AS my_side, p.accepted AS my_accepted
      FROM queue_match_players p JOIN queue_matches m ON m.code = p.match_code
      WHERE p.user_id = ? AND m.status IN ('ready', 'veto') ORDER BY m.created DESC LIMIT 1`, meId) : null,
    meId ? c.db.one(`SELECT m.code, m.mode, m.team_size, m.map_count, m.final_map, m.final_map_b, m.final_map_c, m.mix_code, m.updated
      FROM queue_match_players p JOIN queue_matches m ON m.code = p.match_code
      JOIN mixes x ON x.code = m.mix_code
      WHERE p.user_id = ? AND m.status = 'live' AND x.status = 'started'
      ORDER BY m.updated DESC LIMIT 1`, meId) : null,
    meId ? c.db.one(`SELECT m.code, m.updated, p.accepted
      FROM queue_match_players p JOIN queue_matches m ON m.code = p.match_code
      WHERE p.user_id = ? AND m.status = 'aborted' AND m.updated >= ?
      ORDER BY m.updated DESC LIMIT 1`, meId, c.now - 20) : null,
  ]);

  // Anonymous aggregate counts ONLY (never expose queued player identities!)
  const byMode = { default: 0, realism: 0 };
  const bySize = { 2: 0, 3: 0, 4: 0, 5: 0 };
  const byFormat = { 1: 0, 2: 0, 3: 0 };
  let total = 0;
  for (const g of groups) {
    total += g.size;
    for (const m of g.modes) byMode[m] += g.size;
    for (const s of g.sizes) bySize[s] += g.size;
    for (const f of g.formats) byFormat[f] += g.size;
  }

  // Viewer's own party (only shown to party members!)
  let party = null;
  if (myMember) {
    const p = await c.db.one('SELECT * FROM queue_parties WHERE code = ?', myMember.party_code);
    if (p) {
      const mems = await c.db.all(`SELECT m.user_id AS id, m.joined, u.nick, u.country,
          (SELECT player_id FROM claims WHERE user_id = u.id ORDER BY created, player_id LIMIT 1) AS player
        FROM queue_members m JOIN users u ON u.id = m.user_id
        WHERE m.party_code = ? AND u.banned = 0 ORDER BY m.joined ASC, m.user_id ASC`, p.code);
      if (p.shared || p.queued || mems.length > 1) {
        party = {
          code: p.code,
          shared: !!p.shared,
          leader: p.leader_id,
          is_leader: p.leader_id === meId,
          queued: !!p.queued,
          queued_at: p.queued_at,
          pop_now: !!myMember.pop_now,
          modes: p.modes.split(',').filter((x) => Object.hasOwn(MODES, x)),
          sizes: p.sizes.split(',').map(Number).filter((n) => QUEUE_SIZES.includes(n)),
          formats: String(p.formats || '1,2,3').split(',').map(Number).filter((n) => QUEUE_FORMATS.includes(n)),
          members: mems.map((m) => ({ id: m.id, nick: m.nick, country: m.country, player: m.player || `user:${m.id}` })),
        };
      }
    }
  }

  // Active match serialization with STRICT blind-match privacy:
  // - 'ready': NO names at all, only anonymous accepted count!
  // - 'veto': ONLY teammates' names; opponents are hidden completely until live!
  let match = null;
  if (activeMatchRow) {
    const mp = await c.db.all(`SELECT p.user_id AS id, p.side, p.accepted, p.rating, u.nick, u.country
      FROM queue_match_players p JOIN users u ON u.id = p.user_id
      WHERE p.match_code = ? ORDER BY p.rating DESC, p.user_id ASC`, activeMatchRow.code);
    const mapCount = activeMatchRow.map_count || 1;
    if (activeMatchRow.status === 'ready') {
      match = {
        code: activeMatchRow.code,
        status: 'ready',
        mode: activeMatchRow.mode,
        mode_label: MODES[activeMatchRow.mode] || activeMatchRow.mode,
        team_size: activeMatchRow.team_size,
        map_count: mapCount,
        total: mp.length,
        accepted_count: mp.filter((x) => x.accepted === 1).length,
        me_accepted: activeMatchRow.my_accepted === 1,
        deadline: activeMatchRow.deadline,
        remaining: Math.max(0, activeMatchRow.deadline - c.now),
        rev: activeMatchRow.rev,
      };
    } else if (activeMatchRow.status === 'veto') {
      const bans = JSON.parse(activeMatchRow.bans || '[]');
      const bannedSet = new Set(bans.map((b) => b.map));
      const mySide = activeMatchRow.my_side;
      const myCap = mySide === 'a' ? activeMatchRow.cap_a : activeMatchRow.cap_b;
      const isMultiMap = mapCount >= 2;
      let turnBansLeft = 0;
      if (activeMatchRow.phase === 'ban') {
        if (isMultiMap) {
          turnBansLeft = 1;
        } else {
          for (let i = bans.length; i < VETO_BAN_ORDER.length && VETO_BAN_ORDER[i] === activeMatchRow.turn_side; i += 1) {
            turnBansLeft += 1;
          }
          if (!turnBansLeft) turnBansLeft = 1;
        }
      }
      match = {
        code: activeMatchRow.code,
        status: 'veto',
        mode: activeMatchRow.mode,
        mode_label: MODES[activeMatchRow.mode] || activeMatchRow.mode,
        team_size: activeMatchRow.team_size,
        map_count: mapCount,
        phase: activeMatchRow.phase, // 'ban', 'pick', or 'side'
        my_side: mySide,
        is_captain: myCap === meId,
        turn_side: activeMatchRow.turn_side,
        my_turn: myCap === meId && activeMatchRow.turn_side === mySide,
        turn_bans_left: turnBansLeft,
        ban_order: isMultiMap ? ['a', 'b'] : VETO_BAN_ORDER,
        bans,
        maps_left: QUEUE_MAPS.filter((m) => !bannedSet.has(m) && (activeMatchRow.phase !== 'pick' || m !== activeMatchRow.final_map)),
        final_map: activeMatchRow.final_map,
        final_map_b: activeMatchRow.final_map_b || null,
        final_map_c: activeMatchRow.final_map_c || null,
        teammates: mp.filter((x) => x.side === mySide).map((x) => ({
          id: x.id, nick: x.nick, country: x.country, rating: x.rating, captain: x.id === myCap,
        })),
        opponent_count: activeMatchRow.team_size,
        deadline: activeMatchRow.deadline,
        remaining: Math.max(0, activeMatchRow.deadline - c.now),
        rev: activeMatchRow.rev,
      };
    }
  }

  // Grace info shown ONLY when viewer's queued party is part of the held candidate
  let grace = null;
  if (graceInfo && party?.queued && graceInfo.chosenCodes.has(party.code)) {
    grace = {
      mode: graceInfo.mode,
      mode_label: MODES[graceInfo.mode] || graceInfo.mode,
      team_size: graceInfo.team_size,
      map_count: graceInfo.map_count || 1,
      until: graceInfo.until,
      remaining: Math.max(0, graceInfo.until - c.now),
      votes: graceInfo.votes,
      needed: graceInfo.needed,
      my_vote: !!myMember?.pop_now,
    };
  }

  return {
    now: c.now,
    counts: { total, by_mode: byMode, by_size: bySize, by_format: byFormat, active_matches: activeMatchesRow?.n || 0 },
    party,
    grace,
    cooldown: cooldownRow ? { until: cooldownRow.until, remaining: Math.max(0, cooldownRow.until - c.now), reason: cooldownRow.reason } : null,
    match,
    live_mix: recentLive ? {
      code: recentLive.code, mix_code: recentLive.mix_code, mode: recentLive.mode,
      mode_label: MODES[recentLive.mode] || recentLive.mode, team_size: recentLive.team_size,
      map_count: recentLive.map_count || 1,
      map: recentLive.final_map, map_b: recentLive.final_map_b || null, map_c: recentLive.final_map_c || null, updated: recentLive.updated,
    } : null,
    recent_abort: recentAbort ? {
      code: recentAbort.code, you_missed: recentAbort.accepted !== 1, requeued: !!party?.queued, at: recentAbort.updated,
    } : null,
    modes: MODES,
    sizes: QUEUE_SIZES,
    formats: QUEUE_FORMATS,
    maps: QUEUE_MAPS,
  };
}

// ---------- helper guards
async function ensureNotInActiveMatch(c, userId) {
  const m = await c.db.one(`SELECT m.code FROM queue_match_players p JOIN queue_matches m ON m.code = p.match_code
    WHERE p.user_id = ? AND m.status IN ('ready', 'veto')`, userId);
  if (m) fail('Finish or decline your current match first.', 409);
}

async function createPartyRow(c, userId, { shared = 0, modes = ['default'], sizes = [2, 3, 4], formats = DEFAULT_FORMATS, queued = 0 } = {}) {
  for (let i = 0; i < 6; i += 1) {
    const code = newCode(6);
    const ok = await c.db.run(`INSERT OR IGNORE INTO queue_parties (code, leader_id, shared, modes, sizes, formats, queued, queued_at, pop_now, created, updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      code, userId, shared ? 1 : 0, modes.join(','), sizes.join(','), formats.join(','), queued ? 1 : 0, queued ? c.now : null, c.now, c.now);
    if (ok) {
      await c.db.run('INSERT OR REPLACE INTO queue_members (user_id, party_code, joined, seen) VALUES (?, ?, ?, ?)', userId, code, c.now, c.now);
      return code;
    }
  }
  fail('Could not start party. Try again.', 500);
}

async function dropFromParty(c, userId, onlyUnqueueIfShared = false) {
  const mem = await c.db.one('SELECT party_code FROM queue_members WHERE user_id = ?', userId);
  if (!mem) return;
  const party = await c.db.one('SELECT * FROM queue_parties WHERE code = ?', mem.party_code);
  if (!party) {
    await c.db.run('DELETE FROM queue_members WHERE user_id = ?', userId);
    return;
  }
  if (onlyUnqueueIfShared && party.shared) {
    if (party.queued) {
      await c.db.batch([
        ['UPDATE queue_parties SET queued = 0, pop_now = 0, updated = ? WHERE code = ?', c.now, party.code],
        ['UPDATE queue_members SET pop_now = 0 WHERE party_code = ?', party.code],
        ['UPDATE queue_state SET rev = rev + 1 WHERE id = 1'],
      ]);
    }
    return;
  }
  await c.db.run('DELETE FROM queue_members WHERE user_id = ?', userId);
  const rest = await c.db.all('SELECT user_id FROM queue_members WHERE party_code = ? ORDER BY joined ASC, user_id ASC', party.code);
  if (!rest.length) {
    await c.db.batch([
      ['DELETE FROM queue_parties WHERE code = ?', party.code],
      ['UPDATE queue_state SET rev = rev + 1 WHERE id = 1'],
    ]);
    return;
  }
  const nextLeader = party.leader_id === userId ? rest[0].user_id : party.leader_id;
  await c.db.batch([
    ['UPDATE queue_parties SET leader_id = ?, queued = 0, pop_now = 0, updated = ? WHERE code = ?', nextLeader, c.now, party.code],
    ['UPDATE queue_members SET pop_now = 0 WHERE party_code = ?', party.code],
    ['UPDATE queue_state SET rev = rev + 1 WHERE id = 1'],
  ]);
}

// Called from mix.js when a user creates or joins a custom open lobby so they aren't double-booked.
export async function leaveSearch(c, userId) {
  await dropFromParty(c, userId, true);
}

// Called from account.js (delete) and admin.js (ban).
export async function cleanupUser(c, userId, deleted = false) {
  await dropFromParty(c, userId, false);
  const activeMatches = await c.db.all(`SELECT m.* FROM queue_match_players p JOIN queue_matches m ON m.code = p.match_code
    WHERE p.user_id = ? AND m.status IN ('ready', 'veto')`, userId);
  for (const m of activeMatches) {
    if (m.status === 'ready') {
      await abortReadyMatch(c, m, userId);
    } else {
      const players = await c.db.all('SELECT * FROM queue_match_players WHERE match_code = ?', m.code);
      const stmts = [];
      const requeued = new Set();
      for (const p of players) {
        if (p.user_id === userId || requeued.has(p.party_code)) continue;
        requeued.add(p.party_code);
        stmts.push(['UPDATE queue_parties SET queued = 1, queued_at = ?, pop_now = 0, updated = ? WHERE code = ?', p.orig_queued_at, c.now, p.party_code]);
        stmts.push(['UPDATE queue_members SET seen = ?, pop_now = 0 WHERE party_code = ?', c.now, p.party_code]);
      }
      stmts.push(["UPDATE queue_matches SET status = 'aborted', rev = rev + 1, updated = ? WHERE code = ? AND status = 'veto'", c.now, m.code]);
      stmts.push(['UPDATE queue_state SET rev = rev + 1 WHERE id = 1']);
      await c.db.batch(stmts);
    }
  }
  if (deleted) {
    await c.db.batch([
      ['DELETE FROM queue_cooldowns WHERE user_id = ?', userId],
      ['DELETE FROM queue_match_players WHERE user_id = ?', userId],
    ]);
  }
}

// Called from worker.scheduled() hourly cron.
export async function tidy(c) {
  await pruneStale(c);
  await advanceExpiredMatches(c);
  await c.db.batch([
    ['DELETE FROM queue_parties WHERE queued = 0 AND updated < ?', c.now - PARTY_TTL],
    ["DELETE FROM queue_matches WHERE status IN ('live', 'aborted') AND updated < ?", c.now - MATCH_TTL],
    ['DELETE FROM queue_cooldowns WHERE until <= ?', c.now],
  ]);
}

// ---------- API endpoints
export async function status(c) {
  // Prune stale entries BEFORE heartbeating so a returning AFK user does not resurrect an expired queue entry.
  await pruneStale(c);
  if (c.user?.ready) {
    const mine = await c.db.one('SELECT seen FROM queue_members WHERE user_id = ?', c.user.id);
    if (mine && c.now - mine.seen >= SEEN_STEP) {
      await c.db.run('UPDATE queue_members SET seen = ? WHERE user_id = ?', c.now, c.user.id);
    }
  }
  await advanceExpiredMatches(c);
  const grace = await tryMatch(c, false);
  return buildState(c, grace);
}

export async function join(c) {
  await pruneStale(c);
  await advanceExpiredMatches(c);
  await ensureNotInActiveMatch(c, c.user.id);

  const mem = await c.db.one('SELECT party_code FROM queue_members WHERE user_id = ?', c.user.id);
  const existing = mem ? await c.db.one('SELECT * FROM queue_parties WHERE code = ?', mem.party_code) : null;

  if (existing) {
    const mems = await c.db.all(`SELECT m.user_id AS id, u.nick FROM queue_members m JOIN users u ON u.id = m.user_id
      WHERE m.party_code = ? AND u.banned = 0 ORDER BY m.joined ASC`, existing.code);
    if (existing.leader_id !== c.user.id && mems.length > 1) fail('Only the party leader can start the queue.', 403);
    const modes = c.body.modes !== undefined ? parseModes(c.body.modes) : parseModes(existing.modes);
    const sizes = c.body.sizes !== undefined ? parseSizes(c.body.sizes, mems.length) : parseSizes(existing.sizes, mems.length);
    const formats = c.body.formats !== undefined ? parseFormats(c.body.formats) : parseFormats(existing.formats || '1,2,3');
    const ids = mems.map((m) => m.id);
    // Check cooldowns & active matches for all party members
    const [busy, cools] = await Promise.all([
      c.db.all(`SELECT p.user_id FROM queue_match_players p JOIN queue_matches m ON m.code = p.match_code
        WHERE m.status IN ('ready', 'veto') AND p.user_id IN (${ids.map(() => '?')})`, ...ids),
      c.db.all(`SELECT user_id, until FROM queue_cooldowns WHERE until > ? AND user_id IN (${ids.map(() => '?')})`, c.now, ...ids),
    ]);
    if (busy.length) fail('A party member is already in an active match.', 409);
    if (cools.length) {
      const first = cools[0];
      const who = mems.find((m) => m.id === first.user_id)?.nick || 'A party member';
      const secs = Math.max(1, first.until - c.now);
      fail(first.user_id === c.user.id
        ? `Queue cooldown: try again in ${secs}s.`
        : `${who} has a queue cooldown (${secs}s left).`, 429);
    }
    for (const m of mems) await leaveOtherOpen(c, m.id);
    await c.db.batch([
      ['UPDATE queue_parties SET modes = ?, sizes = ?, formats = ?, queued = 1, queued_at = coalesce(CASE WHEN queued = 1 THEN queued_at END, ?), pop_now = 0, updated = ? WHERE code = ?',
        modes.join(','), sizes.join(','), formats.join(','), c.now, c.now, existing.code],
      ['UPDATE queue_members SET seen = ?, pop_now = 0 WHERE party_code = ?', c.now, existing.code],
      ['UPDATE queue_state SET rev = rev + 1 WHERE id = 1'],
    ]);
  } else {
    const cool = await c.db.one('SELECT until FROM queue_cooldowns WHERE user_id = ? AND until > ?', c.user.id, c.now);
    if (cool) fail(`Queue cooldown: try again in ${Math.max(1, cool.until - c.now)}s.`, 429);
    const modes = parseModes(c.body.modes ?? ['default']);
    const sizes = parseSizes(c.body.sizes ?? [2, 3, 4], 1);
    const formats = parseFormats(c.body.formats ?? DEFAULT_FORMATS);
    await leaveOtherOpen(c, c.user.id);
    await createPartyRow(c, c.user.id, { shared: 0, modes, sizes, formats, queued: 1 });
    await c.db.run('UPDATE queue_state SET rev = rev + 1 WHERE id = 1');
  }

  const grace = await tryMatch(c, true, c.user.id);
  return buildState(c, grace);
}

export async function leave(c) {
  await ensureNotInActiveMatch(c, c.user.id);
  await dropFromParty(c, c.user.id, true);
  const grace = await tryMatch(c, false);
  return buildState(c, grace);
}

export async function popNow(c) {
  await pruneStale(c);
  await advanceExpiredMatches(c);
  const mem = await c.db.one('SELECT party_code, pop_now FROM queue_members WHERE user_id = ?', c.user.id);
  if (!mem) fail('Join the queue first.', 400);
  const p = await c.db.one('SELECT * FROM queue_parties WHERE code = ? AND queued = 1', mem.party_code);
  if (!p) fail('You are not currently searching in the queue.', 400);
  const next = c.body.vote === undefined ? (mem.pop_now ? 0 : 1) : (c.body.vote ? 1 : 0);
  await c.db.batch([
    ['UPDATE queue_members SET pop_now = ?, seen = ? WHERE user_id = ?', next, c.now, c.user.id],
    ['UPDATE queue_parties SET updated = ? WHERE code = ?', c.now, p.code],
    ['UPDATE queue_state SET rev = rev + 1 WHERE id = 1'],
  ]);
  const grace = await tryMatch(c, false, next ? c.user.id : null);
  return buildState(c, grace);
}

export async function party(c) {
  await pruneStale(c);
  await advanceExpiredMatches(c);
  const action = String(c.body.action || '');
  if (action === 'create') {
    await ensureNotInActiveMatch(c, c.user.id);
    const mem = await c.db.one('SELECT party_code FROM queue_members WHERE user_id = ?', c.user.id);
    if (mem) {
      await c.db.run('UPDATE queue_parties SET shared = 1, updated = ? WHERE code = ?', c.now, mem.party_code);
      await c.db.run('UPDATE queue_members SET seen = ? WHERE user_id = ?', c.now, c.user.id);
    } else {
      const modes = c.body.modes ? parseModes(c.body.modes) : ['default'];
      const sizes = c.body.sizes ? parseSizes(c.body.sizes, 1) : [2, 3, 4];
      const formats = c.body.formats ? parseFormats(c.body.formats) : DEFAULT_FORMATS;
      await createPartyRow(c, c.user.id, { shared: 1, modes, sizes, formats, queued: 0 });
    }
    return buildState(c, null);
  }
  if (action === 'join') {
    await ensureNotInActiveMatch(c, c.user.id);
    const code = readCode(c.body.code, 'Party not found.');
    const target = await c.db.one('SELECT * FROM queue_parties WHERE code = ? AND shared = 1', code);
    if (!target) fail('Party not found or closed.', 404);
    const mems = await c.db.all('SELECT user_id FROM queue_members WHERE party_code = ?', code);
    if (mems.some((m) => m.user_id === c.user.id)) return buildState(c, null);
    if (mems.length >= MAX_PARTY) fail(`This party is full (max ${MAX_PARTY} players).`, 409);
    const busy = await c.db.one(`SELECT 1 FROM queue_match_players p JOIN queue_matches m ON m.code = p.match_code
      WHERE m.status IN ('ready', 'veto') AND p.party_code = ?`, code);
    if (busy) fail('This party is already in a match.', 409);

    await dropFromParty(c, c.user.id, false);
    const newCount = mems.length + 1;
    const keptSizes = target.sizes.split(',').map(Number).filter((n) => QUEUE_SIZES.includes(n) && n >= newCount);
    const nextSizes = keptSizes.length ? keptSizes : QUEUE_SIZES.filter((n) => n >= newCount);
    await c.db.batch([
      ['INSERT OR REPLACE INTO queue_members (user_id, party_code, joined, seen, pop_now) VALUES (?, ?, ?, ?, 0)', c.user.id, code, c.now, c.now],
      ['UPDATE queue_members SET pop_now = 0 WHERE party_code = ?', code],
      ['UPDATE queue_parties SET sizes = ?, queued = 0, pop_now = 0, updated = ? WHERE code = ?', nextSizes.join(','), c.now, code],
      ['UPDATE queue_state SET rev = rev + 1 WHERE id = 1'],
    ]);
    return buildState(c, null);
  }
  if (action === 'leave') {
    await ensureNotInActiveMatch(c, c.user.id);
    await dropFromParty(c, c.user.id, false);
    const grace = await tryMatch(c, false);
    return buildState(c, grace);
  }
  if (action === 'kick') {
    await ensureNotInActiveMatch(c, c.user.id);
    const who = int(c.body.user, 'The player', 1, 1e12);
    if (who === c.user.id) fail('Use Leave party instead.');
    const mem = await c.db.one('SELECT party_code FROM queue_members WHERE user_id = ?', c.user.id);
    const p = mem ? await c.db.one('SELECT * FROM queue_parties WHERE code = ?', mem.party_code) : null;
    if (!p || p.leader_id !== c.user.id) fail('Only the party leader can remove members.', 403);
    const done = await c.db.run('DELETE FROM queue_members WHERE party_code = ? AND user_id = ?', p.code, who);
    if (!done) fail('That player is not in your party.', 404);
    await c.db.batch([
      ['UPDATE queue_parties SET queued = 0, pop_now = 0, updated = ? WHERE code = ?', c.now, p.code],
      ['UPDATE queue_members SET pop_now = 0 WHERE party_code = ?', p.code],
      ['UPDATE queue_state SET rev = rev + 1 WHERE id = 1'],
    ]);
    return buildState(c, null);
  }
  if (action === 'prefs') {
    await ensureNotInActiveMatch(c, c.user.id);
    const mem = await c.db.one('SELECT party_code FROM queue_members WHERE user_id = ?', c.user.id);
    const p = mem ? await c.db.one('SELECT * FROM queue_parties WHERE code = ?', mem.party_code) : null;
    if (!p || p.leader_id !== c.user.id) fail('Only the party leader can change preferences.', 403);
    const count = (await c.db.one('SELECT count(*) AS n FROM queue_members WHERE party_code = ?', p.code)).n;
    const modes = c.body.modes !== undefined ? parseModes(c.body.modes) : parseModes(p.modes);
    const sizes = c.body.sizes !== undefined ? parseSizes(c.body.sizes, count) : parseSizes(p.sizes, count);
    const formats = c.body.formats !== undefined ? parseFormats(c.body.formats) : parseFormats(p.formats || '1,2,3');
    await c.db.batch([
      ['UPDATE queue_parties SET modes = ?, sizes = ?, formats = ?, pop_now = 0, updated = ? WHERE code = ?', modes.join(','), sizes.join(','), formats.join(','), c.now, p.code],
      ['UPDATE queue_members SET pop_now = 0 WHERE party_code = ?', p.code],
      ['UPDATE queue_members SET seen = ? WHERE user_id = ?', c.now, c.user.id],
      ['UPDATE queue_state SET rev = rev + 1 WHERE id = 1'],
    ]);
    const grace = p.queued ? await tryMatch(c, false, c.user.id) : null;
    return buildState(c, grace);
  }
  fail('Unknown party action.');
}

export async function accept(c) {
  await advanceExpiredMatches(c);
  const code = readCode(c.body.match, 'Match not found.');
  const match = await c.db.one('SELECT * FROM queue_matches WHERE code = ?', code);
  if (!match) fail('Match not found.', 404);
  const mine = await c.db.one('SELECT * FROM queue_match_players WHERE match_code = ? AND user_id = ?', code, c.user.id);
  if (!mine) fail('You are not in this match.', 403);
  if (match.status !== 'ready') return buildState(c, null);

  if (!c.body.accept) {
    await abortReadyMatch(c, match, c.user.id);
    const grace = await tryMatch(c, false);
    return buildState(c, grace);
  }

  await c.db.batch([
    ["UPDATE queue_match_players SET accepted = 1 WHERE match_code = ? AND user_id = ? AND accepted = 0 AND EXISTS (SELECT 1 FROM queue_matches WHERE code = ? AND status = 'ready')",
      code, c.user.id, code],
    [`UPDATE queue_matches
      SET status = CASE WHEN NOT EXISTS (SELECT 1 FROM queue_match_players WHERE match_code = ? AND accepted <> 1) THEN 'veto' ELSE 'ready' END,
          phase = CASE WHEN NOT EXISTS (SELECT 1 FROM queue_match_players WHERE match_code = ? AND accepted <> 1) THEN 'ban' ELSE phase END,
          turn_side = CASE WHEN NOT EXISTS (SELECT 1 FROM queue_match_players WHERE match_code = ? AND accepted <> 1) THEN 'a' ELSE turn_side END,
          deadline = CASE WHEN NOT EXISTS (SELECT 1 FROM queue_match_players WHERE match_code = ? AND accepted <> 1) THEN ? ELSE deadline END,
          rev = rev + 1, updated = ?
      WHERE code = ? AND status = 'ready'`,
      code, code, code, code, c.now + BAN_SEC, c.now, code],
  ]);
  return buildState(c, null);
}

export async function veto(c) {
  await advanceExpiredMatches(c);
  const code = readCode(c.body.match, 'Match not found.');
  const match = await c.db.one('SELECT * FROM queue_matches WHERE code = ?', code);
  if (!match) fail('Match not found.', 404);
  const mine = await c.db.one('SELECT * FROM queue_match_players WHERE match_code = ? AND user_id = ?', code, c.user.id);
  if (!mine) fail('You are not in this match.', 403);
  if (match.status !== 'veto') return buildState(c, null);

  const turnCap = match.turn_side === 'a' ? match.cap_a : match.cap_b;
  if (turnCap !== c.user.id) fail('Wait for the active captain to choose.', 403);

  const bans = JSON.parse(match.bans || '[]');
  const bannedSet = new Set(bans.map((b) => b.map));
  const isMultiMap = (match.map_count || 1) >= 2;
  if (match.phase === 'ban') {
    const map = String(c.body.map || '').trim();
    if (!QUEUE_MAPS.includes(map) || bannedSet.has(map)) fail('Pick an available map to ban.');
    const nextBans = [...bans, { map, side: match.turn_side, auto: false }];
    if (isMultiMap) {
      if (nextBans.length >= 2) {
        await c.db.run(`UPDATE queue_matches SET bans = ?, phase = 'pick', turn_side = 'a', deadline = ?, rev = rev + 1, updated = ?
          WHERE code = ? AND status = 'veto' AND rev = ?`,
          JSON.stringify(nextBans), c.now + BAN_SEC, c.now, code, match.rev);
      } else {
        await c.db.run(`UPDATE queue_matches SET bans = ?, turn_side = 'b', deadline = ?, rev = rev + 1, updated = ?
          WHERE code = ? AND status = 'veto' AND rev = ?`,
          JSON.stringify(nextBans), c.now + BAN_SEC, c.now, code, match.rev);
      }
      return buildState(c, null);
    }
    const remain = QUEUE_MAPS.filter((m) => !bannedSet.has(m) && m !== map);
    if (remain.length === 1) {
      const sideTurn = match.turn_side === 'a' ? 'b' : 'a';
      await c.db.run(`UPDATE queue_matches SET bans = ?, final_map = ?, phase = 'side', turn_side = ?, deadline = ?, rev = rev + 1, updated = ?
        WHERE code = ? AND status = 'veto' AND rev = ?`,
        JSON.stringify(nextBans), remain[0], sideTurn, c.now + SIDE_SEC, c.now, code, match.rev);
    } else {
      const nextTurn = vetoTurnAt(nextBans.length);
      await c.db.run(`UPDATE queue_matches SET bans = ?, turn_side = ?, deadline = ?, rev = rev + 1, updated = ?
        WHERE code = ? AND status = 'veto' AND rev = ?`,
        JSON.stringify(nextBans), nextTurn, c.now + BAN_SEC, c.now, code, match.rev);
    }
    return buildState(c, null);
  }

  if (match.phase === 'pick') {
    const map = String(c.body.map || '').trim();
    if (!QUEUE_MAPS.includes(map) || bannedSet.has(map) || map === match.final_map) fail('Pick an available map to play.');
    if (!match.final_map) {
      await c.db.run(`UPDATE queue_matches SET final_map = ?, turn_side = 'b', deadline = ?, rev = rev + 1, updated = ?
        WHERE code = ? AND status = 'veto' AND rev = ?`,
        map, c.now + BAN_SEC, c.now, code, match.rev);
    } else {
      const decider = match.map_count === 3
        ? (QUEUE_MAPS.find((mp) => !bannedSet.has(mp) && mp !== match.final_map && mp !== map) || '')
        : '';
      await finalizeVetoToMix(c, match, match.final_map, map, decider, null, match.bans || '[]');
    }
    return buildState(c, null);
  }

  // phase === 'side' (active captain picks their team's starting side: 'allies' or 'axis')
  const pickedSide = String(c.body.side || '').toLowerCase();
  if (pickedSide !== 'allies' && pickedSide !== 'axis') fail('Pick Allies or Axis.');
  const sideA = match.turn_side === 'a' ? pickedSide : (pickedSide === 'allies' ? 'axis' : 'allies');
  await finalizeVetoToMix(c, match, match.final_map || QUEUE_MAPS[0], '', '', sideA, match.bans || '[]');
  return buildState(c, null);
}
