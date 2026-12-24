// Fetches recent games for one Chess.com or Lichess account. Stateless, so it
// runs the same way in a Vercel function and in the local server.
const { parseChesscomGame, parseLichessGame, parseNdjson, archiveMonthEnd, archiveMonthStart, movesOfChesscom, movesOfLichess } = require('./parse');
const { store } = require('./store');
const { lichessFetch } = require('./lichess');

// Both APIs reject requests without a User-Agent.
const UA = 'Shohmot/2.0 (personal game counter)';
const DAY = 86400000;
// The page shows a 26-week calendar, plus one earlier game for rating change.
const WINDOW_DAYS = 26 * 7 + 14;

class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
  }
}

async function get(url, accept = 'application/json') {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new HttpError(res.status, url);
  return res;
}

async function fetchChesscom(username, since) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}`;
  const [profile, stats, { archives = [] }] = await Promise.all([
    get(base).then((r) => r.json()),
    get(`${base}/stats`).then((r) => r.json()),
    get(`${base}/games/archives`).then((r) => r.json()),
  ]);
  const ratings = {};
  for (const [key, speed] of [['chess_bullet', 'bullet'], ['chess_blitz', 'blitz'], ['chess_rapid', 'rapid'], ['chess_daily', 'daily']]) {
    if (stats[key] && stats[key].last) ratings[speed] = stats[key].last.rating;
  }
  // Only the monthly archives that overlap the window.
  const months = archives.filter((url) => archiveMonthEnd(url) > since);
  const lists = await Promise.all(months.map((url) => get(url).then((r) => r.json())));
  const games = lists
    .flatMap((l) => l.games || [])
    .map((g) => parseChesscomGame(g, username))
    .filter((g) => g && g.end >= since);
  return {
    profile: {
      displayName: profile.username || username,
      avatar: profile.avatar || null,
      url: profile.url || `https://www.chess.com/member/${username}`,
      ratings,
    },
    games,
  };
}

// The profile only gives ratings, which move slowly: fetch it at most every
// ten minutes per player, so a sync is one request to Lichess, not two.
const PROFILE_MS = 10 * 60000;
const profiles = new Map(); // username -> { at, value }
async function lichessProfile(user) {
  const hit = profiles.get(user);
  if (hit && Date.now() - hit.at < PROFILE_MS) return hit.value;
  try {
    const value = await lichessFetch(`https://lichess.org/api/user/${user}`).then((r) => r.json());
    profiles.set(user, { at: Date.now(), value });
    return value;
  } catch (err) {
    if (hit && err.status !== 404) return hit.value; // the old ratings beat none
    throw err;
  }
}

async function fetchLichess(username, since) {
  const user = encodeURIComponent(username.toLowerCase());
  const params = new URLSearchParams({
    since: String(since), moves: 'false', tags: 'false', clocks: 'false', evals: 'false', opening: 'false',
  });
  // One after the other (lichess.js queues them anyway): Lichess asks for one request at a time.
  const profile = await lichessProfile(user);
  const text = await lichessFetch(`https://lichess.org/api/games/user/${user}?${params}`, { accept: 'application/x-ndjson' }).then((r) => r.text());
  const ratings = {};
  for (const speed of ['bullet', 'blitz', 'rapid', 'classical', 'correspondence']) {
    const p = profile.perfs && profile.perfs[speed];
    if (p && p.games > 0) ratings[speed === 'correspondence' ? 'daily' : speed] = p.rating;
  }
  return {
    profile: {
      displayName: profile.username || username,
      avatar: null,
      url: profile.url || `https://lichess.org/@/${username}`,
      ratings,
    },
    games: parseNdjson(text).map((g) => parseLichessGame(g, username)).filter(Boolean),
  };
}

function errorMessage(platform, err) {
  const site = platform === 'lichess' ? 'Lichess' : 'Chess.com';
  if (err.status === 429) return `${site} asked Shohmot to slow down. Trying again in a minute.`;
  if (err.status === 404) return `No ${site} player with this name.`;
  return `Could not reach ${site}.`;
}

// Short in-memory cache so a warm function (or the local server) doesn't
// refetch the same account for every request.
const cache = new Map();
const CACHE_MS = 45000;
// With Redis, the cache is shared by every function instance too, so however
// many people follow the same player (a coach and their student, say),
// Chess.com and Lichess are asked about them at most about once a minute.
const SHARED_MAX = 600 * 1024; // Upstash values top out at 1 MB
async function sharedGet(key) {
  if (!store.shared) return null;
  try {
    const raw = await store.get(`cache:acct:${key}`);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
async function sharedSet(key, entry) {
  if (!store.shared) return;
  try {
    const raw = JSON.stringify(entry);
    if (raw.length <= SHARED_MAX) await store.set(`cache:acct:${key}`, raw, { ttl: Math.ceil(CACHE_MS / 1000) });
  } catch { /* the cache is only a speed-up */ }
}

// `days` limits how far back to look; a short window answers much faster.
async function fetchAccount(platform, username, { fresh = false, days = WINDOW_DAYS } = {}) {
  const id = `${platform}:${username.toLowerCase()}`;
  const key = `${id}:${days}`;
  let hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  if (!fresh) {
    const shared = await sharedGet(key);
    if (shared && Date.now() - shared.at < CACHE_MS) { cache.set(key, shared); return shared.value; }
    if (shared && (!hit || shared.at > hit.at)) hit = shared;
  }

  const since = Date.now() - days * DAY;
  let value;
  try {
    const data = platform === 'lichess' ? await fetchLichess(username, since) : await fetchChesscom(username, since);
    data.games.sort((a, b) => a.end - b.end);
    value = { id, platform, username, ...data, error: null };
  } catch (err) {
    // Keep showing the last good data if we have it.
    if (hit) return { ...hit.value, error: errorMessage(platform, err) };
    value = { id, platform, username, profile: null, games: [], error: errorMessage(platform, err) };
    return value;
  }
  const entry = { at: Date.now(), value };
  cache.set(key, entry);
  await sharedSet(key, entry);
  return value;
}

// Looks a username up so the setup form can show who it found.
// Returns { username, avatar } with the site's own spelling, or null if there's no such player.
async function lookupAccount(platform, username) {
  const u = encodeURIComponent(username.toLowerCase());
  const url = platform === 'lichess' ? `https://lichess.org/api/user/${u}` : `https://api.chess.com/pub/player/${u}`;
  let profile;
  try {
    profile = await (platform === 'lichess' ? lichessFetch(url) : get(url)).then((r) => r.json());
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
  // Lichess answers closed accounts with { disabled: true }.
  if (profile.disabled) return null;
  return { username: profile.username || username, avatar: profile.avatar || null };
}

// The PGN of one finished game, for the review page, plus the site's own
// accuracy numbers when the game was analysed there ({ white, black } or null).
// Chess.com has no single-game API, so we look in the monthly archive the game ended in.
async function fetchGamePgn(platform, username, id, end) {
  if (platform === 'lichess') {
    // The export-by-ids endpoint, because the single-game one answers some
    // games with "Login required".
    const params = new URLSearchParams({ clocks: 'false', evals: 'false', opening: 'true', accuracy: 'true', pgnInJson: 'true' });
    const res = await lichessFetch(`https://lichess.org/api/games/export/_ids?${params}`, {
      method: 'POST', accept: 'application/x-ndjson', contentType: 'text/plain', body: id,
    });
    const [g] = parseNdjson(await res.text());
    if (!g) return null;
    const acc = (c) => (g.players && g.players[c] && g.players[c].analysis ? g.players[c].analysis.accuracy : null);
    const official = acc('white') != null && acc('black') != null ? { white: acc('white'), black: acc('black') } : null;
    return { pgn: g.pgn || '', url: `https://lichess.org/${id}`, official };
  }
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/games`;
  const d = new Date(end);
  // A game near a month boundary can sit in either archive.
  const months = [d, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 15))];
  for (const m of months) {
    const month = String(m.getUTCMonth() + 1).padStart(2, '0');
    const { games = [] } = await get(`${base}/${m.getUTCFullYear()}/${month}`).then((r) => r.json());
    const g = games.find((x) => x.uuid === id || x.url === id);
    if (g) return { pgn: g.pgn || '', url: g.url, official: g.accuracies || null };
  }
  return null;
}

// Every game's moves between two times, for the brilliant-move scan. The
// page asks one window at a time (a month on Chess.com, whose archives are
// monthly; a week on Lichess, which streams about 20 games a second), so each
// answer stays small and quick.
const MOVES_MAX_SPAN = 35 * DAY;
async function fetchMoves(platform, username, since, until) {
  if (platform === 'lichess') {
    const params = new URLSearchParams({
      since: String(since), until: String(until), moves: 'true', tags: 'false', clocks: 'false', evals: 'false', opening: 'false',
    });
    const text = await lichessFetch(`https://lichess.org/api/games/user/${encodeURIComponent(username.toLowerCase())}?${params}`, { accept: 'application/x-ndjson' }).then((r) => r.text());
    return parseNdjson(text).map((g) => movesOfLichess(g, username)).filter(Boolean);
  }
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}`;
  const { archives = [] } = await get(`${base}/games/archives`).then((r) => r.json());
  const months = archives.filter((url) => archiveMonthEnd(url) > since && archiveMonthStart(url) < until);
  const lists = await Promise.all(months.map((url) => get(url).then((r) => r.json())));
  return lists.flatMap((l) => l.games || []).map((g) => movesOfChesscom(g, username)).filter((g) => g && g.end >= since && g.end < until);
}

module.exports = { fetchAccount, lookupAccount, fetchGamePgn, fetchMoves, WINDOW_DAYS, MOVES_MAX_SPAN };
