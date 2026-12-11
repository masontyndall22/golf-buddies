// APP FILE: where rounds can come from, other than typing them in.
//
// Each importer is { id, name, status, about, ... }:
//   status 'ready'       works today. kind 'image': a screenshot read by the server (worker/src/scan.js);
//                        otherwise has accept (file types) and parse(text) -> {rows, errors}
//   status 'unavailable' no public way in yet: has `why`, shown to the user. NOT a fake connection.
//
// rows are {date, course, tee, par, rating, slope, score, note} as strings, and go to
// importRounds() in state.js, which the Worker re-validates and de-duplicates.
//
// Checked December 2026:
//   Garmin   Golf API is for licensed business partners only (fee, company application); the new
//            personal API covers activity/health data, not golf scorecards.
//            https://developer.garmin.com/golf-api/overview/
//   TheGrint no public developer API found.
//   18Birdies no API, and its help centre says rounds can't be exported to CSV/Excel.
//            https://help.18birdies.com/article/643-can-i-export-18birdies-data-to-a-csv-or-excel-spreadsheet
// To add a real one later: give it status 'ready' and a parse() for that service's export file,
// or (if a service opens an API) a Worker route that fetches and calls the same insert as /api/rounds/import.

export const CSV_COLUMNS = ['date', 'course', 'tee', 'par', 'rating', 'slope', 'score', 'note'];

export const IMPORTERS = [
  {
    id: 'screenshot', name: 'Screenshot of a round', status: 'ready', kind: 'image',
    about: 'Pick a screenshot of the round summary from Garmin Golf, TheGrint, 18Birdies or any app. It’s read for you and fills in the form above to check.',
  },
  {
    id: 'csv', name: 'CSV file', status: 'ready', accept: '.csv,text/csv,text/plain',
    about: 'A spreadsheet saved as CSV with columns: date, course, tee, par, rating, slope, score (note optional). Works for rounds copied out of any app.',
    parse: parseCsv,
  },
  {
    id: 'garmin', name: 'Garmin Golf', status: 'unavailable',
    why: 'Garmin only opens its Golf API to licensed business partners, and its personal API doesn’t include golf scorecards. Share a screenshot of the round instead.',
  },
  {
    id: 'grint', name: 'TheGrint', status: 'unavailable',
    why: 'TheGrint has no public API for other apps. Share a screenshot of the round instead.',
  },
  {
    id: '18birdies', name: '18Birdies', status: 'unavailable',
    why: '18Birdies has no public API and can’t export rounds to a file. Share a screenshot of the round instead.',
  },
];

// Small CSV reader: commas, quoted fields with "" escapes, CRLF or LF. Header names are matched
// loosely ("Course Rating" -> rating, "Gross" -> score).
const ALIASES = {
  date: ['date', 'played', 'played on', 'day'],
  course: ['course', 'course name', 'club'],
  tee: ['tee', 'tees', 'tee name', 'tee box'],
  par: ['par', 'course par'],
  rating: ['rating', 'course rating', 'cr'],
  slope: ['slope', 'slope rating', 'sr'],
  score: ['score', 'gross', 'gross score', 'total', 'strokes'],
  note: ['note', 'notes', 'comment'],
};

export function splitCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

// Accepts 2026-05-31, 5/31/2026 or 5/31/26 (US order).
export function toIsoDate(v) {
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return s;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

export function parseCsv(text) {
  const table = splitCsv(text);
  if (table.length < 2) return { rows: [], errors: ['The file needs a header row and at least one round.'] };
  const head = table[0].map((h) => h.trim().toLowerCase());
  const col = {};
  for (const [key, names] of Object.entries(ALIASES)) {
    const i = head.findIndex((h) => names.includes(h));
    if (i >= 0) col[key] = i;
  }
  const missing = ['date', 'course', 'par', 'rating', 'slope', 'score'].filter((k) => col[k] == null);
  if (missing.length) return { rows: [], errors: [`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`] };
  const rows = table.slice(1).map((cells) => {
    const r = {};
    for (const k of CSV_COLUMNS) r[k] = col[k] == null ? '' : String(cells[col[k]] ?? '').trim();
    r.date = toIsoDate(r.date);
    return r;
  });
  return { rows, errors: [] };
}
