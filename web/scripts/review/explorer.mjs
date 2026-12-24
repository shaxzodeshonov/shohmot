// Move statistics, like the opening explorers on Lichess and Chess.com: what
// people played from the position on the board, how often, and how it ended.
// It follows the board live. The numbers come from two places:
//   - /api/explorer, Lichess's own live database, when the site has a Lichess
//     token (src/explorer.js);
//   - public/explorer/, built-in counts from Lichess's open database, which
//     work everywhere and cover the common opening positions.
import { Chess } from 'chess.js';
import { tr } from '../tr.mjs';
import { standardUci } from './cloud.mjs';
import { epdOf, placeOf } from './explorer-key.mjs';

export const BANDS = ['low', 'mid', 'high']; // as in scripts/build-explorer.mjs

// "e2e4 9,1,8 7,,6 5,2,4|d2d4 …" -> [{ uci, w, d, b }], most played first,
// for one rating band or all of them together.
export function parseMoves(text, band = 'all') {
  const at = BANDS.indexOf(band);
  return String(text).split('|').map((row) => {
    const [uci, ...cells] = row.split(' ');
    const counts = cells.map((c) => c.split(',').map(Number));
    // Masters have a single band, whatever rating is picked.
    const use = at < 0 || counts.length < BANDS.length ? counts : [counts[at]];
    const [w, d, b] = [0, 1, 2].map((i) => use.reduce((s, c) => s + (c[i] || 0), 0));
    return { uci, w, d, b };
  }).filter((m) => m.w + m.d + m.b > 0).sort((x, y) => y.w + y.d + y.b - x.w - x.d - x.b);
}

// Whole percentages that add up to 100 (largest remainder).
export function percents(counts) {
  const sum = counts.reduce((s, x) => s + x, 0);
  if (!sum) return counts.map(() => 0);
  const exact = counts.map((x) => (x / sum) * 100);
  const out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0, left = 100 - out.reduce((s, x) => s + x, 0); k < left; k++) out[order[k][1]]++;
  return out;
}

// 950, 12.4k, 3.1M
export function short(n) {
  if (n < 1000) return String(n);
  const [v, unit] = n < 999500 ? [n / 1000, 'k'] : [n / 1e6, 'M'];
  return `${v < 99.95 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)}${unit}`;
}

// ---------- where the numbers come from ----------
const shards = new Map(); // "lichess/3f" -> Promise of the file
async function builtIn(db, band, fen) {
  const { shard, key } = placeOf(fen);
  const file = `${db}/${shard}`;
  if (!shards.has(file)) {
    shards.set(file, fetch(`/explorer/${file}.json`).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }).catch((e) => { shards.delete(file); throw e; }));
  }
  const text = (await shards.get(file))[key];
  return { moves: text ? parseMoves(text, band) : [], live: false };
}

// null: no answer this time. The server says { live: false } when it has no
// Lichess token; then this visit doesn't ask again.
const OFF_KEY = 'shohmot-explorer-off';
let liveOff = (() => { try { return !!sessionStorage.getItem(OFF_KEY); } catch { return false; } })();
let quietUntil = 0; // after an error, don't ask for a while
async function fromLichess(db, band, fen) {
  if (liveOff || Date.now() < quietUntil) return null;
  try {
    const res = await fetch(`/api/explorer?${new URLSearchParams({ db, band: db === 'masters' ? 'all' : band, fen: epdOf(fen) })}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.live) {
      liveOff = true;
      try { sessionStorage.setItem(OFF_KEY, '1'); } catch { /* ask again next page */ }
      return null;
    }
    return { moves: data.moves.map(([uci, w, d, b]) => ({ uci: standardUci(fen, [uci])[0], w, d, b })), live: true };
  } catch {
    quietUntil = Date.now() + 30000;
    return null;
  }
}

const PATIENCE = 1200; // how long the live numbers may take before the built-in ones show
const STEP = 120;      // stepping quickly through a game doesn't look up every position

// The panel (components/MoveStats.astro). play(uci) plays a move on the board;
// hover(uci or null) points one out. show(fen) follows the board, and
// show(null) hides the panel (while you play against Stockfish).
export function moveStats({ name, play, hover }) {
  const $ = (s) => document.querySelector(s);
  const box = $('#stats');
  const body = $('#stats-body');
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const keep = (k, v) => { try { localStorage.setItem(k, v); } catch { /* blocked: lasts for this page */ } };
  const ON_KEY = `shohmot-stats-${name}`;
  let on = (read(ON_KEY) || box.dataset.default) === 'on';
  let db = read('shohmot-stats-db') === 'masters' ? 'masters' : 'lichess';
  let band = BANDS.includes(read('shohmot-stats-band')) ? read('shohmot-stats-band') : 'all';
  let fen = null;
  let token = 0;
  let timer = 0;
  let pointed = null;
  const known = new Map(); // answers already on this page

  const point = (uci) => { if (uci !== pointed) { pointed = uci; hover(uci); } };

  function controls() {
    $('#stats-toggle').setAttribute('aria-pressed', String(on));
    $('#stats-in').hidden = !on;
    if (!on) $('#stats-total').textContent = '';
    for (const b of box.querySelectorAll('[data-db]')) b.setAttribute('aria-pressed', String(b.dataset.db === db));
    $('#stats-band').value = band;
    $('#stats-band').hidden = db === 'masters'; // their games aren't split by rating
  }

  function message(text) {
    point(null);
    box.classList.add('none');
    body.innerHTML = `<li class="muted">${text}</li>`;
    $('#stats-total').textContent = '';
    $('#stats-src').textContent = '';
  }

  function draw(data) {
    box.removeAttribute('aria-busy');
    const chess = new Chess(fen);
    const rows = [];
    for (const m of data.moves) {
      try {
        const made = chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] });
        chess.undo();
        rows.push({ ...m, san: made.san, n: m.w + m.d + m.b });
      } catch { /* not a move here */ }
    }
    const total = rows.reduce((s, r) => s + r.n, 0);
    if (!total) return message(chess.isGameOver() ? 'The game is over.' : 'No games in the database reached this position.');
    box.classList.remove('none');
    const bar = (r) => {
      const p = percents([r.w, r.d, r.b]);
      return { p, html: `<span class="st-bar" aria-hidden="true">${p.map((v, i) => `<i class="${'wdb'[i]}" style="width:${v}%">${v >= 14 ? `${v}%` : ''}</i>`).join('')}</span>` };
    };
    const row = (r, cls, name, share, tag) => {
      const { p, html } = bar(r);
      const said = `White wins ${p[0]}%, draws ${p[1]}%, Black wins ${p[2]}%`;
      return `<${tag} class="st-row ${cls}" title="${said}"><b translate="no">${name}</b><span class="st-share">${share}</span><span class="st-n">${short(r.n)}</span>${html}<span class="sr-only">${said}</span></${tag.split(' ')[0]}>`;
    };
    const shares = rows.map((r) => (r.n / total) * 100);
    body.innerHTML = rows.map((r, i) => `<li>${row(r, '', r.san, shares[i] < 1 ? '&lt;1%' : `${Math.round(shares[i])}%`, `button type="button" data-uci="${r.uci}"`)}</li>`).join('');
    // Everything together: how the position itself does.
    const all = rows.reduce((s, r) => ({ w: s.w + r.w, d: s.d + r.d, b: s.b + r.b, n: s.n + r.n }), { w: 0, d: 0, b: 0, n: 0 });
    body.insertAdjacentHTML('beforeend', `<li>${row(all, 'st-all', 'Σ', '100%', 'div')}</li>`);
    body.scrollTop = 0;
    $('#stats-total').textContent = tr('{n} games', { n: short(total) });
    $('#stats-src').textContent = db === 'masters'
      ? (data.live ? 'Live from Lichess’s masters database' : 'Players rated 2300+, from Lichess broadcasts')
      : (data.live ? 'Live from Lichess: blitz, rapid and classical' : 'Sampled from Lichess: blitz, rapid and classical');
    if (pointed && !rows.some((r) => r.uci === pointed)) point(null);
  }

  async function load() {
    const mine = ++token;
    const at = fen;
    const key = `${db}|${band}|${epdOf(at)}`;
    const current = () => mine === token;
    if (known.has(key)) return draw(known.get(key));
    box.setAttribute('aria-busy', 'true');
    const live = fromLichess(db, band, at);
    const settle = (data) => { if (data.live || liveOff) known.set(key, data); if (current()) draw(data); };
    const first = await Promise.race([live, new Promise((ok) => { setTimeout(ok, PATIENCE, null); })]);
    if (first) return settle(first);
    if (!current()) return;
    let shown = null;
    try {
      shown = await builtIn(db, band, at);
      if (current()) settle(shown);
    } catch {
      if (current()) { box.removeAttribute('aria-busy'); message('The statistics could not be loaded.'); }
    }
    // Late, but better.
    const late = await live;
    if (late) settle(late);
  }

  function refresh(wait = 0) {
    clearTimeout(timer);
    token++; // whatever is on its way belongs to another position
    if (!on || !fen) return;
    timer = setTimeout(load, wait);
  }

  $('#stats-toggle').addEventListener('click', () => {
    on = !on;
    keep(ON_KEY, on ? 'on' : 'off');
    point(null);
    controls();
    refresh();
  });
  box.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-db]');
    if (pick && pick.dataset.db !== db) {
      db = pick.dataset.db;
      keep('shohmot-stats-db', db);
      controls();
      return refresh();
    }
    const move = e.target.closest('[data-uci]');
    if (move) { point(null); play(move.dataset.uci); }
  });
  $('#stats-band').addEventListener('change', (e) => { band = e.target.value; keep('shohmot-stats-band', band); refresh(); });
  for (const type of ['pointerover', 'focusin']) {
    body.addEventListener(type, (e) => {
      if (e.pointerType === 'touch') return;
      const move = e.target.closest('[data-uci]');
      point(move ? move.dataset.uci : null);
    });
  }
  body.addEventListener('pointerleave', () => point(null));
  body.addEventListener('focusout', () => point(null));
  controls();

  return {
    show(next) {
      box.hidden = !next;
      if (next === fen) return;
      const first = !fen;
      fen = next;
      pointed = null; // the page is redrawing the board anyway
      refresh(first ? 0 : STEP);
    },
  };
}
