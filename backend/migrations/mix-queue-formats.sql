-- Live D1 migration: add multi-select 1-map / 2-map format support to Quick Queue
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/mix-queue-formats.sql

ALTER TABLE queue_parties ADD COLUMN formats TEXT NOT NULL DEFAULT '1,2';
ALTER TABLE queue_matches ADD COLUMN map_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE queue_matches ADD COLUMN final_map_b TEXT;
