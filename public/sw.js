// Push payloads carry no schedule data on purpose: the text must be safe on a lock screen.
// The payload carries only a `category`, which selects the wording and the page
// the click opens. Keep the category list in sync with `pushPreferences.ts`.

/** Wording + deep link per push category. */
const CATEGORY_CONTENT = {
  shift_changes: {
    title: 'Dienstplan aktualisiert',
    body: 'Ihr Dienstplan wurde geändert.',
    url: '/schedule',
  },
  wish_decisions: {
    title: 'Dienstwunsch bearbeitet',
    body: 'Ein Dienstwunsch wurde angenommen oder abgelehnt.',
    url: '/wishlist',
  },
  absence_decisions: {
    title: 'Abwesenheit bearbeitet',
    body: 'Ein Urlaubs-/Frei-Antrag wurde entschieden.',
    url: '/vacation',
  },
  wish_reminder: {
    title: 'Erinnerung: Dienstwünsche',
    body: 'Bitte tragen Sie Ihre Dienstwünsche rechtzeitig ein.',
    url: '/wishlist',
  },
  wish_approvals: {
    title: 'Neue Dienstwünsche',
    body: 'Es warten Dienstwünsche auf Ihre Freigabe.',
    url: '/mydashboard',
  },
  absence_approvals: {
    title: 'Neue Abwesenheitsanträge',
    body: 'Es warten Abwesenheitsanträge auf Ihre Freigabe.',
    url: '/mydashboard',
  },
};

/** Neutral fallback used when no recognisable category was supplied. */
const DEFAULT_CONTENT = {
  title: 'CuraFlow',
  body: 'Es gibt Neuigkeiten in Ihrem Dashboard.',
  url: '/',
};

function resolveContent(category) {
  return (typeof category === 'string' && CATEGORY_CONTENT[category]) || DEFAULT_CONTENT;
}

/** Read the category out of the push payload without ever throwing. */
function readCategory(event) {
  try {
    return event.data ? event.data.json().category : undefined;
  } catch (error) {
    return undefined;
  }
}

self.addEventListener('push', (event) => {
  const category = readCategory(event);
  const content = resolveContent(category);

  event.waitUntil(
    self.registration.showNotification(content.title, {
      body: content.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      // One tag per category: a newer message replaces an older unread one of
      // the same kind, while different kinds stay visible side by side.
      tag: typeof category === 'string' ? `curaflow-${category}` : 'curaflow',
      data: { url: content.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const existing = windowClients.find((client) => 'focus' in client);
      if (!existing) return self.clients.openWindow(targetUrl);

      // Route the already-open window to the page that changed, then focus it.
      if (typeof existing.navigate === 'function') {
        return existing
          .navigate(targetUrl)
          .then((client) => (client && client.focus ? client.focus() : existing.focus()))
          .catch(() => existing.focus());
      }
      return existing.focus();
    }),
  );
});
