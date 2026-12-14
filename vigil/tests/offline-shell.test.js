import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,readdirSync} from 'node:fs';
import {registerOfflineShell} from '../src/app/offline.js';

const root=new URL('../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const swSource=read('sw.js');

function precacheList(){
  const block=swSource.match(/const PRECACHE=\[([\s\S]*?)\];/);
  assert.ok(block,'missing PRECACHE block');
  return [...block[1].matchAll(/'([^']+)'/g)].map(match=>match[1]);
}
function walk(directory,prefix){
  const files=[];
  for(const item of readdirSync(new URL(directory,root),{withFileTypes:true})){
    const path=prefix+item.name;
    if(item.isDirectory())files.push(...walk(directory+item.name+'/',path+'/'));
    else files.push(path);
  }
  return files;
}

test('离线壳预缓存完整：源码、资源与运行必需的 vendor 全部存在',()=>{
  const entries=precacheList();
  assert.equal(new Set(entries).size,entries.length);
  for(const path of entries){
    const file=path==='./'?'index.html':path.replace(/^\.\//,'');
    assert.doesNotThrow(()=>readFileSync(new URL(file,root)),path);
  }
  const sourceModules=walk('src/','src/').filter(file=>file.endsWith('.js'));
  for(const file of [...sourceModules,...walk('assets/','assets/')]){
    assert.ok(entries.includes('./'+file),`precache missing ${file}`);
  }
  for(const file of [
    'vendor/codemirror/codemirror.js',
    'vendor/codemirror/markdown.js',
    'vendor/codemirror/continuelist.js',
    'vendor/katex/katex.mjs'
  ])assert.ok(entries.includes('./'+file),`precache missing ${file}`);
  assert.ok(!entries.some(path=>path.includes('sw.js')),'service worker must not cache itself');
  assert.ok(!entries.some(path=>path.includes('api/')),'GitHub relay must not be precached');
});

function loadWorker(scopeUrl='https://example.test/vigil/'){
  const listeners={};
  const entries=new Map();
  let skipWaiting=false;
  let claim=false;
  const key=(request,ignoreSearch)=>{
    const raw=typeof request==='string'?request:request.url;
    const url=new URL(raw,scopeUrl);
    if(ignoreSearch)url.search='';
    return url.href;
  };
  const cache={
    async put(request,response){entries.set(key(request),response.clone());},
    async match(request,options={}){
      const found=entries.get(key(request,Boolean(options.ignoreSearch)));
      return found?found.clone():undefined;
    }
  };
  const caches={
    async open(){return cache;},
    async keys(){return ['vigil-shell-v1','vigil-shell-v0','unrelated-cache'];},
    async delete(){return true;}
  };
  let online=true;
  const calls=[];
  const fetchImpl=async(input,options)=>{
    const url=String(typeof input==='string'?input:input.url);
    calls.push({url,options});
    if(!online)throw new TypeError('Failed to fetch');
    return new Response('fresh:'+url,{status:200,headers:{'Content-Type':'text/plain'}});
  };
  const self={
    location:new URL('sw.js',scopeUrl),
    registration:{scope:scopeUrl},
    addEventListener:(type,handler)=>{listeners[type]=handler;},
    skipWaiting:async()=>{skipWaiting=true;},
    clients:{claim:async()=>{claim=true;}}
  };
  vm.runInContext(swSource,vm.createContext({
    self,caches,fetch:fetchImpl,URL,setTimeout,clearTimeout,console,Response
  }));
  return {
    listeners,entries,calls,
    flags:()=>({skipWaiting,claim}),
    setOnline:value=>{online=value;},
    body:url=>entries.get(url)?.text()
  };
}
function dispatch(worker,request){
  let responded=null;
  worker.listeners.fetch({request,respondWith:promise=>{responded=promise;}});
  return responded;
}

test('离线壳安装预缓存关键文件，激活时清理旧缓存并接管页面',async()=>{
  const worker=loadWorker();
  let installed;
  worker.listeners.install({waitUntil:promise=>{installed=promise;}});
  await installed;
  assert.equal(worker.flags().skipWaiting,true);
  for(const url of [
    'https://example.test/vigil/',
    'https://example.test/vigil/index.html',
    'https://example.test/vigil/assets/vigil.css',
    'https://example.test/vigil/src/main.js',
    'https://example.test/vigil/vendor/codemirror/codemirror.js'
  ])assert.equal(await worker.body(url),'fresh:'+url,url);
  let activated;
  worker.listeners.activate({waitUntil:promise=>{activated=promise;}});
  await activated;
  assert.equal(worker.flags().claim,true);
});

test('离线壳只接管同源静态 GET，GitHub 中继与非 GET 原样放行',async()=>{
  const worker=loadWorker();
  for(const request of [
    {method:'GET',url:'https://example.test/vigil/api/github/repos/demo/journal',mode:'cors'},
    {method:'GET',url:'https://example.test/vigil/api/vigil-bridge/repos',mode:'cors'},
    {method:'PUT',url:'https://example.test/vigil/assets/vigil.css',mode:'cors'},
    {method:'GET',url:'https://api.github.com/repos/demo/journal',mode:'cors'},
    {method:'GET',url:'https://example.test/other/app.js',mode:'no-cors'},
    {method:'GET',url:'https://example.test/vigil/sw.js',mode:'same-origin'}
  ]){
    assert.equal(dispatch(worker,request),null,`${request.method} ${request.url}`);
  }
  assert.equal(worker.calls.length,0);
});

test('离线壳：断网时静态资源与导航从缓存返回，联网时返回最新内容',async()=>{
  const worker=loadWorker();
  let installed;
  worker.listeners.install({waitUntil:promise=>{installed=promise;}});
  await installed;
  worker.setOnline(false);
  const css=await dispatch(worker,{method:'GET',url:'https://example.test/vigil/assets/vigil.css',mode:'no-cors'});
  assert.equal(await css.text(),'fresh:https://example.test/vigil/assets/vigil.css');
  const rootPage=await dispatch(worker,{method:'GET',url:'https://example.test/vigil/',mode:'navigate'});
  assert.equal(await rootPage.text(),'fresh:https://example.test/vigil/');
  const deep=await dispatch(worker,{method:'GET',url:'https://example.test/vigil/settings?tab=data',mode:'navigate'});
  assert.equal(await deep.text(),'fresh:https://example.test/vigil/index.html');

  worker.setOnline(true);
  const fresh=await dispatch(worker,{method:'GET',url:'https://example.test/vigil/assets/vigil.css',mode:'no-cors'});
  assert.equal(await fresh.text(),'fresh:https://example.test/vigil/assets/vigil.css');
  const saved=await worker.body('https://example.test/vigil/assets/vigil.css');
  assert.ok(saved,'online response should refresh the cache');
});

test('离线壳注册仅在安全上下文进行，并随部署子路径解析作用域',async()=>{
  const calls=[];
  const navigator={serviceWorker:{register(url,options){
    calls.push({url:String(url),scope:String(options.scope)});
    return Promise.resolve({});
  }}};
  assert.equal(registerOfflineShell({location:{protocol:'file:'},navigator,secure:true,moduleUrl:'file:///E:/vigil/src/app/offline.js'}),false);
  assert.equal(registerOfflineShell({location:{protocol:'https:'},navigator,secure:false,moduleUrl:'https://example.test/vigil/src/app/offline.js'}),false);
  assert.equal(calls.length,0);
  assert.equal(registerOfflineShell({
    location:{protocol:'https:'},navigator,secure:true,
    moduleUrl:'https://example.test/vigil/src/app/offline.js'
  }),true);
  assert.deepEqual(calls[0],{url:'https://example.test/vigil/sw.js',scope:'https://example.test/vigil/'});
  registerOfflineShell({
    location:{protocol:'http:'},navigator,secure:true,
    moduleUrl:'http://127.0.0.1:5173/src/app/offline.js'
  });
  assert.deepEqual(calls[1],{url:'http://127.0.0.1:5173/sw.js',scope:'http://127.0.0.1:5173/'});
  const silent={serviceWorker:{register:()=>Promise.reject(new Error('blocked'))}};
  assert.equal(registerOfflineShell({
    location:{protocol:'https:'},navigator:silent,secure:true,
    moduleUrl:'https://example.test/vigil/src/app/offline.js'
  }),true);
  await new Promise(resolve=>setImmediate(resolve));
});

test('主程序挂载离线壳，部署健康检查包含 sw.js',()=>{
  const main=read('src/main.js');
  assert.match(main,/import \{registerOfflineShell\} from '\.\/app\/offline\.js'/);
  assert.match(main,/render\(\);\s*registerOfflineShell\(\);/);
  assert.match(read('scripts/deploy.mjs'),/check "离线壳"\s+200 "\$H\/sw\.js"/);
});
