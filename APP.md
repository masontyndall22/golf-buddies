# About this app

<!-- APP FILE. Claude reads it at the start of every chat, so anything you'd otherwise have to
     re-explain belongs here. Keep it short. -->

- **Name:** DropZone (repo, Worker and database keep the golf-buddies slug)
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
| course_tees | course_key, tee_key (unique), course, tee, par, rating10, slope, hole_pars | The course library. Saved the FIRST time a course + tees is posted (par, rating, slope, hole pars); later rounds reuse it and only missing hole pars are ever added. Survives deleting the round. Challenge rounds don't register courses |
| rounds | player, date, course, tee, par, rating10, slope, score, diff10, note, holes, source, challengeId, index10 | 18 holes only. `round_key` (player, date, course, score) refuses duplicates and makes imports safe to re-run |
| challenges | from, to, created_on, play_by (≤ 30 days), note, revealed_at | scores hidden until both are in; expires the day after play_by |
| drafts | player, fields (JSON), created_at | screenshot results from the Shortcut; read/deleted with the PIN; pruned after 14 days |

## Maths (worker/src/golf.js, shared by Worker and app)

- Differential = 113 / Slope × (Score − Rating), nearest tenth.
- Index = lowest 8 of the last 20 differentials averaged (WHS table + adjustments for 3–19 rounds), cap 54.0.
  Fewer than 3 rounds: the profile's starting index, if any.
- Not yet: net double bogey cap (needs hole scores), PCC, soft/hard caps, 9-hole rounds.
- Challenge: Course Handicap = Index × Slope / 113 + (Rating − Par), rounded; Net = Score − Course
  Handicap; lower net wins, equal is halved. Each player's index is locked in when they post.
- The app imports `worker/src/golf.js` directly (GitHub Pages serves the whole repo), so there's one copy.
  Keep that file free of imports. Tests: `node tests/golf.test.mjs` and `node tests/scan.test.mjs` (fake Claude API).

## Tabs

- **Feed:** rounds from me + friends (or everyone), handicap strip, Edit my own rounds, "Scorecard" on rounds that have hole scores.
- **Post:** Shortcut inbox, "Fill from a screenshot", post or edit a round (course autofills par/rating/slope, and hole pars), optional hole-by-hole grid, import a CSV, Shortcut setup steps.
- **Duels:** start a challenge, post my score, see revealed results with the net breakdown.
- **Players:** my profile, everyone's index with the rounds that count, add/remove friends.

## Notifications

- New player, new round, CSV import, new challenge, a challenge score posted (score hidden), result revealed.
  All go to every subscribed phone (no per-player targeting yet).

## Imports (checked 2026-12)

- **Works:** manual entry, CSV file (`rounds-template.csv`; headers matched loosely, US dates OK), and
  **screenshots**: `worker/src/scan.js` reads the picture and returns a draft that fills the Post (or
  challenge score) form. Reader: free Cloudflare Workers AI (`@cf/meta/llama-3.2-11b-vision-instruct`,
  `[ai]` binding, 10,000 free neurons/day, about 25 per screenshot) by default, or Claude (`claude-opus-5-5`)
  when the optional `ANTHROPIC_API_KEY` secret is set. One-time step for the free model: Cloudflare
  dashboard → AI → Workers AI → Playground → llama-3.2-11b-vision-instruct → send `agree` (Meta licence).
  Rating/slope/par that aren't on the screenshot come from earlier rounds at that course.
- **iPhone Shortcut** (iOS can't put a web app in the Share menu): Share → DropZone posts the image to
  `/api/inbox` with the PIN and player name; it waits in the `drafts` table and shows at the top of Post
  ("From your Shortcut") for that player to Review or Discard. Setup steps are in the app (Post tab).
- **Not available, shown as such in the app (js/importers.js):** Garmin (Golf API is licensed
  partner-only; personal API has no golf), TheGrint (no public API), 18Birdies (no API, no export).

## Decisions and preferences

- 2026-12-10: hole-by-hole is optional (Mason asked). `rounds.holes` is JSON `{"s":[18 scores],"p":[18 pars]|null}`;
  scores must add up to the total and pars to par (`cleanHoles` in golf.js). Marks like 18Birdies:
  circle = birdie, double circle = eagle, square = bogey, double square = double bogey or worse.
  The screenshot reader works out pars from those marks when there's no Par row. Challenge scores have no grid.
- 2026-12-12: course library (Mason asked): first entry for a course + tees wins; hole pars on file are attached to later
  rounds that have scores but no pars, and the screenshot reader skips its pars step for known courses.
- 2026-12-10: free Workers AI is the default reader; Claude only if an Anthropic key is added (Mason asked for a free option).
- 2026-12-10: Mason chose screenshot import (Claude reads it) + iPhone Shortcut over text-only sharing. Everyone uses iPhones, so no Android share target.
- 2026-12-10: shared group PIN + pick your profile (Mason chose this over per-player accounts).
- 2026-12-10: challenge rounds are saved as normal rounds with `challenge_id`; the Worker leaves them
  out of reads (and handicaps) until the challenge is revealed or expires.

## Database migrations run

- schema.sql (fresh install)
- 0002_course_tees.sql (course library; starts empty, the Worker fills it from existing rounds on first load)
