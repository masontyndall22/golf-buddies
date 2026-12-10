// APP FILE: the example "items" entity. Copy this file to add another entity (see CLAUDE.md).
//
//   GET    /api/items          all items                       (no PIN: reads are public)
//   POST   /api/items          add one   {pin, title, note, addedBy?, endpoint?}
//   PUT    /api/items/:id      edit one  {pin, title, note, endpoint?}
//   DELETE /api/items/:id      delete    {pin}
//
// Writes return the full list ({ok, items, updated}) so the app updates without a second request.
// New and edited items push a notification to every other subscribed phone.
import { fail, json, readBody, checkPin, norm, keyOf, now } from './lib.js';
import { notifyAll } from './push.js';

const MAX = { title: 80, note: 280, name: 24 };

export async function itemsRoute(m, path, request, env, ctx) {
  if (m === 'GET' && path === '/api/items') return json({ ok: true, ...(await snapshot(env)) });

  if (m === 'POST' && path === '/api/items') {
    const body = await readBody(request);
    checkPin(body, env);
    const saved = await addItem(env, clean(body));
    ctx.waitUntil(notifyAll(env, message(saved, true), body.endpoint));
    return json({ ok: true, saved, ...(await snapshot(env)) }, 201);
  }

  const one = path.match(/^\/api\/items\/(\d+)$/);
  if (one && m === 'PUT') {
    const body = await readBody(request);
    checkPin(body, env);
    const saved = await editItem(env, Number(one[1]), clean(body));
    ctx.waitUntil(notifyAll(env, message(saved, false), body.endpoint));
    return json({ ok: true, saved, ...(await snapshot(env)) });
  }

  if (one && m === 'DELETE') {
    const body = await readBody(request);
    checkPin(body, env);
    await env.DB.prepare('DELETE FROM items WHERE id = ?').bind(Number(one[1])).run();
    return json({ ok: true, ...(await snapshot(env)) });
  }

  return null; // not an items route
}

// What other phones see when an item is added or changed.
function message(item, isNew) {
  return {
    title: isNew ? `New: ${item.title}` : `Updated: ${item.title}`,
    body: [item.addedBy && `from ${item.addedBy}`, item.note].filter(Boolean).join(' · ') || 'Tap to open',
    url: './#list',
    tag: `item-${item.id}`,
  };
}

// Validate and clean everything the app sends. Never trust the front end's checks alone.
function clean(body) {
  const title = norm(body.title).slice(0, MAX.title);
  const note = norm(body.note).slice(0, MAX.note);
  const addedBy = norm(body.addedBy).slice(0, MAX.name);
  if (!title) fail(400, 'A title is required.');
  return { title, note, addedBy };
}

function dupError(row) { fail(409, `“${row.title}” is already on the list. Edit that one instead.`); }

async function addItem(env, r) {
  const dup = await env.DB.prepare('SELECT * FROM items WHERE title_key = ?').bind(keyOf(r.title)).first();
  if (dup) dupError(dup);
  const t = now();
  try {
    const row = await env.DB.prepare(
      `INSERT INTO items (title, title_key, note, added_by, created_on, updated_at)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
    ).bind(r.title, keyOf(r.title), r.note, r.addedBy, t.slice(0, 10), t).first();
    return toApi(row);
  } catch (err) {
    // Two phones saving the same title at once: the UNIQUE index catches the second.
    if (/UNIQUE/i.test(String(err.message))) dupError({ title: r.title });
    throw err;
  }
}

async function editItem(env, id, r) {
  const existing = await env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(id).first();
  if (!existing) fail(404, 'That item no longer exists. Refresh and try again.');
  const dup = await env.DB.prepare('SELECT * FROM items WHERE title_key = ? AND id != ?').bind(keyOf(r.title), id).first();
  if (dup) dupError(dup);
  const row = await env.DB.prepare(
    'UPDATE items SET title = ?, title_key = ?, note = ?, updated_at = ? WHERE id = ? RETURNING *',
  ).bind(r.title, keyOf(r.title), r.note, now(), id).first();
  return toApi(row); // created_on and added_by are kept from the first save
}

// Database row (snake_case) -> API shape (camelCase). The app only ever sees this shape.
const toApi = (row) => ({
  id: row.id, title: row.title, note: row.note, addedBy: row.added_by, date: row.created_on, updated: row.updated_at,
});

async function snapshot(env) {
  const { results } = await env.DB.prepare('SELECT * FROM items ORDER BY id').all();
  const updated = results.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '') || null;
  return { updated, items: results.map(toApi) };
}
