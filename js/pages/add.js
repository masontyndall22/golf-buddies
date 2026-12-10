// APP FILE: the Add / Edit form for the example "items" entity.
import { $, toast } from '../dom.js';
import { get, subscribe } from '../store.js';
import { saveItem, deleteItem, cancelEdit, findByTitle } from '../state.js';
import { norm } from '../format.js';
import { go } from '../nav.js';
import { showPinField } from './settings.js';

function msg(text, kind = '') {
  const el = $('form-msg');
  el.textContent = text;
  el.className = `form-msg${kind ? ` is-${kind}` : ''}`;
}

// Live duplicate hint while typing.
function checkTitle() {
  const { items, editing } = get();
  const t = norm($('title').value);
  const clash = t && findByTitle(items, t);
  const hint = $('title-hint');
  if (clash && clash.id !== editing?.id) {
    hint.textContent = `“${clash.title}” is already on the list.`;
    hint.className = 'hint is-error';
    return false;
  }
  hint.textContent = '';
  hint.className = 'hint';
  return true;
}

function fill(editing) {
  $('edit-banner').hidden = !editing;
  $('edit-label').textContent = editing?.title || '';
  $('form-title').textContent = editing ? 'Edit Item' : 'Add an Item';
  $('delete').hidden = !editing;
  $('title').value = editing?.title || '';
  $('note').value = editing?.note || '';
  msg('');
  checkTitle();
}

async function onSubmit(e) {
  e.preventDefault();
  const entry = { title: norm($('title').value), note: norm($('note').value) };
  if (!entry.title) { msg('Give it a title first.', 'error'); $('title').focus(); return; }
  if (!checkTitle()) return;

  const btn = $('submit');
  btn.disabled = true;
  msg('Saving…');
  try {
    const r = await saveItem(entry);
    toast(r.edited ? 'Updated' : r.preview ? 'Saved on this phone (preview)' : 'Saved');
    fill(null);
    go('list');
  } catch (err) {
    msg(err.message, 'error');
    if (err.needsPin || err.status === 401) showPinField();
  } finally {
    btn.disabled = false;
  }
}

async function onDelete() {
  const { editing } = get();
  if (!editing) return;
  // A second tap confirms, so no browser confirm() dialog is needed.
  const btn = $('delete');
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = 'Tap again to delete';
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Delete'; }, 3000);
    return;
  }
  btn.dataset.armed = '';
  btn.textContent = 'Delete';
  try {
    await deleteItem(editing.id);
    toast('Deleted');
    go('list');
  } catch (err) {
    msg(err.message, 'error');
    if (err.needsPin || err.status === 401) showPinField();
  }
}

export function initAdd() {
  $('item-form').addEventListener('submit', onSubmit);
  $('title').addEventListener('input', checkTitle);
  $('delete').addEventListener('click', onDelete);
  $('edit-cancel').addEventListener('click', () => { cancelEdit(); go('list'); });
  subscribe((s, patch) => { if ('editing' in patch) fill(s.editing); });
  fill(get().editing);
}
