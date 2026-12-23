// Service Worker cho Truyền Tệp (nhận thông báo đẩy kể cả khi đã đóng trình duyệt)

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (e) {
      payload = { title: 'Truyền Tệp — Tệp mới', body: event.data.text() };
    }
  }

  const title = payload.title || 'Truyền Tệp — Có tệp mới!';
  const options = {
    body: payload.body || 'Bạn vừa nhận được một tệp mới.',
    tag: payload.tag || 'truyentep-new-file',
    renotify: true,
    data: {
      url: payload.url || './index.html',
      folder: payload.folder || 'phong-chinh',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = new URL(data.url || './index.html', self.registration.scope).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
