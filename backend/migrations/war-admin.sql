-- Live D1 migration: add war_admin flag on users and grant War Admin to BrianDJ (id=3)
-- Run once against production D1 BEFORE deploying the updated Worker:
--   npx wrangler d1 execute clanbase --remote --config backend/wrangler.toml --file backend/migrations/war-admin.sql

ALTER TABLE users ADD COLUMN war_admin INTEGER NOT NULL DEFAULT 0;
UPDATE users SET war_admin = 1 WHERE id = 3 AND lower(nick) = 'briandj';
