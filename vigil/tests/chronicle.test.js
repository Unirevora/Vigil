import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chronicleView} from '../src/ui/views/chronicle.js';
import {calendarView} from '../src/ui/views/calendar.js';
import {almanacView} from '../src/ui/views/almanac.js';
import {settingsView} from '../src/ui/views/settings.js';
import {DEFAULT_APPEARANCE} from '../src/appearance/settings.js';
import {collectDiagnostics,formatDiagnostics,APP_VERSION} from '../src/core/diagnostics.js';
import {readStyle,plain} from './support/styles.js';
import {editorialMonthLabel,excerpt} from '../src/core/format.js';
import {readerView} from '../src/ui/views/reader.js';
import {editorView} from '../src/ui/views/editor.js';

{

  function fakeState(overrides={}){
    return {
      entries:[],drafts:[],backups:[],calendarMonth:'2026-11',calendarSelected:'2026-11-15',
      almanacDate:'2026-11-15',seasonTab:'calendar',almanacPreview:false,
      settingsTab:'appearance',appearance:DEFAULT_APPEARANCE,github:{connected:false},
      aboutDiagnostics:null,storageError:'',corruptStorage:false,katexAvailable:true,
      ...overrides
    };
  }

  test('日历与节气共用一个页面及两个键盘友好的页签',()=>{
    const html=chronicleView(fakeState());
    assert.match(html,/日历与风物/);
    assert.match(html,/role="tablist"/);
    assert.match(html,/id="chronicle-tab-calendar"/);
    assert.match(html,/aria-selected="true"/);
    assert.match(html,/id="chronicle-tab-almanac"/);
    assert.match(html,/archive-layout/);
    assert.doesNotMatch(html,/id="seasonDial"/);
    assert.match(html,/2026-11-15/);
  });

  test('节气页签嵌入轮盘但不重复页面标题，选日连续',()=>{
    const html=chronicleView(fakeState({seasonTab:'almanac',almanacDate:'2026-11-22'}));
    assert.match(html,/id="seasonDial"/);
    assert.match(html,/aria-labelledby="chronicle-tab-almanac"/);
    assert.match(html,/2026-11-22/);
    assert.equal((html.match(/<h1\b/g)||[]).length,1);
    assert.match(html,/小雪/);
  });

  test('独立的旧日历/风物渲染仍可调用，支持嵌入',()=>{
    const originalCalendar=calendarView(fakeState());
    const embeddedCalendar=calendarView(fakeState(),{embedded:true});
    assert.match(originalCalendar,/日历与归档/);
    assert.doesNotMatch(embeddedCalendar,/<h1>/);
    assert.doesNotMatch(almanacView(fakeState(),{embedded:true}),/<h1>/);
  });

  test('设置中心关于页签与外观、排版、数据并列',()=>{
    const html=settingsView(fakeState({settingsTab:'about'}));
    assert.equal((html.match(/role="tab"/g)||[]).length,4);
    assert.match(html,/role="tabpanel" aria-labelledby="settings-tab-about"/);
    assert.match(html,/本地环境检查/);
    assert.match(html,/你的文字，归你所有/);
  });

  test('本地诊断只输出状态与计数，绝不包含正文和密钥',()=>{
    const cache=new Map();
    const env={isSecureContext:true,crypto:{subtle:{}},indexedDB:{},CodeMirror(){},localStorage:{
      getItem:key=>cache.get(key)||null,
      setItem:(key,value)=>cache.set(key,String(value)),
      removeItem:key=>cache.delete(key)
    }};
    const state=fakeState({
      entries:[{title:'私人手记含敏感内容',content:'PRIVATE-SECRET-PAYLOAD'}],
      github:{connected:true,cryptoKey:'SENSITIVE-KEY',hasToken:true,config:{owner:'PRIVATE-OWNER'}}
    });
    const data=collectDiagnostics(state,env);
    assert.equal(APP_VERSION,JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version);
    assert.equal(data.localStorage,true);
    assert.equal(data.secureContext,true);
    assert.equal(data.entries,1);
    assert.equal(data.githubConnected,true);
    assert.equal(cache.size,0);
    const report=formatDiagnostics(data);
    for(const secret of ['PRIVATE-SECRET-PAYLOAD','PRIVATE-OWNER','SENSITIVE-KEY','私人手记含敏感内容']){
      assert.equal(report.includes(secret),false);
    }
    assert.match(report,/不包含正文、仓库地址、口令、密钥或访问令牌/);
  });

  test('存储异常自动标记不可用，数据报告不会伪称可写',()=>{
    const env={isSecureContext:false,localStorage:{getItem(){throw new Error('blocked');},setItem(){throw new Error('blocked');}}};
    const data=collectDiagnostics(fakeState({corruptStorage:true}),env);
    assert.equal(data.localStorage,false);
    assert.equal(data.secureContext,false);
    assert.equal(data.storageProtected,true);
    assert.match(formatDiagnostics(data),/文库可写：不可用/);
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('节气罗盘具备夜间墨玉色阶，选中态跟随主题色',()=>{
    const chronicle=readStyle('chronicle');
    assert.match(chronicle,/:root\[data-theme=night\] \.season-dial\{[^}]*radial-gradient/);
    assert.match(chronicle,/:root\[data-theme=night\] \.dial-center\{/);
    assert.match(chronicle,/:root\[data-theme=night\] \.dial-tick-ring\{/);
    assert.match(chronicle,/\.term-node\.selected\{[^}]*var\(--appearance-accent\)/);
    assert.doesNotMatch(chronicle,/#274c41|rgba\(53,93,79/);
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('编年四时月令标题纯函数与卡片摘要语法清洗',()=>{
    assert.equal(editorialMonthLabel('2026-11'),'2026 年 11 月 · 孟冬');
    assert.equal(editorialMonthLabel('2026-02'),'2026 年 2 月 · 孟春');
    assert.equal(editorialMonthLabel('2026-06'),'2026 年 6 月 · 仲夏');
    assert.equal(editorialMonthLabel('2026-09'),'2026 年 9 月 · 仲秋');
    assert.equal(editorialMonthLabel('invalid'),'invalid');

    const rich=[
      '> [!tip]+ 写作提醒',
      '访问 [我的主页](https://example.com/long/path) 与 [[旧手记|去年秋夜]]。',
      '<span class="font-kai" style="font-family: KaiTi">楷体句子</span>',
      '- [x] 已办妥的事',
      '~~~js\nconst secret = 42;\n~~~',
      '$$\nE = mc^2\n$$'
    ].join('\n\n');
    const cleaned=excerpt(rich,120);
    assert.doesNotMatch(cleaned,/https:\/\/|!tip|<span|font-kai|const secret|E = mc|- x /);
    assert.match(cleaned,/写作提醒/);
    assert.match(cleaned,/我的主页/);
    assert.match(cleaned,/去年秋夜/);
    assert.match(cleaned,/楷体句子/);
    assert.match(cleaned,/已办妥的事/);
    assert.equal(excerpt('```\ncode\n```'),'留白，也是一天的注脚。');
  });

  test('散文书页阅读界面、实时/阅读共用引用竖线、日历空白格无框与双列竖排节气签',()=>{
    const almanac=almanacView({almanacDate:'2026-11-15',almanacPreview:false},{embedded:true});
    assert.match(almanac,/id="almanac-slip-season"[^>]*>冬令<\/span><span id="almanac-slip-hou"/);
    assert.match(read('src/ui/almanac-controller.js'),/almanac-slip-hou/);

    const ed=editorView({
      draft:{title:'札记',date:'2026-11-15',content:'# 标题',tags:[],mood:''},
      editorMode:'live',editorOutlineOpen:false,zenMode:false,editorOrigin:'local',github:{}
    });
    assert.match(ed,/handle-vertical-label[^>]*>大纲</);
    assert.match(ed,/handle-vertical-label[^>]*>专注</);
    const editorCss=readStyle('editor');
    assert.match(editorCss,/\.refined-editor \.handle-vertical-label\{writing-mode:vertical-rl/);
    assert.match(editorCss,/\.refined-editor \.editor-outline-head-actions \.handle-vertical-label\{display:none\}/);
    assert.match(editorCss,/@media \(max-width:680px\)\{[\s\S]*?\.refined-editor \.editor-outline-handles \.handle-vertical-label\{display:none\}/,'窄屏书耳收紧为纯图标，不遮挡下方工具栏');

    const rd=readerView({
      readerSource:'local',selectedId:'n1',
      entries:[{id:'n1',title:'秋夜',date:'2026-11-15',content:'> 一句书摘\n\n正文段落。',tags:['随笔'],mood:'平静'}]
    });
    assert.match(rd,/<header class="reading-header">[\s\S]*?<h1 class="reading-title">秋夜<\/h1>[\s\S]*?<\/header>\s*<div class="article-content">/);

    const readerCss=readStyle('reader');
    assert.match(readerCss,/\.reading-header\{[^}]*max-width:var\(--reading-measure\);margin:0 auto/);
    assert.match(readerCss,/\.markdown-quote,\.article-content \.markdown-quote\{[^}]*border-left:2px solid/);
    assert.match(plain(readStyle('chronicle')),/\.day\.blank\{background:transparent;border-color:transparent/);
    assert.doesNotMatch(readStyle('home'),/#e7ddd0/);
  });
}
