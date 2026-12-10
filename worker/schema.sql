-- Full CURRENT database schema (Cloudflare D1, which is SQLite). FRESH INSTALL ONLY.
-- Apply to a brand-new database with:
--   npx wrangler d1 execute REPLACE_ME-db --remote --file=schema.sql
-- An existing database never re-runs this file: changes go in migrations/ (see migrations/README.md),
-- and this file is updated in the same commit so it always describes the latest shape.

-- Example entity. Rename or copy for your app.
CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT    NOT NULL,                 -- display spelling
  title_key   TEXT    NOT NULL UNIQUE,          -- lower-case, single-spaced: the database refuses duplicates
  note        TEXT    NOT NULL DEFAULT '',
  added_by    TEXT    NOT NULL DEFAULT '',      -- display name from Settings (no accounts)
  created_on  TEXT    NOT NULL,                 -- YYYY-MM-DD, kept on edit
  updated_at  TEXT    NOT NULL                  -- ISO timestamp
);

-- SHELL TABLE: web push subscriptions, one row per phone. Keep in every app.
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint    TEXT PRIMARY KEY,                 -- the browser's push URL
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
