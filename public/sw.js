// Offline support. Hand-written to avoid a build plugin.
// - The page ("/") is network-first so a new deploy shows up on the next open,
//   falling back to the cached copy when offline.
// - Hashed files under /assets/ never change, so they are cache-first.
// - Everything else on this origin (icons, manifest) is served from cache and refreshed.
const CACHE = 'expense-app-v1';

/** Cache the page and every asset it references; drop assets the page no longer uses. */
async function cacheShell(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  await cache.put('/', response);
  const assets = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)]
    .map((m) => m[1])
    .filter((url) => !url.startsWith('//'));
  await Promise.all(
    assets.map(async (url) => {
      if (!(await cache.match(url))) await cache.add(url);
    }),
  );
  const keep = new Set(assets.map((url) => new URL(url, self.location.origin).href));
  for (const request of await cache.keys()) {
    if (new URL(request.url).pathname.startsWith('/assets/') && !keep.has(request.url)) {
      await cache.delete(request);
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch('/', { cache: 'no-store' })
      .then(cacheShell)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Firebase sign-in pages (proxied by functions/[[path]].js): always live, never cached,
  // and never stored as the app page.
  if (url.pathname.startsWith('/__/')) return;
  // The install guide for family (public/cai-dat.html) is its own page, not the app.
  if (url.pathname.startsWith('/cai-dat')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          // The page itself is served with "Cache-Control: no-cache" (public/_headers),
          // so a plain fetch revalidates it. Passing options with a navigate request
          // throws in some browsers.
          const response = await fetch(request);
          if (response.ok) event.waitUntil(cacheShell(response.clone()));
          return response;
        } catch {
          return (await caches.match('/')) ?? Response.error();
        }
      })(),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE);
          event.waitUntil(cache.put(request, response.clone()));
        }
        return response;
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      const refresh = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached ?? Response.error());
      if (cached) {
        event.waitUntil(refresh);
        return cached;
      }
      return refresh;
    })(),
  );
});

// ---------- Reminder notifications (push/worker.js) ----------
// Pushes carry no payload: ask the Worker what is due today and show each item.
// Set by the page when registering this worker (src/main.tsx, from src/firebaseConfig.ts).
const PUSH_URL = new URL(self.location.href).searchParams.get('push') ?? '';

/** The device's reminder key (created by the app in src/push.ts); texts are encrypted with it. */
function reminderKey() {
  return new Promise((resolve) => {
    const open = indexedDB.open('expense-app-push', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const req = open.result.transaction('keys').objectStore('keys').get('reminders');
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    };
  });
}

async function decryptReminder(key, enc) {
  const bytes = Uint8Array.from(atob(enc.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

async function deviceId() {
  const sub = await self.registration.pushManager.getSubscription();
  if (!sub) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

self.addEventListener('push', (event) => {
  if (!PUSH_URL) return;
  event.waitUntil(
    (async () => {
      let messages = [];
      try {
        const id = await deviceId();
        const response = await fetch(`${PUSH_URL}/devices/${id}/due`, { cache: 'no-store' });
        const key = await reminderKey();
        const due = (await response.json()).messages ?? [];
        // Encrypted texts become readable only here, on the device that wrote them.
        for (const m of due) {
          if (!m.enc) messages.push(m);
          else if (key) messages.push(await decryptReminder(key, m.enc).catch(() => null));
        }
        messages = messages.filter(Boolean);
      } catch {
        // Offline or the Worker is down: still show something, as iOS requires.
      }
      if (messages.length === 0) {
        messages = [{ title: 'Chi tiêu', body: 'Hôm nay có việc cần xử lý, mở app để xem.', tag: 'due' }];
      }
      await Promise.all(
        messages.map((m) =>
          self.registration.showNotification(m.title, { body: m.body, tag: m.tag, icon: '/icon-192.png', data: { url: '/' } }),
        ),
      );
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus();
      return self.clients.openWindow('/');
    })(),
  );
});
