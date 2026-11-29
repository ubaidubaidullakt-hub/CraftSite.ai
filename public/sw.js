// CraftSite Service Worker for reliable device OS notifications & click routing

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'CraftSite Notification',
    body: 'Update ready in your CraftSite studio.',
    url: '/dashboard',
    tag: 'craftsite-push',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: parsed.url || payload.url,
        tag: parsed.tag || payload.tag,
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/favicon-192x192.png',
      badge: '/favicon-192x192.png',
      tag: payload.tag,
      renotify: true,
      vibrate: [180, 70, 180],
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || '/dashboard';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            try {
              if (targetUrl && 'navigate' in client) {
                const fullTarget = new URL(targetUrl, self.location.origin).href;
                if (client.url !== fullTarget) {
                  client.navigate(fullTarget);
                }
              }
            } catch {
              // Ignore navigation restrictions
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
