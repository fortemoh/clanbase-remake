// Writes mockups/old-nicks.json: the other nicknames each old player used, as on their archive page,
// so people find their account by any of them. Run it after every new export of mockups/data:
//   node backend/nicks.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SITE = new URL('../mockups/', import.meta.url);

export function oldNicks() {
  const out = {};
  const dir = new URL('data/p/', SITE);
  for (const file of readdirSync(dir).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    for (const [id, p] of Object.entries(JSON.parse(readFileSync(new URL(file, dir), 'utf8')))) if (p.nicks?.length) out[id] = p.nicks; // (a moved page has none)
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const nicks = oldNicks();
  writeFileSync(new URL('old-nicks.json', SITE), JSON.stringify(nicks));
  console.log(`${Object.keys(nicks).length} players with other nicknames`);
}
