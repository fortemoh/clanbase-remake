// What a link to a page shows when it's shared, on Discord and Facebook for two: a title, a few words and a picture, which is
// the banner for the front page and Log in, and the CB emblem for the others (both by tools/preview_images.py).
// The pages are drawn in the browser, which those apps don't do, so they get the same page with these tags.
// Only what everyone can see on the page itself goes in.
import * as account from './account.js';
import * as clans from './clans.js';
import * as forum from './forum.js';
import * as mix from './mix.js';
import * as wars from './wars.js';
import { LADDERS, archiveClan, archivePlayer, landOf, archiveData, db, now } from './lib.js';

export const isPreviewer = (req) => /bot\b|facebookexternalhit|whatsapp|embedly|mastodon|skypeuripreview/i.test(req.headers.get('user-agent') || '');

const GAMES = { aa: 'Allied Assault', sh: 'Spearhead' };
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const day = (d) => { const [y, m, dd] = (d || '').slice(0, 10).split('-').map(Number); return m ? `${dd} ${MONTHS[m - 1]} ${y}` : ''; };
const count = (n, one, many = `${one}s`) => (n ? `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}` : '');
const dots = (...parts) => parts.filter(Boolean).join(' · ');
const some = (names, max) => names.slice(0, max).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '');
const clanMatches = (C) => {
  const saved = new Map();
  (C.matches || []).forEach((m) => { const k = String(m[2] ?? m[10]); saved.set(k, (saved.get(k) || 0) + 1); });
  let total = 0;
  (C.ladders || []).forEach((l) => {
    const k = String(l[0]), st = l[5] != null ? (l[5] || 0) + (l[6] || 0) + (l[7] || 0) : 0;
    total += Math.max(saved.get(k) || 0, st);
    saved.delete(k);
  });
  saved.forEach((n) => { total += n; });
  return total;
};

const HOME = ['ClanBase is back for Medal of Honor', 'Reclaim your old account and clans, and play ladder wars again. With the old ladders, cups, clans and forums of Allied Assault and Spearhead, 2002–2013.'];
const PICTURES = 4; // raised when a picture changes: apps keep one by its address
// First, second and third place, short; a lower league's keeps its words
const medal = (line) => line.replace(/^(?:(Winner|Nr 1|1\.)|(Second place|Nr 2|2\.)|(?:Third place|Nr 3|3\.)) (?!(?:second|third|fourth) league)/, (_, first, second) => (first ? '🥇 ' : second ? '🥈 ' : '🥉 '));
const FIXED = {
  '/': HOME,
  '/account': ['Log in to ClanBase', 'Log in with Discord, pick the player you were and take back your old clan, or start a new one.'],
  '/allied-assault': ['Allied Assault', 'Ladders and cups on ClanBase.'],
  '/spearhead': ['Spearhead', 'Ladders and cups on ClanBase.'],
  '/search': ['Clans and players', 'Find a clan or a player from Allied Assault or Spearhead.'],
  '/forum': ['Allied Assault forum', 'The old ClanBase forum, open again.'],
  '/forum/spearhead': ['Spearhead forum', 'The old ClanBase forum, open again.'],
  '/mix': ['Mix — Allied Assault', 'Join or start an Allied Assault Objective Default or Realism mix.'],
};

// A clan that is back, or new here
async function live(c, { clan, members, former, added, ladders, placed, heirs }) {
  // An old clan's archived members count too, back on the site or not, as on its page (league.js)
  const gone = new Set([...former, ...members.flatMap((m) => m.players)]);
  const C = clan.old && await archiveClan(c, clan.id);
  const isFormer = clans.formerIn(C, placed, heirs); // who only was a member once doesn't
  const old = ((C && C.roster) || []).map(clans.idOf).concat(added.map((p) => p.player)).filter((x, i, all) => !gone.has(x) && !isFormer(x) && all.indexOf(x) === i);
  return [clan.name, [
    dots(clan.country, count(members.length + old.length, 'member')),
    ...ladders.filter((s) => s.active && LADDERS[s.lid]).map((s) => `${LADDERS[s.lid].name}: ${s.rating.toLocaleString('de-DE')}`),
    ...((C && C.cup?.title) || '').split('\n').slice(0, 4),
  ]];
}

// [title, description] by the first part of the address; null when there is no such page
const PAGES = {
  async player(c, id) {
    const old = id[0] !== 'u' && await archivePlayer(c, id[0] === 'p' ? `pid:${id.slice(1)}` : `hid:${id}`);
    if (!old && id[0] !== 'u') return null;
    const { user, clans: plays, left, nick, also, moved, hidden = [] } = await account.player({ ...c, url: new URL(`/?id=${old ? old.id : `user:${id.slice(1)}`}`, c.url) });
    const today = plays?.filter((k) => !hidden.includes(k.id)); // what they put away on their page is not told here
    if (moved) return this.player(c, moved.replace('hid:', '').replace('pid:', 'p')); // one of several old pages of the same player
    if (!old && !user) return null;
    const more = await Promise.all((also || []).map(async (x) => ((await archivePlayer(c, x.id))?.clans || []).filter((k) => !x.left.includes(k.cid))));
    const were = old ? [...new Map([...old.clans.filter((k) => !left.includes(k.cid)), ...more.flat()].map((k) => [k.cid, k])).values()].filter((k) => !hidden.includes(k.cid)) : [];
    return [user?.nick || nick || old.nick, [
      dots(user ? user.country : await landOf(c, old), old && count(were.length, 'clan')),
      today?.length && `Plays for ${some(today.map((k) => k.name), 3)}`,
      were.length && `Clans: ${some(were.map((k) => k.clan), 6)}`,
    ]];
  },
  async clan(c, id, view) {
    const cid = Number(id);
    const now = !view && await clans.show(c, cid).catch(() => null);
    if (now && !now.clan.killed && (now.members.length || !now.clan.old)) return live(c, now);
    const C = await archiveClan(c, cid);
    if (!C) return null;
    const row = await c.db.one('SELECT name, country, removed FROM clans WHERE id = ?', C.id);
    if (row?.removed === 1) return null;
    const { name, country } = row && [0, 3].includes(row.removed) ? row : C; // renamed here, as on its page
    return [view ? `${name}: ${view}` : name, [
      dots(country, C.games?.map((g) => GAMES[g]).filter(Boolean).join(' and '), count(clanMatches(C), 'match', 'matches')),
      ...(C.cup?.title || '').split('\n').slice(0, 4),
    ]];
  },
  async ladder(c, id) {
    if (id === 'mix-default' || id === 'mix-realism') {
      const L = await mix.ladder(c, id.slice(4));
      return [L.ladder.name, [
        dots('Allied Assault', 'Player ladder', 'open now', count(L.totals.matches, 'match', 'matches')),
        ...L.players.slice(0, 5).map((p, i) => `${i + 1}. ${p.nick} (${p.rating.toLocaleString('de-DE')})`),
      ]];
    }
    let L = await archiveData(c, `l/${Number(id)}.json`);
    if (L?.merged_into) L = await archiveData(c, `l/${L.merged_into}.json`);
    if (!L) return null;
    const cup = L.kind === 'cup';
    const top = LADDERS[L.id] ? (await clans.ranking(c, L.id)).clans.filter((k) => k.active).slice(0, 5) : [];
    return [L.name, [
      dots(cup && GAMES[L.game], !cup && 'Ladder', top.length && 'open now', count(L.match_total, 'match', 'matches')),
      ...top.map((k, i) => `${i + 1}. ${k.name} (${k.rating.toLocaleString('de-DE')})`),
    ]];
  },
  async match(c, id) {
    const M = (await archiveData(c, `m/${Number(id) % 1000}.json`))?.[Number(id)];
    const score = M && [M.s1, M.s2].every(Number.isFinite) ? `${M.s1}–${M.s2}` : 'vs';
    return M && [`${M.n1} ${score} ${M.n2}`, [dots(M.lname, day(M.date)), M.maps]];
  },
  async war(c, id) { // an open challenge isn't for everyone: then this fails, as the page does
    const { war: w, ladder } = await wars.show(c, Number(id));
    const score = w.state !== 'final' ? 'vs' : w.noshow ? (w.result === 1 ? '1–0' : '0–1') : `${w.a1 + w.a2}–${w.b1 + w.b2}`;
    return [`${w.n1} ${score} ${w.n2}`, [dots(ladder.name, day(new Date(w.at * 1000).toISOString())), [w.map1, w.map2].filter(Boolean).join(', ')]];
  },
  async mix(c, id) {
    if (!id) return null;
    const M = await mix.show(c, id);
    const a = M.members.filter((m) => m.side === 'a').map((m) => m.nick);
    const b = M.members.filter((m) => m.side === 'b').map((m) => m.nick);
    const maps = [M.map_a, M.map_b, M.map_c].filter(Boolean).join(' / ');
    const state = M.state === 'open'
      ? (M.size ? `${M.members.length}/${M.size} players` : `${M.members.length} players`)
      : M.state === 'done' && M.score ? `${M.score.a}–${M.score.b}`
      : M.state === 'started' ? `${a.length}v${b.length} · live` : 'cancelled';
    const sideA = M.clan_a ? M.clan_a.name : some(a, 5) || 'Team A';
    const sideB = M.clan_b ? M.clan_b.name : some(b, 5) || 'Team B';
    return [`${M.name} · ${state}`, [
      dots('Allied Assault', M.mode_label, maps),
      M.state === 'open'
        ? (M.clan_a || M.clan_b ? `${M.clan_a ? M.clan_a.name : 'Mix'} vs ${M.clan_b ? M.clan_b.name : 'Mix'} · Hosted by ${M.host_nick}` : `Hosted by ${M.host_nick}`)
        : `${sideA} vs ${sideB}`,
    ]];
  },
  async thread(c, id) {
    if (/^[1-9]/.test(id)) { // started here
      const { game, title, posts: [p] } = await forum.show({ ...c, url: new URL(`/?id=${id}`, c.url) });
      return [title, [dots(`${GAMES[game]} forum`, p.nick && `by ${p.nick}`, day(new Date(p.sent * 1000).toISOString()))]];
    }
    const T = await archiveData(c, `forum/${id}.json`);
    const first = T?.posts[0];
    return T && [T.title, [dots(`${GAMES[T.game]} forum`, first && `by ${first[0]}`, first && day(first[6]))]];
  },
};

const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));

export async function preview(env, url, html) {
  const [, kind, id, view] = url.pathname.split('/');
  const c = { env, url, db: db(env), now: now(), user: null, owner: false, warAdmin: false }; // looks as someone who isn't logged in
  let found = FIXED[url.pathname];
  try { found ||= await PAGES[kind]?.(c, id, view); } catch { /* no such page, or not for everyone */ }
  const [title, about] = found || HOME, lines = [about].flat().filter(Boolean).join('\n').split('\n');
  const big = !found || ['/', '/account'].includes(url.pathname);
  const tags = {
    'og:site_name': 'ClanBase', 'og:type': 'website', 'og:url': url.origin + url.pathname, 'og:title': title,
    'og:description': lines.map(medal).join('\n').slice(0, 300), 'og:image': `${url.origin}/img/${big ? 'banner' : 'clanbase'}.png?v=${PICTURES}`,
    'og:image:width': big ? 1200 : 512, 'og:image:height': big ? 630 : 512, 'og:image:alt': 'ClanBase',
  };
  return html.replace(/<title>[^<]*<\/title>/, () => [`<title>${esc(title)}</title>`, '<meta name="theme-color" content="#ffcc00">', `<meta name="twitter:card" content="${big ? 'summary_large_image' : 'summary'}">`,
    `<meta name="description" content="${esc(lines.join('. ').slice(0, 300))}">`, // for search engines
    ...Object.entries(tags).map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`)].join('\n  '));
}
