// APP FILE: the Players tab. My profile, everyone's handicap, friends, and the "You are" picker
// in the Settings sheet (a phone-only setting, so it's wired here rather than in shell settings.js).
import { $, h, clear, toast } from '../dom.js';
import { get, subscribe } from '../store.js';
import { meId, playerById, areFriends, handicapOf, roundsOf, savePlayer, setFriend, setMe } from '../state.js';
import { norm, plural, fmtDate } from '../format.js';
import { fmtIndex } from '../../worker/src/golf.js';
import { showPinField } from './settings.js';

let makingNew = false; // "Not you? Make a new profile"
let openId = null;     // player whose handicap detail is expanded

function msg(text, kind = '') {
  const el = $('profile-msg');
  el.textContent = text;
  el.className = `form-msg${kind ? ` is-${kind}` : ''}`;
}

function fillProfile() {
  const me = makingNew ? null : playerById(meId());
  $('profile-title').textContent = me ? 'Your profile' : 'Create your profile';
  $('profile-submit').textContent = me ? 'Save Profile' : 'Create Profile';
  $('profile-new').hidden = !me;
  $('p-name').value = me?.name || '';
  $('p-home').value = me?.homeCourse || '';
  $('p-index').value = me?.manualIndex10 != null ? fmtIndex(me.manualIndex10) : '';
}

async function onProfile(e) {
  e.preventDefault();
  const entry = { name: norm($('p-name').value), homeCourse: norm($('p-home').value), manualIndex: norm($('p-index').value) };
  if (!entry.name) { msg('Add your name first.', 'error'); $('p-name').focus(); return; }
  const btn = $('profile-submit');
  btn.disabled = true;
  msg('Saving…');
  try {
    const id = makingNew ? null : meId();
    await savePlayer(entry, id);
    makingNew = false;
    toast(id ? 'Profile saved' : 'Welcome to Golf Buddies');
    msg('');
    fillProfile();
  } catch (err) {
    msg(err.message, 'error');
    if (err.needsPin || err.status === 401) showPinField();
  } finally {
    btn.disabled = false;
  }
}

function detail(id) {
  const hc = handicapOf(id);
  const used = new Set(hc.used);
  const recent = roundsOf(id).slice(0, 20);
  const why = hc.from === 'rounds'
    ? `Average of the best ${hc.used.length} of the last ${plural(hc.recent, 'round')}${hc.recent < 20 ? ' (WHS table for fewer than 20)' : ''}.`
    : hc.from === 'starting'
      ? `Starting index from their profile, used until ${plural(hc.needed, 'more round')} are posted.`
      : `${plural(hc.needed, 'more round')} needed for a handicap.`;
  return h('div', { class: 'player-detail' },
    h('p', { class: 'fine', text: why }),
    recent.length ? h('ol', { class: 'diffs' }, recent.map((r) => h('li', { class: used.has(r.id) ? 'is-used' : '' },
      h('span', { text: fmtDate(r.date) }), h('span', { text: r.course }), h('b', { text: (r.diff10 / 10).toFixed(1) })))) : null,
  );
}

function row(p, me) {
  const hc = handicapOf(p.id);
  const friend = me && areFriends(me, p.id);
  const isMe = p.id === me;
  return h('li', { class: `item player${isMe ? ' is-new' : ''}` },
    h('button', {
      type: 'button', class: 'player-main', 'aria-expanded': String(openId === p.id),
      onclick: () => { openId = openId === p.id ? null : p.id; render(); },
    },
      h('span', { class: 'player-index', text: fmtIndex(hc.index10) }),
      h('span', { class: 'item-title', text: isMe ? `${p.name} (you)` : p.name }),
      h('span', { class: 'item-meta', text: [plural(roundsOf(p.id).length, 'round'), p.homeCourse, hc.from === 'starting' ? 'starting index' : ''].filter(Boolean).join(' · ') })),
    me && !isMe ? h('button', {
      type: 'button', class: friend ? 'btn-link' : 'btn-ghost small',
      onclick: async () => {
        try { await setFriend(p.id, !friend); toast(friend ? 'Removed friend' : `${p.name} added`); } catch (err) { toast(err.message, 4000); if (err.needsPin || err.status === 401) showPinField(); }
      },
    }, friend ? 'Unfriend' : 'Add friend') : null,
    openId === p.id ? detail(p.id) : null,
  );
}

function render() {
  const { players, loading, error } = get();
  const me = meId();
  $('players-sub').textContent = error ? `Couldn’t refresh: ${error}` : loading ? 'Loading…' : `${plural(players.length, 'player')}. Tap one to see how their handicap is worked out.`;
  const list = clear($('player-list'));
  if (!players.length && !loading) list.append(h('li', { class: 'empty', text: 'No players yet. Create your profile above.' }));
  const sorted = [...players].sort((a, b) => (b.id === me) - (a.id === me) || (me ? areFriends(me, b.id) - areFriends(me, a.id) : 0) || a.name.localeCompare(b.name));
  list.append(...sorted.map((p) => row(p, me)));
}

function renderMeSelect() {
  const sel = clear($('me-select'));
  sel.append(h('option', { value: '', text: get().players.length ? 'Pick your profile' : 'No profiles yet (Players tab)' }));
  get().players.forEach((p) => sel.append(h('option', { value: String(p.id), text: p.name })));
  sel.value = meId() ? String(meId()) : '';
}

export function initPlayers() {
  $('profile-form').addEventListener('submit', onProfile);
  $('profile-new').addEventListener('click', () => { makingNew = true; fillProfile(); $('p-name').focus(); });
  $('me-select').addEventListener('change', (e) => { setMe(e.target.value); makingNew = false; });
  subscribe((s, patch) => {
    if ('players' in patch || 'me' in patch) { renderMeSelect(); if (!makingNew) fillProfile(); }
    if (['players', 'friends', 'rounds', 'me', 'loading', 'error'].some((k) => k in patch)) render();
  });
  renderMeSelect();
  fillProfile();
  render();
}
