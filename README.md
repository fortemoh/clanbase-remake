# ClanBase remake

A remake of ClanBase, the European online league, built on its 2011 layout and polished. This version covers the Medal of Honor games only: *Allied Assault* and *Spearhead*.

It has two parts: design mockups with made-up content, and an **archive** of the two games rebuilt from ClanBase pages saved by the Wayback Machine (2002–2013). The archive covers every ladder with saved rankings or matches and the international cups ClanBase ran itself (EuroCup, OpenCup, NationsCup, SummerCup); hosted cups are left out, but the overview's match totals still count their matches. They are in one list per game: Europe's first (its main ones, then the 1on1, roundbased, 2on2 deathmatch, capture-the-flag, rapid, sniper-only, rifle-only and custom-map ones), then the other regions by name. Ladders that aren't realism ones are named Default (MoHAA Objective Default). Spearhead follows the same rules: 13 ladders (its Tug of War, SDR and MPSH ones and two of North America's included), 25 more and 57 cups. Allied Assault's 2on2 and 3on3 ladders are merged by request, into one Default and one Realism ladder ([`tools/merge_ladders.py`](tools/merge_ladders.py), run at the end of every export): a clan that was in both has the higher of its two ratings and its combined record, and each match and saved ranking still says which size it was. Breakthrough had a single ladder, Liberation, shown with Allied Assault's, and no cups. A clan that played more than one game has one page with all of it.

**Live site:** https://mohbase.com (https://fortemoh.github.io/clanbase-remake/ sends you there)

## Archive

| Page | File | What it shows |
| --- | --- | --- |
| A game | [`mockups/archive.html`](mockups/archive.html) (`/allied-assault`, `/spearhead`) | Its ladders with the matches per year under them, its cups, most active clans |
| Ladder or cup | [`mockups/archive-ladder.html?id=560`](mockups/archive-ladder.html) | "All clans" (every clan ever saved in the ladder, at its last saved rating, ranked together as if none were hibernating), or only the reclaimed ones, those someone runs again, at the rank they have in it; ClanBase hid the rating of number 1, so a clan last saved there shows the lowest it can have been, which is what number 2 had, or a cup's last saved standings (its groups side by side), with each clan's award GIF; every match by year; under Info & rules the supervisors, map pool, rules and most played maps |
| Clan | [`mockups/archive-clan.html?id=1412415`](mockups/archive-clan.html) | Laid out like ClanBase's own clan pages, with Home, Matches and Awards as separate pages: Home has General, the clan's ladders with its rating (those it's on now; while nobody runs it, those of its last saved page) and its best awards next to each other, and the member list (flag and nick, the leader in bold) in the clan's squads ("1. Management", "2. Members"…); members known from older pages, which name no squad, are in the clan's only one, or under Members when it has several or one for legends, honorary, inactive or other special members; Matches lists the ladders and cups it played in, each opening its matches there; Awards is the "ClanBase Awards" table (rank icon, league, cup, date); a few clans also have their Log |
| Match | [`mockups/archive-match.html?id=1156049`](mockups/archive-match.html) | Scoreboard, rating points, match rules and ClanBase's result text where the match page was saved, head to head |
| Player | [`mockups/archive-player.html?id=hid:1530977`](mockups/archive-player.html) | Laid out like ClanBase's own player pages: the profile (nick, country, games, the years on ClanBase, last seen) with the best awards of the player's clans next to it, and a table of the clans with the name they had there, the game and the years a saved page lists them |
| Search | [`mockups/archive-search.html`](mockups/archive-search.html) (`/search`) | Clans (by name, tag or former name) and players (by any nickname), in one search |
| Forum | [`mockups/archive-forum.html`](mockups/archive-forum.html), [`archive-thread.html`](mockups/archive-thread.html) | ClanBase's MoH: Allied Assault forum and MoH: Spearhead forum (`?game=sh`): every saved thread, each with all its posts on one page |

The pages read small JSON files from `mockups/data/`, which [`tools/export_archive.py`](tools/export_archive.py) writes from the scraped dataset (`data/clanbase-mohaa/clanbase-mohaa.sqlite`, made by the scraper):

```bash
python3 tools/export_archive.py
```

**forte** comes from ScrimBase (scrimbase.com), which ran MOHAA ladders after ClanBase closed: its members (linked to their ClanBase player pages by nickname), ScrimBase standings, achievements and saved matches, from the newest saved ScrimBase pages. It is ranked in the "All clans" view of MoHAA Objective and MoHAA Objective Realism at its ScrimBase ratings, and its page says where it comes from.

A few clans are adjusted by request (`NAME_OVERRIDES`, `MERGES`, `HIBERNATED` and `PLAYER_NICKS` in `tools/export_archive.py`): Sixth Sense^'s three ClanBase accounts (492803, 655114, 503584) are merged into 503584, the 2003 #|R->| Reloaded (269745) into the later one (404889), and the MyGspot Gaming that ClanBase killed in October 2006 (400341) and three later MyGspot accounts (1706742, 1953342, 2167329) into the one that carried on (1236971), Who Dares Wins (873877), which started the day kO went into hibernation, into Team KnockOut | Area51 (428502), Insomnia's two older accounts (1023118, 245828) into 1207493, inCredible (1556699) into inCredible Gaming (1561766), and The pers0wnages Clan : EU (642965) and the Portuguese account (353604) into The pers0wnages Clan (754091). In each ladder more than one of its accounts played, a merged clan has the highest of their last saved ratings and their combined record (elsewhere, that account's own saved row); its matches keep the points ClanBase recorded. Team KnockOut | Area51 (428502) lists everyone on its pages saved between 2004 and 2011 (`scraper/clan_state.py --all`), without the kO tag and less a few members left off by request (`HIDE_MEMBERS`, `TAG_STRIP`). The pers0wnages Clan (754091) shows its members at the end of 2005, replayed from its clan log (no page from then was saved). inCredible Gaming (1561766) shows its members of November 2011. Machinae Supremacy (808074) is shown as on its April 2005 page, with pstN, Gr1m, mrcl and pluttnic added and its members named by the nick in their <...> (`CLAN_NICKS`); its Objective Default rating is set back to 1.585, before its last four losses (`RATING_FIXES`). Gr1m is shown as Belgian on every clan's list (`PLAYER_COUNTRIES`). Reloaded lists TiTaN and Superman3000 again, from its own older pages. MyGspot Gaming also lists seven long-time members from the killed account's older pages (`scraper/extra_members.py`), with its leader set by request (`LEADERS`). A few players show under one nick everywhere (`PLAYER_NICKS`). Clans in the top 100 of a ladder whose last saved page lists no members are shown as on their newest saved page that does (`scraper/restore_clans.py`), or with the members their clan log gives (`scraper/members_from_log.py`); that page's name is used only where the later name was a placeholder or a bare tag.

Forum posts keep their text, with e-mail addresses, IP addresses, chat accounts (ICQ, Xfire, Skype…) and real names removed; web addresses in posts are plain text.

A player is one page wherever the saved pages prove it: ClanBase's older member lists name only a membership (`pid:`), and people's own pages and the membership pages say whose it was (`hid:`). The old `pid:` addresses lead to that person's page (`{"moved": id}` in `mockups/data/p/`). The same nick alone is no proof (in the same clan and under the same flag it is): such pages stay apart unless they were joined by request (`tools/merge_players.py`). Someone a clan listed twice, with the clan's tag or another sign in the nick on an older page (6s.Princey and 6s.Princey^), is one too, also under another flag when the nick is a rare one: `tools/same_members.py` finds them, `tools/same_members.json` has the pages that were joined, and `merge_players.py` does it at the end of the export. Players with a page per clan are joined too, by request, when they have the same nick under the same flag, and the clans had teammates in common, or the nick is a rare one used at most two years apart, or it was used within eight months and is no everyday word or first name: `tools/same_players.py` has the exact rule and finds them, `tools/same_players.json` has the pages, and taking a line out takes one apart again. Two ClanBase accounts are never joined by this. The first of them were checked against ClanBase's own membership pages, which name the account: four were wrong and are apart again, and a player whose account has a page here is on that one. `tools/named_players.json` has the pages whose membership page names an account with another page here: no guess is involved. A nick or flag the site already showed is kept, even where the person's own ClanBase page has another one.

The archive has gaps: rankings show the top 40, many clans have no saved profile, about 7% of matches have their own page, and ClanBase listed who played only from the end of 2007, when a clan filled it in. Game-server IP addresses are left out.

## Front page

[`mockups/index.html`](mockups/index.html) opens with the launch post, the reclaimed clans (old ones someone runs again; only those with a cup or ladder award) and accounts (players who have their old one back), then ClanBase's own Medal of Honor announcements from 2002 to 2013: the original headline, author and date, and a short summary in new words.

## The live league

Players log in with Discord, take back their old account (the admin approves it) or create a new one, run old and new clans, and play wars on four Allied Assault ladders. Returning clans carry on with their archived rating and record. The backend is in [`backend/`](backend), its pages are `account.html`, `war.html` and `admin.html`, and the ladder, clan and player pages show what is live together with the archive: a clan that is back has one page, with its members, ladders and wars of today and everything ClanBase saved.

## Mockups

| Page | File | What it shows |
| --- | --- | --- |
| Ladder | [`mockups/ladder.html`](mockups/ladder.html) | Allied Assault Objective 6on6: ladder info, rank 1 record, ranking table, latest results, map picks |
| Clan | [`mockups/clan.html`](mockups/clan.html) | Clan profile: general info, awards, ladder standings, recent matches, members, next match |
| Match | [`mockups/match.html`](mockups/match.html) | Match report: scoreboard with rating change, maps with rounds and sides, lineups, screenshots, demos, comments, head to head |
| Player | [`mockups/player.html`](mockups/player.html) | Player profile: general info, awards, clan history, recent matches, matches per month, friends |

The pages share their header, menu and footer through [`mockups/partials.js`](mockups/partials.js), and use short addresses (`/player/2647486`, `/clan/503584`, `/ladder/560`; see [`backend/pages.js`](backend/pages.js)), so open them through the local server (Node 24 or newer) rather than straight from disk:

```bash
node backend/dev.mjs
```

Then go to http://localhost:8790. More about it in [`backend/README.md`](backend/README.md).

## What comes from the 2011 site

The layout and palette follow the original `cb_black_1024.css`: the black background, gold `#ffcc00` links, orange headlines, grey side panels with gold uppercase headers and rounded dark title bars. The page has two columns (menu and competitions on the left); the sidebar always stays in view; on phones it is one box of short rows above the page. The CB emblem and the CLANBASE wordmark are redrawn as vectors after the original logo.

## Assets

- Game icons: the transparent ones from [`fortemoh/moh-icons`](https://github.com/fortemoh/moh-icons) (`icons/mohaa-transparent.svg`, `icons/mohaa-spearhead-transparent.svg`), in [`mockups/img/`](mockups/img) as `mohaa.svg` and `mohaa-spearhead.svg`.
- Award icons in [`mockups/img/cb/`](mockups/img/cb): ClanBase's own `smallcup`, `ladder` and `cup` GIFs, saved from the Wayback Machine. As on ClanBase, each clan's icon sits next to its name, and its tooltip lists the clan's awards.
- Flags: the archive pages use [flag-icons](https://github.com/lipis/flag-icons) by Panayiotis Lipiridis (MIT), in [`mockups/img/flags/`](mockups/img/flags); European regions get the EU flag (Benelux and Scandinavia ClanBase's own) and ClanBase's "International" the UN flag. The design mockups draw their flags in CSS. Every other graphic is inline SVG.
- Font: [Questrial](https://fonts.google.com/specimen/Questrial) (SIL Open Font License) in [`mockups/fonts/`](mockups/fonts), for headings where Century Gothic isn't installed.
- Browser tab icon: [`mockups/img/icon.svg`](mockups/img/icon.svg), the CB emblem made simpler.

In the mockups, all clans, players and matches are made up; `mockups/.assetsignore` keeps those pages off the live site. The archive shows ClanBase's own public competition data as the Wayback Machine saved it. This is a fan-made project, not affiliated with the original ClanBase or its owners. To have something about you or your work removed, [open an issue](https://github.com/fortemoh/clanbase-remake/issues/new?title=Removal%20request).

The gold, silver and bronze cups and ladders next to clan names are ClanBase's award GIFs redrawn as SVG (`mockups/img/cb/smallcup*.svg`, `ladder*.svg`); the other award and log icons are ClanBase's own GIFs.

Member lists don't show ClanBase's trustee asterisks, and nicknames are shown without ClanBase's "(wa)" suffix.

forte's ScrimBase ladders are shown as the ClanBase ladders of the same kind (`SCRIM_LADDERS`): Objective as Objective Default, Objective Realism as Objective Realism, and the 2s & 3s ladders as the 2on2 ones. On the two small ladders it was number 1, whose rating ScrimBase hid too: there it has what number 2 had, the least it can have been, by request (`FORTE_FIRST` in `tools/scrimbase.py`).

The other ScrimBase clans (2016–2021) come in the same way, near the end of the export ([`tools/scrimbase.py`](tools/scrimbase.py), from `tools/scrimbase.json`): 50 clans ClanBase had too have their ScrimBase matches, members and cups on their old page, the others with five or more matches got a page of their own, and smaller ones are only named by their opponents. An old clan keeps its rating unless ScrimBase's is higher. Players are joined with their ClanBase page where nick and clan, teammates or country match; the others have a page of their own (`pid:9700001` and up). By request, the pages of Forte, inCredible Gaming, Team seQuence and The Knights stay as they were.

ScrimBase's own cups of 2020, the Quarantine Cup and the Summer Cup in Default and Realism, have a page each ([`tools/scrimbase_cups.py`](tools/scrimbase_cups.py), the export's last step, from `tools/scrimbase_cups.json`): 237 matches with their round, the groups and the first three, from the cups' public brackets. The clans' awards lead to them. A match's day is the one its result was entered on. A team without a page here is only named, and Forte's page stays as it was.

Cups played after that are added by hand, by request ([`tools/later_cups.py`](tools/later_cups.py), after ScrimBase in the export): the two MoHAA Cups of spring 2025, won by The Knights, with Forte second in Objective Default and Quinas, a clan with a page of its own for it (9001001), second in Objective Realism.

Cups are listed by type (EuroCup, OpenCup, NationsCup, SummerCup) and mode, and named by edition, year and mode, e.g. "EuroCup XVI 2007 - Objective Realism" (`CUP_EDITIONS`). Where no matches were saved, the year comes from the batch of cups its id belongs to; the six 2013 cups have only a name.

Every cup's page starts with its first three, from ClanBase's Hall of Fame or the awards on clans' pages, and has the ten best players where ClanBase counted them; every ladder with one has a tab with everyone who was number one for over a week, 2003 to 2010 ([`tools/cup_facts.py`](tools/cup_facts.py), from `scraper/build_cup_facts.py` and `build_numberones.py`). The Hall of Fame also named 22 cups of 2002 to 2004 that no saved menu had; ladder 1464 turned out to be Spearhead's NationsCup VI, and cup 1328 is an OpenCup, not a hosted cup.

Cups with saved news have a News tab: headline, day and author, read from `mockups/data/n/` when someone opens it (`scraper/build_cup_news.py`). Under a final whose result is certain is a line in our own words (`tools/cup_news.json`, by news number). Headlines that say nothing without their text ("Today's matches") are left out.

Many cup matches come from the cups' own match lists and schedules (`scraper/cup_lists.py`). A schedule names only the week, so those matches show a month; the year follows from the match number, as numbers rise with time.

Rankings and clan pages of other dates came in on 25 December 2026. Clans and players that were on the site keep the name, tag, flag, member list and address they had (`data/extra/pins-2026-12-25.json`, `keep_members()` in `scraper/build.py`): those pages only add ratings, clans and former members. Who is only on a clan's older pages (the last field of a member's row is 0) is in a list of its own on its page, **Former members**, folded in under the others, by request; whoever edits the clan can drag them back into its member list. Clans without a later list have everyone in one.

Match pages show both clans' line-ups and match reports where ClanBase's page had them (`scraper/build_match_extras.py`: 2,271 matches with line-ups, 4,561 with reports). A name in a line-up leads to a player's page only when the clan had one member with that nick under that flag. The comments under a match are folded and read from `mockups/data/x/` (250 files, long reports too) when someone opens them. Web addresses, contact details, and reports and comments that accuse someone of cheating, insult a people or hold private details are left out.

Cup match pages carry the full match report, lineups, player of the match and comments where ClanBase's report page was saved (60 reports). The three scoreboard screenshots in `mockups/img/reports/` were posted by players in those reports.

A clan with a cup shows its best one, and only that, in every ranking, on its page and in its players' clan histories (`cup_badge`), rather than the award ClanBase showed on the day a ranking was saved.

A few things are set by request rather than taken from ClanBase: ratings (`RATING_FIXES`: Machinae Supremacy, Team KnockOut | Area51, 27th Rifle Regiment; `BEST_RATINGS`: The pers0wnages Clan is ranked by its best saved rating in each ladder instead of its last), a removed match (`REMOVED_MATCHES`), clans hibernating in one ladder (`HIBERNATED_IN`), clan leaders (`LEADERS`) and a clan's country (`CLAN_COUNTRIES`). Member lists are sorted A to Z.

Forum threads show each reply under the post it answers (`reply_tree` in `scraper/build_forum.py`), one card per comment; "RE:" titles and quotes that repeat the post above are left out.

A player's own account for the 1on1 ladders isn't shown as a clan ([`tools/solo_accounts.py`](tools/solo_accounts.py)): it is left out of the search, the number of clans and its player's clans, and keeps its place in the 1on1 rankings and its awards.
