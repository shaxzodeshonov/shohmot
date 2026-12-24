// Shohmot's service worker. It lets the site be installed, shows the tilt
// guard's notifications and the ones the server pushes (src/push.js), even
// when Shohmot is closed, opens the app when one is tapped, and shows a small
// offline page when there's no connection. It caches nothing else, so a
// deploy is never hidden behind an old copy.
const OFFLINE = 'shohmot-offline-v2';
const OFFLINE_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Shohmot</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1712;color:#f2edd8;font-family:system-ui,sans-serif;padding:1rem">
<div style="max-width:26rem"><h1 style="font-size:1.75rem;margin:0 0 .5rem">You’re offline</h1>
<p style="color:#a8b8aa;margin:0 0 1rem">Shohmot needs the internet to fetch your games. It will pick up where you left off once you’re back.</p>
<button onclick="location.reload()" style="font:inherit;font-weight:700;background:#6cd49a;color:#04240f;border:0;border-radius:999px;padding:.6rem 1.1rem">Try again</button></div></body>`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(OFFLINE).then((c) => c.put('/__offline', new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(Promise.all([
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('shohmot-offline') && k !== OFFLINE).map((k) => caches.delete(k)))),
    // Navigation preload: the browser asks for the page while this worker is
    // still starting up, so having a worker never slows a page down.
    self.registration.navigationPreload && self.registration.navigationPreload.enable(),
  ]).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith((async () => {
    try {
      return (await e.preloadResponse) || (await fetch(e.request));
    } catch {
      return caches.match('/__offline');
    }
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/app.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => new URL(c.url).pathname === url);
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});

// A message from the server (src/push.js): { title, body, url, tag }.
self.addEventListener('push', (e) => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { msg = { body: e.data ? e.data.text() : '' }; }
  const url = typeof msg.url === 'string' && msg.url.startsWith('/') ? msg.url : '/app.html';
  e.waitUntil(self.registration.showNotification(msg.title || 'Shohmot', {
    body: msg.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: msg.tag || 'shohmot',
    renotify: !!msg.tag,
    data: { url },
  }));
});

// The browser replaced the subscription (keys expired or were reset): tell
// the server the new one, so notifications keep arriving.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    const old = e.oldSubscription && e.oldSubscription.endpoint;
    let sub = e.newSubscription;
    if (!sub) {
      const { key } = await (await fetch('/api/push', { cache: 'no-store' })).json();
      if (!key) return;
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'subscribe', subscription: sub.toJSON(), old, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
  })().catch(() => {}));
});
