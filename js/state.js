// APP FILE: the example "items" entity. Rename or copy it for your app's own data.
// The only place app data changes. Pages read with get() and react with subscribe() from store.js.
//
// An item looks like { id, title, note, addedBy, date, updated } in the app and the API.
import { call, hasApi, fetchSnapshot } from './api.js';
import { get, set, readJson, storeJson, requirePin } from './store.js';
import { keyOf, localDate } from './format.js';

const CACHE = 'cache';     // last list from the API, so the app opens offline
const PREVIEW = 'preview'; // preview mode only (no API_BASE): edits saved on this phone
const SEEN = 'seen';       // item ids this phone has shown, for the NEW badge

// App state lives in the same container as the shell state.
set({ items: [], updated: null, loading: true, error: null, editing: null });

// ---------- API endpoints for this entity ----------

const itemsApi = {
  list: () => call('GET', '/api/items'),
  create: (body) => call('POST', '/api/items', body),
  update: (id, body) => call('PUT', `/api/items/${id}`, body),
  remove: (id, body) => call('DELETE', `/api/items/${id}`, body),
};

// ---------- Helpers ----------

export const findByTitle = (items, title) => items.find((i) => keyOf(i.title) === keyOf(title)) || null;

// ---------- "New" badge (per phone) ----------
// An item is new until this phone has shown it in the list. The very first load counts everything as seen.

let seen = (() => { const a = readJson(SEEN); return Array.isArray(a) ? new Set(a) : null; })();
export const isNew = (item) => Boolean(seen) && !seen.has(String(item.id));
export function markSeen(items) {
  const fresh = items.filter(isNew);
  if (!fresh.length) return;
  fresh.forEach((i) => seen.add(String(i.id)));
  storeJson(SEEN, [...seen]);
}
function baselineSeen(items) {
  if (seen) return;
  seen = new Set(items.map((i) => String(i.id)));
  storeJson(SEEN, [...seen]);
}

// ---------- Load ----------

function apply(snap) {
  const items = Array.isArray(snap?.items) ? snap.items : [];
  if (items.length) baselineSeen(items);
  set({ items, updated: snap?.updated || null, loading: false, error: null });
  if (hasApi()) storeJson(CACHE, { items, updated: snap?.updated || null });
}

export async function load() {
  if (!get().items.length) {
    const cached = hasApi() ? readJson(CACHE) : null;
    if (cached) apply(cached); else set({ loading: true });
  }
  try {
    if (hasApi()) {
      apply(await itemsApi.list());
    } else {
      const snap = await fetchSnapshot();
      apply({ ...snap, items: readJson(PREVIEW) || snap.items });
    }
  } catch (e) {
    set({ loading: false, error: e.message });
  }
}

// ---------- Edit mode ----------

export function startEdit(id) {
  const hit = get().items.find((i) => i.id === id);
  if (hit) set({ editing: { ...hit } });
}
export function cancelEdit() { if (get().editing) set({ editing: null }); }

// ---------- Writes ----------

// entry: { title, note } already trimmed by the form. Throws with a readable message.
export async function saveItem(entry) {
  const { items, editing, name, push } = get();
  const clash = findByTitle(items, entry.title);
  if (clash && clash.id !== editing?.id) throw new Error(`“${clash.title}” is already on the list. Edit that one instead.`);

  if (!hasApi()) {
    const now = new Date().toISOString();
    const next = editing
      ? items.map((i) => (i.id === editing.id ? { ...i, ...entry, updated: now } : i))
      : [...items, { id: Date.now(), ...entry, addedBy: name, date: localDate(), updated: now }];
    storeJson(PREVIEW, next);
    set({ items: next, editing: null });
    markSeen(next);
    return { preview: true, edited: Boolean(editing) };
  }

  // endpoint: this phone's push address, so the Worker doesn't notify the phone that saved.
  const body = { ...entry, pin: requirePin(), addedBy: name, endpoint: push.endpoint };
  const res = editing ? await itemsApi.update(editing.id, body) : await itemsApi.create(body);
  apply(res);
  set({ editing: null });
  markSeen(get().items);
  return { preview: false, edited: Boolean(editing) };
}

export async function deleteItem(id) {
  if (!hasApi()) {
    const next = get().items.filter((i) => i.id !== id);
    storeJson(PREVIEW, next);
    set({ items: next, editing: null });
    return;
  }
  apply(await itemsApi.remove(id, { pin: requirePin() }));
  set({ editing: null });
}
