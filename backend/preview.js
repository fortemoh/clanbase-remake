// What a link to a page shows when it's shared, on Discord for one: a title, a few words and the CB emblem.
// The pages are drawn in the browser, which those apps don't do, so they get the same page with these tags.
// Only what everyone can see on the page itself goes in.
import * as account from './account.js';
import * as clans from './clans.js';
import * as wars from './wars.js';
import { LADDERS, archiveClan, archivePlayer, archiveData, db, now } from './lib.js';

export const isPreviewer = (req) => /bot\b|facebookexternalhit|whatsapp|embedly|mastodon|skypeuripreview/i.test(req.headers.get('user-agent') || '');

const GAMES = { aa: 'Allied Assault', sh: 'Spearhead' };
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const day = (d) => { const [y, m, dd] = (d || '').slice(0, 10).split('-').map(Number); return m ? `${dd} ${MONTHS[m - 1]} ${y}` : ''; };
const count = (n, one, many = `${one}s`) => (n ? `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}` : '');
const dots = (...parts) => parts.filter(Boolean).join(' · ');
const some = (names, max) => names.slice(0, max).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '');

const HOME = ['ClanBase for Medal of Honor', 'The old ladders, cups, clans and forums are back, in a fan-made remake. Log in with Discord, take back your old clan and play again.'];
const FIXED = {
  '/': HOME,
  '/account': ['Log in to ClanBase', 'Log in with Discord, pick the player you were and take back your old clan, or start a new one.'],
  '/allied-assault': ['Allied Assault', 'Ladders and cups on ClanBase.'],
  '/spearhead': ['Spearhead', 'Ladders and cups on ClanBase.'],
  '/search': ['Clans and players', 'Find a clan or a player from Allied Assault or Spearhead.'],
  '/forum': ['Allied Assault forum', 'The old ClanBase forum.'],
  '/forum/spearhead': ['Spearhead forum', 'The old ClanBase forum.'],
};

// A clan that is back, or new here
async function live(c, { clan, members, former, added, ladders }) {
  // An old clan's archived members count too, back on the site or not, as on its page (league.js)
  const gone = new Set([...former, ...members.flatMap((m) => m.players)]);
  const C = clan.old && await archiveClan(c, clan.id);
  const old = ((C && C.roster) || []).filter((p) => !gone.has(p[0] || `nick:${p[1]}`));
  return [clan.name, [
    dots(clan.country, count(members.length + old.length + added.length, 'member')),
    ...ladders.filter((s) => s.active && LADDERS[s.lid]).map((s) => `${LADDERS[s.lid].name}: ${s.rating.toLocaleString('de-DE')}`),
    ...((C && C.cup?.title) || '').split('\n').slice(0, 4),
  ]];
}

// [title, description] by the first part of the address; null when there is no such page
const PAGES = {
  async player(c, id) {
    const old = id[0] !== 'u' && await archivePlayer(c, id[0] === 'p' ? `pid:${id.slice(1)}` : `hid:${id}`);
    if (!old && id[0] !== 'u') return null;
    const { user, clans: today, left, nick } = await account.player({ ...c, url: new URL(`/?id=${old ? old.id : `user:${id.slice(1)}`}`, c.url) });
    if (!old && !user) return null;
    const were = old ? old.clans.filter((k) => !left.includes(k.cid)) : [];
    return [user?.nick || nick || old.nick, [
      dots(user?.country || old?.country, old && count(were.length, 'clan')),
      today?.length && `Plays for ${some(today.map((k) => k.name), 3)}`,
      were.length && `Clans: ${some(were.map((k) => k.clan), 6)}`,
    ]];
  },
  async clan(c, id, view) {
    const now = !view && await clans.show(c, Number(id)).catch(() => null);
    if (now && (now.members.length || !now.clan.old)) return live(c, now);
    const C = await archiveClan(c, Number(id));
    return C && [view ? `${C.name}: ${view}` : C.name, [
      dots(C.country, C.games?.map((g) => GAMES[g]).filter(Boolean).join(' and '), count(C.matches?.length, 'match', 'matches')),
      ...(C.cup?.title || '').split('\n').slice(0, 4),
    ]];
  },
  async ladder(c, id) {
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
  async thread(c, id) {
    const T = await archiveData(c, `forum/${id}.json`);
    const first = T?.posts[0];
    return T && [T.title, [dots(`${GAMES[T.game]} forum`, first && `by ${first[0]}`, first && day(first[6]))]];
  },
};

const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));

export async function preview(env, url, html) {
  const [, kind, id, view] = url.pathname.split('/');
  const c = { env, url, db: db(env), now: now(), user: null, owner: false }; // looks as someone who isn't logged in
  let found = FIXED[url.pathname];
  try { found ||= await PAGES[kind]?.(c, id, view); } catch { /* no such page, or not for everyone */ }
  const [title, about] = found || HOME;
  const tags = {
    'og:site_name': 'ClanBase', 'og:type': 'website', 'og:url': url.origin + url.pathname, 'og:title': title,
    'og:description': [about].flat().filter(Boolean).join('\n').slice(0, 300), 'og:image': `${url.origin}/img/clanbase.png`,
  };
  return html.replace(/<title>[^<]*<\/title>/, () => [`<title>${esc(title)}</title>`, '<meta name="theme-color" content="#e3a90f">', '<meta name="twitter:card" content="summary">',
    `<meta name="description" content="${esc([about].flat().filter(Boolean).join('. ').replace(/\n/g, ', ').slice(0, 300))}">`, // for search engines
    ...Object.entries(tags).map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`)].join('\n  '));
}
