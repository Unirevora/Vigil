import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {readFileSync} from 'node:fs';
import {githubProxyEnvironment,normalizeGithubProxySettings,openSocks5Tunnel,githubTransportFetch} from '../scripts/github-transport.mjs';
import {handleGithubProxy} from '../scripts/github-proxy.mjs';

function socksProxy({result=0,authentication=false}={}){
  let lastHostname='',count=0;
  const server=net.createServer(socket=>{
    let buffer=Buffer.alloc(0),phase='greeting';
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);
      while(true){
        if(phase==='greeting'){
          if(buffer.length<2)return;
          const n=buffer[1];
          if(buffer.length<2+n)return;
          const choices=[...buffer.subarray(2,2+n)];
          buffer=buffer.subarray(2+n);
          assert.equal(choices.includes(authentication?2:0),true);
          socket.write(Buffer.from([5,authentication?2:0]));
          phase=authentication?'auth':'request';
        }else if(phase==='auth'){
          if(buffer.length<2)return;
          const userLen=buffer[1];
          if(buffer.length<3+userLen)return;
          const passLen=buffer[2+userLen];
          if(buffer.length<3+userLen+passLen)return;
          buffer=buffer.subarray(3+userLen+passLen);
          socket.write(Buffer.from([1,0]));
          phase='request';
        }else if(phase==='request'){
          if(buffer.length<5)return;
          assert.deepEqual([...buffer.subarray(0,4)],[5,1,0,3]);
          const n=buffer[4];
          if(buffer.length<5+n+2)return;
          lastHostname=buffer.subarray(5,5+n).toString('ascii');
          const port=buffer.readUInt16BE(5+n);
          assert.equal(port,443);
          buffer=buffer.subarray(7+n);
          count++;
          socket.write(Buffer.from([5,result,0,1,127,0,0,1,0,1]));
          phase='done';
          return;
        }else return;
      }
    });
  });
  return {server,get host(){return lastHostname;},get count(){return count;}};
}

test('SOCKS5 proxies are recognized from HTTPS_PROXY and ALL_PROXY',()=>{
  assert.equal(githubProxyEnvironment({ALL_PROXY:'socks5h://127.0.0.1:1080'}).kind,'socks5');
  assert.equal(githubProxyEnvironment({HTTPS_PROXY:'socks5://127.0.0.1:1080'}).kind,'socks5');
  assert.equal(githubProxyEnvironment({HTTPS_PROXY:'https://localhost:8080'}).kind,'http');
  assert.equal(githubProxyEnvironment({NO_PROXY:'api.github.com',ALL_PROXY:'socks5://localhost:1080'}).enabled,false);
  assert.equal(githubProxyEnvironment({HTTPS_PROXY:'ftp://localhost:21'}).kind,'invalid');
});

test('manual proxy only accepts loopback host and sensible port',()=>{
  assert.deepEqual(normalizeGithubProxySettings({mode:'http',host:'127.0.0.1',port:7890}),{mode:'http',host:'127.0.0.1',port:7890});
  assert.deepEqual(normalizeGithubProxySettings({mode:'socks5',host:'localhost',port:'1080'}),{mode:'socks5',host:'localhost',port:1080});
  assert.throws(()=>normalizeGithubProxySettings({mode:'http',host:'10.0.0.2',port:7890}),/LOCAL/);
  assert.throws(()=>normalizeGithubProxySettings({mode:'http',host:'127.0.0.1',port:0}),/LOCAL/);
  assert.throws(()=>normalizeGithubProxySettings({mode:'http',host:'127.0.0.1',port:65536}),/LOCAL/);
  assert.throws(()=>normalizeGithubProxySettings({mode:'socks4',host:'127.0.0.1',port:1080}),/MODE/);
  assert.equal(githubProxyEnvironment({HTTPS_PROXY:'http://example:8080'}, {mode:'direct'}).reason,'MANUAL_DIRECT');
  assert.equal(githubProxyEnvironment({}, {mode:'socks5',host:'127.0.0.1',port:1080}).kind,'socks5');
});

test('SOCKS5 handshake requests api.github.com by name (remote DNS)',async()=>{
  const proxy=socksProxy();
  proxy.server.listen(0,'127.0.0.1');await once(proxy.server,'listening');
  try{
    const port=proxy.server.address().port;
    const socket=await openSocks5Tunnel(new URL(`socks5://127.0.0.1:${port}`));
    assert.equal(proxy.host,'api.github.com');assert.equal(proxy.count,1);
    socket.destroy();
  }finally{await new Promise(resolve=>proxy.server.close(resolve));}
});

test('SOCKS5 username/password authentication is supported for env URLs',async()=>{
  const proxy=socksProxy({authentication:true});
  proxy.server.listen(0,'127.0.0.1');await once(proxy.server,'listening');
  try{
    const port=proxy.server.address().port;
    const socket=await openSocks5Tunnel(new URL(`socks5://user:password@127.0.0.1:${port}`));
    assert.equal(proxy.host,'api.github.com');socket.destroy();
  }finally{await new Promise(resolve=>proxy.server.close(resolve));}
});

test('SOCKS5 connection rejection has an actionable code',async()=>{
  const proxy=socksProxy({result:5});
  proxy.server.listen(0,'127.0.0.1');await once(proxy.server,'listening');
  try{
    await assert.rejects(openSocks5Tunnel(new URL(`socks5://127.0.0.1:${proxy.server.address().port}`)),err=>err.code==='SOCKS_CONNECT_5');
  }finally{await new Promise(resolve=>proxy.server.close(resolve));}
});

test('manual proxy does not permit arbitrary URL targets',async()=>{
  await assert.rejects(githubTransportFetch('https://example.org/private',{}, {}, {mode:'http',host:'127.0.0.1',port:7890}),/only https/);
});

test('local relay exposes real upstream diagnostic distinct from health',async()=>{
  const server=http.createServer((req,res)=>handleGithubProxy(req,res,{
    fetchImpl:async()=>({ok:true,status:200,body:Readable.from([JSON.stringify({full_name:'octocat/Hello-World'})])}),timeoutMs:2000
  }));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;
  const base=`http://127.0.0.1:${port}`;
  try{
    const health=await (await fetch(base+'/api/github/health')).json();
    assert.equal(health.localOnly,true);assert.equal(health.upstreamTested,false);
    const test=await (await fetch(base+'/api/github/diagnose')).json();
    assert.equal(test.ok,true);assert.equal(test.upstreamStatus,200);
    const data=await (await fetch(base+'/api/github/proxy')).json();
    assert.equal(data.ok,true);
    const updated=await fetch(base+'/api/github/proxy',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({mode:'socks5',host:'127.0.0.1',port:1080})});
    assert.equal(updated.status,200);
    assert.equal((await updated.json()).effective.mode,'socks5');
    const blocked=await fetch(base+'/api/github/proxy',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({mode:'http',host:'192.168.0.8',port:80})});
    assert.equal(blocked.status,400);
    const crossOrigin=await fetch(base+'/api/github/proxy',{method:'POST',headers:{Origin:'https://evil.example.com','Content-Type':'application/json'},body:'{}'});
    assert.equal(crossOrigin.status,403);
  }finally{await new Promise(resolve=>server.close(resolve));}
});


test('diagnose does not claim HTTP 200 success if repository JSON cannot be read',async()=>{
  const server=http.createServer((req,res)=>handleGithubProxy(req,res,{
    fetchImpl:async()=>({ok:true,status:200,body:Readable.from(['incomplete response'])}),timeoutMs:2000
  }));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const response=await fetch(`http://127.0.0.1:${server.address().port}/api/github/diagnose`);
    assert.equal(response.status,502);
    const result=await response.json();
    assert.equal(result.ok,false);
    assert.equal(result.code,'GITHUB_INVALID_RESPONSE');
    assert.equal(result.detail,'INVALID_JSON');
  }finally{await new Promise(resolve=>server.close(resolve));}
});

{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const entry={id:'one',date:'2026-11-15',title:'私密札记',content:'# 今晚',createdAt:'2026-11-15T00:00:00.000Z',updatedAt:'2026-11-15T00:00:00.000Z'};
  const store=()=>{
   const m=new Map();return {
    get length(){return m.size;},key(index){return [...m.keys()][index]??null;},
    getItem(key){return m.get(key)??null;},setItem(key,val){m.set(key,String(val));},
    removeItem(key){m.delete(key);}
   };
  };

  test('GitHub API 代理明确支持环境代理并尊重 NO_PROXY',()=>{
   const cfg=githubProxyEnvironment({HTTPS_PROXY:'http://alice:secret@proxy.example.com:8080'});
   assert.equal(cfg.enabled,true);
   assert.equal(cfg.url.hostname,'proxy.example.com');
   assert.equal(githubProxyEnvironment({HTTPS_PROXY:'http://proxy.example:8080',NO_PROXY:'api.github.com'}).enabled,false);
   assert.equal(githubProxyEnvironment({HTTPS_PROXY:'http://proxy.example:8080',NO_PROXY:'.github.com'}).enabled,false);
   assert.equal(githubProxyEnvironment({HTTPS_PROXY:'socks5://proxy.example'}).enabled,true);
  });

  test('代理只允许固定 GitHub HTTPS 主机',async()=>{
   await assert.rejects(githubTransportFetch('https://example.com/user'),/only https/);
   await assert.rejects(githubTransportFetch('http://api.github.com/user'),/only https/);
  });

  test('代理不可用时返回明确的 CONNECT 状态，不直连第三方',async()=>{
    const {createServer}=await import('node:http');
    const {once}=await import('node:events');
    const proxy=createServer();
    let target='';
    proxy.on('connect',(req,socket)=>{
      target=req.url;
      socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n');
    });
    proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
    try{
      await assert.rejects(githubTransportFetch('https://api.github.com/repos/octocat/Hello-World',
        {method:'GET'}, {HTTPS_PROXY:`http://127.0.0.1:${proxy.address().port}`} ),
        error=>error.code==='PROXY_CONNECT_407');
      assert.equal(target,'api.github.com:443');
    }finally{await new Promise(resolve=>proxy.close(resolve));}
  });
}
