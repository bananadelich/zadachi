importScripts('./reminder-sw.js');
const CACHE='zadachi-journal-day-18';
const shell=['./day.js','./day.css','./capture.js','./reminders.js','./reminder-sw.js','./planner.js','./planner.css','./assistant.js','./glass.css','./leaves.jpg','./bunch.png','./walnut.jpg','./mark.svg','./index.html','./manifest.webmanifest','./icon.png','./small.png','./maskable.png','./bananasist.svg','./bananasist-192.png','./bananasist-48.png','./bananasist-512.png','./bananasist-android-512.png','./bananasist-touch-180.png'];
self.oninstall=e=>e.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 await cache.addAll(shell.map(path=>new Request(path,{cache:'reload'})));
 await self.skipWaiting();
})());
self.onactivate=e=>e.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith('zadachi-journal-')&&k!==CACHE).map(k=>caches.delete(k)));
 await self.clients.claim()
})());
self.onfetch=e=>{
 const request=e.request,u=new URL(request.url),scope=self.registration.scope;
 if(request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(scope))return;
 const path=u.pathname.slice(new URL(scope).pathname.length)||'index.html';
 if(!shell.includes('./'+path))return;
 const key=new URL(path,scope).href;
 e.respondWith((async()=>{
  let response;
  try{response=await fetch(request,{cache:'no-cache'})}catch(err){
   const saved=await caches.match(key,{cacheName:CACHE});
   if(saved)return saved;
   throw err
  }
  if(response.ok&&!response.redirected&&!u.search){
   try{await (await caches.open(CACHE)).put(key,response.clone())}catch{}
  }
  return response
 })())
};
