/* KCN Portal Web Push & Notification Click Handler */
self.addEventListener('push', (event) => {
  let title = 'KCN Portal';
  let body = '새 메시지가 도착했습니다. / New message received.';
  let url = '/#/messenger';

  if (event.data) {
    try {
      const data = event.data.json();
      if (data && typeof data.title === 'string') title = data.title;
      if (data && typeof data.body === 'string') body = data.body;
      if (data && typeof data.url === 'string') url = data.url;
    } catch {
      const text = event.data.text();
      if (text) body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: 'kcn-messenger',
      renotify: true,
      data: { url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/#/messenger';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({ type: 'OPEN_MESSENGER' });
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
