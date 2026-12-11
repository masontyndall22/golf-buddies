// APP FILE: each app owns this file. Never take the template's copy when pulling shell updates.
// Site settings. Nothing here is secret: the repo and site are public.

// Shown in the header, push notifications and toasts. Also change <title>, manifest.json and sw.js.
export const APP_NAME = 'DropZone';

// Finishes the sentence "Get a notification ___." in Settings and the banner.
export const PUSH_WHAT_FOR = 'when a friend posts a round or a challenge moves';

// Prefix for everything this app stores on the phone (localStorage). Unique per app, so two apps
// served from the same github.io origin never read each other's PIN, name or cache.
export const STORAGE_PREFIX = 'golf-buddies';

// Cloudflare Worker URL, e.g. 'https://golf-buddies-api.<your-subdomain>.workers.dev'.
// Leave '' for PREVIEW MODE: the app reads data.json and saves only on this device.
export const API_BASE = 'https://golf-buddies-api.caffiend.workers.dev';

// VAPID public key from `node worker/gen-vapid.mjs`. Public by design; the private half lives only
// in the Worker as a secret. Leave '' until the Worker is set up (notifications stay hidden).
export const VAPID_PUBLIC_KEY = 'BKMmVQbu5rvtQmRYiN3Wx9pN3zR5eLqpjyoEGhxPGwY6bqBnhcw3FGzf5yiqDZG2YlSYNaYLan6O8Br6DmnzpN4';

// Sample data used in preview mode only.
export const DATA_URL = 'data.json';
