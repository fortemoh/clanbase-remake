-- The league's own data. ClanBase's archive (mockups/data) stays read-only: a returning clan keeps
-- its archive id, a new one gets an id from 10,000,000 up, a new war one from 100,000,000 up.
-- Times are unix seconds.

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id TEXT NOT NULL UNIQUE,
  discord_name TEXT NOT NULL,          -- shown only to the leaders of a clan you have a war with
  nick TEXT NOT NULL,
  country TEXT,
  ready INTEGER NOT NULL DEFAULT 0,    -- 0: logged in, but not yet an old player or a new account
  banned INTEGER NOT NULL DEFAULT 0,
  war_admin INTEGER NOT NULL DEFAULT 0, -- can settle/cancel wars and void mixes; cannot approve accounts
  created INTEGER NOT NULL             -- or when they last had to choose again; see tidy() in wars.js
);
CREATE INDEX users_tidy ON users(ready, banned, created);

-- When someone with a log in was last here, to about ten minutes; their page shows the day. Without a row: when they came.
CREATE TABLE visits (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL
);

-- Only hashes of session and invite tokens are kept, so a leaked database can't log anyone in.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_expires ON sessions(expires);
CREATE INDEX sessions_user ON sessions(user_id);

-- Who says they are which old player, waiting for the admin; a refused one can't be asked again.
CREATE TABLE requests (
  player_id TEXT NOT NULL,             -- hid:<n> or pid:<n>
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT,                           -- for the admin only
  refused INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  PRIMARY KEY (player_id, user_id)
);
CREATE INDEX requests_user ON requests(user_id);
CREATE INDEX requests_refused ON requests(refused);

-- The admin's personal links: whoever opens one and logs in gets that old player page. Deleted when used.
CREATE TABLE invites (
  token_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL UNIQUE,
  nick TEXT NOT NULL,                  -- what they will be called
  expires INTEGER NOT NULL
);
CREATE INDEX invites_expires ON invites(expires);

-- Old player pages given back.
CREATE TABLE claims (
  player_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER NOT NULL
);
CREATE INDEX claims_user ON claims(user_id);

-- What the admin calls an old player whose page nobody has back: on their page, in the search, and as their nick once it's theirs.
CREATE TABLE renames (
  player TEXT PRIMARY KEY,             -- hid:<n> or pid:<n>
  nick TEXT NOT NULL
);
-- The country the admin gave such a page; also their account's once it's theirs. '' shows none
CREATE TABLE flags (
  player TEXT PRIMARY KEY,             -- hid:<n> or pid:<n>
  country TEXT NOT NULL
);
-- Clans someone put away on their page: they are there in a section of their own, folded in
CREATE TABLE hidden (
  player TEXT NOT NULL,                -- user:<id>; hid:<n> or pid:<n> for a page nobody has back
  clan_id INTEGER NOT NULL,
  PRIMARY KEY (player, clan_id)
);

CREATE TABLE clans (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  tag TEXT,
  country TEXT,
  join_token TEXT NOT NULL UNIQUE,     -- the join link leaders share; they can renew it
  removed INTEGER NOT NULL DEFAULT 0,  -- 1: closed by the admin, 2: killed by its leader; an old one can be taken over again.
                                       -- 3: one player's own 1on1 account; 4: system "Mix" opponent for Clan-vs-Mix ladder wars
  created INTEGER NOT NULL
);
INSERT OR IGNORE INTO clans (id, name, join_token, removed, created) VALUES (9999999, 'Mix', '__mix_system__', 4, 0);

-- What a clan's leader put on its page, or took off it ('' shows nothing). Without a row the page shows what ClanBase had
CREATE TABLE facts (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  what TEXT NOT NULL,                  -- discord, youtube, site (whole addresses), irc
  value TEXT NOT NULL,
  PRIMARY KEY (clan_id, what)
);

CREATE TABLE members (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  leader INTEGER NOT NULL DEFAULT 0,
  joined INTEGER NOT NULL,
  PRIMARY KEY (clan_id, user_id)
);
CREATE INDEX members_user ON members(user_id);

-- An old clan's archived members are its members, until they leave or are kicked: then they are listed
-- here, by player id (or "nick:<nick>" for one without a page).
CREATE TABLE former (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  player TEXT NOT NULL,
  PRIMARY KEY (clan_id, player)
);
CREATE INDEX former_player ON former(player);

-- Archived members a leader made leader before they were back: they lead the clan as soon as their old
-- player page is theirs.
CREATE TABLE heirs (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  player TEXT NOT NULL,                -- hid:<n> or pid:<n>
  PRIMARY KEY (clan_id, player)
);
CREATE INDEX heirs_player ON heirs(player);

-- What a clan's members call an archived member who has no account yet, and what one with an account calls themselves there:
-- in that clan's member list and next to that clan on their page.
CREATE TABLE names (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  player TEXT NOT NULL,                -- hid:<n> or pid:<n>; user:<id> with an account
  nick TEXT NOT NULL,
  PRIMARY KEY (clan_id, player)
);
CREATE INDEX names_player ON names(player);

-- Old players without an account whom a member put in the clan: listed with its members, and one of them as
-- soon as their old player page is theirs. The nick and country are the old page's.
CREATE TABLE added (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  player TEXT NOT NULL,                -- hid:<n> or pid:<n>
  nick TEXT NOT NULL,
  country TEXT,
  PRIMARY KEY (clan_id, player)
);
CREATE INDEX added_player ON added(player);

-- The sections of a clan's member list, once someone changed them; until then an old clan has ClanBase's. Those
-- keep their key ("<number>|<name>" in the archive), also when renamed; new ones are "new:<n>".
CREATE TABLE sections (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  pos INTEGER NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (clan_id, key)
);

-- Who was put in which section; the others are where ClanBase had them. '' is no section, 'former' the list of former members.
CREATE TABLE placed (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  player TEXT NOT NULL,                -- hid:<n>, pid:<n>, "nick:<nick>" or user:<id>
  section TEXT NOT NULL,
  PRIMARY KEY (clan_id, player)
);
CREATE INDEX placed_player ON placed(player);

-- A clan inviting a player (asked = 0; not made any more, leaders add players directly) or a player asking to join (asked = 1), until the other side answers.
CREATE TABLE invitations (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  asked INTEGER NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (clan_id, user_id)
);
CREATE INDEX invitations_user ON invitations(user_id);

-- What a clan started a ladder with: its last archived rating and record, or 1000 and nothing.
-- Where it stands now is this plus its final wars, so correcting a war corrects the ranking.
CREATE TABLE standings (
  clan_id INTEGER NOT NULL REFERENCES clans(id),
  lid INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  w INTEGER NOT NULL DEFAULT 0,
  l INTEGER NOT NULL DEFAULT 0,
  d INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,   -- 1: plays; 0: a leader pressed Leave; 2: off because nobody runs the clan
  PRIMARY KEY (clan_id, lid)
);
CREATE INDEX standings_lid ON standings(lid);

-- challenge -> accepted -> reported -> final, or disputed -> final; else declined or cancelled.
CREATE TABLE wars (
  id INTEGER PRIMARY KEY,
  lid INTEGER NOT NULL,
  c1 INTEGER NOT NULL REFERENCES clans(id),   -- the challenger
  c2 INTEGER NOT NULL REFERENCES clans(id),
  at INTEGER NOT NULL,
  size INTEGER NOT NULL,
  map1 TEXT NOT NULL,                  -- c1's pick
  map2 TEXT,                           -- c2's pick
  note TEXT,
  state TEXT NOT NULL,
  turn INTEGER,                        -- in a challenge: the clan that has to answer
  cancel_by INTEGER,                   -- the clan that asked to call an accepted war off after its start time
  reported_by INTEGER,
  reported_at INTEGER,
  a1 INTEGER, b1 INTEGER,              -- rounds on map1: c1, c2
  a2 INTEGER, b2 INTEGER,              -- rounds on map2: c1, c2
  result INTEGER,                      -- 1: c1 won, 2: c2 won, 0: draw
  noshow INTEGER NOT NULL DEFAULT 0,
  points INTEGER,                      -- c1's rating change; c2's is the opposite
  dispute TEXT,
  settled INTEGER,
  created INTEGER NOT NULL
);
CREATE INDEX wars_ladder ON wars(lid, state);
CREATE INDEX wars_c1 ON wars(c1);
CREATE INDEX wars_c2 ON wars(c2);
CREATE INDEX wars_state ON wars(state);

-- Final wars from each clan's side.
CREATE VIEW results AS
  SELECT id, lid, settled, c1 AS clan, points, result = 1 AS w, result = 2 AS l FROM wars WHERE state = 'final'
  UNION ALL
  SELECT id, lid, settled, c2, -points, result = 2, result = 1 FROM wars WHERE state = 'final';

-- Private messages between two players with an account (messages.js). Gone with the account of either.
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL
);
CREATE INDEX messages_sender ON messages(sender, receiver);
CREATE INDEX messages_receiver ON messages(receiver, seen);
CREATE INDEX messages_sender_sent ON messages(sender, sent);

-- Threads of the forums (forum.js): those started here, and ClanBase's own once someone answered one here. The old
-- posts of those stay in the archive.
CREATE TABLE threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  old TEXT UNIQUE,                     -- ClanBase's own: its id in the archive
  game TEXT NOT NULL,                  -- aa or sh
  title TEXT NOT NULL
);

CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  parent INTEGER,                      -- the post it answers; -n: the nth of an old thread; NULL: it starts the thread
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, -- NULL: deleted, but others answered it
  text TEXT NOT NULL,
  sent INTEGER NOT NULL,
  edited INTEGER
);
CREATE INDEX posts_thread ON posts(thread);
CREATE INDEX posts_parent ON posts(parent);
CREATE INDEX posts_user ON posts(user_id, sent);

-- Answers someone hasn't seen yet: to their own posts, or to ClanBase's old ones by the player they were.
CREATE TABLE unread (
  post INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX unread_user ON unread(user_id);

-- One row that counts the changes, so the lists everyone gets are only read again after one (kept() in worker.js).
CREATE TABLE stamp (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  n INTEGER NOT NULL
);
INSERT OR IGNORE INTO stamp (id, n) VALUES (1, 1);

-- Casual mix lobbies for Allied Assault (Objective Default and Objective Realism).
CREATE TABLE mixes (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,                  -- 'default' or 'realism'
  size INTEGER NOT NULL,               -- 0: any size (up to 20), else even 2..20
  status TEXT NOT NULL DEFAULT 'open', -- open, started, done, cancelled
  host_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  map_a TEXT NOT NULL DEFAULT 'V2 Rocket Facility',
  map_b TEXT NOT NULL DEFAULT 'The Bridge',
  map_c TEXT,                          -- 3rd decider map (Quick Queue BO3)
  clan_a INTEGER REFERENCES clans(id), -- NULL: mix team, else clan claiming Team A
  clan_b INTEGER REFERENCES clans(id), -- NULL: mix team, else clan claiming Team B
  war_id INTEGER REFERENCES wars(id) ON DELETE SET NULL, -- ladder war recorded when a clan played
  points_a INTEGER,                    -- ELO delta for Team A when done
  points_b INTEGER,                    -- ELO delta for Team B when done
  source TEXT,                         -- NULL: custom lobby, 'queue': Quick Queue BO1 match
  side_a TEXT,                         -- 'allies' or 'axis' starting side for Team A (Quick Queue)
  voice_room INTEGER,                  -- assigned Discord voice room pair 1..6 (Quick Queue)
  server_addr TEXT,                    -- optional IP:port shared after start (players only)
  server_pass TEXT,                    -- optional password (players only)
  started_at INTEGER,
  score_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  score_side TEXT,                     -- 'a' or 'b'
  score_a INTEGER,
  score_b INTEGER,
  score_confirmed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  cancel_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  cancel_side TEXT,                    -- 'a' or 'b'
  nudge_at INTEGER,
  nudge_by TEXT,
  rev INTEGER NOT NULL DEFAULT 1,      -- bumped on every change for cheap ?v= polling
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX mixes_status ON mixes(status, updated);

CREATE TABLE mix_members (
  mix_code TEXT NOT NULL REFERENCES mixes(code) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  side TEXT,                           -- 'a', 'b', or NULL (unassigned)
  ready INTEGER NOT NULL DEFAULT 0,
  joined INTEGER NOT NULL,
  team_since INTEGER NOT NULL,         -- earliest on a team is its captain
  seen INTEGER,                        -- last active presence timestamp (0/NULL = away)
  party_size INTEGER NOT NULL DEFAULT 1, -- Quick Queue premade party size (1 = solo, 2..5 = premade stack)
  PRIMARY KEY (mix_code, user_id)
);
CREATE INDEX mix_members_user ON mix_members(user_id);

CREATE TABLE mix_bans (
  mix_code TEXT NOT NULL REFERENCES mixes(code) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (mix_code, user_id)
);

CREATE TABLE mix_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mix_code TEXT NOT NULL REFERENCES mixes(code) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, -- NULL: system event line
  text TEXT NOT NULL,
  sent INTEGER NOT NULL
);
CREATE INDEX mix_messages_mix ON mix_messages(mix_code, id);
CREATE INDEX mix_messages_user ON mix_messages(user_id, sent);

-- Individual player ELO for Allied Assault mixes (separate for Objective Default and Objective Realism).
CREATE TABLE mix_ratings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,                  -- 'default' or 'realism'
  rating INTEGER NOT NULL DEFAULT 1000,
  w INTEGER NOT NULL DEFAULT 0,
  l INTEGER NOT NULL DEFAULT 0,
  d INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,   -- positive: win streak, negative: loss streak
  PRIMARY KEY (user_id, mode)
);
CREATE INDEX mix_ratings_mode ON mix_ratings(mode, rating DESC);

-- Quick Queue: CS-style blind matchmaking with party support, Ready Check, and blind map veto.
CREATE TABLE queue_parties (
  code TEXT PRIMARY KEY,
  leader_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared INTEGER NOT NULL DEFAULT 0,   -- 0: solo auto-entry, 1: shareable party lobby
  modes TEXT NOT NULL DEFAULT 'default', -- sorted csv: 'default', 'realism', 'default,realism'
  sizes TEXT NOT NULL DEFAULT '2,3,4', -- sorted csv of team sizes from 2,3,4,5
  formats TEXT NOT NULL DEFAULT '1,2,3', -- sorted csv of map counts from 1,2,3 (1 = BO1 FT13, 2 = 2 maps, 3 = BO3)
  queued INTEGER NOT NULL DEFAULT 0,   -- 0: forming party, 1: actively searching in queue
  queued_at INTEGER,                   -- unix timestamp when search started (preserved on requeue)
  pop_now INTEGER NOT NULL DEFAULT 0,  -- 1: voted to start smaller size immediately during grace window
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX queue_parties_queued ON queue_parties(queued, queued_at);

CREATE TABLE queue_members (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  party_code TEXT NOT NULL REFERENCES queue_parties(code) ON DELETE CASCADE,
  joined INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  pop_now INTEGER NOT NULL DEFAULT 0   -- 1: voted to start smaller size immediately during grace window
);
CREATE INDEX queue_members_party ON queue_members(party_code);

CREATE TABLE queue_matches (
  code TEXT PRIMARY KEY,
  mode TEXT NOT NULL,                  -- 'default' or 'realism'
  team_size INTEGER NOT NULL,          -- 2, 3, 4, or 5
  map_count INTEGER NOT NULL DEFAULT 1, -- 1: BO1 FT13, 2: 2 maps, 3: BO3 (A ban, B ban, A pick, B pick, remaining = decider)
  status TEXT NOT NULL,                -- 'ready', 'veto', 'live', 'aborted'
  cap_a INTEGER REFERENCES users(id) ON DELETE SET NULL,
  cap_b INTEGER REFERENCES users(id) ON DELETE SET NULL,
  turn_side TEXT NOT NULL DEFAULT 'a', -- 'a' or 'b' during veto/pick/side
  phase TEXT NOT NULL DEFAULT 'ban',   -- 'ban', 'pick', or 'side'
  bans TEXT NOT NULL DEFAULT '[]',     -- JSON array of { map, side, auto }
  final_map TEXT,
  final_map_b TEXT,                    -- Team B's picked map (2-map & BO3 Quick Queue)
  final_map_c TEXT,                    -- Map 3 decider (BO3 Quick Queue)
  side_a TEXT,                         -- 'allies' or 'axis' (1-map Quick Queue)
  mix_code TEXT REFERENCES mixes(code) ON DELETE SET NULL,
  deadline INTEGER NOT NULL,           -- ready check or current veto turn deadline
  rev INTEGER NOT NULL DEFAULT 1,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX queue_matches_status ON queue_matches(status, updated);

CREATE TABLE queue_match_players (
  match_code TEXT NOT NULL REFERENCES queue_matches(code) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  party_code TEXT NOT NULL,
  side TEXT NOT NULL,                  -- 'a' or 'b'
  rating INTEGER NOT NULL DEFAULT 1000,
  accepted INTEGER NOT NULL DEFAULT 0, -- 0: pending, 1: accepted, -1: declined
  orig_queued_at INTEGER NOT NULL,
  PRIMARY KEY (match_code, user_id)
);
CREATE INDEX queue_match_players_user ON queue_match_players(user_id);

CREATE TABLE queue_cooldowns (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  until INTEGER NOT NULL,
  reason TEXT
);

CREATE TABLE queue_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  grace_key TEXT,                      -- e.g. 'default:2'
  grace_until INTEGER,
  last_ping INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO queue_state (id, last_ping, rev) VALUES (1, 0, 1);
