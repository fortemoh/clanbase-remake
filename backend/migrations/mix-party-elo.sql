-- Live D1 migration: store Quick Queue party size on mix_members for premade party ELO risk handicap
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/mix-party-elo.sql

ALTER TABLE mix_members ADD COLUMN party_size INTEGER NOT NULL DEFAULT 1;
