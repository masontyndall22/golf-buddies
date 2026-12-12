-- Full CURRENT database schema (Cloudflare D1, which is SQLite). FRESH INSTALL ONLY.
-- Apply to a brand-new database with:
--   npx wrangler d1 execute golf-buddies-db --remote --file=schema.sql
-- An existing database never re-runs this file: changes go in migrations/ (see migrations/README.md),
-- and this file is updated in the same commit so it always describes the latest shape.
-- Decimals are whole-number tenths (rating 71.4 -> 714), per CLAUDE.md rule 7.

-- A golfer's profile. No logins: each phone picks which profile is "me" in Settings.
CREATE TABLE IF NOT EXISTS players (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT    NOT NULL,
  name_key        TEXT    NOT NULL UNIQUE,        -- lower-case: no two players with the same name
  home_course     TEXT    NOT NULL DEFAULT '',
  manual_index10  INTEGER CHECK (manual_index10 IS NULL OR manual_index10 BETWEEN -100 AND 540),
                                                  -- starting index (e.g. from GHIN), used until 3 rounds exist
  created_on      TEXT    NOT NULL,
  updated_at      TEXT    NOT NULL
);

-- Friends are mutual: one row per pair, lower id first.
CREATE TABLE IF NOT EXISTS friendships (
  a_id        INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  b_id        INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at  TEXT    NOT NULL,
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);

-- Head-to-head challenges. Scores stay hidden until both players have submitted (revealed_at set).
CREATE TABLE IF NOT EXISTS challenges (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id      INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  to_id        INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_on   TEXT    NOT NULL,                  -- YYYY-MM-DD: rounds played from this day count
  play_by      TEXT    NOT NULL,                  -- YYYY-MM-DD: last day to play
  note         TEXT    NOT NULL DEFAULT '',
  revealed_at  TEXT,                              -- ISO time the second score arrived
  updated_at   TEXT    NOT NULL,
  CHECK (from_id != to_id)
);

-- One 18-hole round. A round submitted for a challenge has challenge_id set and stays hidden from
-- everyone (and out of handicaps) until that challenge is revealed or expires.
CREATE TABLE IF NOT EXISTS rounds (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  played_on     TEXT    NOT NULL,                 -- YYYY-MM-DD
  course        TEXT    NOT NULL,
  tee           TEXT    NOT NULL DEFAULT '',
  par           INTEGER NOT NULL CHECK (par BETWEEN 54 AND 80),
  rating10      INTEGER NOT NULL CHECK (rating10 BETWEEN 500 AND 850),
  slope         INTEGER NOT NULL CHECK (slope BETWEEN 55 AND 155),
  score         INTEGER NOT NULL CHECK (score BETWEEN 50 AND 200),
  diff10        INTEGER NOT NULL,                 -- WHS score differential, tenths
  note          TEXT    NOT NULL DEFAULT '',
  holes         TEXT,                             -- optional JSON {s:[18 scores], p:[18 pars]|null}
  source        TEXT    NOT NULL DEFAULT 'manual', -- manual | csv | challenge
  round_key     TEXT    NOT NULL UNIQUE,          -- player|date|course|score: refuses double imports
  challenge_id  INTEGER REFERENCES challenges(id) ON DELETE SET NULL,
  index10       INTEGER,                          -- challenge only: index locked in at submission
  added_by      TEXT    NOT NULL DEFAULT '',
  created_on    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS rounds_player ON rounds (player_id, played_on);
CREATE UNIQUE INDEX IF NOT EXISTS rounds_one_per_challenge ON rounds (challenge_id, player_id) WHERE challenge_id IS NOT NULL;

-- The course library: one row per course + tees, saved the first time anyone posts a round there.
-- Later rounds reuse it (the form fills in slope, rating, par and hole pars). Only missing hole pars are
-- ever added later; existing values are never overwritten. Survives deleting the round it came from.
CREATE TABLE IF NOT EXISTS course_tees (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  course_key  TEXT    NOT NULL,                 -- matching key (courseKey in golf.js)
  course      TEXT    NOT NULL,                 -- first spelling saved
  tee_key     TEXT    NOT NULL DEFAULT '',
  tee         TEXT    NOT NULL DEFAULT '',
  par         INTEGER NOT NULL CHECK (par BETWEEN 54 AND 80),
  rating10    INTEGER NOT NULL CHECK (rating10 BETWEEN 500 AND 850),
  slope       INTEGER NOT NULL CHECK (slope BETWEEN 55 AND 155),
  hole_pars   TEXT,                             -- optional JSON [18 pars]
  created_on  TEXT    NOT NULL,
  UNIQUE (course_key, tee_key)
);

-- Scorecard screenshots read by Claude and waiting for their player to check and post them
-- (sent from the iPhone Shortcut). Deleted when posted or discarded; older than 14 days are pruned.
CREATE TABLE IF NOT EXISTS drafts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  fields      TEXT    NOT NULL,                 -- JSON: {date, course, tee, par, rating, slope, score, note}
  created_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS drafts_player ON drafts (player_id);

-- SHELL TABLE: web push subscriptions, one row per phone. Keep in every app.
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint    TEXT PRIMARY KEY,                 -- the browser's push URL
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

