# About this app

<!-- APP FILE. Fill this in after renaming (TEMPLATE.md step 2). Claude reads it at the start of
     every chat, so anything you'd otherwise have to re-explain belongs here. Keep it short. -->

- **Name:** Template App
- **Live site:** https://REPLACE_ME.github.io/REPLACE_ME/
- **Worker:** https://REPLACE_ME-api.REPLACE_ME.workers.dev
- **Database:** REPLACE_ME-db (Cloudflare D1)
- **What it's for:** REPLACE_ME (one or two sentences)
- **Who uses it:** REPLACE_ME (e.g. me and four friends, mostly iPhones)

## Data

| Entity | Fields | Rules |
|--------|--------|-------|
| items (example) | title, note, addedBy, date | title unique (ignores case and extra spaces) |

## Tabs

- **List:** everything, newest first, search, Edit.
- **Add:** add or edit one item; Delete while editing.

## Notifications

- New or edited item → every other subscribed phone.

## Decisions and preferences

<!-- Things a future chat should know, newest first. e.g.
- 2026-12-12: scores are 0.0–10.0, one decimal, stored as tenths.
- 2026-12-12: no accounts; likes are by display name. -->

## Database migrations run

<!-- Keep a log so you know what the live database has. e.g.
- 0002_add_rating.sql (2026-12-15) -->
