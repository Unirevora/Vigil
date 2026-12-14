import {createState} from './app/state.js';
import {createAppearanceController} from './controllers/appearance.js';
import {createSettingsController} from './controllers/settings.js';
import {createDraftController} from './controllers/drafts.js';
import {createRouter} from './app/router.js';
import {createEditorController} from './controllers/editor.js';
import {mountShortcuts} from './app/shortcuts.js';
import {mountLifecycle} from './app/lifecycle.js';
import {LocalEntryRepository} from './storage/repository.js';
import {DraftRepository,NEW_DRAFT_ID} from './storage/drafts.js';
import {BackupRepository} from './storage/backups.js';
import {storageFootprint} from './storage/footprint.js';
import {buildEntry,sortEntries} from './core/entries.js';
import {todayISO,charCount} from './core/format.js';
import {shiftMonth} from './core/calendar.js';
import {addChinaDays} from './core/almanac.js';
import {renderMarkdown} from './core/markdown.js';
import {mountAlmanac} from './ui/almanac-controller.js';
import {createActionDispatcher} from './ui/action-dispatcher.js';
import {createGithubController} from './ui/github-controller.js';
import {createDataController} from './ui/data-controller.js';
import {GithubClient} from './github/api.js';
import {githubDraftKey,githubDraftSnapshot} from './github/notebook.js';
import {icon} from './ui/icons.js';
import {createEntriesController} from './controllers/entries.js';
import {registerOfflineShell} from './app/offline.js';
import {mountWriting} from './ui/writing.js';
import {VIEWS,VIEW_TITLES} from './ui/views/index.js';
import {ensureWriting,preloadWriting} from './app/resources.js';
import {loadMath,mathToHtml} from './core/math.js';
import {collectDiagnostics,formatDiagnostics} from './core/diagnostics.js';
import {showToast,confirmDialog} from './ui/feedback.js';
import {mountCommandPalette} from './ui/command-palette.js';
import {openPaper,playEntranceMotion,captureMotionRect,animatePaperUnfold} from './ui/motion.js';
import {createFloatingSurfaces} from './ui/floating.js';
import {mountUnifiedEditor,readEditorMode} from './editor/unified-editor.js';
import {DEFAULT_APPEARANCE,readAppearance} from './appearance/settings.js';
import {preparePhoto,createVisualAssets} from './appearance/background.js';
import {initLiquidGlass} from './glass/liquid-glass.js';
import {createSpectralDrape} from './effects/spectral-drape.js';
import {mountThemedSelects,closeThemedSelect} from './ui/themed-select.js';
import {tasksFromEntries} from './insights/insights.js';
import {syncTabIndicators,watchTabIndicatorLayout} from './ui/tab-indicator.js';
watchTabIndicatorLayout();

const SETTING_UNITS={backgroundOpacity:'%',surfaceOpacity:'%',sidebarGlass:'%',glassTint:'%',drapeIntensity:'%',floatingIntensity:'%',bodyFontSize:'px',contentWidth:'px',sidebarBlur:'px'};

const $=selector=>document.querySelector(selector);
const storage=(()=>{try{return window.localStorage;}catch{return {
  getItem(){throw new Error('无法访问本地存储');},
  setItem(){throw new Error('无法写入本地存储');}
};}})();

const repo=new LocalEntryRepository(storage);
const drafts=new DraftRepository(storage);
const backups=new BackupRepository(storage);
const gitClient=new GithubClient();
const {state,gh}=createState({storage});

let previewFrame=null;
let almanacController=null;
let unifiedEditor=null;
const settingsLayer=$('#settingsLayer');

let typingQuietTimer=null;
let glass=null; // scene sampler is refreshed after every theme / wallpaper change
const visualAssets=createVisualAssets();
const spectralDrape=createSpectralDrape(document.querySelector('#spectralDrape'));
const floatingSurfaces=createFloatingSurfaces();
const SIDEBAR_STORAGE_KEY='vigil-sidebar-collapsed-v1';
const MOBILE_NAV_KEY='vigil-mobile-nav-open-v1';
const mobileMedia=window.matchMedia('(max-width: 900px)');
let sidebarCollapsed=false;
let mobileNavOpen=false;
try {
  sidebarCollapsed=storage.getItem(SIDEBAR_STORAGE_KEY)==='1';
  mobileNavOpen=storage.getItem(MOBILE_NAV_KEY)==='1';
} catch {}

const init=repo.load();
state.entries=init.entries;state.storageError=init.error||'';state.corruptStorage=repo.readOnly;state.migrated=init.migrated;
state.appearance=readAppearance(storage);
try{
  if(!storage.getItem('vigil-appearance-v142') && storage.getItem('vigil-theme-v1')==='night'){
    state.appearance={...state.appearance,theme:'night'};
  }
}catch{}
state.theme=state.appearance.theme;
state.editorMode=readEditorMode(storage);

function refreshDrafts(){try{state.drafts=drafts.list();state.draftError='';return true;}
  catch(err){state.draftError=err.message;state.drafts=[];return false;}}
async function refreshBackups(){try{state.backups=await backups.list();state.backupUsage=backups.usage();state.backupError='';state.backupUnsafe=false;return true;}
  catch(err){state.backupError=err.message;state.backups=[];state.backupUsage={bytes:0,count:0};state.backupUnsafe=true;return false;}}
refreshDrafts();await refreshBackups();

document.querySelectorAll('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon));
$('#topToday').textContent=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'}).format(new Date());
const {applyTheme,applyAppearance,saveAppearance,loadVisualAssets}=createAppearanceController({state,storage,$,visualAssets,spectralDrape,floatingSurfaces,getGlass:()=>glass});

applyTheme();loadVisualAssets();
glass=initLiquidGlass();

function updateSidebar(){
  const shell=$('.shell'),toggle=$('#sidebarToggle');
  if(!shell||!toggle)return;
  const mobile=mobileMedia.matches;
  shell.classList.toggle('sidebar-collapsed',!mobile && sidebarCollapsed);
  shell.classList.toggle('mobile-nav-closed',mobile && !mobileNavOpen);
  const expanded=mobile?mobileNavOpen:!sidebarCollapsed;
  toggle.setAttribute('aria-expanded',String(expanded));
  toggle.setAttribute('aria-label',mobile?(expanded?'收起导航':'展开导航'):(expanded?'折叠侧边栏':'展开侧边栏'));
  toggle.title=toggle.getAttribute('aria-label');
  toggle.innerHTML=icon(mobile?'menu':(expanded?'panel-left-close':'panel-left-open'));
  const sidebar=$('#appSidebar');
  if(sidebar)sidebar.setAttribute('data-collapsed',String(!expanded));
}
function toggleSidebar(){
  if(mobileMedia.matches){
    mobileNavOpen=!mobileNavOpen;
    try{storage.setItem(MOBILE_NAV_KEY,mobileNavOpen?'1':'0');}catch{}
  }else{
    sidebarCollapsed=!sidebarCollapsed;
    try{storage.setItem(SIDEBAR_STORAGE_KEY,sidebarCollapsed?'1':'0');}catch{}
  }
  updateSidebar();
}
mobileMedia.addEventListener?.('change',updateSidebar);
updateSidebar();

const {changedDraft,draftKey,updateDraftStatus,trackDraftFromInputs,scheduleDraftSave,saveDraftLocal,canLeave,cancelDraftSave}=createDraftController({state,gh,drafts,$,refreshDrafts,getEditor:()=>unifiedEditor,scheduleMarkdownPreview});

function exitTypingQuietude(){
  clearTimeout(typingQuietTimer);typingQuietTimer=null;
  window.removeEventListener('pointermove',exitTypingQuietude);
  window.removeEventListener('pointerdown',exitTypingQuietude);
  document.querySelector('.composer-page.refined-editor')?.classList.remove('is-typing');
}
function enterTypingQuietude(){
  if(state.view!=='editor')return;
  if(document.querySelector('.editor-dropdown-menu[open]')||($('#editorSearchBar')&&!$('#editorSearchBar').hidden))return;
  const page=document.querySelector('.composer-page.refined-editor');
  if(!page)return;
  if(!page.classList.contains('is-typing')){
    page.classList.add('is-typing');
    window.addEventListener('pointermove',exitTypingQuietude,{once:true,passive:true});
    window.addEventListener('pointerdown',exitTypingQuietude,{once:true,passive:true});
  }
  clearTimeout(typingQuietTimer);
  typingQuietTimer=setTimeout(exitTypingQuietude,3200);
}
function resetDraft(){
  cancelDraftSave();cancelOutline();exitTypingQuietude();state.draft=null;state.originalDraft=null;
  state.draftSavedSignature=null;state.draftKey=null;state.editingId=null;state.editorOrigin='local';
  state.editorFocus=false;state.editorOutlineOpen=false;state.zenMode=false;document.querySelector('.shell')?.classList.remove('zen-mode');state.draftStatus='';
  state.draftDirty=false;
}
const {renderSettings,setSettingsTab,openSettings,closeSettings}=createSettingsController({state,storage,$,settingsLayer,mobileMedia});
const {navigate,leaveTo}=createRouter({state,gh,render,canLeave,openSettings,closeSettings,resetDraft,closeMobileNav});
function closeMobileNav(){
  if(mobileMedia.matches&&mobileNavOpen){
    mobileNavOpen=false;
    try{storage.setItem(MOBILE_NAV_KEY,'0');}catch{}
    updateSidebar();
  }
}

async function startEditor(id=null,{resume=false,seed=null}={}){
  if(!await canLeave())return;
  if(!await ensureWriting()){showToast('编辑器加载失败，请重试',{error:true});return;}
  const old=state.entries.find(e=>e.id===id);
  const original=old?{title:old.title,date:old.date,content:old.content,tags:old.tags||[],mood:old.mood||''}:
    {title:'',date:todayISO(),content:'',tags:[],mood:''};
  const key=id||NEW_DRAFT_ID;
  const saved=state.drafts.find(d=>d.key===key);
  let useSaved=resume;
  if(saved&&!resume && (
    saved.title!==original.title || saved.content!==original.content ||
    saved.date!==original.date || JSON.stringify(saved.tags||[])!==JSON.stringify(original.tags||[]) ||
    (saved.mood||'')!==(original.mood||'')
  )){
    useSaved=await confirmDialog({title:'找到未完成的草稿',description:'恢复上次未写完的内容？取消则使用正式保存的版本。',confirmText:'恢复草稿'});
  }
  const chosen=seed||((saved&&useSaved)?{
    title:saved.title,date:saved.date,content:saved.content,tags:saved.tags||[],mood:saved.mood||''
  }:original);
  const fromRect=captureMotionRect(
    document.querySelector('.reading-paper')||
    (old?document.querySelector(`[data-entry-card="${CSS.escape?CSS.escape(old.id):old.id}"]`):null)
  );
  resetDraft();
  state.editingId=old?.id||null;state.editorOrigin='local';
  state.draftKey=key;
  state.draft={...chosen,tags:[...chosen.tags]};
  state.originalDraft=JSON.stringify(original);
  state.draftSavedSignature=useSaved?JSON.stringify(chosen):null;
  state.draftDirty=false;
  state.draftStatus=useSaved?'已恢复草稿，继续写吧':'输入后会自动保存草稿';
  state.view='editor';render();
  try{window.scrollTo({top:0,left:0,behavior:'instant'});}catch{window.scrollTo(0,0);}
  animatePaperUnfold(document.querySelector('.editor-paper'),fromRect);
  $('#entryTitle')?.focus();
}
/** Shared full-screen editor for local and GitHub Markdown. The remote path,
 * sha, branch and encryption state live in gh.note; never in entry JSON. */
async function startGithubEditor(){
  if(!gh.connected||!gh.note){showToast('请先连接仓库并打开文件',{error:true});return;}
  if(gh.note.locked){showToast('请先导入此仓库的 git-crypt 密钥',{error:true});return;}
  if(!await canLeave())return;
  if(!await ensureWriting()){showToast('编辑器加载失败，请重试',{error:true});return;}
  const original=githubDraftSnapshot(gh.note);
  const key=githubDraftKey(gh.config,gh.note.path);
  const saved=state.drafts.find(d=>d.key===key);
  let restore=false;
  if(saved&&saved.content!==original.content){
    restore=await confirmDialog({title:'发现 GitHub 手记草稿',
      description:'本机留有这篇仓库手记未提交的版本。恢复后仍会在正式提交时检查远端 SHA，是否恢复？',
      confirmText:'恢复草稿'});
  }
  // Do not silently apply a stale draft if the remote SHA changed.
  if(restore&&saved.baseUpdatedAt&&saved.baseUpdatedAt!==gh.note.sha){
    restore=await confirmDialog({title:'仓库文件已在远端变化',
      description:'草稿基于旧版文件；恢复不会自动覆盖远端，但保存可能产生冲突。继续恢复以便核对内容？',
      confirmText:'仍然恢复'});
  }
  const chosen=restore?{...original,content:saved.content}:original;
  resetDraft();
  state.editorOrigin='github';state.entriesSource='github';state.readerSource='github';
  state.editingId=null;state.draftKey=key;
  state.draft={...chosen,tags:[...chosen.tags]};
  state.originalDraft=JSON.stringify(original);
  state.draftSavedSignature=restore?JSON.stringify(chosen):null;
  state.draftDirty=false;
  state.draftStatus=restore?'已恢复仓库草稿，尚未提交':'输入后自动保存本机草稿；保存按钮提交 GitHub';
  gh.editing=false;gh.dirty=false;
  state.view='editor';render();
  try{window.scrollTo({top:0,left:0,behavior:'instant'});}catch{window.scrollTo(0,0);}
  unifiedEditor?.focus();
}
async function resumeDraft(key){
  if(key.startsWith('github:')){
    if(gh.connected&&gh.note&&githubDraftKey(gh.config,gh.note.path)===key)await startGithubEditor();
    else showToast('请先打开对应的 GitHub 仓库文件，再恢复草稿。',{error:true});
    return;
  }
  if(!state.drafts.some(x=>x.key===key)){showToast('草稿不存在',{error:true});return;}
  await startEditor(key===NEW_DRAFT_ID?null:key,{resume:true});
}
async function readEntry(id){
  if(!await canLeave())return;
  if(!state.entries.some(e=>e.id===id)){showToast('手记不存在',{error:true});return;}
  const safeId=typeof CSS!=='undefined'&&CSS.escape?CSS.escape(id):id;
  const card=document.querySelector(`[data-entry-card="${safeId}"]`)||document.querySelector('.reading-paper');
  await openPaper(card,()=>{
    state.selectedId=id;state.readerSource='local';state.entriesSource='local';navigate('reader');
  });
}
async function saveEntry(){
  if(!state.draft)return;
  if(state.editorOrigin==='github'){await githubController.saveGithubEntry();return;}
  // Catch active UI before saving when not in preview mode.
  if(unifiedEditor||$('#entryContent'))trackDraftFromInputs();
  let entry,next,old;
  try{
    old=state.entries.find(e=>e.id===state.editingId);
    entry=buildEntry(state.draft,old);
    next=old?state.entries.map(e=>e.id===old.id?entry:e):[...state.entries,entry];
  }catch(err){showToast(err.message,{error:true});return;}
  if(!dataController.writeEntries(next)){scheduleDraftSave();return;}
  const fromRect=captureMotionRect(document.querySelector('.editor-paper'));
  const ok=await dataController.makeBackup(state.entries,'autosave','保存手记');
  try{drafts.remove(draftKey());refreshDrafts();}catch(err){state.draftError=err.message;}
  state.selectedId=entry.id;navigate('reader');
  animatePaperUnfold(document.querySelector('.reading-paper'),fromRect);
  showToast(ok?'手记已保存':'已保存手记，备份未成功，请导出 JSON',{error:!ok,stamp:ok});
}
function scheduleMarkdownPreview(){
  if(previewFrame!==null)cancelAnimationFrame(previewFrame);
  previewFrame=requestAnimationFrame(()=>{
    previewFrame=null;
    const output=$('#livePreview');
    if(!output || !state.draft || state.view!=='editor')return;
    // Source textarea is never reconstructed as the preview updates.
    output.innerHTML=renderMarkdown(state.draft.content);
    const status=$('#previewStatus');
    if(status)status.textContent='实时更新';
  });
}
function toggleEditorFocus(){
  if($('#entryContent'))trackDraftFromInputs();
  state.editorFocus=!state.editorFocus;
  const grid=$('#editorLiveGrid');
  if(grid)grid.classList.toggle('is-focus',state.editorFocus);
  const button=document.querySelector('[data-action="toggle-editor-focus"]');
  if(button){
    button.innerHTML=`${icon(state.editorFocus?'eye':'edit')} ${state.editorFocus?'显示预览':'专注书写'}`;
    button.classList.toggle('active',state.editorFocus);
  }
}
function setSeasonTab(tab){
  if(!['calendar','almanac'].includes(tab))return;
  if(tab!==state.seasonTab){
    if(tab==='almanac')state.almanacDate=state.calendarSelected;
    else{
      state.calendarSelected=state.almanacDate;
      state.calendarMonth=state.almanacDate.slice(0,7);
    }
  }
  state.seasonTab=tab;
  if(state.view!=='chronicle')state.view='chronicle';
  render();
}
function chronicleToday(){
  const today=todayISO();
  state.calendarSelected=today;
  state.calendarMonth=today.slice(0,7);
  state.almanacDate=today;
  if(state.seasonTab==='almanac'&&almanacController)almanacController.reset();
  else render();
}
async function aboutDiagnostics(){
  state.katexAvailable=Boolean(await loadMath());
  state.aboutDiagnostics=collectDiagnostics(state,window);
  renderSettings();
  document.querySelector('[data-action="about-diagnose"]')?.focus({preventScroll:true});
}
async function copyAboutDiagnostics(){
  if(!state.aboutDiagnostics)return;
  try{
    await navigator.clipboard.writeText(formatDiagnostics(state.aboutDiagnostics));
    showToast('诊断摘要已复制，不包含正文或密钥');
  }catch{
    showToast('浏览器未开放剪贴板，请在 localhost 或 HTTPS 下重试',{error:true});
  }
}
const {toggleOutlineSidebar,closeEditorMenus,applyFormat,toggleZenMode,toggleFindBar,runFind,updateEditorOutline,queueOutlineUpdate,setEditorMode,fitEditorFrame,cancelOutline,cancelFrame}=createEditorController({exitTypingQuietude,state,storage,$,getEditor:()=>unifiedEditor});

const {refreshList,filterTo,changeLayout,loadMore,refreshFavorite}=createEntriesController({state,repo,$,render});

function changeTheme(){
  if(saveAppearance({theme:state.theme==='paper'?'night':'paper'}))renderSettings();
}
function syncAccentSwatches(color){
  document.querySelectorAll('.settings-color-options [data-action="setting-accent"]').forEach(node=>{
    const active=node.dataset.color===color;
    node.classList.toggle('active',active);
    node.setAttribute('aria-pressed',String(active));
    const dot=node.querySelector('.color-dot');
    if(dot)dot.innerHTML=active?icon('check'):'';
  });
  const preview=$('#accentPreview');if(preview)preview.style.backgroundColor=color;
}
function selectAppearanceOption(key,value){
  if(!saveAppearance({[key]:value}))return;
  const valueName=key==='accent'?'color':key==='background'?'background':'hero';
  const action=key==='accent'?'setting-accent':key==='background'?'setting-background':'setting-hero';
  document.querySelectorAll(`[data-action="${action}"]`).forEach(node=>{
    const active=node.dataset[valueName]===value;
    node.classList.toggle('active',active);
    node.setAttribute('aria-pressed',String(active));
  });
  const color=$('#accentColor');if(color&&key==='accent')color.value=value;
  if(key==='accent')syncAccentSwatches(value);
}
async function uploadAppearanceImage(file,key){
  if(!file)return;
  try{
    const blob=await preparePhoto(file);
    await visualAssets.set(key,blob);
    selectAppearanceOption(key==='hero'?'heroMode':'background','custom');
    applyAppearance();
    renderSettings();
    showToast(key==='hero'?'静物图片已保存':'背景图片已保存');
  }catch(err){showToast('图片设置失败：'+err.message,{error:true});}
}
async function removeAppearanceImage(key){
  try{
    await visualAssets.set(key,null);
    saveAppearance(key==='hero'?{heroMode:'original'}:{background:'paper'});
    renderSettings();
    showToast('图片已恢复默认');
  }catch(err){showToast(err.message,{error:true});}
}

function render(){
  cancelFrame();
  exitTypingQuietude();
  state.storageUsage=storageFootprint(storage,'vigil-',state.backupUsage);
  if(unifiedEditor){unifiedEditor.destroy();unifiedEditor=null;}
  if(almanacController){almanacController.destroy();almanacController=null;}
  if(previewFrame!==null){cancelAnimationFrame(previewFrame);previewFrame=null;}
  document.body.dataset.page=state.view;
  const active=state.view==='reader'?'entries':state.view;
  document.querySelectorAll('[data-nav]').forEach(node=>{
    const selected=node.dataset.nav===active;
    node.classList.toggle('active',selected);
    if(selected)node.setAttribute('aria-current','page');else node.removeAttribute('aria-current');
  });
  document.querySelector('.shell')?.classList.toggle('zen-mode',state.view==='editor'&&state.zenMode);
  closeThemedSelect();
  $('#mainContent').innerHTML=VIEWS[state.view](state);
  for(const dock of document.querySelectorAll('[data-dock]')){
    if(dock.dataset.dock===active)dock.setAttribute('aria-current','page');
    else dock.removeAttribute('aria-current');
  }
  glass.refresh();
  applyAppearance();
  mountThemedSelects($('#mainContent'));
  syncTabIndicators($('#mainContent'));
  renderSettings();
  document.title=`${VIEW_TITLES[state.view]} · 不眠手记`;
  if(state.view==='github')githubController.ensureGithubProxyStatus();
  playEntranceMotion($('#mainContent'));
  if(state.view==='entries'){
    if($('#entryResults')?.hasAttribute('aria-busy'))refreshList();
    $('#searchInput')?.addEventListener('input',e=>{state.query=e.target.value;refreshList();});
    $('#githubSearchInput')?.addEventListener('input',e=>{
      state.githubQuery=e.target.value;
      const query=e.target.value.trim().toLocaleLowerCase();
      let count=0;
      for(const card of document.querySelectorAll('#githubEntryResults .github-note-card')){
        const visible=(card.querySelector('[data-path]')?.dataset.path||'').toLocaleLowerCase().includes(query);
        card.hidden=!visible;if(visible)count++;
      }
      const badge=$('#githubResultCount');if(badge)badge.textContent=String(count);
    });
  }
  if(state.view==='editor'){
    ['entryTitle','entryDate','entryTags','entryMood'].forEach(id=>{
      $('#'+id)?.addEventListener('input',trackDraftFromInputs);
      $('#'+id)?.addEventListener('change',trackDraftFromInputs);
    });
    fitEditorFrame();
    unifiedEditor=mountUnifiedEditor({
      host:$('#unifiedEditorHost'),reader:$('#unifiedReader'),
      initial:state.draft?.content||'',mode:state.editorMode,
      onInput:value=>{
        if(!state.draft)return;
        state.draft.content=value;
        if($('#editorWordCount'))$('#editorWordCount').textContent=`${charCount(value)} 字`;
        state.draftDirty=true;
        enterTypingQuietude();
        scheduleDraftSave();
        queueOutlineUpdate();
      }
    });
    mountWriting(unifiedEditor);
    updateEditorOutline();
  }
  if(state.view==='almanac'||(state.view==='chronicle'&&state.seasonTab==='almanac')){
    almanacController=mountAlmanac(state);
  }
  if(state.view==='github'&&gh.editing){
    $('#githubEditor')?.addEventListener('input',e=>{
      gh.draftContent=e.target.value;gh.dirty=gh.draftContent!==gh.note.content;
    });
  }
}
const palette=mountCommandPalette({
  getItems:()=>[
    {title:'写一篇手记',hint:'新建手记 · 自动草稿',icon:'pen',kind:'new',keywords:'new 新建'},
    ...[
      ['home','首页','回到卷首','home'],
      ['entries','全部手记','搜索与筛选','book'],
      ['chronicle','日历与风物','归档手记、节气与三候','calendar'],
      ['insights','线索与行动','待办、链接与周回顾','compass'],
      ['github','GitHub 仓库','浏览与编辑 Markdown','github'],
      ['settings','设置中心','外观、数据、备份与编辑器体验','settings']
    ].map(([view,title,hint,svg])=>({title,hint,icon:svg,kind:'nav',view})),
    {title:'查看二十四节气',hint:'进入岁时日历的节气页签',icon:'spark',kind:'season-almanac'},
    {title:'设置 · 关于',hint:'版本、数据隐私与本地环境检查',icon:'info',kind:'about'},
    {title:'只看收藏',hint:'按收藏筛选手记',icon:'star',kind:'favorites'},
    {title:'浏览 GitHub 手记',hint:'在全部手记中切换到 GitHub 文库',icon:'github',kind:'github-library'},
    ...state.drafts.slice(0,3).map(x=>({
      title:x.title||'未命名草稿',hint:'继续未完成的草稿',icon:'edit',
      kind:'resume',id:x.key,keywords:x.content.slice(0,150)
    })),
    ...sortEntries(state.entries).map(entry=>({
      title:entry.title||'未命名手记',
      hint:`手记 · ${entry.date}${entry.tags?.length?' · '+entry.tags.join('、'):''}`,
      icon:'file',kind:'read',id:entry.id,
      keywords:`${entry.content} ${(entry.tags||[]).join(' ')}`
    }))
  ],
  onSelect:async item=>{
    try{
      switch(item.kind){
        case 'nav':
          if(item.view==='settings')openSettings();
          else await leaveTo(item.view);
          break;
        case 'season-almanac':
          if(!await canLeave())return;
          state.seasonTab='almanac';navigate('chronicle');break;
        case 'about':openSettings('about');break;
        case 'new':await startEditor();break;
        case 'read':await readEntry(item.id);break;
        case 'resume':await resumeDraft(item.id);break;
        case 'github-library':
          if(!await canLeave())return;
          state.entriesSource='github';navigate('entries');break;
        case 'favorites':
          if(!await canLeave())return;
          state.filters={favorite:true};navigate('entries');break;
      }
    }catch(err){showToast(err.message||'命令执行失败',{error:true});}
  }
});
function resetListFilters(){
  state.query='';state.filters={};
  if(!$('#entryResults'))return render();
  $('#searchInput').value='';
  $('[data-action="clear-filter"]')?.remove();
  refreshList();
}
const actions={
  'entry-layout':changeLayout,
  'entry-more':loadMore,
  'nav':async button=>{
    if(button.dataset.to==='settings'||button.dataset.to==='data'){
      openSettings(button.dataset.tab||(button.dataset.to==='data'?'data':'appearance'),button);
      return;
    }
    await leaveTo(button.dataset.to);
  },
  'insight-tag':button=>{state.filters={tag:button.dataset.tag||''};navigate('entries');},
  'toggle-sidebar':button=>{toggleSidebar();},
  'command-palette':button=>{palette.open();},
  'theme':button=>{changeTheme();},
  'open-settings':button=>{openSettings('appearance',button);},
  'close-settings':()=>{closeSettings();},
  'settings-tab':button=>{setSettingsTab(button.dataset.tab);},
  'season-tab':button=>{setSeasonTab(button.dataset.tab);},
  'chronicle-today':button=>{chronicleToday();},
  'about-diagnose':button=>{aboutDiagnostics();},
  'about-copy-diagnostics':async button=>{await copyAboutDiagnostics();},
  'editor-mode':button=>{setEditorMode(button.dataset.mode);},
  'toggle-zen':button=>{toggleZenMode();},
  'toggle-outline-sidebar':button=>{toggleOutlineSidebar();},
  'close-outline-sidebar':button=>{toggleOutlineSidebar(false);},
  'find-prev':button=>{runFind('prev');},
  'find-next':button=>{runFind('next');},
  'find-replace':button=>{runFind('replace');},
  'find-replace-all':button=>{runFind('replace-all');},
  'find-close':button=>{toggleFindBar(false);},
  'setting-upload':button=>{
    if(['backgroundFile','heroFile'].includes(button.dataset.input))$('#'+button.dataset.input)?.click();
  },
  'setting-accent':button=>{selectAppearanceOption('accent',button.dataset.color);},
  'setting-background':button=>{
    if(button.dataset.background==='custom')$('#backgroundFile')?.click();
    else selectAppearanceOption('background',button.dataset.background);
  },
  'setting-hero':button=>{
    if(button.dataset.hero==='custom')$('#heroFile')?.click();
    else selectAppearanceOption('heroMode',button.dataset.hero);
  },
  'reset-appearance':async button=>{
    if(await confirmDialog({title:'恢复默认设置？',description:'将外观、材质、动效与正文排版恢复为默认值，不影响手记和已上传的图片文件。',confirmText:'恢复默认'})){
      if(saveAppearance({...DEFAULT_APPEARANCE})){renderSettings();showToast('外观与排版已恢复默认');}
    }
  },
  'remove-custom-background':async button=>{await removeAppearanceImage('background');},
  'remove-custom-hero':async button=>{await removeAppearanceImage('hero');},
  'new':async button=>{await startEditor();},
  'read':async button=>{await readEntry(button.dataset.id);},
  'wiki-open':async button=>{
    const title=button.dataset.title||'';
    const found=state.entries.find(entry=>entry.title===title);
    if(found)await readEntry(found.id);
    else if(await confirmDialog({title:'创建关联手记？',description:`尚未找到「${title}」，要创建一页同名手记吗？`,confirmText:'新建手记'})){
      await startEditor(null,{seed:{title:title.slice(0,200),date:todayISO(),content:'',tags:[],mood:''}});
    }
  },
  'edit':async button=>{await startEditor(button.dataset.id);},
  'github-edit-full':async button=>{await startGithubEditor();},
  'entries-source':async button=>{
    if(!await canLeave())return;
    state.entriesSource=button.dataset.source==='github'?'github':'local';
    state.view='entries';render();
  },
  'resume-draft':async button=>{await resumeDraft(button.dataset.id);},
  'save':async button=>{await saveEntry();},
  'leave-editor':async button=>{await leaveTo('entries');},
  'toggle-editor-focus':button=>{toggleEditorFocus();},
  'format':button=>{applyFormat(button.dataset.format);},
  'editor-undo':button=>{unifiedEditor?.undo();unifiedEditor?.focus();},
  'editor-redo':button=>{unifiedEditor?.redo();unifiedEditor?.focus();},
  'editor-outline-jump':button=>{
    unifiedEditor?.goToLine(Number(button.dataset.line));
    if(window.innerWidth<1100)toggleOutlineSidebar(false);
  },
  'clear-search':resetListFilters,
  'reset-list-filters':resetListFilters,
  'filter-all':resetListFilters,
  'filter-favorite':button=>{filterTo({favorite:!state.filters.favorite});},
  'filter-recent':button=>{filterTo({recent:!state.filters.recent});},
  'filter-pending':button=>{filterTo({pending:!state.filters.pending});},
  'filter-tag':button=>{filterTo({tag:button.dataset.tag||''});},
  'clear-filter':button=>{state.filters={};button.remove();refreshList();},
  'toggle-order':button=>{
    state.order=state.order==='desc'?'asc':'desc';
    button.firstChild.textContent=state.order==='desc'?'最新优先 ':'最早优先 ';
    refreshList();
  },
  'calendar-shift':button=>{
    const nextMonth=shiftMonth(state.calendarMonth,Number(button.dataset.offset));
    const year=Number(nextMonth.slice(0,4));
    if(year<1901||year>2099){showToast('风物日历支持 1901–2099 年',{error:true});return;}
    state.calendarMonth=nextMonth;
    state.calendarSelected=nextMonth+'-01';render();
  },
  'calendar-today':button=>{
    state.calendarMonth=todayISO().slice(0,7);state.calendarSelected=todayISO();render();
  },
  'calendar-day':button=>{state.calendarSelected=button.dataset.date;render();},
  'calendar-month':button=>{state.filters={month:button.dataset.month};navigate('entries');},
  'calendar-date-list':button=>{state.filters={day:button.dataset.date};navigate('entries');},
  'calendar-open-term':button=>{
    state.almanacDate=button.dataset.date;state.seasonTab='almanac';navigate('chronicle');
  },
  'almanac-reset':button=>{almanacController?.reset();},
  'almanac-day':button=>{
    if(almanacController)almanacController.preview(addChinaDays(state.almanacDate,Number(button.dataset.days)));
  }
};
const githubController=createGithubController({
  state,gh,gitClient,storage,$,render,navigate,canLeave,startGithubEditor,
  drafts,refreshDrafts,draftKey,trackDraftFromInputs,saveDraftLocal,updateDraftStatus
});
const dataController=createDataController({
  refreshFavorite,
  state,repo,drafts,backups,$,navigate,canLeave,refreshDrafts,refreshBackups,
  render:()=>{
    if(!settingsLayer.inert&&['editor','github'].includes(state.view))renderSettings();
    else render();
  }
});
const dispatchAction=createActionDispatcher({
  ...actions,
  ...githubController.actions,
  ...dataController.actions
});
document.addEventListener('keydown',event=>{
  if(event.key!=='/'||event.ctrlKey||event.metaKey||event.altKey||state.view!=='entries')return;
  const target=event.target;
  if(target?.closest?.('input,textarea,select,[contenteditable="true"],.CodeMirror'))return;
  event.preventDefault();$('#searchInput')?.focus();
});
document.body.addEventListener('pointerdown',event=>{
  // Preserve CodeMirror's current selection while pressing formatting buttons.
  // The subsequent click still performs the requested operation.
  const format=event.target.closest('[data-action="format"], [data-action="editor-undo"], [data-action="editor-redo"]');
  if(format && event.pointerType==='mouse' && event.button===0)event.preventDefault();
});
document.body.addEventListener('click',async e=>{
  if(e.target===settingsLayer){closeSettings();return;}
  if(!e.target.closest('.editor-dropdown-menu'))closeEditorMenus();
  const opened=e.target.closest('.editor-dropdown-menu > summary');
  if(opened)closeEditorMenus(opened.parentElement);
  const btn=e.target.closest('[data-action]');if(!btn)return;
  await dispatchAction(btn);
});
document.body.addEventListener('input',event=>{
  const field=event.target;
  if(field.id==='accentColor'){if(saveAppearance({accent:field.value}))syncAccentSwatches(field.value);return;}
  const key=field.dataset.setting;
  if(!key)return;
  const value=field.type==='checkbox'?field.checked:field.type==='range'?Number(field.value):field.value;
  if(saveAppearance({[key]:value})){
    if(key==='spectralDrape'){
      const intensity=$('#setting-drapeIntensity');
      if(intensity)intensity.disabled=!value;
    }
    if(key==='floating'){
      const amplitude=$('#setting-floatingIntensity');
      if(amplitude)amplitude.disabled=!value;
    }
    const output=$(`#${key}Value`);
    if(output)output.textContent=String(value)+(SETTING_UNITS[key]||'');
  }
});
document.body.addEventListener('change',async event=>{
  const field=event.target;
  if(field.id==='backgroundFile'||field.id==='heroFile'){
    const file=field.files?.[0];field.value='';
    await uploadAppearanceImage(file,field.id==='heroFile'?'hero':'background');
  }
});
$('#gitCryptLocalFile').addEventListener('change',async e=>{
  const file=e.target.files?.[0];e.target.value='';
  await githubController.processLocalFile(file);
});
$('#gitCryptKeyFile').addEventListener('change',async e=>{
  const file=e.target.files?.[0];e.target.value='';
  await githubController.importKeyFile(file);
});
$('#importFile').addEventListener('change',async e=>{
  const file=e.target.files?.[0];e.target.value='';
  await dataController.processImportFile(file);
});
mountShortcuts({state,$,settingsLayer,setSeasonTab,setSettingsTab,closeSettings,toggleFindBar,setEditorMode,toggleZenMode,closeEditorMenus,toggleOutlineSidebar,palette,closeMobileNav,saveEntry,githubController});

let mathFrame=0;
customElements.define('vigil-formula',class extends HTMLElement{
  async connectedCallback(){
    if(!this.dataset.ready&&await loadMath()&&this.isConnected&&!this.dataset.ready){
      this.dataset.ready="1";
      this.innerHTML=mathToHtml(this.dataset.tex,{displayMode:this.hasAttribute('block')});
      if(unifiedEditor&&!mathFrame)mathFrame=requestAnimationFrame(()=>{mathFrame=0;unifiedEditor?.refresh();});
    }
  }
});
document.addEventListener('pointerover',preloadWriting,{passive:true});
document.addEventListener('focusin',preloadWriting);
mountLifecycle({state,gh,changedDraft,saveDraftLocal});

render();
registerOfflineShell();
if(state.migrated)showToast('已从上一版原型保留原有手记');
if(state.storageError||state.draftError||state.backupError)
  showToast('本地存储存在异常，请到设置 → 数据查看',{error:true});
