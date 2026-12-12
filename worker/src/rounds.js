// APP FILE: rounds (18-hole scores).
//
//   POST   /api/rounds          add one     {pin, playerId, date, course, tee?, par, rating, slope, score, note?,
//                                            holeScores?: [18], holePars?: [18]}   (hole by hole is optional)
//   PUT    /api/rounds/:id      edit one    same fields (not allowed for challenge rounds)
//   DELETE /api/rounds/:id      delete one  {pin}       (not allowed for challenge rounds)
//   POST   /api/rounds/import   many at once {pin, playerId, source:'csv', rows:[{date, course, tee, par, rating, slope, score, note}]}
//
// rating is the decimal Course Rating (71.4); it's stored as tenths. The differential is worked out
// here (golf.js), never trusted from the app.
import { fail, json, readBody, checkPin, norm, keyOf, now } from './lib.js';
import { notifyAll } from './push.js';
import { differential10, roundProblem, cleanHoles } from './golf.js';
import { snapshot, today } from './snapshot.js';
import { saveCourseStmt, withKnownPars } from './courses.js';

const MAX = { course: 60, tee: 20, note: 140, name: 24, importRows: 200 };
const SOURCES = ['manual', 'csv'];

export async function roundsRoute(m, path, request, env, ctx) {
  if (m === 'POST' && path === '/api/rounds') {
    const body = await readBody(request);
    checkPin(body, env);
    const player = await playerOrFail(env, body.playerId);
    const r = await withKnownPars(env, cleanRound(body));
    const row = await insertRound(env, player.id, r, { source: 'manual', addedBy: norm(body.addedBy).slice(0, MAX.name) });
    await saveCourseStmt(env, r).run(); // first time at this course + tees: remember it
    ctx.waitUntil(notifyAll(env, {
      title: `${player.name} shot ${row.score}`,
      body: `${row.course}${row.tee ? ` (${row.tee})` : ''} · par ${row.par}`,
      url: './#feed', tag: `round-${row.id}`,
    }, body.endpoint));
    return json({ ok: true, saved: { id: row.id }, ...(await snapshot(env)) }, 201);
  }

  if (m === 'POST' && path === '/api/rounds/import') {
    const body = await readBody(request);
    checkPin(body, env);
    const player = await playerOrFail(env, body.playerId);
    const source = SOURCES.includes(body.source) ? body.source : 'csv';
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!rows.length) fail(400, 'There were no rounds to import.');
    if (rows.length > MAX.importRows) fail(400, `Import at most ${MAX.importRows} rounds at a time.`);
    const clean = rows.map((x, i) => {
      try { return cleanRound(x); } catch (e) { fail(400, `Row ${i + 1}: ${e.message}`); }
    });
    const t = now();
    const stmts = clean.map((r) => insertStmt(env, player.id, r, { source, addedBy: norm(body.addedBy).slice(0, MAX.name) }, t, true));
    const res = await env.DB.batch([...stmts, ...clean.map((r) => saveCourseStmt(env, r))]).then((all) => all.slice(0, stmts.length));
    const imported = res.reduce((n, x) => n + (x.meta?.changes || 0), 0);
    if (imported) {
      ctx.waitUntil(notifyAll(env, { title: `${player.name} imported ${imported} round${imported === 1 ? '' : 's'}`, body: 'Tap to see the feed', url: './#feed', tag: `import-${player.id}` }, body.endpoint));
    }
    return json({ ok: true, imported, skipped: clean.length - imported, ...(await snapshot(env)) });
  }

  const one = path.match(/^\/api\/rounds\/(\d+)$/);
  if (one && (m === 'PUT' || m === 'DELETE')) {
    const body = await readBody(request);
    checkPin(body, env);
    const id = Number(one[1]);
    const existing = await env.DB.prepare('SELECT * FROM rounds WHERE id = ?').bind(id).first();
    if (!existing) fail(404, 'That round no longer exists. Refresh and try again.');
    if (existing.challenge_id) fail(409, 'This round settled a challenge, so it can’t be changed.');
    if (m === 'DELETE') {
      await env.DB.prepare('DELETE FROM rounds WHERE id = ?').bind(id).run();
    } else {
      const r = await withKnownPars(env, cleanRound(body));
      try {
        await env.DB.prepare(
          `UPDATE rounds SET played_on = ?, course = ?, tee = ?, par = ?, rating10 = ?, slope = ?, score = ?, diff10 = ?,
             note = ?, holes = ?, round_key = ?, updated_at = ? WHERE id = ?`,
        ).bind(r.date, r.course, r.tee, r.par, r.rating10, r.slope, r.score, differential10(r.score, r.rating10, r.slope),
          r.note, r.holes, roundKey(existing.player_id, r), now(), id).run();
      } catch (err) { dupOrThrow(err); }
      await saveCourseStmt(env, r).run();
    }
    return json({ ok: true, ...(await snapshot(env)) });
  }

  return null;
}

export async function playerOrFail(env, id) {
  const p = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(Number(id) || 0).first();
  if (!p) fail(400, 'Pick who you are in Settings (the bell, top right) first.');
  return p;
}

// Validate one round from the app or an import row. Throws fail(400, sentence).
export function cleanRound(body) {
  const date = norm(body.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) fail(400, 'The date should look like 2026-05-31.');
  if (date > tomorrow()) fail(400, 'That date is in the future.');
  const course = norm(body.course).slice(0, MAX.course);
  if (!course) fail(400, 'Which course? Add its name.');
  const r = {
    date, course,
    tee: norm(body.tee).slice(0, MAX.tee),
    par: toInt(body.par),
    rating10: Math.round(Number(norm(body.rating)) * 10),
    slope: toInt(body.slope),
    score: toInt(body.score),
    note: norm(body.note).slice(0, MAX.note),
  };
  const problem = roundProblem(r);
  if (problem) fail(400, problem);
  const h = cleanHoles(body.holeScores, body.holePars, r.score, r.par);
  if (h.error) fail(400, h.error);
  r.holes = h.holes ? JSON.stringify(h.holes) : null;
  return r;
}

const toInt = (v) => { const n = Number(norm(v)); return Number.isInteger(n) ? n : NaN; };
const tomorrow = () => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
export const roundKey = (playerId, r) => `${playerId}|${r.date}|${keyOf(r.course)}|${r.score}`;

function insertStmt(env, playerId, r, extra, t, ignoreDup = false) {
  return env.DB.prepare(
    `INSERT ${ignoreDup ? 'OR IGNORE ' : ''}INTO rounds
       (player_id, played_on, course, tee, par, rating10, slope, score, diff10, note, holes, source, round_key,
        challenge_id, index10, added_by, created_on, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  ).bind(playerId, r.date, r.course, r.tee, r.par, r.rating10, r.slope, r.score, differential10(r.score, r.rating10, r.slope),
    r.note, r.holes, extra.source, roundKey(playerId, r), extra.challengeId ?? null, extra.index10 ?? null, extra.addedBy || '', t, t);
}

export async function insertRound(env, playerId, r, extra) {
  try {
    return await insertStmt(env, playerId, r, extra, now()).first();
  } catch (err) { dupOrThrow(err); }
}

function dupOrThrow(err) {
  if (/UNIQUE/i.test(String(err.message))) fail(409, 'That round is already saved (same day, course and score).');
  throw err;
}
