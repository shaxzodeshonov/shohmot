#!/usr/bin/env node
// Renders an Instagram reel (1080x1920 MP4) from a reel spec.
//
//   node tools/reels/render.mjs tools/reels/specs/sample-blunder-uz.json
//
// Writes tools/reels/out/<id>/reel.mp4, cover.jpg, caption.txt and spec.json.
// Needs ffmpeg built with librsvg (most builds are) on the PATH. Every move
// lands with the app's own made-in-code "Thock" sound (web/scripts/review/sound.mjs).
// Add --music <file> (or "music" in the spec) for a quiet background track you
// have the rights to. Nothing is uploaded or posted: publishing is publish.mjs,
// and it needs an approval first.

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { START_FEN, parseFen, applyUci, isUci, squareXY } from './board.mjs';
import { buildBank } from '../../web/scripts/review/sound.mjs';
import { buildTableTimeline } from './table.mjs';
import { narrate } from './voice.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const FPS = 30;
const W = 1080;
const H = 1920;

// Shohmot's dark theme (web/styles/site.css).
const C = {
  bg: '#0d1712', glow: '#183226', ink: '#f2edd8', muted: '#a8b8aa', line: '#2f4c3d',
  accent: '#6cd49a', accentInk: '#04240f', light: '#e9e4cc', dark: '#7a9a83',
  last: 'rgba(240, 214, 92, 0.55)', bad: 'rgba(226, 74, 52, 0.62)', good: 'rgba(108, 212, 154, 0.55)',
  red: '#ef6a52', word: '#f5b820', box: '#f7f3e3', boxInk: '#14201a', ring: '#f5b820',
};
const FONT = "Inter, 'Onest', 'Helvetica Neue', Arial, sans-serif";

const BOARD = { x: 60, y: 560, size: 960 };
const EYES = { mode: 'kings' };
const SQ = BOARD.size / 8;

// ---------- spec ----------

export function validateSpec(spec) {
  const problems = [];
  if (!spec || typeof spec !== 'object') return ['The spec is not an object.'];
  if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(spec.id || '')) problems.push('id: use 3 to 64 lowercase letters, digits and dashes.');
  if (!['uz', 'ru', 'en'].includes(spec.lang)) problems.push('lang: uz, ru or en.');
  if (spec.style && !['flat', 'table'].includes(spec.style)) problems.push('style: flat or table.');
  if (spec.sounds && !['lichess', 'shohmot'].includes(spec.sounds)) problems.push('sounds: lichess or shohmot.');
  for (const key of ['moves', 'right.line', 'wrong.line']) {
    const value = key.split('.').reduce((o, k) => o?.[k], spec);
    if (value !== undefined && (!Array.isArray(value) || !value.every(isUci))) problems.push(`${key}: a list of UCI moves like "e2e4".`);
  }
  if (!spec.right || !isUci(spec.right.move)) problems.push('right.move: the best move in UCI.');
  if (spec.wrong && !isUci(spec.wrong.move)) problems.push('wrong.move: the move that was played, in UCI.');
  if (!spec.text || !spec.text.hook || !spec.text.question || !spec.text.right) problems.push('text.hook, text.question and text.right are needed.');
  if (spec.wrong && !spec.text?.wrong) problems.push('text.wrong is needed when the spec has a wrong move.');
  if (!spec.caption || spec.caption.length > 2200) problems.push('caption: needed, at most 2,200 characters (Instagram\'s limit).');
  if (problems.length) return problems;
  try {
    let pos = parseFen(spec.fen || START_FEN);
    for (const m of spec.moves || []) pos = applyUci(pos, m).position;
    if (spec.wrong) { let p = applyUci(pos, spec.wrong.move).position; for (const m of spec.wrong.line || []) p = applyUci(p, m).position; }
    let p = applyUci(pos, spec.right.move).position; for (const m of spec.right.line || []) p = applyUci(p, m).position;
  } catch (err) { problems.push(`moves: ${err.message}`); }
  return problems;
}

// ---------- drawing ----------

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function wrap(text, size, maxWidth) {
  const perLine = Math.max(8, Math.floor(maxWidth / (size * 0.54)));
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if ((line + ' ' + word).trim().length > perLine && line) { lines.push(line); line = word; } else line = (line + ' ' + word).trim();
    }
    lines.push(line);
  }
  return lines;
}

function textBlock(text, { x = W / 2, y, size = 60, weight = 800, fill = C.ink, maxWidth = 940, anchor = 'middle', lineHeight = 1.18, opacity = 1 }) {
  const lines = wrap(text, size, maxWidth);
  return lines.map((l, i) => `<text x="${x}" y="${y + i * size * lineHeight}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" opacity="${opacity}">${esc(l)}</text>`).join('');
}

function loadPieces() {
  const dir = join(ROOT, 'public', 'pieces');
  return ['w', 'b'].flatMap((c) => ['K', 'Q', 'R', 'B', 'N', 'P'].map((p) => {
    const raw = readFileSync(join(dir, `${c}${p}.svg`), 'utf8');
    const inner = raw.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    return `<symbol id="${c}${p}" viewBox="0 0 45 45">${inner}</symbol>`;
  })).join('');
}

const center = (square, flipped) => {
  const { col, row } = squareXY(square, flipped);
  return { x: BOARD.x + col * SQ + SQ / 2, y: BOARD.y + row * SQ + SQ / 2 };
};

function arrow(from, to, flipped, color) {
  const a = center(from, flipped); const b = center(to, flipped);
  const dx = b.x - a.x; const dy = b.y - a.y; const len = Math.hypot(dx, dy);
  const ux = dx / len; const uy = dy / len; const head = 46; const half = 30;
  const ex = b.x - ux * head; const ey = b.y - uy * head;
  return `<g opacity="0.92"><line x1="${a.x}" y1="${a.y}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="26" stroke-linecap="round"/>`
    + `<polygon points="${b.x},${b.y} ${ex - uy * half},${ey + ux * half} ${ex + uy * half},${ey - ux * half}" fill="${color}"/></g>`;
}

// Two cartoon eyes on a piece, so the pieces read as characters.
function pieceEyes(x, y, piece) {
  const top = { K: 0.43, Q: 0.43, R: 0.45, B: 0.42, N: 0.36, P: 0.42 }[piece[1]] ?? 0.42;
  const cx = x + SQ / 2 + (piece[1] === 'N' ? -SQ * 0.06 : 0); const cy = y + SQ * top;
  const rx = SQ * 0.1; const ry = SQ * 0.13; const gap = SQ * 0.11;
  const eye = (ex) => `<ellipse cx="${ex}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" stroke="#111" stroke-width="2.5"/><circle cx="${ex + rx * 0.15}" cy="${cy + ry * 0.2}" r="${rx * 0.55}" fill="#111"/><circle cx="${ex + rx * 0.35}" cy="${cy - ry * 0.05}" r="${rx * 0.18}" fill="#fff"/>`;
  return eye(cx - gap) + eye(cx + gap);
}

function drawBoard({ position, flipped, highlights = [], arrows = [], moving = null, badge = null, eyes = EYES.mode }) {
  let s = `<rect x="${BOARD.x - 10}" y="${BOARD.y - 10}" width="${BOARD.size + 20}" height="${BOARD.size + 20}" rx="18" fill="${C.line}"/>`;
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    s += `<rect x="${BOARD.x + col * SQ}" y="${BOARD.y + row * SQ}" width="${SQ}" height="${SQ}" fill="${(row + col) % 2 ? C.dark : C.light}"/>`;
  }
  for (const h of highlights) {
    const { col, row } = squareXY(h.square, flipped);
    s += `<rect x="${BOARD.x + col * SQ}" y="${BOARD.y + row * SQ}" width="${SQ}" height="${SQ}" fill="${h.color}"/>`;
  }
  const hidden = new Set(moving ? moving.map((m) => m.to) : []);
  for (const [square, piece] of Object.entries(position.squares)) {
    if (hidden.has(square)) continue;
    const { col, row } = squareXY(square, flipped);
    s += `<use href="#${piece}" x="${BOARD.x + col * SQ + 4}" y="${BOARD.y + row * SQ + 4}" width="${SQ - 8}" height="${SQ - 8}"/>`;
    if (eyes === 'all' || (eyes === 'kings' && piece[1] === 'K')) s += pieceEyes(BOARD.x + col * SQ, BOARD.y + row * SQ, piece);
  }
  for (const m of moving || []) {
    const a = center(m.from, flipped); const b = center(m.to, flipped);
    const x = a.x + (b.x - a.x) * m.t - SQ / 2 + 4; const y = a.y + (b.y - a.y) * m.t - SQ / 2 + 4;
    s += `<use href="#${m.piece}" x="${x}" y="${y}" width="${SQ - 8}" height="${SQ - 8}"/>`;
  }
  for (const a of arrows) s += arrow(a.from, a.to, flipped, a.color);
  if (badge) {
    const c = center(badge.square, flipped);
    s += `<ellipse cx="${c.x}" cy="${c.y + SQ * 0.06}" rx="${SQ * 0.62}" ry="${SQ * 0.56}" fill="none" stroke="${badge.color}" stroke-width="9" opacity="0.9"/>`;
    s += `<g><circle cx="${c.x + SQ * 0.38}" cy="${c.y - SQ * 0.38}" r="40" fill="${badge.color}" stroke="${C.bg}" stroke-width="6"/>`
      + `<text x="${c.x + SQ * 0.38}" y="${c.y - SQ * 0.38 + 15}" font-family="${FONT}" font-size="40" font-weight="900" fill="#fff" text-anchor="middle">${esc(badge.text)}</text></g>`;
  }
  return s;
}

// Word-by-word captions: a few words at a time, each in its own box, the word
// being said in colour. WORD_S is how long each word stays lit.
const WORD_S = 0.3;
function captionSvg(text, active, hl) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const size = 62; const pad = 16; const gap = 12; const h = size + 30; const maxW = 960;
  const width = (w) => w.length * size * 0.66 + pad * 2;
  const chunks = [];
  let cur = [];
  words.forEach((w, i) => {
    const lineW = cur.reduce((a, j) => a + width(words[j]) + gap, 0) + width(w);
    if (cur.length && (cur.length >= 3 || lineW > maxW || /[.?!:]$/.test(words[cur[cur.length - 1]]))) { chunks.push(cur); cur = []; }
    cur.push(i);
  });
  if (cur.length) chunks.push(cur);
  const idx = Math.min(active, words.length - 1);
  const chunk = chunks.find((c) => c.includes(idx)) || chunks[chunks.length - 1];
  const total = chunk.reduce((a, j) => a + width(words[j]), 0) + gap * (chunk.length - 1);
  let x = (W - total) / 2; const y = 300;
  let out = '';
  for (const j of chunk) {
    const w = width(words[j]); const on = j === idx;
    out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${on ? hl : C.box}"/>`
      + `<text x="${x + w / 2}" y="${y + h / 2 + size * 0.35}" font-family="${FONT}" font-size="${size}" font-weight="900" fill="${C.boxInk}" text-anchor="middle">${esc(words[j])}</text>`;
    x += w + gap;
  }
  return out;
}

function frameSvg(defs, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
    + `<defs>${defs}<radialGradient id="glow" cx="50%" cy="30%" r="75%"><stop offset="0" stop-color="${C.glow}"/><stop offset="1" stop-color="${C.bg}"/></radialGradient></defs>`
    + `<rect width="${W}" height="${H}" fill="url(#glow)"/>${body}</svg>`;
}

function chrome(label) {
  // Logo mark from docs/images/logo.svg, scaled, plus the wordmark and a label pill.
  const logo = `<g transform="translate(60 120) scale(2.6)"><g fill="${C.accent}"><rect x="5" y="5" width="22" height="22" rx="2.6"/><rect x="5" y="5" width="22" height="22" rx="2.6" transform="rotate(45 16 16)"/></g></g>`;
  const word = `<text x="160" y="186" font-family="${FONT}" font-size="50" font-weight="800" fill="${C.ink}">Shohmot</text>`;
  const pillW = Math.max(220, label.length * 24 + 64);
  const pill = `<g><rect x="${W - 60 - pillW}" y="138" width="${pillW}" height="66" rx="33" fill="${C.accent}"/>`
    + `<text x="${W - 60 - pillW / 2}" y="183" font-family="${FONT}" font-size="30" font-weight="800" fill="${C.accentInk}" text-anchor="middle" letter-spacing="2">${esc(label.toUpperCase())}</text></g>`;
  return logo + word + pill;
}

// ---------- timeline ----------

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export function buildTimeline(spec) {
  EYES.mode = spec.eyes || 'kings'; // 'kings', 'all' or 'none'
  const flipped = spec.flip ?? false;
  const fen = spec.fen || START_FEN;
  const moves = spec.moves || [];
  const showFrom = Math.max(0, moves.length - (spec.replayLast ?? 6));
  let pos = parseFen(fen);
  for (const m of moves.slice(0, showFrom)) pos = applyUci(pos, m).position;

  const t = spec.text;
  const frames = []; // each: { n (how many frames), body (svg) }, drawn now so later moves can't leak in
  const hold = (seconds, draw) => frames.push({ n: Math.round(seconds * FPS), body: draw() });
  const slide = (position, move, top, extra = {}) => {
    const r = applyUci(position, move);
    const n = Math.round(0.3 * FPS);
    for (let i = 1; i <= n; i++) {
      const k = ease(i / n);
      const moving = [{ from: r.from, to: r.to, piece: r.piece, t: k }];
      if (r.rookMove) moving.push({ from: r.rookMove.from, to: r.rookMove.to, piece: r.piece[0] + 'R', t: k });
      const shown = { squares: { ...r.position.squares }, turn: r.position.turn };
      if (r.captured && i < n) shown.squares[r.to] = r.captured; // keep the captured piece until the mover lands
      const sound = i === n ? (r.rookMove ? 'castle' : move.length === 5 ? 'promote' : r.captured ? 'capture' : 'move') : null;
      frames.push({ n: 1, sound, body: top() + drawBoard({ position: shown, flipped, moving: i < n ? moving : null, highlights: [{ square: r.from, color: C.last }, { square: r.to, color: C.last }], ...extra }) });
    }
    return r;
  };

  const label = t.label || { uz: 'Kun xatosi', ru: 'Ошибка дня', en: 'Blunder of the day' }[spec.lang];
  // The caption goes in as a marker; render() swaps it for word-by-word boxes,
  // timed from when that caption first appears.
  const header = (line, opts = {}) => () => chrome(label) + `<!--CAP:${Buffer.from(JSON.stringify({ text: line, hl: opts.hl || C.word })).toString('base64')}-->`;
  const footer = (line) => (line ? textBlock(line, { y: 1640, size: 40, weight: 600, fill: C.muted }) : '');

  // 1. Hook over the starting position.
  hold(1.6, () => header(t.hook)() + drawBoard({ position: pos, flipped }) + footer(spec.players));
  // 2. Replay the last moves.
  let last = null;
  for (const m of moves.slice(showFrom)) {
    last = slide(pos, m, header(t.hook), {});
    pos = last.position;
    hold(0.25, () => header(t.hook)() + drawBoard({ position: pos, flipped, highlights: [{ square: last.from, color: C.last }, { square: last.to, color: C.last }] }) + footer(spec.players));
  }
  const keyPos = pos;
  const keyLast = last;
  const keyMarks = keyLast ? [{ square: keyLast.from, color: C.last }, { square: keyLast.to, color: C.last }] : [];
  // 3. The question, with a 3-2-1 countdown.
  for (const n of [3, 2, 1]) {
    hold(1, () => header(t.question)() + drawBoard({ position: keyPos, flipped, highlights: keyMarks })
      + `<g><circle cx="${W / 2}" cy="1660" r="70" fill="none" stroke="${C.accent}" stroke-width="10"/><text x="${W / 2}" y="1688" font-family="${FONT}" font-size="80" font-weight="900" fill="${C.ink}" text-anchor="middle">${n}</text></g>`);
  }
  // 4. What was played, and what it cost.
  if (spec.wrong) {
    let p = keyPos;
    const r = slide(p, spec.wrong.move, header(t.question), {});
    p = r.position;
    const bad = [{ square: r.from, color: C.bad }, { square: r.to, color: C.bad }];
    hold(1.4, () => header(t.wrong, { hl: C.red })() + drawBoard({ position: p, flipped, highlights: bad, badge: { square: r.to, text: '??', color: C.red } }) + footer(spec.wrong.eval));
    for (const m of spec.wrong.line || []) {
      const rr = slide(p, m, header(t.wrong, { hl: C.red }), {});
      p = rr.position;
      hold(0.5, () => header(t.wrong, { hl: C.red })() + drawBoard({ position: p, flipped, highlights: [{ square: rr.from, color: C.bad }, { square: rr.to, color: C.bad }] }) + footer(spec.wrong.eval));
    }
    hold(1.2, () => header(t.wrong, { hl: C.red })() + drawBoard({ position: p, flipped }) + footer(spec.wrong.eval));
  }
  // 5. The right move: arrow first, then the line.
  const rf = spec.right.move.slice(0, 2); const rt = spec.right.move.slice(2, 4);
  hold(1.6, () => header(t.right, { hl: C.accent })() + drawBoard({ position: keyPos, flipped, highlights: keyMarks, arrows: [{ from: rf, to: rt, color: C.accent }] }) + footer(spec.right.eval));
  let p = keyPos;
  const r = slide(p, spec.right.move, header(t.right, { hl: C.accent }), {});
  p = r.position;
  hold(0.8, () => header(t.right, { hl: C.accent })() + drawBoard({ position: p, flipped, highlights: [{ square: r.from, color: C.good }, { square: r.to, color: C.good }], badge: { square: r.to, text: spec.right.badge || '!', color: '#1f9e95' } }) + footer(spec.right.eval));
  for (const m of spec.right.line || []) {
    const rr = slide(p, m, header(t.right, { hl: C.accent }), {});
    p = rr.position;
    hold(0.5, () => header(t.right, { hl: C.accent })() + drawBoard({ position: p, flipped, highlights: [{ square: rr.from, color: C.good }, { square: rr.to, color: C.good }] }) + footer(spec.right.eval));
  }
  hold(1.0, () => header(t.right, { hl: C.accent })() + drawBoard({ position: p, flipped }) + footer(spec.right.eval));
  // 6. Call to action.
  const cta = t.cta || { uz: "Har bir xatoingizni Shohmot topadi va mashq qildiradi.", ru: 'Shohmot найдёт каждую вашу ошибку и даст её отработать.', en: 'Shohmot finds every mistake you make and drills it.' }[spec.lang];
  const sub = t.ctaSub || { uz: 'Bepul. Chess.com va Lichess uchun.', ru: 'Бесплатно. Для Chess.com и Lichess.', en: 'Free. For Chess.com and Lichess.' }[spec.lang];
  frames.push({ n: 0, sound: 'end', body: '' });
  hold(2.6, () => chrome(label)
    + `<g transform="translate(${W / 2 - 150} 520) scale(9.4)"><g fill="${C.accent}"><rect x="5" y="5" width="22" height="22" rx="2.6"/><rect x="5" y="5" width="22" height="22" rx="2.6" transform="rotate(45 16 16)"/></g></g>`
      + textBlock(cta, { y: 1020, size: 66 }) + textBlock(sub, { y: 1300, size: 44, weight: 600, fill: C.muted })
      + `<g><rect x="${W / 2 - 280}" y="1420" width="560" height="120" rx="60" fill="${C.accent}"/><text x="${W / 2}" y="1500" font-family="${FONT}" font-size="58" font-weight="900" fill="${C.accentInk}" text-anchor="middle">shohmot.app</text></g>`);
  return frames;
}

// ---------- output ----------

function run(cmd, args) {
  const res = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`${cmd} failed:\n${(res.stderr || '').slice(-2000)}`);
  return res.stdout;
}

export async function render(specPath, { outRoot = join(HERE, 'out'), musicPath = null, voice = null } = {}) {
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  const problems = validateSpec(spec);
  if (problems.length) throw new Error(`The reel spec has problems:\n- ${problems.join('\n- ')}`);
  const outDir = join(outRoot, spec.id);
  const frameDir = join(outDir, 'frames');
  if (existsSync(join(outDir, 'approved.json'))) throw new Error(`${spec.id} is already approved. Give the new version a new id, so the approval can't cover a changed video.`);
  rmSync(frameDir, { recursive: true, force: true });
  mkdirSync(frameDir, { recursive: true });

  const defs = loadPieces();
  let voiceMap = null;
  const files = spec.voice?.files || {};
  const provider = voice || (spec.voice ? spec.voice.provider || (Object.keys(files).length ? 'files' : 'elevenlabs') : null);
  const rec = (k) => (files[k] ? resolve(dirname(specPath), files[k]) : undefined);
  if (provider) {
    if (spec.style !== 'table') throw new Error('The voiceover works with "style": "table".');
    const t = spec.text; const o = spec.voice?.spoken || {};
    const cta = t.cta || { uz: "Har bir xatoingizni Shohmot topadi va mashq qildiradi.", ru: 'Shohmot найдёт каждую вашу ошибку и даст её отработать.', en: 'Shohmot finds every mistake you make and drills it.' }[spec.lang];
    voiceMap = await narrate([
      { text: t.hook, spoken: o.hook, file: rec('hook') }, { text: t.question, spoken: o.question, file: rec('question') }, spec.wrong && { text: t.wrong, spoken: o.wrong, file: rec('wrong') },
      { text: t.right, spoken: o.right, file: rec('right') }, { text: cta, spoken: o.cta, file: rec('cta') },
    ], { lang: spec.lang, provider });
  }
  const captionMarker = (text, hl) => `<!--CAP:${Buffer.from(JSON.stringify({ text, hl: hl || C.word, times: voiceMap?.get(text)?.times })).toString('base64')}-->`;
  const timeline = spec.style === 'table'
    ? buildTableTimeline(spec, { C, FONT, esc, W, H, FPS, chrome, textBlock, captionMarker, voice: voiceMap })
    : buildTimeline(spec);
  let index = 0;
  let coverIndex = null;
  const sounds = [];
  let capKey = null;
  let capStart = 0;
  for (const f of timeline) {
    if (f.sound) sounds.push(typeof f.sound === 'string' ? { at: index / FPS, kind: f.sound } : { at: index / FPS, voice: f.sound.voice });
    if (!f.n) continue;
    const m = /<!--CAP:([A-Za-z0-9+/=]+)-->/.exec(f.body);
    if (m && m[1] !== capKey) { capKey = m[1]; capStart = index; }
    const cap = m ? JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')) : null;
    for (let i = 0; i < f.n; i++) {
      const elapsed = (index - capStart) / FPS;
      const active = cap?.times ? Math.max(0, cap.times.filter((x) => x <= elapsed).length - 1) : Math.floor(elapsed / WORD_S);
      const body = cap ? f.body.replace(m[0], captionSvg(cap.text, active, cap.hl)) : f.body;
      writeFileSync(join(frameDir, `${String(index).padStart(5, '0')}.svg`), frameSvg(defs, body));
      index += 1;
    }
    if (coverIndex === null && index > 4 * FPS) coverIndex = index - 1; // a frame from the question
  }
  const seconds = index / FPS;
  const wav = join(frameDir, 'moves.wav');
  const soundSet = spec.sounds || 'lichess';
  writeFileSync(wav, soundTrack(sounds, seconds, 48000, voiceMap, soundSet));
  const music = musicPath ? resolve(musicPath) : spec.music ? resolve(dirname(specPath), spec.music) : null;
  if (music && !existsSync(music)) throw new Error(`Music file not found: ${music}`);
  const audioIn = ['-i', wav, ...(music ? ['-stream_loop', '-1', '-i', music] : [])];
  const audioFilter = music
    ? ['-filter_complex', `[2:a]aresample=44100,volume=0.22,afade=t=out:st=${Math.max(0, seconds - 1.5).toFixed(2)}:d=1.5[m];[1:a]aresample=44100[s];[s][m]amix=inputs=2:duration=first:normalize=0[a]`, '-map', '0:v', '-map', '[a]']
    : ['-map', '0:v', '-map', '1:a', '-ar', '44100'];
  const mp4 = join(outDir, 'reel.mp4');
  run('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frameDir, '%05d.svg'), ...audioIn, ...audioFilter,
    '-t', seconds.toFixed(3), '-ac', '2',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-r', String(FPS), '-g', String(FPS * 2), '-x264-params', 'open-gop=0',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', mp4]);
  run('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(frameDir, `${String(coverIndex ?? 0).padStart(5, '0')}.svg`), '-q:v', '3', join(outDir, 'cover.jpg')]);
  rmSync(frameDir, { recursive: true, force: true });
  writeFileSync(join(outDir, 'caption.txt'), spec.caption.trim() + (soundSet === 'lichess' ? `\n\n${LICHESS_CREDIT}` : '') + '\n');
  writeFileSync(join(outDir, 'spec.json'), JSON.stringify(spec, null, 2) + '\n');
  return { outDir, seconds, music: !!music, voice: provider };
}

// Lichess's "SFX" set (AGPLv3+, by Enigmahack), credited in the caption.
const LICHESS_FILES = { move: 'Move', capture: 'Capture', castle: 'Move', promote: 'Move', check: 'Check', end: 'Victory' };
export const LICHESS_CREDIT = 'Move sounds: Enigmahack for lichess.org (AGPL-3.0)';
function lichessBank(sr) {
  const bank = {};
  for (const [kind, name] of Object.entries(LICHESS_FILES)) {
    const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', join(HERE, 'sounds', 'lichess-sfx', `${name}.mp3`), '-f', 'f32le', '-ac', '1', '-ar', String(sr), '-'], { maxBuffer: 1 << 26 }).stdout;
    const data = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4).slice();
    bank[kind] = [{ getChannelData: () => data }];
  }
  return bank;
}

// The move sounds as a 48 kHz mono 16-bit WAV, the length of the video.
export function soundTrack(sounds, seconds, sr = 48000, voiceMap = null, soundSet = 'lichess') {
  const ctx = { sampleRate: sr, createBuffer: (_ch, len) => { const d = new Float32Array(len); return { getChannelData: () => d }; } };
  const bank = soundSet === 'lichess' ? lichessBank(sr) : buildBank(ctx);
  const out = new Float32Array(Math.ceil(seconds * sr));
  sounds.forEach((s, i) => {
    if (s.voice) {
      const v = voiceMap?.get(s.voice); if (!v) return;
      const start = Math.floor(s.at * sr);
      for (let j = 0; j < v.samples.length && start + j < out.length; j++) out[start + j] += v.samples[j] * 0.95;
      return;
    }
    const takes = bank[s.kind];
    if (!takes) return;
    const data = takes[i % takes.length].getChannelData(0);
    const start = Math.floor(s.at * sr);
    const g = voiceMap ? 0.55 : 1;
    for (let j = 0; j < data.length && start + j < out.length; j++) out[start + j] += data[j] * g;
  });
  const buf = Buffer.alloc(44 + out.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + out.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(out.length * 2, 40);
  for (let i = 0; i < out.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i])) * 32767), 44 + i * 2);
  return buf;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const mi = args.indexOf('--music');
  const musicPath = mi >= 0 ? args.splice(mi, 2)[1] : null;
  const vi = args.indexOf('--voice');
  let voice = null;
  if (vi >= 0) { const next = args[vi + 1]; voice = next === 'flite' || next === 'elevenlabs' ? next : 'elevenlabs'; args.splice(vi, voice === next ? 2 : 1); }
  if (!args.length) { console.error('Usage: node tools/reels/render.mjs <spec.json> [more.json] [--music <file you have the rights to>] [--voice [elevenlabs|flite]]'); process.exit(2); }
  for (const s of args) {
    const { outDir, seconds, music, voice: v } = await render(s, { musicPath, voice });
    console.log(`Rendered ${outDir}/reel.mp4 (${seconds.toFixed(1)} s, move sounds${v ? `, ${v} voice` : ''}${music ? ', music' : ''}). Nothing was posted.`);
  }
}

// For quick looks at single frames while tuning a style (not used by the CLI).
export function __peek(spec) {
  const captionMarker = () => '';
  return spec.style === 'table' ? buildTableTimeline(spec, { C, FONT, esc, W, H, FPS, chrome, textBlock, captionMarker }) : buildTimeline(spec);
}
export const __wrap = (body) => frameSvg(loadPieces(), body);
