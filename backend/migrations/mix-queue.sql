-- Live D1 migration: Quick Queue (CS-style blind matchmaking + party queue + map veto)
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler@4.176.1 d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/mix-queue.sql

ALTER TABLE mixes ADD COLUMN source TEXT;
ALTER TABLE mixes ADD COLUMN side_a TEXT;
ALTER TABLE mixes ADD COLUMN voice_room INTEGER;

CREATE TABLE IF NOT EXISTS queue_parties (
  code TEXT PRIMARY KEY,
  leader_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared INTEGER NOT NULL DEFAULT 0,
  modes TEXT NOT NULL DEFAULT 'default',
  sizes TEXT NOT NULL DEFAULT '2,3,4',
  queued INTEGER NOT NULL DEFAULT 0,
  queued_at INTEGER,
  pop_now INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS queue_parties_queued ON queue_parties(queued, queued_at);

CREATE TABLE IF NOT EXISTS queue_members (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  party_code TEXT NOT NULL REFERENCES queue_parties(code) ON DELETE CASCADE,
  joined INTEGER NOT NULL,
  seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS queue_members_party ON queue_members(party_code);

CREATE TABLE IF NOT EXISTS queue_matches (
  code TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  team_size INTEGER NOT NULL,
  status TEXT NOT NULL,
  cap_a INTEGER REFERENCES users(id) ON DELETE SET NULL,
  cap_b INTEGER REFERENCES users(id) ON DELETE SET NULL,
  turn_side TEXT NOT NULL DEFAULT 'a',
  phase TEXT NOT NULL DEFAULT 'ban',
  bans TEXT NOT NULL DEFAULT '[]',
  final_map TEXT,
  side_a TEXT,
  mix_code TEXT REFERENCES mixes(code) ON DELETE SET NULL,
  deadline INTEGER NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS queue_matches_status ON queue_matches(status, updated);

CREATE TABLE IF NOT EXISTS queue_match_players (
  match_code TEXT NOT NULL REFERENCES queue_matches(code) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  party_code TEXT NOT NULL,
  side TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 1000,
  accepted INTEGER NOT NULL DEFAULT 0,
  orig_queued_at INTEGER NOT NULL,
  PRIMARY KEY (match_code, user_id)
);
CREATE INDEX IF NOT EXISTS queue_match_players_user ON queue_match_players(user_id);

CREATE TABLE IF NOT EXISTS queue_cooldowns (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  until INTEGER NOT NULL,
  reason TEXT
);

CREATE TABLE IF NOT EXISTS queue_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  grace_key TEXT,
  grace_until INTEGER,
  last_ping INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO queue_state (id, last_ping, rev) VALUES (1, 0, 1);
