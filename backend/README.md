# The league's backend

Log in with Discord, old accounts, clans, wars and ratings for the ClanBase remake: one Cloudflare Worker with one D1 (SQLite) database, plain JavaScript, no packages. It serves the site from `mockups/` and answers `/api/`.

| File | What it does |
| --- | --- |
| `worker.js` | Every endpoint, who may call it, and the hourly job |
| `account.js` | Discord log in, sessions, the player's account, getting old player pages back |
| `clans.js` | Registering, taking over old clans, members, ladders, rankings |
| `wars.js` | Challenges, results, disputes, rating points |
| `admin.js` | Invite links, disputes, closing clans, blocking players |
| `lib.js` | Input checks, database and archive access, the open ladders |
| `schema.sql` | The tables |

The pages are `account.html`, `team.html`, `war.html` and `admin.html` in `mockups/`, drawn by `mockups/league.js`.

## On your own computer

Needs Node 24 or newer, nothing else.

```bash
node backend/dev.mjs
```

Then open http://localhost:8790/account.html. Discord is replaced by a page with four pretend players; "admin" is the admin. The data is in `backend/.dev.sqlite`; delete it to start over.

```bash
node --test backend/test.mjs
```

## How it treats the archive

`mockups/data/` is only read. A returning clan keeps its archive id and starts each ladder with its last archived rating and record; new clans get ids from 10,000,000 and start at 1.000, new wars ids from 100,000,000. A ranking is always the starting rating plus the clan's final wars, so correcting a war corrects the ranking.

Ratings are Elo on ClanBase's scale (K = 100, as in `tools/export_archive.py`); a no-show moves 10 points, as on ClanBase.

## Personal data

Stored: Discord id and username, a nick, an optional country, and hashes of session tokens. Not stored: e-mail, IP address, Discord's access token. Usernames, war notes and dispute texts are only shown to the two clans of a war and the admin. "Delete my account" removes the person at once; war results stay with their clans.
