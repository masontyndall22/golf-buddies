// APP FILE: read a scorecard screenshot with Claude and turn it into a round to check.
//
//   POST   /api/scan           {pin, image, mediaType}                 -> {ok, draft}     (in-app button)
//   POST   /api/inbox          {pin, player, image, mediaType}         -> {ok, message}   (iPhone Shortcut)
//                              player = the profile name (or playerId). The draft waits in that player's inbox.
//   POST   /api/inbox/list     {pin, playerId}                         -> {ok, drafts}
//   DELETE /api/inbox/:id      {pin}                                   -> {ok}
//
// image is base64 (no data: prefix), JPEG/PNG/WebP/GIF, under ~5 MB. Nothing is saved as a round here:
// the player always checks the numbers in the Post form first.
//
// Who reads the picture:
//   1. Claude, if the Worker secret ANTHROPIC_API_KEY is set (most accurate, ~1–2¢ per screenshot).
//      Messages API over plain fetch (the Worker has no npm dependencies by design).
//   2. Otherwise Cloudflare Workers AI (free daily allowance), via the [ai] binding in wrangler.toml,
//      model @cf/meta/llama-3.2-11b-vision-instruct. Its Meta licence must be accepted once (APP.md).
import { fail, json, readBody, checkPin, norm, keyOf, now } from './lib.js';
import { cleanHoles } from './golf.js';
import { knownPars } from './courses.js';

const MODEL = 'claude-opus-5-5';
const CF_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
const MEDIA = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_B64 = 6_800_000; // ≈ 5 MB of image
// toPar is only asked of the model (it's how 18Birdies shows par); cleanDraft turns it into par.
// holeScores/holePars are 18 comma-separated numbers (or ""), only when the screen shows them.
const FIELDS = ['date', 'course', 'tee', 'par', 'toPar', 'rating', 'slope', 'score', 'holeScores', 'holePars', 'note'];

export async function scanRoute(m, path, request, env) {
  if (m === 'POST' && path === '/api/scan') {
    const body = await readBody(request);
    checkPin(body, env);
    return json({ ok: true, draft: await readScorecard(env, body) });
  }

  if (m === 'POST' && path === '/api/inbox') {
    const body = await readBody(request);
    checkPin(body, env);
    const who = norm(body.player || body.playerId);
    const player = await env.DB.prepare('SELECT id, name FROM players WHERE name_key = ? OR id = ?')
      .bind(keyOf(who), Number(who) || 0).first();
    if (!player) fail(400, `No player called “${who}”. Use your name exactly as it is in DropZone.`);
    const draft = await readScorecard(env, body);
    const t = now();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM drafts WHERE created_at < ?").bind(new Date(Date.now() - 14 * 864e5).toISOString()),
      env.DB.prepare('INSERT INTO drafts (player_id, fields, created_at) VALUES (?, ?, ?)').bind(player.id, JSON.stringify(draft), t),
    ]);
    const bits = [draft.score && `${draft.score}`, draft.course].filter(Boolean).join(' at ');
    return json({ ok: true, message: `Got it${bits ? `: ${bits}` : ''}. Open DropZone → Post to check it and post it.` });
  }

  if (m === 'POST' && path === '/api/inbox/list') {
    const body = await readBody(request);
    checkPin(body, env);
    const { results } = await env.DB.prepare('SELECT * FROM drafts WHERE player_id = ? ORDER BY id DESC LIMIT 20')
      .bind(Number(body.playerId) || 0).all();
    return json({ ok: true, drafts: results.map((d) => ({ id: d.id, created: d.created_at, ...JSON.parse(d.fields) })) });
  }

  const one = path.match(/^\/api\/inbox\/(\d+)$/);
  if (one && m === 'DELETE') {
    const body = await readBody(request);
    checkPin(body, env);
    await env.DB.prepare('DELETE FROM drafts WHERE id = ?').bind(Number(one[1])).run();
    return json({ ok: true });
  }

  return null;
}

async function readScorecard(env, body) {
  if (!env.ANTHROPIC_API_KEY && !env.AI) fail(503, 'Screenshot reading isn’t set up yet on the server.');
  const image = String(body.image || '').replace(/^data:[^,]+,/, '').replace(/\s+/g, '');
  const mediaType = MEDIA.includes(body.mediaType) ? body.mediaType : 'image/jpeg';
  if (!image) fail(400, 'No picture was sent.');
  if (image.length > MAX_B64) fail(413, 'That picture is too big. Try a screenshot instead of a photo.');
  // Zoomed strips of the bottom of the picture from the app (optional, at most 3, same size cap).
  const crops = (Array.isArray(body.crops) ? body.crops : []).slice(0, 3)
    .map((c) => String(c || '').replace(/^data:[^,]+,/, '').replace(/\s+/g, '')).filter((c) => c && c.length <= MAX_B64);
  if (!env.ANTHROPIC_API_KEY) return readWithWorkersAi(env, image, mediaType, crops);

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2026-10-21',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 16000,
      fallbacks: 'default', // if a safety check declines, the API retries on a suitable model
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: Object.fromEntries(FIELDS.map((k) => [k, { type: 'string' }])),
            required: FIELDS,
            additionalProperties: false,
          },
        },
      },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: PROMPT(new Date().toISOString().slice(0, 10)) },
        ],
      }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('anthropic', res.status, JSON.stringify(data).slice(0, 500));
    fail(502, res.status === 400 ? 'Couldn’t read that picture. Try a clearer screenshot.' : 'The screenshot reader is busy. Try again in a minute.');
  }
  if (data.stop_reason === 'refusal') fail(422, 'Couldn’t read a scorecard in that picture.');
  const text = (data.content || []).find((b) => b.type === 'text')?.text || '{}';
  let out;
  try { out = JSON.parse(text); } catch { fail(502, 'Couldn’t read that picture. Try a clearer screenshot.'); }
  return applyKnownPars(env, cleanDraft(out));
}

// Free path: Cloudflare Workers AI. No structured-output guarantee, so take the first {...} in the reply
// and let cleanDraft() drop anything malformed.
async function readWithWorkersAi(env, image, mediaType, crops = []) {
  let out;
  try {
    out = await env.AI.run(CF_MODEL, {
      messages: [
        { role: 'system', content: 'You read golf scorecards and reply with one JSON object only, no other text.' },
        { role: 'user', content: `${PROMPT(new Date().toISOString().slice(0, 10))}\nReply with JSON only, with exactly these string keys: ${FIELDS.join(', ')}.` },
      ],
      image: `data:${mediaType};base64,${image}`,
      max_tokens: 600,
      temperature: 0,
    });
  } catch (err) {
    console.error('workers-ai', String(err?.message || err).slice(0, 300));
    if (/agree|licen[cs]e/i.test(String(err?.message))) {
      fail(503, 'The free screenshot reader needs a one-time licence step: Cloudflare dashboard → AI → Workers AI → Playground → pick llama-3.2-11b-vision-instruct → send the word agree.');
    }
    fail(502, 'The screenshot reader is busy. Try again in a minute.');
  }
  const raw = out?.response ?? out?.result?.response ?? '';
  let parsed = {};
  if (raw && typeof raw === 'object') parsed = raw; // some models hand back JSON already parsed
  else {
    const match = String(raw).match(/\{[\s\S]*\}/);
    try { parsed = match ? JSON.parse(match[0]) : {}; } catch { /* leave empty: the player fills it in */ }
  }
  let draft = cleanDraft(parsed);
  const known = await knownPars(env, draft.course, draft.tee, draft.par); // this course's hole pars are already on file
  if (!draft.score && !draft.course) fail(422, 'Couldn’t read a scorecard in that picture. Try a screenshot of the round summary.');
  // The small free model is shaky with 18 numbers at once, so read each nine on its own, check it against
  // the Out/In subtotal on the card, and retry when it doesn't match. Needed when the holes are missing or
  // don't add up to the total. Failure here is fine: the player can type them in.
  const have = draft.holeScores ? draft.holeScores.split(',').reduce((x, y) => x + Number(y), 0) : 0;
  if (!draft.holeScores || (draft.score && have !== Number(draft.score))) {
    try {
      // Front nine first; its printed total then tells the back nine what it has to add up to.
      const imgs = [image, ...crops];
      const a = await readNine(env, imgs, mediaType, 1, 0);
      const outSum = a?.verified ? a.s.reduce((x, y) => x + y, 0) : 0;
      const hint = outSum && draft.score && Number(draft.score) > outSum ? Number(draft.score) - outSum : 0;
      const b = await readNine(env, imgs, mediaType, 2, hint);
      if (a && b) {
        // Pars are a separate job (reading shapes, not digits) so they can't muddle the scores.
        const [pa, pb] = known ? [null, null] : await Promise.all([readPars(env, a, mediaType, 1), readPars(env, b, mediaType, 2)]);
        draft = cleanDraft({ ...draft, holeScores: [...a.s, ...b.s].join(','), holePars: pa && pb ? [...pa, ...pb].join(',') : draft.holePars });
      }
    } catch (err) { console.error('workers-ai holes', String(err?.message || err).slice(0, 200)); }
  }
  return applyKnownPars(env, draft);
}

// Hole pars for a course already in the library beat anything read from the picture.
async function applyKnownPars(env, draft) {
  if (!draft.holeScores) return draft;
  const p = await knownPars(env, draft.course, draft.tee, draft.par);
  return p ? { ...draft, holePars: p.join(',') } : draft;
}

// One nine (half 1 = holes 1-9, half 2 = holes 10-18). The first read that adds up to the subtotal printed
// on the card (or to `expect`, what the front nine and the total imply) wins. Reads go over the full picture
// and then the zoomed bottom strips, so a nine the model fumbles gets a closer look; if nothing ever adds up,
// each hole takes its most common reading. `verified` says a read matched.
async function readNine(env, images, mediaType, half, expect) {
  const reads = [];
  // full, then each zoomed strip, then two warmer re-reads on the closest strips
  const plan = [...images.map((img) => [img, 0]), ...images.slice(-2).map((img) => [img, 0.4])].slice(0, 6);
  while (plan.length < 3) plan.push([images[images.length - 1], 0.4]); // no strips: still 3 reads to vote on
  for (const [img, temperature] of plan) {
    const out = await env.AI.run(CF_MODEL, {
      messages: [
        { role: 'system', content: 'You read golf scorecards and reply with one JSON object only, no other text.' },
        { role: 'user', content: NINE_PROMPT(half, reads.length ? expect : 0) },
      ],
      image: `data:${mediaType};base64,${img}`,
      max_tokens: 200,
      temperature,
    });
    const raw = out?.response ?? out?.result?.response ?? '';
    let o = {};
    if (raw && typeof raw === 'object') o = raw;
    else {
      const m = String(raw).match(/\{[\s\S]*\}/);
      try { o = m ? JSON.parse(m[0]) : {}; } catch { /* next read */ }
    }
    const nums = (v, lo, hi) => (Array.isArray(v) && v.length === 9 && v.every((x) => Number.isInteger(Number(x)) && Number(x) >= lo && Number(x) <= hi) ? v.map(Number) : null);
    const sc = nums(o.scores, 1, 15);
    if (!sc) continue;
    const total = sc.reduce((x, y) => x + y, 0);
    const sub = Number(o.subtotal);
    const r = { s: sc, img };
    if ((Number.isFinite(sub) && total === sub) || (expect && total === expect)) return { ...r, verified: true };
    reads.push(r);
  }
  if (!reads.length) return null;
  const rows = reads.map((r) => r.s);
  const voted = [...Array(9).keys()].map((i) => {
    const n = new Map();
    for (const row of rows) n.set(row[i], (n.get(row[i]) || 0) + 1);
    return [...n.entries()].sort((x, y) => y[1] - x[1])[0][0]; // ties: earliest reading wins
  });
  return { s: voted, img: reads[0].img, verified: false };
}

// Pars for one nine, from a Par row if the card has one, else from the marks around the scores
// (circle = birdie, square = bogey ...). The model only names the SHAPE of each; the arithmetic is ours.
// Returns 9 pars, or null. cleanDraft() still checks them against course par.
const MARK_DELTA = { plain: 0, none: 0, circle: -1, 'double circle': -2, doublecircle: -2, square: 1, 'double square': 2, doublesquare: 2 };
async function readPars(env, nine, mediaType, half) {
  try {
    const out = await env.AI.run(CF_MODEL, {
      messages: [
        { role: 'system', content: 'You read golf scorecards and reply with one JSON object only, no other text.' },
        { role: 'user', content: MARKS_PROMPT(half, nine.s) },
      ],
      image: `data:${mediaType};base64,${nine.img}`,
      max_tokens: 250,
      temperature: 0,
    });
    const raw = out?.response ?? out?.result?.response ?? '';
    let o = {};
    if (raw && typeof raw === 'object') o = raw;
    else {
      const m = String(raw).match(/\{[\s\S]*\}/);
      try { o = m ? JSON.parse(m[0]) : {}; } catch { return null; }
    }
    const ok = (v) => Array.isArray(v) && v.length === 9;
    if (ok(o.pars) && o.pars.every((x) => /^[3-6]$/.test(String(x)))) return o.pars.map(Number);
    if (ok(o.marks)) {
      const d = o.marks.map((x) => MARK_DELTA[String(x).toLowerCase().trim()]);
      if (d.every((x) => x !== undefined)) {
        const pars = nine.s.map((sc, i) => sc - d[i]);
        if (pars.every((x) => x >= 3 && x <= 6)) return pars;
      }
    }
  } catch (err) { console.error('workers-ai pars', String(err?.message || err).slice(0, 200)); }
  return null;
}

const NINE_PROMPT = (half, expect) => `This golf scorecard shows the player's strokes hole by hole in two rows of 9. Read ONLY the row for holes ${half === 1 ? '1 to 9 (the front nine, labelled Out or F9)' : '10 to 18 (the back nine, labelled In or B9)'}, left to right.
Reply with JSON: {"scores": [9 numbers], "subtotal": number}.
- scores: the number printed for each of those 9 holes, in order. Some numbers sit inside a circle or a square: ignore the shape and give the number itself, exactly as printed.
- subtotal: the ${half === 1 ? 'Out' : 'In'} total printed at the end of that row, or null.${expect ? `\nCheck: these 9 scores should add up to ${expect}. If yours don't, look again at each number, especially the ones in squares or circles.` : ''}`;

const MARKS_PROMPT = (half, scores) => `This golf scorecard shows the player's strokes in two rows of 9. Look ONLY at the row for holes ${half === 1 ? '1 to 9 (labelled Out or F9)' : '10 to 18 (labelled In or B9)'}. Its scores are ${scores.join(', ')}.
Some numbers have a shape drawn around them. Reply with JSON: {"marks": [9 strings], "pars": [9 numbers] or null}.
- marks: for each hole, left to right, the shape around its number: "plain" (no shape), "circle", "double circle", "square" or "double square".
- pars: ONLY if the card prints a row of hole pars (usually labelled Par), those 9 numbers; otherwise null.`;

const PROMPT = (today) => `This is a screenshot from a golf app (for example Garmin Golf, TheGrint or 18Birdies) or a photo of a scorecard. Pull out ONE 18-hole round played by the main player.

Fill each field as a string, or "" when it isn't shown. Never guess a number that isn't visible.
- date: YYYY-MM-DD. Dates on screen are usually US style (10/17/2026 = 2026-10-17). Today is ${today}; if the year isn't shown, use the most recent date that isn't in the future.
- course: the course name as shown, e.g. "Rivercut Golf Course" (drop the city).
- tee: just the tee name or colour, e.g. "White" (drop yardage like "6019 Yds").
- par: the COURSE's total par for 18 holes, usually 70–72. Careful: a stat such as "Par 4" or "Pars: 4" next to "Birdies" counts holes the player parred; it is NOT course par. If course par isn't shown, return "".
- toPar: the score relative to par if shown, e.g. "+12", "-1" or "E".
- rating: Course Rating with one decimal, e.g. "71.4". Only if shown. Often shown together as "Course Rating/Slope 70.1/120": rating "70.1", slope "120".
- slope: Slope Rating, e.g. "128". Only if shown.
- score: total gross strokes for 18 holes, e.g. "84". If a "Gross" or "TOT" total is shown, use it. Never use the to-par number or a net score. If only hole-by-hole scores are shown, add up all 18.
- holeScores: if hole-by-hole scores are shown for all 18 holes, the player's strokes on each hole in order 1 to 18, comma separated, e.g. "4,5,3,...". Read the OUT/IN rows as holes 1–9 then 10–18; skip OUT, IN and TOT totals. Otherwise "".
- holePars: the par of each hole 1 to 18, comma separated, if a Par row is shown. If there's no Par row but the scores are marked the usual way, work each par out from the marks: plain number = par, circle = birdie (par is score + 1), double circle = eagle (score + 2), square = bogey (score - 1), double square = double bogey (score - 2). If you can't tell for every hole, return "".
- note: anything a golfer would brag about that's clearly shown (e.g. "2 birdies"), else "".
If only 9 holes were played, return "" for score and say "9 holes only" in note.`;

// Keep only well-formed values; the Post form and /api/rounds re-check everything anyway.
export function cleanDraft(d) {
  const s = (k, max) => norm(d?.[k]).slice(0, max);
  const num = (k, re) => (re.test(s(k, 6)) ? s(k, 6) : '');
  const score = num('score', /^\d{2,3}$/);
  // Course par must look like 18-hole par (a stat like "Par 4" = holes parred is dropped).
  // Gross minus to-par is what the screen itself says par is, so it wins over a read "par" value.
  let par = num('par', /^\d{2}$/);
  if (par && (Number(par) < 54 || Number(par) > 80)) par = '';
  const toPar = s('toPar', 4).toUpperCase();
  if (score && /^([+-]?\d{1,2}|E)$/.test(toPar)) {
    const p = Number(score) - (toPar === 'E' ? 0 : Number(toPar));
    if (p >= 54 && p <= 80) par = String(p);
  }
  let date = s('date', 10);
  const us = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (us) date = `${us[3].length === 2 ? `20${us[3]}` : us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  // "70.1/120" in one field (18Birdies shows "Course Rating/Slope") -> rating + slope.
  let rating = s('rating', 12);
  let slope = s('slope', 6);
  const pair = rating.match(/^(\d{2}(?:\.\d)?)\s*\/\s*(\d{2,3})$/);
  if (pair) { rating = pair[1]; if (!/^\d{2,3}$/.test(slope)) slope = pair[2]; }
  // Hole by hole: keep 18 sane scores even if they don't add up to the total (a misread digit is likelier
  // than a wrong total, and the Post form points it out for the player to fix). No total? The holes give it.
  // Pars are kept only if they're sane and match course par when that's known.
  let holeScores = '';
  let holePars = '';
  let total = score;
  const hs = cleanHoles(s('holeScores', 120), '', NaN, NaN);
  if (hs.holes) {
    holeScores = hs.holes.s.join(',');
    if (!total) total = String(hs.holes.s.reduce((a, b) => a + b, 0));
    const hp = cleanHoles(holeScores, s('holePars', 120), NaN, par ? Number(par) : NaN);
    if (hp.holes?.p) {
      holePars = hp.holes.p.join(',');
      const psum = hp.holes.p.reduce((a, b) => a + b, 0);
      if (!par && psum >= 54 && psum <= 80) par = String(psum);
    }
  }
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    // Same course must read the same each time (for autofill): drop a trailing "(Rivercut)"-style suffix.
    course: s('course', 80).replace(/\s*\([^)]*\)\s*$/, '').slice(0, 60),
    // "White 6019 Yds", "Tee: Blue - 6,512 yards", "White 601…" (cut off on screen) -> the tee name only.
    tee: s('tee', 40).replace(/^tees?:\s*/i, '').replace(/\s*[-:·,]?\s*\d[\d,]*\s*((yds?|yards?|m|meters?)\b.*|(\.{2,}|…))?$/i, '').slice(0, 20),
    par,
    rating: /^\d{2}(\.\d)?$/.test(rating) ? rating : '',
    slope: /^\d{2,3}$/.test(slope) ? slope : '',
    score: total,
    holeScores,
    holePars,
    note: s('note', 140),
  };
}
