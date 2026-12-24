// A tiny board model for the reel renderer: enough to replay UCI moves
// (castling, en passant and promotion included) without loading chess.js.
// It does not check legality; the moves come from real games or the engine.

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FILES = 'abcdefgh';

export function parseFen(fen = START_FEN) {
  const [placement, turn = 'w'] = fen.trim().split(/\s+/);
  const rows = placement.split('/');
  if (rows.length !== 8) throw new Error(`Bad FEN: ${fen}`);
  const squares = {};
  rows.forEach((row, i) => {
    const rank = 8 - i;
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { file += Number(ch); continue; }
      if (!/[prnbqkPRNBQK]/.test(ch) || file > 7) throw new Error(`Bad FEN: ${fen}`);
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      squares[FILES[file] + rank] = color + ch.toUpperCase();
      file += 1;
    }
    if (file !== 8) throw new Error(`Bad FEN: ${fen}`);
  });
  return { squares, turn: turn === 'b' ? 'b' : 'w' };
}

export function isUci(move) {
  return typeof move === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move);
}

// Returns { position, from, to, piece, captured, rookMove } and leaves the input untouched.
export function applyUci(position, uci) {
  if (!isUci(uci)) throw new Error(`Not a UCI move: ${uci}`);
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promo = uci[4];
  const squares = { ...position.squares };
  const piece = squares[from];
  if (!piece) throw new Error(`No piece on ${from} for ${uci}`);
  let captured = squares[to] || null;
  let rookMove = null;

  const df = FILES.indexOf(to[0]) - FILES.indexOf(from[0]);
  if (piece[1] === 'K' && Math.abs(df) === 2) {
    const rank = from[1];
    rookMove = df > 0 ? { from: 'h' + rank, to: 'f' + rank } : { from: 'a' + rank, to: 'd' + rank };
    squares[rookMove.to] = squares[rookMove.from];
    delete squares[rookMove.from];
  }
  if (piece[1] === 'P' && df !== 0 && !captured) {
    const epSquare = to[0] + from[1];
    captured = squares[epSquare] || null;
    delete squares[epSquare];
  }
  delete squares[from];
  squares[to] = promo ? piece[0] + promo.toUpperCase() : piece;
  return {
    position: { squares, turn: position.turn === 'w' ? 'b' : 'w' },
    from, to, piece, captured, rookMove,
  };
}

export function replay(fen, moves = []) {
  let position = parseFen(fen);
  for (const m of moves) position = applyUci(position, m).position;
  return position;
}

// Square name -> { col, row } on screen, with white at the bottom unless flipped.
export function squareXY(square, flipped = false) {
  const file = FILES.indexOf(square[0]);
  const rank = Number(square[1]);
  return flipped ? { col: 7 - file, row: rank - 1 } : { col: file, row: 8 - rank };
}
