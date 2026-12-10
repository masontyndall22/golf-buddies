# About this app

<!-- APP FILE. Claude reads it at the start of every chat, so anything you'd otherwise have to
     re-explain belongs here. Keep it short. -->

- **Name:** Golf Buddies
- **Live site:** https://masontyndall22.github.io/golf-buddies/
- **Worker:** https://golf-buddies-api.REPLACE_ME.workers.dev
- **Database:** golf-buddies-db (Cloudflare D1)
- **What it's for:** One place for a group of friends to post golf scores, keep a World Handicap
  System index, and challenge each other to net-score matches without playing together.
- **Who uses it:** Mason and golf friends, mostly iPhones.

## Data

| Entity | Fields | Rules |
|--------|--------|-------|
| players | name, homeCourse, manualIndex10 (starting index) | name unique (ignores case/spaces). No logins: each phone picks "You are" in Settings |
| friendships | a_id < b_id | mutual, one row per pair |
| rounds | player, date, course, tee, par, rating10, slope, score, diff10, note, source, challengeId, index10 | 18 holes only. `round_key` (player, date, course, score) refuses duplicates and makes imports safe to re-run |
| challenges | from, to, created_on, play_by (≤ 30 days), note, revealed_at | scores hidden until both are in; expires the day after play_by |

## Maths (worker/src/golf.js, shared by Worker and app)

- Differential = 113 / Slope × (Score − Rating), nearest tenth.
- Index = lowest 8 of the last 20 differentials averaged (WHS table + adjustments for 3–19 rounds), cap 54.0.
  Fewer than 3 rounds: the profile's starting index, if any.
- Not yet: net double bogey cap (needs hole scores), PCC, soft/hard caps, 9-hole rounds.
- Challenge: Course Handicap = Index × Slope / 113 + (Rating − Par), rounded; Net = Score − Course
  Handicap; lower net wins, equal is halved. Each player's index is locked in when they post.
- The app imports `worker/src/golf.js` directly (GitHub Pages serves the whole repo), so there's one copy.
  Keep that file free of imports. Tests: `node tests/golf.test.mjs`.

## Tabs

- **Feed:** rounds from me + friends (or everyone), handicap strip, Edit my own rounds.
- **Post:** post or edit a round (course autofills par/rating/slope from earlier rounds); import a CSV.
- **Duels:** start a challenge, post my score, see revealed results with the net breakdown.
- **Players:** my profile, everyone's index with the rounds that count, add/remove friends.

## Notifications

- New player, new round, CSV import, new challenge, a challenge score posted (score hidden), result revealed.
  All go to every subscribed phone (no per-player targeting yet).

## Imports (checked 2026-12)

- **Works:** manual entry, CSV file (`rounds-template.csv`; headers matched loosely, US dates OK).
- **Not available, shown as such in the app (js/importers.js):** Garmin (Golf API is licensed
  partner-only; personal API has no golf), TheGrint (no public API), 18Birdies (no API, no export).

## Decisions and preferences

- 2026-12-10: shared group PIN + pick your profile (Mason chose this over per-player accounts).
- 2026-12-10: challenge rounds are saved as normal rounds with `challenge_id`; the Worker leaves them
  out of reads (and handicaps) until the challenge is revealed or expires.

## Database migrations run

- schema.sql (fresh install)
