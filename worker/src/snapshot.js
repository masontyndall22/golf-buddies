// APP FILE: the one read the app makes. GET /api/golf returns everything the app shows:
//   { players, friends, rounds, challenges, updated, today }
// Every write returns the same shape (CLAUDE.md rule 4), so the app updates from one response.
//
// Hidden on purpose: a round submitted for a challenge that is still open. Its score is left out of
// `rounds` (so it can't affect anyone's handicap or show in the feed) and its numbers are stripped
// from the challenge (publicChallenge in golf.js) until both players are in or the challenge expires.
import { json } from './lib.js';
import { addDays, challengeLine, publicChallenge, courseTeesFromRounds } from './golf.js';
import { courseApi, saveCourseStmt } from './courses.js';

export const today = () => new Date().toISOString().slice(0, 10);

export const playerApi = (p) => ({
  id: p.id, name: p.name, homeCourse: p.home_course,
  manualIndex10: p.manual_index10 == null ? null : p.manual_index10, created: p.created_on,
});

export const roundApi = (r) => ({
  id: r.id, playerId: r.player_id, date: r.played_on, course: r.course, tee: r.tee,
  par: r.par, rating10: r.rating10, slope: r.slope, score: r.score, diff10: r.diff10,
  holes: r.holes ? JSON.parse(r.holes) : null,
  note: r.note, source: r.source, challengeId: r.challenge_id, addedBy: r.added_by, updated: r.updated_at,
});

export const challengeRow = (c) => ({
  id: c.id, fromId: c.from_id, toId: c.to_id, created: c.created_on, playBy: c.play_by, note: c.note,
  revealedAt: c.revealed_at,
});

// A submitted challenge round -> its challenge entry (before hiding).
export function entryOf(r) {
  const round = roundApi(r);
  return { playerId: r.player_id, submittedAt: r.created_on, roundId: r.id, index10: r.index10, ...challengeLine(r.index10, round), round };
}

// Rounds that everyone can see: not in a challenge, or in one that's revealed or expired.
// Expired = play_by + 1 day < today, i.e. play_by < today - 1 (same rule as challengeStatus in golf.js).
export const VISIBLE_ROUNDS = `
  SELECT r.* FROM rounds r LEFT JOIN challenges c ON c.id = r.challenge_id
  WHERE (r.challenge_id IS NULL OR c.revealed_at IS NOT NULL OR c.play_by < ?)`;

export async function visibleRoundsOf(env, playerId) {
  const { results } = await env.DB.prepare(`${VISIBLE_ROUNDS} AND r.player_id = ?`).bind(addDays(today(), -1), playerId).all();
  return results.map(roundApi);
}

export async function snapshot(env) {
  const t = today();
  const [players, friends, rounds, challenges, entries, courses] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM players ORDER BY name_key'),
    env.DB.prepare('SELECT a_id, b_id FROM friendships'),
    env.DB.prepare(`${VISIBLE_ROUNDS} ORDER BY r.played_on DESC, r.id DESC`).bind(addDays(t, -1)),
    env.DB.prepare('SELECT * FROM challenges ORDER BY id DESC'),
    env.DB.prepare('SELECT * FROM rounds WHERE challenge_id IS NOT NULL ORDER BY id'),
    env.DB.prepare('SELECT * FROM course_tees ORDER BY course_key, tee_key'),
  ]);
  const roundList = rounds.results.map(roundApi);
  const courseList = await courseLibrary(env, courses.results, roundList);
  const byChallenge = new Map();
  for (const r of entries.results) {
    if (!byChallenge.has(r.challenge_id)) byChallenge.set(r.challenge_id, []);
    byChallenge.get(r.challenge_id).push(entryOf(r));
  }
  const stamps = [...players.results, ...rounds.results, ...challenges.results].map((r) => r.updated_at);
  return {
    today: t,
    updated: stamps.reduce((m, s) => (s > m ? s : m), '') || null,
    players: players.results.map(playerApi),
    friends: friends.results.map((f) => [f.a_id, f.b_id]),
    rounds: roundList,
    courses: courseList,
    challenges: challenges.results.map((c) => publicChallenge(challengeRow(c), byChallenge.get(c.id) || [], t)),
  };
}

// The saved course library. A database that predates it starts empty, so the first load fills it from the
// rounds already there (one row per course + tees, earliest round first). Later loads just read the table.
async function courseLibrary(env, saved, roundList) {
  if (saved.length || !roundList.length) return saved.map(courseApi);
  const found = courseTeesFromRounds(roundList);
  const fake = (c) => ({ course: c.course, tee: c.tee, par: c.par, rating10: c.rating10, slope: c.slope, holes: c.pars ? JSON.stringify({ s: [], p: c.pars }) : null });
  try { await env.DB.batch(found.map((c) => saveCourseStmt(env, fake(c)))); } catch (err) { console.error('course backfill', String(err?.message || err).slice(0, 200)); }
  return found.map((c) => ({ course: c.course, tee: c.tee, par: c.par, rating10: c.rating10, slope: c.slope, pars: c.pars }));
}

export async function snapshotRoute(m, path, request, env) {
  if (m === 'GET' && path === '/api/golf') return json({ ok: true, ...(await snapshot(env)) });
  return null;
}
