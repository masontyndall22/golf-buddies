// Maths + CSV checks. No packages needed: run `node tests/golf.test.mjs` from the repo root.
import assert from 'node:assert/strict';
import * as g from '../worker/src/golf.js';
import { parseCsv, toIsoDate } from '../js/importers.js';

// Differential: (113/128)*(88-71.4)=14.655 -> 14.7
assert.equal(g.differential10(88, 714, 128), 147);
// 113/113*(72-72.0)=0
assert.equal(g.differential10(72, 720, 113), 0);
// below rating -> negative
assert.equal(g.differential10(70, 720, 113), -20);

const mk = (diffs) => diffs.map((d, i) => ({ id: i + 1, date: `2026-01-${String(i + 1).padStart(2, '0')}`, diff10: d }));
assert.equal(g.handicap(mk([100, 120])).index10, null);
assert.equal(g.handicap(mk([100, 120])).needed, 1);
// 3 rounds: lowest 1 minus 2.0 -> 10.0-2.0 = 8.0
assert.equal(g.handicap(mk([100, 120, 150])).index10, 80);
// 6 rounds: avg lowest 2 minus 1.0 -> (100+110)/2-10=95
assert.equal(g.handicap(mk([150, 100, 160, 110, 170, 180])).index10, 95);
// 20 rounds: best 8 of 1..20 (tenths 10..200) -> avg of 10..80 = 45
const twenty = mk(Array.from({ length: 20 }, (_, i) => (i + 1) * 10));
assert.equal(g.handicap(twenty).index10, 45);
assert.equal(g.handicap(twenty).used.length, 8);
// 25 rounds: only most recent 20 count. Oldest 5 (dates 01-05) are the best ones (diff 0).
const t25 = mk([0, 0, 0, 0, 0, ...Array.from({ length: 20 }, (_, i) => 100 + i)]);
assert.equal(g.handicap(t25).index10, Math.round((100 + 101 + 102 + 103 + 104 + 105 + 106 + 107) / 8));
// cap 54.0
assert.equal(g.handicap(mk([800, 800, 800, 800, 800])).index10, 540);
// manual fallback
assert.equal(g.playingIndex10([], 182), 182);
assert.equal(g.playingIndex10([], null), null);

// Course handicap: 12.4 * 136/113 + (74.4-72) = 14.92+2.4=17.32 -> 17
assert.equal(g.courseHandicap(124, 136, 744, 72), 17);
// 4.8 * 136/113 + 2.4 = 5.777+2.4=8.18 -> 8
assert.equal(g.courseHandicap(48, 136, 744, 72), 8);
// plus handicap: -2.0 * 120/113 + (70.5-71) = -2.12-0.5 = -2.62 -> -3
assert.equal(g.courseHandicap(-20, 120, 705, 71), -3);

// Head to head: A 11.0 at Rancho (124, 70.5, 71) shot 84; B 4.8 at Torrey (136, 74.4, 72) shot 81
const A = { playerId: 1, ...g.challengeLine(110, { slope: 124, rating10: 705, par: 71, score: 84 }) };
const B = { playerId: 2, ...g.challengeLine(48, { slope: 136, rating10: 744, par: 72, score: 81 }) };
// A: 11*124/113=12.07 + (-0.5) = 11.57 -> 12 ; net 72.  B: 8 ; net 73
assert.deepEqual([A.courseHandicap, A.net, B.courseHandicap, B.net], [12, 72, 8, 73]);
assert.deepEqual(g.challengeResult(A, B), { winnerId: 1, margin: 1 });
assert.deepEqual(g.challengeResult({ playerId: 1, net: 70 }, { playerId: 2, net: 70 }), { winnerId: null, margin: 0 });

// Hiding
const ch = { id: 1, fromId: 1, toId: 2, created: '2026-12-01', playBy: '2026-12-08', note: '', revealedAt: null };
const e1 = { playerId: 1, submittedAt: 'x', roundId: 9, index10: 110, net: 72, courseHandicap: 12, round: { score: 84 } };
const open = g.publicChallenge(ch, [e1], '2026-12-05');
assert.equal(open.status, 'open');
assert.deepEqual(Object.keys(open.entries[0]).sort(), ['playerId', 'submittedAt']);
assert.ok(!JSON.stringify(open).includes('84'));
// day after play_by still open (grace), 2 days after expired and shown
assert.equal(g.publicChallenge(ch, [e1], '2026-12-09').status, 'open');
const exp = g.publicChallenge(ch, [e1], '2026-12-10');
assert.equal(exp.status, 'expired');
assert.equal(exp.entries[0].round.score, 84);
const rev = g.publicChallenge({ ...ch, revealedAt: 'now' }, [e1, { ...e1, playerId: 2, net: 75 }], '2026-12-05');
assert.equal(rev.status, 'revealed');
assert.equal(rev.winnerId, 1); assert.equal(rev.margin, 3);

assert.equal(g.fmtIndex(-15), '+1.5'); assert.equal(g.fmtIndex(124), '12.4'); assert.equal(g.fmtIndex(null), '–');
assert.match(g.roundProblem({ par: 72, rating10: 714, slope: 200, score: 88 }), /Slope/);

// CSV
const csv = 'Date,Course,Tees,Par,Course Rating,Slope,Gross\r\n5/31/26,"Pine, Valley",Blue,72,71.4,128,88\n2026-06-02,Other,,70,69.0,115,90\n';
const p = parseCsv(csv);
assert.deepEqual(p.errors, []);
assert.equal(p.rows.length, 2);
assert.deepEqual(p.rows[0], { date: '2026-05-31', course: 'Pine, Valley', tee: 'Blue', par: '72', rating: '71.4', slope: '128', score: '88', note: '' });
assert.match(parseCsv('date,course\n1,2').errors[0], /Missing columns: par, rating, slope, score/);
assert.equal(toIsoDate('1/2/2026'), '2026-01-02');
console.log('all golf tests passed');

// Course matching for autofill
assert.equal(g.courseKey('Rivercut Golf Course (Rivercut)'), g.courseKey('Rivercut'));
assert.equal(g.courseKey('RIVERCUT G.C.'), g.courseKey('Rivercut Golf Club'));
assert.equal(g.courseKey('The Links at Spanish Bay'), 'at spanish bay');
assert.notEqual(g.courseKey('Torrey Pines South'), g.courseKey('Torrey Pines North'));
assert.equal(g.courseKey('Golf Club'), 'golf club'); // all filler: falls back to the plain name
assert.equal(g.teeKey('White Tees'), g.teeKey('white'));
console.log('course matching tests passed');

// Hole by hole (Mason's Rivercut card: 40 + 44 = 84, pars 36 + 36 = 72)
const S = [3, 3, 5, 5, 5, 4, 4, 5, 6, 6, 5, 5, 4, 4, 4, 5, 4, 7];
const P = [4, 3, 4, 4, 5, 3, 5, 4, 4, 5, 4, 4, 4, 4, 3, 4, 3, 5];
assert.deepEqual(g.cleanHoles(S, P, 84, 72), { holes: { s: S, p: P } });
assert.deepEqual(g.cleanHoles(S.join(','), '', 84, 72), { holes: { s: S, p: null } });
assert.deepEqual(g.cleanHoles([], [], 84, 72), { holes: null });
assert.deepEqual(g.cleanHoles(Array(18).fill(''), Array(18).fill(''), 84, 72), { holes: null });
assert.match(g.cleanHoles(S, P, 85, 72).error, /add up to 84, but the total is 85/);
assert.match(g.cleanHoles(S, P, 84, 71).error, /pars add up to 72, but par is 71/);
assert.match(g.cleanHoles(S.slice(0, 9), '', 40, 72).error, /all 18/);
assert.equal(g.holeMark(3, 4), 'birdie'); assert.equal(g.holeMark(3, 5), 'eagle'); assert.equal(g.holeMark(4, 4), 'par');
assert.equal(g.holeMark(5, 4), 'bogey'); assert.equal(g.holeMark(7, 5), 'double'); assert.equal(g.holeMark(4, null), '');
console.log('hole-by-hole tests passed');

// Course library from rounds: earliest entry wins, hole pars come from any round on those tees that has them.
{
  const { courseTeesFromRounds } = await import('../worker/src/golf.js');
  const P = [4,3,4,4,5,3,5,4,4,5,4,4,4,4,3,4,3,5];
  const rounds = [
    { id: 3, date: '2026-10-20', course: 'Rivercut', tee: 'White', par: 72, rating10: 705, slope: 121, holes: { s: [], p: P } },
    { id: 1, date: '2026-10-01', course: 'Rivercut Golf Course (Rivercut)', tee: 'white tees', par: 72, rating10: 701, slope: 120, holes: null },
    { id: 2, date: '2026-10-10', course: 'Rivercut', tee: 'Blue', par: 72, rating10: 720, slope: 130, holes: null },
  ];
  const lib = courseTeesFromRounds(rounds);
  assert.equal(lib.length, 2);
  const white = lib.find((x) => /white/i.test(x.tee));
  assert.deepEqual([white.course, white.rating10, white.slope], ['Rivercut Golf Course (Rivercut)', 701, 120]); // first entry wins
  assert.deepEqual(white.pars, P);                                                                              // pars added from a later round
  assert.equal(lib.find((x) => x.tee === 'Blue').pars, null);
  console.log('course library tests passed');
}
