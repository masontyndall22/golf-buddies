// APP FILE: golf maths, shared by the Worker AND the app (js/ imports '../worker/src/golf.js').
// Pure functions only: no imports, no database, no DOM, so both sides get the same answers.
//
// Numbers follow CLAUDE.md rule 7: decimals travel as integer tenths.
//   rating10 = Course Rating × 10 (72.1 → 721)   diff10 / index10 likewise.
//
// World Handicap System (WHS), simplified for v1:
//   Score Differential = (113 / Slope) × (Score − Course Rating), to the nearest tenth.
//   Handicap Index     = average of the lowest N of the most recent 20 differentials
//                        (N from SMALL_COUNTS below when there are fewer than 20), capped at 54.0.
//   Not included yet: hole-by-hole net double bogey cap (we only have totals), the playing-conditions
//   calculation (PCC), soft/hard caps, exceptional-score reduction and 9-hole rounds.
//
// Head-to-head:
//   Course Handicap = Handicap Index × Slope / 113 + (Course Rating − Par), rounded to a whole number.
//   Net = Score − Course Handicap. Lower net wins; equal nets halve the match.

export const LIMITS = {
  par: [54, 80],          // 18 holes
  rating10: [500, 850],   // 50.0 – 85.0
  slope: [55, 155],
  score: [50, 200],
  index10: [-100, 540],   // +10.0 – 54.0
};

// diff10 for one 18-hole round.
export function differential10(score, rating10, slope) {
  return Math.round((113 * (score * 10 - rating10)) / slope);
}

// WHS table when fewer than 20 scores exist: [how many lowest count, adjustment in tenths].
const SMALL_COUNTS = {
  3: [1, -20], 4: [1, -10], 5: [1, 0], 6: [2, -10], 7: [2, 0], 8: [2, 0],
  9: [3, 0], 10: [3, 0], 11: [3, 0], 12: [4, 0], 13: [4, 0], 14: [4, 0],
  15: [5, 0], 16: [5, 0], 17: [6, 0], 18: [6, 0], 19: [7, 0],
};

const newestFirst = (a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id;

// rounds: [{id, date, diff10}] for ONE player (any order).
// Returns {index10|null, used: [ids that counted], recent: how many of the last 20, needed}.
export function handicap(rounds) {
  const recent = [...rounds].filter((r) => Number.isFinite(r.diff10)).sort(newestFirst).slice(0, 20);
  const n = recent.length;
  if (n < 3) return { index10: null, used: [], recent: n, needed: 3 - n };
  const [take, adj] = n >= 20 ? [8, 0] : SMALL_COUNTS[n];
  const best = [...recent].sort((a, b) => a.diff10 - b.diff10 || newestFirst(a, b)).slice(0, take);
  const avg = best.reduce((s, r) => s + r.diff10, 0) / take;
  const index10 = Math.min(LIMITS.index10[1], Math.round(avg + adj));
  return { index10, used: best.map((r) => r.id), recent: n, needed: 0, take };
}

// The index a player plays off: from their rounds, else the starting index on their profile.
export function playingIndex10(rounds, manualIndex10) {
  const h = handicap(rounds);
  if (h.index10 != null) return h.index10;
  return Number.isFinite(manualIndex10) ? manualIndex10 : null;
}

export function courseHandicap(index10, slope, rating10, par) {
  return Math.round((index10 / 10) * (slope / 113) + (rating10 / 10 - par));
}

// One player's side of a challenge, worked out from the round they submitted.
export function challengeLine(index10, round) {
  const ch = courseHandicap(index10, round.slope, round.rating10, round.par);
  return { courseHandicap: ch, net: round.score - ch };
}

// Status of a challenge on a given day (YYYY-MM-DD). One day of grace covers time zones.
export function challengeStatus(ch, today) {
  if (ch.revealedAt) return 'revealed';
  if (addDays(ch.playBy, 1) < today) return 'expired';
  return 'open';
}

// Result once both nets are known: {winnerId|null (null = halved), margin}.
export function challengeResult(a, b) {
  if (a.net === b.net) return { winnerId: null, margin: 0 };
  return a.net < b.net ? { winnerId: a.playerId, margin: b.net - a.net } : { winnerId: b.playerId, margin: a.net - b.net };
}

// Hide the scores of an open challenge: only "submitted" shows until both players are in.
// entries: [{playerId, submittedAt, roundId, index10, courseHandicap, net, round:{...}}]
export function publicChallenge(ch, entries, today) {
  const status = challengeStatus(ch, today);
  const show = status !== 'open';
  const out = {
    id: ch.id, fromId: ch.fromId, toId: ch.toId, created: ch.created, playBy: ch.playBy, note: ch.note,
    status, revealedAt: ch.revealedAt || null,
    entries: entries.map((e) => (show
      ? { ...e }
      : { playerId: e.playerId, submittedAt: e.submittedAt })),
    winnerId: null, margin: null,
  };
  if (status === 'revealed' && entries.length === 2) Object.assign(out, challengeResult(entries[0], entries[1]));
  return out;
}

export function addDays(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Shared validation for a round's numbers. Returns an error sentence, or '' when fine.
export function roundProblem(r) {
  const out = (v, [lo, hi]) => !Number.isFinite(v) || v < lo || v > hi;
  if (out(r.par, LIMITS.par)) return 'Par should be between 54 and 80 for 18 holes.';
  if (out(r.rating10, LIMITS.rating10)) return 'Course rating should be between 50.0 and 85.0 (it’s on the scorecard, e.g. 71.4).';
  if (out(r.slope, LIMITS.slope)) return 'Slope should be between 55 and 155 (it’s on the scorecard, e.g. 128).';
  if (out(r.score, LIMITS.score)) return 'Score should be your 18-hole total, between 50 and 200.';
  return '';
}

// ---------- Hole by hole (optional) ----------
// holes = {s: [18 scores], p: [18 pars] | null}. Scores must add up to the round's total, and pars
// (when given) to its par, so a misread screenshot can't slip in numbers that disagree.
// Input arrays may hold numbers or numeric strings; '' / null anywhere means "not entered".
export function cleanHoles(scores, pars, total, par) {
  const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[\s,]+/)).map((x) => String(x ?? '').trim()).filter((x, i, a) => a.length !== 1 || x);
  const s = list(scores);
  if (!s.length || s.every((x) => x === '')) return { holes: null };
  if (s.length !== 18 || s.some((x) => !/^\d{1,2}$/.test(x) || Number(x) < 1 || Number(x) > 15)) {
    return { error: 'Hole scores need all 18 holes, each 1 to 15. Leave them all empty to skip.' };
  }
  const sn = s.map(Number);
  const sum = sn.reduce((a, b) => a + b, 0);
  if (Number.isFinite(total) && sum !== total) return { error: `The hole scores add up to ${sum}, but the total is ${total}.` };
  const p = list(pars);
  let pn = null;
  if (p.length && !p.every((x) => x === '')) {
    if (p.length !== 18 || p.some((x) => !/^[3-6]$/.test(x))) return { error: 'Hole pars need all 18 holes, each 3 to 6, or leave them all empty.' };
    pn = p.map(Number);
    const psum = pn.reduce((a, b) => a + b, 0);
    if (Number.isFinite(par) && psum !== par) return { error: `The hole pars add up to ${psum}, but par is ${par}.` };
  }
  return { holes: { s: sn, p: pn } };
}

// How a hole went, for the scorecard marks: circle = birdie, double circle = eagle or better,
// square = bogey, double square = double bogey or worse.
export function holeMark(score, par) {
  if (!par) return '';
  const d = score - par;
  return d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double';
}

// Matching key for course names, so "Rivercut", "Rivercut Golf Course" and "RIVERCUT G.C. (Rivercut)"
// count as the same course. Only for matching; the first spelling saved is the one shown.
const COURSE_FILLER = /\b(the|golf|course|club|links|gc|g c|cc|c c|country|municipal|muni|public)\b/g;
export function courseKey(name) {
  const k = String(name ?? '').toLowerCase()
    .replace(/\([^)]*\)/g, ' ').replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ')
    .replace(COURSE_FILLER, ' ').replace(/\s+/g, ' ').trim();
  return k || String(name ?? '').toLowerCase().trim();
}
export const teeKey = (tee) => String(tee ?? '').toLowerCase().replace(/\btees?\b/g, '').replace(/[^a-z0-9]+/g, '');

// The course library, worked out from rounds (API shape, any order). One entry per course + tees; the earliest
// round's par/rating/slope are kept (first entry wins), and hole pars come from any round on those tees that has them.
// Used by the Worker to back-fill its course_tees table, and by the app as a fallback and in preview mode.
export function courseTeesFromRounds(rounds) {
  const out = new Map();
  const oldestFirst = [...rounds].sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.id || 0) - (b.id || 0));
  for (const r of oldestFirst) {
    const key = `${courseKey(r.course)}|${teeKey(r.tee)}`;
    let t = out.get(key);
    if (!t) { t = { course: r.course, tee: r.tee || '', par: r.par, rating10: r.rating10, slope: r.slope, pars: null }; out.set(key, t); }
    if (!t.pars && r.holes?.p && r.par === t.par) t.pars = r.holes.p;
  }
  return [...out.values()];
}

export const fmtIndex = (index10) => {
  if (index10 == null) return '–';
  return index10 < 0 ? `+${(-index10 / 10).toFixed(1)}` : (index10 / 10).toFixed(1);
};
