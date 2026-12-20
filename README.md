# ClanBase remake

A remake of ClanBase, the European online league, built on its 2011 layout and polished. This version covers the Medal of Honor games only: *Allied Assault*, *Spearhead* and *Breakthrough*.

It has two parts: design mockups with made-up content, and an **Allied Assault archive** rebuilt from ClanBase pages saved by the Wayback Machine (2002–2013).

**Live preview:** https://fortemoh.github.io/clanbase-remake/

## Archive

| Page | File | What it shows |
| --- | --- | --- |
| Archive home | [`mockups/archive.html`](mockups/archive.html) | Totals, matches per year, every Allied Assault ladder and cup, most active clans |
| Ladder or cup | [`mockups/archive-ladder.html?id=560`](mockups/archive-ladder.html) | Ranking snapshots with rank changes (or cup group standings), with hibernating clans ranked in by rating where ClanBase's hibernation list was saved; every match by year, rules, map pool, most played maps |
| Clan | [`mockups/archive-clan.html?id=1412415`](mockups/archive-clan.html) | Profile, awards, ladder standings, all matches, member list |
| Match | [`mockups/archive-match.html?id=1156049`](mockups/archive-match.html) | Scoreboard, rating points, match rules and ClanBase's result text where the match page was saved, head to head |
| Player | [`mockups/archive-player.html?id=hid:1530977`](mockups/archive-player.html) | Nicknames, country, clan history |
| Search | [`mockups/archive-search.html`](mockups/archive-search.html) | Clans (by name, tag or former name) and players |

The pages read small JSON files from `mockups/data/`, which [`tools/export_archive.py`](tools/export_archive.py) writes from the scraped dataset (`data/clanbase-mohaa/clanbase-mohaa.sqlite`, made by the scraper):

```bash
python3 tools/export_archive.py
```

Every ladder, clan, match and player page links to the archive.org capture it came from. The archive has gaps: rankings show the top 40, about 10% of clans have a saved profile, about 8% of matches have their own page, and ClanBase match pages never listed who played, so players are not linked to matches. Game-server IP addresses are left out.

## Mockups

| Page | File | What it shows |
| --- | --- | --- |
| Home | [`mockups/index.html`](mockups/index.html) | Featured-news slider, news grouped by day, cup news, latest results |
| Ladder | [`mockups/ladder.html`](mockups/ladder.html) | Allied Assault Objective 6on6: ladder info, rank 1 record, ranking table, latest results, map picks |
| Clan | [`mockups/clan.html`](mockups/clan.html) | Clan profile: general info, awards, ladder standings, recent matches, members, next match |
| Match | [`mockups/match.html`](mockups/match.html) | Match report: scoreboard with rating change, maps with rounds and sides, lineups, screenshots, demos, comments, head to head |
| Player | [`mockups/player.html`](mockups/player.html) | Player profile: general info, awards, clan history, recent matches, matches per month, friends |

The pages share their header, menu and footer through [`mockups/partials.js`](mockups/partials.js), so open them through a local web server rather than straight from disk:

```bash
python3 -m http.server 8766 --directory mockups
```

Then go to http://localhost:8766. A switcher in the bottom-right corner moves between the pages.

## What comes from the 2011 site

The layout and palette follow the original `cb_black_1024.css`: the black background, gold `#ffcc00` links, orange headlines, grey side panels with gold uppercase headers and rounded dark title bars. The page has two columns (menu and competitions on the left) and folds the menu into a slide-out drawer on small screens. The CB emblem and the CLANBASE wordmark are redrawn as vectors after the original logo.

## Assets

- Game icons: [`fortemoh/moh-icons`](https://github.com/fortemoh/moh-icons) (`icons/mohaa.svg`, `icons/mohaa-spearhead.svg`, `icons/mohaa-breakthrough.svg`), in [`mockups/img/`](mockups/img).
- Flags are drawn in CSS; every other graphic is inline SVG.

In the mockups, all clans, players, matches and news are made up. The archive shows ClanBase's own public competition data as the Wayback Machine saved it. This is a fan-made project, not affiliated with the original ClanBase or its owners.
