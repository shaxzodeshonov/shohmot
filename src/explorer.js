// GET /api/explorer?db=lichess|masters&band=all|low|mid|high&fen=<position>
// Live move statistics from Lichess's opening explorer, which only answers
// requests that carry a Lichess token, so the site's own token (LICHESS_TOKEN)
// stays here on the server. Without one this answers { live: false } and the
// page uses its built-in statistics (public/explorer/).
const { Chess } = require('chess.js');
const { store } = require('./store');
const { clientIp } = require('./auth');

const HOST = () => (process.env.LICHESS_EXPLORER_URL || 'https://explorer.lichess.org').replace(/\/$/, '');
const token = () => (process.env.LICHESS_TOKEN || '').trim();
// Lichess's rating groups (each named by where it starts), in the page's bands.
const BANDS = {
  all: null,
  low: '0,1000,1200,1400',
  mid: '1600,1800',
  high: '2000,2200,2500',
};
const DAY = 86400;

function send(res, status, body, cache = 'no-store') {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(JSON.stringify(body));
}

// A legal position, written one way (so the CDN and the cache see one address
// for it), or null.
function cleanFen(raw) {
  const parts = String(raw || '').trim().split(/\s+/);
  if (parts.length < 4 || String(raw).length > 100) return null;
  try { return new Chess(`${parts.slice(0, 4).join(' ')} 0 1`).fen(); } catch { return null; }
}

const count = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
const movesOf = (data) => (Array.isArray(data.moves) ? data.moves : [])
  .filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.uci || ''))
  .map((m) => [m.uci, count(m.white), count(m.draws), count(m.black)]);

const cache = new Map(); // address -> moves, for a warm function
const CACHE_MAX = 500;
let pausedUntil = 0; // Lichess said to slow down, or turned the token away

// Lichess asks for one request at a time, so look-ups wait for the one before.
// Only a few may wait: past that the page is better off with its own numbers.
const LINE_MAX = 6;
let line = Promise.resolve();
let waiting = 0;
function inTurn(job) {
  waiting += 1;
  const mine = line.then(() => (Date.now() < pausedUntil ? null : job())).finally(() => { waiting -= 1; });
  line = mine.catch(() => {});
  return mine;
}

// What Lichess says about a position, or null if it wouldn't answer.
async function ask(url) {
  const answer = await fetch(url, {
    headers: { Authorization: `Bearer ${token()}`, Accept: 'application/json', 'User-Agent': 'Shohmot/2.0 (opening statistics)' },
    signal: AbortSignal.timeout(8000),
  });
  if (answer.status === 401 || answer.status === 403) {
    console.error(`Lichess turned LICHESS_TOKEN away (HTTP ${answer.status}).`);
    pausedUntil = Date.now() + 5 * 60000;
  } else if (answer.status === 429) pausedUntil = Date.now() + 60000;
  if (answer.ok) return answer.json().catch(() => null);
  await answer.body?.cancel();
  return null;
}

async function explorer(req, res) {
  if (!token()) return send(res, 200, { live: false }, 'public, s-maxage=300');
  const q = new URL(req.url, 'http://localhost').searchParams;
  const db = q.get('db') || 'lichess';
  const band = q.get('band') || 'all';
  const fen = cleanFen(q.get('fen'));
  if (!['lichess', 'masters'].includes(db) || !Object.hasOwn(BANDS, band)) return send(res, 400, { error: 'Pick a database and a rating.' });
  if (!fen) return send(res, 400, { error: 'That position isn’t legal.' });

  const params = new URLSearchParams({ fen, moves: '14', topGames: '0' });
  if (db === 'lichess') {
    params.set('variant', 'standard');
    params.set('recentGames', '0');
    params.set('speeds', 'blitz,rapid,classical');
    if (BANDS[band]) params.set('ratings', BANDS[band]);
  }
  const url = `${HOST()}/${db}?${params}`;
  const good = (moves) => send(res, 200, { live: true, moves }, `public, s-maxage=${DAY}, stale-while-revalidate=${7 * DAY}`);
  if (cache.has(url)) return good(cache.get(url));

  if (Date.now() < pausedUntil) return send(res, 503, { error: 'Lichess is busy.' });
  // Each IP gets a budget, so one visitor can't use up the site's.
  let used = 0;
  try { used = await store.incr(`rl:explorer:${clientIp(req)}`, 600); } catch { /* no database: not limited */ }
  if (used > 400) return send(res, 429, { error: 'That’s a lot of look-ups. Wait a few minutes and try again.' });

  if (waiting >= LINE_MAX) return send(res, 503, { error: 'Lichess is busy.' });
  let data;
  try {
    data = await inTurn(() => ask(url));
  } catch {
    return send(res, 502, { error: 'Could not reach Lichess.' });
  }
  if (!data) return send(res, 502, { error: 'Lichess didn’t answer.' });
  const moves = movesOf(data);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(url, moves);
  good(moves);
}

module.exports = { explorer, cleanFen, movesOf };
