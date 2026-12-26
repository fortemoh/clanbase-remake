# The league's backend

Log in with Discord, old accounts, clans, wars and ratings for the ClanBase remake: one Cloudflare Worker with one D1 (SQLite) database, plain JavaScript, no packages. It serves the site from `mockups/` and answers `/api/`.

| File | What it does |
| --- | --- |
| `worker.js` | Every endpoint, who may call it, and the hourly job |
| `account.js` | Discord log in, sessions, choosing an old player or creating an account |
| `clans.js` | Registering, taking over old clans, adding players, asking to join, kicking, killing a clan, ladders, rankings |
| `wars.js` | Challenges, results, disputes, rating points |
| `messages.js` | Private messages between two players with an account: at most 60 an hour, and 20 new people a day, except for the admin |
| `forum.js` | The forums: new threads, and answers in those and in ClanBase's old ones: at most 20 posts an hour, and 5 new threads a day |
| `admin.js` | Approving old accounts, personal links, renaming any player page (table `renames` for those nobody has back), changing the clans on one (Edit, by `clans/:id/member`) and its country (table `flags`), disputes, closing clans, blocking players |
| `preview.js` | What a shared link shows on Discord: for apps that ask for a preview, the page gets a title, a few words and a picture (drawn by `tools/preview_images.py`) |
| `site.js` | Pages, scripts, stylesheets and data: what browsers may keep, and until when |
| `version.js` | The version of the archive's data, written by `extract.mjs` |
| `lib.js` | Input checks, database and archive access, the open ladders |
| `schema.sql` | The tables |
| `extract.mjs` | Writes `mockups/old-nicks.json` (the other nicknames people can find their old account by), `mockups/clan-facts.json` (every clan's flag, games and Medal of Honor awards, for the players' pages), `mockups/old-standings.json` (the archived ratings on the open ladders), `mockups/sitemap.txt` (the pages for search engines) and `version.js`. Run it after every new export of `mockups/data`; a test fails if they're out of date |

The pages are `account.html`, `challenge.html` (`/challenge`, where a clan's leader challenges another one; `?clan=&opponent=&ladder=` fill it in), `war.html` and `admin.html` in `mockups/`, drawn by `mockups/league.js`. A clan has one page, `archive-clan.html`: `archive.js` draws it, and `league.js` its Home when the clan is back or new here. Every page has a short address, such as `/player/2647486`, `/clan/503584/matches` or `/ladder/560`: `pages.js` says which file it shows and leads the older ones (`/archive-player.html?id=…`) there; in the pages, `cbUrl` and `cbParams` (`mockups/partials.js`) make and read them.

## On your own computer

Needs Node 24 or newer, nothing else.

```bash
node backend/dev.mjs
```

Then open http://localhost:8790/account. Discord is replaced by a page with four pretend players; "admin" is the admin. The data is in `backend/.dev.sqlite`; delete it to start over.

```bash
node --test backend/test.mjs
```

## Who you are

Logging in with Discord creates no account. You choose the old player you were (or press This is me on their page) and the admin approves it, or you create a new account. The admin can also make a personal link for an old player, with one click on their page: whoever opens it and logs in gets that account at once, without choosing or approval. It works once, for 30 days. More old accounts can be added later, each approved by the admin. Someone's old accounts are one player on the site: the first they got stands for all, with the clans of every one of them, the other pages lead to it, and the search finds it by all their names. Taking one back on the admin page splits it off again. Someone who logs in and never chooses is forgotten after a week. Until you have chosen, every page leads to that question, except the players', the clans' and the search, where you can find yourself.

## How pages open fast

- Browsers keep scripts, stylesheets and data for good, by the version in their address (`?v=`), and ask for the page itself every time. `site.js` puts the versions in, so nobody has to change them by hand: for scripts and stylesheets it's Cloudflare's mark of the file, for `mockups/data` the one in `version.js`. After any change to the data, run `node backend/extract.mjs`; a test fails when it's out of date. `mockups/_headers` is for the pictures and the font.
- `mockups/early.js` goes into the page itself and asks at once for everything the page needs, before the other scripts are in, and for the next page when you point at its link. A page that starts to read another file or endpoint is worth adding there; without it, it still works, only later.
- Pages are drawn at once with what `/api/` said last time in the same tab, and again when today's answer is different (`cbLive`, `cbNews`). Any change someone makes there (every POST) makes the tab forget it all.
- The database can be far away (about 0.13 s for each question from another continent), so an endpoint asks its questions at once, not one after another.

## Staying within the free plan

Cloudflare's free plan lets the database read 5 million rows a day; after that every question to it fails until midnight UTC. A question counts every row it looks at, not only those it returns, so:

- A question that looks for something needs an index that starts with it (`schema.sql`).
- The lists that are the same for everyone (clan names, the front page's, nicks, rankings, the forums: "kept" in `worker.js`) stay at Cloudflare until something changes. Every change raises `stamp`, which is part of their address there. After changing the live database by hand, run `UPDATE stamp SET n = n + 1`, or wait ten minutes.
- It also allows 100,000 requests a day that reach the worker; after that visitors get an error page. The lighter way of running cuts those: the files then come straight from Cloudflare, which is free but makes the browser ask each time whether they changed, and nothing is loaded ahead when you point at a link. `backend/lean.sh` prints the settings for it: write them to `backend/wrangler.lean.toml` and deploy with that file; deploying with `wrangler.toml` goes back.
- `wrangler d1 insights clanbase --sort-by=reads --sort-type=sum` shows which questions read the most.

## After a new export of the archive

`tools/export_archive.py` merges the 2on2 and 3on3 ladders (`tools/merge_ladders.py`) and the players in `tools/merge_players.py`, and gives members known by their nick only a player page (`tools/add_players.py`), by itself. Then:

1. `node backend/extract.mjs` rebuilds `mockups/old-nicks.json`, `mockups/clan-facts.json`, `mockups/old-standings.json`, `mockups/sitemap.txt` and `backend/version.js`.
2. `node --test backend/test.mjs` fails if those are out of date, or if a clan or player the tests use has changed.
3. If player pages moved (`{"moved": id}`), check the live `claims`, `requests`, `invites`, `former`, `heirs`, `names`, `added`, `renames`, `flags` and `hidden` tables for the old ids.

Clans that are already back keep the starting rating stored when they came back, also if the archive's changes.

## How it treats the archive

`mockups/data/` is only read. An old clan's archived members count as its members: they are listed with the others, and with an account they are in it as soon as someone runs it, until they leave (also without joining first, and while nobody runs the clan) or are kicked (table `former`). A leader can make any of them leader; one without an account is shown as leader at once, and can run the clan when their old page is given back (table `heirs`). Every member can rename one without an account, for their clan only: in its list and next to it on the player's page (table `names`), as anyone with an account can do for themselves, and kick anyone but a leader. The member list keeps ClanBase's sections; every member can add, rename, reorder and remove them and move anyone to another one (tables `sections` and `placed`). Who is only on the clan's older saved pages is under Former members, folded in below the list and not counted with it (`formerIn` in `clans.js`, and the same in `mockups/league.js`), until a member drags them into the list or adds them by name (`placed`), makes them leader, or they get their account back; someone without an account can be dragged there too (`placed` as `former`). An old clan nobody runs can be changed that way too: its old members get in as members (`clans/edit`), and it stays without a leader and off the ladders until one of its members takes it over, also one the admin added. The admin can change every clan like its leader, without being in it; in their own old clans they are a member like everyone else. Everyone in the clan can make a personal link for its old members without an account. Every member can also put any other player in the clan, without asking them: with an account they are a member at once, else they are listed (table `added`) and a member as soon as their old page is given back. Nobody can make a personal link for those, except the admin: it would give the account away without approval. A leader can change the clan's name, tag and country, and what its page says (table `facts`): Discord and YouTube links, a website and an IRC channel, the last two in place of the ones ClanBase had; what a leader took off can be put back. All are buttons next to the clan's name. An old homepage opens the Wayback Machine's copy, as most are long gone or someone else's by now. A leader can kill a clan: everyone is out, it is off its ladders, and its page says it's no longer active, with the old members as former ones; an old member can bring an old clan back by taking it over. The admin has the button on every clan's page, also one nobody runs or its leader killed; that takes the clan off the site until it's opened again on the admin page, without the members and changes it had here. A returning clan keeps its archive id and is on every open ladder it played as soon as someone runs it, with its last archived rating and record (not on one its leader left); new clans get ids from 10,000,000 and start at 1.000, new wars ids from 100,000,000. A ranking is always the starting rating plus the clan's final wars, so correcting a war corrects the ranking.

Ratings are Elo on ClanBase's scale (K = 100, as in `tools/export_archive.py`); a no-show moves 10 points, as on ClanBase.

## Forums

Everyone can read the forums, everyone with an account can post in them. ClanBase's threads stay as they are in the archive; what is posted in one here is in tables `threads` and `posts`, and the page puts both together. A post is plain text (links work) and answers another one, as in the old threads. You can change and delete your own; the admin can delete anyone's, and with the first post goes the whole thread. A deleted post that others answered stays as an empty one without a name. The posts of a blocked player don't show until they are let back in.

Whoever gets an answer sees a number at Forums in the menu, and the forums list the new ones on top until they have seen them (table `unread`). An answer to an old ClanBase post is for the player who has that old account back.

## Changing a clan

A clan's page looks the same for everybody. Edit clan, for its members, its leader and the admin, adds the controls (`?edit=1` opens it with them); wars to answer and players who ask to join are there for a leader without it. My account lists all someone's clans in one list, whether anyone runs them or not: joining, taking over and leaving is done on their pages.

## Personal data

Stored: Discord id and username, a nick, an optional country, when you were last here (your page shows the day), notes to the admin, private messages, forum posts, and hashes of session tokens. Not stored: e-mail, IP address, Discord's access token. Usernames, war notes and dispute texts are only shown to the two clans of a war and the admin, private messages only to the two who wrote them (no page shows them to the admin, but they are plain text in the database). "Delete my account" removes the person at once, with their forum posts and all messages from and to them; war results stay with their clans.
