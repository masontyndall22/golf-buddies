// APP FILE: player profiles and friendships.
//
//   POST   /api/players          add a profile   {pin, name, homeCourse?, manualIndex?}
//   PUT    /api/players/:id      edit a profile  {pin, name, homeCourse?, manualIndex?}
//   POST   /api/friends          become friends  {pin, a, b}   (player ids; mutual)
//   DELETE /api/friends          unfriend        {pin, a, b}
//
// Writes return the full snapshot (see snapshot.js).
import { fail, json, readBody, checkPin, norm, keyOf, now } from './lib.js';
import { notifyAll } from './push.js';
import { LIMITS } from './golf.js';
import { snapshot } from './snapshot.js';

const MAX = { name: 24, course: 60 };

export async function playersRoute(m, path, request, env, ctx) {
  if (m === 'POST' && path === '/api/players') {
    const body = await readBody(request);
    checkPin(body, env);
    const p = clean(body);
    await refuseDuplicate(env, p.name, 0);
    const t = now();
    const row = await env.DB.prepare(
      `INSERT INTO players (name, name_key, home_course, manual_index10, created_on, updated_at)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
    ).bind(p.name, keyOf(p.name), p.homeCourse, p.manualIndex10, t.slice(0, 10), t).first();
    ctx.waitUntil(notifyAll(env, { title: `${row.name} joined Golf Buddies`, body: 'Add them as a friend to follow their scores.', url: './#players', tag: `player-${row.id}` }, body.endpoint));
    return json({ ok: true, saved: { id: row.id }, ...(await snapshot(env)) }, 201);
  }

  const one = path.match(/^\/api\/players\/(\d+)$/);
  if (one && m === 'PUT') {
    const body = await readBody(request);
    checkPin(body, env);
    const id = Number(one[1]);
    const p = clean(body);
    await refuseDuplicate(env, p.name, id);
    const row = await env.DB.prepare(
      'UPDATE players SET name = ?, name_key = ?, home_course = ?, manual_index10 = ?, updated_at = ? WHERE id = ? RETURNING id',
    ).bind(p.name, keyOf(p.name), p.homeCourse, p.manualIndex10, now(), id).first();
    if (!row) fail(404, 'That player no longer exists. Refresh and try again.');
    return json({ ok: true, ...(await snapshot(env)) });
  }

  if (path === '/api/friends' && (m === 'POST' || m === 'DELETE')) {
    const body = await readBody(request);
    checkPin(body, env);
    const a = Math.min(Number(body.a), Number(body.b));
    const b = Math.max(Number(body.a), Number(body.b));
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || a === b) fail(400, 'Pick two different players.');
    if (m === 'POST') {
      const found = await env.DB.prepare('SELECT COUNT(*) AS n FROM players WHERE id IN (?, ?)').bind(a, b).first();
      if (found.n !== 2) fail(404, 'That player no longer exists. Refresh and try again.');
      await env.DB.prepare('INSERT OR IGNORE INTO friendships (a_id, b_id, created_at) VALUES (?, ?, ?)').bind(a, b, now()).run();
    } else {
      await env.DB.prepare('DELETE FROM friendships WHERE a_id = ? AND b_id = ?').bind(a, b).run();
    }
    return json({ ok: true, ...(await snapshot(env)) });
  }

  return null;
}

function clean(body) {
  const name = norm(body.name).slice(0, MAX.name);
  if (!name) fail(400, 'A name is required.');
  const homeCourse = norm(body.homeCourse).slice(0, MAX.course);
  let manualIndex10 = null;
  const raw = norm(body.manualIndex).replace(/^\+/, '-'); // "+2.1" is a plus handicap: stored as -21
  if (raw) {
    manualIndex10 = Math.round(Number(raw) * 10);
    if (!Number.isFinite(manualIndex10) || manualIndex10 < LIMITS.index10[0] || manualIndex10 > LIMITS.index10[1]) {
      fail(400, 'Starting index should be between +10.0 and 54.0, e.g. 14.2.');
    }
  }
  return { name, homeCourse, manualIndex10 };
}

async function refuseDuplicate(env, name, id) {
  const dup = await env.DB.prepare('SELECT name FROM players WHERE name_key = ? AND id != ?').bind(keyOf(name), id).first();
  if (dup) fail(409, `There’s already a player called “${dup.name}”. Pick them in Settings instead.`);
}
