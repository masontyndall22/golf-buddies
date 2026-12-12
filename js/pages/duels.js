// APP FILE: the Duels tab. Start a challenge, post your score, see the result once both are in.
import { $, h, clear, toast } from '../dom.js';
import { get, subscribe } from '../store.js';
import { meId, nameOf, handicapOf, friendIdsOf, startChallenge, submitChallengeScore, cancelChallenge, scanScreenshot, clearDraft } from '../state.js';
import { imageToJpegBase64, imageCrops } from '../image.js';
import { fmtDate, localDate } from '../format.js';
import { addDays, fmtIndex } from '../../worker/src/golf.js';
import { showPinField } from './settings.js';
import { wireRoundFields } from './round-fields.js';

let scoreFields;
let scoringId = null; // challenge whose score form is open

function msg(name, text, kind = '') {
  const el = $(name);
  el.textContent = text;
  el.className = `form-msg${kind ? ` is-${kind}` : ''}`;
}
const pinHelp = (err) => { if (err.needsPin || err.status === 401) showPinField(); };

function renderOpponents() {
  const me = meId();
  const sel = clear($('d-opponent'));
  const others = get().players.filter((p) => p.id !== me);
  const friends = new Set(me ? friendIdsOf(me) : []);
  others.sort((a, b) => (friends.has(b.id) - friends.has(a.id)) || a.name.localeCompare(b.name));
  sel.append(h('option', { value: '', text: others.length ? 'Pick a player' : 'No other players yet' }));
  others.forEach((p) => sel.append(h('option', { value: String(p.id), text: `${p.name} (${fmtIndex(handicapOf(p.id).index10)})` })));
  $('duel-submit').disabled = !me;
  const PICK = 'Pick who you are first: tap the bell, top right.';
  if (!me) msg('duel-msg', PICK);
  else if ($('duel-msg').textContent === PICK) msg('duel-msg', '');
}

function entryLine(e) {
  const r = e.round;
  return h('tr', {},
    h('th', { scope: 'row', text: nameOf(e.playerId) }),
    h('td', { text: String(r.score) }),
    h('td', { text: fmtIndex(e.index10) }),
    h('td', { text: String(e.courseHandicap) }),
    h('td', {}, h('b', { text: String(e.net) })),
  );
}

function card(c, me) {
  const mineIn = me === c.fromId || me === c.toId;
  const submitted = new Set(c.entries.map((e) => e.playerId));
  const title = `${nameOf(c.fromId)} vs ${nameOf(c.toId)}`;
  const parts = [h('div', { class: 'item-title' }, title,
    c.status === 'open' ? null : h('span', { class: 'badge-new', text: c.status === 'revealed' ? 'FINAL' : 'EXPIRED' }))];

  if (c.note) parts.push(h('div', { class: 'item-note', text: `“${c.note}”` }));

  if (c.status === 'open') {
    parts.push(h('ul', { class: 'duel-status' }, [c.fromId, c.toId].map((id) => h('li', {},
      h('span', { class: submitted.has(id) ? 'tick is-in' : 'tick' }, submitted.has(id) ? '✓' : '…'),
      `${nameOf(id)} ${submitted.has(id) ? 'is in (score hidden)' : 'hasn’t posted yet'}`))));
    parts.push(h('div', { class: 'item-meta', text: `Play any 18 by ${fmtDate(c.playBy)}` }));
    if (mineIn && !submitted.has(me)) {
      parts.push(h('button', { type: 'button', class: 'btn-ghost', onclick: () => openScore(c.id) }, 'Post my score'));
    }
    if (mineIn && !c.entries.length) {
      parts.push(h('button', { type: 'button', class: 'btn-link', onclick: (e) => onCancel(c.id, e.currentTarget) }, 'Cancel challenge'));
    }
  } else {
    if (c.entries.length) {
      parts.push(h('table', { class: 'duel-table' },
        h('thead', {}, h('tr', {}, ['', 'Gross', 'Index', 'Course hcp', 'Net'].map((t) => h('th', { scope: 'col', text: t })))),
        h('tbody', {}, c.entries.map(entryLine))));
      parts.push(h('div', { class: 'item-meta', text: c.entries.map((e) => `${nameOf(e.playerId)}: ${e.round.course}, slope ${e.round.slope}, rating ${(e.round.rating10 / 10).toFixed(1)}, par ${e.round.par}`).join(' · ') }));
    }
    let result;
    if (c.status === 'expired') result = c.entries.length ? `Expired. Only ${nameOf(c.entries[0].playerId)} posted.` : 'Expired. Nobody posted.';
    else if (c.winnerId == null) result = 'All square on net. A halved match.';
    else result = `${nameOf(c.winnerId)} wins by ${c.margin} net`;
    parts.push(h('p', { class: `duel-result${c.winnerId === me && me ? ' is-ok' : ''}`, text: result }));
  }

  const li = h('li', { class: `item duel${c.status === 'open' && mineIn && !submitted.has(me) ? ' is-new' : ''}`, 'data-challenge': String(c.id) }, ...parts);
  return li;
}

function render() {
  const { challenges, loading } = get();
  const me = meId();
  renderOpponents();
  // Park the score form back in the page before the list is rebuilt.
  const form = $('score-form');
  $('duel-list').after(form);
  const list = clear($('duel-list'));
  const mine = (c) => c.fromId === me || c.toId === me;
  const sorted = [...challenges].sort((a, b) => (mine(b) - mine(a)) || ((a.status === 'open') ? -1 : 0) - ((b.status === 'open') ? -1 : 0) || b.id - a.id);
  if (!sorted.length && !loading) list.append(h('li', { class: 'empty', text: 'No challenges yet. Send one above.' }));
  list.append(...sorted.map((c) => card(c, me)));
  if (scoringId) {
    const host = list.querySelector(`[data-challenge="${scoringId}"]`);
    if (host) { host.append(form); form.hidden = false; } else closeScore();
  }
}

function openScore(id) {
  scoringId = id;
  const c = get().challenges.find((x) => x.id === id);
  scoreFields.fill(null);
  if (c) $('s-date').min = addDays(c.created, -1);
  if (c) $('s-date').max = addDays(c.playBy, 1);
  msg('score-msg', 'Your index is locked in when you post. Nobody sees the score until you’re both in.');
  render();
  $('s-course').focus();
}
function closeScore() {
  scoringId = null;
  const form = $('score-form');
  form.hidden = true;
  $('duel-list').after(form);
}

async function onScore(e) {
  e.preventDefault();
  if (!scoringId) return;
  const btn = $('score-submit');
  btn.disabled = true;
  msg('score-msg', 'Saving…');
  try {
    await submitChallengeScore(scoringId, scoreFields.read());
    closeScore();
    toast('Score locked in');
    render();
  } catch (err) {
    msg('score-msg', err.message, 'error');
    pinHelp(err);
  } finally {
    btn.disabled = false;
  }
}

async function onChallenge(e) {
  e.preventDefault();
  const btn = $('duel-submit');
  btn.disabled = true;
  msg('duel-msg', 'Sending…');
  try {
    await startChallenge({ toId: Number($('d-opponent').value) || null, playBy: $('d-playby').value, note: $('d-note').value.trim() });
    toast('Challenge sent');
    $('d-note').value = '';
    $('d-playby').value = addDays(localDate(), 7);
    msg('duel-msg', '');
  } catch (err) {
    msg('duel-msg', err.message, 'error');
    pinHelp(err);
  } finally {
    btn.disabled = !meId();
  }
}

async function onCancel(id, btn) {
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = 'Tap again to cancel it';
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Cancel challenge'; }, 3000);
    return;
  }
  try { await cancelChallenge(id); toast('Challenge cancelled'); } catch (err) { toast(err.message, 4000); pinHelp(err); }
}

async function onScoreScan(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !scoringId) return;
  msg('score-msg', 'Reading your screenshot…');
  try {
    const d = await scanScreenshot(await imageToJpegBase64(file), 'image/jpeg', 'duel', await imageCrops(file));
    const missing = scoreFields.fillDraft(d.fields);
    clearDraft();
    msg('score-msg', `${d.sample ? 'Preview mode: sample data, not read from your picture. ' : ''}${missing.length ? `Add the ${missing.join(', ')}, then` : 'Check it, then'} tap Lock In Score.`);
  } catch (err) {
    msg('score-msg', err.message, 'error');
    pinHelp(err);
  }
}

export function initDuels() {
  $('s-scan').addEventListener('click', () => $('s-scan-file').click());
  $('s-scan-file').addEventListener('change', onScoreScan);
  scoreFields = wireRoundFields('s');
  const t = localDate();
  $('d-playby').value = addDays(t, 7);
  $('d-playby').min = t;
  $('d-playby').max = addDays(t, 30);
  $('duel-form').addEventListener('submit', onChallenge);
  $('score-form').addEventListener('submit', onScore);
  $('score-cancel').addEventListener('click', () => { closeScore(); render(); });
  subscribe((s, patch) => {
    if (['challenges', 'players', 'friends', 'rounds', 'me', 'loading'].some((k) => k in patch)) render();
  });
  render();
}
