// Web Push with no dependencies: encrypts a message for one browser
// (RFC 8291, "aes128gcm") and signs the request with the site's VAPID key
// (RFC 8292), using only Node's crypto. src/push.js decides what to send.
//
// Keys, set on Vercel (Settings → Environment Variables):
//   VAPID_PUBLIC_KEY   65-byte uncompressed P-256 point, base64url
//   VAPID_PRIVATE_KEY  its 32-byte private value, base64url
//   VAPID_SUBJECT      mailto:you@example.com (or an https URL), so push
//                      services can reach you if something goes wrong
// `node scripts/vapid-keys.mjs` prints a new pair.
const crypto = require('crypto');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');

// A new VAPID key pair, both halves base64url.
function makeKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

function vapidFromEnv(env = process.env) {
  const publicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(env.VAPID_PRIVATE_KEY || '').trim();
  if (!publicKey || !privateKey) return null;
  if (unb64u(publicKey).length !== 65 || unb64u(privateKey).length !== 32) return null;
  const subject = String(env.VAPID_SUBJECT || '').trim()
    || (env.PUBLIC_SUPPORT_EMAIL ? `mailto:${env.PUBLIC_SUPPORT_EMAIL.trim()}` : '')
    || (env.SITE_URL ? env.SITE_URL.trim() : '');
  return { publicKey, privateKey, subject: subject || 'mailto:support@shohmot.app' };
}

// The signing key as a KeyObject, from the raw base64url halves.
function signingKey({ publicKey, privateKey }) {
  const pub = unb64u(publicKey);
  return crypto.createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
  });
}

// The VAPID Authorization header for one push service (its origin is the
// JWT's audience). Valid for 12 hours, the most push services allow is 24.
function vapidHeader(endpoint, vapid, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: signingKey(vapid), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${vapid.publicKey}`;
}

// RFC 8291: the message body for a browser with keys { p256dh, auth }.
// `local` ({ publicKey, privateKey } raw) and `salt` are only passed by tests.
function encrypt(plaintext, keys, { local, salt } = {}) {
  const uaPublic = unb64u(keys.p256dh);
  const authSecret = unb64u(keys.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('Bad subscription keys');
  const ecdh = crypto.createECDH('prime256v1');
  if (local) ecdh.setPrivateKey(unb64u(local.privateKey)); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  salt = salt ? unb64u(salt) : crypto.randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  // One record: the message, then the 0x02 "last record" delimiter.
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, sealed]);
}

// Sends one message. Answers { ok, status, gone }: gone means the browser
// unsubscribed (404/410), so the subscription should be dropped.
async function sendPush(subscription, payload, vapid, { ttl = 6 * 3600, urgency = 'normal', topic } = {}) {
  const body = encrypt(typeof payload === 'string' ? payload : JSON.stringify(payload), subscription.keys);
  const headers = {
    Authorization: vapidHeader(subscription.endpoint, vapid),
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(ttl),
    Urgency: urgency,
  };
  // A topic replaces an undelivered message with the same topic (max 32 chars, base64url alphabet).
  if (topic) headers.Topic = String(topic).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  const res = await fetch(subscription.endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) });
  await res.arrayBuffer().catch(() => null);
  return { ok: res.status >= 200 && res.status < 300, status: res.status, gone: res.status === 404 || res.status === 410 };
}

module.exports = { makeKeys, vapidFromEnv, vapidHeader, encrypt, sendPush, b64u, unb64u };
