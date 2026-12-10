// APP FILE: the date/score/course/tee/par/rating/slope inputs, shared by Post and Duels.
// prefix 'r' -> data-el="r-date", "r-course", ... ; 's' for the challenge score form.
import { $, h, clear } from '../dom.js';
import { get, subscribe } from '../store.js';
import { lastTeeAt } from '../state.js';
import { norm, keyOf, localDate } from '../format.js';
import { differential10, roundProblem } from '../../worker/src/golf.js';

const FIELDS = ['date', 'course', 'tee', 'par', 'rating', 'slope', 'score'];

export function wireRoundFields(prefix) {
  const el = (k) => $(`${prefix}-${k}`);

  // Picking a course (and tees) you've played before fills in its par, rating and slope.
  function autofill() {
    const hit = lastTeeAt(el('course').value, el('tee').value);
    if (!hit) return;
    if (!el('tee').value && hit.tee) el('tee').value = hit.tee;
    if (!el('par').value) el('par').value = hit.par;
    if (!el('rating').value) el('rating').value = (hit.rating10 / 10).toFixed(1);
    if (!el('slope').value) el('slope').value = hit.slope;
    hint();
  }

  // Live "Differential 14.3" under the numbers, or what's wrong with them.
  function hint() {
    const e = read();
    const r = { par: Number(e.par), rating10: Math.round(Number(e.rating) * 10), slope: Number(e.slope), score: Number(e.score) };
    const out = el('hint');
    if (!e.par || !e.rating || !e.slope || !e.score) { out.textContent = ''; out.className = 'hint'; return; }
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
    hint();
  }

  // A scanned screenshot (all strings). Missing par/rating/slope come from earlier rounds at that course.
  function fillDraft(f) {
    el('date').value = f.date || localDate();
    for (const k of ['course', 'tee', 'par', 'rating', 'slope', 'score']) el(k).value = f[k] || '';
    if (el('note')) el('note').value = f.note || '';
    autofill();
    hint();
    return ['course', 'par', 'rating', 'slope', 'score'].filter((k) => !el(k).value);
  }

  el('course').addEventListener('change', autofill);
  el('tee').addEventListener('change', autofill);
  for (const k of ['par', 'rating', 'slope', 'score']) el(k).addEventListener('input', hint);
  return { read, fill, fillDraft, hint };
}

// Course names for the shared <datalist>, most played first.
export function initCourseList() {
  const render = () => {
    const counts = new Map();
    for (const r of get().rounds) {
      const k = keyOf(r.course);
      const c = counts.get(k) || { name: r.course, n: 0 };
      c.n += 1; counts.set(k, c);
    }
    const list = clear($('course-list'));
    [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 50).forEach((c) => list.append(h('option', { value: c.name })));
  };
  subscribe((s, patch) => { if ('rounds' in patch) render(); });
  render();
}
