import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {APPEARANCE_KEY,DEFAULT_APPEARANCE,normalizeAppearance,readAppearance,writeAppearance,contrastInk,mixHex,sidebarPalette} from '../src/appearance/settings.js';
import {readEditorMode,persistEditorMode} from '../src/editor/unified-editor.js';
import {settingsView} from '../src/ui/views/settings.js';
import {readStyles} from './support/styles.js';
import {spectralEnabled,drapeStrength} from '../src/effects/spectral-drape.js';
import {aboutPanel} from '../src/ui/views/about.js';

{
  class MemoryStorage{
    map=new Map();getItem(k){return this.map.get(k)??null;}
    setItem(k,v){this.map.set(k,String(v));}removeItem(k){this.map.delete(k);}
  }

  test('外观偏好独立 Schema，默认沿袭经典朱砂与暖纸',()=>{
    const storage=new MemoryStorage();
    assert.deepEqual(readAppearance(storage),{...DEFAULT_APPEARANCE});
    const next=writeAppearance(storage,readAppearance(storage),{
      accent:'#49687C',background:'plum',fontFamily:'kai',theme:'night',bodyFontSize:18
    });
    assert.equal(next.accent,'#49687c');
    assert.equal(next.background,'mountains'); // 旧版梅花背景平滑迁移到新的高清晨雾
    assert.equal(next.fontFamily,'kai');
    assert.equal(next.theme,'night');
    assert.deepEqual(readAppearance(storage),next);
    assert.equal(storage.getItem('vigil-mvp-data-v1'),null);
  });

  test('错误颜色、恶意 CSS 值与异常数值不得写入主题',()=>{
    const data=normalizeAppearance({accent:'url(javascript:evil)',background:'javascript:',
      fontFamily:'<script>',bodyFontSize:Infinity,lineHeight:99,contentWidth:80,texture:'false'});
    assert.equal(data.accent,DEFAULT_APPEARANCE.accent);
    assert.equal(data.background,'paper');
    assert.equal(data.fontFamily,'heritage');
    assert.equal(data.bodyFontSize,DEFAULT_APPEARANCE.bodyFontSize);
    assert.equal(data.lineHeight,2.5);
    assert.equal(data.contentWidth,860);
    assert.equal(data.texture,true);
  });

  test('主题色可以生成可对比墨色及混色',()=>{
    assert.equal(contrastInk('#ffffff'),'#222d28');
    assert.equal(contrastInk('#20342c'),'#fff7e7');
    assert.equal(mixHex('#000000','#ffffff',.5),'#808080');
  });

  test('三种编辑模式使用单独偏好 Key，不覆盖正文',()=>{
    const storage=new MemoryStorage();
    assert.equal(readEditorMode(storage),'live');
    assert.equal(persistEditorMode(storage,'source'),true);
    assert.equal(readEditorMode(storage),'source');
    assert.equal(persistEditorMode(storage,'reading'),true);
    assert.equal(readEditorMode(storage),'reading');
    assert.equal(persistEditorMode(storage,'broken'),false);
    assert.equal(readEditorMode(storage),'reading');
  });

  test('损坏的外观偏好回退默认而不抛出',()=>{
    const storage=new MemoryStorage();storage.setItem(APPEARANCE_KEY,'{garbled');
    assert.deepEqual(readAppearance(storage),{...DEFAULT_APPEARANCE});
  });
}

{

  const base={appearance:{...DEFAULT_APPEARANCE},entries:[],drafts:[],backups:[],github:{cryptoKey:null}};
  const style=readStyles();

  test('设置为外观、排版、数据、关于提供四页签，视觉偏好统一归入外观',()=>{
    const markup=settingsView(base);
    for(const tab of ['appearance','reading','data','about']){
      assert.ok(markup.includes(`data-tab="${tab}"`),tab);
    }
    assert.ok(markup.includes('role="tablist"'));
    assert.ok(!markup.includes('settings-tab"><span>'));
    assert.ok(!markup.includes('appearance-section settings-hub-surface'));
    const reading=settingsView({...base,settingsTab:'reading'});
    assert.ok(reading.includes('id="fontFamilySelect"'));
    assert.ok(reading.includes('data-setting="bodyFontSize"'));
    for(const key of ['sidebarTone','sidebarGlass','sidebarBlur','glassTint','motionMode']){
      assert.ok(markup.includes(`data-setting="${key}"`));
    }
    const data=settingsView({...base,settingsTab:'data'});
    assert.ok(data.includes('data-action="export-encrypted"'));
  });

  test('主题色驱动侧栏色阶，朱砂、黛蓝、梅紫不会都显示墨绿',()=>{
    const a=sidebarPalette('#a83f2a');
    const b=sidebarPalette('#49687c');
    const c=sidebarPalette('#795269');
    assert.notEqual(a.top,b.top);
    assert.notEqual(b.top,c.top);
    assert.notEqual(a.bottom,c.bottom);
    assert.notEqual(a.active,b.active);
    assert.ok(a.top.startsWith('#'));
  });

  test('经典墨绿模式不会抹掉用户已经选中的主题色',()=>{
    assert.equal(sidebarPalette('#a83f2a','ink').top,sidebarPalette('#49687c','ink').top);
    assert.equal(sidebarPalette('#795269','accent',true).top===sidebarPalette('#795269','accent',false).top,false);
    assert.notEqual(sidebarPalette('invalid','accent').top,'invalid');
  });

  test('毛玻璃设置归一化，防止持久化异常数值及注入',()=>{
    const a=normalizeAppearance({sidebarGlass:-20,sidebarBlur:900,glassTint:Infinity,sidebarTone:'<script>',motionMode:'trick'});
    assert.equal(a.sidebarGlass,55);
    assert.equal(a.sidebarBlur,36);
    assert.equal(a.glassTint,DEFAULT_APPEARANCE.glassTint);
    assert.equal(a.sidebarTone,'accent');
    assert.equal(a.motionMode,'standard');
    const b=normalizeAppearance({sidebarGlass:91,sidebarBlur:10,glassTint:44,sidebarTone:'ink',motionMode:'off'});
    assert.equal(b.sidebarGlass,91);
    assert.equal(b.motionMode,'off');
  });

  test('新增的用户偏好可跨会话读写，但绝不覆盖手记存储',()=>{
    const data=new Map();
    const fake={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,String(v))};
    const next=writeAppearance(fake,readAppearance(fake),{accent:'#49687c',sidebarGlass:88,sidebarTone:'accent',motionMode:'subtle'});
    assert.deepEqual(next,readAppearance(fake));
    assert.equal(data.has('vigil-mvp-data-v1'),false);
  });

  test('统一样式支持毛玻璃导航、真实 blur、主题变化与阅读实色',()=>{
    assert.match(style,/backdrop-filter:blur\(var\(--sidebar-glass-blur[,)]/);
    assert.match(style,/var\(--sidebar-glass-top\)/);
    assert.match(style,/--glass-material/);
    assert.match(style,/prefers-reduced-transparency/);
    assert.match(style,/\.vigil-tabs \.vigil-tab\.active/);
    assert.match(style,/\.vigil-select-popup/);
  });
}

{

  const base={appearance:DEFAULT_APPEARANCE,entries:[],drafts:[],backups:[],github:{cryptoKey:null}};

  test('保留原手记 Schema 与外观存储键',()=>{
    const packageJson=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
    // package.json is the single version source; the sidebar must show the same version.
    assert.match(packageJson.version,/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    assert.match(readFileSync(new URL('../index.html',import.meta.url),'utf8'),
      new RegExp(`class="sidebar-version">v${packageJson.version.replace(/\./g,'\\.')}<`));
    assert.equal(DEFAULT_APPEARANCE.spectralDrape,false);
    const map=new Map();const storage={getItem:key=>map.get(key)||null,setItem:(key,val)=>map.set(key,String(val))};
    const prefs=writeAppearance(storage,readAppearance(storage),{spectralDrape:true,drapeIntensity:62});
    assert.deepEqual(readAppearance(storage),prefs);
    assert.equal(map.has('vigil-mvp-data-v1'),false);
  });

  test('夜间侧栏是中性石墨色，与日间松绿或任意主题色不同',()=>{
    const green=sidebarPalette('#375d4f','accent',true);
    const plum=sidebarPalette('#795269','ink',true);
    assert.equal(green.top,plum.top);
    assert.equal(green.bottom,plum.bottom);
    assert.notEqual(green.active,plum.active);
    const day=sidebarPalette('#375d4f','ink',false);
    assert.notEqual(green.top,day.top);
  });

  test('点阵帷幕开关、强度的非法数据被规范化且默认关闭',()=>{
    assert.equal(spectralEnabled(DEFAULT_APPEARANCE),false);
    assert.equal(spectralEnabled({spectralDrape:true}),true);
    assert.equal(spectralEnabled({spectralDrape:'true'}),false);
    assert.equal(drapeStrength(DEFAULT_APPEARANCE),48);
    assert.equal(drapeStrength({drapeIntensity:10000}),85);
    assert.equal(drapeStrength({drapeIntensity:-5}),15);
    const a=normalizeAppearance({spectralDrape:true,drapeIntensity:10000});
    assert.equal(a.spectralDrape,true);
    assert.equal(a.drapeIntensity,85);
    assert.equal(normalizeAppearance({spectralDrape:'yes'}).spectralDrape,false);
  });

  test('设置页可开关点阵帷幕并调整强度，夜间仍沿用相同设置项',()=>{
    const html=settingsView(base);
    assert.match(html,/data-setting="spectralDrape"/);
    assert.match(html,/data-setting="drapeIntensity"/);
    assert.match(html,/点阵帷幕/);
    assert.match(settingsView({...base,appearance:{...DEFAULT_APPEARANCE,spectralDrape:true}}),/spectralDrapeToggle[^>]+checked/);
  });

  test('Logo 同时拥有主标识、浏览器图标和关于页呈现',()=>{
    for(const file of ['assets/vigil-mark.svg','assets/vigil-favicon.svg','src/styles/tokens.css'])
      assert.equal(existsSync(new URL('../'+file,import.meta.url)),true);
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    assert.match(html,/vigil-favicon.svg/);
    assert.match(html,/vigil-mark.svg/);
    assert.match(html,/id="spectralDrape"/);
    assert.match(aboutPanel({...base,aboutDiagnostics:null}),/vigil-mark.svg/);
  });

  test('点阵帷幕是本地 Canvas 实现，不依赖 React Bits Pro 注册表',()=>{
    const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
    const deps={...pkg.dependencies,...pkg.devDependencies};
    assert.equal(Object.keys(deps).some(name=>name.includes('reactbits-starter')),false);
    const source=readFileSync(new URL('../src/effects/spectral-drape.js',import.meta.url),'utf8');
    const css=readStyles();
    assert.match(source,/getContext\('2d'/);
    assert.match(source,/prefers-reduced-motion/);
    assert.match(source,/visibilitychange/);
    assert.match(source,/1000\/30/);
    assert.match(css,/\.spectral-drape\.is-active/);
  });
}
