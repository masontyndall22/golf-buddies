// APP FILE: the date/score/course/tee/par/rating/slope inputs, shared by Post and Duels.
// prefix 'r' -> data-el="r-date", "r-course", ... ; 's' for the challenge score form.
import { $, h, clear } from '../dom.js';
import { get, subscribe } from '../store.js';
import { courseInfo } from '../state.js';
import { norm, localDate } from '../format.js';
import { differential10, roundProblem, courseKey } from '../../worker/src/golf.js';

const FIELDS = ['date', 'course', 'tee', 'par', 'rating', 'slope', 'score'];

export function wireRoundFields(prefix) {
  const el = (k) => $(`${prefix}-${k}`);

  // A course anyone in the group has posted before fills in its par, rating and slope. Only empty
  // boxes are filled (never what was typed or read), and rating/slope only from the SAME tees.
  let teeNote = '';
  function autofill() {
    teeNote = '';
    const info = courseInfo(el('course').value, el('tee').value);
    if (!info) { hint(); return; }
    el('course').value = info.course; // same spelling as before, so it groups with the others
    const t = info.tee;
    if (t) {
      if (!el('tee').value && t.tee) el('tee').value = t.tee;
      if (!el('par').value) el('par').value = t.par;
      if (!el('rating').value) el('rating').value = (t.rating10 / 10).toFixed(1);
      if (!el('slope').value) el('slope').value = t.slope;
    } else {
      if (!el('par').value && info.par) el('par').value = info.par;
      const names = info.tees.map((x) => x.tee).filter(Boolean);
      if ((!el('rating').value || !el('slope').value) && names.length) {
        teeNote = `Known tees here: ${names.join(', ')}. Type one of those to fill rating and slope, or add them for new tees.`;
      }
    }
    markMissing();
    hint();
  }

  // Outline the boxes still needed, so it's obvious what to type after a screenshot.
  const NEEDED = ['date', 'course', 'par', 'rating', 'slope', 'score'];
  let showMissing = false;
  function markMissing() {
    for (const k of NEEDED) el(k).classList.toggle('is-missing', showMissing && !el(k).value.trim());
  }

  // Live "Differential 14.3" under the numbers, or what's wrong with them.
  function hint() {
    const e = read();
    const r = { par: Number(e.par), rating10: Math.round(Number(e.rating) * 10), slope: Number(e.slope), score: Number(e.score) };
    const out = el('hint');
    if (!e.par || !e.rating || !e.slope || !e.score) { out.textContent = teeNote; out.className = 'hint'; return; }
    const problem = roundProblem(r);
    out.textContent = problem || `Score differential ${(differential10(r.score, r.rating10, r.slope) / 10).toFixed(1)} (counts toward your handicap)`;
    out.className = `hint${problem ? ' is-error' : ''}`;
  }

  function read() {
    const o = {};
    for (const k of FIELDS) o[k] = norm(el(k).value);
    if (el('note')) o.note = norm(el('note').value);
    return o;
  }

  function fill(r) {
    el('date').value = r?.date || localDate();
    el('course').value = r?.course || '';
    el('tee').value = r?.tee || '';
    el('par').value = r?.par ?? '';
    el('rating').value = r?.rating10 != null ? (r.rating10 / 10).toFixed(1) : '';
    el('slope').value = r?.slope ?? '';
    el('score').value = r?.score ?? '';
    if (el('note')) el('note').value = r?.note || '';
    showMissing = false;
    teeNote = '';
    markMissing();
    hint();
  }

  // A scanned screenshot (all strings). Fills everything it read, then anything the group already
  // knows about that course and tee; returns the boxes still empty (outlined) and focuses the first.
  function fillDraft(f) {
    el('date').value = f.date || '';
    for (const k of ['course', 'tee', 'par', 'rating', 'slope', 'score']) el(k).value = f[k] || '';
    if (el('note')) el('note').value = f.note || '';
    showMissing = true;
    autofill();
    markMissing();
    const missing = NEEDED.filter((k) => !el(k).value.trim());
    if (missing.length) el(missing[0]).focus({ preventScroll: true });
    return missing;
  }

  el('course').addEventListener('change', autofill);
  el('tee').addEventListener('change', autofill);
  for (const k of ['par', 'rating', 'slope', 'score']) el(k).addEventListener('input', hint);
  for (const k of NEEDED) el(k).addEventListener('input', markMissing);
  return { read, fill, fillDraft, hint };
}

// Course names for the shared <datalist>, most played first.
export function initCourseList() {
  const render = () => {
    const counts = new Map();
    for (const r of get().rounds) {
      const k = courseKey(r.course);
      const c = counts.get(k) || { name: r.course, n: 0 };
      c.n += 1; counts.set(k, c);
    }
    const list = clear($('course-list'));
    [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 50).forEach((c) => list.append(h('option', { value: c.name })));
  };
  subscribe((s, patch) => { if ('rounds' in patch) render(); });
  render();
}
