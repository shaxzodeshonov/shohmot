// Searches every position of a game, for the full review (review.mjs) and
// the quick mistake check (training/analyze.mjs), in two passes:
//
//   1. every position for the engine's best line only, last stretch of the
//      game first (see engine.mjs). Asking Stockfish for two lines at once
//      (MultiPV 2) takes over twice as long, and the second line only matters
//      in a few places. Positions with one legal move aren't searched at all:
//      their score comes from the position after them (fillForced).
//   2. the second line where it matters: where the move played was the
//      engine's choice (Great and Brilliant compare it with the next best),
//      a search over every other move (needSecond).
//
// On 550 positions from six games, against a depth-22 search of each, this at
// depth 16 labelled moves as well as two lines at depth 18 did, in a third of
// the time.
import { fillForced, needSecond } from './label.mjs';

const trim = (lines, keep) => lines.map((l) => ({ depth: l.depth, score: l.score, pv: l.pv.slice(0, keep) }));
const better = (a, b) => {
  const v = (s) => (s.mate != null ? (s.mate > 0 ? 1e5 - s.mate : -1e5 - s.mate) : s.cp);
  return v(a) > v(b);
};

// game: { fens, moves, legal, bookPlies?, ... } (see label.mjs). results:
// lines per position, filled in place; anything already there (the end of
// the game, book moves, Lichess cloud lines) is kept.
// search: { depth, movetime } per position. cloud: a promise for Lichess
// cloud lookups running meanwhile; pass 2 waits for it, so it doesn't search
// what the cloud has. onPosition(done, total) as positions come in;
// onSecond(done, total) during pass 2. keep: moves of each line to keep.
export async function searchGame(game, results, pool, {
  search, keep = 10, cloud = null, onPosition = () => {}, onSecond = () => {}, onDownload,
}) {
  const n = game.moves.length;
  const forced = (i) => i < n && game.legal[i] === 1;
  const jobs = [];
  game.fens.forEach((fen, i) => { if (!results[i] && !forced(i)) jobs.push({ fen, i }); });
  const count = () => results.filter(Boolean).length;
  await pool.run(jobs, {
    ...search, multiPv: 1, onDownload,
    skip: (k) => !!results[jobs[k].i],
    onResult(k, lines) {
      const i = jobs[k].i;
      if (!results[i]) results[i] = trim(lines, keep);
      fillForced(game, results);
      onPosition(count(), game.fens.length);
    },
  });
  if (cloud) await cloud;
  if (pool.stopped) return;
  fillForced(game, results);

  const seconds = needSecond(game, results).map(({ i, searchmoves }) => ({ fen: game.fens[i], i, searchmoves }));
  let done = 0;
  if (seconds.length) onSecond(0, seconds.length);
  await pool.run(seconds, {
    ...search, multiPv: 1,
    onResult(k, lines) {
      const r = results[seconds[k].i];
      if (lines[0] && r && r[0] && !r[1]) {
        const second = trim(lines, keep)[0];
        // Now and then the other moves score higher than the "best" did: the
        // first search was unsure, so the higher one is the better answer.
        r.splice(0, 1, ...(better(second.score, r[0].score) ? [second, r[0]] : [r[0], second]));
      }
      onSecond(++done, seconds.length);
    },
  });
  if (!pool.stopped) fillForced(game, results);
}
