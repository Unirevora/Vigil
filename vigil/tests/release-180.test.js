import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {readStyles,readStyle,styleModules,plain} from './support/styles.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const exists=file=>existsSync(new URL('../'+file,import.meta.url));

test('v1.8.0：层叠顺序与面板、正文、动效三组样式接口只在 tokens 定义',()=>{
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

test('v1.8.0：侧栏品牌区按内容宽度缩放，文字不再被裁切',()=>{
  const shell=plain(readStyle('shell'));
  assert.match(shell,/\.sidebar-inner\{container-type:inline-size\}/);
  assert.match(shell,/\.sidebar \.brand > div:not\(\.brand-seal\)\{[^}]*flex:none;overflow:hidden/);
  assert.match(shell,/\.sidebar \.brand-name\{font:600 24px\/1\.27 var\(--font-display\);[^}]*white-space:nowrap/);
  assert.match(shell, /@supports \(width:1cqw\)\{[\s\S]*?\.sidebar \.brand-name\{font-size:clamp\(19px,14\.2cqw,30px\)\}/);
});

test('v1.8.0：编辑器与公式库按需加载，首页不再预载',()=>{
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

test('v1.8.0：main.js 只装配，职责移入 app/ 与 controllers/',()=>{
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

test('v1.8.0：首页纸面文字来自当前手记，旧打字机样式与视图已删除',()=>{
  const home=read('src/ui/views/home.js');
  assert.match(home,/class="desk-sheet"/);
  assert.match(home,/metrics\.total/);
  assert.match(home,/latest\?\.title/);
  assert.match(home,/那年今日/);
  assert.match(home,/继续上次写作/);
  assert.equal(exists('src/ui/views/hero-paper.js'),false);
  assert.doesNotMatch(readStyles(),/\.typewriter-(paper|shell|roller|keybed|scene)/);
});

test('v1.8.0：列表布局与分页动作已注册，写作选项与选区工具存在',()=>{
  const main=read('src/main.js');
  assert.match(main,/'entry-layout':changeLayout/);
  assert.match(main,/'entry-more':loadMore/);
  const editor=read('src/ui/views/editor.js');
  assert.match(editor,/id="writingFollow"/);
  assert.match(editor,/id="writingHide"/);
  assert.match(editor,/class="writing-selection"/);
});

test('v1.8.0：阅读转场与保存印记服从动效偏好',()=>{
  const motion=read('src/ui/motion.js');
  assert.match(motion,/export async function openPaper/);
  assert.match(motion,/startViewTransition/);
  assert.match(motion,/root\.dataset\.motion==='subtle'/);
  assert.match(readStyles(),/::view-transition-group\(manuscript\)/);
  assert.match(readStyles(),/\.toast\.stamped::before/);
});
