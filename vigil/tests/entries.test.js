import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {entryPage,nextPageEnd,entriesCards} from '../src/ui/views/entry-cards.js';
import {entriesView} from '../src/ui/views/entries.js';
import {entryWords,entrySummary,filterEntries,reuseEntryIndex,openTaskCount,hasOpenTasks} from '../src/core/entries.js';
import {pageHeading} from '../src/ui/views/page-heading.js';
import {chronicleView} from '../src/ui/views/chronicle.js';
import {githubView} from '../src/ui/views/github.js';
import {insightsView} from '../src/ui/views/insights.js';
import {settingsView} from '../src/ui/views/settings.js';
import {DEFAULT_APPEARANCE} from '../src/appearance/settings.js';
import {readStyles,readStyle,plain} from './support/styles.js';

{

  const entries=Array.from({length:90},(_,n)=>({
    id:String(n),title:'<script>'+n,content:'Blue Ink',date:n<20?'2026-12-01':'2026-11-08'
  }));

  test('目录按月分批显示，跨页不重复月份，查询与导出仍可取得所有结果',()=>{
    const html=entriesView({entries,entryLayout:'directory',github:{},query:'ink'});
    assert.equal(nextPageEnd(entries),20);
    assert.match(html,/directory-grid/);
    assert.match(html,/data-offset="20"/);
    assert.match(html,/&lt;script&gt;/);
    assert.doesNotMatch(html,/<script>|note-card-lead|Blue Ink/);
    assert.equal(filterEntries(entries,'ink').length,90);
    for(const directory of [false,true]){
      let all='';
      for(let i=0;i<entries.length;i=nextPageEnd(entries,i))all+=entryPage(entries,true,directory,i);
      assert.deepEqual([...all.matchAll(/data-entry-card="(\d+)"/g)].map(m=>m[1]),entries.map(e=>e.id));
      assert.equal(all.match(/editorial-month-divider/g).length,2);
      assert.match(all,/70 篇/);
    }
  });

  test('索引在导入同 id 和同时间戳的不同正文后失效，任务忽略围栏',()=>{
    const a={...entries[0],content:'- [ ] Blue\n- [ ] green\n~~~\n- [ ] black\n~~~'};
    assert.equal(openTaskCount(a.content),2);
    assert.equal(filterEntries([a],'Blue','desc',{pending:true}).length,1);
    assert.equal(entrySummary(a,4),'Blue');
    const b={...a,content:'白'};
    reuseEntryIndex([a],[b]);
    assert.equal(filterEntries([b],'Blue').length,0);
    assert.equal(filterEntries([b],'','desc',{pending:true}).length,0);
    assert.equal(entrySummary(b,4),'白');
    assert.equal(entryWords(b),1);
    b.content='手记';
    assert.equal(entryWords(b),2);
  });

  test('后台检索复用索引，序号区分并发请求，只回传匹配 id',async()=>{
    const replies=[];
    globalThis.self={postMessage:message=>replies.push(message)};
    try{
      await import('../src/controllers/entries-worker.js');
      const send=(serial,query,entries)=>self.onmessage({data:{serial,query,entries}});
      send(1,'blue',entries);
      send(2,'<script>89');
      send(3,'blue',[{...entries[0],content:'new'}]);
      assert.deepEqual(replies[0],{serial:1,ids:filterEntries(entries,'blue').map(e=>e.id)});
      assert.deepEqual(replies[1],{serial:2,ids:['89']});
      assert.deepEqual(replies[2],{serial:3,ids:[]});
    }finally{delete globalThis.self;}
  });
}

{

  const note=(id,date,content='',tags=[])=>({id,title:`手记${id}`,date,content,tags,favorite:id==='1',createdAt:`${date}T01:00:00Z`,updatedAt:`${date}T02:00:00Z`});
  const entries=[
    note('1','2026-11-14','今天看书\n- [ ] 复盘', ['读书']),
    note('2','2026-11-09','完成计划\n- [x] 已完成'),
    note('3','2026-11-15','```md\n- [ ] 这只是示例\n```'),
    note('4','2026-10-27','等周末'),
  ];
  const state={
    entries,drafts:[],backups:[],query:'',order:'desc',filters:{},calendarMonth:'2026-11',calendarSelected:'2026-11-15',
    almanacDate:'2026-11-15',seasonTab:'calendar',settingsTab:'appearance',appearance:DEFAULT_APPEARANCE,
    github:{connected:false,config:null,hasToken:false,error:'',files:[],note:null},aboutDiagnostics:null
  };

  test('标题共用组件支持计数、可访问操作区，并对外来字符转义',()=>{
    const html=pageHeading({title:'<标题>',description:'与 & 安全相关',count:12,actions:'<button>操作</button>'});
    assert.match(html,/<h1 class="page-title">&lt;标题&gt;/);
    assert.match(html,/id="pageTitleCount"/);
    assert.match(html,/aria-label="12 篇手记"/);
    assert.match(html,/与 &amp; 安全相关/);
    assert.match(html,/page-title-actions/);
  });

  test('功能页面共用同一主标题层级，设置浮层有独立标题',()=>{
    for(const html of [entriesView(state),chronicleView(state),githubView(state),insightsView(state)]){
      assert.equal((html.match(/<h1\b/g)||[]).length,1);
      assert.match(html,/class="page-head page-titlebar/);
      assert.match(html,/class="page-title"/);
    }
    assert.match(settingsView(state),/<h2 id="settingsTitle">设置<\/h2>/);
    assert.doesNotMatch(settingsView(state),/<h1\b/);
  });

  test('顶栏不重复输出页面名称，样式载入在最终位置',()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    assert.doesNotMatch(html,/id="pageBreadcrumb"/);
    assert.match(html,/assets\/vigil\.css/);
    const css=readStyles();
    assert.match(css,/--page-title-size/);
  });

  test('未完成事项筛选避开代码围栏，并区分已完成与未完成',()=>{
    assert.equal(hasOpenTasks(entries[0].content),true);
    assert.equal(hasOpenTasks(entries[1].content),false);
    assert.equal(hasOpenTasks(entries[2].content),false);
    assert.equal(hasOpenTasks('~~~\n- [ ] not a task\n~~~'),false);
    assert.equal(hasOpenTasks('1. [ ] 数字列表任务'),true);
    assert.deepEqual(filterEntries(entries,'','desc',{pending:true}).map(e=>e.id),['1']);
  });

  test('最近七天窗口含当天及前六天，不包含未来和第八天',()=>{
    assert.deepEqual(filterEntries(entries,'','desc',{recent:true},'2026-11-15').map(e=>e.id),['3','1','2']);
    assert.deepEqual(filterEntries([...entries,note('5','2026-11-16')],'','desc',{recent:true},'2026-11-15').map(e=>e.id),['3','1','2']);
    assert.deepEqual(filterEntries(entries,'','desc',{recent:true,pending:true},'2026-11-15').map(e=>e.id),['1']);
  });

  test('列表提供最近七天、未完成任务、清除筛选和仅导出结果的入口',()=>{
    const html=entriesView({...state,filters:{pending:true}});
    for(const action of ['filter-recent','filter-pending','reset-list-filters','export-filtered']){
      assert.match(html,new RegExp(`data-action="${action}"`));
    }
    assert.match(html,/aria-pressed="true" data-action="filter-pending"/);
    assert.doesNotMatch(html,/\[object Object\]/);
  });
}

{

  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

  test('编年目录分卷眉、卷首跨列导读，且所有卡片预览统一使用正文字体',()=>{
    const notes=[
      {id:'n1',title:'深秋长卷',date:'2026-11-16',content:'这是一篇较长的手记正文。'.repeat(10),tags:['随笔'],mood:'思考',favorite:true},
      {id:'n2',title:'短句',date:'2026-11-03',content:'檐前落叶三两片，煮茶听风。',tags:[],mood:'平静',favorite:false},
      {id:'n3',title:'十月札记',date:'2026-10-20',content:'秋深露重。',tags:[],mood:'',favorite:false}
    ];
    const compact=entriesCards(notes);
    assert.doesNotMatch(compact,/editorial-month-divider|note-card-lead|note-card-aphorism/);
    assert.match(compact,/note-words/);

    const editorial=entriesCards(notes,'',{editorial:true});
    assert.match(editorial,/class="editorial-month-divider"[^>]*aria-label="2026 年 11 月 · 孟冬"/);
    assert.match(editorial,/2026 年 10 月 · 季秋/);
    assert.match(editorial,/2 篇/);
    assert.match(editorial,/note-card note-card-lead/);
    assert.match(editorial,/卷首/);
    assert.match(editorial,/data-entry-card="n1"/);

    const entriesCss=readStyle('entries');
    assert.match(plain(entriesCss),/\.note-link p\{font:400 13\.5px\/1\.82 var\(--font-body\)/);
    assert.doesNotMatch(entriesCss,/note-card-aphorism|#f7edda/);

    const page=entriesView({entries:notes,drafts:[],github:{connected:false,config:null},entriesSource:'local',filters:{},query:'',order:'desc'});
    assert.match(page,/editorial-note-grid/);
    assert.equal((page.match(/<h1\b/g)||[]).length,1,'编年横眉不额外占用 h1');
  });
}
