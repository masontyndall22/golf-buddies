// Screenshot reader checks with a fake Claude API (no key or network needed): node tests/scan.test.mjs
import assert from 'node:assert/strict';
import { scanRoute, cleanDraft } from '../worker/src/scan.js';

let sent;
globalThis.fetch = async (url, init) => {
  sent = { url, init, body: JSON.parse(init.body) };
  return new Response(JSON.stringify({
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: JSON.stringify({ date: '2026-12-06', course: 'Rancho Park', tee: 'White', par: '71', rating: '', slope: '', score: '85', note: '1 birdie' }) }],
  }), { status: 200 });
};
const env = { APP_PIN: '1', ANTHROPIC_API_KEY: 'test-key' };
const req = (body) => new Request('http://x/api/scan', { method: 'POST', body: JSON.stringify(body) });

const res = await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'data:image/jpeg;base64,QUJD', mediaType: 'image/jpeg' }), env);
const out = await res.json();
assert.equal(out.ok, true);
assert.deepEqual(out.draft, { date: '2026-12-06', course: 'Rancho Park', tee: 'White', par: '71', rating: '', slope: '', score: '85', holeScores: '', holePars: '', note: '1 birdie' });
assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
assert.equal(sent.init.headers['x-api-key'], 'test-key');
assert.equal(sent.body.model, 'claude-opus-5-5');
assert.equal(sent.body.messages[0].content[0].source.data, 'QUJD'); // data: prefix stripped
assert.equal(sent.body.output_config.format.type, 'json_schema');

// Wrong PIN, missing key, refusal
await assert.rejects(scanRoute('POST', '/api/scan', req({ pin: '2', image: 'QUJD' }), env), { status: 401 });
await assert.rejects(scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), { APP_PIN: '1' }), { status: 503 });
globalThis.fetch = async () => new Response(JSON.stringify({ stop_reason: 'refusal', content: [] }), { status: 200 });
await assert.rejects(scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), env), { status: 422 });

// Junk values are dropped, not passed on
assert.deepEqual(cleanDraft({ date: 'Dec 6', course: ' Pebble  Beach ', par: '+13', rating: '72.15', slope: '1300', score: '85 ' }),
  { date: '', course: 'Pebble Beach', tee: '', par: '', rating: '', slope: '', score: '85', holeScores: '', holePars: '', note: '' });
console.log('all scan tests passed');

// Free path: Workers AI binding (no Anthropic key)
let aiCall;
const aiEnv = (reply) => ({ APP_PIN: '1', AI: { run: async (model, input) => { aiCall = { model, input }; if (reply instanceof Error) throw reply; return reply; } } });
let r = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD', mediaType: 'image/png' }),
  aiEnv({ response: 'Here you go:\n{"date":"2026-12-06","course":"Mile Square","tee":"","par":"72","rating":"69.8","slope":"119","score":"88","note":""}' }))).json();
assert.equal(r.draft.score, '88'); assert.equal(r.draft.rating, '69.8');
assert.equal(aiCall.model, '@cf/meta/llama-3.2-11b-vision-instruct');
assert.equal(aiCall.input.image, 'data:image/png;base64,QUJD');
r = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), aiEnv({ response: { course: 'X', score: '90' } }))).json();
assert.equal(r.draft.course, 'X');
await assert.rejects(scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), aiEnv({ response: 'I cannot see a scorecard.' })), { status: 422 });
await assert.rejects(scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), aiEnv(new Error("5016: Prior to using this model, you must submit the prompt 'agree'"))), (e) => e.status === 503 && /agree/.test(e.message));
await assert.rejects(scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), { APP_PIN: '1' }), { status: 503 });
console.log('workers ai tests passed');

// Real-world shape: 18Birdies round card (Rivercut, 10/17/2026, Tee: White 6019 Yds, To Par +12, Gross 84,
// and a "Par 4" stat that counts holes parred). Whatever the model reads, the draft must come out right.
assert.deepEqual(cleanDraft({ date: '10/17/2026', course: 'Rivercut Golf Course', tee: 'White 6019 Yds', par: '4', toPar: '+12', rating: '', slope: '', score: '84', note: '2 birdies' }),
  { date: '2026-10-17', course: 'Rivercut Golf Course', tee: 'White', par: '72', rating: '', slope: '', score: '84', holeScores: '', holePars: '', note: '2 birdies' });
assert.equal(cleanDraft({ par: '71', toPar: '+12', score: '84' }).par, '72');      // screen maths wins
assert.equal(cleanDraft({ par: '', toPar: 'E', score: '72' }).par, '72');
assert.equal(cleanDraft({ par: '72', toPar: '', score: '84' }).par, '72');          // no to-par: keep read par
assert.equal(cleanDraft({ tee: 'Tee: Blue - 6,512 yards' }).tee, 'Blue');
assert.equal(cleanDraft({ date: '6/2/26' }).date, '2026-06-02');
console.log('18Birdies-shape tests passed');

// Second 18Birdies screen: "Rivercut Golf Course (Rivercut)", "Tee White 601...", "Course Rating/Slope 70.1/120",
// "Course Par 72", "TOT 84".
assert.deepEqual(cleanDraft({ date: '10/17/2026', course: 'Rivercut Golf Course (Rivercut)', tee: 'White 601...', par: '72', toPar: '', rating: '70.1/120', slope: '', score: '84', note: '' }),
  { date: '2026-10-17', course: 'Rivercut Golf Course', tee: 'White', par: '72', rating: '70.1', slope: '120', score: '84', holeScores: '', holePars: '', note: '' });
assert.equal(cleanDraft({ tee: 'White 601…' }).tee, 'White');
assert.equal(cleanDraft({ tee: 'Blue 2' }).tee, 'Blue');            // known trade-off: a trailing number is treated as yardage
assert.equal(cleanDraft({ rating: '70.1', slope: '120' }).slope, '120');
console.log('second 18Birdies screen tests passed');

// Hole by hole (the same 18Birdies scorecard): scores in order, pars worked out from circles/squares.
const S = '3,3,5,5,5,4,4,5,6,6,5,5,4,4,4,5,4,7';
const P = '4,3,4,4,5,3,5,4,4,5,4,4,4,4,3,4,3,5';
let d = cleanDraft({ course: 'Rivercut', score: '84', par: '72', holeScores: S, holePars: P });
assert.equal(d.holeScores, S); assert.equal(d.holePars, P);
d = cleanDraft({ course: 'Rivercut', score: '', par: '', holeScores: S, holePars: P });
assert.equal(d.score, '84'); assert.equal(d.par, '72');                              // totals from the holes
d = cleanDraft({ score: '85', holeScores: S, holePars: P });
assert.equal(d.holeScores, S); assert.equal(d.score, '85');                          // don't add up: kept, the form flags it
d = cleanDraft({ score: '84', par: '71', holeScores: S, holePars: P });
assert.equal(d.holeScores, S); assert.equal(d.holePars, '');                         // bad pars only drop pars
d = cleanDraft({ score: '84', holeScores: [3,3,5,5,5,4,4,5,6,6,5,5,4,4,4,5,4,7], holePars: '' });
assert.equal(d.holeScores, S);                                                       // arrays are fine too
assert.equal(cleanDraft({ score: '84', holeScores: '3,3,5' }).holeScores, '');        // 9 numbers: ignored
console.log('hole-by-hole scan tests passed');


// The fake reader's answer to the "shapes around the numbers" question, derived from S and P above.
const withMarks = (env) => {
  const run = env.AI.run;
  const Sn = S.split(',').map(Number), Pn = P.split(',').map(Number);
  env.AI.run = async (m, input) => {
    const text = input.messages[1].content;
    if (/shape drawn around/.test(text)) {
      const half = /holes 10 to 18/.test(text) ? 1 : 0;
      const marks = Sn.slice(half * 9, half * 9 + 9).map((sc, i) => { const d = sc - Pn[half * 9 + i]; return d <= -2 ? 'double circle' : d === -1 ? 'circle' : d === 0 ? 'plain' : d === 1 ? 'square' : 'double square'; });
      return { response: JSON.stringify({ marks, pars: null }) };
    }
    return run(m, input);
  };
  return env;
};

// Free model: first pass has no holes, so each nine is read on its own and checked against Out/In.
{
  const Sn = S.split(',').map(Number), Pn = P.split(',').map(Number);
  const first = '{"date":"2026-10-17","course":"Rivercut Golf Course","tee":"White","par":"72","rating":"70.1","slope":"120","score":"84","holeScores":"","holePars":"","toPar":"","note":""}';
  const mk = (half, bad) => { const sc = Sn.slice(half * 9, half * 9 + 9); const sub = sc.reduce((a, b) => a + b, 0); if (bad) sc[0] += 1; return JSON.stringify({ scores: sc, subtotal: sub, pars: Pn.slice(half * 9, half * 9 + 9) }); };
  const seen = { 0: 0, 1: 0 };
  let main = true;
  const env2 = { APP_PIN: '1', AI: { run: async (m, input) => {
    if (main) { main = false; return { response: first }; }
    const half = /holes 10 to 18/.test(input.messages[1].content) ? 1 : 0;
    const n = seen[half]++;
    return { response: mk(half, n === 0) };            // first read of each nine is off by one; the retry is right
  } } };
  const out = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), withMarks(env2))).json();
  assert.equal(out.draft.holeScores, S); assert.equal(out.draft.holePars, P); assert.equal(out.draft.score, '84');
  assert.deepEqual(seen, { 0: 2, 1: 2 });
  // never matches the subtotal: majority per hole (2 of 3 reads agree), still returns holes
  let m2 = true; const seen2 = { 0: 0, 1: 0 };
  const env4 = { APP_PIN: '1', AI: { run: async (m, input) => {
    if (m2) { m2 = false; return { response: first }; }
    const half = /holes 10 to 18/.test(input.messages[1].content) ? 1 : 0;
    const sc = Sn.slice(half * 9, half * 9 + 9); const n = seen2[half]++;
    if (n === 0) sc[3] += 1;                              // one wrong read of 3; subtotal is also misprinted so it never matches
    return { response: JSON.stringify({ scores: sc, subtotal: 1, pars: null }) };
  } } };
  const o4 = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), withMarks(env4))).json();
  assert.equal(o4.draft.holeScores, S);
  // reader failing must not lose the rest
  let n = 0;
  const env3 = { APP_PIN: '1', AI: { run: async () => { if (++n >= 2) throw new Error('busy'); return { response: first }; } } };
  const o3 = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), env3)).json();
  assert.equal(o3.draft.score, '84'); assert.equal(o3.draft.holeScores, '');
  console.log('per-nine holes tests passed');
}

// Zoomed crops: the back nine is only read right on the crop. The front nine's printed total (40) and the
// card total (84) tell the back nine it must add up to 44, and that hint shows up in the retry prompt.
{
  const Sn = S.split(',').map(Number), Pn = P.split(',').map(Number);
  const first = '{"date":"2026-10-17","course":"Rivercut","tee":"White","par":"72","rating":"70.1","slope":"120","score":"84","holeScores":"","holePars":"","toPar":"","note":""}';
  const prompts = [];
  let main = true;
  const env5 = { APP_PIN: '1', AI: { run: async (m, input) => {
    if (main) { main = false; return { response: first }; }
    const text = input.messages[1].content;
    const half = /holes 10 to 18/.test(text) ? 1 : 0;
    if (half) prompts.push(text);
    const onCrop = input.image.includes('Q1JPUA');
    const sc = Sn.slice(half * 9, half * 9 + 9);
    const sub = half ? 0 : 40;                       // the back nine's printed total isn't readable
    if (half && !onCrop) sc[2] += 1;                  // full picture: one digit wrong
    return { response: JSON.stringify({ scores: sc, subtotal: sub || null, pars: Pn.slice(half * 9, half * 9 + 9) }) };
  } } };
  const out = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD', crops: ['Q1JPUA=='] }), withMarks(env5))).json();
  assert.equal(out.draft.holeScores, S); assert.equal(out.draft.score, '84');
  assert.ok(!/add up to/.test(prompts[0]) && /add up to 44/.test(prompts[1]), 'hint only on retries');
  console.log('crops + expected-total tests passed');
}

// Scores prompt never talks about pars/bogeys (the reader once swapped a squared score for its par);
// wrong shapes only cost the pars, never the scores.
{
  const first = '{"date":"2026-10-17","course":"Rivercut","tee":"White","par":"72","rating":"70.1","slope":"120","score":"84","holeScores":"","holePars":"","toPar":"","note":""}';
  const Sn = S.split(',').map(Number);
  const seenScorePrompts = [];
  let main = true;
  const env6 = { APP_PIN: '1', AI: { run: async (m, input) => {
    if (main) { main = false; return { response: first }; }
    const text = input.messages[1].content;
    const half = /holes 10 to 18/.test(text) ? 1 : 0;
    if (/shape drawn around/.test(text)) return { response: JSON.stringify({ marks: Array(9).fill('square'), pars: null }) }; // all squares: pars won't add up to 72
    seenScorePrompts.push(text);
    const sc = Sn.slice(half * 9, half * 9 + 9);
    return { response: JSON.stringify({ scores: sc, subtotal: sc.reduce((a, b) => a + b, 0) }) };
  } } };
  const out = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), env6)).json();
  assert.equal(out.draft.holeScores, S); assert.equal(out.draft.holePars, '');
  assert.ok(seenScorePrompts.length === 2 && seenScorePrompts.every((x) => !/bogey|par\b/i.test(x)));
  // a printed Par row beats marks
  let main2 = true;
  const Pn = P.split(',').map(Number);
  const env7 = { APP_PIN: '1', AI: { run: async (m, input) => {
    if (main2) { main2 = false; return { response: first }; }
    const text = input.messages[1].content;
    const half = /holes 10 to 18/.test(text) ? 1 : 0;
    if (/shape drawn around/.test(text)) return { response: JSON.stringify({ marks: null, pars: Pn.slice(half * 9, half * 9 + 9) }) };
    const sc = Sn.slice(half * 9, half * 9 + 9);
    return { response: JSON.stringify({ scores: sc, subtotal: sc.reduce((a, b) => a + b, 0) }) };
  } } };
  const o7 = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), env7)).json();
  assert.equal(o7.draft.holePars, P);
  console.log('separate pars tests passed');
}

// Course library: hole pars already on file for this course + tees are used as-is and the pars read is skipped.
{
  const first = '{"date":"2026-10-17","course":"Rivercut Golf Course (Rivercut)","tee":"White 601...","par":"72","rating":"70.1","slope":"120","score":"84","holeScores":"","holePars":"","toPar":"","note":""}';
  const Sn = S.split(',').map(Number);
  let main = true, markCalls = 0;
  const row = { course_key: 'rivercut', tee_key: 'white', par: 72, hole_pars: JSON.stringify(P.split(',').map(Number)) };
  const DB = { prepare: () => ({ bind: () => ({ all: async () => ({ results: [row] }) }) }) };
  const env8 = { APP_PIN: '1', DB, AI: { run: async (m, input) => {
    if (main) { main = false; return { response: first }; }
    const text = input.messages[1].content;
    if (/shape drawn around/.test(text)) { markCalls++; return { response: '{}' }; }
    const half = /holes 10 to 18/.test(text) ? 1 : 0;
    const sc = Sn.slice(half * 9, half * 9 + 9);
    return { response: JSON.stringify({ scores: sc, subtotal: sc.reduce((a, b) => a + b, 0) }) };
  } } };
  const out = await (await scanRoute('POST', '/api/scan', req({ pin: '1', image: 'QUJD' }), env8)).json();
  assert.equal(out.draft.holeScores, S); assert.equal(out.draft.holePars, P); assert.equal(markCalls, 0);
  // a different tee with no pars on file, or a par that disagrees, doesn't borrow them
  const { knownPars } = await import('../worker/src/courses.js');
  assert.equal(await knownPars({ DB }, 'Rivercut Golf Course', 'Blue', 72), null);
  assert.equal(await knownPars({ DB }, 'Rivercut', 'White', 71), null);
  assert.deepEqual(await knownPars({ DB }, 'Rivercut', 'White tees', 72), P.split(',').map(Number));
  assert.equal(await knownPars({}, 'Rivercut', 'White', 72), null);
  console.log('course library pars tests passed');
}
