// Every request the server makes to lichess.org goes through here, because
// Lichess's API rules ask for one request at a time, and after an HTTP 429 a
// full minute of quiet before the next. Shohmot used to send several at once
// (a profile and a game list per account, plus the mistake scans), from
// Vercel's shared addresses, which Lichess then rate-limited.
//
//   - one request at a time per server instance (a queue);
//   - after a 429, every instance pauses for a minute (a Redis key when there
//     is one), and requests made meanwhile fail at once with status 429
//     instead of reaching Lichess and extending the pause;
//   - with LICHESS_TOKEN set, requests carry it, so Lichess counts them
//     against that account rather than the shared address.
const { store } = require('./store');

const UA = 'Shohmot/2.0 (personal game counter)';
const PAUSE_MS = 60000;
const PAUSE_KEY = 'lichess:pause';
const token = () => (process.env.LICHESS_TOKEN || '').trim();

class LichessError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
  }
}

let pausedUntil = 0;
let line = Promise.resolve();

async function paused() {
  if (Date.now() < pausedUntil) return true;
  if (!store.shared) return false;
  try {
    const until = Number(await store.get(PAUSE_KEY));
    if (until > Date.now()) { pausedUntil = until; return true; }
  } catch { /* no database: this instance's own pause only */ }
  return false;
}

async function pause() {
  pausedUntil = Date.now() + PAUSE_MS;
  console.warn(`Lichess answered 429: pausing Lichess requests for ${PAUSE_MS / 1000} s.`);
  if (store.shared) {
    try { await store.set(PAUSE_KEY, String(pausedUntil), { ttl: Math.ceil(PAUSE_MS / 1000) }); } catch { /* best effort */ }
  }
}

// fetch() for lichess.org, in turn. Resolves with the Response when it's OK;
// rejects with a LichessError (status 429 while paused) otherwise.
function lichessFetch(url, { accept = 'application/json', method = 'GET', body, contentType, timeout = 45000 } = {}) {
  const run = async () => {
    if (await paused()) throw new LichessError(429, url);
    const headers = { 'User-Agent': UA, Accept: accept };
    if (contentType) headers['Content-Type'] = contentType;
    if (token()) headers.Authorization = `Bearer ${token()}`;
    const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeout) });
    if (res.status === 429) await pause();
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      throw new LichessError(res.status, url);
    }
    // Read the body inside the turn, so the next request waits for it.
    const text = await res.text();
    return { ok: true, status: res.status, text: async () => text, json: async () => JSON.parse(text) };
  };
  const mine = line.then(run, run);
  line = mine.catch(() => {});
  return mine;
}

// For tests.
function resetLichess() { pausedUntil = 0; line = Promise.resolve(); }

module.exports = { lichessFetch, LichessError, resetLichess, PAUSE_MS };
