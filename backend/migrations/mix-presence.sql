-- Live D1 migration: Mix room presence ("On page" + "away" indicator)
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler@4.176.1 d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/mix-presence.sql

ALTER TABLE mix_members ADD COLUMN seen INTEGER;
