// Service Worker v3 cho Truyền Tệp (mở thẳng view.html toàn màn hình, icon loại tệp, thumbnail)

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

  const folder = payload.folder || 'phong-chinh';
  const fileUrl = payload.url || `./?folder=${encodeURIComponent(folder)}`;
  const folderUrl = payload.folderUrl || `./?folder=${encodeURIComponent(folder)}`;
  const iconUrl = new URL(payload.icon || './icon-192.png', self.registration.scope).href;
  const badgeUrl = new URL(payload.badge || './badge-96.png', self.registration.scope).href;

  const title = payload.title || 'Truyền Tệp — Có tệp mới!';
  const options = {
    body: payload.body || 'Bạn vừa nhận được một tệp mới.',
    icon: iconUrl,
    badge: badgeUrl,
    tag: payload.tag || 'truyentep-new-file',
    renotify: true,
    data: {
      url: fileUrl,
      folderUrl: folderUrl,
      folder: folder,
      fileId: payload.fileId || '',
    },
    actions: [
      { action: 'open_file', title: 'Xem tệp' },
      { action: 'open_folder', title: 'Mở thư mục' },
    ],
  };

  if (payload.image) {
    options.image = payload.image;
  }

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const relativeTarget =
    event.action === 'open_folder'
      ? (data.folderUrl || `./?folder=${encodeURIComponent(data.folder || 'phong-chinh')}`)
      : (data.url || `./?folder=${encodeURIComponent(data.folder || 'phong-chinh')}`);

  const targetUrl = new URL(relativeTarget, self.registration.scope).href;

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
