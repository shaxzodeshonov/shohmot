// Push notifications on this device: subscribes the service worker
// (public/sw.js) to the server's pushes (src/push.js) and tells the server,
// so the tilt guard and the weekly recap reach you with Shohmot closed.
import { api } from './session.js';

// Can this browser get pushes at all? (iPhones only once Shohmot is on the Home Screen.)
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

let keyCache;
async function serverKey() {
  if (keyCache !== undefined) return keyCache;
  try {
    const out = await (await fetch('/api/push', { cache: 'no-store' })).json();
    keyCache = out.key || null;
  } catch { keyCache = null; }
  return keyCache;
}

// Is the server set up to send them? (VAPID keys set on the server.)
export const pushAvailable = async () => pushSupported() && !!(await serverKey());

function deviceLang() {
  try { const v = localStorage.getItem('shohmot-lang'); if (v === 'en' || v === 'uz') return v; } catch { /* blocked */ }
  return /^uz\b/i.test(navigator.language || '') ? 'uz' : 'en';
}

// Subscribes this device (permission must already be granted) and tells the
// server. Safe to call often: an existing subscription is just sent again.
export async function startPush() {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const key = await serverKey();
  if (!key) return false;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older key can't be used with the new one.
  const same = sub && sub.options && sub.options.applicationServerKey
    && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key;
  if (sub && !same) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('/api/push', { action: 'subscribe', subscription: sub.toJSON(), lang: deviceLang(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  return true;
}

// Stops pushes to this device (turning notifications off, or signing out).
export async function stopPush() {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (!sub) return;
  await api('/api/push', { action: 'unsubscribe', endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

export const testPush = () => api('/api/push', { action: 'test' });
