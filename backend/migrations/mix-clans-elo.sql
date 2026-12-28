-- Live D1 migration: Clan-takes-a-Team + individual Mix ELO
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler@4.176.1 d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/mix-clans-elo.sql

-- Virtual opponent for Clan vs Mix wars on real ladders (removed = 4 hides it everywhere).
INSERT OR IGNORE INTO clans (id, name, join_token, removed, created)
  VALUES (9999999, 'Mix', '__mix_system__', 4, 0);

-- Clan claims, linked ladder war, and recorded ELO deltas on mixes.
ALTER TABLE mixes ADD COLUMN clan_a INTEGER REFERENCES clans(id);
ALTER TABLE mixes ADD COLUMN clan_b INTEGER REFERENCES clans(id);
ALTER TABLE mixes ADD COLUMN war_id INTEGER REFERENCES wars(id) ON DELETE SET NULL;
ALTER TABLE mixes ADD COLUMN points_a INTEGER;
ALTER TABLE mixes ADD COLUMN points_b INTEGER;

-- Individual player ELO for Allied Assault mixes (separate for Objective Default and Objective Realism).
CREATE TABLE IF NOT EXISTS mix_ratings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 1000,
  w INTEGER NOT NULL DEFAULT 0,
  l INTEGER NOT NULL DEFAULT 0,
  d INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, mode)
);
CREATE INDEX IF NOT EXISTS mix_ratings_mode ON mix_ratings(mode, rating DESC);
