// Isolate this app; never access the document's local game data or other sites.
const app=new URL(self.registration.scope);
const name='buctmaker-install-shell-v1';
const parts=['','manifest.json','icon-180.png','icon-192.png','icon-512.png'];
const paths=new Map(parts.map(p=>{const u=new URL(p,app);return [u.pathname,u.href]}));
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(name);
 await cache.addAll([...paths.values()].map(u=>new Request(u,{cache:'reload'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(k=>k.startsWith('buctmaker-install-shell-v')&&k!==name).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const {request}=event;
 const url=new URL(request.url);
 if(url.origin!==app.origin||request.method!=='GET')return;
 const key=request.mode==='navigate'&&(url.pathname===app.pathname||url.pathname===app.pathname+'index.html')?app.href:
  url.pathname!==app.pathname&&paths.get(url.pathname);
 if(!key)return;
 event.respondWith((async()=>{
  let bad;
  try{
   const response=await fetch(request.url,{credentials:'same-origin',cache:'no-cache'});
   if(response.ok&&!response.redirected){
    const kind=response.headers.get('content-type')||'';
    if(key!==app.href||kind.includes('text/html')){
     try{await (await caches.open(name)).put(key,response.clone())}catch{}
    }
    return response
   }
   bad=response;
  }catch{}
  return await (await caches.open(name)).match(key)||bad||new Response('离线，请先联网打开一次叠个北化。',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}})
 })());
});
