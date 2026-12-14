/* Offline shell for VIGIL Inkpress.
 * Same-origin GET assets are network-first so updates stay in sync, with cache
 * fallback when the network is unavailable. GitHub relay calls under api/ are
 * never intercepted or cached. */
const CACHE_NAME='vigil-shell-v1';
const NETWORK_TIMEOUT=3500;
const PRECACHE=[
  './',
  './index.html',
  './assets/vigil.css',
  './assets/vigil-favicon.svg',
  './assets/vigil-mark.svg',
  './assets/liquid-displacement.png',
  './assets/paper-grain.svg',
  './assets/wallpaper-paper.svg',
  './assets/wallpaper-sage.svg',
  './assets/wallpaper-dawn-1672.webp',
  './assets/wallpaper-garden-1672.webp',
  './assets/wallpaper-mist-3200.webp',
  './assets/wallpaper-moon-3200.webp',
  './assets/wallpaper-moonrise-1672.webp',
  './assets/wallpaper-cloud-mist-2560.webp',
  './assets/typewriter-still-life.webp',
  './assets/motif-header-mountain.png',
  './assets/motif-mountain.png',
  './assets/motif-bamboo.png',
  './assets/motif-plum.png',
  './assets/motif-waves.png',
  './vendor/codemirror/codemirror.js',
  './vendor/codemirror/markdown.js',
  './vendor/codemirror/continuelist.js',
  './vendor/katex/katex.mjs',
  './src/main.js',
  './src/app/lifecycle.js',
  './src/app/offline.js',
  './src/app/resources.js',
  './src/app/router.js',
  './src/app/shortcuts.js',
  './src/app/state.js',
  './src/appearance/background.js',
  './src/appearance/settings.js',
  './src/controllers/appearance.js',
  './src/controllers/drafts.js',
  './src/controllers/editor.js',
  './src/controllers/entries.js',
  './src/controllers/entries-worker.js',
  './src/controllers/settings.js',
  './src/core/almanac.js',
  './src/core/calendar.js',
  './src/core/diagnostics.js',
  './src/core/entries.js',
  './src/core/format.js',
  './src/core/markdown.js',
  './src/core/math.js',
  './src/core/safe-html.js',
  './src/data/demo.js',
  './src/editor/formatting.js',
  './src/editor/live-markdown.js',
  './src/editor/unified-editor.js',
  './src/effects/spectral-drape.js',
  './src/github/api.js',
  './src/github/browser-diagnostics.js',
  './src/github/connection.js',
  './src/github/notebook.js',
  './src/glass/liquid-glass.js',
  './src/insights/insights.js',
  './src/security/git-crypt.js',
  './src/storage/backups.js',
  './src/storage/drafts.js',
  './src/storage/encrypted-transfer.js',
  './src/storage/footprint.js',
  './src/storage/repository.js',
  './src/storage/schema.js',
  './src/storage/transfer.js',
  './src/ui/action-dispatcher.js',
  './src/ui/almanac-controller.js',
  './src/ui/command-palette.js',
  './src/ui/data-controller.js',
  './src/ui/feedback.js',
  './src/ui/floating.js',
  './src/ui/github-controller.js',
  './src/ui/icons.js',
  './src/ui/motion.js',
  './src/ui/passphrase.js',
  './src/ui/tab-indicator.js',
  './src/ui/themed-select.js',
  './src/ui/views/about.js',
  './src/ui/views/almanac.js',
  './src/ui/views/calendar.js',
  './src/ui/views/chronicle.js',
  './src/ui/views/data.js',
  './src/ui/views/editor.js',
  './src/ui/views/entries.js',
  './src/ui/views/entry-cards.js',
  './src/ui/views/github.js',
  './src/ui/views/home.js',
  './src/ui/views/index.js',
  './src/ui/views/insights.js',
  './src/ui/views/page-heading.js',
  './src/ui/views/reader.js',
  './src/ui/views/settings.js',
  './src/ui/writing.js'
];

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_NAME);
    const scope=self.registration.scope;
    await Promise.all(PRECACHE.map(async path=>{
      const url=new URL(path,scope).href;
      const response=await fetch(url,{cache:'no-cache'});
      if(!response||!response.ok)throw new Error('Precache failed: '+path);
      await cache.put(url,response.clone());
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const names=await caches.keys();
    await Promise.all(names
      .filter(name=>name.startsWith('vigil-shell-')&&name!==CACHE_NAME)
      .map(name=>caches.delete(name)));
    await self.clients.claim();
  })());
});

function scopeInfo(){
  const scope=new URL(self.registration.scope);
  return {scope,path:scope.pathname};
}

function bypass(url){
  const {scope,path}=scopeInfo();
  if(url.origin!==scope.origin||!url.pathname.startsWith(path))return true;
  const relative=url.pathname.slice(path.length);
  return relative.startsWith('api/')||relative==='sw.js';
}

function withTimeout(promise,ms){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{
      const error=new Error('Network timeout');
      error.name='NetworkTimeout';
      reject(error);
    },ms);
    promise.then(
      value=>{clearTimeout(timer);resolve(value);},
      error=>{clearTimeout(timer);reject(error);}
    );
  });
}

async function networkFirst(request){
  const cache=await caches.open(CACHE_NAME);
  const network=fetch(request).then(async response=>{
    if(response&&response.status===200&&response.type!=='opaque'){
      try{await cache.put(request,response.clone());}catch{}
    }
    return response;
  });
  network.catch(()=>{});
  const cached=await cache.match(request,{ignoreSearch:true});
  if(!cached){
    try{return await network;}
    catch(error){
      if(request.mode==='navigate'){
        const fallback=await cache.match(new URL('index.html',self.registration.scope).href);
        if(fallback)return fallback;
      }
      throw error;
    }
  }
  try{
    return await withTimeout(network,NETWORK_TIMEOUT);
  }catch(error){
    return cached;
  }
}

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(!request||request.method!=='GET')return;
  let url;
  try{url=new URL(request.url);}catch{return;}
  if(bypass(url))return;
  event.respondWith(networkFirst(request));
});
