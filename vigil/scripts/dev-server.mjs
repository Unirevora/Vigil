import {handleGithubProxy} from './github-proxy.mjs';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {applyFontStyles,loadFontStyles} from './font-assets.mjs';
const fontStyles=loadFontStyles();
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const port=Number(process.env.PORT||5173);
const contentTypes={
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8',
  '.md':'text/plain; charset=utf-8',
  '.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.ico':'image/x-icon',
  '.ttf':'font/ttf','.woff':'font/woff','.woff2':'font/woff2'
};
createServer(async(req,res)=>{
  try{
    if(await handleGithubProxy(req,res))return;
    const pathname=decodeURIComponent(new URL(req.url||'/',`http://localhost:${port}`).pathname);
    const file=resolve(root,`.${pathname==='/'?'/index.html':pathname}`);
    if(file!==root && !file.startsWith(root+sep)){
      res.writeHead(403).end('Forbidden');return;
    }
    if(!(await stat(file)).isFile()){res.writeHead(404).end('Not Found');return;}
    let bytes=await readFile(file);
    // Tell the page that this origin has the same-origin GitHub relay, so it
    // is used on any host (e.g. https://server/vigil/ behind nginx), not only localhost.
    if(file===resolve(root,'index.html')){
      bytes=Buffer.from(bytes.toString('utf8').replace('</head>','  <meta name="vigil-relay" content="same-origin">\n</head>'),'utf8');
    }
    if(file===resolve(root,'assets/vigil.css'))bytes=applyFontStyles(bytes,fontStyles);
    // Only content-addressed URLs can safely outlive a release.
    const immutable=/^\/fonts\/subsets\/(title|text)-[a-f0-9]{24}\.woff2$/.test(pathname);
    const etag='"'+createHash('sha256').update(bytes).digest('hex')+'"';
    const headers={
      'Cache-Control':immutable?'public, max-age=31536000, immutable':'no-cache',
      ETag:etag
    };
    if((req.method==='GET'||req.method==='HEAD')&&req.headers['if-none-match']===etag){
      res.writeHead(304,headers).end();return;
    }
    res.writeHead(200,{
      'Content-Type':contentTypes[extname(file)]||'application/octet-stream',
      ...headers,
      'X-Content-Type-Options':'nosniff'
    }).end(bytes);
  }catch(error){
    // A rejected async handler previously tried to send a generic 404 even
    // after a proxy response had started, risking a dropped TCP connection
    // and an opaque TypeError in the browser. Preserve the stage and return
    // a structured same-origin error whenever headers are not yet sent.
    const path=String(req.url||'');
    const github=path.startsWith('/api/github/')||path.startsWith('/api/vigil-bridge/');
    const detail=String(error?.code||error?.name||'SERVER_ERROR').slice(0,40);
    if(github)console.error(`[Vigil local relay] unhandled request: ${detail}`);
    if(res.headersSent){res.destroy();return;}
    if(github){
      res.writeHead(500,{
        'Content-Type':'application/json; charset=utf-8',
        'X-Vigil-Github-Proxy':'1','Cache-Control':'no-store'
      }).end(JSON.stringify({code:'LOCAL_RELAY_ERROR',detail,
        message:'本地 GitHub 请求处理失败。请查看 npm run dev 所在终端的 GitHub relay 错误码。'}));
    }else{
      res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}).end('Not Found');
    }
  }
}).listen(port,'127.0.0.1',()=>{
  console.log(`Vigil MVP: http://127.0.0.1:${port}/`);
  console.log('GitHub local relay: /api/github/health (local only), /api/github/diagnose (real upstream)');
  console.log('Proxy can be configured in GitHub -> 本地网络与代理 (HTTP/SOCKS5).');
  console.log('Press Ctrl+C to stop.');
});
