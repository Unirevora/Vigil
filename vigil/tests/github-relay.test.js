import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {handleGithubProxy} from '../scripts/github-proxy.mjs';
import {GithubClient} from '../src/github/api.js';
import {githubProxyEnvironment} from '../scripts/github-transport.mjs';

{

  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');


  async function withProxy(fetchImpl,run){
    const server=createServer((req,res)=>{
      Promise.resolve(handleGithubProxy(req,res,{fetchImpl,timeoutMs:1000}))
        .then(handled=>{if(!handled)res.writeHead(404).end();})
        .catch(()=>res.writeHead(500).end());
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const port=server.address().port;
    try{return await run(`http://127.0.0.1:${port}`);}
    finally{await new Promise(resolve=>server.close(resolve));}
  }

  test('本地同源通道可读取公开仓库，严格固定 GitHub 目标地址',async()=>{
    const seen=[];
    await withProxy(async(url,options)=>{
      seen.push({url,options});
      return new Response(JSON.stringify({full_name:'octocat/Hello-World',default_branch:'main'}),
        {status:200,headers:{'Content-Type':'application/json'}});
    },async(base)=>{
      const health=await fetch(base+'/api/github/health');
      assert.equal((await health.json()).ok,true);
      const r=await fetch(base+'/api/github/repos/octocat/Hello-World',{
        headers:{Origin:base}
      });
      assert.equal(r.status,200);
      assert.equal(r.headers.get('x-vigil-github-proxy'),'1');
      assert.equal((await r.json()).full_name,'octocat/Hello-World');
    });
    assert.equal(seen.length,1);
    assert.equal(seen[0].url,'https://api.github.com/repos/octocat/Hello-World');
    assert.equal(seen[0].options.method,'GET');
  });

  test('客户端携带 SHA 的提交走受限同源通道，不存储 Token',async()=>{
    let intercepted;
    await withProxy(async(url,options)=>{
      intercepted={url,options};
      return new Response(JSON.stringify({content:{sha:'newsha'},commit:{sha:'commitsha'}}),
        {status:200,headers:{'Content-Type':'application/json'}});
    },async(base)=>{
      const r=await fetch(`${base}/api/github/repos/octocat/notes/contents/diary/test.md`,{
        method:'PUT',headers:{Origin:base,'Authorization':'Bearer ghp_testing_token','Content-Type':'application/json'},
        body:JSON.stringify({message:'update',content:'ZGF0YQ==',sha:'oldsha'})
      });
      assert.equal(r.status,200);
      assert.equal((await r.json()).content.sha,'newsha');
    });
    assert.equal(intercepted.options.headers.Authorization,'Bearer ghp_testing_token');
    assert.equal(JSON.parse(intercepted.options.body.toString('utf8')).sha,'oldsha');
    assert.equal(intercepted.url,'https://api.github.com/repos/octocat/notes/contents/diary/test.md');
  });

  test('代理拒绝外部来源、任意 URL、任意方法和非仓库 API',async()=>{
    let called=false;
    await withProxy(async()=>{called=true;return new Response('{}',{status:200});},async(base)=>{
      const cross=await fetch(base+'/api/github/repos/octocat/Hello-World',{
        headers:{Origin:'https://evil.example'}});
      assert.equal(cross.status,403);
      const bad=await fetch(base+'/api/github/https:%2F%2Fevil.example/');
      assert.equal(bad.status,400);
      const put=await fetch(base+'/api/github/repos/octocat/Hello-World',{
        method:'PUT',headers:{Origin:base,'Content-Type':'application/json'},body:'{}'});
      assert.equal(put.status,405);
    });
    assert.equal(called,false);
  });

  test('代理把上游 DNS 网络失败反馈为结构化错误（不泄漏令牌）',async()=>{
    await withProxy(async()=>{const e=new TypeError('fetch failed');e.cause={code:'EAI_AGAIN'};throw e;},async(base)=>{
      const r=await fetch(base+'/api/github/repos/octocat/Hello-World',{
        headers:{Origin:base,Authorization:'Bearer confidentialtoken'}});
      assert.equal(r.status,502);
      const json=await r.json();
      assert.equal(json.code,'GITHUB_UNREACHABLE');
      assert.equal(json.detail,'EAI_AGAIN');
      assert.equal(JSON.stringify(json).includes('confidentialtoken'),false);
    });
  });
}

{

  async function withBrowserStubs(fetcher,fn){
    const previousFetch=globalThis.fetch;
    const previousLocation=Object.getOwnPropertyDescriptor(globalThis,'location');
    globalThis.fetch=fetcher;
    Object.defineProperty(globalThis,'location',{value:{protocol:'http:',hostname:'127.0.0.1'},configurable:true});
    try{return await fn();}
    finally{
      globalThis.fetch=previousFetch;
      if(previousLocation)Object.defineProperty(globalThis,'location',previousLocation);
      else delete globalThis.location;
    }
  }

  test('localhost relay connection failures must not silently retry via browser direct',async()=>{
    const calls=[];
    await withBrowserStubs(async url=>{
      calls.push(String(url));
      if(String(url).startsWith('api/github/'))throw Object.assign(new TypeError('Failed to fetch'),{code:'ECONNRESET'});
      throw new Error('DANGEROUS_BROWSER_FALLBACK');
    },async()=>{
      const api=new GithubClient();
      api.setConfig({owner:'octocat',repo:'Hello-World'});
      await assert.rejects(()=>api.getRepository(),/本地 GitHub 同源转发请求失败.*ECONNRESET/);
    });
    assert.equal(calls.length,1);
    assert.match(calls[0],/^api\/github\/repos\/octocat\/Hello-World/);
  });

  test('explicit localhost relay 502 preserves diagnostic reason, not a generic TypeError',async()=>{
    const calls=[];
    await withBrowserStubs(async url=>{
      calls.push(String(url));
      return {
        ok:false,status:502,
        headers:{get:name=>name.toLowerCase()==='x-vigil-github-proxy'?'1':null},
        json:async()=>({code:'GITHUB_UNREACHABLE',detail:'ECONNREFUSED',transport:'MANUAL',message:'本机代理端口拒绝连接'})
      };
    },async()=>{
      const api=new GithubClient();
      api.setConfig({owner:'octocat',repo:'Hello-World'});
      await assert.rejects(()=>api.getRepository(),/本机代理端口拒绝连接（ECONNREFUSED；MANUAL）/);
    });
    assert.equal(calls.length,1);
  });

  test('Clash mixed port 7897 can be routed through manual HTTP or SOCKS5',()=>{
    const http=githubProxyEnvironment({HTTPS_PROXY:'http://example.invalid:1234'},
      {mode:'http',host:'127.0.0.1',port:7897});
    const socks=githubProxyEnvironment({},
      {mode:'socks5',host:'127.0.0.1',port:7897});
    assert.equal(http.enabled,true);
    assert.equal(http.kind,'http');
    assert.equal(http.reason,'MANUAL');
    assert.equal(http.url.port,'7897');
    assert.equal(socks.kind,'socks5');
    assert.equal(socks.url.port,'7897');
  });
}
