import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GithubClient,normalizeRepoConfig,normalizePath,decodeGithubBase64,encodeGithubBase64,isMarkdownPath} from '../src/github/api.js';
import {githubDraftKey,githubDraftSnapshot,githubNoteTitle,githubEntriesScope} from '../src/github/notebook.js';
import {githubView} from '../src/ui/views/github.js';

test('可解析仓库 URL、目录、分支并拒绝越界路径',()=>{
  assert.deepEqual(normalizeRepoConfig({
    repoUrl:'https://github.com/octocat/Hello-World',branch:'feature/my-notes',folder:'notes/2026'
  }),{owner:'octocat',repo:'Hello-World',branch:'feature/my-notes',folder:'notes/2026'});
  assert.throws(()=>normalizePath('../private'),/相对路径/);
  assert.equal(isMarkdownPath('notes/日记.md'),true);
  assert.equal(isMarkdownPath('assets/private.txt'),false);
});
test('Unicode Markdown 通过 Base64 往返，包含 emoji',()=>{
  const source='# 中文标题\n\n一段手记 🍃';
  assert.equal(decodeGithubBase64(encodeGithubBase64(source)),source);
});
test('公开仓库可匿名读取目录、文件与 UTF-8 正文',async()=>{
  const calls=[];
  const fetcher=async(url,options)=>{
    calls.push({url,options});
    const response=url.includes('/contents/notes/%E6%89%8B%E8%AE%B0.md')
      ?{type:'file',path:'notes/手记.md',sha:'oldsha',encoding:'base64',
        content:encodeGithubBase64('# 今天\n\n文字'),html_url:'https://github.com/octocat/Hello-World/blob/main/notes/note.md'}
      :[{type:'file',name:'手记.md',path:'notes/手记.md',sha:'oldsha'},
         {type:'file',name:'photo.jpg',path:'notes/photo.jpg'},
         {type:'dir',name:'diary',path:'notes/diary'}];
    return {ok:true,status:200,json:async()=>response};
  };
  const api=new GithubClient(fetcher);
  api.setConfig({owner:'octocat',repo:'Hello-World',branch:'main',folder:'notes'});
  const files=await api.listFolder('notes');
  assert.equal(files.length,2);
  const note=await api.readNote('notes/手记.md');
  assert.equal(note.content,'# 今天\n\n文字');
  assert.equal(calls.every(c=>!('Authorization' in c.options.headers)),true);
});
test('提交必须明确令牌、携带原 SHA 防止盲目覆盖',async()=>{
  let sent;
  const api=new GithubClient(async(url,options)=>{
    if(url.includes('.gitattributes'))return {ok:false,status:404,json:async()=>({message:'Not found'})};
    sent={url,options};
    return {ok:true,status:200,json:async()=>({content:{sha:'newsha'},commit:{sha:'commit'}})};
  });
  api.setConfig({owner:'octocat',repo:'diary'});
  await assert.rejects(()=>api.saveNote({path:'notes/a.md',content:'测试'}),/令牌/);
  api.setToken('secret-dont-store-me');
  const saved=await api.saveNote({path:'notes/a.md',content:'# 新内容',sha:'oldsha'});
  const payload=JSON.parse(sent.options.body);
  assert.equal(sent.options.headers.Authorization,'Bearer secret-dont-store-me');
  assert.equal(payload.sha,'oldsha');
  assert.equal(decodeGithubBase64(payload.content),'# 新内容');
  assert.equal(saved.sha,'newsha');
  api.forgetToken();
  assert.equal(api.canWrite,false);
});
test('GitHub 409 冲突不允许误报保存成功',async()=>{
  const api=new GithubClient(async(url)=>url.includes('.gitattributes')?{ok:false,status:404,json:async()=>({})}:{ok:false,status:409,json:async()=>({message:'Conflict'})});
  api.setConfig({owner:'octocat',repo:'diary'});
  api.setToken('token');
  await assert.rejects(()=>api.saveNote({path:'a.md',content:'内容',sha:'badsha'}),/版本冲突/);
});

test('新建远端 Markdown 文件时省略旧 SHA，并使用指定分支',async()=>{
  let request;
  const api=new GithubClient(async(url,options)=>{
    if(url.includes('.gitattributes'))return {ok:false,status:404,json:async()=>({message:'Not found'})};
    request={url,options};
    return {ok:true,status:201,json:async()=>({content:{sha:'new-file-sha'}})};
  });
  api.setConfig({owner:'octocat',repo:'diary',branch:'writing'});
  api.setToken('temporary-token');
  const result=await api.saveNote({path:'notes/new.md',content:'# 第一篇'});
  const payload=JSON.parse(request.options.body);
  assert.equal('sha' in payload,false);
  assert.equal(payload.branch,'writing');
  assert.equal(decodeGithubBase64(payload.content),'# 第一篇');
  assert.equal(result.sha,'new-file-sha');
});

{
  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('GitHub notebook keys are namespaced by branch/repo/path',()=>{
   const conf={owner:'someone',repo:'letters',branch:'main',folder:'notes'};
   const key=githubDraftKey(conf,'notes/今日.md');
   assert.match(key,/^github:[a-f0-9]{32}$/);
   assert.notEqual(key,githubDraftKey({...conf,branch:'other'},'notes/今日.md'));
   assert.notEqual(key,githubDraftKey({...conf,repo:'other'},'notes/今日.md'));
   assert.equal(githubNoteTitle('notes/今天下午.markdown'),'今天下午');
   assert.equal(githubDraftSnapshot({path:'notes/a.md',content:'# 文字'}).content,'# 文字');
   assert.deepEqual(githubEntriesScope(conf,'notes/day'),{root:'notes',current:'notes/day',canGoBack:true});
   assert.throws(()=>githubEntriesScope(conf,'secret'),/范围/);
  });

  test('GitHub UI controller exposes every action and only its public API',async()=>{
   const {createGithubController}=await import('../src/ui/github-controller.js');
   const noop=()=>{};
   const controller=createGithubController({
    state:{},gh:{},gitClient:{},storage:{},$:noop,render:noop,navigate:noop,
    canLeave:noop,startGithubEditor:noop,drafts:{},refreshDrafts:noop,draftKey:noop,
    trackDraftFromInputs:noop,saveDraftLocal:noop,updateDraftStatus:noop
   });
   const expectedActions=[
    'github-connect','github-go-library','github-refresh-note','github-connect-public',
    'github-test-network','github-browser-check','github-proxy-apply','github-proxy-clash',
    'github-key-import','github-check','github-key-lock','github-disconnect','github-settings',
    'github-refresh','github-folder','github-note','github-parent','github-edit',
    'github-cancel-edit','github-save','github-new','github-new-cancel','github-new-confirm',
    'gitcrypt-local-encrypt','gitcrypt-local-decrypt'
   ];
   assert.deepEqual(Object.keys(controller.actions).sort(),expectedActions.sort());
   for(const action of expectedActions)assert.equal(typeof controller.actions[action],'function',action);
   assert.deepEqual(Object.keys(controller).sort(),[
    'actions','ensureGithubProxyStatus','importKeyFile','processLocalFile',
    'saveFromGithubView','saveGithubEntry'
   ].sort());
  });

  test('GitHub SHA preserved, no anonymous remote write, git-crypt blocks plaintext',async()=>{
   let saved;
   const api=new GithubClient(async(url,options)=>{
    if(url.includes('.gitattributes')){
     return {ok:true,status:200,json:async()=>({type:'file',encoding:'base64',content:encodeGithubBase64('*.md filter=git-crypt diff=git-crypt'),sha:'att'})};
    }
    saved={url,options};
    return {ok:true,status:200,json:async()=>({content:{sha:'nextsha'}})};
   });
   api.setConfig({owner:'someone',repo:'notes',folder:''});
   await assert.rejects(()=>api.saveNote({path:'a.md',content:'# 你好',sha:'base'}),/令牌/);
   api.setToken('temporary');
   await assert.rejects(()=>api.saveNote({path:'a.md',content:'# 你好',sha:'base'}),/禁止明文提交/);
   assert.equal(saved,undefined);
  });
}

{

  const read=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');

  // GitHub's published CORS preflight examples do not necessarily allow this
  // custom request header. Pin the version at the local Node relay instead.

  test('浏览器直连 GitHub 时不发送多余版本头，避免 CORS 预检失败',async()=>{
    let seen;
    const api=new GithubClient(async(url,options)=>{
      seen={url,headers:options.headers};
      return {ok:true,status:200,headers:{get:()=>null},json:async()=>({full_name:'octocat/Hello-World'})};
    });
    api.setConfig({owner:'octocat',repo:'Hello-World'});
    await api.getRepository();
    assert.equal(seen.url,'https://api.github.com/repos/octocat/Hello-World');
    assert.ok(!Object.hasOwn(seen.headers,'X-GitHub-Api-Version'));
    assert.equal(seen.headers.Accept,'application/json'); // match successful browser probe
  });

  test('本地转发仍保留明确且支持的 GitHub API 版本',()=>{
    const src=read('scripts/github-proxy.mjs');
    assert.match(src,/2022-11-28/);
    assert.match(src,/api\.github\.com/);
    assert.match(src,/MAX_BODY=/);
    assert.match(src,/ORIGIN_DENIED/);
  });

  test('连接诊断按钮与单一入口已接入 GitHub 页面与事件',()=>{
    assert.match(read('src/ui/views/github.js'),/data-action="github-test-network"/);
    const controller=read('src/ui/github-controller.js');
    assert.match(controller,/['"]github-test-network['"]\s*:/);
    assert.doesNotMatch(controller,/(?:from\s*|import\s*\(\s*)['"][^'"]*main\.js['"]/);
    assert.match(read('src/main.js'),/new GithubClient\(\)/);
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('服务器锁定代理时不再显示代理表单与 Clash 按钮',()=>{
    const gh={connected:false,config:null,proxyLocked:true,proxySettings:{mode:'env'},files:[]};
    const locked=githubView({github:gh,drafts:[],entries:[]});
    assert.match(locked,/已固定为直连/);
    assert.doesNotMatch(locked,/github-proxy-clash|ghProxyHost/);
    const local=githubView({github:{...gh,proxyLocked:false},drafts:[],entries:[]});
    assert.match(local,/github-proxy-clash/);
    const controller=read('src/ui/github-controller.js');
    assert.match(controller,/gh\.proxyLocked=data\.locked===true/);
    assert.doesNotMatch(controller,/(?:from\s*|import\s*\(\s*)['"][^'"]*main\.js['"]/);
    assert.match(read('scripts/github-proxy.mjs'),/const USER_AGENT=`Vigil\/\$\{VERSION\}`/);
    assert.doesNotMatch(read('scripts/github-proxy.mjs'),/1\.5\.6/);
  });
}
