// APP FILE: the course library (table course_tees). Not a route: helpers used by rounds, snapshot and scan.
//
// Rule (Mason, 2026-12): the FIRST time a course + tees is posted, its par, rating, slope and hole pars are
// saved. After that the entry is left alone, except that missing hole pars may be added later. Rounds
// that settle a challenge don't register a course (they'd give away where the opponent played).
import { now } from './lib.js';
import { courseKey, teeKey } from './golf.js';

const UPSERT = `INSERT INTO course_tees (course_key, course, tee_key, tee, par, rating10, slope, hole_pars, created_on)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (course_key, tee_key) DO UPDATE SET hole_pars = excluded.hole_pars
  WHERE course_tees.hole_pars IS NULL AND excluded.hole_pars IS NOT NULL AND course_tees.par = excluded.par`;

// r = a cleaned round (cleanRound in rounds.js): holes is a JSON string or null.
export function saveCourseStmt(env, r) {
  const pars = r.holes ? JSON.parse(r.holes).p : null;
  return env.DB.prepare(UPSERT).bind(
    courseKey(r.course), r.course, teeKey(r.tee), r.tee, r.par, r.rating10, r.slope, pars ? JSON.stringify(pars) : null, now(),
  );
}

export const courseApi = (c) => ({
  course: c.course, tee: c.tee, par: c.par, rating10: c.rating10, slope: c.slope,
  pars: c.hole_pars ? JSON.parse(c.hole_pars) : null,
});

// Hole pars already known for this course and tees, or null. With no tee name it only answers when the
// course has a single set of tees on file.
export async function knownPars(env, course, tee, par) {
  if (!env.DB || !course) return null;
  try {
    const { results } = await env.DB.prepare('SELECT * FROM course_tees WHERE course_key = ?').bind(courseKey(course)).all();
    const all = results || [];
    const t = teeKey(tee);
    const row = t ? all.find((x) => x.tee_key === t) : all.length === 1 ? all[0] : null;
    if (!row?.hole_pars || (par && Number(par) !== row.par)) return null;
    return JSON.parse(row.hole_pars);
  } catch { return null; }
}

// A round with hole scores but no hole pars gets the pars on file, so its scorecard shows the marks.
export async function withKnownPars(env, r) {
  if (!r.holes) return r;
  const h = JSON.parse(r.holes);
  if (h.p) return r;
  const p = await knownPars(env, r.course, r.tee, r.par);
  return p ? { ...r, holes: JSON.stringify({ ...h, p }) } : r;
}
