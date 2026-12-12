// APP FILE: DropZone data + actions. The only place app data changes (CLAUDE.md rule 1).
// Pages read with get() and react with subscribe() from store.js.
//
// App state:
//   players    [{id, name, homeCourse, manualIndex10, created}]
//   friends    [[aId, bId]]                       mutual pairs
//   rounds     [{id, playerId, date, course, tee, par, rating10, slope, score, diff10, note, source, challengeId}]
//              only rounds everyone may see (open-challenge rounds are held back by the Worker)
//   challenges [{id, fromId, toId, created, playBy, note, status, entries, winnerId, margin}]
//   me         this phone's player id (phone-only setting, picked in Settings)
//
// Preview mode (no API_BASE) keeps a local copy of the whole "database" and runs the same rules as
// the Worker, using the same maths file (worker/src/golf.js), so challenges hide and reveal here too.
import { call, hasApi, fetchSnapshot } from './api.js';
import { get, set, read, store, readJson, storeJson, requirePin, setName } from './store.js';
import { norm, keyOf, localDate } from './format.js';
import {
  handicap, playingIndex10, differential10, roundProblem, cleanHoles, publicChallenge, challengeLine, addDays,
  courseKey, teeKey, courseTeesFromRounds,
} from '../worker/src/golf.js';

const CACHE = 'cache';        // last snapshot from the API, so the app opens offline
const PREVIEW = 'preview-db'; // preview mode only: the whole local database
const ME = 'me';              // this phone's player id

set({
  players: [], friends: [], rounds: [], courses: [], challenges: [], today: localDate(), updated: null,
  me: Number(read(ME)) || null, loading: true, error: null, editingRound: null,
  inbox: [],      // screenshots sent from the iPhone Shortcut, waiting to be checked (needs the server)
  draft: null,    // a scanned round for a form: {target: 'post'|'duel', fields, inboxId?, sample?}
});

const golfApi = {
  snapshot: () => call('GET', '/api/golf'),
  addPlayer: (b) => call('POST', '/api/players', b),
  editPlayer: (id, b) => call('PUT', `/api/players/${id}`, b),
  friend: (b) => call('POST', '/api/friends', b),
  unfriend: (b) => call('DELETE', '/api/friends', b),
  addRound: (b) => call('POST', '/api/rounds', b),
  editRound: (id, b) => call('PUT', `/api/rounds/${id}`, b),
  deleteRound: (id, b) => call('DELETE', `/api/rounds/${id}`, b),
  importRounds: (b) => call('POST', '/api/rounds/import', b),
  challenge: (b) => call('POST', '/api/challenges', b),
  submitScore: (id, b) => call('POST', `/api/challenges/${id}/score`, b),
  cancelChallenge: (id, b) => call('DELETE', `/api/challenges/${id}`, b),
  scan: (b) => call('POST', '/api/scan', b),
  inbox: (b) => call('POST', '/api/inbox/list', b),
  dropDraft: (id, b) => call('DELETE', `/api/inbox/${id}`, b),
};

// ---------- Read helpers (pure; pages use these) ----------

export const playerById = (id) => get().players.find((p) => p.id === id) || null;
export const nameOf = (id) => playerById(id)?.name || 'Someone';
export const meId = () => (playerById(get().me) ? get().me : null);
export const areFriends = (a, b) => get().friends.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
export const friendIdsOf = (id) => get().friends.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
export const roundsOf = (id) => get().rounds.filter((r) => r.playerId === id);

// {index10, used, recent, needed, from: 'rounds' | 'starting' | null}
export function handicapOf(id) {
  const h = handicap(roundsOf(id));
  if (h.index10 != null) return { ...h, from: 'rounds' };
  const manual = playerById(id)?.manualIndex10;
  return Number.isFinite(manual) ? { ...h, index10: manual, from: 'starting' } : { ...h, from: null };
}

// What the group already knows about a course, from anyone's posted rounds (newest first), so a
// screenshot or typed round can fill in what's missing.
//   course  the spelling already in use (so the same course isn't listed twice)
//   tee     the matching tee: {tee, par, rating10, slope}, or null when the tee is unknown or new
//   tees    every tee seen there: [{tee, par, rating10, slope}]
//   par     course par when every tee agrees on it
// What the group already knows about a course (and tees): the saved course library, plus anything the
// loaded rounds add that it doesn't have yet. First entry wins, like the Worker.
export function courseInfo(course, tee = '') {
  const c = courseKey(course);
  if (!norm(course) || !c) return null;
  const { courses, rounds } = get();
  const seen = new Set();
  const tees = [];
  for (const x of [...courses, ...courseTeesFromRounds(rounds)]) {
    if (courseKey(x.course) !== c) continue;
    const k = teeKey(x.tee);
    if (seen.has(k)) continue;
    seen.add(k);
    tees.push({ course: x.course, tee: x.tee, par: x.par, rating10: x.rating10, slope: x.slope, pars: x.pars || null });
  }
  if (!tees.length) return null;
  const t = teeKey(tee);
  const match = t ? tees.find((x) => teeKey(x.tee) === t) : tees.length === 1 ? tees[0] : null;
  const pars = new Set(tees.map((x) => x.par));
  return { course: tees[0].course, tee: match || null, tees, par: pars.size === 1 ? tees[0].par : null };
}

// ---------- Load ----------

function apply(snap) {
  const s = {
    players: snap.players || [], friends: snap.friends || [], rounds: snap.rounds || [], courses: snap.courses || [],
    challenges: snap.challenges || [], today: snap.today || localDate(), updated: snap.updated || null,
  };
  set({ ...s, loading: false, error: null });
  if (hasApi()) storeJson(CACHE, s);
}

export async function load() {
  if (!get().players.length) {
    const cached = hasApi() ? readJson(CACHE) : null;
    if (cached) apply(cached); else set({ loading: true });
  }
  try {
    if (hasApi()) apply(await golfApi.snapshot());
    else apply(localSnapshot(await previewDb()));
    loadInbox();
  } catch (e) {
    set({ loading: false, error: e.message });
  }
}

// ---------- Phone-only: who am I ----------

export function setMe(id) {
  const p = playerById(Number(id));
  store(ME, p ? String(p.id) : null);
  set({ me: p ? p.id : null });
  if (p) setName(p.name);
  loadInbox();
}

// ---------- Writes ----------
// Each one validates quickly here, then lets the Worker (or the preview copy) be the judge.

const base = () => {
  const { name, push } = get();
  return { pin: requirePin(), addedBy: name, endpoint: push.endpoint };
};
const needMe = () => {
  const id = meId();
  if (!id) throw new Error('Pick who you are first: tap the bell, top right.');
  return id;
};

export async function savePlayer(entry, id = null) {
  const clash = get().players.find((p) => keyOf(p.name) === keyOf(entry.name) && p.id !== id);
  if (clash) throw new Error(`There’s already a player called “${clash.name}”.`);
  if (!hasApi()) {
    const newId = await local((db) => {
      const manualIndex10 = parseIndex(entry.manualIndex);
      if (id) { Object.assign(db.players.find((p) => p.id === id), { name: entry.name, homeCourse: entry.homeCourse, manualIndex10 }); return id; }
      const nid = nextId(db.players);
      db.players.push({ id: nid, name: entry.name, homeCourse: entry.homeCourse, manualIndex10, created: localDate() });
      return nid;
    });
    if (!id) setMe(newId); else if (id === get().me) setName(entry.name);
    return;
  }
  const res = id ? await golfApi.editPlayer(id, { ...base(), ...entry }) : await golfApi.addPlayer({ ...base(), ...entry });
  apply(res);
  if (!id && res.saved) setMe(res.saved.id);
  else if (id === get().me) setName(entry.name);
}

export async function setFriend(otherId, on) {
  const me = needMe();
  if (!hasApi()) {
    await local((db) => {
      const [a, b] = [Math.min(me, otherId), Math.max(me, otherId)];
      db.friends = db.friends.filter(([x, y]) => !(x === a && y === b));
      if (on) db.friends.push([a, b]);
    });
    return;
  }
  apply(await (on ? golfApi.friend : golfApi.unfriend)({ ...base(), a: me, b: otherId }));
}

export function startEditRound(id) { const r = get().rounds.find((x) => x.id === id); if (r) set({ editingRound: { ...r } }); }
export function cancelEditRound() { if (get().editingRound) set({ editingRound: null }); }

// entry: {date, course, tee, par, rating, slope, score, note} as typed (rating is a decimal string).
export async function saveRound(entry) {
  const editing = get().editingRound;
  const playerId = editing ? editing.playerId : needMe();
  if (!hasApi()) {
    await local((db) => {
      const r = localRound(entry);
      if (r.holes && !r.holes.p) { // same as the Worker: pars already on file for this course + tees
        const known = courseInfo(r.course, r.tee)?.tee?.pars;
        if (known && known.reduce((a, b) => a + b, 0) === r.par) r.holes = { ...r.holes, p: known };
      }
      if (editing) {
        const row = db.rounds.find((x) => x.id === editing.id);
        if (!row) throw new Error('That round no longer exists.');
        if (row.challengeId) throw new Error('This round settled a challenge, so it can’t be changed.');
        dupCheck(db, playerId, r, editing.id);
        Object.assign(row, r);
      } else {
        dupCheck(db, playerId, r);
        db.rounds.push({ id: nextId(db.rounds), playerId, source: 'manual', challengeId: null, ...r });
      }
    });
  } else {
    const body = { ...base(), playerId, ...entry };
    apply(editing ? await golfApi.editRound(editing.id, body) : await golfApi.addRound(body));
  }
  const fromInbox = !editing && get().draft?.inboxId;
  set({ editingRound: null, draft: null });
  if (fromInbox) discardDraft(fromInbox).catch(() => {});
  return { edited: Boolean(editing), preview: !hasApi() };
}

export async function deleteRound(id) {
  if (!hasApi()) {
    await local((db) => { db.rounds = db.rounds.filter((r) => r.id !== id); });
  } else {
    apply(await golfApi.deleteRound(id, { pin: requirePin() }));
  }
  set({ editingRound: null });
}

// rows from an importer (js/importers.js). Returns {imported, skipped}.
export async function importRounds(rows, source) {
  const playerId = needMe();
  if (!hasApi()) {
    let imported = 0;
    await local((db) => {
      rows.forEach((x, i) => {
        let r;
        try { r = localRound(x); } catch (e) { throw new Error(`Row ${i + 1}: ${e.message}`); }
        if (db.rounds.some((o) => o.playerId === playerId && sameRound(o, r))) return;
        db.rounds.push({ id: nextId(db.rounds), playerId, source, challengeId: null, ...r });
        imported += 1;
      });
    });
    return { imported, skipped: rows.length - imported };
  }
  const res = await golfApi.importRounds({ ...base(), playerId, source, rows });
  apply(res);
  return { imported: res.imported, skipped: res.skipped };
}

export async function startChallenge({ toId, playBy, note }) {
  const fromId = needMe();
  if (!toId) throw new Error('Pick who you want to challenge.');
  if (!hasApi()) {
    await local((db) => {
      db.challenges.push({ id: nextId(db.challenges), fromId, toId, created: localDate(), playBy, note, revealedAt: null });
    });
    return;
  }
  apply(await golfApi.challenge({ ...base(), fromId, toId, playBy, note }));
}

export async function submitChallengeScore(challengeId, entry) {
  const playerId = needMe();
  if (!hasApi()) {
    await local((db) => {
      const ch = db.challenges.find((c) => c.id === challengeId);
      if (!ch) throw new Error('That challenge no longer exists.');
      if (playerId !== ch.fromId && playerId !== ch.toId) throw new Error('Only the two players in this challenge can submit a score.');
      if (ch.revealedAt) throw new Error('This challenge is already decided.');
      const r = localRound(entry);
      if (r.date < addDays(ch.created, -1) || r.date > addDays(ch.playBy, 1)) throw new Error(`The round has to be played between ${ch.created} and ${ch.playBy}.`);
      if (db.rounds.some((x) => x.challengeId === ch.id && x.playerId === playerId)) throw new Error('You’ve already submitted a score for this challenge.');
      const visible = localSnapshot(db).rounds.filter((x) => x.playerId === playerId);
      const index10 = playingIndex10(visible, db.players.find((p) => p.id === playerId)?.manualIndex10);
      if (index10 == null) throw new Error('You need a handicap first: post 3 rounds, or add a starting index to your profile on the Players tab.');
      dupCheck(db, playerId, r);
      db.rounds.push({ id: nextId(db.rounds), playerId, source: 'challenge', challengeId: ch.id, index10, ...r });
      if (db.rounds.filter((x) => x.challengeId === ch.id).length >= 2) ch.revealedAt = new Date().toISOString();
    });
    return;
  }
  apply(await golfApi.submitScore(challengeId, { ...base(), playerId, ...entry }));
}

export async function cancelChallenge(id) {
  if (!hasApi()) {
    await local((db) => {
      if (db.rounds.some((r) => r.challengeId === id)) throw new Error('Someone has already submitted a score, so this challenge can’t be cancelled.');
      db.challenges = db.challenges.filter((c) => c.id !== id);
    });
    return;
  }
  apply(await golfApi.cancelChallenge(id, { pin: requirePin() }));
}

// ---------- Screenshots (read by Claude on the server) ----------

// image: base64 JPEG without the data: prefix. Puts the result in state.draft for the Post form.
// target: 'post' (the Post form) or 'duel' (the open challenge score form).
export async function scanScreenshot(image, mediaType = 'image/jpeg', target = 'post', crops = []) {
  if (!hasApi()) {
    // Preview mode has no server to read pictures, so show what a result looks like. Labelled as a sample.
    set({ draft: { target, sample: true, fields: { date: localDate(), course: 'Rancho Park', tee: 'White', par: '71', rating: '', slope: '', score: '85', note: '' } } });
    return get().draft;
  }
  const res = await golfApi.scan({ pin: requirePin(), image, mediaType, crops });
  set({ draft: { target, fields: res.draft } });
  return get().draft;
}

export function useInboxDraft(id) {
  const d = get().inbox.find((x) => x.id === id);
  if (d) set({ draft: { target: 'post', fields: d, inboxId: d.id } });
}
export function clearDraft() { if (get().draft) set({ draft: null }); }

export async function loadInbox() {
  const me = meId();
  if (!hasApi() || !me || !get().pin) { if (get().inbox.length) set({ inbox: [] }); return; }
  try { set({ inbox: (await golfApi.inbox({ pin: get().pin, playerId: me })).drafts || [] }); } catch { /* quiet: it's a nice-to-have */ }
}

export async function discardDraft(id) {
  if (hasApi()) await golfApi.dropDraft(id, { pin: requirePin() });
  set({ inbox: get().inbox.filter((d) => d.id !== id), draft: get().draft?.inboxId === id ? null : get().draft });
}

// ---------- Preview mode: a local "database" with the Worker's rules ----------

async function previewDb() {
  const saved = readJson(PREVIEW);
  if (saved) return saved;
  const sample = await fetchSnapshot();
  // data.json uses daysAgo / playByInDays so the sample always looks recent.
  const t = localDate();
  const db = {
    players: sample.players || [],
    friends: sample.friends || [],
    rounds: (sample.rounds || []).map((r) => {
      const { daysAgo, ...rest } = r;
      const date = daysAgo != null ? addDays(t, -daysAgo) : r.date;
      return { ...rest, date, diff10: differential10(r.score, r.rating10, r.slope), challengeId: r.challengeId ?? null };
    }),
    challenges: (sample.challenges || []).map((c) => {
      const { createdDaysAgo, playByInDays, ...rest } = c;
      return { ...rest, created: addDays(t, -(createdDaysAgo || 0)), playBy: addDays(t, playByInDays ?? 7), revealedAt: c.revealedAt ?? null };
    }),
  };
  storeJson(PREVIEW, db);
  return db;
}

// Same output as the Worker's snapshot() in worker/src/snapshot.js.
function localSnapshot(db) {
  const t = localDate();
  const status = (ch) => publicChallenge(ch, [], t).status;
  const chById = new Map(db.challenges.map((c) => [c.id, c]));
  const visible = db.rounds.filter((r) => { const c = chById.get(r.challengeId); return !c || status(c) !== 'open'; });
  const strip = ({ index10, ...r }) => r;
  return {
    today: t,
    players: [...db.players].sort((a, b) => keyOf(a.name).localeCompare(keyOf(b.name))),
    friends: db.friends,
    rounds: visible.map(strip).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id),
    challenges: [...db.challenges].sort((a, b) => b.id - a.id).map((c) => publicChallenge(c,
      db.rounds.filter((r) => r.challengeId === c.id).map((r) => ({
        playerId: r.playerId, submittedAt: r.date, roundId: r.id, index10: r.index10, ...challengeLine(r.index10, r), round: strip(r),
      })), t)),
  };
}

// Run a change against the preview database, save it, refresh state. Errors leave it untouched.
async function local(change) {
  const db = structuredClone(await previewDb());
  const out = change(db);
  storeJson(PREVIEW, db);
  apply(localSnapshot(db));
  return out;
}

const nextId = (list) => list.reduce((m, x) => Math.max(m, x.id), 0) + 1;
const sameRound = (a, b) => a.date === b.date && keyOf(a.course) === keyOf(b.course) && a.score === b.score;
function dupCheck(db, playerId, r, exceptId = 0) {
  if (db.rounds.some((o) => o.playerId === playerId && o.id !== exceptId && sameRound(o, r))) {
    throw new Error('That round is already saved (same day, course and score).');
  }
}

function parseIndex(v) {
  const raw = norm(v).replace(/^\+/, '-');
  if (!raw) return null;
  const n = Math.round(Number(raw) * 10);
  if (!Number.isFinite(n) || n < -100 || n > 540) throw new Error('Starting index should be between +10.0 and 54.0, e.g. 14.2.');
  return n;
}

// Same checks as cleanRound() in worker/src/rounds.js.
export function localRound(x) {
  const date = norm(x.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error('The date should look like 2026-05-31.');
  if (date > addDays(localDate(), 1)) throw new Error('That date is in the future.');
  const course = norm(x.course).slice(0, 60);
  if (!course) throw new Error('Which course? Add its name.');
  const int = (v) => { const n = Number(norm(v)); return Number.isInteger(n) ? n : NaN; };
  const r = {
    date, course, tee: norm(x.tee).slice(0, 20), par: int(x.par), rating10: Math.round(Number(norm(x.rating)) * 10),
    slope: int(x.slope), score: int(x.score), note: norm(x.note).slice(0, 140),
  };
  const problem = roundProblem(r);
  if (problem) throw new Error(problem);
  const h = cleanHoles(x.holeScores, x.holePars, r.score, r.par);
  if (h.error) throw new Error(h.error);
  return { ...r, holes: h.holes, diff10: differential10(r.score, r.rating10, r.slope) };
}
