// Session-only controls. Keep the same buttons, focus and editor across breakpoints.
let follow=false,hideTools=false;

export function mountWriting(editor){
  const {cm}=editor;
  const page=cm.getWrapperElement().closest('.refined-editor');
  const pane=page.querySelector('.unified-manuscript');
  const tools=page.querySelector('.unified-toolbar');
  const modes=page.querySelector('.editor-mode-switch');
  const history=page.querySelector('.editor-history-tools');
  const cluster=history.parentElement;
  const menu=page.querySelector('.writing-options');
  const panel=menu.querySelector('.editor-dropdown-panel');
  const selection=pane.querySelector('.writing-selection');
  const compact=matchMedia('(max-width:700px)');
  const viewport=window.visualViewport;
  const controller=new AbortController();
  const {signal}=controller;
  const followInput=menu.querySelector('#writingFollow');
  const hideInput=menu.querySelector('#writingHide');
  followInput.checked=follow;
  hideInput.checked=hideTools;
  let frame=0,composing=false;

  function layout(){
    const minimal=hideTools && page.closest('.zen-mode');
    tools.hidden=!!minimal;
    if(compact.matches||minimal){
      if(modes.parentElement!==panel)panel.prepend(modes,history);
    }else if(modes.parentElement!==tools){
      tools.append(modes);
      cluster.append(history);
    }
    updateSelection();
  }
  function fit(){
    // VisualViewport shrinks above the soft keyboard even on overlay browsers.
    if(compact.matches && viewport && viewport.scale===1){
      const top=page.getBoundingClientRect().top;
      const height=viewport.height+viewport.offsetTop-top;
      page.style.setProperty('--visible-frame',Math.floor(height)+'px');
    }else page.style.removeProperty('--visible-frame');
  }
  function updateSelection(){
    selection.hidden=!tools.hidden||!cm.somethingSelected()||editor.getMode()==='reading'||composing;
    if(selection.hidden)return;
    const box=pane.getBoundingClientRect(),caret=cm.cursorCoords(null,'window');
    if(caret.bottom<box.top||caret.top>box.bottom){selection.hidden=true;return;}
    const width=selection.offsetWidth,height=selection.offsetHeight;
    const above=caret.top-box.top-height-6;
    selection.style.left=Math.max(0,Math.min(box.width-width,caret.left-box.left-width/2))+'px';
    selection.style.top=Math.max(0,above>=0?above:Math.min(box.height-height,caret.bottom-box.top+6))+'px';
  }
  function center(){
    if(!follow||composing||frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!follow||composing||cm.somethingSelected()||editor.getMode()==='reading')return;
      const {top,bottom}=cm.cursorCoords(null,'local');
      cm.scrollTo(null,Math.max(0,(top+bottom-cm.getScrollInfo().clientHeight)/2));
    });
  }
  function refresh(){
    pane.style.setProperty('--cursor-space',follow?Math.round(pane.clientHeight/2)+'px':'0px');
    editor.refresh();
    updateSelection();
  }
  menu.addEventListener('change',()=>{
    follow=followInput.checked;
    hideTools=hideInput.checked;
    layout();refresh();center();
  },{signal});
  menu.addEventListener('click',e=>{
    if(e.target.closest('button'))menu.open=false;
  },{signal});
  const input=cm.getInputField();
  input.addEventListener('compositionstart',()=>{composing=true;selection.hidden=true;},{signal});
  input.addEventListener('compositionend',()=>{composing=false;center();},{signal});
  viewport?.addEventListener('resize',fit,{signal});
  viewport?.addEventListener('scroll',fit,{signal});
  compact.addEventListener('change',()=>{layout();fit();},{signal});
  const observer=new MutationObserver(layout);
  observer.observe(page.closest('.shell'),{attributes:true,attributeFilter:['class']});
  observer.observe(pane,{attributes:true,attributeFilter:['data-mode']});
  const size=new ResizeObserver(refresh);
  size.observe(pane);
  cm.on('changes',center);
  cm.on('cursorActivity',updateSelection);
  cm.on('scroll',updateSelection);
  layout();fit();
  const destroy=editor.destroy;
  editor.destroy=()=>{
    controller.abort();
    observer.disconnect();
    size.disconnect();
    cancelAnimationFrame(frame);
    cm.off('changes',center);
    cm.off('cursorActivity',updateSelection);
    cm.off('scroll',updateSelection);
    destroy();
  };
}
