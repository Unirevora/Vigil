import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {formatBlockLine,formatBlockSelection,formatInlineSelection,formatInlineRange,formatTemplateSelection,INLINE_WRAPS,INSERT_TEMPLATES} from '../src/editor/formatting.js';
import {editorView} from '../src/ui/views/editor.js';
import {DEFAULT_APPEARANCE} from '../src/appearance/settings.js';
import {readStyles,plain,readStyle} from './support/styles.js';
import {captureMotionRect,animatePaperUnfold} from '../src/ui/motion.js';

{

  const sample={
    editingId:null,draft:{title:'新手记',date:'2026-11-15',content:'# 主标题\n\n一些正文',tags:[],mood:''},
    editorMode:'live',editorOutlineOpen:false,zenMode:false,draftStatus:'已暂存',
  };

  test('通用标题/列表菜单包含可执行的不同层级与序号',()=>{
    const html=editorView(sample);
    assert.match(html,/data-menu="heading"/);
    assert.match(html,/data-menu="list"/);
    assert.match(html,/data-menu="insert"/);
    for(const kind of ['heading1','heading','heading3','heading4','heading5','heading6',
      'list','orderedList','task','codeBlock','blockMath','table','rule']){
      assert.ok(html.includes(`data-format="${kind}"`),kind);
    }
  });

  test('标题重复点击能够还原正文，且不会吞掉文字',()=>{
    assert.equal(formatBlockLine('风起时','heading1'),'# 风起时');
    assert.equal(formatBlockLine('# 风起时','heading1'),'风起时');
    assert.equal(formatBlockLine('## 小节','heading3'),'### 小节');
    assert.equal(formatBlockLine('  > 引述','quote'),'  引述');
  });

  test('列表保留缩进，编号连续，空行不被误转为待办',()=>{
    assert.deepEqual(formatBlockSelection(['一','', '二'],'orderedList'),['1. 一','', '2. 二']);
    assert.equal(formatBlockLine('  - [x] 完成','task'),'  完成');
    assert.equal(formatBlockLine('','task',{emptyPlaceholder:true}),'- [ ] 待办事项');
    assert.equal(formatBlockLine('  一','list'),'  - 一');
  });

  test('行内格式不污染原文，选中的包装格式可切换',()=>{
    const bold=formatInlineSelection('云','bold');
    assert.equal(bold.text,'**云**');
    assert.equal(formatInlineSelection('**云**','bold').text,'云');
    assert.equal(formatInlineSelection('字','inlineMath').text,'$字$');
    assert.ok(INLINE_WRAPS.link);
    assert.ok(INSERT_TEMPLATES.codeBlock.includes('```text'));
  });

  test('重复行内格式移除选区外的标记，保留正文、选区和其他格式',()=>{
    const cases=[['bold','**云起**',2,4],['italic','_云起_',1,3],
      ['strike','~~云起~~',2,4],['code','`云起`',1,3],
      ['inlineMath','$云起$',1,3],['link','[云起](https://example.com)',1,3]];
    for(const [kind,source,from,to] of cases){
      const result=formatInlineRange(source,from,to,kind);
      assert.equal(source.slice(0,result.from)+result.text+source.slice(result.to),'云起',kind);
      assert.equal(result.selectionFrom,0);assert.equal(result.selectionTo,2);
    }
    const cursor=formatInlineRange('前 **云起** 后',5,5,'bold');
    assert.equal(cursor.text,'云起');assert.equal(cursor.selectionFrom,cursor.selectionTo);
    assert.equal(formatInlineSelection('**云**','italic').text,'***云***','斜体操作不得剥掉粗体的一半');
    assert.equal(formatInlineRange('前 云 后',2,3,'bold').text,'**云**');
    const nested=formatInlineRange('***云***',1,6,'italic');
    assert.equal(nested.text,'**云**','重复斜体保留里面的加粗');
  });

  test('列表按样式识别取消，混合选区统一应用，重复代码块和公式块不嵌套',()=>{
    assert.equal(formatBlockLine('* 云','list'),'云');
    assert.equal(formatBlockLine('8) 云','orderedList'),'云');
    assert.deepEqual(formatBlockSelection(['- 云','雨'],'list'),['- 云','- 雨']);
    assert.deepEqual(formatBlockSelection(['3. 云','4. 雨'],'orderedList'),['云','雨']);
    for(const kind of ['codeBlock','blockMath']){
      const first=formatTemplateSelection('云起',kind);
      assert.equal(formatTemplateSelection(first,kind),'云起',kind);
    }
  });

  test('文章大纲是编辑器外的独立面板，带关闭按钮',()=>{
    const html=editorView({...sample,editorOutlineOpen:true});
    assert.doesNotMatch(html,/editor-outline-scrim/);
    assert.ok(html.indexOf('editor-outline-sidebar')<html.indexOf('class="editor-paper'),'outline sits beside the paper');
    assert.match(html,/editor-outline-sidebar is-open/);
    assert.match(html,/data-action="close-outline-sidebar"/);
  });
}

{
  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('remote source is separate from local entries, editor uses shared layout',()=>{
   const entries=read('src/ui/views/entries.js');
   const reader=read('src/ui/views/reader.js');
   const editor=read('src/ui/views/editor.js');
   const controller=read('src/ui/github-controller.js');
   assert.match(entries,/role="tablist"/);
   assert.match(entries,/github-note-card/);
   assert.match(reader,/state.readerSource==='github'/);
   assert.match(editor,/state.editorOrigin==='github'/);
   assert.match(controller,/export function createGithubController\(context\)/);
   assert.match(controller,/async function saveGithubEntry\(\)/);
   assert.match(controller,/gitClient\.saveNote\(\{path:note.path,content:savedContent,sha:note.sha/);
   assert.match(controller,/state.entriesSource='github';state.readerSource='github';state.view='entries'/);
   assert.doesNotMatch(controller,/(?:from\s*|import\s*\(\s*)['"][^'"]*main\.js['"]/);
   assert.doesNotMatch(read('index.html'),/PRIVATE JOURNAL · 001/);
   const {version}=JSON.parse(read('package.json'));
   assert.match(read('index.html'),new RegExp(`sidebar-version">v${version.replace(/\./g,'\\.')}<`));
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

  test('专注按钮在大纲按钮下方；日期与标签留在稿纸内；GitHub 文件提示移到写作窗口外',()=>{
    const html=editorView(base);
    assert.doesNotMatch(html,/editor-props-row|editor-pane-tools|editor-props-dock/);
    const paper=html.slice(html.indexOf('class="editor-paper'),html.indexOf('</article>'));
    assert.ok(paper.includes('class="editor-properties"'),'date & tags stay inside the paper');
    assert.ok(paper.indexOf('editor-properties')<paper.indexOf('unified-toolbar'),'under the title, above the toolbar');
    const handles=html.slice(html.indexOf('editor-outline-handles'),html.indexOf('editor-outline-sticky'));
    assert.ok(handles.indexOf('editor-zen-button')>handles.indexOf('editor-outline-toggle'),'focus button sits under the outline button');
    const remote=editorView({...base,editorOrigin:'github',github:{...base.github,note:{path:'notes/a.md'},config:{owner:'o',repo:'r'}}});
    const remotePaper=remote.slice(remote.indexOf('class="editor-paper'),remote.indexOf('</article>'));
    assert.ok(!remotePaper.includes('github-editor-filename-hint'),'hint is outside the paper');
    assert.match(remote,/class="editor-hint-dock"[^]*github-editor-filename-hint/);
    assert.doesNotMatch(html,/unified-pane-label|editorModeStatus/);
    assert.doesNotMatch(read('src/main.js'),/editorModeStatus/);
  });

  test('大纲与稿纸同排，收起为右缘小标签，展开为纵向窗口并以过渡略挤正文；收起时内容不可聚焦',()=>{
    const closed=editorView(base),open=editorView({...base,editorOutlineOpen:true});
    assert.match(closed,/class="editor-outline-sticky" inert>/);
    assert.match(closed,/id="editorOutlineSidebar" aria-label="文章大纲">/);
    assert.match(open,/editor-outline-sidebar is-open" id="editorOutlineSidebar" aria-label="文章大纲">/);
    assert.match(open,/class="editor-outline-sticky"/);
    const css=readStyles();
    assert.match(css,/\.refined-editor\.outline-open \.editor-stage\{grid-template-columns:minmax\(0,1fr\) var\(--outline-width\)/);
    assert.match(css,/transition:grid-template-columns \.52s/);
    assert.doesNotMatch(css,/editor-outline-scrim|data-outline-open|editor-manuscript-layout\{display:grid/);
    assert.match(read('src/controllers/editor.js'),/toggleAttribute\('inert',!state\.editorOutlineOpen\)/);
  });

  test('编辑器固定在视口内：标题与工具栏不动，只有正文滚动；大纲与稿纸等高',()=>{
    const css=readStyles(),main=read('src/controllers/editor.js');
    assert.match(css,/\.composer-page\.refined-editor\{[^}]*height:var\(--editor-height/);
    assert.match(css,/\.refined-editor \.unified-reader\{flex:1 1 0;min-height:0;[^}]*overflow:auto/);
    assert.match(css,/\.refined-editor \.unified-edit-host \.CodeMirror\{height:100%\}/);
    assert.doesNotMatch(css,/min-height:510px|CodeMirror-scroll\{[^}]*max-height:\d+vh/);
    assert.doesNotMatch(css,/\.shell\.zen-mode \.main-inner\{[^}]*min\(1180px,100%\)|\.shell\.zen-mode \.composer-page\.refined-editor\{[^}]*--editor-gap:48px/,'专注模式不再沿用压缩书写空间的旧宽度与留白限制');
    assert.match(main,/function fitEditorFrame/);
    assert.doesNotMatch(read('src/editor/unified-editor.js'),/minHeight=510/);
    assert.match(css,/\.refined-editor \.editor-outline-sidebar\.is-open\{[^}]*height:100%/);
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('草稿回退原稿自动清理、桌面顶栏去重、编辑器敲字退隐与展信转场安全回退',()=>{
    const shell=readStyle('shell');
    const editor=readStyle('editor');
    const main=read('src/main.js');
    assert.match(read('src/controllers/drafts.js'),/if\(signature===state\.originalDraft\)\{[\s\S]*?drafts\.remove\(draftKey\(\)\)/);
    assert.match(plain(shell),/@media \(min-width:901px\)\{\s*html body \.topbar \.header-settings\{display:none\}/);
    assert.match(editor,/\.refined-editor\.is-typing :is\(\.editor-topline,\.editor-properties,\.unified-toolbar,\.editor-outline-handles,\.editor-foot\)\{opacity:\.44\}/);
    assert.match(main,/function enterTypingQuietude\(\)/);
    assert.match(main,/function exitTypingQuietude\(\)/);
    assert.match(main,/animatePaperUnfold\(/);

    assert.equal(captureMotionRect(null),null);
    assert.equal(animatePaperUnfold(null,null),null);
  });
}
