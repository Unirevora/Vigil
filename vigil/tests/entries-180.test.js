import test from 'node:test';
import assert from 'node:assert/strict';
import {entryPage,nextPageEnd} from '../src/ui/views/entry-cards.js';
import {entriesView} from '../src/ui/views/entries.js';
import {entryWords,entrySummary,filterEntries,reuseEntryIndex,openTaskCount} from '../src/core/entries.js';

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
