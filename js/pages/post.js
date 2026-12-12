// APP FILE: the Post tab. Add or edit one round, and import many from a file.
import { $, h, clear, toast } from '../dom.js';
import { get, subscribe } from '../store.js';
import {
  saveRound, deleteRound, cancelEditRound, importRounds, meId, playerById,
  scanScreenshot, useInboxDraft, discardDraft, clearDraft,
} from '../state.js';
import { API_BASE } from '../config.js';
import { imageToJpegBase64, imageCrops } from '../image.js';
import { IMPORTERS } from '../importers.js';
import { plural, fmtDate } from '../format.js';
import { go } from '../nav.js';
import { showPinField } from './settings.js';
import { wireRoundFields } from './round-fields.js';

let fields;
let pending = null; // {rows, importer} parsed and waiting for the Import tap

function msg(name, text, kind = '') {
  const el = $(name);
  el.textContent = text;
  el.className = `form-msg${kind ? ` is-${kind}` : ''}`;
}
const pinHelp = (err) => { if (err.needsPin || err.status === 401) showPinField(); };

function fill(editing) {
  $('edit-banner').hidden = !editing;
  $('edit-label').textContent = editing ? `${editing.course}, ${fmtDate(editing.date)}` : '';
  $('round-form-title').textContent = editing ? 'Edit Round' : 'Post a Round';
  $('submit').textContent = editing ? 'Save Changes' : 'Post Round';
  $('delete').hidden = !editing;
  fields.fill(editing);
  msg('form-msg', '');
  msg('scan-msg', '');
}

async function onSubmit(e) {
  e.preventDefault();
  const btn = $('submit');
  btn.disabled = true;
  msg('form-msg', 'Saving…');
  try {
    const r = await saveRound(fields.read());
    toast(r.edited ? 'Updated' : r.preview ? 'Saved on this phone (preview)' : 'Round posted');
    fill(null);
    go('feed');
  } catch (err) {
    msg('form-msg', err.message, 'error');
    pinHelp(err);
  } finally {
    btn.disabled = false;
  }
}

async function onDelete() {
  const { editingRound } = get();
  if (!editingRound) return;
  const btn = $('delete');
  if (btn.dataset.armed !== '1') { // second tap confirms; no browser dialog
    btn.dataset.armed = '1';
    btn.textContent = 'Tap again to delete';
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Delete'; }, 3000);
    return;
  }
  btn.dataset.armed = '';
  btn.textContent = 'Delete';
  try {
    await deleteRound(editingRound.id);
    toast('Deleted');
    go('feed');
  } catch (err) {
    msg('form-msg', err.message, 'error');
    pinHelp(err);
  }
}

// ---------- Import ----------

function renderImporters() {
  const list = clear($('importer-list'));
  for (const imp of IMPORTERS) {
    const ready = imp.status === 'ready';
    list.append(h('li', { class: `importer${ready ? '' : ' is-off'}` },
      h('div', { class: 'importer-head' },
        h('b', { text: imp.name }),
        h('span', { class: `pill${ready ? ' is-ok' : ''}`, text: ready ? 'Works' : 'Not available' })),
      h('p', { class: 'fine', text: ready ? imp.about : imp.why }),
      ready ? h('button', {
        type: 'button', class: 'btn-link',
        onclick: () => (imp.kind === 'image' ? $('scan-file').click() : openImport(imp)),
      }, imp.kind === 'image' ? 'Choose a screenshot' : 'Choose a file') : null,
    ));
  }
}

function openImport(imp) {
  $('import-box').hidden = false;
  $('import-file').accept = imp.accept;
  $('import-file').dataset.importer = imp.id;
  $('import-file').click();
}

async function onFile(e) {
  const file = e.target.files?.[0];
  pending = null;
  $('import-go').hidden = true;
  if (!file) return;
  const imp = IMPORTERS.find((i) => i.id === e.target.dataset.importer) || IMPORTERS[0];
  if (file.size > 512 * 1024) { msg('import-msg', 'That file is too big. Keep it under 500 KB.', 'error'); return; }
  const { rows, errors } = imp.parse(await file.text());
  if (errors.length) { msg('import-msg', errors.join(' '), 'error'); return; }
  if (!rows.length) { msg('import-msg', 'No rounds found in that file.', 'error'); return; }
  if (rows.length > 200) { msg('import-msg', 'Import at most 200 rounds at a time. Split the file and try again.', 'error'); return; }
  pending = { rows, importer: imp };
  msg('import-msg', `${plural(rows.length, 'round')} found. They’ll be added to ${meId() ? 'your' : 'your (pick who you are first)'} scores; ones already saved are skipped.`);
  $('import-go').hidden = false;
}

async function onImport() {
  if (!pending) return;
  const btn = $('import-go');
  btn.disabled = true;
  msg('import-msg', 'Importing…');
  try {
    const r = await importRounds(pending.rows, pending.importer.id);
    msg('import-msg', `Imported ${plural(r.imported, 'round')}${r.skipped ? `, skipped ${r.skipped} already saved` : ''}.`, 'ok');
    pending = null;
    btn.hidden = true;
    $('import-file').value = '';
  } catch (err) {
    msg('import-msg', err.message, 'error');
    pinHelp(err);
  } finally {
    btn.disabled = false;
  }
}

// ---------- Screenshots + Shortcut inbox ----------

async function onScanFile(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const btn = $('scan-btn');
  btn.disabled = true;
  msg('scan-msg', 'Reading your screenshot…');
  try {
    await scanScreenshot(await imageToJpegBase64(file), 'image/jpeg', 'post', await imageCrops(file));
  } catch (err) {
    msg('scan-msg', err.message, 'error');
    pinHelp(err);
  } finally {
    btn.disabled = false;
  }
}

const LABELS = { date: 'date', course: 'course', par: 'par', rating: 'rating', slope: 'slope', score: 'score' };
function showDraft(d) {
  if (!d || d.target !== 'post') return;
  if (get().editingRound) cancelEditRound();
  const missing = fields.fillDraft(d.fields).map((k) => LABELS[k]);
  const head = d.sample ? 'Preview mode: this is sample data, not read from your picture.' : 'Filled in from the screenshot.';
  msg('scan-msg', `${head} ${missing.length ? `Fill in the outlined ${missing.join(', ')} (not on the screenshot and not known for this course yet), then` : 'Everything’s filled in. Check it, then'} tap Post Round.`, missing.length ? '' : 'ok');
  $('round-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderInbox() {
  const { inbox } = get();
  $('inbox').hidden = !inbox.length;
  const list = clear($('inbox-list'));
  for (const d of inbox) {
    list.append(h('li', { class: 'inbox-item' },
      h('div', {},
        h('b', { text: [d.score, d.course].filter(Boolean).join(' at ') || 'Scorecard' }),
        h('span', { class: 'item-meta', text: ` ${d.date ? fmtDate(d.date) : 'no date'}${d.note ? ` · ${d.note}` : ''}` })),
      h('div', { class: 'inbox-actions' },
        h('button', { type: 'button', class: 'btn-ghost small', onclick: () => useInboxDraft(d.id) }, 'Review'),
        h('button', {
          type: 'button', class: 'btn-link',
          onclick: async () => { try { await discardDraft(d.id); } catch (err) { toast(err.message, 4000); pinHelp(err); } },
        }, 'Discard'))));
  }
}

function renderShortcutHelp() {
  $('shortcut-url').textContent = API_BASE ? `${API_BASE.replace(/\/+$/, '')}/api/inbox` : '(set up the server first)';
  $('shortcut-name').textContent = playerById(meId())?.name || 'your name in DropZone';
}

export function initPost() {
  $('scan-btn').addEventListener('click', () => $('scan-file').click());
  $('scan-file').addEventListener('change', onScanFile);
  subscribe((s, patch) => {
    if ('draft' in patch) showDraft(s.draft);
    if ('inbox' in patch) renderInbox();
    if ('me' in patch || 'players' in patch) renderShortcutHelp();
  });
  renderInbox();
  renderShortcutHelp();
  fields = wireRoundFields('r');
  $('round-form').addEventListener('submit', onSubmit);
  $('delete').addEventListener('click', onDelete);
  $('edit-cancel').addEventListener('click', () => { cancelEditRound(); clearDraft(); go('feed'); });
  $('import-file').addEventListener('change', onFile);
  $('import-go').addEventListener('click', onImport);
  renderImporters();
  subscribe((s, patch) => { if ('editingRound' in patch) fill(s.editingRound); });
  fill(get().editingRound);
}
