-- Course library: par, rating, slope and hole pars saved once per course and tees.
-- Run once on an existing database, BEFORE `npx wrangler deploy`:
--   cd worker && npx wrangler d1 execute golf-buddies-db --remote --file=migrations/0002_course_tees.sql
-- It starts empty; the Worker fills it from the existing rounds the first time the app loads.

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
