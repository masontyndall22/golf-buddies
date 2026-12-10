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
assert.deepEqual(out.draft, { date: '2026-12-06', course: 'Rancho Park', tee: 'White', par: '71', rating: '', slope: '', score: '85', note: '1 birdie' });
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
  { date: '', course: 'Pebble Beach', tee: '', par: '', rating: '', slope: '', score: '85', note: '' });
console.log('all scan tests passed');
