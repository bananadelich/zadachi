/* A push is intentionally empty. Do not expose task titles on the lock screen. */
const reminderPrefsURL = () => new URL('./__push_mode__', self.registration.scope).href;
self.addEventListener('message', event => {
  const d = event.data;
  if (d?.type !== 'bananasist-prefs' || !event.source?.url?.startsWith(self.registration.scope)) return;
  event.waitUntil((async () => {
    const cache = await caches.open('bananasist-reminder-view-v1');
    await cache.put(reminderPrefsURL(), new Response(JSON.stringify({ar:d.ar===true,local:d.local===true})));
  })());
});
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let prefs;
    try { prefs = await (await caches.match(reminderPrefsURL()))?.json(); } catch {}
    const ar = prefs?.ar ?? /^ar\b/i.test(self.navigator.language);
    return self.registration.showNotification('bananasist', {
      body: ar ? 'حان موعد التذكير. افتح دفتر اليوم.' : 'Наступил срок. Открой «Мой день».',
      lang: ar ? 'ar' : 'ru', dir: ar ? 'rtl' : 'ltr', data:{local:!!prefs?.local},
      icon: new URL('bananasist-192.png', self.registration.scope).href,
      tag: 'bananasist-' + Math.floor(Date.now()/60000)
    });
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const local = event.notification.data?.local === true;
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const existing = windows.find(client => client.url.startsWith(scope) && (new URL(client.url).hash==='#local')===local);
    if (existing) return existing.focus();
    return self.clients.openWindow(scope+(local?'#local':''));
  })());
});
