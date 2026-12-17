const prefix="hidrantes-"+self.registration.scope+"-";
 const version=prefix+"movil-v7";
 self.oninstall=e=>e.waitUntil(caches.open(version).then(c=>c.addAll(["./","./app.js","./checklist-template.xlsx","./config.js","./exceljs.min.js","./hydrant-180.png","./hydrant-192.png","./hydrant-512.png","./icon.svg","./index.html","./manifest.webmanifest","./seed-data.js","./styles.css","./sync.js"].map(x=>new Request(x,{cache:"reload"})))).then(()=>self.skipWaiting()));
 self.onactivate=e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==version).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
 self.onfetch=e=>{if(e.request.method==="GET"&&e.request.url.startsWith(self.registration.scope))e.respondWith(caches.open(version).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)))};
 
