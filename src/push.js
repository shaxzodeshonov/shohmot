// Push notifications: the browsers that asked for them, and what Shohmot
// sends them. They arrive even when Shohmot is closed (and, inside the
// Android app, as the app's own notifications).
//
// GET  /api/push                          { key, on }: the VAPID public key a browser subscribes with
// POST /api/push { action: 'subscribe', subscription, lang?, tz?, old? }
//                                         remembers this browser (old: the endpoint it replaces)
// POST /api/push { action: 'unsubscribe', endpoint }
// POST /api/push { action: 'test' }       sends "notifications work" to every device
//
// What gets sent, to devices on accounts with notifications on in Settings:
//   - the tilt guard's warnings (a losing streak, the daily limit), checked by
//     runTilt every few minutes (GET /api/cron?job=tilt, see src/weekly.js)
//   - "your chess week" on Mondays, with the weekly recap (src/weekly.js)
// Without VAPID keys (src/webpush.js) none of this runs and Settings says so.
const { store } = require('./store');
const auth = require('./auth');
const plans = require('./plans');
const webpush = require('./webpush');

const { HttpError, send, handler, onlyMethods, readJson, requireUser, getUser, saveUser, sha256 } = auth;

const PUSH_USERS = 'push-users'; // emails of accounts with at least one device
const MAX_DEVICES = 5;
const BUDGET_MS = 50000;

// Only real push services: the server POSTs to these addresses, so anything
// else could be used to make it call places it shouldn't.
const PUSH_HOSTS = [
  'fcm.googleapis.com', 'android.googleapis.com', // Chrome, Edge on Android, the Play app
  'updates.push.services.mozilla.com', 'push.services.mozilla.com', // Firefox
  'web.push.apple.com', // Safari
  'notify.windows.com', // Edge on Windows (wns2-*.notify.windows.com)
];
function pushHostOk(endpoint) {
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== 'https:' || u.port) return false;
  return PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
}

const vapid = () => webpush.vapidFromEnv();
const configured = () => !!vapid();

const LANGS = ['en', 'uz'];
function cleanTz(tz) {
  const s = String(tz || '').slice(0, 64);
  try { new Intl.DateTimeFormat('en', { timeZone: s }); return s; } catch { return 'UTC'; }
}

function cleanSubscription(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const endpoint = String(s.endpoint || '');
  const keys = s.keys && typeof s.keys === 'object' ? s.keys : {};
  const p256dh = String(keys.p256dh || '');
  const authKey = String(keys.auth || '');
  if (endpoint.length > 1024 || !pushHostOk(endpoint)) throw new HttpError(400, 'That browser’s push service isn’t one Shohmot knows.');
  if (webpush.unb64u(p256dh).length !== 65 || webpush.unb64u(authKey).length < 16 || p256dh.length > 128 || authKey.length > 64) {
    throw new HttpError(400, 'That push subscription is broken. Turn notifications off and on again.');
  }
  return { endpoint, keys: { p256dh, auth: authKey } };
}

// ---------- the user's language, on the server ----------
// The same lookup as web/scripts/i18n.js: numbers in a line match %n.
let uzDict = null;
async function dict() {
  if (!uzDict) uzDict = (await import('../web/i18n/uz.mjs')).default;
  return uzDict;
}
const NUM = /(?<![\d{])\d+(?:[.,:]\d+)*(?![\d}])/g;
async function translate(s, lang) {
  if (lang !== 'uz') return s;
  const d = await dict();
  if (d[s] !== undefined) return d[s];
  const line = d[s.replace(NUM, '%n')];
  if (line === undefined) return s;
  const nums = s.match(NUM) || [];
  let i = 0;
  return line.replace(/%(n|[1-9])/g, (m, k) => (k === 'n' ? nums[i++] : nums[k - 1]) ?? m);
}

// ---------- sending ----------
// Sends { title, body, url, tag } (English; each device gets its language)
// to every device on the account and drops the ones that unsubscribed.
async function notifyUser(user, msg, { topic, ttl } = {}) {
  const keys = vapid();
  const devices = (user && user.push) || [];
  if (!keys || !devices.length) return { sent: 0, failed: 0, dropped: 0 };
  let sent = 0, failed = 0;
  const gone = new Set();
  for (const d of devices) {
    try {
      const payload = {
        title: await translate(msg.title, d.lang),
        body: await translate(msg.body, d.lang),
        url: msg.url || '/app.html',
        tag: msg.tag || 'shohmot',
      };
      const out = await webpush.sendPush(d, payload, keys, { topic: topic || msg.tag, ttl });
      if (out.ok) sent++;
      else { failed++; if (out.gone) gone.add(d.endpoint); }
    } catch (err) {
      failed++;
      console.error('push', err.message);
    }
  }
  if (gone.size) {
    // Read the account again, so a change made meanwhile isn't lost.
    const fresh = (await getUser(user.email)) || user;
    fresh.push = (fresh.push || []).filter((d) => !gone.has(d.endpoint));
    await saveUser(fresh);
    if (!fresh.push.length) await store.srem(PUSH_USERS, fresh.email);
    user.push = fresh.push;
  }
  return { sent, failed, dropped: gone.size };
}

// Midnight in a time zone, as a timestamp: when the player's today began.
function dayStartIn(tz, now = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = asUtc - Math.floor(now / 1000) * 1000; // how far the zone is ahead of UTC
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset;
}

// The tilt guard, for players who aren't looking at the counter: each new
// warning is pushed once. GET /api/cron?job=tilt runs it (see src/weekly.js).
async function runTilt({ now = Date.now(), budget = BUDGET_MS, fetchAccount = require('./games').fetchAccount } = {}) {
  const { tiltAlerts } = await import('../web/scripts/tilt.mjs');
  const started = Date.now();
  if (!configured()) return { skipped: 'no VAPID keys' };
  const emails = await store.smembers(PUSH_USERS);
  let checked = 0, sent = 0;
  for (const email of emails) {
    if (Date.now() - started > budget) break;
    const user = await getUser(email);
    if (!user) { await store.srem(PUSH_USERS, email); continue; }
    const prefs = plans.prefsFor(user);
    if (!prefs.notify || !(user.push || []).length || !(user.accounts || []).length) continue;
    checked++;
    const accounts = await Promise.all(user.accounts.map((a) => fetchAccount(a.platform, a.username, { days: 2 })));
    const games = accounts.flatMap((a) => a.games || []);
    const tz = user.push[0].tz || 'UTC';
    const alerts = tiltAlerts(games, prefs, { pro: plans.hasPro(user), now, dayStart: dayStartIn(tz, now) }).filter((a) => !a.upsell);
    for (const a of alerts) {
      // Once per warning, whichever of the counter or this got there first.
      if (!(await store.set(`push-sent:${sha256(email)}:${a.key}`, '1', { ttl: 2 * 86400, nx: true }))) continue;
      const out = await notifyUser(user, { title: a.title, body: a.text, url: '/app.html', tag: 'shohmot-tilt' });
      sent += out.sent;
    }
  }
  return { users: emails.length, checked, sent };
}

// ---------- the API ----------
const push = handler(async (req, res) => {
  onlyMethods(req, 'GET', 'POST');
  if (req.method === 'GET') {
    const keys = vapid();
    return send(res, 200, { key: keys ? keys.publicKey : null, on: !!keys });
  }
  const body = await readJson(req);
  const user = await requireUser(req, res);
  switch (body.action) {
    case 'subscribe': {
      if (!configured()) throw new HttpError(503, 'Push notifications aren’t set up on this server yet.');
      const sub = cleanSubscription(body.subscription);
      const old = typeof body.old === 'string' ? body.old : null;
      // A renewed subscription (the service worker's pushsubscriptionchange) keeps its device's language.
      const prev = (user.push || []).find((d) => d.endpoint === sub.endpoint || (old && d.endpoint === old));
      const lang = LANGS.includes(body.lang) ? body.lang : (prev && prev.lang) || 'en';
      const device = { ...sub, lang, tz: body.tz ? cleanTz(body.tz) : (prev && prev.tz) || 'UTC', at: Date.now() };
      user.push = [device, ...(user.push || []).filter((d) => d.endpoint !== sub.endpoint && d.endpoint !== old)].slice(0, MAX_DEVICES);
      await saveUser(user);
      await store.sadd(PUSH_USERS, user.email);
      return send(res, 200, { ok: true, devices: user.push.length });
    }
    case 'unsubscribe': {
      const endpoint = String(body.endpoint || '');
      user.push = (user.push || []).filter((d) => d.endpoint !== endpoint);
      await saveUser(user);
      if (!user.push.length) await store.srem(PUSH_USERS, user.email);
      return send(res, 200, { ok: true, devices: user.push.length });
    }
    case 'test': {
      if (!configured()) throw new HttpError(503, 'Push notifications aren’t set up on this server yet.');
      await auth.rateLimit(`push-test:${sha256(user.email)}`, 5, 3600, 'That’s enough test notifications for now. Try again in an hour.');
      const out = await notifyUser(user, { title: 'Notifications work.', body: 'Shohmot will tell you here when it’s time for a break.', url: '/settings.html#tilt', tag: 'shohmot-test' });
      if (!out.sent) throw new HttpError(400, 'No device got it. Turn notifications off and on again on this device.');
      return send(res, 200, { ok: true, sent: out.sent });
    }
    default: throw new HttpError(400, 'Unknown action.');
  }
});

// Deleting an account: nothing pushed to it again.
const forget = (user) => store.srem(PUSH_USERS, user.email);

module.exports = { push, notifyUser, runTilt, forget, configured, pushHostOk, cleanSubscription, dayStartIn, translate, PUSH_USERS };
