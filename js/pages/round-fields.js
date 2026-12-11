// APP FILE: the date/score/course/tee/par/rating/slope inputs, shared by Post and Duels.
// prefix 'r' -> data-el="r-date", "r-course", ... ; 's' for the challenge score form.
import { $, h, clear } from '../dom.js';
import { get, subscribe } from '../store.js';
import { courseInfo } from '../state.js';
import { norm, localDate } from '../format.js';
import { differential10, roundProblem, courseKey, holeMark } from '../../worker/src/golf.js';

const FIELDS = ['date', 'course', 'tee', 'par', 'rating', 'slope', 'score'];

export function wireRoundFields(prefix) {
  const el = (k) => $(`${prefix}-${k}`);
  const holes = el('holes') ? holeGrid(el('holes'), onHoles) : null; // only the Post form has the grid

  // All 18 scores typed -> the total follows them; all 18 pars typed -> so does par (if empty).
  function onHoles() {
    const sum = holes.total('s');
    if (sum != null) { el('score').value = sum; markMissing(); }
    const psum = holes.total('p');
    if (psum != null && !el('par').value) el('par').value = psum;
    hint();
  }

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
      if (holes && t.pars && holes.empty('p')) holes.set('p', t.pars);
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
    // Hole scores that don't add up to the total: usually one misread digit. Say so, so it gets fixed.
    const hs = holes?.total('s');
    if (hs != null && e.score && hs !== r.score) {
      out.textContent = `The hole scores add up to ${hs}, but the total is ${r.score}. Check the holes below (a misread number is the usual cause).`;
      out.className = 'hint is-error';
      if (el('holes-box')) el('holes-box').open = true;
      return;
    }
    if (!e.par || !e.rating || !e.slope || !e.score) { out.textContent = teeNote; out.className = 'hint'; return; }
    const problem = roundProblem(r);
    out.textContent = problem || `Score differential ${(differential10(r.score, r.rating10, r.slope) / 10).toFixed(1)} (counts toward your handicap)`;
    out.className = `hint${problem ? ' is-error' : ''}`;
  }

  function read() {
    const o = {};
    for (const k of FIELDS) o[k] = norm(el(k).value);
    if (el('note')) o.note = norm(el('note').value);
    if (holes) { o.holeScores = holes.get('s'); o.holePars = holes.get('p'); }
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
    if (holes) {
      holes.set('s', r?.holes?.s); holes.set('p', r?.holes?.p);
      el('holes-box').open = Boolean(r?.holes);
    }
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
    if (holes) {
      holes.set('s', f.holeScores); holes.set('p', f.holePars);
      el('holes-box').open = Boolean(f.holeScores);
    }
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

// The optional 18-hole grid: Out (1–9) and In (10–18), each with a Par row and a Score row.
// Scores get the scorecard marks as you type (circle = birdie, square = bogey, ...).
function holeGrid(box, onChange) {
  const inputs = { s: [], p: [] };
  const totals = { s: [], p: [] };
  const input = (kind, i) => {
    const x = h('input', {
      class: `hole-${kind}`, inputmode: 'numeric', maxlength: 2, autocomplete: 'off',
      'aria-label': `Hole ${i + 1} ${kind === 's' ? 'score' : 'par'}`,
    });
    x.addEventListener('input', () => { x.value = x.value.replace(/\D/g, ''); refresh(); onChange(); });
    inputs[kind][i] = x;
    return h('td', {}, x);
  };
  const half = (from, label) => {
    const idx = [...Array(9).keys()].map((k) => k + from);
    const tot = (kind) => { const c = h('td', { class: 'hole-total' }); totals[kind].push(c); return c; };
    return h('table', { class: 'hole-grid' },
      h('tr', {}, h('th', { text: 'Hole' }), ...idx.map((i) => h('th', { text: String(i + 1) })), h('th', { text: label })),
      h('tr', {}, h('th', { text: 'Par' }), ...idx.map((i) => input('p', i)), tot('p')),
      h('tr', {}, h('th', { text: 'Score' }), ...idx.map((i) => input('s', i)), tot('s')),
    );
  };
  box.append(half(0, 'Out'), half(9, 'In'));

  const nums = (kind) => inputs[kind].map((x) => Number(x.value) || 0);
  function refresh() {
    const s = nums('s'); const p = nums('p');
    inputs.s.forEach((x, i) => { x.dataset.mark = s[i] && p[i] ? holeMark(s[i], p[i]) : ''; });
    for (const kind of ['s', 'p']) {
      const v = nums(kind);
      totals[kind].forEach((c, half) => {
        const part = v.slice(half * 9, half * 9 + 9);
        c.textContent = part.every(Boolean) ? String(part.reduce((a, b) => a + b, 0)) : '';
      });
    }
  }
  const api = {
    get: (kind) => inputs[kind].map((x) => x.value.trim()),
    empty: (kind) => inputs[kind].every((x) => !x.value.trim()),
    total: (kind) => { const v = nums(kind); return v.every(Boolean) ? v.reduce((a, b) => a + b, 0) : null; },
    set(kind, values) {
      const list = Array.isArray(values) ? values : String(values || '').split(/[\s,]+/).filter(Boolean);
      inputs[kind].forEach((x, i) => { x.value = list.length === 18 ? String(list[i]) : ''; });
      refresh();
    },
  };
  refresh();
  return api;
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
