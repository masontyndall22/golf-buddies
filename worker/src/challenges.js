// APP FILE: head-to-head challenges between two players who don't have to play together.
//
//   POST   /api/challenges              start one   {pin, fromId, toId, playBy, note?}
//   POST   /api/challenges/:id/score    submit      {pin, playerId, date, course, tee?, par, rating, slope, score}
//   DELETE /api/challenges/:id          cancel      {pin}   (only before anyone has submitted)
//
// Fairness: each player's Handicap Index is locked in when they submit (their visible rounds, or the
// starting index on their profile). Course Handicap = Index × Slope/113 + (Rating − Par); lowest net wins.
// Secrecy: the submitted round is saved with challenge_id set, and snapshot.js hides it until both
// players are in (revealed_at) or the challenge expires.
import { fail, json, readBody, checkPin, norm, now } from './lib.js';
import { notifyAll } from './push.js';
import { addDays, playingIndex10, challengeLine, challengeResult, fmtIndex } from './golf.js';
import { snapshot, today, visibleRoundsOf, entryOf } from './snapshot.js';
import { cleanRound, insertRound, playerOrFail } from './rounds.js';

const MAX_DAYS = 30;

export async function challengesRoute(m, path, request, env, ctx) {
  if (m === 'POST' && path === '/api/challenges') {
    const body = await readBody(request);
    checkPin(body, env);
    const from = await playerOrFail(env, body.fromId);
    const to = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(Number(body.toId) || 0).first();
    if (!to) fail(400, 'Pick who you want to challenge.');
    if (to.id === from.id) fail(400, 'You can’t challenge yourself.');
    const t = today();
    const playBy = norm(body.playBy);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(playBy) || playBy < t) fail(400, 'Pick a “play by” date from today on.');
    if (playBy > addDays(t, MAX_DAYS)) fail(400, `Keep it within ${MAX_DAYS} days so you’re playing around the same time.`);
    const stamp = now();
    const row = await env.DB.prepare(
      `INSERT INTO challenges (from_id, to_id, created_on, play_by, note, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
    ).bind(from.id, to.id, t, playBy, norm(body.note).slice(0, 140), stamp).first();
    ctx.waitUntil(notifyAll(env, {
      title: `${from.name} challenged ${to.name}`,
      body: `Play any 18 by ${playBy}. Net scores, revealed when both are in.`,
      url: './#duels', tag: `challenge-${row.id}`,
    }, body.endpoint));
    return json({ ok: true, saved: { id: row.id }, ...(await snapshot(env)) }, 201);
  }

  const score = path.match(/^\/api\/challenges\/(\d+)\/score$/);
  if (score && m === 'POST') {
    const body = await readBody(request);
    checkPin(body, env);
    const ch = await challengeOrFail(env, Number(score[1]));
    const player = await playerOrFail(env, body.playerId);
    if (player.id !== ch.from_id && player.id !== ch.to_id) fail(403, 'Only the two players in this challenge can submit a score.');
    if (ch.revealed_at) fail(409, 'This challenge is already decided.');
    if (addDays(ch.play_by, 1) < today()) fail(409, 'This challenge has expired.');
    const r = cleanRound(body);
    if (r.date < addDays(ch.created_on, -1) || r.date > addDays(ch.play_by, 1)) {
      fail(400, `The round has to be played between ${ch.created_on} and ${ch.play_by}.`);
    }
    const already = await env.DB.prepare('SELECT id FROM rounds WHERE challenge_id = ? AND player_id = ?').bind(ch.id, player.id).first();
    if (already) fail(409, 'You’ve already submitted a score for this challenge.');

    const index10 = playingIndex10(await visibleRoundsOf(env, player.id), player.manual_index10);
    if (index10 == null) {
      fail(400, 'You need a handicap first: post 3 rounds, or add a starting index to your profile on the Players tab.');
    }
    await insertRound(env, player.id, r, { source: 'challenge', challengeId: ch.id, index10, addedBy: norm(body.addedBy).slice(0, 24) });

    const { results } = await env.DB.prepare('SELECT * FROM rounds WHERE challenge_id = ? ORDER BY id').bind(ch.id).all();
    const other = await env.DB.prepare('SELECT name FROM players WHERE id = ?').bind(player.id === ch.from_id ? ch.to_id : ch.from_id).first();
    if (results.length >= 2) {
      await env.DB.prepare('UPDATE challenges SET revealed_at = ?, updated_at = ? WHERE id = ? AND revealed_at IS NULL').bind(now(), now(), ch.id).run();
      ctx.waitUntil(notifyAll(env, revealMessage(ch, results), body.endpoint));
    } else {
      await env.DB.prepare('UPDATE challenges SET updated_at = ? WHERE id = ?').bind(now(), ch.id).run();
      ctx.waitUntil(notifyAll(env, {
        title: `${player.name} posted a challenge score`,
        body: `It’s hidden until ${other?.name || 'their opponent'} posts theirs. Plays off ${fmtIndex(index10)}.`,
        url: './#duels', tag: `challenge-${ch.id}`,
      }, body.endpoint));
    }
    return json({ ok: true, ...(await snapshot(env)) });
  }

  const one = path.match(/^\/api\/challenges\/(\d+)$/);
  if (one && m === 'DELETE') {
    const body = await readBody(request);
    checkPin(body, env);
    const ch = await challengeOrFail(env, Number(one[1]));
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM rounds WHERE challenge_id = ?').bind(ch.id).first();
    if (n.n > 0) fail(409, 'Someone has already submitted a score, so this challenge can’t be cancelled.');
    await env.DB.prepare('DELETE FROM challenges WHERE id = ?').bind(ch.id).run();
    return json({ ok: true, ...(await snapshot(env)) });
  }

  return null;
}

async function challengeOrFail(env, id) {
  const ch = await env.DB.prepare('SELECT * FROM challenges WHERE id = ?').bind(id).first();
  if (!ch) fail(404, 'That challenge no longer exists. Refresh and try again.');
  return ch;
}

function revealMessage(ch, rows) {
  const [a, b] = rows.map(entryOf);
  const res = challengeResult(a, b);
  return {
    title: 'Challenge result is in',
    body: res.winnerId == null ? `All square on net ${a.net}.` : `Net ${Math.min(a.net, b.net)} beats net ${Math.max(a.net, b.net)}. Tap to see who won.`,
    url: './#duels', tag: `challenge-${ch.id}`,
  };
}
