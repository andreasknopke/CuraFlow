// Push payloads carry no schedule data on purpose: the text must be safe on a lock screen.
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('CuraFlow', {
      body: 'Es gibt Neuigkeiten in Ihrem Dashboard.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'dashboard-update',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const existing = windowClients[0];
      if (existing) return existing.focus();
      return self.clients.openWindow('/');
    }),
  );
});
