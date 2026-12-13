import {showToast} from '../ui/feedback.js';
import {animateEditorFrame} from '../ui/motion.js';
import {persistEditorMode} from '../editor/unified-editor.js';
export function createEditorController({exitTypingQuietude,state,storage,$,getEditor}){
  let zenFrameAnimation=null;
  function toggleOutlineSidebar(force){
    if(state.view!=='editor')return;
    state.editorOutlineOpen=typeof force==='boolean'?force:!state.editorOutlineOpen;
    document.querySelector('.refined-editor')?.classList.toggle('outline-open',state.editorOutlineOpen);
    const sidebar=$('#editorOutlineSidebar');
    if(sidebar){
      sidebar.classList.toggle('is-open',state.editorOutlineOpen);
      sidebar.querySelector('.editor-outline-sticky')?.toggleAttribute('inert',!state.editorOutlineOpen);
    }
    const button=$('.editor-outline-toggle');
    if(button){
      button.classList.toggle('active',state.editorOutlineOpen);
      button.setAttribute('aria-pressed',String(state.editorOutlineOpen));
    }
    // The paper's width animates; re-measure CodeMirror once it settles.
    const stage=document.querySelector('.editor-stage');
    if(stage){
      let settled=false;
      const settle=()=>{if(settled)return;settled=true;stage.removeEventListener('transitionend',onEnd);getEditor()?.refresh();};
      const onEnd=event=>{if(event.target===stage&&event.propertyName==='grid-template-columns')settle();};
      stage.addEventListener('transitionend',onEnd);
      setTimeout(settle,650);
    }
    if(state.editorOutlineOpen){
      updateEditorOutline();
    }else if(typeof force==='boolean'){$('.editor-outline-toggle')?.focus({preventScroll:true});}
    getEditor()?.refresh();
  }
  function closeEditorMenus(except=null){
    for(const menu of document.querySelectorAll('.editor-dropdown-menu[open]')){
      if(menu!==except)menu.open=false;
    }
  }
  function applyFormat(style){
    if(!getEditor()){showToast('请先打开一篇手记的编辑界面',{error:true});return;}
    if(state.editorMode==='reading')setEditorMode('live');
    closeEditorMenus();
    getEditor().format(style);
  }
  function toggleZenMode(){
    if(state.view!=='editor')return;
    const page=document.querySelector('.composer-page.refined-editor');
    const previous=page?.getBoundingClientRect();
    state.zenMode=!state.zenMode;
    document.querySelector('.shell')?.classList.toggle('zen-mode',state.zenMode);
    for(const button of document.querySelectorAll('.editor-zen-button')){
      button.classList.toggle('active',state.zenMode);button.setAttribute('aria-pressed',String(state.zenMode));
      button.title=state.zenMode?'退出沉浸 · Ctrl/⌘+Shift+F':'沉浸书写 · Ctrl/⌘+Shift+F';
    }
    fitEditorFrame();
    const animation=animateEditorFrame(page,previous);
    zenFrameAnimation=animation;
    animation?.finished.then(()=>{
      if(zenFrameAnimation!==animation)return;
      zenFrameAnimation=null;getEditor()?.refresh();
    }).catch(()=>{});
  }
  function toggleFindBar(visible=true,{replace=false}={}){
    exitTypingQuietude();
    const bar=$('#editorSearchBar');if(!bar)return;
    bar.hidden=!visible;
    if(visible){
      if(state.editorMode==='reading')setEditorMode('live');
      const input=$(replace?'#editorReplaceInput':'#editorFindInput');
      input?.focus();input?.select();
    }else getEditor()?.focus();
  }
  function runFind(command){
    if(!getEditor())return;
    const query=$('#editorFindInput')?.value||'';
    const replacement=$('#editorReplaceInput')?.value||'';
    if(!query)return;
    let success=false;
    if(command==='prev'||command==='next')success=getEditor().findNext(query,{reverse:command==='prev'});
    if(command==='replace'){
      if(!getEditor().replaceMatch(query,replacement))success=getEditor().findNext(query);
      else success=true;
    }
    if(command==='replace-all'){
      const count=getEditor().replaceAll(query,replacement);
      success=count>0;
      showToast(count+' 处已替换');
    }
    if(!success)showToast('没有找到匹配文本');
  }
  let outlineUpdateTimer=null;
  function updateEditorOutline(){
    clearTimeout(outlineUpdateTimer);
    outlineUpdateTimer=null;
    const list=$('#editorOutlineList');
    if(!list||!getEditor())return;
    const heads=getEditor().getOutline();
    list.replaceChildren();
    if(!heads.length){
      const p=document.createElement('p');
      p.textContent='使用 #、## 或 ### 标题，即可快速跳转。';
      list.append(p);return;
    }
    for(const heading of heads){
      const button=document.createElement('button');
      button.type='button';button.className='editor-outline-item';
      button.dataset.action='editor-outline-jump';
      button.dataset.line=String(heading.line);
      button.style.setProperty('--depth',String(Math.max(0,heading.level-1)));
      button.textContent=heading.title.trim();
      button.title=`跳转至第 ${heading.line+1} 行`;
      list.append(button);
    }
  }
  function queueOutlineUpdate(){
    clearTimeout(outlineUpdateTimer);
    outlineUpdateTimer=setTimeout(updateEditorOutline,350);
  }
  function setEditorMode(mode){
    if(!getEditor())return;
    getEditor().setMode(mode);
    state.editorMode=mode;
    persistEditorMode(storage,mode);
    document.querySelectorAll('.editor-mode-option').forEach(node=>{
      const active=node.dataset.mode===mode;
      node.classList.toggle('active',active);
      node.setAttribute('aria-pressed',String(active));
    });
  }
  /** Fit the editor frame to the viewport so only its body scrolls, never the page. */
  function fitEditorFrame(){
    zenFrameAnimation?.cancel();zenFrameAnimation=null;
    const page=document.querySelector('.composer-page.refined-editor');
    if(!page)return;
    const top=page.getBoundingClientRect().top+window.scrollY;
    const inner=page.closest('.main-inner');
    const pad=inner?parseFloat(getComputedStyle(inner).paddingBottom)||0:0;
    page.style.setProperty('--editor-height',Math.max(480,Math.floor(window.innerHeight-top-pad))+'px');
    getEditor()?.refresh();
  }
  window.addEventListener('resize',fitEditorFrame);
  function cancelOutline(){clearTimeout(outlineUpdateTimer);}
  function cancelFrame(){zenFrameAnimation?.cancel();zenFrameAnimation=null;cancelOutline();}
  return {toggleOutlineSidebar,closeEditorMenus,applyFormat,toggleZenMode,toggleFindBar,runFind,updateEditorOutline,queueOutlineUpdate,setEditorMode,fitEditorFrame,cancelOutline,cancelFrame};
}
