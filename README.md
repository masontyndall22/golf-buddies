# app-template

A starting point for small phone apps shared with friends: install to the Home Screen, save to a
shared database with a PIN, get notified when someone adds something. Extracted from Caffiend.

- **Front end:** vanilla HTML/CSS/JS ES modules, no build step, hosted free on GitHub Pages, works
  offline (service worker), installable (PWA).
- **Back end:** one Cloudflare Worker (no dependencies) + D1 (SQLite), free plan.
- **Writes** need a shared PIN; **names** (no accounts) label who added what.
- **Notifications:** native Web Push (VAPID) from the Worker, no third-party service.
- **Preview mode:** with no Worker configured, the app runs on sample data and saves on the phone,
  so you can design first and add the backend later.

It ships with one example entity, **items** (title + note), a List tab, an Add/Edit form, and a
Settings sheet (name, PIN, notifications). Replace the example with your app's own data.

## Start here

| File | For |
|------|-----|
| [TEMPLATE.md](TEMPLATE.md) | **You:** making a new app, step by step (GitHub Pages + Cloudflare), changing the database, pulling template updates into apps |
| [docs/NEW-APP-PROMPT.md](docs/NEW-APP-PROMPT.md) | **Copy-paste prompts** for new Claude chats: new app, new feature, shell fix, bug |
| [CLAUDE.md](CLAUDE.md) | **Claude:** stack rules, file map, shipping checklist, recipes (field, entity, tab, migration, push) |
| [APP.md](APP.md) | Per-app notes: fill in once per app |

## How it fits together

```
 Phone (installed PWA, GitHub Pages)
   │  GET    /api/items            ─┐
   │  POST   /api/items      (PIN)  │
   │  PUT    /api/items/:id  (PIN)  ├─▶ Cloudflare Worker ──▶ D1 database (items, push_subs)
   │  DELETE /api/items/:id  (PIN)  │          │
   │  POST   /api/push/subscribe   ─┘          └──▶ Web Push to every other subscribed phone
   ▲
   └── sw.js shows the notification; tapping it opens the app
```

## Try it locally

```
python3 -m http.server 8080
```

Open http://localhost:8080. It runs in preview mode on `data.json`.
