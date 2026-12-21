// Only precache the release list. Never cache runtime requests, documents,
// filenames, query strings, POSTs, or pages from the external Word service.
importScripts("./offline-assets.js");
const prefix = "manabitane-pdf-" + self.registration.scope + "-";
const name = prefix + self.release.version;
const urls = new Map(self.release.files.map(([path,integrity])=>
  [new URL(path,self.registration.scope).href,integrity]));

async function save() {
  const cache=await caches.open(name);
  const queue=Array.from(urls);
  let done=0;
  async function copy() {
    while (queue.length) {
      const [url,integrity]=queue.shift();
      for (let attempt=0;attempt<3;attempt++) {
        try {
          const response=await fetch(url,{cache:"reload",credentials:"omit",integrity,referrerPolicy:"no-referrer"});
          if (!response.ok || response.redirected) throw Error();
          await cache.put(url,response);
          break;
        } catch (err) {
          if (attempt===2) throw err;
        }
      }
      if (++done%10===0) {
        for (const client of await self.clients.matchAll({includeUncontrolled:true,type:"window"})) {
          if (client.url.startsWith(self.registration.scope))
            client.postMessage({type:"pdf-progress",done,total:urls.size});
        }
      }
    }
  }
  await Promise.all(Array.from({length:6},copy));
}
self.addEventListener("install",event=>event.waitUntil(save()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix) && key!==name) await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
  const req=event.request;
  if (req.method!=="GET" || req.headers.has("range")) return;
  const url=new URL(req.url);
  if (url.search) return;
  url.hash="";
  if (url.pathname.endsWith("/")) url.pathname+="index.html";
  if (!urls.has(url.href)) return;
  event.respondWith((async()=>{
    const cache=await caches.open(name);
    return await cache.match(url.href) || fetch(req);
  })());
});
