// Push notifications: the RFC 8291 encryption, which addresses the server
// will post to, subscribing and unsubscribing a device, and the tilt guard's
// check that pushes each warning once, in the device's language and time zone.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'shohmot-push-'));
process.env.SHOHMOT_DATA_DIR = DATA;
process.env.SHOHMOT_QUIET_MAIL = '1';
delete process.env.STRIPE_SECRET_KEY;

const webpush = require('../src/webpush');
const keys = webpush.makeKeys();
process.env.VAPID_PUBLIC_KEY = keys.publicKey;
process.env.VAPID_PRIVATE_KEY = keys.privateKey;
process.env.VAPID_SUBJECT = 'mailto:test@example.com';

// No network: breach checks say nothing is breached, push services say 201
// (or 410 for a device that's gone), and every push is kept for the checks.
const realFetch = globalThis.fetch;
const pushed = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('https://api.pwnedpasswords.com/')) return new Response('');
  if (u.startsWith('https://fcm.googleapis.com/')) {
    pushed.push({ url: u, headers: opts.headers, body: opts.body });
    return new Response(null, { status: u.includes('gone') ? 410 : 201 });
  }
  return realFetch(url, opts);
};

const auth = require('../src/auth');
const push = require('../src/push');
const { store } = require('../src/store');

const routes = { '/api/register': auth.register, '/api/push': push.push, '/api/me': auth.me };
let base;
const server = http.createServer((req, res) => routes[new URL(req.url, 'http://x').pathname](req, res));
test.before(() => new Promise((ok) => server.listen(0, () => { base = `http://localhost:${server.address().port}`; ok(); })));
test.after(() => { server.close(); fs.rmSync(DATA, { recursive: true, force: true }); });

async function call(route, { body, cookie } = {}) {
  const res = await realFetch(base + route, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const cookies = res.headers.getSetCookie();
  return { status: res.status, body: await res.json().catch(() => null), cookie: cookies[0] && cookies[0].split(';')[0] };
}

// A browser's side of a subscription: its keys, and a way to read what it's sent.
function browser(endpoint) {
  const crypto = require('crypto');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const authSecret = crypto.randomBytes(16);
  const subscription = { endpoint, keys: { p256dh: webpush.b64u(ecdh.getPublicKey()), auth: webpush.b64u(authSecret) } };
  // RFC 8291 decryption, as the browser does it.
  function read(body) {
    const salt = body.subarray(0, 16);
    const idlen = body[20];
    const asPublic = body.subarray(21, 21 + idlen);
    const shared = ecdh.computeSecret(asPublic);
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), asPublic]);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, info, 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const sealed = body.subarray(21 + idlen);
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(sealed.subarray(sealed.length - 16));
    const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
    assert.equal(plain[plain.length - 1], 2, 'last record delimiter');
    return JSON.parse(plain.subarray(0, -1).toString());
  }
  return { subscription, read };
}

test('encryption matches the worked example in RFC 8291', () => {
  const out = webpush.encrypt(
    Buffer.from('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24', 'base64url'),
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { local: { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, salt: 'DGv6ra1nlYgDCS1FRnbzlw' },
  );
  assert.equal(out.toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('the VAPID header is a JWT for the push service, signed with the site key', () => {
  const vapid = webpush.vapidFromEnv();
  const h = webpush.vapidHeader('https://fcm.googleapis.com/fcm/send/abc', vapid, Date.UTC(2027, 0, 1));
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.equal(k, keys.publicKey);
  const [head, body, sig] = t.split('.');
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(claims.sub, 'mailto:test@example.com');
  assert.equal(claims.exp, Date.UTC(2027, 0, 1) / 1000 + 12 * 3600);
  const pub = require('crypto').createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: webpush.b64u(Buffer.from(keys.publicKey, 'base64url').subarray(1, 33)), y: webpush.b64u(Buffer.from(keys.publicKey, 'base64url').subarray(33)) } });
  assert.ok(require('crypto').verify('sha256', Buffer.from(`${head}.${body}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('only real push services are posted to', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(push.pushHostOk(ok), ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evilfcm.googleapis.com.test/', 'https://127.0.0.1/x', 'https://fcm.googleapis.com:8443/x', 'nonsense']) assert.ok(!push.pushHostOk(bad), bad);
});

test('the start of the player’s day, in their time zone', () => {
  const now = Date.UTC(2026, 11, 24, 20, 30); // 01:30 on the 25th in Tashkent (UTC+5)
  assert.equal(push.dayStartIn('Asia/Tashkent', now), Date.UTC(2026, 11, 24, 19, 0));
  assert.equal(push.dayStartIn('UTC', now), Date.UTC(2026, 11, 24));
  assert.equal(push.dayStartIn('America/New_York', now), Date.UTC(2026, 11, 24, 5, 0));
});

test('pushes come in the device’s language', async () => {
  assert.equal(await push.translate('4 losses in a row.', 'uz'), 'Ketma-ket 4 ta mag‘lubiyat.');
  assert.equal(await push.translate('4 losses in a row.', 'en'), '4 losses in a row.');
  assert.equal(await push.translate('A line nobody translated', 'uz'), 'A line nobody translated');
});

test('a device subscribes, gets the tilt warning once, and unsubscribes', async () => {
  assert.deepEqual((await call('/api/push')).body, { key: keys.publicKey, on: true });

  const r = await call('/api/register', { body: { name: 'Tilted', email: 'tilt@example.com', password: 'good-long-password-1' } });
  assert.equal(r.status, 201);
  const cookie = r.cookie;
  // Not signed in, a bad address or bad keys: refused.
  const phone = browser('https://fcm.googleapis.com/fcm/send/phone');
  assert.equal((await call('/api/push', { body: { action: 'subscribe', subscription: phone.subscription } })).status, 401);
  assert.equal((await call('/api/push', { cookie, body: { action: 'subscribe', subscription: { ...phone.subscription, endpoint: 'https://169.254.169.254/latest' } } })).status, 400);
  assert.equal((await call('/api/push', { cookie, body: { action: 'subscribe', subscription: { ...phone.subscription, keys: { p256dh: 'x', auth: 'y' } } } })).status, 400);

  const sub = await call('/api/push', { cookie, body: { action: 'subscribe', subscription: phone.subscription, lang: 'uz', tz: 'Asia/Tashkent' } });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  // A second device whose browser has since unsubscribed.
  const old = browser('https://fcm.googleapis.com/fcm/send/gone');
  await call('/api/push', { cookie, body: { action: 'subscribe', subscription: old.subscription, tz: 'Asia/Tashkent' } });
  assert.ok((await store.smembers(push.PUSH_USERS)).includes('tilt@example.com'));

  // Notifications on, an account, and three losses in the last hour.
  await call('/api/me', { cookie, body: { accounts: [{ platform: 'lichess', username: 'tilted' }], prefs: { notify: true, lossStreak: 3 } } });
  const now = Date.UTC(2026, 11, 24, 10, 0); // 15:00 in Tashkent
  const games = [1, 2, 3].map((i) => ({ id: `g${i}`, end: now - (60 - i * 10) * 60000, result: 'loss' }));
  const fetchAccount = async () => ({ games });

  pushed.length = 0;
  const first = await push.runTilt({ now, fetchAccount });
  assert.equal(first.sent, 1);
  const toPhone = pushed.find((p) => p.url.endsWith('/phone'));
  assert.match(toPhone.headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(toPhone.headers['Content-Encoding'], 'aes128gcm');
  const msg = phone.read(toPhone.body);
  assert.equal(msg.title, 'Ketma-ket 3 ta mag‘lubiyat.');
  assert.equal(msg.tag, 'shohmot-tilt');
  assert.equal(msg.url, '/app.html');

  // The browser that said 410 is dropped; the same warning isn't sent twice.
  const user = await auth.getUser('tilt@example.com');
  assert.deepEqual(user.push.map((d) => d.endpoint), [phone.subscription.endpoint]);
  pushed.length = 0;
  assert.equal((await push.runTilt({ now: now + 15 * 60000, fetchAccount })).sent, 0);
  assert.equal(pushed.length, 0);

  // Notifications off in Settings: nothing.
  await call('/api/me', { cookie, body: { prefs: { notify: false } } });
  games.push({ id: 'g4', end: now + 20 * 60000, result: 'loss' });
  assert.equal((await push.runTilt({ now: now + 25 * 60000, fetchAccount })).sent, 0);

  const off = await call('/api/push', { cookie, body: { action: 'unsubscribe', endpoint: phone.subscription.endpoint } });
  assert.equal(off.body.devices, 0);
  assert.ok(!(await store.smembers(push.PUSH_USERS)).includes('tilt@example.com'));
});
