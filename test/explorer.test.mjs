// Move statistics: the built-in counts, the numbers shown, and /api/explorer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Chess } from 'chess.js';
import { parseMoves, percents, short } from '../web/scripts/review/explorer.mjs';
import { SHARDS, placeOf } from '../web/scripts/review/explorer-key.mjs';

process.env.SHOHMOT_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'shohmot-explorer-'));
const { explorer, cleanFen } = createRequire(import.meta.url)('../src/explorer.js');
const START = new Chess().fen();

test('counts are read for one rating band or all of them', () => {
  const text = 'e2e4 9,1,8 7,,6 5,2,4|d2d4 1,1,1 20,,10 ,,2';
  assert.deepEqual(parseMoves(text), [{ uci: 'e2e4', w: 21, d: 3, b: 18 }, { uci: 'd2d4', w: 21, d: 1, b: 13 }]);
  assert.deepEqual(parseMoves(text, 'mid').map((m) => m.uci), ['d2d4', 'e2e4']); // sorted by the band's own games
  assert.deepEqual(parseMoves(text, 'high')[1], { uci: 'd2d4', w: 0, d: 0, b: 2 });
  assert.deepEqual(parseMoves('e2e4 9,1,8', 'high'), [{ uci: 'e2e4', w: 9, d: 1, b: 8 }]); // masters: one band
});

test('percentages add up to 100, and big counts are shortened', () => {
  assert.deepEqual(percents([1, 1, 1]).reduce((s, x) => s + x), 100);
  assert.deepEqual(percents([50, 0, 50]), [50, 0, 50]);
  assert.deepEqual(percents([0, 0, 0]), [0, 0, 0]);
  assert.deepEqual([950, 1000, 12360, 999400, 999500, 3120000].map(short), ['950', '1k', '12.4k', '999k', '1M', '3.1M']);
});

for (const db of ['lichess', 'masters']) {
  test(`the built-in ${db} statistics are complete and legal`, () => {
    const dir = new URL(`../public/explorer/${db}/`, import.meta.url);
    assert.equal(readdirSync(dir).length, SHARDS);
    const at = (fen) => {
      const { shard, key } = placeOf(fen);
      const text = JSON.parse(readFileSync(new URL(`${shard}.json`, dir), 'utf8'))[key];
      return text ? parseMoves(text) : [];
    };
    assert.equal(at(START)[0].uci, 'e2e4');
    // Down the most played line: every move listed is legal.
    const chess = new Chess();
    for (let ply = 0; ply < 10; ply++) {
      const moves = at(chess.fen());
      assert.ok(moves.length, `nothing after ${chess.pgn()}`);
      const legal = new Set(chess.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || '')));
      for (const m of moves) assert.ok(legal.has(m.uci), `${m.uci} after ${chess.pgn()}`);
      chess.move({ from: moves[0].uci.slice(0, 2), to: moves[0].uci.slice(2, 4) });
    }
  });
}

test('positions are checked before Lichess is asked', () => {
  assert.equal(cleanFen(START), START);
  assert.equal(cleanFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -'), START);
  for (const bad of [null, '', 'x', '8/8/8/8/8/8/8/8 w - -', `${START}&play=e2e4`.repeat(3)]) assert.equal(cleanFen(bad), null);
});

// /api/explorer against a stand-in for Lichess.
let api;
let lichess;
let asked = [];
let reply = () => [200, {}];
const listen = (fn) => new Promise((ok) => { const s = http.createServer(fn).listen(0, '127.0.0.1', () => ok(s)); });
const urlOf = (s) => `http://127.0.0.1:${s.address().port}`;
before(async () => {
  lichess = await listen(async (req, res) => {
    asked.push({ url: new URL(req.url, 'http://x'), auth: req.headers.authorization });
    const [status, body] = await reply();
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  api = await listen(explorer);
  process.env.LICHESS_EXPLORER_URL = urlOf(lichess);
});
after(() => { api.close(); lichess.close(); rmSync(process.env.SHOHMOT_DATA_DIR, { recursive: true, force: true }); });
const ask = (params) => fetch(`${urlOf(api)}/api/explorer?${new URLSearchParams(params)}`);

test('without a token the page is told to use its own statistics', async () => {
  delete process.env.LICHESS_TOKEN;
  assert.deepEqual(await (await ask({ fen: START })).json(), { live: false });
  assert.equal(asked.length, 0);
});

test('with a token it passes on Lichess’s numbers, asked for once', async () => {
  process.env.LICHESS_TOKEN = 'secret';
  reply = () => [200, { white: 3, moves: [{ uci: 'e2e4', san: 'e4', white: 2, draws: 1, black: 0 }, { uci: '<b>', white: 1 }] }];
  const res = await ask({ fen: START, band: 'mid' });
  const text = await res.text();
  assert.deepEqual(JSON.parse(text), { live: true, moves: [['e2e4', 2, 1, 0]] });
  assert.ok(!text.includes('secret'));
  assert.match(res.headers.get('cache-control'), /s-maxage=86400/);
  assert.equal(asked[0].auth, 'Bearer secret');
  assert.equal(asked[0].url.pathname, '/lichess');
  assert.equal(asked[0].url.searchParams.get('ratings'), '1600,1800');
  await ask({ fen: START, band: 'mid' });
  assert.equal(asked.length, 1);
});

test('Lichess is asked one thing at a time, and a long line is turned away', async () => {
  const fens = new Chess().moves().slice(0, 12).map((m) => new Chess().move(m).after);
  let now = 0;
  let most = 0;
  reply = async () => {
    most = Math.max(most, now += 1);
    await new Promise((r) => { setTimeout(r, 30); });
    now -= 1;
    return [200, { moves: [] }];
  };
  const statuses = (await Promise.all(fens.map((fen) => ask({ fen })))).map((r) => r.status);
  assert.equal(most, 1);
  assert.equal(statuses.filter((s) => s === 200).length, 6);
  assert.equal(statuses.filter((s) => s === 503).length, 6);
});

test('bad requests never reach Lichess; its errors aren’t cached and it gets a rest', async () => {
  asked = [];
  assert.equal((await ask({ fen: 'nonsense' })).status, 400);
  assert.equal((await ask({ fen: START, db: '../etc' })).status, 400);
  assert.equal((await ask({ fen: START, band: 'constructor' })).status, 400);
  assert.equal(asked.length, 0);
  reply = () => [429, {}];
  const busy = await ask({ fen: START, db: 'masters' });
  assert.equal(busy.status, 502);
  assert.equal(busy.headers.get('cache-control'), 'no-store');
  assert.equal((await ask({ fen: START, db: 'masters' })).status, 503);
  assert.equal(asked.length, 1);
});
