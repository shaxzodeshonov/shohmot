// Why a move was bad, in concrete terms, and what to show on the board.
// label.mjs explain() names the kind of mistake; this finds the actual
// punishment: the opponent's reply, the piece it hits, the motif (mate, a
// piece left hanging, a fork, a losing trade) or, for a chance you missed,
// the move that would have won. The review draws it (a red arrow for their
// reply, a ring on what it hits) and can play the line out on the board.
// Pure apart from chess.js, so Node can test it (test/why.test.mjs).
import { Chess } from 'chess.js';
import { playUci, materialDrop, lossText } from './label.mjs';
import { VALUE } from './sacrifice.mjs';

const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

// A line of UCI moves played out from fen: [{ uci, san, from, to, captured, color, fen }].
export function playLine(fen, pv, max = 6) {
  const chess = new Chess(fen);
  const out = [];
  for (const uci of (pv || []).slice(0, max)) {
    const m = playUci(chess, uci);
    if (!m) break;
    out.push({ uci: m.from + m.to + (m.promotion || ''), san: m.san, from: m.from, to: m.to, captured: m.captured || null, color: m.color, piece: m.piece, fen: chess.fen() });
  }
  return out;
}

// The mover's material balance (pawns) after the first k moves of a line.
function balanceAfter(fen, line, k, color) {
  const chess = new Chess(k ? line[k - 1].fen : fen);
  let s = 0;
  for (const row of chess.board()) for (const sq of row) if (sq && sq.type !== 'k') s += (sq.color === color ? 1 : -1) * VALUE[sq.type];
  return s;
}

// Material the mover loses along the opponent's reply: once the captures right
// after the move settle (materialDrop), or a few moves into the line (a fork
// or a threat is a quiet move that wins something two moves later), measured
// after the opponent's move.
function lossOn(game, results, i, reply, mover) {
  const now = materialDrop(game.fens[i], game.fens[i + 1], results[i + 1], mover);
  const start = balanceAfter(game.fens[i], [], 0, mover);
  let worst = now;
  for (const k of [1, 3, 5]) if (reply.length >= k) worst = Math.max(worst, start - balanceAfter(game.fens[i + 1], reply, k, mover));
  return worst;
}

function kingSquare(chess, color) {
  for (const row of chess.board()) for (const sq of row) if (sq && sq.type === 'k' && sq.color === color) return sq.square;
  return null;
}

// The pieces the piece on `sq` attacks that it can win: the king (check), or
// a piece worth more than it, or one nobody defends.
function hits(chess, sq) {
  const att = chess.get(sq);
  if (!att) return [];
  const out = [];
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color === att.color || (p.type === 'p')) continue;
      if (!chess.attackers(p.square, att.color).includes(sq)) continue;
      const defended = chess.attackers(p.square, p.color).length > 0;
      if (p.type === 'k' || VALUE[p.type] > VALUE[att.type] || !defended) out.push(p);
    }
  }
  return out;
}

// whyBad(game, results, i, label) for bad move i (game and results as in label.mjs):
// {
//   motif: 'mate' | 'missedMate' | 'hanging' | 'fork' | 'trade' | 'threat' | 'missedWin' | 'slide',
//   text: one or two sentences, from the point of view of the side that moved
//         ("your knight" when mine, "their knight" otherwise),
//   show: 'reply' (the line is the opponent's punishment, from the position after
//         the move) or 'best' (the line is what should have been played, from the
//         position before it),
//   line: the moves to play out (see playLine), from fen,
//   fen: where the line starts,
//   arrow: { from, to } for the red arrow (the punishing reply), or null,
//   target: the square of what it hits (a piece, or the king), or null,
// }
export function whyBad(game, results, i, label, { mine = true } = {}) {
  const m = game.moves[i];
  const mover = m.color;
  const foe = mover === 'w' ? 'b' : 'w';
  const your = mine ? 'your' : 'their';
  const they = mine ? 'your opponent' : 'you';
  const They = mine ? 'Your opponent' : 'You';
  const fenAfter = game.fens[i + 1];
  const lines = results[i] || [];
  const after = (results[i + 1] || [])[0];
  const bestScore = lines[0] && lines[0].score;
  const reply = after && after.pv && after.pv.length ? playLine(fenAfter, after.pv, 8) : [];
  const best = lines[0] ? playLine(game.fens[i], lines[0].pv, 6) : [];
  const first = reply[0];
  const arrow = first ? { from: first.from, to: first.to } : null;
  const drop = lossOn(game, results, i, reply, mover);
  const base = { fen: fenAfter, show: 'reply', arrow, drop };

  // Mate against the mover.
  if (after && after.score.mate > 0 && first) {
    const n = after.score.mate;
    const kSq = kingSquare(new Chess(fenAfter), mover);
    const text = n === 1
      ? `After ${m.san}, ${they} ${mine ? 'has' : 'have'} ${first.san}: checkmate.`
      : `After ${m.san}, ${they} ${mine ? 'has' : 'have'} mate in ${n}, starting with ${first.san}.`;
    return { ...base, motif: 'mate', text, line: reply.slice(0, 2 * n - 1), target: kSq };
  }
  // A mate the mover had and didn't play.
  if (bestScore && bestScore.mate > 0 && best.length) {
    const n = bestScore.mate;
    const kSq = kingSquare(new Chess(game.fens[i]), foe);
    return {
      motif: 'missedMate', show: 'best', fen: game.fens[i], arrow: null, target: kSq,
      line: best.slice(0, 2 * n - 1),
      text: `${mine ? 'You' : 'They'} had mate in ${n}: ${best[0].san}${n > 1 ? ' and the checks keep coming' : ', checkmate'}.`,
    };
  }

  if (first && drop >= 1) {
    // The reply takes something.
    if (first.captured && VALUE[first.captured] >= 3) {
      const back = reply[1] && reply[1].to === first.to;
      const piece = NAME[first.captured];
      if (!back) {
        const moved = m.to === first.to;
        return {
          ...base, motif: 'hanging', target: first.to, line: reply.slice(0, 3),
          text: moved
            ? `${mine ? 'Your' : 'Their'} ${piece} on ${first.to} has no protection there. ${They} just ${mine ? 'takes' : 'take'} it with ${first.san}.`
            : `${m.san} leaves ${your} ${piece} on ${first.to} unprotected. ${They} ${mine ? 'takes' : 'take'} it with ${first.san}.`,
        };
      }
      return {
        ...base, motif: 'trade', target: first.to, line: reply.slice(0, 4),
        text: `${first.san} starts a trade on ${first.to} that leaves ${mine ? 'you' : 'them'} ${lossText(drop)} down.`,
      };
    }
    // The reply attacks two things at once.
    const probe = new Chess(fenAfter);
    playUci(probe, first.uci);
    const hit = hits(probe, first.to);
    if (hit.length >= 2) {
      const names = hit.slice(0, 2).map((p) => (p.type === 'k' ? 'king' : NAME[p.type]));
      const lost = hit.find((p) => p.type !== 'k') || hit[0];
      return {
        ...base, motif: 'fork', target: lost.square, line: reply.slice(0, 3),
        text: `${first.san} attacks ${your} ${names[0]} and ${names[1]} at once. A fork: only one of them can be saved, and ${mine ? 'you lose' : 'they lose'} ${lossText(drop)}.`,
      };
    }
    // It attacks one thing that can't be held.
    const won = reply.find((x, k) => k % 2 === 0 && x.captured && VALUE[x.captured] >= 1);
    if (hit.length === 1 && hit[0].type !== 'k') {
      return {
        ...base, motif: 'threat', target: hit[0].square, line: reply.slice(0, 4),
        text: `${first.san} goes after ${your} ${NAME[hit[0].type]} on ${hit[0].square}, and there's no good way to keep everything: ${mine ? 'you lose' : 'they lose'} ${lossText(drop)}.`,
      };
    }
    return {
      ...base, motif: 'threat', target: won ? won.to : null, line: reply.slice(0, 4),
      text: `${They}${mine ? ' answers' : ' answer'} with ${first.san}, and after ${reply.slice(1, 4).map((x) => x.san).join(' ') || 'that'} ${mine ? 'you are' : 'they are'} ${lossText(drop)} down.`,
    };
  }

  // A chance missed: the best move won something, or the opponent had just slipped.
  if (best.length && (label === 'miss' || (best[0].captured && VALUE[best[0].captured] >= 3))) {
    const b = best[0];
    return {
      motif: 'missedWin', show: 'best', fen: game.fens[i], arrow: null, target: b.captured ? b.to : null,
      line: best.slice(0, 3),
      text: b.captured
        ? `${mine ? 'You' : 'They'} could have taken the ${NAME[b.captured]} on ${b.to} with ${b.san}.`
        : `${label === 'miss' ? `${mine ? 'Your opponent' : 'You'} had just slipped. ` : ''}${b.san} was the move that ${mine ? 'punishes' : 'punished'} it.`,
    };
  }

  // Nothing lost at once: the position slides.
  if (first) {
    const next = reply.slice(1, 3).map((x) => x.san).join(' ');
    return {
      ...base, motif: 'slide', target: null, line: reply.slice(0, 3),
      text: `${They}${mine ? '’s' : 'r'} best answer is ${first.san}${next ? ` (${next})` : ''}, and ${mine ? 'your' : 'their'} position gets a lot harder to hold.${best[0] ? ` ${best[0].san} kept it together.` : ''}`,
    };
  }
  return { motif: 'slide', show: 'reply', fen: fenAfter, arrow: null, target: null, line: [], text: '' };
}

// What Fischer says as each move of the line plays on the board, and once it's
// over: { steps: [one line per move of w.line], outro }. A handful of fixed
// sentence shapes (the Uzbek dictionary matches them with moves as %s).
export function narrate(w, { mine = true, mover = 'w', drop = 0 } = {}) {
  const steps = w.line.map((x, k) => {
    const theirs = x.color !== mover; // the opponent's move
    const check = x.san.endsWith('+');
    if (x.san.endsWith('#')) return `${x.san}. Checkmate.`;
    if (w.show === 'reply') {
      if (theirs) {
        if (x.captured && x.captured !== 'p') {
          const back = w.line[k + 1] && w.line[k + 1].to === x.to && w.line[k + 1].captured;
          return back ? `${x.san}, a trade.` : `${mine ? 'They take your' : 'You take their'} ${NAME[x.captured]}.${check ? ' Check.' : ''}`;
        }
        if (k === 0 && w.motif === 'fork') return `${x.san}. Two pieces are attacked now.`;
        if (k === 0 && w.motif === 'threat') return `${x.san}. Look at what it attacks.`;
        if (check) return `${x.san}, check.`;
        return `${x.san}.`;
      }
      if (x.captured) return `${mine ? 'You take back on' : 'They take back on'} ${x.to}.`;
      return `${x.san} is the best ${mine ? 'you' : 'they'} can do.`;
    }
    // The better line, from before the move.
    if (!theirs) {
      if (k === 0 && !x.captured) return `${x.san}. This is the move.`;
      // Taken straight back on the same square: a trade, not a win.
      const back = w.line[k + 1] && w.line[k + 1].to === x.to && w.line[k + 1].captured;
      if (x.captured && x.captured !== 'p') return back ? `${x.san}, a trade.` : `${x.san} wins the ${NAME[x.captured]}.`;
      return check ? `${x.san}, check.` : `${x.san}.`;
    }
    return `${x.san}, the best defence.`;
  });
  let outro;
  if (w.show === 'best') outro = mine ? 'That’s what you missed.' : 'That’s what they missed.';
  else if (w.motif === 'mate') outro = '';
  else if (drop >= 1) outro = `That’s ${lossText(drop)} gone.`;
  else outro = 'And the position only gets worse.';
  return { steps, outro };
}
