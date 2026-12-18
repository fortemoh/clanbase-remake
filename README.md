# ClanBase remake: mockups

Static HTML mockups for a remake of ClanBase, the European online league, built on its 2011 layout and polished. This version covers the Medal of Honor games only: *Allied Assault*, *Spearhead* and *Breakthrough*.

**Live preview:** https://fortemoh.github.io/clanbase-remake/

| Page | File | What it shows |
| --- | --- | --- |
| Home | [`mockups/index.html`](mockups/index.html) | Featured-news slider, news grouped by day, cup news, CB Radio, VIP, today's matches, hot blogs |
| Ladder | [`mockups/ladder.html`](mockups/ladder.html) | Allied Assault Objective 6on6: ladder info, rank 1 record, ranking table, latest results, map picks |
| Clan | [`mockups/clan.html`](mockups/clan.html) | Clan profile: general info, awards, ladder standings, recent matches, members, next match |
| Match | [`mockups/match.html`](mockups/match.html) | Match report: scoreboard with rating change, maps with rounds and sides, lineups, screenshots, demos, comments, head to head |
| Player | [`mockups/player.html`](mockups/player.html) | Player profile: general info, awards, clan history, recent matches, matches per month, friends |

The pages share their header, menu and footer through [`mockups/partials.js`](mockups/partials.js), so open them through a local web server rather than straight from disk:

```bash
python3 -m http.server 8766 --directory mockups
```

Then go to http://localhost:8766. A switcher in the bottom-right corner moves between the three pages.

## What comes from the 2011 site

The layout and palette follow the original `cb_black_1024.css`: the black dotted background, gold `#ffcc00` links, orange headlines, grey side panels with gold uppercase headers, rounded dark title bars, the teal CB Radio strip, and the three columns (menu, login and competitions on the left; widgets on the right). The CB emblem and the CLANBASE wordmark are redrawn as vectors after the original logo.

## Assets

- Game icons: [`fortemoh/moh-icons`](https://github.com/fortemoh/moh-icons) (`icons/mohaa.svg`, `icons/mohaa-spearhead.svg`, `icons/mohaa-breakthrough.svg`), in [`mockups/img/`](mockups/img).
- Flags are drawn in CSS; every other graphic is inline SVG.

All clans, players, matches and news are made up. This is a fan-made mockup, not affiliated with the original ClanBase or its owners.
