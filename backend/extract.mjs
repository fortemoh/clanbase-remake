// Writes three small files from mockups/data. Run it after every new export:
//   node backend/extract.mjs
// mockups/old-nicks.json: the other nicknames each old player used, as on their archive page, so people
//   find their account by any of them.
// mockups/old-standings.json: {ladder: {clan: [rating, w, l, d, streak]}} for the open ladders, as in
//   their "All clans" ranking. ClanBase hid the rating of the clan on rank 1: such a clan gets one point
//   more than the next one below it there, which keeps its place. An unknown record stays null.
// mockups/sitemap.txt: the pages search engines should know about; players' pages are left out on purpose.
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
    const { all } = JSON.parse(readFileSync(new URL(`data/l/${lid}.json`, SITE), 'utf8'));
    const rating = (r, i) => r[5] ?? (all.slice(i).find((x) => x[5] != null)?.[5] ?? 999) + 1;
    return [lid, Object.fromEntries(all.map((r, i) => [r[1], [rating(r, i), r[6], r[7], r[8], r[9] || 0]]))];
  }));
}

export function sitemap() {
  const read = (f) => JSON.parse(readFileSync(new URL(`data/${f}`, SITE), 'utf8'));
  const clans = read('search-clans.json').filter((c) => c[4] >= 5).map((c) => `clan/${c[0]}`); // [id, name, tag, country, matches]; with less there is little to see
  const ladders = Object.keys(read('ladders.json')).map((lid) => `ladder/${lid}`);
  return `${['', 'allied-assault', 'spearhead', 'search', 'forum', 'forum/spearhead', ...ladders, ...clans].map((p) => `https://mohbase.com/${p}`).join('\n')}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const nicks = oldNicks();
  writeFileSync(new URL('old-nicks.json', SITE), JSON.stringify(nicks));
  console.log(`${Object.keys(nicks).length} players with other nicknames`);
  const standings = oldStandings();
  writeFileSync(new URL('old-standings.json', SITE), JSON.stringify(standings));
  const pages = sitemap();
  writeFileSync(new URL('sitemap.txt', SITE), pages);
  console.log(`${pages.split('\n').length - 1} pages in the sitemap`);
  console.log(Object.entries(standings).map(([lid, x]) => `${LADDERS[lid].name}: ${Object.keys(x).length} clans`).join(', '));
}
