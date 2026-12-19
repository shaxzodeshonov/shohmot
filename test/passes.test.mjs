// The two-pass search (passes.mjs) with a stand-in engine pool, and the
// helpers it rests on (label.mjs): forced moves, where a second line is
// needed, and when a move counts as Best.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFromSan, labelGame, scoreBefore, fillForced, needSecond } from '../web/scripts/review/label.mjs';
import { searchGame } from '../web/scripts/review/passes.mjs';
import { cloudEvals } from '../web/scripts/review/cloud.mjs';

const line = (cp, uci, depth = 18) => [{ depth, score: { cp }, pv: [uci] }, { depth, score: { cp: cp - 30 }, pv: ['a2a3'] }];

test('scoreBefore flips the sign and adds a move to mates', () => {
  assert.deepEqual(scoreBefore({ cp: 40 }), { cp: -40 });
  assert.deepEqual(scoreBefore({ mate: 0 }), { mate: 1 });   // checkmated after: mate in 1 before
  assert.deepEqual(scoreBefore({ mate: -2 }), { mate: 3 });  // mated in 2 after: mate in 3 before
  assert.deepEqual(scoreBefore({ mate: 3 }), { mate: -3 });  // they mate in 3 after: mated in 3 before
});

test('fillForced scores a one-move position from the next one, runs included', () => {
  // After 1.e4 f5 2.Qh5+, g6 is Black's only move.
  const game = buildFromSan('e4 f5 Qh5+ g6');
  assert.equal(game.legal[3], 1);
  const results = new Array(game.fens.length);
  results[4] = line(250, 'h5g6');
  assert.equal(fillForced(game, results), 1);
  assert.deepEqual(results[3][0].score, { cp: -250 });
  assert.deepEqual(results[3][0].pv, ['g7g6', 'h5g6']);
  assert.ok(results[3][0].forced);
  // A new answer for the position after it carries through on the next call.
  results[4] = line(400, 'h5g6', 22);
  fillForced(game, results);
  assert.deepEqual(results[3][0].score, { cp: -400 });
  assert.equal(results[3][0].depth, 22);
});

test('needSecond: only where the engine\'s choice was played and the game wasn\'t lost', () => {
  const game = buildFromSan('e4 e5 Nf3 Nc6');
  const results = [
    [{ depth: 12, score: { cp: 30 }, pv: ['e2e4'] }],          // played the top move: yes
    [{ depth: 12, score: { cp: -30 }, pv: ['c7c5'] }],         // played something else: no
    [{ depth: 12, score: { cp: -900 }, pv: ['g1f3'] }],        // top move, but lost anyway: no
    [{ depth: 12, score: { cp: -20 }, pv: ['b8c6'] }, { depth: 12, score: { cp: -40 }, pv: ['g8f6'] }], // has two lines: no
    [{ depth: 12, score: { cp: 20 }, pv: ['f1b5'] }],
  ];
  const want = needSecond(game, results);
  assert.deepEqual(want.map((x) => x.i), [0]);
  assert.equal(want[0].searchmoves.length, 19);
  assert.ok(!want[0].searchmoves.includes('e2e4'));
  game.bookPlies = 1;
  assert.deepEqual(needSecond(game, results), []);
});

test('a move the engine scores level with its choice is Best, not the only good move', () => {
  const game = buildFromSan('d4 d5');
  // White's top choice is e4 at +0.30; d4 leads to the same +0.30.
  const results = [
    [{ depth: 18, score: { cp: 30 }, pv: ['e2e4'] }, { depth: 18, score: { cp: -200 }, pv: ['f2f3'] }],
    [{ depth: 18, score: { cp: -30 }, pv: ['d7d5'] }],
    [{ depth: 18, score: { cp: 30 }, pv: ['c2c4'] }],
  ];
  assert.equal(labelGame(game, results).labels[0], 'best');
});

// A stand-in for EnginePool: answers every position at once, from a table.
// score(job, depth) gives two lines; it keeps as many as asked for, and a
// search over some moves only (searchmoves) gets the second.
class FakePool {
  constructor(score) { this.score = score; this.calls = []; this.stopped = false; }
  async run(jobs, { depth, multiPv = 2, onResult, skip = () => false }) {
    const seen = [];
    for (let k = jobs.length - 1; k >= 0; k--) {
      if (skip(k)) continue;
      seen.push(jobs[k].i);
      const lines = this.score(jobs[k], depth);
      onResult(k, jobs[k].searchmoves ? lines.slice(1, 2) : lines.slice(0, multiPv));
    }
    this.calls.push({ depth, multiPv, seen, searchmoves: jobs.some((j) => j.searchmoves) });
  }
}

test('searchGame: one line everywhere, forced moves free, second lines where they count', async () => {
  const game = buildFromSan('e4 f5 Qh5+ g6 Qxg6+ hxg6');
  const results = new Array(game.fens.length);
  // Level, until White throws the queen away with 3.Qxg6+ (ply 4): after the
  // forced hxg6, White (to move at position 6) is a queen down.
  const pool = new FakePool(({ i }, depth) => [
    { depth, score: { cp: i === 6 ? -900 : (i % 2 ? -50 : 50) }, pv: [i === 4 ? 'b1c3' : game.moves[i] ? game.moves[i].uci : 'a7a6'] },
    { depth, score: { cp: (i % 2 ? -50 : 50) - 10 }, pv: ['a2a3'] },
  ]);
  await searchGame(game, results, pool, { search: { depth: 12 } });
  assert.ok(results.every(Boolean));
  // Pass 1 asks for one line, and never searches g6 or hxg6 (plies 3 and 5,
  // one legal move each): they're filled from the position after them.
  assert.equal(pool.calls[0].multiPv, 1);
  assert.ok(!pool.calls[0].seen.includes(3) && !pool.calls[0].seen.includes(5));
  assert.ok(results[3][0].forced && results[5][0].forced);
  // Pass 2 gets the second line where the engine's choice was played
  // (1.e4, 1...f5, 2.Qh5+), by searching the other moves.
  assert.equal(pool.calls.length, 2);
  assert.ok(pool.calls[1].searchmoves);
  assert.deepEqual(pool.calls[1].seen.sort(), [0, 1, 2]);
  assert.equal(results[0].length, 2);
  assert.equal(results[0][1].pv[0], 'a2a3');
  assert.equal(results[4].length, 1);
  assert.equal(labelGame(game, results).labels[4], 'blunder');
});

test('searchGame: if the other moves beat the "best" one, they become the best', async () => {
  const game = buildFromSan('e4');
  const results = new Array(game.fens.length);
  const pool = new FakePool(({ i }, depth) => (i === 0
    ? [{ depth, score: { cp: 20 }, pv: ['e2e4'] }, { depth, score: { cp: 45 }, pv: ['d2d4'] }]
    : [{ depth, score: { cp: -20 }, pv: ['e7e5'] }, { depth, score: { cp: -30 }, pv: ['c7c5'] }]));
  await searchGame(game, results, pool, { search: { depth: 12 } });
  assert.deepEqual(results[0].map((l) => l.pv[0]), ['d2d4', 'e2e4']);
});

test('searchGame skips what the cloud fills meanwhile, and waits for it', async () => {
  const game = buildFromSan('e4 e5 Nf3 Nc6');
  const results = new Array(game.fens.length);
  let release;
  const cloud = new Promise((r) => { release = r; });
  results[0] = [{ depth: 40, score: { cp: 20 }, pv: ['e2e4'], cloud: true }];
  const pool = new FakePool(({ i }, depth) => line(i % 2 ? -20 : 20, game.moves[i] ? game.moves[i].uci : 'f1b5', depth));
  let finished = false;
  const p = searchGame(game, results, pool, { search: { depth: 12 }, cloud }).then(() => { finished = true; });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(!finished, 'waits for the cloud');
  release();
  await p;
  assert.ok(!pool.calls[0].seen.includes(0));
  assert.equal(results[0][0].depth, 40);
});

test('cloudEvals asks nothing for skipped positions, and they are not misses', async () => {
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const fen = new URL(url).searchParams.get('fen');
    asked.push(fen);
    return { ok: false, status: 404, json: async () => null };
  };
  try {
    await cloudEvals(['a', 'b', 'c', 'd', 'e', 'f'], { skip: (i) => i === 1 || i === 2, maxMisses: 3, onResult() {} });
  } finally { globalThis.fetch = real; }
  assert.deepEqual(asked, ['a', 'd', 'e']);
});
