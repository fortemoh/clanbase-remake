-- Live D1 migration: add streak column to mix_ratings for Player Mix Ladders (Default & Realism)
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/mix-ladder-streak.sql

ALTER TABLE mix_ratings ADD COLUMN streak INTEGER NOT NULL DEFAULT 0;
