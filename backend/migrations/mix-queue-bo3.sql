-- Live D1 migration: add BO3 (3rd decider map) support for Quick Queue & Party
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/mix-queue-bo3.sql

ALTER TABLE mixes ADD COLUMN map_c TEXT;
ALTER TABLE queue_matches ADD COLUMN final_map_c TEXT;
UPDATE queue_parties SET formats = '1,2,3' WHERE formats = '1,2';
