const CACHE='zadachi-journal-v2-1';
self.oninstall=e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./index.html','./manifest.webmanifest','./icon.png','./small.png'])));
self.onactivate=e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('zadachi-journal-')&&k!==CACHE).map(k=>caches.delete(k)))));
self.onfetch=e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(self.registration.scope))return;
 const path=u.pathname.endsWith('/')?'./index.html':e.request;
 e.respondWith(fetch(e.request).catch(()=>caches.match(path)));
};
