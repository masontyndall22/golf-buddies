// APP FILE: the List tab for the example "items" entity.
import { $, h, clear } from '../dom.js';
import { get, subscribe } from '../store.js';
import { isNew, markSeen, startEdit } from '../state.js';
import { keyOf, fmtDate, plural } from '../format.js';
import { go } from '../nav.js';

let query = '';
let sort = 'recent';

function visible(items) {
  const q = keyOf(query);
  const list = q ? items.filter((i) => keyOf(`${i.title} ${i.note} ${i.addedBy}`).includes(q)) : [...items];
  if (sort === 'name') list.sort((a, b) => a.title.localeCompare(b.title));
  else list.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
  return list;
}

function row(item) {
  return h('li', { class: `item${isNew(item) ? ' is-new' : ''}` },
    h('div', { class: 'item-title' }, item.title, isNew(item) ? h('span', { class: 'badge-new', text: 'NEW' }) : null),
    h('button', {
      type: 'button', class: 'item-edit', 'aria-label': `Edit ${item.title}`,
      onclick: () => { startEdit(item.id); go('add'); },
    }, 'Edit'),
    item.note ? h('div', { class: 'item-note', text: item.note }) : null,
    h('div', { class: 'item-meta', text: [fmtDate(item.date), item.addedBy && `added by ${item.addedBy}`].filter(Boolean).join(' · ') }),
  );
}

function render() {
  const { items, loading, error, route } = get();
  const list = $('item-list');
  $('list-sub').textContent = error ? `Couldn’t refresh: ${error}` : loading ? 'Loading…' : plural(items.length, 'item');
  $('headline-stat').textContent = items.length ? String(items.length) : '';

  const shown = visible(items);
  clear(list);
  if (!shown.length && !loading) {
    list.append(h('li', { class: 'empty', text: query ? 'Nothing matches that search.' : 'Nothing here yet. Tap Add to start.' }));
  }
  list.append(...shown.map(row));

  // Once the list has been on screen, its items stop being "new" (the badge stays until the next render).
  if (route === 'list' && shown.length) setTimeout(() => markSeen(shown), 1500);
}

export function initList() {
  $('search').addEventListener('input', (e) => { query = e.target.value; render(); });
  $('sort').addEventListener('change', (e) => { sort = e.target.value; render(); });
  subscribe((s, patch) => { if ('items' in patch || 'loading' in patch || 'error' in patch || patch.route === 'list') render(); });
  render();
}
