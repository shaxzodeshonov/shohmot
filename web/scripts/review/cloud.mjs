// Lichess's cloud evaluations: positions that have already been searched very
// deeply (often depth 40–60) on Lichess. Where one exists it is far better
// than a few seconds of browser Stockfish, so we use it instead. They mostly
// cover the opening, so we stop asking once a few positions in a row miss.
// Lichess asks for one request at a time, and a 429 means back off.
import { Chess } from 'chess.js';

const CLOUD_URL = 'https://lichess.org/api/cloud-eval';

// Lichess writes castling as the king taking its own rook (e1h1, e8a8). Ours
// is the king's two-square move (e1g1, e8c8), which is what chess.js plays.
export function standardUci(fen, moves) {
  const chess = new Chess(fen);
  const out = [];
  for (let uci of moves) {
    const from = uci.slice(0, 2), to = uci.slice(2, 4);
    const piece = chess.get(from), target = chess.get(to);
    if (piece && piece.type === 'k' && target && target.type === 'r' && target.color === piece.color) {
      uci = `${from}${to[0] > from[0] ? 'g' : 'c'}${from[1]}`;
    }
    try { chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { out.push(uci); break; }
    out.push(uci);
  }
  return out;
}

// Cloud scores are from White's side; ours are from the side to move, like UCI.
export function cloudLines(data, fen) {
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
  return (data.pvs || []).map((pv) => ({
    depth: data.depth,
    score: pv.mate != null ? { mate: pv.mate * sign } : { cp: pv.cp * sign },
    pv: standardUci(fen, String(pv.moves || '').split(' ').filter(Boolean).slice(0, 10)),
    cloud: true,
  }));
}

// fens: positions in game order. onResult(index, lines) for every hit.
// skip(index): a position that needs no asking (Stockfish, working from the
// end of the game, has already done it); it counts as neither hit nor miss.
export async function cloudEvals(fens, { multiPv = 2, minDepth = 20, maxMisses = 3, shouldStop = () => false, skip = () => false, onResult }) {
  let misses = 0;
  for (let i = 0; i < fens.length && misses < maxMisses && !shouldStop(); i++) {
    if (skip(i)) continue;
    let res;
    try {
      res = await fetch(`${CLOUD_URL}?${new URLSearchParams({ fen: fens[i], multiPv: String(multiPv) })}`);
    } catch {
      return; // offline or blocked: local Stockfish does it all
    }
    if (res.status === 429) return;
    const data = res.ok ? await res.json().catch(() => null) : null;
    const lines = data ? cloudLines(data, fens[i]) : [];
    if (!data || data.depth < minDepth || !lines.length) { misses++; continue; }
    misses = 0;
    onResult(i, lines);
  }
}
