import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,statSync} from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {buildCSS} from '../scripts/build-css.mjs';
import {readStyles,styleModules,plain,readStyle} from './support/styles.js';
import {DEFAULT_APPEARANCE,normalizeAppearance} from '../src/appearance/settings.js';
import {handleGithubProxy} from '../scripts/github-proxy.mjs';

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

  test('24 层样式来源合并为一次运行时请求，并保留覆盖顺序',async()=>{
   const manifest=JSON.parse(read('scripts/style-order.json'));
   const html=read('index.html');
   assert.equal((html.match(/rel="stylesheet"/g)||[]).length,1);
   assert.match(html,/href="assets\/vigil\.css"/); // document-relative: works under a sub-path
   // Modules are named by feature, not by release, and design tokens load first.
   assert.ok(manifest.styles.every(s=>!/-?\d{3}\.css$/.test(s)));
   assert.equal(manifest.styles[0],'/src/styles/tokens.css');
   for(const name of ['base','shell','controls','home','entries','reader','editor','chronicle','settings','tabs','surfaces'])
    assert.ok(manifest.styles.includes(`/src/styles/${name}.css`),name);
   const result=await buildCSS({write:false});
   assert.equal(result.styles,manifest.styles.length);
   assert.equal(plain(result.output).includes('background:rgba(47,51,58,.97);'),true);
   assert.match(result.output,/src\/styles\/surfaces\.css/);
  });

  test('暗色对比规则显式覆盖统计、回顾、顶栏，不能只覆盖文字',()=>{
   const css=readStyles();
   assert.match(css,/\.insight-metric strong/);
   assert.match(css,/\.reflection-panel blockquote/);
   assert.match(css,/\.insight-metric\{[\s\S]*?background:/);
   assert.match(css,/\.topbar::before/);
   assert.match(plain(css),/background:none/);
  });
}

{

  const sample={
    editingId:null,draft:{title:'新手记',date:'2026-11-15',content:'# 主标题\n\n一些正文',tags:[],mood:''},
    editorMode:'live',editorOutlineOpen:false,zenMode:false,draftStatus:'已暂存',
  };

  test('响应式细修样式在入口页面最后加载',()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    const css=readStyles();
    assert.match(html,/assets\/vigil\.css/);
    assert.ok(styleModules().includes('/src/styles/editor.css'));
    assert.match(css,/@media ?\(max-width:680px\)/);
    assert.match(css,/reading-paper/);
    assert.match(plain(css),/glass-dock\{display:none\}/);
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
  const base={
    entries:[],drafts:[],backups:[],calendarMonth:'2026-11',calendarSelected:'2026-11-15',
    almanacDate:'2026-11-15',seasonTab:'calendar',almanacPreview:false,settingsTab:'appearance',
    appearance:DEFAULT_APPEARANCE,github:{connected:false,config:null},aboutDiagnostics:null,
    storageError:'',corruptStorage:false,katexAvailable:true,entriesSource:'local',filters:{},query:'',
    editingId:null,draft:{title:'新手记',date:'2026-11-15',content:'# 主标题\n\n## 小节',tags:[],mood:''},
    editorMode:'live',editorOutlineOpen:false,zenMode:false,draftStatus:'已暂存'
  };

  test('标签无背景高亮，只有更粗的圆角主题色下划线，并放在最高层 overrides',()=>{
    const css=plain(readStyles());
    assert.match(css,/@layer overrides\{/);
    assert.match(css,/--vigil-tab-bar:4px/);
    const active=css.match(/\.vigil-tabs \.vigil-tab\.active\{([^}]*)\}/);
    assert.ok(active,'active tab rule exists');
    assert.match(active[1],/background:transparent/);
    assert.match(css,/\.vigil-tab::after\{[^}]*height:var\(--vigil-tab-bar\);border-radius:999px;[^}]*background:var\(--appearance-accent\)/);
    assert.ok(styleModules().includes('/src/styles/tabs.css'));
  });

  test('毛玻璃覆盖卡片、面板、菜单、对话框、阅读与写作稿纸',()=>{
    // Every selector of every rule that applies the frosted-glass blur.
    const rules=plain(readStyles());
    const frosted=[...rules.matchAll(/([^{}]+)\{[^{}]*backdrop-filter:var\(--glass-panel-blur\)/g)].map(m=>m[1]).join(',');
    for(const surface of ['.note-card','.filter-panel','.vintage-panel','.insight-panel','.unified-toolbar','.editor-outline-sidebar','.modal','.pagination-card'])
      assert.ok(frosted.includes(surface),`${surface} is frosted`);
    assert.match(rules,/\.settings-window\{[^}]*backdrop-filter:var\(--glass-panel-blur\)/);
    assert.doesNotMatch(readStyle('surfaces'),/\.settings-hub-panel/);
    // Papers are frosted through a ::before underlay, never on the element itself
    // (backdrop-filter would capture the position:fixed outline drawer).
    assert.match(frosted,/:is\(\.reading-paper,\.editor-paper\)::before/);
    assert.match(rules,/:is\(\.reading-paper,\.editor-paper\)\{[^}]*backdrop-filter:none/);
    assert.match(readStyles(),/prefers-reduced-transparency:reduce/);
    assert.match(rules,/\.refined-editor \.unified-toolbar\{[^}]*backdrop-filter:none/,'工具栏不再阻断菜单的背景采样');
    assert.match(rules,/\.refined-editor \.editor-dropdown-panel\{background-color:var\(--glass-menu-bg\)/);
    assert.doesNotMatch(rules,/\.refined-editor \.editor-toolbar-slim\{background:color-mix|\.refined-editor \.editor-dropdown-panel\{background:color-mix/,'旧的重复玻璃背景不再出现');
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('命令面板等对话框使用更厚的玻璃，浅色模式下不会被遮罩染灰',()=>{
    const css=plain(readStyles());
    assert.match(css,/:root\{--glass-dialog-bg:color-mix\(in srgb,var\(--surface\) 92%,transparent\)\}/);
    for(const dialog of ['.modal-layer .modal','.command-dialog','.passphrase-dialog'])
      assert.ok(css.includes(`${dialog}{background-color:var(--glass-dialog-bg)`),dialog);
  });

  test('滚动条全部隐藏，焦点不再出现主题色方框，键盘焦点只留淡淡光晕',()=>{
    assert.equal(styleModules().at(-1),'/src/styles/focus.css','focus policy loads last');
    const css=plain(readStyle('focus'));
    assert.match(css,/@layer overrides\{/);
    assert.match(css,/\*\{scrollbar-width:none\}/);
    assert.match(css,/\*::-webkit-scrollbar\{display:none/);
    assert.match(css,/:focus,:focus-visible\{outline:none\}/);
    assert.match(css,/:is\(input,textarea,select,\[contenteditable\],\.CodeMirror textarea\):focus\{outline:none/);
    assert.match(css,/outline:2px solid color-mix\(in srgb,var\(--appearance-accent\) 26%,transparent\)/);
  });
}

{

  const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const exists=file=>existsSync(new URL('../'+file,import.meta.url));

  test('层叠顺序与面板、正文、动效三组样式接口只在 tokens 定义',()=>{
    const tokens=readStyle('tokens');
    assert.match(tokens, /@layer vendor, base, tuned, overrides, states;/);
    for(const name of ['--panel-bg','--panel-edge','--panel-shadow','--panel-radius','--panel-gap',
      '--prose-size','--prose-leading','--prose-measure','--prose-spacing','--motion-page']){
      assert.match(tokens,new RegExp(`${name}:`),name);
    }
    const modules=styleModules()
      .filter(path=>path.startsWith('/src/styles/')&&path!=='/src/styles/tokens.css')
      .map(path=>path.replace('/src/styles/',''));
    assert.ok(modules.length>=15);
    for(const name of modules){
      assert.doesNotMatch(read('src/styles/'+name),/var\(--glass-panel-(bg|edge|shadow)\)/,`${name} 应使用 --panel-* 接口`);
      assert.doesNotMatch(plain(read('src/styles/'+name)),/!\s*important/i,`${name} 不应再使用 !important`);
    }
    assert.match(read('scripts/build-css.mjs'), /@layer vendor\{/,'第三方样式由构建器放进最低层');
  });

  test('侧栏品牌区按内容宽度缩放，文字不再被裁切',()=>{
    const shell=plain(readStyle('shell'));
    assert.match(shell,/\.sidebar-inner\{container-type:inline-size\}/);
    assert.match(shell,/\.sidebar \.brand > div:not\(\.brand-seal\)\{[^}]*flex:none;overflow:hidden/);
    assert.match(shell,/\.sidebar \.brand-name\{font:600 24px\/1\.27 var\(--font-display\);[^}]*white-space:nowrap/);
    assert.match(shell, /@supports \(width:1cqw\)\{[\s\S]*?\.sidebar \.brand-name\{font-size:clamp\(19px,14\.2cqw,30px\)\}/);
  });

  test('编辑器与公式库按需加载，首页不再预载',()=>{
    assert.doesNotMatch(read('index.html'),/<script[^>]+vendor\/codemirror/);
    const resources=read('src/app/resources.js');
    assert.match(resources,/export function ensureWriting/);
    assert.match(resources,/vendor\/codemirror\//);
    const main=read('src/main.js');
    assert.match(main,/import \{ensureWriting,preloadWriting\} from '\.\/app\/resources\.js'/);
    assert.match(main,/await ensureWriting\(\)/);
    const math=read('src/core/math.js');
    assert.match(math,/export async function loadMath/);
    assert.doesNotMatch(math,/^import katex/m);
    assert.match(math,/vigil-formula/);
  });

  test('main.js 只装配，职责移入 app/ 与 controllers/',()=>{
    const main=read('src/main.js');
    for(const name of ['applyAppearance','renderSettings','navigate','changedDraft','saveDraftLocal',
      'fitEditorFrame','toggleOutlineSidebar','toggleZenMode','setEditorMode']){
      assert.doesNotMatch(main,new RegExp(`function ${name}\\(`),name);
    }
    const files=[
      'src/app/state.js','src/app/router.js','src/app/resources.js','src/app/shortcuts.js','src/app/lifecycle.js',
      'src/controllers/drafts.js','src/controllers/appearance.js','src/controllers/settings.js',
      'src/controllers/entries.js','src/controllers/editor.js'
    ];
    for(const file of files)assert.ok(exists(file),file);
    for(const file of files)assert.doesNotMatch(read(file),/from ['"][^'"]*main\.js['"]/,file);
  });

  test('首页纸面文字来自当前手记，旧打字机样式与视图已删除',()=>{
    const home=read('src/ui/views/home.js');
    assert.match(home,/class="desk-sheet"/);
    assert.match(home,/metrics\.total/);
    assert.match(home,/latest\?\.title/);
    assert.match(home,/那年今日/);
    assert.match(home,/继续上次写作/);
    assert.equal(exists('src/ui/views/hero-paper.js'),false);
    assert.doesNotMatch(readStyles(),/\.typewriter-(paper|shell|roller|keybed|scene)/);
  });

  test('列表布局与分页动作已注册，写作选项与选区工具存在',()=>{
    const main=read('src/main.js');
    assert.match(main,/'entry-layout':changeLayout/);
    assert.match(main,/'entry-more':loadMore/);
    const editor=read('src/ui/views/editor.js');
    assert.match(editor,/id="writingFollow"/);
    assert.match(editor,/id="writingHide"/);
    assert.match(editor,/class="writing-selection"/);
  });

  test('阅读转场与保存印记服从动效偏好',()=>{
    const motion=read('src/ui/motion.js');
    assert.match(motion,/export async function openPaper/);
    assert.match(motion,/startViewTransition/);
    assert.match(motion,/root\.dataset\.motion==='subtle'/);
    assert.match(readStyles(),/::view-transition-group\(manuscript\)/);
    assert.match(readStyles(),/\.toast\.stamped::before/);
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('水墨暗纹日夜适配，清理残留硬编码色值与桌面无效胶囊规则',()=>{
    const home=readStyle('home');
    const insights=readStyle('insights');
    const dialogs=readStyle('dialogs');
    const base=readStyle('base');
    assert.match(home,/\.heritage-stat::before,\.illustrated-slip::before\{[^}]*mix-blend-mode:multiply/);
    assert.match(home,/:root\[data-theme=night\] :is\(\.heritage-stat,\.season-teaser,\.home-quick-row \.draft-banner\)::before\{[^}]*mix-blend-mode:screen/);
    assert.doesNotMatch(plain(home),/\.heritage-stat::before\{display:none\}/);
    assert.doesNotMatch(home,/body\[data-page=home\] \.glass-dock\{display:flex\}/);
    assert.doesNotMatch(home,/rgba\(249,240,222,\.72\)/,'夜间次级按钮不再继承暖米色实底');
    assert.doesNotMatch(insights,/body\[data-page=insights\] \.glass-dock\{display:flex\}/);
    assert.doesNotMatch(insights,/#476d61|#345953/);
    assert.doesNotMatch(dialogs,/#413b43|#615560|#413941/);
    assert.match(dialogs,/:root\[data-theme=night\] \.command-result\.active\{[^}]*var\(--appearance-accent\)/);
    assert.match(plain(base),/:root\[data-theme=night\] \.heritage-copy\{background:transparent\}/);
  });

  test('桌面侧栏折叠文字平滑过渡，弹层补齐退场动画，线索页接入纸片入场',()=>{
    const shell=readStyle('shell');
    const dialogs=readStyle('dialogs');
    const motionCss=readStyle('motion');
    const motionJs=read('src/ui/motion.js');
    const passphraseJs=read('src/ui/passphrase.js');
    assert.match(plain(shell),/@media \(min-width:901px\)\{[\s\S]*?\.shell\.sidebar-collapsed \.nav-full\{max-width:0;opacity:0/);
    assert.doesNotMatch(shell,/^\.shell\.sidebar-collapsed \.nav-full\{display:none\}/m);
    assert.doesNotMatch(readStyle('settings'),/\.appearance-entry :is\(\.nav-full,\.nav-short\)\{display:none\}/);
    assert.match(motionCss,/@keyframes dialog-exit\{/);
    assert.match(dialogs,/\.modal-layer\.is-closing \.modal\{animation:dialog-exit/);
    assert.match(dialogs,/\.command-layer\.is-closing \.command-dialog,\.passphrase-layer\.is-closing \.passphrase-dialog\{animation:dialog-exit/);
    assert.match(passphraseJs,/first\.value='';again\.value='';/);
    for(const selector of ['.insight-metric','.insight-panel','.pagination-card','.reader-backlinks','.empty'])
      assert.ok(motionJs.includes(`'${selector}'`),`${selector} has entrance motion`);
  });

  test('回响卡与空状态并入毛玻璃契约，阅读稿纸保持纯净无冗余内套框',()=>{
    const rules=plain(readStyles());
    assert.match(rules,/\.main-inner \.reading-paper::after\{display:none\}/);
    const frosted=[...rules.matchAll(/([^{}]+)\{[^{}]*backdrop-filter:var\(--glass-panel-blur\)/g)].map(m=>m[1]).join(',');
    for(const surface of ['.reader-backlinks','.empty','.reflection-panel','.pagination-card'])
      assert.ok(frosted.includes(surface),`${surface} is frosted`);
    assert.match(readStyle('controls'),/\.empty-icon\{[^}]*var\(--appearance-accent-soft\)/);
  });

  test('四级圆角标尺、等宽统计数字与不干扰测量的实时块描边',()=>{
    const tokens=readStyle('tokens');
    const editor=readStyle('editor');
    const css=readStyles();
    for(const token of ['--radius-sm:10px','--radius-md:14px','--radius-lg:20px','--radius-pill:999px'])
      assert.ok(tokens.includes(token),token);
    for(const rule of [
      /\.home-layout \.heritage-stat strong\{[^}]*font-variant-numeric:tabular-nums/,
      /\.insight-metric strong\{[^}]*font-variant-numeric:tabular-nums/,
      /\.day-num\{[^}]*font-variant-numeric:tabular-nums/,
      /\.reading-foot\{[^}]*font-variant-numeric:tabular-nums/,
      /\.editor-foot\{[^}]*font-variant-numeric:tabular-nums/
    ]){
      assert.match(css,rule);
    }
    assert.match(editor,/\.refined-editor \.cm-code-widget\{[^}]*box-shadow:inset 0 0 0 1px var\(--stroke\)/);
    assert.match(editor,/border-top:6px solid transparent;border-bottom:6px solid transparent/);
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('「器透而纸温」材质反差——哑光棉纸与光学玻璃分工',()=>{
    const tokens=readStyle('tokens');
    const surfaces=readStyle('surfaces');
    for(const token of ['--paper-matte-bg:','--paper-sheet-edge:','--paper-stack-sheet:','--paper-sheet-shadow:'])
      assert.ok(tokens.includes(token),token);
    assert.match(plain(surfaces),/\.main-inner :is\(\.reading-paper,\.editor-paper\)\{[^}]*border-color:var\(--paper-sheet-edge\);box-shadow:var\(--paper-sheet-shadow\);[^}]*backdrop-filter:none/);
    assert.match(plain(surfaces),/\.main-inner :is\(\.reading-paper,\.editor-paper\)::before\{[^}]*background:var\(--paper-matte-bg\)/);
    assert.match(plain(surfaces),/\.main-inner \.season-verse\{[^}]*background-color:var\(--paper-matte-bg\);border-color:var\(--paper-sheet-edge\);box-shadow:var\(--paper-sheet-shadow\)/);
  });
}

{

  const read=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');

  // GitHub's published CORS preflight examples do not necessarily allow this
  // custom request header. Pin the version at the local Node relay instead.

  test('默认背景四张图片互不重复，图片与渲染采样保持一致',()=>{
    const main=read('src/controllers/appearance.js');
    const css=readStyles();
    const images=[
      'wallpaper-dawn-1672.webp',
      'wallpaper-cloud-mist-2560.webp',
      'wallpaper-garden-1672.webp',
      'wallpaper-moonrise-1672.webp'
    ];
    assert.equal(new Set(images).size,4);
    for(const name of images){
      assert.ok(main.includes(name),name);
      assert.ok(css.includes(name),name);
      assert.ok(statSync(new URL(`../assets/${name}`,import.meta.url)).size>20_000,name);
    }
  });

  test('夜色背景强度不被历史规则压灭，纯色模式可真正清除镜片画面',()=>{
    const css=readStyles();
    const main=read('src/controllers/appearance.js');
    assert.match(plain(css),/opacity:var\(--wallpaper-alpha-night[^)]*\)/);
    assert.match(css,/body\[data-wallpaper=none\]::before/);
    assert.match(main,/--wallpaper-alpha-night/);
    assert.match(main,/--glass-scene-url','none'/);
    assert.match(read('src/glass/liquid-glass.js'),/glass-scene-ready/);
  });

  test('侧栏真毛玻璃、视觉回退与用户可调参数',()=>{
    const css=readStyles();
    assert.match(css,/backdrop-filter:blur\(var\(--sidebar-glass-blur/);
    assert.match(css,/prefers-reduced-transparency:reduce/);
    const appearance=normalizeAppearance({...DEFAULT_APPEARANCE,sidebarGlass:60,sidebarBlur:14});
    assert.equal(appearance.sidebarGlass,60);
    assert.equal(appearance.sidebarBlur,14);
  });
}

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

  test('外观设置区间和兼容存储键不变，0-85% 背景强度可用',()=>{
    const a=normalizeAppearance({...DEFAULT_APPEARANCE,backgroundOpacity:0,surfaceOpacity:50,theme:'night'});
    assert.equal(a.backgroundOpacity,0);
    assert.equal(a.surfaceOpacity,50);
    assert.equal(a.theme,'night');
    const b=normalizeAppearance({...a,backgroundOpacity:85,surfaceOpacity:100});
    assert.equal(b.backgroundOpacity,85);
    assert.equal(b.surfaceOpacity,100);
  });

  test('后置样式统一变量的透明度覆盖，夜色也使用相同背景',()=>{
    const css=readStyles();
    assert.match(plain(css),/opacity:var\(--wallpaper-alpha\)/);
    assert.match(read('src/controllers/appearance.js'),/--paper-opacity/);
    assert.match(css,/data-theme=night/);
    assert.match(css,/glass-lens-canvas/);
    const js=read('src/controllers/appearance.js');
    assert.match(js,/getGlass\(\)\?\.refresh\(\)/);
    const html=read('index.html');
    assert.ok(styleModules().indexOf('/src/styles/surfaces.css')>styleModules().indexOf('/src/styles/pages.css'));
    assert.match(html,/assets\/vigil\.css/);
  });

  test('背景场景采样与夜色的图片选择一一对应',()=>{
    const js=read('src/controllers/appearance.js');
    const css=readStyles();
    for(const path of ['wallpaper-dawn-1672.webp','wallpaper-cloud-mist-2560.webp','wallpaper-garden-1672.webp','wallpaper-moonrise-1672.webp']){
      assert.ok(js.includes(path));assert.ok(css.includes(path));
    }
    assert.doesNotMatch(js,/state\.theme==='night'&&a\.background==='paper'/);
  });
}
