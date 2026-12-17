/* Mon Tableau de Bord : cache de l'application pour fonctionner sans réseau. Changer VERSION à chaque mise à jour. */
const VERSION='v103';
const CACHE='tdb-'+VERSION;
const SHELL=['./','index.html','config.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>Promise.all(SHELL.map(u=>c.add(new Request(u,{cache:'reload'})).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('tdb-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
/* Notifications push : affichage, puis ouverture du Tableau de bord au toucher (même écran verrouillé). */
self.addEventListener('push',e=>{
  let d={};try{d=e.data.json()}catch(_){d={body:e.data?e.data.text():''}}
  e.waitUntil(self.registration.showNotification(d.title||'Tableau de bord',{body:d.body||'',tag:d.tag||'td',renotify:true,icon:'icon-192.png',badge:'icon-192.png',data:{go:d.go||''}}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();const go=(e.notification.data||{}).go||'';
  e.waitUntil((async()=>{
    const cs=await clients.matchAll({type:'window',includeUncontrolled:true});
    for(const c of cs){if('focus' in c){await c.focus();if(go)c.postMessage({go});return}}
    await clients.openWindow('./'+(go?'?go='+encodeURIComponent(go):''));
  })());
});
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(u.origin!==location.origin)return;            // les appels à la base ne passent jamais par le cache
  e.respondWith((async()=>{
    const c=await caches.open(CACHE);
    try{
      const net=await Promise.race([fetch(r),new Promise((_,rej)=>setTimeout(()=>rej(new Error('lent')),4000))]);
      if(net&&net.ok)c.put(r,net.clone());
      return net;
    }catch(err){
      const hit=await c.match(r,{ignoreSearch:true})||(r.mode==='navigate'?await c.match('index.html'):null);
      return hit||new Response('Hors ligne',{status:503});
    }
  })());
});


































