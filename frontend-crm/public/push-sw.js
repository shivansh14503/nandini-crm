/*
 * Nandini CRM browser notifications (COM-02): shows a Web Push message from the API (backend-crm/src/modules/push,
 * payload { title, body, url, tag }) and opens its page on a click, in an open CRM tab when there is one.
 * Registered by frontend-crm/src/utils/browserPush.ts with scope '/'. It does nothing else (no caching).
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data ? event.data.json() : {};
    } catch {
        data = { title: event.data ? event.data.text() : '' };
    }
    const title = data.title || 'Nandini CRM';
    event.waitUntil(
        self.registration.showNotification(title, {
            body: data.body || '',
            tag: data.tag || undefined,
            icon: '/images/NIPL-Updated-Logo-Large.png',
            data: { url: data.url || '/' },
        }),
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const target = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : '/', self.location.origin).href;
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
            const tab = tabs.find((client) => new URL(client.url).origin === self.location.origin);
            if (tab) return tab.focus().then(() => tab.navigate(target));
            return self.clients.openWindow(target);
        }),
    );
});
