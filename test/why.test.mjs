// Why a bad move was bad (why.mjs): the motif, the words, and what the
// board shows, on small real positions with hand-made engine lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFromSan } from '../web/scripts/review/label.mjs';
import { whyBad, playLine } from '../web/scripts/review/why.mjs';

const L = (cp, pv, mate) => [{ depth: 18, score: mate != null ? { mate } : { cp }, pv }];

test('playLine plays UCI moves with SAN and positions', () => {
  const line = playLine('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['e2e4', 'e7e5', 'zz'], 6);
  assert.deepEqual(line.map((x) => x.san), ['e4', 'e5']);
  assert.ok(line[1].fen.includes(' w '));
});

test('walking into mate: their mating move, the king ringed', () => {
  const game = buildFromSan('e4 e5 Qh5 Nc6 Bc4 Nf6');
  const results = [];
  results[5] = L(-20, ['g7g6']);
  results[6] = L(null, ['h5f7'], 1);
  const w = whyBad(game, results, 5, 'blunder', { mine: true });
  assert.equal(w.motif, 'mate');
  assert.equal(w.text, 'After Nf6, your opponent has Qxf7#: checkmate.');
  assert.deepEqual(w.arrow, { from: 'h5', to: 'f7' });
  assert.equal(w.target, 'e8');
  assert.equal(w.show, 'reply');
  assert.deepEqual(w.line.map((x) => x.san), ['Qxf7#']);
});

test('a piece left hanging: who takes it and where', () => {
  const game = buildFromSan('e4 e5 Ba6');
  const results = [];
  results[2] = L(30, ['g1f3']);
  results[3] = L(300, ['b7a6', 'g1f3']);
  const w = whyBad(game, results, 2, 'blunder', { mine: true });
  assert.equal(w.motif, 'hanging');
  assert.equal(w.target, 'a6');
  assert.match(w.text, /Your bishop on a6 has no protection there\. Your opponent just takes it with bxa6\./);
  // And from the other side of the board.
  assert.match(whyBad(game, results, 2, 'blunder', { mine: false }).text, /^Their bishop on a6/);
});

test('a knight fork: the quiet move that wins the rook two moves later', () => {
  const game = buildFromSan('h3', '6k1/8/8/8/3n4/8/7P/R3K3 w Q - 0 1');
  const results = [];
  results[0] = L(0, ['a1a4']);
  results[1] = L(500, ['d4c2', 'e1d2', 'c2a1']);
  const w = whyBad(game, results, 0, 'blunder', { mine: true });
  assert.equal(w.motif, 'fork');
  assert.equal(w.target, 'a1');
  assert.match(w.text, /^Nc2\+ attacks your (king and rook|rook and king) at once\. A fork/);
  assert.match(w.text, /you lose a rook\.$/);
});

test('a missed mate shows the mating line from before the move', () => {
  const game = buildFromSan('e4 e5 Qh5 Nc6 Bc4 Nf6 d3');
  const results = [];
  results[6] = L(null, ['h5f7'], 1);
  results[7] = L(-30, ['d7d6']);
  const w = whyBad(game, results, 6, 'miss', { mine: true });
  assert.equal(w.motif, 'missedMate');
  assert.equal(w.show, 'best');
  assert.equal(w.fen, game.fens[6]);
  assert.equal(w.text, 'You had mate in 1: Qxf7#, checkmate.');
});

test('a missed capture names the piece and square', () => {
  const game = buildFromSan('e4 e5 Nf3 Qg5 d3');
  const results = [];
  results[4] = L(600, ['f3g5', 'f8e7']);
  results[5] = L(-500, ['g5g6']);
  const w = whyBad(game, results, 4, 'blunder', { mine: true });
  assert.equal(w.motif, 'missedWin');
  assert.equal(w.text, 'You could have taken the queen on g5 with Nxg5.');
  assert.equal(w.target, 'g5');
});

test('narration: one line per move, trades are trades, and what it cost', async () => {
  const { narrate } = await import('../web/scripts/review/why.mjs');
  const game = buildFromSan('e4 f5 Qh5+ g6 Qxg6+');
  const results = [];
  results[4] = [{ depth: 18, score: { cp: 50 }, pv: ['h5h4', 'e7e5', 'h4d8', 'e8d8'] }];
  results[5] = [{ depth: 18, score: { cp: 800 }, pv: ['h7g6', 'b1c3'] }];
  const w = whyBad(game, results, 4, 'blunder', { mine: true });
  const n = narrate(w, { mine: true, mover: 'w', drop: w.drop });
  assert.deepEqual(n.steps, ['They take your queen.', 'Nc3 is the best you can do.']);
  assert.equal(n.outro, 'That’s the queen gone.');
  // The better line: the queen trade on d8 isn't "winning the queen".
  const better = { show: 'best', line: playLine(game.fens[4], results[4][0].pv), motif: 'best' };
  const b = narrate(better, { mine: true, mover: 'w' });
  assert.deepEqual(b.steps, ['Qh4. This is the move.', 'e5, the best defence.', 'Qxd8+, a trade.', 'Kxd8, the best defence.']);
  assert.equal(b.outro, 'That’s what you missed.');
});
