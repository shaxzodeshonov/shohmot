// Builds the built-in move statistics in public/explorer/: for every common
// opening position, how often each move was played and how those games ended.
//   lichess  rated blitz, rapid and classical games from Lichess's open
//            database (CC0), split by the players' average rating
//   masters  over-the-board games between players rated 2300+, from Lichess's
//            broadcasts (CC BY-SA 4.0)
// https://database.lichess.org
// Run with `node scripts/build-explorer.mjs` (needs the internet, ~6 GB of memory
// and a few minutes). It reads the start of several months, not whole ones.
import { readFileSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { zstdDecompressSync } from 'node:zlib';
import { Chess } from 'chess.js';
import { SHARDS, epdOf, placeOf } from '../web/scripts/review/explorer-key.mjs';

const HOST = 'https://database.lichess.org';
const PLIES = 30;
const DBS = {
  // bands: the average rating where each band after the first one starts.
  // keep: how many games a position needs; branch: when to stop following a line.
  lichess: { list: 'standard', months: 8, gamesPerMonth: Number(process.env.GAMES) || 500_000, bands: [1600, 2000], keep: 120, branch: 25 },
  masters: { list: 'broadcast', months: 200, gamesPerMonth: Infinity, minElo: 2300, bands: [], keep: 12, branch: 3 },
};

// ---------- reading games (one worker per month) ----------
// The files are made with pzstd: a run of separately compressed 32 MB pieces,
// each one after a 12-byte skippable frame that says how long it is. Node's
// zstd stream stops at the first skippable frame, so the pieces are cut here.
async function* frames(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  let have = [];
  let size = 0;
  let want = 0; // the length of the piece being read, 12-byte header included
  for await (const chunk of res.body) {
    have.push(chunk);
    size += chunk.length;
    while (size >= (want || 12)) {
      const buf = Buffer.concat(have);
      if (!want) {
        if (buf.readUInt32LE(0) !== 0x184d2a50 || buf.readUInt32LE(4) !== 4) throw new Error(`${url} is not a pzstd file.`);
        want = 12 + buf.readUInt32LE(8);
        have = [buf];
        if (size < want) break;
      }
      yield zstdDecompressSync(buf.subarray(12, want));
      have = [buf.subarray(want)];
      size -= want;
      want = 0;
    }
  }
}

async function readMonth({ url, limit, minElo = 0, bands }) {
  const ids = new Map(); // SAN -> number
  const moves = [];      // PLIES numbers a game (0: the game was over)
  const info = [];       // result (0 White, 1 draw, 2 Black) + 3 * rating band
  const seen = new Set(); // broadcasts carry some games twice
  let tags = {};
  let n = 0;
  const game = (text) => {
    const r = ['1-0', '1/2-1/2', '0-1'].indexOf(tags.Result);
    const w = Number(tags.WhiteElo);
    const b = Number(tags.BlackElo);
    if (r < 0 || !w || !b || Math.min(w, b) < minElo) return;
    if (tags.FEN || (tags.Variant && tags.Variant !== 'Standard') || tags.WhiteTitle === 'BOT' || tags.BlackTitle === 'BOT') return;
    if (!minElo && !/^Rated (Blitz|Rapid|Classical)/.test(tags.Event || '')) return;
    const sans = text.slice(0, PLIES * 70).replace(/\{[^}]*(\}|$)/g, ' ').split(/\s+/)
      .filter((t) => /^[a-hKQRBNO]/.test(t)).slice(0, PLIES).map((t) => t.replace(/[+#?!]+$/, ''));
    if (sans.length < 4) return;
    if (minElo) {
      const id = `${tags.White}|${tags.Black}|${sans.join(' ')}`;
      if (seen.has(id)) return;
      seen.add(id);
    }
    for (let i = 0; i < PLIES; i++) {
      const s = sans[i];
      if (!s) { moves.push(0); continue; }
      let k = ids.get(s);
      if (!k) ids.set(s, k = ids.size + 1);
      moves.push(k);
    }
    const avg = (w + b) / 2;
    info.push(r + 3 * bands.filter((x) => avg >= x).length);
    n++;
  };

  let rest = '';
  for await (const chunk of frames(url)) {
    const lines = (rest + chunk.toString('latin1')).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      if (line[0] === '[') {
        const m = /^\[(\w+) "(.*)"\]/.exec(line);
        if (m) tags[m[1]] = m[2];
      } else if (line.length > 1) {
        game(line);
        tags = {};
      }
    }
    if (n >= limit) break;
  }
  return { sans: [...ids.keys()], moves: Uint16Array.from(moves), info: Uint8Array.from(info) };
}

function runMonth(job) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: job, resourceLimits: { maxOldGenerationSizeMb: 3000 } });
    w.once('message', resolve);
    w.once('error', reject);
  });
}

// ---------- counting ----------
async function build(name) {
  const db = DBS[name];
  const urls = (await fetch(`${HOST}/${db.list}/list.txt`).then((r) => r.text())).trim().split('\n').slice(0, db.months);
  const jobs = urls.map((url) => ({ url, limit: db.gamesPerMonth, minElo: db.minElo, bands: db.bands }));
  const ids = new Map();
  const sans = [''];
  const parts = [];
  let failed = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) {
      const job = jobs.shift();
      const got = await runMonth(job).catch(async () => runMonth(job)).catch((e) => { failed++; console.warn(`Skipped ${job.url}: ${e.message}`); });
      if (!got) continue;
      // One numbering of the moves for every month.
      const map = [0, ...got.sans.map((s) => { if (!ids.has(s)) { ids.set(s, sans.length); sans.push(s); } return ids.get(s); })];
      for (let i = 0; i < got.moves.length; i++) got.moves[i] = map[got.moves[i]];
      parts.push(got);
      console.log(`${name}: ${job.url.split('_').pop()}  ${got.info.length} games`);
    }
  }));
  if (failed > urls.length / 10) throw new Error(`${failed} months of ${name} could not be read.`);
  const total = parts.reduce((s, p) => s + p.info.length, 0);
  const moves = new Uint16Array(total * PLIES);
  const info = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { moves.set(p.moves, at * PLIES); info.set(p.info, at); at += p.info.length; }
  parts.length = 0;

  // Follow the games down the tree of moves, adding each position's counts up
  // by position, so different move orders to it are counted together.
  const cells = 3 * (db.bands.length + 1);
  const positions = new Map(); // epd -> Map(uci -> counts)
  const chess = new Chess();
  const walk = (games, ply) => {
    const groups = new Map();
    for (const g of games) {
      const m = moves[g * PLIES + ply];
      if (!m) continue;
      const list = groups.get(m);
      if (list) list.push(g); else groups.set(m, [g]);
    }
    const epd = epdOf(chess.fen());
    let here = positions.get(epd);
    if (!here) positions.set(epd, here = new Map());
    for (const [m, list] of groups) {
      let made;
      try { made = chess.move(sans[m]); } catch { continue; } // not legal here: a broken game
      const uci = made.from + made.to + (made.promotion || '');
      let c = here.get(uci);
      if (!c) here.set(uci, c = new Uint32Array(cells));
      for (const g of list) c[info[g]]++;
      if (list.length >= db.branch && ply + 1 < PLIES) walk(list, ply + 1);
      chess.undo();
    }
  };
  walk(Uint32Array.from({ length: total }, (_, i) => i), 0);

  // "e2e4 w,d,b w,d,b w,d,b|d2d4 …": the most played move first, one w,d,b a
  // rating band. Moves nobody much plays are left out.
  const shards = Array.from({ length: SHARDS }, () => ({}));
  const sum = (c) => c.reduce((s, x) => s + x, 0);
  let kept = 0;
  for (const [epd, here] of positions) {
    const rows = [...here].map(([uci, c]) => [uci, c, sum(c)]).sort((a, b) => b[2] - a[2]);
    const games = rows.reduce((s, r) => s + r[2], 0);
    if (games < db.keep) continue;
    const { shard, key } = placeOf(epd);
    const file = shards[parseInt(shard, 16)];
    if (file[key]) throw new Error(`Two positions share the key ${key}.`);
    file[key] = rows.slice(0, 14).filter((r, i) => i < 1 || r[2] >= games / 500).map(([uci, c]) => {
      const bands = [];
      for (let i = 0; i < cells; i += 3) bands.push([...c.slice(i, i + 3)].map((x) => x || '').join(','));
      return `${uci} ${bands.join(' ')}`;
    }).join('|');
    kept++;
  }
  const dir = new URL(`../public/explorer/${name}/`, import.meta.url);
  await mkdir(dir, { recursive: true });
  for (const f of await readdir(dir)) if (/^[0-9a-f]{2}\.json$/.test(f)) await rm(new URL(f, dir));
  let bytes = 0;
  await Promise.all(shards.map((s, i) => {
    const text = JSON.stringify(s);
    bytes += text.length;
    return writeFile(new URL(`${i.toString(16).padStart(2, '0')}.json`, dir), text);
  }));
  console.log(`${name}: ${total} games, ${kept} positions, ${(bytes / 1e6).toFixed(1)} MB`);
  const month = (u) => u.match(/\d{4}-\d{2}/)[0];
  return { games: total, positions: kept, from: month(urls.at(-1)), to: month(urls[0]) };
}

if (isMainThread) {
  const only = process.argv.slice(2);
  const metaUrl = new URL('../public/explorer/about.json', import.meta.url);

  for (const name of Object.keys(DBS)) {
    if (only.length && !only.includes(name)) continue;
    const made = await build(name);
    let about = {};
    try { about = JSON.parse(readFileSync(metaUrl, 'utf8')); } catch { /* the first run */ }
    await writeFile(metaUrl, `${JSON.stringify({ ...about, [name]: made }, null, 2)}\n`);
  }
} else {
  const out = await readMonth(workerData);
  parentPort.postMessage(out, [out.moves.buffer, out.info.buffer]);
}
