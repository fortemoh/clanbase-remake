-- Live D1 migration: per-player pop_now vote (lets Start-now voters skip redundant Ready Check Accept)
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/mix-queue-v2.sql

ALTER TABLE queue_members ADD COLUMN pop_now INTEGER NOT NULL DEFAULT 0;
