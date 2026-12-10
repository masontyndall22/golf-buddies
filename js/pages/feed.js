// APP FILE: the Feed tab. Rounds from me and my friends (or everyone), plus a handicap strip.
import { $, h, clear } from '../dom.js';
import { get, subscribe, read, store } from '../store.js';
import { meId, nameOf, friendIdsOf, handicapOf, startEditRound } from '../state.js';
import { fmtDate, plural } from '../format.js';
import { fmtIndex, holeMark } from '../../worker/src/golf.js';
import { go } from '../nav.js';

const openCards = new Set(); // rounds whose scorecard is showing (kept across re-renders)
let scope = read('feedScope') === 'everyone' ? 'everyone' : 'friends';

const toPar = (r) => { const d = r.score - r.par; return d === 0 ? 'E' : d > 0 ? `+${d}` : String(d); };

function circle() {
  const me = meId();
  if (scope === 'everyone' || !me) return null;
  return new Set([me, ...friendIdsOf(me)]);
}

// 18Birdies-style card: circle = birdie, double circle = eagle, square = bogey, double square = double+.
function scorecard(holes) {
  const half = (from, label) => {
    const idx = [...Array(9).keys()].map((k) => k + from);
    const sum = (a) => a.slice(from, from + 9).reduce((x, y) => x + y, 0);
    return h('table', { class: 'hole-grid is-card' },
      h('tr', {}, h('th', { text: 'Hole' }), ...idx.map((i) => h('th', { text: String(i + 1) })), h('th', { text: label })),
      holes.p ? h('tr', { class: 'par-row' }, h('th', { text: 'Par' }), ...idx.map((i) => h('td', { text: String(holes.p[i]) })), h('td', { class: 'hole-total', text: String(sum(holes.p)) })) : null,
      h('tr', {}, h('th', { text: 'Score' }),
        ...idx.map((i) => h('td', {}, h('span', { class: 'hole-score', 'data-mark': holes.p ? holeMark(holes.s[i], holes.p[i]) : '', text: String(holes.s[i]) }))),
        h('td', { class: 'hole-total', text: String(sum(holes.s)) })),
    );
  };
  return h('div', { class: 'scorecard' }, half(0, 'Out'), half(9, 'In'));
}

function row(r, me) {
  const mine = r.playerId === me;
  const open = r.holes && openCards.has(r.id);
  return h('li', { class: 'item round' },
    h('div', { class: 'round-score' }, h('b', { text: String(r.score) }), h('span', { text: toPar(r) })),
    h('div', { class: 'round-main' },
      h('div', { class: 'item-title' }, nameOf(r.playerId), r.challengeId ? h('span', { class: 'badge-new', text: 'DUEL' }) : null),
      h('div', { class: 'item-note', text: `${r.course}${r.tee ? ` · ${r.tee}` : ''}` }),
      h('div', { class: 'item-meta', text: [fmtDate(r.date), `diff ${(r.diff10 / 10).toFixed(1)}`, r.note].filter(Boolean).join(' · ') }),
      r.holes ? h('button', {
        type: 'button', class: 'card-toggle', 'aria-expanded': open ? 'true' : 'false',
        onclick: () => { if (openCards.has(r.id)) openCards.delete(r.id); else openCards.add(r.id); render(); },
      }, open ? 'Hide scorecard' : 'Scorecard') : null,
    ),
    mine && !r.challengeId ? h('button', {
      type: 'button', class: 'item-edit', 'aria-label': `Edit round at ${r.course}`,
      onclick: () => { startEditRound(r.id); go('post'); },
    }, 'Edit') : null,
    open ? scorecard(r.holes) : null,
  );
}

function render() {
  const { rounds, players, loading, error } = get();
  const me = meId();
  $('feed-setup').hidden = loading || Boolean(me);
  $('feed-scope').value = scope;

  const who = circle();
  const shown = who ? rounds.filter((r) => who.has(r.playerId)) : rounds;
  $('feed-sub').textContent = error ? `Couldn’t refresh: ${error}` : loading ? 'Loading…' : plural(shown.length, 'round');

  const myHcp = me ? handicapOf(me) : null;
  $('headline-stat').textContent = myHcp?.index10 != null ? `HCP ${fmtIndex(myHcp.index10)}` : '';

  // Handicap strip: me first, then friends (or everyone), lowest index first.
  const strip = clear($('hcp-strip'));
  const ids = (who ? [...who] : players.map((p) => p.id))
    .map((id) => ({ id, h: handicapOf(id) }))
    .sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : (a.h.index10 ?? 999) - (b.h.index10 ?? 999)));
  ids.slice(0, 12).forEach(({ id, h: hc }) => strip.append(h('li', { class: id === me ? 'is-me' : '' },
    h('b', { text: fmtIndex(hc.index10) }), h('span', { text: id === me ? 'You' : nameOf(id) }))));
  strip.hidden = !ids.length;

  const list = clear($('feed-list'));
  if (!shown.length && !loading) {
    list.append(h('li', { class: 'empty', text: who && who.size === 1
      ? 'No rounds yet. Post one, or add friends on the Players tab to see theirs.'
      : 'No rounds yet. Tap Post to add one.' }));
  }
  list.append(...shown.slice(0, 200).map((r) => row(r, me)));
}

export function initFeed() {
  $('feed-scope').addEventListener('change', (e) => { scope = e.target.value; store('feedScope', scope); render(); });
  subscribe((s, patch) => {
    if (['rounds', 'players', 'friends', 'me', 'loading', 'error'].some((k) => k in patch)) render();
  });
  render();
}
