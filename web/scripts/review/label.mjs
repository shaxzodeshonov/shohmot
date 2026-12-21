// Labels every move of a game (Brilliant … Blunder) from Stockfish's lines,
// and says in a few words what went wrong with a bad move. The full review
// (review.mjs) and the quick mistake check on the counter (training/analyze.mjs)
// both use this, so they always agree. Pure apart from chess.js, so Node can
// test it.
import { Chess } from 'chess.js';
import { winPercent, classify, BAD, epK } from './analysis.mjs';
import { sacrificeOf, VALUE } from './sacrifice.mjs';

function balance(chess, color) {
  let s = 0;
  for (const row of chess.board()) for (const sq of row) if (sq && sq.type !== 'k') s += (sq.color === color ? 1 : -1) * VALUE[sq.type];
  return s;
}

// Plays a UCI move. Castling written as the king taking its own rook (e1h1, as
// Lichess's cloud evaluations and older saved reviews have it) is played as castling.
export function playUci(chess, uci) {
  let from = uci.slice(0, 2), to = uci.slice(2, 4);
  const piece = chess.get(from), target = chess.get(to);
  if (piece && piece.type === 'k' && target && target.type === 'r' && target.color === piece.color) to = `${to[0] > from[0] ? 'g' : 'c'}${from[1]}`;
  try {
    return chess.move({ from, to, promotion: uci[4] });
  } catch {
    return null;
  }
}

// Material the mover is down after a move once the captures in the engine's
// best reply settle (positive = down).
export function materialDrop(fenBefore, fenAfter, afterLines, mover) {
  const before = balance(new Chess(fenBefore), mover);
  const chess = new Chess(fenAfter);
  const line = afterLines && afterLines[0] ? afterLines[0].pv : [];
  for (const uci of line.slice(0, 8)) {
    const probe = new Chess(chess.fen());
    const m = playUci(probe, uci);
    if (!m || (!m.captured && !m.promotion)) break;
    playUci(chess, uci);
  }
  return before - balance(chess, mover);
}

export function sanLine(fen, pv, max = 6) {
  const chess = new Chess(fen);
  const out = [];
  for (const uci of pv.slice(0, max)) {
    const m = playUci(chess, uci);
    if (!m) break;
    out.push(m.san);
  }
  return out;
}

// White's win chance at position i (null until analysed). k: see ACCURACY.
export function whiteWin(fens, results, i, k) {
  const r = results[i];
  if (!r || !r[0]) return null;
  const w = winPercent(r[0].score, k);
  return fens[i].split(' ')[1] === 'w' ? w : 100 - w;
}

// game: { fens, moves: [{ san, uci, from, to, color, captured }], legal, bookPlies, headers }
// results: Stockfish's lines for every position (results[i] is before move i).
// -> { wins, labels, info: [{ before, after, best, drop, isBest }] }
export function labelGame(game, results) {
  const n = game.moves.length;
  const wins = game.fens.map((_, i) => whiteWin(game.fens, results, i));
  const labels = [];
  const info = [];
  const headers = game.headers || {};
  const platform = game.platform || (/chess\.com/i.test(headers.Site || '') ? 'chesscom' : 'lichess');
  const elo = (c) => Number(c === 'w' ? headers.WhiteElo : headers.BlackElo) || null;
  for (let i = 0; i < n; i++) {
    const m = game.moves[i];
    const white = m.color === 'w';
    const lines = results[i];
    // Expected points on the mover's own curve (their rating, else their
    // opponent's: players are usually matched), as Chess.com does.
    const k = epK(elo(m.color) || elo(white ? 'b' : 'w'), platform);
    const next = results[i + 1] && results[i + 1][0];
    const before = winPercent(lines[0].score, k);
    const after = next ? 100 - winPercent(next.score, k) : null;
    const best = lines[0].pv[0];
    // Best: the engine's choice, or a move it scores within 1% of it (seen
    // from the position after the move, so it works with one line or two).
    const top = best === m.uci;
    const isBest = top || (after != null && after >= before - 1);
    // The best other choice: the engine's second line when the move played
    // was its first, else its first (so a tie for best is never "the only
    // good move").
    const second = top ? (lines[1] ? winPercent(lines[1].score, k) : null) : before;
    const prev = game.moves[i - 1];
    const drop = materialDrop(game.fens[i], game.fens[i + 1], results[i + 1], m.color);
    // A sacrifice: a piece the opponent can win right now (even if taking it
    // loses, which the engine's line wouldn't show), or a piece the engine's
    // line wins once the captures settle.
    const sac = sacrificeOf(game.fens[i], m.uci);
    const rating = elo(m.color);
    labels.push(classify({
      before, after, second, isBest, rating,
      legal: game.legal[i],
      book: i < (game.bookPlies || 0),
      sacrifice: (sac && sac.net >= 2 && !!sac.piece) || drop >= 3,
      recapture: !!(prev && prev.captured && m.captured && prev.to === m.to),
      oppLabel: labels[i - 1] || null,
    }));
    info.push({ before, after, best, drop, isBest });
  }
  return { wins, labels, info };
}

// The score of a position from the score of the position one move later
// (scores are for the side to move, so the sign flips and a mate gets a move
// longer). { mate: 0 } is "checkmated"; being mated is a negative mate.
export function scoreBefore(s) {
  if (s.mate == null) return { cp: -s.cp };
  return s.mate > 0 ? { mate: -s.mate } : { mate: -s.mate + 1 };
}

// Positions with one legal move need no search: their score is the next
// position's, seen from the other side, and the line is that move then the
// next position's line. Fills every such position whose next one is known,
// last first (so runs of forced moves fill too). Lines it made carry
// forced: true and are made again on the next call, so they follow any
// change to the position after them. Returns how many it filled.
export function fillForced(game, results) {
  let n = 0;
  for (let i = game.moves.length - 1; i >= 0; i--) {
    if (game.legal[i] !== 1 || (results[i] && !results[i][0]?.forced)) continue;
    const next = results[i + 1] && results[i + 1][0];
    if (!next) continue;
    results[i] = [{ depth: next.depth, score: scoreBefore(next.score), pv: [game.moves[i].uci, ...(next.pv || [])].slice(0, 10), forced: true, ...(next.cloud ? { cloud: true } : {}) }];
    n++;
  }
  return n;
}

// Where the engine's second choice matters. It only changes a label when the
// move played was the engine's first choice: Great (the only good move) and
// Brilliant both compare it with the next best. So a search for one line per
// position is enough everywhere else, and these positions get one more
// search, over every move but the best, for the second line. Not when the
// mover was already lost (neither label can apply), nor for book moves, one
// legal move, or positions that already have two lines.
// -> [{ i, searchmoves }] in game order.
export function needSecond(game, results) {
  const out = [];
  for (let i = (game.bookPlies || 0); i < game.moves.length; i++) {
    const r = results[i];
    if (game.legal[i] < 2 || !r || !r[0] || r[1] || r[0].forced || !r[0].pv.length) continue;
    const m = game.moves[i];
    if (r[0].pv[0] !== m.uci || winPercent(r[0].score) <= 15) continue;
    const chess = new Chess(game.fens[i]);
    const searchmoves = chess.moves({ verbose: true }).map((x) => x.from + x.to + (x.promotion || '')).filter((u) => u !== m.uci);
    out.push({ i, searchmoves });
  }
  return out;
}

export function lossText(d) {
  if (d >= 8) return 'the queen';
  if (d >= 5) return 'a rook';
  if (d >= 3) return 'a piece';
  if (d >= 2) return 'two pawns';
  return 'a pawn';
}

// The kinds of mistake, for "what to work on".
export const KINDS = {
  mate: 'Allowed a mate',
  missedMate: 'Missed a mate',
  hung: 'Left a piece hanging',
  material: 'Lost material',
  missed: 'Missed a chance',
  position: 'Let the position slip',
};

// What went wrong with bad move i: { kind, why, bestSan, line }.
export function explain(game, results, label, i) {
  const m = game.moves[i];
  const lines = results[i];
  const afterLines = results[i + 1];
  const afterScore = afterLines && afterLines[0] ? afterLines[0].score : null;
  const bestScore = lines[0].score;
  const line = sanLine(game.fens[i], lines[0].pv);
  const drop = materialDrop(game.fens[i], game.fens[i + 1], afterLines, m.color);
  const sac = sacrificeOf(game.fens[i], m.uci);
  let kind;
  const why = [];
  if (afterScore && afterScore.mate > 0) { kind = 'mate'; why.push(`It allows mate in ${afterScore.mate}.`); }
  else if (bestScore.mate > 0) { kind = 'missedMate'; why.push(`There was mate in ${bestScore.mate}.`); }
  else if (sac && sac.net >= 2 && sac.piece && drop >= 2) { kind = 'hung'; why.push(`It leaves ${lossText(sac.net)} to be taken.`); }
  else if (drop >= 1) { kind = 'material'; why.push(`It loses ${lossText(drop)}.`); }
  else if (label === 'miss') { kind = 'missed'; why.push('Your opponent had just slipped, and this lets them off the hook.'); }
  else { kind = 'position'; why.push('The position gets a lot harder to hold.'); }
  if (label === 'miss' && kind !== 'missed') why.push('Your opponent had just slipped.');
  return { kind, why: why.join(' '), bestSan: line[0] || lines[0].pv[0], line: line.slice(1).join(' ') };
}

// Replays a game given as SAN moves (and an optional start FEN) into the
// shape labelGame wants. null if the moves don't play.
export function buildFromSan(moves, fen) {
  let chess;
  try { chess = new Chess(fen || undefined); } catch { return null; }
  const fens = [chess.fen()];
  const legal = [];
  const pieces = [];
  const out = [];
  const count = () => { let k = 0; for (const row of chess.board()) for (const sq of row) if (sq && 'nbrq'.includes(sq.type)) k++; return k; };
  pieces.push(count());
  for (const san of String(moves || '').split(' ').filter(Boolean)) {
    legal.push(chess.moves().length);
    let m;
    try { m = chess.move(san); } catch { return null; }
    if (!m) return null;
    out.push({ san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to, color: m.color, captured: m.captured || null, piece: m.piece });
    fens.push(chess.fen());
    pieces.push(count());
  }
  let end = null;
  if (chess.isCheckmate()) end = [{ score: { mate: 0 }, pv: [] }];
  else if (chess.isStalemate() || chess.isInsufficientMaterial()) end = [{ score: { cp: 0 }, pv: [] }];
  return { fens, moves: out, legal, pieces, end };
}

export { BAD };
