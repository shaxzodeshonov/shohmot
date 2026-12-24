// Game review page: loads one game, runs Stockfish over every position and
// shows accuracy, move labels, best moves and the evaluation graph. The board
// is also an analysis board: pieces can be moved freely to try other moves
// (a "line" off the game), with a live engine showing the best moves ahead.
// Opened from the game list as /review.html?p=<platform>&u=<username>&id=<game id>&t=<end ms>
import { Chess } from 'chess.js';
import { EnginePool, LiveEngine, ENGINES } from './engine.mjs';
import { boardInput } from './board-input.mjs';
import { play, soundOf, isMuted, setMuted } from './sound.mjs';
import { cloudEvals } from './cloud.mjs';
import { searchGame } from './passes.mjs';
import { newTree, play as playOn, toPgn } from './tree.mjs';
import { LABELS, BAD, ACCURACY, winPercent, moveAccuracy, gameAccuracy, classify, gameRating, phases } from './analysis.mjs';
import { labelGame, explain, playUci } from './label.mjs';
import { whyBad, narrate, playLine as whyLine } from './why.mjs';
import { coachFor, summaryFor, resultFor, setMood, createVoice } from './coach.mjs';
import { createFil } from './fil-chat.mjs';
import { createLipSync } from './lipsync.mjs';
import { wireEyes } from './eyes.mjs';
import { saveReviewedMistakes } from '../training/store.mjs';
import { mistakesOf } from '../training/mistakes.mjs';
import { reviewUrlFor, go as openReview } from './open-game.mjs';
import { track } from '../track.js';
import { shareCard } from './share.mjs';
import { saveReviewed } from '../brilliants/store.mjs';
import { slidePieces } from './slide.mjs';
import { moveStats } from './explorer.mjs';
import './options-menu.mjs';
import { boardFx, checkOf } from './fx.mjs';
import { tr } from '../tr.mjs';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked: just don't cache */ } },
};

const params = new URLSearchParams(location.search);
// A game comes from one of the accounts (?p=&u=&id=&t=), a Lichess link
// (?p=lichess&id=, no account needed), or a pasted PGN (#pgn=…, nothing
// leaves the browser). ?side= or #side= says which side you played.
const hashParams = new URLSearchParams(location.hash.slice(1));
const PGN = hashParams.get('pgn');
let PLATFORM = PGN ? null : params.get('p');
const USERNAME = params.get('u') || '';
let GAME_ID = PGN ? null : params.get('id');
const SIDE = ['w', 'b'].includes(params.get('side') || hashParams.get('side')) ? (params.get('side') || hashParams.get('side')) : null;
let SITE = PLATFORM === 'lichess' ? 'Lichess' : 'Chess.com';
// Only games from your own accounts feed your brilliant moves and training.
let SAVE = !!(PLATFORM && GAME_ID && USERNAME) && !params.has('coach') && !params.has('guest'); // someone else's game (a coach's student, the demo) stays out of your training
const signedIn = () => document.cookie.split('; ').includes('shohmot_in=1');
const PIECE_NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
// depth -> time cap per position (ms). The full network searches fewer
// positions a second, so it gets more time to reach the same depth.
const TIME_CAP = { lite: { 12: 1200, 16: 3000, 18: 5000, 22: 12000 }, full: { 12: 2500, 16: 6000, 18: 9000, 22: 20000 } };
// ---------- game ----------
let game;           // { headers, fens, moves, me, opening }
let official = null; // the site's own accuracy, { white, black }, if it reviewed the game
let results = [];   // engine lines per position, or undefined while pending
let review = null;  // per-move labels etc. once analysis is complete
let ply = 0;        // position shown: 0 = start, n = after the last move
let flipped = false;
let tab = 'report';
let pool = null;

// ---------- exploring ----------
// One line of moves tried on the board, branching off the game after
// `from` moves. vply is how far into it the board is (0 = on the game itself).
let line = null;    // { from, moves: [{ san, uci, from, to, color, captured, fen }] }
let vply = 0;
let sel = null;     // picked square
let targets = [];   // where the picked piece can go: [{ to, capture, promotion }]
let live = null;    // LiveEngine, once the review is done
let liveLines = { fen: null, lines: [] };
let engineOn = store.get('shohmot-review-live') !== false;
let stats = null;   // the move statistics panel (Moves tab)
let pointed = null; // the move pointed at there, drawn as an arrow
let input = null;   // board pointer handling
let promoting = false; // the promotion picker is open, so the board must not be redrawn

// "Show me": the board plays out why a move was bad (why.mjs), one move at a
// time, without touching the game or your own line. Any other move or jump ends it.
let demo = null;    // { i, fen, show, line, target, k, timer }
function curFen() { return demo ? (demo.k ? demo.line[demo.k - 1].fen : demo.fen) : vply ? line.moves[vply - 1].fen : game.fens[ply]; }
function curMove() {
  if (demo) return demo.k ? demo.line[demo.k - 1] : demo.show === 'reply' ? game.moves[demo.i] : null;
  return vply ? line.moves[vply - 1] : ply ? game.moves[ply - 1] : null;
}

// Why bad move i was bad, worked out once per review.
function whyFor(i) {
  if (!review) return null;
  review.why ??= new Map();
  if (!review.why.has(i)) {
    const lines = results[i];
    review.why.set(i, lines && lines[0] ? whyBad(game, results, i, review.labels[i], { mine: game.moves[i].color === game.me }) : null);
  }
  return review.why.get(i);
}

const DEMO_STEP = 1100; // least time per move, ms
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Long enough to read a line, and with the voice on, until Fischer has said it.
async function pace(text, token) {
  await sleep(Math.max(DEMO_STEP, 600 + String(text || '').length * 45));
  for (let waited = 0; demo === token && voice.on && lip.playing && waited < 9000; waited += 150) await sleep(150);
}

// Fischer walks through why move i was bad: the reason, then each move of the
// line on the board with a line from him for each, then what it cost.
// w: what to play (whyFor(i), or the better line after the quiz).
async function startDemo(i, w = whyFor(i), intro = w && w.text) {
  if (!w || !w.line.length) return;
  stopDemo();
  sel = null;
  targets = [];
  const mine = game.moves[i].color === game.me;
  const { steps, outro } = narrate(w, { mine, mover: game.moves[i].color, drop: w.drop || 0 });
  const token = demo = { i, fen: w.fen, show: w.show, line: w.line, target: w.target, k: 0, timer: 0 };
  const mood = w.show === 'best' ? 'calm' : mine ? 'worried' : 'happy';
  render();
  if (intro) { coach(mood, intro, intro); await pace(intro, token); }
  for (let k = 0; k < w.line.length; k++) {
    if (demo !== token) return;
    demo.k = k + 1;
    play(soundOf(w.line[k]));
    render();
    coach(mood, steps[k], steps[k]);
    await pace(steps[k], token);
  }
  if (demo !== token) return;
  if (outro) { coach(mood, outro, outro); await pace(outro, token); }
  if (demo !== token) return;
  // Hold the last position a moment, then back to the game.
  await sleep(DEMO_STEP);
  if (demo === token) { stopDemo(); render(); if (token.after) token.after(); }
}
function stopDemo() {
  if (!demo) return false;
  clearTimeout(demo.timer);
  demo = null;
  return true;
}

// Retrying mistakes, as on Chess.com: each move you find on a retry counts as
// perfect in an "adjusted accuracy" next to the real one.
function adjustedAccuracy(c = game.me) {
  if (!review || !review.solved.size) return null;
  const a = gameAccuracy(review.accWins, game.fens[0].split(' ')[1] === 'w', review.consts, review.solved);
  return c === 'w' ? a.white : a.black;
}
const RETRY = new Set(['mistake', 'miss', 'blunder']);
let retrying = null; // the plies still to retry in "Retry my mistakes", or null
function myMistakes() {
  return review.labels.map((l, i) => (RETRY.has(l) && game.moves[i].color === game.me && !review.solved.has(i) ? i : -1)).filter((i) => i >= 0);
}
function retryNext() {
  if (!retrying) return;
  const i = retrying.shift();
  if (i == null) {
    retrying = null;
    const adj = adjustedAccuracy();
    const real = review.accuracy[game.me];
    const say = adj != null ? `That’s all of them. With your retries, ${adj.toFixed(1)} accuracy instead of ${real.toFixed(1)}.` : 'That’s all of them.';
    render();
    coach('happy', say, say);
    return;
  }
  const queue = retrying;
  go(i + 1); // a jump ends a retry run (moved()), so keep this one going
  retrying = queue;
  startQuiz(i);
}

// "Find the better move": the board goes back to before your bad move i, and
// you try. The engine's move (or one it scores level with it) is right; after
// two misses Fischer shows it. Either way the better line then plays out.
function startQuiz(i) {
  stopDemo();
  sel = null;
  targets = [];
  demo = { i, fen: game.fens[i], show: 'best', line: [], target: null, k: 0, timer: 0, quiz: { tries: 0 } };
  render();
  const say = `Your turn. Find a better move than ${game.moves[i].san}.`;
  coach('hmm', say, say);
}
function betterLine(i) {
  return { show: 'best', fen: game.fens[i], line: whyLine(game.fens[i], results[i][0].pv, 5), target: null, motif: 'best', drop: 0 };
}
function answerQuiz(uci) {
  const q = demo;
  const i = q.i;
  const chess = new Chess(q.fen);
  const m = playUci(chess, uci);
  sel = null;
  targets = [];
  if (!m) { renderBoard(); return; }
  const played = uciOf(m);
  const lines = results[i];
  const level = lines[1] && lines[1].pv[0] === played && winPercent(lines[1].score) >= winPercent(lines[0].score) - 1;
  if (played === lines[0].pv[0] || level) {
    play(soundOf(m));
    review.solved.add(i);
    const adj = adjustedAccuracy();
    const say = `Yes! ${m.san}.${adj != null ? ` Accuracy with your retries: ${adj.toFixed(1)}.` : ''}`;
    coach('happy', say, say);
    q.timer = setTimeout(() => { if (demo === q) { startDemo(i, played === lines[0].pv[0] ? betterLine(i) : { ...betterLine(i), line: whyLine(q.fen, lines[1].pv, 5) }, ''); demo.after = retryNext; } }, DEMO_STEP);
    return;
  }
  q.quiz.tries++;
  play('move');
  if (q.quiz.tries >= 2) {
    const say = 'Here’s the move.';
    coach('calm', say, say);
    q.timer = setTimeout(() => { if (demo === q) { startDemo(i, betterLine(i), ''); demo.after = retryNext; } }, DEMO_STEP);
    return;
  }
  const say = played === game.moves[i].uci ? 'That’s the move you played. Look again.' : 'Not that one. Try again.';
  coach('hmm', say, say);
  renderBoard();
}

function uciOf(m) { return m.from + m.to + (m.promotion || ''); }
function epd(fen) { return fen.split(' ').slice(0, 4).join(' '); }

function buildGame(pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const headers = chess.getHeaders();
  const history = chess.history({ verbose: true });
  const replay = new Chess(history.length ? history[0].before : chess.fen());
  const fens = [replay.fen()];
  const legal = [];
  const pieces = [countPieces(replay)];
  const moves = history.map((m) => {
    legal.push(replay.moves().length);
    replay.move(m.san);
    fens.push(replay.fen());
    pieces.push(countPieces(replay));
    return { san: m.san, uci: uciOf(m), from: m.from, to: m.to, color: m.color, captured: m.captured || null, piece: m.piece };
  });
  return { headers, fens, moves, legal, pieces, me: whoAmI(headers), end: endState(replay) };
}

// Which side you played: as asked, else the side with your username (from
// the link, or any account on your Shohmot profile), else White.
function whoAmI(headers) {
  if (SIDE) return SIDE;
  const names = new Set([USERNAME.toLowerCase()].filter(Boolean));
  try { for (const a of (JSON.parse(localStorage.getItem('shohmot-me')) || {}).accounts || []) names.add(a.username.toLowerCase()); } catch { /* */ }
  if (names.has((headers.Black || '').toLowerCase())) return 'b';
  return 'w';
}

function countPieces(chess) {
  let n = 0;
  for (const row of chess.board()) for (const sq of row) if (sq && 'nbrq'.includes(sq.type)) n++;
  return n;
}

// The engine has nothing to say about a finished position, so score it here.
function endState(chess) {
  if (chess.isCheckmate()) return [{ score: { mate: 0 }, pv: [] }];
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return [{ score: { cp: 0 }, pv: [] }];
  return null;
}

// Book moves: the opening list knows the position after them, from move one on.
function applyBook(openings) {
  let bookPlies = 0;
  let opening = null;
  for (let i = 1; i < game.fens.length; i++) {
    const hit = openings[epd(game.fens[i])];
    if (!hit) break;
    bookPlies = i;
    opening = hit;
  }
  // Keep naming the opening past the book moves if a later position matches.
  for (let i = bookPlies + 1; i < Math.min(game.fens.length, 40); i++) {
    const hit = openings[epd(game.fens[i])];
    if (hit) opening = hit;
  }
  game.bookPlies = bookPlies;
  if (opening) {
    const [eco, name] = opening.split('|');
    game.opening = { eco, name };
  } else if (game.headers.Opening) {
    game.opening = { eco: game.headers.ECO || '', name: game.headers.Opening };
  }
}

// ---------- chess helpers ----------
// playUci (label.mjs) plays one engine move, castling in either notation.

function sanLine(fen, pv, max = 6) {
  const chess = new Chess(fen);
  const out = [];
  for (const uci of pv.slice(0, max)) {
    const m = playUci(chess, uci);
    if (!m) break;
    out.push(m.san);
  }
  return out;
}

// ---------- scores ----------
// White's win chance at position i. k: see ACCURACY.
function whiteWin(i, k) {
  const r = results[i];
  if (!r || !r[0]) return null;
  const w = winPercent(r[0].score, k);
  return game.fens[i].split(' ')[1] === 'w' ? w : 100 - w;
}

// The score as White sees it, e.g. "+1.3", "-0.4", "M3", "-M2".
function evalText(i) {
  const r = results[i];
  return r && r[0] ? scoreText(r[0].score, game.fens[i]) : '';
}

// The same for any score, given the position it is for (scores are for the side to move).
function scoreText(s, fen) {
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
  if (s.mate != null) {
    if (s.mate === 0) return sign > 0 ? '0-1' : '1-0';
    const m = s.mate * sign;
    return m > 0 ? `M${m}` : `-M${-m}`;
  }
  const v = (s.cp * sign) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

function buildReview() {
  const n = game.moves.length;
  // Labels come from the shared labeller (label.mjs), the same one the counter's
  // quick mistake check uses.
  const { wins, labels, info } = labelGame(game, results);
  // Accuracy on each site's own scale, so it's comparable with what the site shows.
  const consts = ACCURACY[PLATFORM === 'lichess' ? 'lichess' : 'chesscom'];
  const accWins = game.fens.map((_, i) => whiteWin(i, consts.k));
  for (let i = 0; i < n; i++) {
    const white = game.moves[i].color === 'w';
    const mover = (w) => (white ? w : 100 - w);
    info[i].accuracy = moveAccuracy(mover(accWins[i]), mover(accWins[i + 1]), consts.a);
  }

  const accuracy = gameAccuracy(accWins, game.fens[0].split(' ')[1] === 'w', consts);
  const { middleStart, endStart } = phases(game.pieces, game.bookPlies);
  const phaseOf = (i) => (i < middleStart ? 0 : i < endStart ? 1 : 2);
  const phaseAcc = [0, 1, 2].map((p) => {
    const out = {};
    for (const c of ['w', 'b']) {
      const xs = info.filter((x, i) => phaseOf(i) === p && game.moves[i].color === c).map((x) => x.accuracy);
      out[c] = xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
    }
    return out;
  });
  return { wins, labels, info, accuracy: { w: accuracy.white, b: accuracy.black }, phaseAcc, accWins, consts, solved: new Set() };
}

// ---------- analysis ----------
function cacheKey(depth, engine) { return `shohmot-review:v3:${PLATFORM}:${GAME_ID}:${engine}:${depth}`; }

let run = 0; // bumps on every new analysis, so a stale one stops quietly

async function analyse() {
  const depth = Number($('#depth').value);
  const engine = $('#engine').value;
  const mine = ++run;
  if (pool) pool.stop();
  stopLive();
  pool = null;
  review = null;
  const total = game.fens.length;
  const cached = store.get(cacheKey(depth, engine));
  if (cached && cached.length === total) {
    results = cached;
    finish(depth);
    return;
  }

  results = new Array(total);
  if (game.end) results[total - 1] = game.end;
  startShuffle();

  // Two things at once: deep evaluations Lichess already has (mostly the
  // opening, from the first move on) and Stockfish in the browser (from the
  // end back, see passes.mjs). Each skips what the other has done, so they
  // meet in the middle.
  $('#progress').hidden = false;
  $('#progress-bar').style.width = '0%';
  pool = new EnginePool(engine);
  const thisPool = pool;
  let fromCloud = 0;
  const note = () => (fromCloud ? ` (${fromCloud} from the Lichess cloud)` : '');
  const progress = () => setProgress(results.filter(Boolean).length, total, note());
  progress();
  const cloud = cloudEvals(game.fens.slice(0, game.end ? total - 1 : total), {
    minDepth: depth + 4,
    shouldStop: () => mine !== run,
    skip: (i) => !!results[i],
    onResult(i, lines) {
      results[i] = lines; // deeper than ours, even if Stockfish got here first
      fromCloud++;
      progress();
      scheduleRender();
    },
  });
  try {
    await searchGame(game, results, pool, {
      search: { depth, movetime: TIME_CAP[engine][depth] || 3000 },
      cloud,
      onPosition() {
        if (thisPool.stopped) return;
        progress();
        scheduleRender();
      },
      onSecond(done, count) {
        if (thisPool.stopped) return;
        $('#progress-text').textContent = `Weighing your best moves against the next best, ${done} of ${count}…`;
        $('#progress-bar').style.width = `${(done / count) * 100}%`;
        scheduleRender();
      },
      onDownload(loaded, size) {
        if (thisPool.stopped) return;
        $('#progress-text').textContent = `Downloading Stockfish 19's network, ${Math.round(loaded / 1e6)} of ${Math.round(size / 1e6)} MB (only the first time; Lite starts at once)…`;
        $('#progress-bar').style.width = `${(loaded / size) * 100}%`;
      },
    });
  } catch (err) {
    if (thisPool.stopped || mine !== run) return;
    thisPool.stop();
    // The full build comes from unpkg; if that's blocked, the lite one still works.
    if (engine === 'full') {
      $('#engine').value = 'lite';
      return analyse();
    }
    showError(`Stockfish could not start in this browser (${err.message}).`);
    return;
  }
  if (thisPool.stopped || mine !== run) return;
  thisPool.stop();
  pool = null;
  store.set(cacheKey(depth, engine), results);
  finish(depth);
}

function finish(depth) {
  stopShuffle();
  review = buildReview();
  // The full review is the last word on this game's brilliant moves.
  $('#share-row').hidden = false;
  if (!signedIn()) track('guest_review');
  track('review_finished');
  if (SAVE) {
    const found = [];
    review.labels.forEach((l, i) => {
      if (l === 'brilliant' && game.moves[i].color === game.me) found.push({ ply: i + 1, san: game.moves[i].san, fen: game.fens[i], uci: game.moves[i].uci });
    });
    const h = game.headers;
    saveReviewed(PLATFORM, GAME_ID, { end: Number(params.get('t')) || Date.now(), username: USERNAME, opponent: game.me === 'w' ? h.Black : h.White, found });
    // And its mistakes become training positions.
    saveReviewedMistakes(PLATFORM, GAME_ID, mistakesOf(game, results, review, { end: Number(params.get('t')) || Date.now(), username: USERNAME, opponent: game.me === 'w' ? h.Black : h.White, result: gameResult() }));
  }
  $('#progress').hidden = true;
  const again = $('#progress').dataset.depth != null;
  $('#progress').dataset.depth = depth;
  render();
  follow();
  if (!again) fil.done(); // a re-run at another depth doesn't restart the coaching
}

// ---------- live engine ----------
// It starts once the review is done, so the two don't fight over the CPU.
function follow() {
  const chess = new Chess(curFen());
  if (!engineOn || !review || chess.isGameOver()) return;
  live ??= new LiveEngine($('#engine').value, (fen, lines) => {
    if (fen !== curFen()) return;
    liveLines = { fen, lines };
    scheduleLive();
  });
  live.show(curFen()).catch(() => { stopLive(); });
}

function stopLive() {
  if (live) live.stop();
  live = null;
  liveLines = { fen: null, lines: [] };
}

// Engine output comes in bursts; redraw at most every 80 ms.
let liveFrame = 0;
function scheduleLive() {
  if (liveFrame) return;
  liveFrame = setTimeout(() => {
    liveFrame = 0;
    renderLines();
    renderEvalBar();
    if (!input || !input.dragging) renderBoard();
    if (vply) renderNote();
  }, 80);
}

// The live lines for the position on the board, if the engine has any yet.
function liveFor(fen) { return liveLines.fen === fen ? liveLines.lines : []; }

function setProgress(done, total, note = '') {
  $('#progress').hidden = false;
  $('#progress-text').textContent = done < total
    ? `${ENGINES[$('#engine').value].name} has looked at ${done} of ${total} positions${note}…`
    : 'Putting the review together…';
  $('#progress-bar').style.width = `${total ? (done / total) * 100 : 100}%`;
}

let frame = 0;
function scheduleRender() {
  if (frame) return;
  frame = requestAnimationFrame(() => { frame = 0; render(); });
}

// ---------- rendering ----------
const FILES = 'abcdefgh';

function squareXY(sq) {
  const f = FILES.indexOf(sq[0]);
  const r = Number(sq[1]) - 1;
  return flipped ? { x: 7 - f, y: r } : { x: f, y: 7 - r };
}

function renderBoard() {
  if (promoting) return;
  if (shuffle) return drawShuffle();
  const chess = new Chess(curFen());
  const move = curMove();
  // Review labels only belong to the game's own moves.
  const label = !vply && !demo && move && review ? review.labels[ply - 1] : null;
  // What a bad move runs into: their reply as a red arrow, a ring on what it hits.
  const why = label && BAD.has(label) ? whyFor(ply - 1) : null;
  const ring = demo ? (demo.k === 0 || demo.show === 'reply' ? demo.target : null) : why && why.show === 'reply' ? why.target : null;
  const to = new Map(targets.map((t) => [t.to, t]));
  const cells = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const f = flipped ? 7 - x : x;
      const r = flipped ? y : 7 - y;
      const sq = FILES[f] + (r + 1);
      const p = chess.get(sq);
      const cls = ['sq', (f + r) % 2 ? 'light' : 'dark'];
      if (move && (sq === move.from || sq === move.to)) cls.push('last');
      if (sq === sel) cls.push('sel');
      if (sq === ring) cls.push('threat');
      const piece = p ? `<i class="pc" style="background-image:url(pieces/${p.color}${p.type.toUpperCase()}.svg)"></i>` : '';
      const coordF = y === 7 ? `<b class="cf">${FILES[f]}</b>` : '';
      const coordR = x === 0 ? `<b class="cr">${r + 1}</b>` : '';
      const badge = label && sq === move.to ? `<em class="badge" data-l="${label}" title="${LABELS[label].name}">${LABELS[label].mark}</em>` : '';
      const hint = to.has(sq) ? `<span class="${p ? 'sq-hint cap' : 'sq-hint'}"></span>` : '';
      cells.push(`<div class="${cls.join(' ')}" data-sq="${sq}"${label && move && (sq === move.from || sq === move.to) ? ` data-l="${label}"` : ''}>${piece}${coordF}${coordR}${badge}${hint}</div>`);
    }
  }
  // Green: what should have been played instead of a game move that wasn't best.
  // Blue: the live engine's best move from here.
  const arrows = [];
  // Red: the opponent's reply that punishes it.
  if (label && !['best', 'book', 'forced', 'brilliant', 'great'].includes(label)) {
    const uci = review.info[ply - 1].best;
    if (uci) arrows.push(arrowPath(squareXY(uci.slice(0, 2)), squareXY(uci.slice(2, 4)), 'a-best'));
  }
  if (why && why.show === 'reply' && why.arrow) arrows.push(arrowPath(squareXY(why.arrow.from), squareXY(why.arrow.to), 'a-threat'));
  // During "Show me", the move that comes next.
  const next = demo && demo.line[demo.k];
  if (next) arrows.push(arrowPath(squareXY(next.from), squareXY(next.to), demo.show === 'reply' && next.color !== game.moves[demo.i].color ? 'a-threat' : 'a-best'));
  const best = liveFor(curFen())[0];
  if (engineOn && !demo && best && best.pv[0] && !sel) arrows.push(arrowPath(squareXY(best.pv[0].slice(0, 2)), squareXY(best.pv[0].slice(2, 4)), 'a-live'));
  // The move pointed at in the statistics.
  if (pointed && !demo && !sel) arrows.push(arrowPath(squareXY(pointed.slice(0, 2)), squareXY(pointed.slice(2, 4)), 'a-stat'));
  const arrow = arrows.length ? `<svg class="arrow" viewBox="0 0 8 8" aria-hidden="true">${arrows.join('')}</svg>` : '';
  $('#board').innerHTML = cells.join('') + arrow;
  slidePieces($('#board'));
  boardFx($('#board'), curFen() + (label || ''), { ...checkOf(chess), label: label ? { sq: move.to, l: label } : null });
  $('#board').setAttribute('aria-label', move ? `Position after ${moveNumber(vply ? line.from + vply - 1 : ply - 1)} ${move.san}` : 'Starting position');
}

// ---------- replaying the game while Stockfish works ----------
// Until the review is ready, the board plays through the game being reviewed,
// a move every REPLAY_STEP ms, and starts over at the end. Any move, tap or
// the finished review stops it and puts the board back where you were.
// (Still pieces with reduced motion.) The names stay "shuffle" for the
// callers that stop it.
const REPLAY_STEP = 650;
let shuffle = null; // { timer, k: position shown }

function startShuffle() {
  if (shuffle || !game || game.moves.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  shuffle = { timer: 0, k: 0 };
  const tick = () => {
    if (!shuffle) return;
    const last = game.fens.length - 1;
    // Hold the final position a moment, then go again from the start.
    shuffle.k = shuffle.k >= last ? 0 : shuffle.k + 1;
    drawShuffle();
    shuffle.timer = setTimeout(tick, shuffle.k === last ? REPLAY_STEP * 3 : REPLAY_STEP);
  };
  drawShuffle();
  shuffle.timer = setTimeout(tick, REPLAY_STEP);
}

function stopShuffle() {
  if (!shuffle) return;
  clearTimeout(shuffle.timer);
  shuffle = null;
}

function drawShuffle() {
  const { k } = shuffle;
  const chess = new Chess(game.fens[k]);
  const move = k ? game.moves[k - 1] : null;
  const cells = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const f = flipped ? 7 - x : x;
      const r = flipped ? y : 7 - y;
      const sq = FILES[f] + (r + 1);
      const p = chess.get(sq);
      const cls = ['sq', (f + r) % 2 ? 'light' : 'dark'];
      if (move && (sq === move.from || sq === move.to)) cls.push('last');
      const coordF = y === 7 ? `<b class="cf">${FILES[f]}</b>` : '';
      const coordR = x === 0 ? `<b class="cr">${r + 1}</b>` : '';
      cells.push(`<div class="${cls.join(' ')}" data-sq="${sq}">${p ? `<i class="pc" style="background-image:url(pieces/${p.color}${p.type.toUpperCase()}.svg)"></i>` : ''}${coordF}${coordR}</div>`);
    }
  }
  $('#board').innerHTML = cells.join('');
  slidePieces($('#board'));
  $('#board').setAttribute('aria-label', `Stockfish is going through the game; the board replays it${move ? `, now at ${moveNumber(k - 1)} ${move.san}` : ''}`);
}

function arrowPath(a, b, cls = '') {
  const x1 = a.x + 0.5, y1 = a.y + 0.5, x2 = b.x + 0.5, y2 = b.y + 0.5;
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len;
  const head = 0.42, w = 0.09, hw = 0.24;
  const ex = x2 - ux * head, ey = y2 - uy * head;
  const px = -uy, py = ux;
  const pts = [
    [x1 + px * w, y1 + py * w], [ex + px * w, ey + py * w], [ex + px * hw, ey + py * hw],
    [x2, y2], [ex - px * hw, ey - py * hw], [ex - px * w, ey - py * w], [x1 - px * w, y1 - py * w],
  ];
  return `<polygon class="${cls}" points="${pts.map((p) => p.map((v) => v.toFixed(3)).join(',')).join(' ')}"/>`;
}

function moveNumber(i) {
  const startBlack = game.fens[0].split(' ')[1] === 'b';
  const fullStart = Number(game.fens[0].split(' ')[5]) || 1;
  const k = i + (startBlack ? 1 : 0);
  const num = fullStart + Math.floor(k / 2);
  return k % 2 === 0 ? `${num}.` : `${num}…`;
}

// The eval bar follows the board: the review's score on the game's own
// moves, the live engine's score anywhere else.
function renderEvalBar() {
  const fen = curFen();
  let score = null;
  if (!vply && results[ply] && results[ply][0]) score = results[ply][0].score;
  else if (liveFor(fen)[0]) score = liveFor(fen)[0].score;
  else if (new Chess(fen).isCheckmate()) score = { mate: 0 };
  const toMove = fen.split(' ')[1];
  const w = score ? (toMove === 'w' ? winPercent(score) : 100 - winPercent(score)) : null;
  const bar = $('#evalbar');
  bar.classList.toggle('flipped', flipped);
  bar.querySelector('i').style.height = `${w == null ? 50 : w}%`;
  const span = bar.querySelector('span');
  span.textContent = score ? scoreText(score, fen).replace(/^\+/, '') : '';
  span.className = w != null && w < 50 ? 'black-ahead' : '';
}

function renderPlayers() {
  const h = game.headers;
  const top = flipped ? 'w' : 'b';
  const line = (c) => {
    const name = c === 'w' ? h.White : h.Black;
    const elo = c === 'w' ? h.WhiteElo : h.BlackElo;
    const acc = review && review.accuracy[c];
    const you = c === game.me ? '<span class="you">You</span>' : '';
    return `<span class="pl-dot ${c}"></span><span class="pl-name">${esc(name || '?')}</span>${elo && elo !== '?' ? `<small>${esc(elo)}</small>` : ''}${you}${acc != null ? `<span class="pl-acc">${acc.toFixed(1)}</span>` : ''}`;
  };
  $('#player-top').innerHTML = line(top);
  $('#player-bottom').innerHTML = line(top === 'w' ? 'b' : 'w');
}

// A dot at the very edge of the graph would be cut in half: keep it a whole dot inside.
const edge = (pct) => `clamp(0.375rem, ${pct.toFixed(2)}%, calc(100% - 0.375rem))`;
function renderGraph() {
  const n = game.fens.length;
  const step = n > 1 ? 1000 / (n - 1) : 1000;
  // Positions finish out of order (cloud first, then Stockfish from the end
  // backwards), so draw one filled shape per run of known positions.
  let d = '';
  let open = -1;
  for (let i = 0; i <= n; i++) {
    const w = i < n ? whiteWin(i) : null;
    if (w != null) {
      if (open < 0) { d += `M${(i * step).toFixed(1)},100`; open = i; }
      d += ` L${(i * step).toFixed(1)},${(100 - w).toFixed(2)}`;
    } else if (open >= 0) {
      d += ` L${((i - 1) * step).toFixed(1)},100 Z `;
      open = -1;
    }
  }
  $('#g-area').setAttribute('d', d);
  const now = $('#g-now');
  now.setAttribute('x1', ply * step);
  now.setAttribute('x2', ply * step);

  if (!review) { $('#g-dots').innerHTML = ''; return; }
  const dots = [];
  review.labels.forEach((l, i) => {
    if (!['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(l)) return;
    const w = review.wins[i + 1];
    dots.push(`<i data-l="${l}" style="left:${edge(((i + 1) / (n - 1)) * 100)};top:${edge(100 - w)}" title="${esc(`${moveNumber(i)} ${game.moves[i].san}: ${LABELS[l].name}`)}"></i>`);
  });
  $('#g-dots').innerHTML = dots.join('');
}

function badge(l) { return `<em class="badge" data-l="${l}">${LABELS[l].mark}</em>`; }

function renderReport() {
  for (const h of document.querySelectorAll('#tab-report .sub-h')) h.hidden = !review;
  if (!review) {
    $('#acc').innerHTML = '<p class="muted">The report appears when Stockfish is done.</p>';
    $('#counts').innerHTML = '';
    $('#phases').innerHTML = '';
    $('#moments').innerHTML = '';
    return;
  }
  const me = game.me;
  const opp = me === 'w' ? 'b' : 'w';
  const name = (c) => esc((c === 'w' ? game.headers.White : game.headers.Black) || '?');
  const col = (c) => {
    const a = review.accuracy[c];
    const site = official && official[c === 'w' ? 'white' : 'black'];
    return `<div class="acc-col">
      <span class="acc-who">${c === me ? 'You' : name(c)}</span>
      <span class="acc-n">${a == null ? '–' : a.toFixed(1)}</span>
      <span class="acc-label">accuracy</span>
      <span class="acc-rating">Game rating <b>${a == null ? '–' : gameRating(a)}</b></span>
      ${c === me && adjustedAccuracy() != null ? `<span class="acc-retry" title="Counting the moves you found when you retried your mistakes">With retries <b>${adjustedAccuracy().toFixed(1)}</b></span>` : ''}
      ${site != null ? `<span class="acc-site" title="The accuracy ${SITE} gave this game in its own review">${SITE}: <b>${Number(site).toFixed(1)}</b></span>` : ''}
    </div>`;
  };
  const cloud = results.filter((r) => r && r[0] && r[0].cloud).length;
  const depths = results.filter((r) => r && r[0] && !r[0].cloud && r[0].depth).map((r) => r[0].depth).sort((x, y) => x - y);
  const deepest = depths.length ? depths[Math.floor(depths.length / 2)] : 0; // the typical depth reached
  $('#acc').innerHTML = col(me) + col(opp) + `<p class="acc-src">${esc(ENGINES[$('#engine').value].name)}${deepest ? `, depth ${deepest}` : ''}${cloud ? ` · ${cloud} position${cloud === 1 ? '' : 's'} from the Lichess cloud` : ''}</p>`;

  const count = (l, c) => review.labels.filter((x, i) => x === l && game.moves[i].color === c).length;
  const order = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder'];
  $('#counts').innerHTML = `<thead><tr><th></th><th>You</th><th>${name(opp)}</th></tr></thead><tbody>${order
    .filter((l) => l !== 'forced' || count(l, me) + count(l, opp) > 0)
    .map((l) => {
      const a = count(l, me), b = count(l, opp);
      return `<tr data-l="${l}"><th>${badge(l)} ${LABELS[l].name}</th>
        <td>${a ? `<button type="button" class="jump" data-l="${l}" title="Show your ${LABELS[l].name.toLowerCase()} moves">${a}</button>` : '<span class="zero">0</span>'}</td>
        <td>${b || '<span class="zero">0</span>'}</td></tr>`;
    }).join('')}</tbody>`;

  const pName = ['Opening', 'Middlegame', 'Endgame'];
  const cell = (v) => (v == null ? '<span class="zero">–</span>' : `<span class="ph" data-q="${quality(v)}">${v.toFixed(0)}</span>`);
  $('#phases').innerHTML = `<tbody>${review.phaseAcc.map((p, k) => `<tr><th>${pName[k]}</th><td>${cell(p[me])}</td><td>${cell(p[opp])}</td></tr>`).join('')}</tbody>`;

  const moments = [];
  review.labels.forEach((l, i) => {
    if (game.moves[i].color !== me) return;
    if (BAD.has(l) && l !== 'inaccuracy' || l === 'brilliant' || l === 'great') {
      moments.push(`<li><button type="button" data-ply="${i + 1}">${badge(l)}<span>${moveNumber(i)} ${esc(game.moves[i].san)}</span><small>${LABELS[l].name}</small></button></li>`);
    }
  });
  const left = myMistakes().length;
  const retry = left ? `<li class="retry-row"><button type="button" class="btn" id="retry-all">Retry my mistakes <small>${left}</small></button></li>` : '';
  $('#moments').innerHTML = retry + (moments.join('') || '<li class="muted">No big moments: no mistakes, misses or blunders. Nice.</li>');
}

function quality(acc) {
  return acc >= 90 ? 'best' : acc >= 80 ? 'good' : acc >= 65 ? 'inaccuracy' : acc >= 50 ? 'mistake' : 'blunder';
}

function renderMoves() {
  const out = [];
  const n = game.moves.length;
  // The tried line goes right under the row of the game move it replaces.
  const after = line ? Math.min(n - 1, line.from + (game.moves[line.from] && game.moves[line.from].color === 'w' ? 1 : 0)) : -1;
  game.moves.forEach((m, i) => {
    const l = review ? review.labels[i] : null;
    const num = m.color === 'w' || i === 0 ? `<span class="num">${moveNumber(i).replace('…', '.')}</span>${m.color === 'b' ? '<span></span>' : ''}` : '';
    const on = !vply && i + 1 === ply;
    out.push(`${num}<button type="button" class="mv${on ? ' on' : ''}" data-ply="${i + 1}"${l ? ` data-l="${l}"` : ''}>${esc(m.san)}${l && l !== 'best' && l !== 'excellent' && l !== 'good' ? badge(l) : ''}</button>`);
    if (i === after) out.push(variationHtml());
  });
  if (line && after < 0) out.push(variationHtml());
  const list = $('#moves');
  list.innerHTML = `<li>${out.join('')}</li>`;
  // The selected move in view, scrolling only the list (not the panel or the page).
  const on = list.querySelector('.mv.on, .vm.on');
  if (on) {
    const box = list.getBoundingClientRect();
    const r = on.getBoundingClientRect();
    if (r.top < box.top) list.scrollTop += r.top - box.top - 4;
    else if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom + 4;
  }
}

function variationHtml() {
  const bits = line.moves.map((m, k) => {
    const i = line.from + k;
    const num = m.color === 'w' || k === 0 ? `<span class="vnum">${moveNumber(i)}</span>` : '';
    return `${num}<button type="button" class="vm${vply === k + 1 ? ' on' : ''}" data-vply="${k + 1}">${esc(m.san)}</button>`;
  });
  return `<div class="var"><span class="var-h">Your line</span>${bits.join(' ')}<button type="button" class="var-x" data-go="drop" title="Remove this line" aria-label="Remove this line">×</button></div>`;
}

function renderNote() {
  const el = $('#note');
  if (vply) {
    coach('calm', '');
    const m = curMove();
    const best = liveFor(curFen())[0];
    const end = gameOverText(new Chess(curFen()));
    el.innerHTML = `<p class="note-h" data-l="explore"><span>${moveNumber(line.from + vply - 1)} ${esc(m.san)}</span><small class="ev">${end || (best ? scoreText(best.score, curFen()) : '')}</small></p>
      <p class="muted">You're trying your own moves from move ${moveNumber(line.from).replace(/[.…]$/, '')} of the game${end ? '.' : '. The engine lines above show where it goes.'}</p>
      <p><button type="button" class="btn" data-go="game">Back to the game</button></p>`;
    return;
  }
  if (ply === 0) {
    el.innerHTML = `<p class="note-h">Starting position</p>${game.opening ? `<p class="muted">${esc(game.opening.name)}</p>` : ''}`;
    if (!review) return coach('thinking', 'Give me a minute. I’m going through every move.');
    const s = gameSummary();
    return coach(s.mood, s.tip, s.tip);
  }
  const i = ply - 1;
  const m = game.moves[i];
  const who = m.color === game.me ? 'You' : 'Your opponent';
  if (!review) {
    el.innerHTML = `<p class="note-h">${moveNumber(i)} ${esc(m.san)}</p><p class="muted">${results[ply] ? `Evaluation ${evalText(ply)}.` : 'Waiting for Stockfish…'}</p>`;
    return coach('thinking', '');
  }
  const l = review.labels[i];
  const info = review.info[i];
  const lines = results[i];
  const isAn = /^(inaccuracy|excellent|book)/.test(l) ? 'an' : 'a';
  const head = l === 'book' ? `${esc(m.san)} is a book move`
    : l === 'forced' ? `${esc(m.san)} was the only legal move`
    : l === 'best' ? `${esc(m.san)} is the best move`
    : `${esc(m.san)} is ${l === 'brilliant' || l === 'great' ? '' : `${isAn} `}${LABELS[l].name.toLowerCase()}${l === 'brilliant' || l === 'great' ? '!' : ''}`;

  const said = [];
  const afterLines = results[ply];
  const afterScore = afterLines && afterLines[0] ? afterLines[0].score : null;
  if (l === 'brilliant') said.push(`${who === 'You' ? 'You' : 'They'} gave up material and the position holds up.`);
  if (l === 'great') said.push('It was the only move that kept the position together.');
  // A bad move: what exactly goes wrong (why.mjs), and a button that plays it out.
  const why = BAD.has(l) ? whyFor(i) : null;
  let show = '';
  if (why && why.text) {
    said.push(esc(why.text));
    if (why.line.length) {
      const playing = demo && demo.i === i;
      const steps = why.line.map((x, k) => `<span class="${playing && k === demo.k - 1 ? 'on' : ''}">${esc(x.san)}</span>`).join(' ');
      const quizzing = playing && demo.quiz;
      const quiz = m.color === game.me && !playing ? '<button class="btn why-quiz" id="why-quiz" type="button">Find the better move</button>' : '';
      const main = quizzing ? '<button class="btn why-play" id="why-giveup" type="button">Give up</button>'
        : `<button class="btn why-play" id="why-play" type="button" aria-pressed="${playing}">${playing ? 'Stop' : why.show === 'best' ? 'Show the better line' : 'Show me why'}</button>`;
      show = `<p class="why-show">${quiz}${main}${quizzing ? '' : `<small class="why-line" aria-live="polite">${playing && demo.line !== why.line ? demo.line.map((x, k) => `<span class="${k === demo.k - 1 ? 'on' : ''}">${esc(x.san)}</span>`).join(' ') : steps}</small>`}</p>`;
    }
  } else if (BAD.has(l)) {
    if (afterScore && afterScore.mate > 0) said.push(`It allows mate in ${afterScore.mate}.`);
    else if (info.drop >= 1) said.push(`It loses ${lossText(info.drop)}.`);
  }
  let best = '';
  if (!['best', 'book', 'forced', 'brilliant', 'great'].includes(l) && info.best) {
    const line = sanLine(game.fens[i], lines[0].pv);
    best = `<p class="best-line"><span>Best was</span> <b>${esc(line[0] || info.best)}</b>${line.length > 1 ? ` <small>${esc(line.slice(1).join(' '))}</small>` : ''}</p>`;
  }
  // During "Find the better move" nothing on the screen gives the answer away.
  const hide = demo && demo.quiz && demo.i === i;
  el.innerHTML = `<p class="note-h" data-l="${l}">${badge(l)}<span>${head}</span><small class="ev">${evalText(ply)}</small></p>${said.length && !hide ? `<p>${said.join(' ')}</p>` : ''}${hide ? '' : best}${show}`;
  // Fischer: a face for the move, and the lesson in it.
  const kind = BAD.has(l) && lines && lines[0] ? explain(game, results, l, i).kind : null;
  // On the last move Fischer says how the game ended (and Share appears, mstrip()).
  const c = (ply === game.fens.length - 1 && resultFor(gameResult())) || coachFor({ label: l, kind, mine: m.color === game.me, ply, san: m.san });
  const bestSan = best ? (sanLine(game.fens[i], lines[0].pv)[0] || info.best) : '';
  // Aloud, Fischer says his own line, not the note on the screen: and for a bad
  // move of yours, the move he'd have played.
  // For a bad move he says what went wrong first, then the lesson.
  const spoken = why && why.text
    ? `${why.text} ${c.tip}${bestSan && m.color === game.me && !why.text.includes(bestSan) ? ` The move was ${bestSan}.` : ''}`
    : `${c.tip}${bestSan && BAD.has(l) && m.color === game.me ? ` The move was ${bestSan}.` : ''}`;
  // While he walks through a line (or waits for your move), Fischer's words are his own.
  if (!demo) coach(c.mood, c.tip, spoken);
}

// ---------- Fischer, the coach (coach.mjs, fil-chat.mjs) ----------
// Fischer's mouth says the words: in time with the voice, or reading an AI
// reply along as it comes in when the voice is off (lipsync.mjs).
const lip = createLipSync(showViseme, {
  onLive: (on) => {
    $('#coach').classList.toggle('talking', on);
    if (!on && $('#coach').hasAttribute('data-frames')) idleFrame();
  },
});
const voice = createVoice({ lip });

// One mouth shape on the face. With drawn frames (web/assets/fischer/), the
// frame for that shape; otherwise the drawn mouth over the portrait (review.css).
const FRAME_FOR = { rest: 'rest', mbp: 'rest', fv: 'talk-1', eh: 'talk-2', ah: 'talk-3', oo: 'talk-4', ee: 'talk-5' };
const FRAME_ELSE = { 'talk-1': ['talk-2', 'talk-4'], 'talk-2': ['talk-1', 'talk-3'], 'talk-3': ['talk-2', 'talk-1'], 'talk-4': ['talk-1', 'talk-2'], 'talk-5': ['talk-2', 'talk-1'] };
let frames = null;
function frameEls() {
  if (frames === null) {
    frames = {};
    for (const img of document.querySelectorAll('#coach .fil-frame')) frames[img.dataset.f] = img;
  }
  return frames;
}
function showFrame(name) {
  const f = frameEls();
  const pick = [name, ...(FRAME_ELSE[name] || []), 'rest'].find((n) => f[n]);
  for (const [n, img] of Object.entries(f)) img.classList.toggle('on', n === pick);
}
// Idle: the mood's frame if there is one (happy, wow, worried, thinking), else rest.
function idleFrame() {
  const mood = $('#coach').dataset.mood;
  showFrame(frameEls()[mood] ? mood : 'rest');
}
function showViseme(v) {
  const c = $('#coach');
  c.dataset.viseme = v;
  if (!c.hasAttribute('data-frames')) return;
  if (lip.playing) showFrame(FRAME_FOR[v] || 'rest'); else idleFrame();
}
// The portrait's own eyelids (eyes.mjs). They fit the talking frames too (only the
// lower face changes), so Fischer blinks while he talks; a drawn blink frame, if
// there ever is one, takes over between lines.
let eyes = { blink() {} };
function wireBlink() {
  const c = $('#coach');
  eyes = wireEyes($('#fil-eyes'), { still: matchMedia('(prefers-reduced-motion: reduce)').matches });
  if (!c.hasAttribute('data-frames') || !frameEls().blink || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const blink = () => {
    const on = frameEls().rest.classList.contains('on');
    if (on && !lip.playing) {
      showFrame('blink');
      setTimeout(() => { if (!lip.playing && frameEls().blink.classList.contains('on')) idleFrame(); }, 140);
    }
    setTimeout(blink, 3200 + Math.random() * 3600);
  };
  setTimeout(blink, 2500);
}

function coach(mood, tip, spoken = '') {
  // People blink as their head moves: so does Fischer, when the mood changes.
  if ($('#coach').dataset.mood !== mood) eyes.blink();
  setMood($('#coach'), mood);
  if ($('#coach').hasAttribute('data-frames') && !lip.playing) idleFrame();
  const t = $('#coach-tip');
  t.textContent = tip;
  t.hidden = !tip;
  // While Fischer talks through the game, it speaks its own words, not each move's note.
  if (spoken && !(fil && fil.talking)) voice.say(spoken);
  fitCoach();
}

// Phones: the coach's card has a fixed height; text that runs past it fades out.
function fitCoach() {
  const t = $('#coach-text');
  t.classList.remove('clipped');
  t.classList.toggle('clipped', t.scrollHeight > t.clientHeight + 1);
}

// How the game ended for you: 'win', 'loss', 'draw', or null (unfinished or
// unknown). From the PGN's Result, or, when that's missing or "*" (a pasted
// game), from the final position: checkmate, or a drawn position.
function gameResult() {
  const r = game.headers.Result;
  if (r === '1/2-1/2') return 'draw';
  if (r === '1-0' || r === '0-1') return (r === '1-0') === (game.me === 'w') ? 'win' : 'loss';
  const end = new Chess(game.fens[game.fens.length - 1]);
  if (end.isCheckmate()) return end.turn() === game.me ? 'loss' : 'win';
  if (end.isDraw()) return 'draw';
  return null;
}

function gameSummary() {
  const mine = (i) => game.moves[i].color === game.me;
  const count = (ls) => review.labels.filter((l, i) => mine(i) && ls.includes(l)).length;
  return summaryFor({ accuracy: review.accuracy[game.me], theirs: review.accuracy[game.me === 'w' ? 'b' : 'w'], mistakes: count(['mistake', 'miss']), blunders: count(['blunder']), brilliants: count(['brilliant']) });
}

// What Fischer (the AI) is told about the game: Stockfish's verdict on every move.
function filFacts() {
  const h = game.headers;
  const me = game.me === 'w' ? 'White' : 'Black';
  const them = game.me === 'w' ? 'Black' : 'White';
  const elo = (c) => (h[`${c}Elo`] && h[`${c}Elo`] !== '?' ? ` (${h[`${c}Elo`]})` : '');
  const r = h.Result;
  const outcome = r === '1/2-1/2' ? 'a draw' : r === '*' ? 'unfinished' : (r === '1-0') === (game.me === 'w') ? 'you won' : 'you lost';
  const acc = (c) => (review.accuracy[c] != null ? review.accuracy[c].toFixed(1) : '?');
  const header = [
    `You had ${me}${elo(me)}; your opponent, ${h[them] || 'Opponent'}, had ${them}${elo(them)}. Result ${r || '?'}: ${outcome}.`,
    `Played on ${SITE}${h.TimeControl ? `, time control ${h.TimeControl}` : ''}.${game.opening ? ` Opening: ${game.opening.name}${game.opening.eco ? ` (${game.opening.eco})` : ''}.` : ''}`,
    `Accuracy: you ${acc(game.me)}, your opponent ${acc(game.me === 'w' ? 'b' : 'w')}.`,
  ].join(' ');
  const plies = game.moves.map((m, i) => {
    const l = review.labels[i];
    const lines = results[i];
    let fact = `${moveNumber(i)} ${m.san} by ${m.color === game.me ? 'you' : 'your opponent'}: ${LABELS[l].name.toLowerCase()}; eval ${evalText(i + 1) || '?'}`;
    if (!['best', 'book', 'forced', 'brilliant', 'great'].includes(l) && lines && lines[0] && lines[0].pv.length) {
      const best = sanLine(game.fens[i], lines[0].pv);
      if (best.length) fact += `; better was ${best[0]} (Stockfish's line: ${best.join(' ')})`;
    }
    if (BAD.has(l) && lines && lines[0]) {
      const w = whyFor(i);
      fact += `; ${w && w.text ? `${w.text}${w.line.length ? ` (line: ${w.line.map((x) => x.san).join(' ')})` : ''}` : explain(game, results, l, i).why}`;
    }
    return fact;
  });
  return { header, plies };
}

// The moments worth stopping at: your mistakes and best moves, and your opponent's slips.
function keyMoments() {
  const out = [];
  game.moves.forEach((m, i) => {
    const l = review.labels[i];
    const mine = m.color === game.me;
    const worth = mine ? ['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(l) : ['blunder', 'mistake', 'brilliant'].includes(l);
    if (!worth) return;
    const what = LABELS[l].name.toLowerCase();
    out.push({ ply: i + 1, text: `${moveNumber(i)} ${m.san}, ${mine ? `your ${what}` : `your opponent’s ${what}`}${l === 'brilliant' ? '!' : '.'}` });
  });
  return out;
}

let fil = null;
function wireFil() {
  fil = createFil({
    facts: filFacts,
    moments: keyMoments,
    where: () => (vply ? 'a line you are trying' : ply === 0 ? 'the starting position' : `ply ${ply}, after ${moveNumber(ply - 1)} ${game.moves[ply - 1].san}`),
    show: (p) => go(p),
    speak: (text) => voice.say(text),
    // With the voice off, the mouth reads the reply along as it arrives.
    reading: (more) => { if (!voice.on) { if (more) lip.read(more); else lip.end(); } },
    track,
  });
}
function wireCoach() {
  const btn = $('#coach-voice');
  const show = () => {
    if (!voice.supported) return;
    btn.hidden = false;
    btn.setAttribute('aria-pressed', String(voice.on));
    if (voice.cloned) btn.title = 'Fischer’s voice (V)';
  };
  show();
  // Fischer's own voice, on accounts that have it, works without the browser's speech.
  voice.ready.then(show);
  btn.addEventListener('click', () => {
    voice.set(!voice.on);
    btn.setAttribute('aria-pressed', String(voice.on));
    if (voice.on) renderNote(); // say the current move straight away
  });
}



function lossText(d) {
  if (d >= 8) return 'the queen';
  if (d >= 5) return 'a rook';
  if (d >= 3) return 'a piece';
  if (d >= 2) return 'two pawns';
  return 'a pawn';
}

function gameOverText(chess) {
  if (chess.isCheckmate()) return 'Checkmate';
  if (chess.isStalemate()) return 'Stalemate';
  if (chess.isDraw()) return 'Draw';
  return '';
}

// The engine's top lines for the position on the board:
// the score, then the moves it expects. Clicking a move plays the line up to it.
function renderLines() {
  $('#live-toggle').setAttribute('aria-pressed', String(engineOn));
  const body = $('#lines-body');
  const depth = $('#lines-depth');
  depth.textContent = '';
  if (!engineOn) { body.innerHTML = '<p class="muted">Engine lines are off.</p>'; return; }
  const fen = curFen();
  const end = gameOverText(new Chess(fen));
  if (end) { body.innerHTML = `<p class="muted">${end}.</p>`; return; }
  if (!review) { body.innerHTML = '<p class="muted">Live lines start when the review is done.</p>'; return; }
  const lines = liveFor(fen);
  if (!lines.length) { body.innerHTML = '<p class="muted">Thinking…</p>'; return; }
  depth.textContent = `depth ${lines[0].depth}`;
  const next = vply ? line.from + vply : ply; // move index of the next move
  const toMove = fen.split(' ')[1];
  body.innerHTML = lines.map((l, k) => {
    const w = toMove === 'w' ? winPercent(l.score) : 100 - winPercent(l.score);
    const moves = sanLine(fen, l.pv, 12).map((san, j) => {
      const white = (j % 2 === 0) === (toMove === 'w');
      const num = white || j === 0 ? `<span class="vnum">${moveNumber(next + j)}</span>` : '';
      return `${num}<button type="button" class="lm" data-line="${k}" data-n="${j + 1}">${esc(san)}</button>`;
    }).join(' ');
    return `<div class="line"><b class="sc${w < 50 ? ' black' : ''}">${scoreText(l.score, fen)}</b><span class="lmoves">${moves}</span></div>`;
  }).join('');
}

// Phones: the move before, this move and the move after, under the board
// (on the game, or along a tried line).
function renderStrip() {
  const text = (m, i) => `${m.color === 'w' ? `<small>${moveNumber(i)}</small> ` : ''}${esc(m.san)}`;
  const cell = (html, attr, cls = '') => `<button type="button" class="ms${cls}" ${attr}>${html}</button>`;
  const empty = '<span class="ms ms-empty"></span>';
  let prev = empty, cur, next = empty;
  if (vply) {
    const k = vply - 1;
    const m = line.moves[k];
    cur = cell(`<span>${text(m, line.from + k)}</span>`, `data-vply="${vply}" aria-current="step"`, ' ms-on');
    if (k > 0) prev = cell(text(line.moves[k - 1], line.from + k - 1), `data-vply="${vply - 1}"`);
    else if (line.from > 0) prev = cell(text(game.moves[line.from - 1], line.from - 1), `data-ply="${line.from}"`);
    else prev = cell('Start', 'data-ply="0"');
    if (line.moves[vply]) next = cell(text(line.moves[vply], line.from + vply), `data-vply="${vply + 1}"`);
  } else {
    const i = ply - 1;
    const l = review && i >= 0 ? review.labels[i] : null;
    cur = i < 0 ? cell('<span>Start</span>', 'data-ply="0" aria-current="step"', ' ms-on')
      : cell(`${l ? badge(l) : ''}<span>${text(game.moves[i], i)}</span>`, `data-ply="${ply}" aria-current="step"${l ? ` data-l="${l}"` : ''}`, ' ms-on');
    if (i > 0) prev = cell(text(game.moves[i - 1], i - 1), `data-ply="${ply - 1}"`);
    else if (i === 0) prev = cell('Start', 'data-ply="0"');
    if (game.moves[ply]) next = cell(text(game.moves[ply], ply), `data-ply="${ply + 1}"`);
  }
  $('#mstrip-moves').innerHTML = prev + cur + next;
  const atStart = !vply && ply === 0;
  const atEnd = vply ? vply >= line.moves.length : ply >= game.fens.length - 1;
  for (const b of document.querySelectorAll('#mstrip [data-go="prev"]')) b.disabled = atStart;
  for (const b of document.querySelectorAll('#mstrip [data-go="next"], #actbar [data-go="next"]')) b.disabled = atEnd;
  $('#act-show').setAttribute('aria-pressed', String(engineOn));
  $('#act-best').disabled = !bestMoveHere();
  // Share comes at the end of the game, beside Fischer's "You won." / "You lost.".
  $('#coach-share').hidden = !review || !!vply || !atEnd;
}

// What the Best button plays: in place of a game move that wasn't the best,
// the best one; anywhere else, the engine's best move from the position shown.
function bestMoveHere() {
  if (!vply && review && ply > 0) {
    const l = review.labels[ply - 1];
    const uci = review.info[ply - 1].best;
    if (uci && !['best', 'book', 'forced', 'brilliant', 'great'].includes(l)) return { from: ply - 1, uci };
  }
  const lines = !vply && results[ply] && results[ply][0] ? results[ply] : liveFor(curFen());
  const uci = lines[0] && lines[0].pv && lines[0].pv[0];
  return uci ? { from: null, uci } : null;
}

function playBest() {
  const b = bestMoveHere();
  if (!b) return;
  if (b.from != null) { ply = b.from; vply = 0; }
  playMove(b.uci);
}

// ---------- phones: one screen ----------
// The coach and Stockfish's progress sit above the board; the rest of the
// panel (title, graph, report, moves, chat) is a sheet that slides up.
const PHONE = matchMedia('(max-width: 40em)');
const home = new Map();
function placeForScreen() {
  const main = $('main.review');
  for (const el of [$('#coach'), $('#progress')]) if (!home.has(el)) home.set(el, [el.parentNode, el.nextSibling]);
  if (PHONE.matches) for (const el of home.keys()) main.insertBefore(el, $('#grid'));
  else for (const [el, [parent, next]] of home) parent.insertBefore(el, next);
}

function openSheet(t) {
  if (t) setTab(t);
  $('.panel').classList.add('open');
  $('#sheet-scrim').hidden = false;
  $('#sheet-x').focus({ preventScroll: true });
}

function closeSheet() {
  if (!$('.panel').classList.contains('open')) return;
  $('.panel').classList.remove('open');
  $('#sheet-scrim').hidden = true;
}

function setEngine(on) {
  engineOn = on;
  store.set('shohmot-review-live', engineOn);
  if (engineOn) follow(); else stopLive();
  render();
}

function render() {
  // Not during "Show me" and retries, where they'd give the answer away.
  stats.show(tab === 'moves' && !demo && !retrying ? curFen() : null);
  renderBoard();
  renderEvalBar();
  renderPlayers();
  renderGraph();
  renderLines();
  renderNote(); // the coach's bubble, on both tabs
  fitCoach();
  renderStrip();
  if (tab === 'report') renderReport();
  else if (tab === 'moves') renderMoves();
  $('#next-bad').disabled = !review;
  // The training session's strip and the focus timer follow along (training/session-bar.mjs).
  document.dispatchEvent(new CustomEvent('shohmot:review', { detail: { key: `${PLATFORM}:${GAME_ID}`, ply, total: game.moves.length, ready: !!review, mine: SAVE } }));
}

// Every change of position comes through here: draw, sound, follow with the engine.
function moved(sound) {
  stopDemo();
  retrying = null;
  stopShuffle();
  sel = null;
  targets = [];
  pointed = null;
  if (tab === 'report') setTab('moves');
  else render();
  if (sound) play(sound);
  follow();
}

// Jump to a game position (leaving any tried line in the move list).
function go(to) {
  const before = ply;
  const wasLine = vply;
  ply = Math.max(0, Math.min(game.fens.length - 1, to));
  vply = 0;
  if (ply === before && !wasLine) return moved(null);
  moved(ply > before ? soundOf(game.moves[ply - 1]) : 'move');
}

// One step back or forward along whatever line the board is on.
function step(d) {
  if (vply) {
    const next = Math.max(0, Math.min(line.moves.length, vply + d));
    if (next === vply) return;
    vply = next;
    return moved(d > 0 ? soundOf(curMove()) : 'move');
  }
  go(ply + d);
}

function goLine(k) {
  ply = line.from;
  vply = Math.max(0, Math.min(line.moves.length, k));
  moved(soundOf(curMove()));
}

// Plays a move on the board (uci), from wherever the board is. The game's own
// next move just steps forward; anything else starts or extends the tried line.
function playMove(uci, { quiet = false } = {}) {
  if (demo && demo.quiz) { answerQuiz(uci); return true; }
  if (demo) { stopDemo(); }
  const chess = new Chess(curFen());
  const m = playUci(chess, uci);
  if (!m) return false;
  const entry = { san: m.san, uci: uciOf(m), from: m.from, to: m.to, color: m.color, captured: m.captured || null, fen: chess.fen() };
  if (!vply && game.moves[ply] && game.moves[ply].uci === entry.uci) {
    ply++;
  } else if (!vply) {
    line = { from: ply, moves: [entry] };
    vply = 1;
  } else if (line.moves[vply] && line.moves[vply].uci === entry.uci) {
    vply++;
  } else {
    line.moves = line.moves.slice(0, vply).concat(entry);
    vply++;
  }
  if (!quiet) moved(soundOf(entry));
  return true;
}

// Plays the first n moves of live line k.
function playLine(k, n) {
  const l = liveFor(curFen())[k];
  if (!l) return;
  let last = null;
  for (const uci of l.pv.slice(0, n)) {
    if (!playMove(uci, { quiet: true })) break;
    last = curMove();
  }
  if (last) moved(soundOf(last));
}

// ---------- moving pieces ----------
function squareAt(x, y) {
  const r = $('#board').getBoundingClientRect();
  const cx = Math.floor(((x - r.left) / r.width) * 8);
  const cy = Math.floor(((y - r.top) / r.height) * 8);
  if (cx < 0 || cx > 7 || cy < 0 || cy > 7) return null;
  return flipped ? FILES[7 - cx] + (cy + 1) : FILES[cx] + (8 - cy);
}

function pick(sq) {
  const chess = new Chess(curFen());
  const p = chess.get(sq);
  if (!p || p.color !== chess.turn()) return false;
  sel = sq;
  targets = chess.moves({ square: sq, verbose: true }).map((m) => ({ to: m.to, promotion: !!m.promotion }));
  renderBoard();
  return true;
}

async function dropOn(from, to) {
  const t = targets.find((x) => x.to === to);
  if (!t) return;
  let promo = '';
  if (t.promotion) {
    promo = await askPromotion(new Chess(curFen()).turn(), to);
    if (!promo) { sel = null; targets = []; renderBoard(); return; }
  }
  playMove(from + to + promo);
}

// A little column of pieces on the promotion square.
function askPromotion(color, to) {
  return new Promise((resolve) => {
    const { x, y } = squareXY(to);
    const box = document.createElement('div');
    box.className = 'promo';
    box.style.setProperty('--x', x);
    box.style.setProperty('--y', y < 4 ? y : y - 3);
    const order = y < 4 ? ['q', 'n', 'r', 'b'] : ['b', 'r', 'n', 'q'];
    box.innerHTML = order.map((p) => `<button type="button" data-p="${p}" aria-label="${PIECE_NAME[p]}"><i class="pc" style="background-image:url(pieces/${color}${p.toUpperCase()}.svg)"></i></button>`).join('');
    const outside = (e) => { if (!box.contains(e.target)) done(null); };
    const done = (v) => { promoting = false; box.remove(); document.removeEventListener('pointerdown', outside, true); resolve(v); };
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) done(b.dataset.p); });
    $('#board').append(box);
    promoting = true;
    setTimeout(() => document.addEventListener('pointerdown', outside, true));
  });
}

function setTab(t) {
  tab = t;
  for (const b of $('#tabs').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tab === t));
  $('#tab-report').hidden = t !== 'report';
  $('#tab-moves').hidden = t !== 'moves';
  $('#tab-coach').hidden = t !== 'coach';
  $('.panel').dataset.tab = t;
  render();
}

function nextOfMine(test) {
  if (!review) return;
  const n = review.labels.length;
  for (let k = 1; k <= n; k++) {
    const i = (ply - 1 + k) % n;
    if (game.moves[i].color === game.me && test(review.labels[i])) return go(i + 1);
  }
}

function showError(text) {
  stopShuffle();
  const el = $('#error');
  el.textContent = text;
  el.hidden = false;
  $('#progress').hidden = true;
}

// ---------- start ----------
function wire() {
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#retry-all') || !review) return;
    if (PHONE.matches) closeSheet();
    retrying = myMistakes();
    retryNext();
  });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-ply],[data-vply],[data-go],[data-tab],[data-line],.jump');
    if (!t || !game) return;
    // Phones: picking a move in the sheet shows it on the board.
    if (PHONE.matches && t.closest('.panel') && (t.dataset.ply || t.dataset.vply || t.classList.contains('jump'))) closeSheet();
    if (t.dataset.tab) return setTab(t.dataset.tab);
    if (t.classList.contains('jump')) return nextOfMine((l) => l === t.dataset.l);
    if (t.dataset.ply) return go(Number(t.dataset.ply));
    if (t.dataset.vply) return goLine(Number(t.dataset.vply));
    if (t.dataset.line) return playLine(Number(t.dataset.line), Number(t.dataset.n));
    const g = t.dataset.go;
    if (g === 'game') return go(line ? line.from : ply);
    if (g === 'drop') { const back = vply ? line.from : ply; line = null; vply = 0; return go(back); }
    if (g === 'start') return go(0);
    if (g === 'end') return go(game.fens.length - 1);
    step(g === 'next' ? 1 : -1);
  });
  $('#live-toggle').addEventListener('click', () => setEngine(!engineOn));
  // Phones: the action bar at the bottom, and the share button in the coach's card.
  $('#act-show').addEventListener('click', () => { if (game) setEngine(!engineOn); });
  $('#act-best').addEventListener('click', () => { if (game) playBest(); });
  $('#act-skills').addEventListener('click', () => { if (game) openSheet('report'); });
  $('#sheet-x').addEventListener('click', () => { closeSheet(); $('#act-skills').focus({ preventScroll: true }); });
  $('#sheet-scrim').addEventListener('click', closeSheet);
  PHONE.addEventListener('change', () => { if (!game) return; closeSheet(); placeForScreen(); render(); });
  addEventListener('resize', () => { if (game) fitCoach(); });
  $('#coach-share').addEventListener('click', () => $('#share').click());
  $('#flip-menu').addEventListener('click', () => { $('#flip').click(); $('#opts').open = false; });
  const sound = $('#sound');
  const showSound = () => { sound.setAttribute('aria-pressed', String(!isMuted())); sound.title = isMuted() ? 'Sound off (M)' : 'Sound on (M)'; };
  sound.addEventListener('click', () => { setMuted(!isMuted()); showSound(); if (!isMuted()) play('move'); });
  showSound();
  stats = moveStats({
    name: 'review',
    play: (uci) => playMove(uci),
    hover(uci) { pointed = uci; if (game && !input.dragging) renderBoard(); },
  });
  input = boardInput($('#board'), {
    squareAt,
    selected: () => sel,
    pick: (sq) => { if (!game) return false; if (shuffle) { stopShuffle(); renderBoard(); } return pick(sq); },
    isTarget: (sq) => targets.some((t) => t.to === sq),
    move: (from, to) => { dropOn(from, to); },
    clear: () => { if (sel) { sel = null; targets = []; renderBoard(); } },
    redraw: () => renderBoard(),
  });
  $('#next-bad').addEventListener('click', () => nextOfMine((l) => BAD.has(l)));
  // The analysis board gets the game (with any tried line in place of the
  // rest of it) and opens on the position shown here.
  $('#to-analysis').addEventListener('click', (e) => {
    if (!game) return;
    const moves = vply ? game.moves.slice(0, line.from).concat(line.moves) : game.moves;
    let n = newTree(game.fens[0]);
    const root = n;
    for (const m of moves) n = playOn(n, m.uci) || n;
    const pgn = toPgn(root, { White: game.headers.White || '?', Black: game.headers.Black || '?' });
    const at = vply ? line.from + vply : ply;
    e.currentTarget.href = `analysis.html#${new URLSearchParams({ pgn, ply: at, flip: flipped ? '1' : '0' })}`;
  });
  $('#flip').addEventListener('click', () => { flipped = !flipped; render(); });
  $('#depth').addEventListener('change', analyse);
  $('#engine').addEventListener('change', analyse);
  $('#graph').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    go(Math.round(((e.clientX - r.left) / r.width) * (game.fens.length - 1)));
  });
  $('#note').addEventListener('click', (e) => {
    if (!review || vply) return;
    if (e.target.closest('#why-quiz')) return startQuiz(ply - 1);
    if (e.target.closest('#why-giveup')) { const i = demo.i; const say = 'Here’s the move.'; stopDemo(); startDemo(i, betterLine(i), say); demo.after = retryNext; return; }
    if (!e.target.closest('#why-play')) return;
    if (demo) { stopDemo(); render(); } else startDemo(ply - 1);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('select, input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!game) return;
    const keys = {
      ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => go(0), End: () => go(game.fens.length - 1),
      f: () => $('#flip').click(), n: () => $('#next-bad').click(), m: () => $('#sound').click(), v: () => $('#coach-voice').click(),
      Escape: () => { if (stopDemo()) return render(); closeSheet(); sel = null; targets = []; renderBoard(); },
    };
    const fn = keys[e.key];
    if (fn) { e.preventDefault(); fn(); }
  });
}

function renderHead() {
  const h = game.headers;
  const opp = game.me === 'w' ? h.Black : h.White;
  const r = h.Result;
  const won = (r === '1-0' && game.me === 'w') || (r === '0-1' && game.me === 'b');
  const lost = (r === '1-0' && game.me === 'b') || (r === '0-1' && game.me === 'w');
  // The name in its own element: the Uzbek page reads the words around it as one line.
  $('#title').innerHTML = won ? `You beat <span>${esc(opp)}</span>` : lost ? `You lost to <span class="n-lost">${esc(opp)}</span>` : r === '1/2-1/2' ? `You drew with <span>${esc(opp)}</span>` : `You vs <span>${esc(opp)}</span>`;
  document.title = `${tr(won ? 'You beat {o}' : lost ? 'You lost to {o}' : r === '1/2-1/2' ? 'You drew with {o}' : 'You vs {o}', { o: opp })} · Shohmot`;
  const bits = [SITE];
  const date = (h.UTCDate || h.Date || '').replace(/\./g, '-');
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) bits.push(new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }));
  if (h.TimeControl) bits.push(timeControl(h.TimeControl));
  if (game.opening) bits.push(`${game.opening.name}${game.opening.eco ? ` (${game.opening.eco})` : ''}`);
  if (h.Termination && /won|drawn|abandon/i.test(h.Termination)) bits.push(h.Termination);
  $('#meta').textContent = bits.join(' · ');
}

function timeControl(tc) {
  if (tc.includes('/')) return 'Daily';
  // Seconds plus increment, e.g. "180+2" -> "3+2", "60" -> "1 min".
  const [base, inc] = tc.split('+').map(Number);
  if (Number.isNaN(base)) return tc;
  if (!inc) return base >= 60 ? `${base / 60} min` : `${base} sec`;
  return `${base >= 60 || base === 0 ? base / 60 : `${base}s`}+${inc}`;
}

async function main() {
  wire();
  wireCoach();
  wireBlink();
  wireFil();
  wirePaste();
  wireShare();
  if (!PGN && (!PLATFORM || !GAME_ID || (!USERNAME && PLATFORM !== 'lichess'))) {
    $('#title').textContent = 'Free chess game review';
    document.querySelector('main.review').classList.add('pasting');
    $('#paste').hidden = false;
    $('#paste-text').focus();
    return;
  }
  // The page's own heading is for search engines; a game link shows this until the game is in.
  $('#title').textContent = 'Loading the game…';
  const savedDepth = store.get('shohmot-review-depth');
  if (savedDepth && $('#depth').querySelector(`option[value="${savedDepth}"]`)) $('#depth').value = String(savedDepth);
  $('#depth').addEventListener('change', () => store.set('shohmot-review-depth', Number($('#depth').value)));
  // The full engine is the most accurate, but it's a 99 MB download and slow,
  // so everyone starts on lite unless they picked full themselves.
  const savedEngine = store.get('shohmot-review-engine');
  $('#engine').value = savedEngine || 'lite';
  $('#engine').addEventListener('change', () => store.set('shohmot-review-engine', $('#engine').value));

  let data;
  if (PGN) {
    // A pasted game: work out where it's from for the accuracy scale and the link.
    const site = /\[Site "([^"]*)"\]/.exec(PGN);
    const lichess = site && /lichess/i.test(site[1]);
    PLATFORM = lichess ? 'lichess' : 'chesscom';
    SITE = lichess ? 'Lichess' : site && /chess\.com/i.test(site[1]) ? 'Chess.com' : 'PGN';
    GAME_ID = `pgn-${hashText(PGN)}`;
    const url = (/\[Link "([^"]*)"\]/.exec(PGN) || site || [])[1];
    data = { pgn: PGN, url: /^https:\/\/(www\.)?(lichess\.org|chess\.com)\//.test(url || '') ? url : null };
  } else {
    try {
      const qs = new URLSearchParams({ platform: PLATFORM, username: USERNAME, id: GAME_ID, end: params.get('t') || '' });
      const res = await fetch(`/api/game?${qs}`);
      data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    } catch (err) {
      $('#title').textContent = 'Could not load this game';
      return showError(err.message);
    }
  }
  try {
    game = buildGame(data.pgn);
  } catch {
    $('#title').textContent = 'Could not read this game';
    return showError('Only standard chess games can be reviewed.');
  }
  // Whose rating scale the PGN's Elo is on (label.mjs reads Chess.com ratings
  // on Lichess's scale for the expected-points curve); unknown for a bare PGN.
  game.platform = SITE === 'PGN' ? null : PLATFORM;
  if (!game.moves.length) {
    $('#title').textContent = 'Nothing to review';
    return showError('This game has no moves.');
  }
  official = data.official || null;
  const link = $('#site-link');
  if (data.url) {
    link.href = data.url;
    link.textContent = `Open on ${SITE === 'PGN' ? 'site' : SITE}`;
    link.hidden = false;
  }

  try {
    applyBook(await fetch('/openings.json').then((r) => r.json()));
  } catch {
    game.bookPlies = 0;
  }
  flipped = game.me === 'b';
  // ?ply=N opens the game at that move (links from the brilliant-move list).
  ply = Math.min(game.fens.length - 1, Math.max(0, Number(params.get('ply')) || 0));
  renderHead();
  document.body.classList.add('rv-app');
  placeForScreen();
  $('#mstrip').hidden = false;
  $('#actbar').hidden = false;
  $('#grid').hidden = false;
  $('#panel-game').hidden = false;
  tab = 'coach'; // Fischer greets you while Stockfish works
  $('.panel').dataset.tab = 'coach';
  $('#tab-report').hidden = true;
  $('#tab-coach').hidden = false;
  for (const b of $('#tabs').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tab === 'coach'));
  fil.greet();
  render();
  analyse();
}

// ---------- paste a game ----------
function hashText(t) {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function wirePaste() {
  $('#paste').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#paste-error');
    err.hidden = true;
    const out = await reviewUrlFor($('#paste-text').value, $('#paste-side').value);
    if (out.url) return openReview(out.url);
    err.textContent = out.error;
    err.hidden = false;
  });
}

// ---------- share ----------
function wireShare() {
  $('#copy-link').addEventListener('click', async () => {
    let url = location.href;
    if (PLATFORM === 'lichess' && GAME_ID && !PGN) {
      const qs = new URLSearchParams({ p: 'lichess', id: GAME_ID, side: game.me });
      url = `${location.origin}/review.html?${qs}`;
    }
    const btn = $('#copy-link');
    const label = (text) => { btn.setAttribute('aria-label', text); btn.title = text; };
    try { await navigator.clipboard.writeText(url); btn.classList.add('done'); label('Link copied'); } catch { prompt('Copy this link:', url); }
    setTimeout(() => { btn.classList.remove('done'); label('Copy link'); }, 2500);
  });
  $('#share').addEventListener('click', async () => {
    if (!review) return;
    const btn = $('#share');
    btn.disabled = true;
    try {
      const me = game.me;
      const opp = me === 'w' ? 'b' : 'w';
      const count = (l) => review.labels.filter((x, i) => x === l && game.moves[i].color === me).length;
      // Show the board at your first brilliant move, else where the game ended.
      const bril = review.labels.findIndex((l, i) => l === 'brilliant' && game.moves[i].color === me);
      const at = bril >= 0 ? bril + 1 : game.fens.length - 1;
      const blob = await shareCard({
        title: $('#title').textContent,
        meta: $('#meta').textContent,
        you: { name: (me === 'w' ? game.headers.White : game.headers.Black) || 'You', acc: review.accuracy[me] },
        them: { name: (opp === 'w' ? game.headers.White : game.headers.Black) || 'Opponent', acc: review.accuracy[opp] },
        counts: ['brilliant', 'great', 'best', 'mistake', 'blunder'].map((l) => ({ l, name: LABELS[l].name, mark: LABELS[l].mark, n: count(l) })),
        fen: game.fens[at],
        last: at ? game.moves[at - 1] : null,
        flip: me === 'b',
        caption: bril >= 0 ? `${moveNumber(bril)} ${game.moves[bril].san}!!` : 'Final position',
        site: location.host,
      });
      const file = new File([blob], 'shohmot-review.png', { type: 'image/png' });
      track('review_shared');
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: $('#title').textContent, text: `My game review on Shohmot` }).catch(() => {});
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'shohmot-review.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } finally {
      btn.disabled = false;
    }
  });
}

main();
