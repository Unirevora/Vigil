import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {settingsView,SETTINGS_TABS} from '../src/ui/views/settings.js';
import {DEFAULT_APPEARANCE} from '../src/appearance/settings.js';
import {readStyle,plain} from './support/styles.js';

const state={appearance:DEFAULT_APPEARANCE,entries:[],drafts:[],backups:[],github:{},aboutDiagnostics:null};
test('设置按外观、排版、数据、关于分类，每个偏好仅有一个入口',()=>{
  assert.deepEqual(SETTINGS_TABS.map(([key])=>key),['appearance','reading','data','about']);
  const panels=Object.fromEntries(SETTINGS_TABS.map(([key])=>[key,settingsView({...state,settingsTab:key})]));
  const keys=Object.values(panels).flatMap(html=>[...html.matchAll(/data-setting="([^"]+)"/g)].map(m=>m[1]));
  assert.equal(keys.length,new Set(keys).size);
  for(const key of ['sidebarTone','sidebarGlass','sidebarBlur','glassTint','texture','motionMode','spectralDrape','floating'])
    assert.ok(panels.appearance.includes(`data-setting="${key}"`),key+'归入外观');
  for(const key of ['fontFamily','bodyFontSize','lineHeight','contentWidth'])
    assert.ok(panels.reading.includes(`data-setting="${key}"`),key+'归入排版');
  assert.doesNotMatch(panels.appearance,/data-tab="interaction"|settings-effect-tag|settings-material-preview/);
  assert.doesNotMatch(panels.data,/secure-new|>NEW</);
  assert.equal((panels.appearance.match(/class="settings-toggle-row"/g)||[]).length,3);
});

test('开关下的强度控件统一禁用，旧设置类和标签卡片规则已删除',()=>{
  const html=settingsView({...state,appearance:{...DEFAULT_APPEARANCE,spectralDrape:false,floating:false}});
  assert.match(html,/id="setting-drapeIntensity"[^>]*disabled/);
  assert.match(html,/id="setting-floatingIntensity"[^>]*disabled/);
  const css=readStyle('settings');
  assert.doesNotMatch(css,/\.setting-(?:inline|value|controls|range|switch)\b|\.settings-drape-|\.settings-effect-tag\b/);
  assert.doesNotMatch(css,/\.settings-tab(?:[ .:{]|\[)|\.settings-hub-head h1/,'标签与标题只复用全站组件');
  assert.match(css,/\.settings-effect-controls\{[^}]*display:grid/);
  assert.match(plain(css),/\.settings-hub \.settings-group\{background:transparent/,'夜间分组也保持平面，不继承旧卡片背景');
  assert.match(plain(readStyle('pages')),/\.page-head\.page-titlebar\{[^}]*flex-wrap:wrap/,'窄屏标题与操作换行由页面标题组件负责');
  assert.doesNotMatch(readStyle('tokens'),/--settings-preview-image/);
  assert.doesNotMatch(readFileSync(new URL('../src/main.js',import.meta.url),'utf8'),/--settings-preview-image|case 'remove-background'|case 'remove-hero'/);
});

test('设置标题和标签处于滚动区外，导入导出卡片使用完整的统一布局',()=>{
  const html=settingsView(state),css=readStyle('settings');
  assert.match(html,/<div class="settings-heading">[\s\S]*?<nav class="settings-hub-tabs vigil-tabs"[\s\S]*?<\/nav>\s*<\/div>\s*<section class="settings-hub-panel"/);
  assert.match(css,/\.settings-window\{[^}]*height:min\(740px,calc\(100dvh/);
  assert.match(css,/\.settings-hub-panel\{[^}]*overflow:auto/);
  assert.match(css,/\.data-action-card\{[^}]*display:flex;[^}]*padding:22px/);
  assert.doesNotMatch(plain(css),/\.data-action-card\{[^}]*border:0;[^}]*border-radius:0/);
});

test('设置入口位于侧栏底部，浮层独立于当前页面',()=>{
  const shell=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
  assert.match(shell,/class="sidebar-bottom">\s*<span class="sidebar-version">[^<]+<\/span>\s*<button[^>]+data-action="open-settings"/);
  assert.match(shell,/<\/main>[\s\S]*?id="settingsLayer" role="dialog" aria-modal="true"[^>]*\binert\b/);
  assert.doesNotMatch(shell,/data-nav="settings"|appearance-entry/);
  assert.doesNotMatch(main,/state\.view\s*===?\s*'settings'|fitSettingsFrame/);
  assert.match(readStyle('settings'),/\.settings-layer::before\{[^}]*backdrop-filter:blur\(7px\) brightness\(\.82\)/);
});

{

  const sample={
    editingId:null,draft:{title:'新手记',date:'2026-11-15',content:'# 主标题\n\n一些正文',tags:[],mood:''},
    editorMode:'live',editorOutlineOpen:false,zenMode:false,draftStatus:'已暂存',
  };

  test('数据管理与外观成为同一设置页面的两个选项卡',()=>{
    const base={...sample,appearance:{...DEFAULT_APPEARANCE},entries:[],drafts:[],backups:[],github:{cryptoKey:null}};
    const html=settingsView(base);
    assert.match(html,/role="tablist"/);
    assert.match(html,/data-tab="appearance"/);
    assert.match(html,/data-tab="data"/);
    const dataHtml=settingsView({...base,settingsTab:'data'});
    assert.match(dataHtml,/data-action="export-encrypted"/);
    assert.match(dataHtml,/本地备份/);
  });
}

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

  test('设置中心关于页签与外观、排版、数据并列',()=>{
    const html=settingsView(fakeState({settingsTab:'about'}));
    assert.equal((html.match(/role="tab"/g)||[]).length,4);
    assert.match(html,/role="tabpanel" aria-labelledby="settings-tab-about"/);
    assert.match(html,/本地环境检查/);
    assert.match(html,/你的文字，归你所有/);
  });
}
