// Writes a few small files from mockups/data. Run it after every new export:
//   node backend/extract.mjs
// mockups/old-nicks.json: the other nicknames each old player used, as on their archive page, so people
//   find their account by any of them.
// mockups/old-standings.json: {ladder: {clan: [rating, w, l, d, streak]}} for the open ladders, as in
//   their "All clans" ranking. ClanBase hid the rating of the clan on rank 1: such a clan gets the lowest it
//   can have been, as the ranking shows it (leastRatings in mockups/archive.js), and at least one point
//   more than the next one below it there, which keeps its place. An unknown record stays null.
// mockups/clan-facts.json: every clan's flag, games and awards, for the players' pages, which would need a big file for each clan
// mockups/sitemap.txt: the pages search engines should know about; players' pages are left out on purpose.
// backend/version.js: a mark of all of the data's contents. Browsers keep the data until it changes (site.js).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LADDERS } from './lib.js';

const SITE = new URL('../mockups/', import.meta.url);

export function oldNicks() {
  const out = {};
  const dir = new URL('data/p/', SITE);
  for (const file of readdirSync(dir).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    for (const [id, p] of Object.entries(JSON.parse(readFileSync(new URL(file, dir), 'utf8')))) if (p.nicks?.length) out[id] = p.nicks; // (a moved page has none)
  }
  return out;
}

export function oldStandings() {
  return Object.fromEntries(Object.keys(LADDERS).map((lid) => {
    const { all, snaps } = JSON.parse(readFileSync(new URL(`data/l/${lid}.json`, SITE), 'utf8'));
    const rating = (r, i) => {
      if (r[5] != null) return r[5];
      const above = all.slice(0, i).findLast((x) => x[5] != null)?.[5] ?? Infinity, below = all.slice(i).find((x) => x[5] != null)?.[5] ?? 999;
      const top = snaps.filter((s) => s.rows.some((x) => x[1] === r[1] && x[0] === 1 && x[5] == null)).sort((a, b) => b.t.localeCompare(a.t))[0];
      const second = top?.rows.find((x) => x[0] === 2 && x[5] != null)?.[5] ?? 0; // what number 2 had in the last ranking it topped
      return Math.max(second > above ? 0 : second, below + 1);
    };
    return [lid, Object.fromEntries(all.map((r, i) => [r[1], [rating(r, i), r[6], r[7], r[8], r[9] || 0]]))];
  }));
}

// { countries, clans: { id: [place in countries, or -1, 'a' and/or 's' for its games] }, awards: { id: [[GIF, name, ladder or cup if it's here, 1 for the first league, date]] } }.
// The awards by the name their cup or ladder has here, as on the clan's page; without those for other games, which clans like Team Netherlands have
const OURS = /MoH|Medal of Honor|\bObj|Deathmatch|\bTDM (Default|Realism)/i, OTHERS = /\b(UT|Q[234]|QL|CoD|CS|SoF|BF|DoD|HL)/i; // when it has no page here
export function clanFacts() {
  const out = { countries: [], clans: {}, awards: {} }, dir = new URL('data/c/', SITE);
  const names = JSON.parse(readFileSync(new URL('data/ladders.json', SITE), 'utf8')); // id -> [name, kind, game]
  for (const file of readdirSync(dir).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    for (const [id, k] of Object.entries(JSON.parse(readFileSync(new URL(file, dir), 'utf8')))) {
      if (k.merged_into) continue;
      if (k.country && !out.countries.includes(k.country)) out.countries.push(k.country);
      out.clans[id] = [k.country ? out.countries.indexOf(k.country) : -1, (k.games || []).map((g) => g[0]).join('')];
      const won = (k.awards || []).filter(([gif, , name, lid]) => gif && (names[lid] || (OURS.test(name) && !OTHERS.test(name))))
        .map(([gif, league, name, lid, date]) => [gif, ((names[lid] && !/^\w+ league /.test(name) && names[lid][0]) || name).replace(/^MoHAA (?!Cup)/, '').replace(/ +\(Europe\) ladder$/, ''), names[lid] ? lid : 0, league === 'Premier' ? 1 : 0, date || '']);
      if (won.length) out.awards[id] = [...new Map(won.map((a) => [`${a[0]} ${a[1]}`, a])).values()]; // the same one once
    }
  }
  return out;
}

export function sitemap() {
  const read = (f) => JSON.parse(readFileSync(new URL(`data/${f}`, SITE), 'utf8'));
  const clans = read('search-clans.json').filter((c) => c[4] >= 5).map((c) => `clan/${c[0]}`); // [id, name, tag, country, matches]; with less there is little to see
  const ladders = Object.keys(read('ladders.json')).filter((lid) => !read(`l/${lid}.json`).merged_into).map((lid) => `ladder/${lid}`);
  return `${['', 'allied-assault', 'spearhead', 'search', 'forum', 'forum/spearhead', ...ladders, ...clans].map((p) => `https://mohbase.com/${p}`).join('\n')}\n`;
}

// Of every file in mockups/data, and the two made from it above that browsers read
export function dataVersion() {
  const hash = createHash('sha256');
  const dir = new URL('data/', SITE);
  const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.json')).sort();
  [...files.map((f) => [f, new URL(f, dir)]), ...['old-nicks', 'clan-facts'].map((f) => [f, new URL(`${f}.json`, SITE)])].forEach(([f, at]) => hash.update(`${f}\n`).update(readFileSync(at)));
  return hash.digest('hex').slice(0, 12);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const nicks = oldNicks();
  writeFileSync(new URL('old-nicks.json', SITE), JSON.stringify(nicks));
  console.log(`${Object.keys(nicks).length} players with other nicknames`);
  writeFileSync(new URL('clan-facts.json', SITE), JSON.stringify(clanFacts()));
  const standings = oldStandings();
  writeFileSync(new URL('old-standings.json', SITE), JSON.stringify(standings));
  const pages = sitemap();
  writeFileSync(new URL('sitemap.txt', SITE), pages);
  console.log(`${pages.split('\n').length - 1} pages in the sitemap`);
  writeFileSync(new URL('version.js', import.meta.url), `// Written by extract.mjs, from mockups/data\nexport const DATA_V = '${dataVersion()}';\n`);
  console.log(Object.entries(standings).map(([lid, x]) => `${LADDERS[lid].name}: ${Object.keys(x).length} clans`).join(', '));
}
