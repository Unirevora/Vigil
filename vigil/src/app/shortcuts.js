import {SETTINGS_TABS} from '../ui/views/settings.js';
export function mountShortcuts({state,$,settingsLayer,setSeasonTab,setSettingsTab,closeSettings,toggleFindBar,setEditorMode,toggleZenMode,closeEditorMenus,toggleOutlineSidebar,palette,closeMobileNav,saveEntry,githubController}){
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented)return;
  if(e.target.matches?.('.chronicle-tab[role="tab"]')&&
      ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault();
    const tabs=['calendar','almanac'];
    const current=tabs.indexOf(e.target.dataset.tab);
    const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:
      (current+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    setSeasonTab(tabs[next]);
    document.querySelector(`.chronicle-tab[data-tab="${tabs[next]}"]`)?.focus();
    return;
  }
  if(e.target.matches?.('.settings-tab[role="tab"]')&&
      ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault();
    const tabs=SETTINGS_TABS.map(([key])=>key);
    const current=Math.max(0,tabs.indexOf(e.target.dataset.tab));
    const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:
      (current+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    const target=tabs[next];
    setSettingsTab(target);
    return;
  }
  if(!settingsLayer.inert){
    if($('#modalLayer.open')||$('#passphraseLayer[aria-hidden="false"]'))return;
    if(e.key==='Escape'){e.preventDefault();closeSettings();}
    if(e.key==='Tab'){
      const controls=[...settingsLayer.querySelectorAll('button,a[href],input,[tabindex]')]
        .filter(node=>node.tabIndex>=0&&!node.disabled&&node.getClientRects().length);
      const edge=e.shiftKey?controls.at(-1):controls[0];
      if(!settingsLayer.contains(e.target)||e.target===(e.shiftKey?controls[0]:controls.at(-1))){
        e.preventDefault();edge?.focus();
      }
    }
    return;
  }
  if(e.target.matches?.('.notebook-tab[role="tab"]')&&
      ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault();
    const tabs=['local','github'];
    const current=Math.max(0,tabs.indexOf(e.target.dataset.source));
    const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:
      (current+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    const target=tabs[next];
    // Same path as a click, so GitHub library state is handled identically.
    document.querySelector(`.notebook-tab[data-source="${target}"]`)?.click();
    requestAnimationFrame(()=>document.querySelector(`.notebook-tab[data-source="${target}"]`)?.focus());
    return;
  }
  if(state.view==='editor' && (e.metaKey||e.ctrlKey) && !e.altKey){
    if(e.key.toLowerCase()==='f'&&!e.shiftKey){
      e.preventDefault();toggleFindBar(true);return;
    }
    if(e.key.toLowerCase()==='h'){
      e.preventDefault();toggleFindBar(true,{replace:true});return;
    }
    if(e.key.toLowerCase()==='e'){
      e.preventDefault();setEditorMode(state.editorMode==='reading'?'live':'reading');return;
    }
    if(e.key.toLowerCase()==='f'&&e.shiftKey){
      e.preventDefault();toggleZenMode();return;
    }
  }
  if(e.key==='Escape'&&state.view==='editor'&&$('#editorSearchBar')&&!$('#editorSearchBar').hidden){
    e.preventDefault();toggleFindBar(false);return;
  }
  if(e.key==='Escape'&&state.view==='editor'&&document.querySelector('.editor-dropdown-menu[open]')){
    e.preventDefault();closeEditorMenus();return;
  }
  if(e.key==='Escape'&&state.view==='editor'&&state.editorOutlineOpen){
    e.preventDefault();toggleOutlineSidebar(false);return;
  }
  if(e.key==='Escape'&&state.view==='editor'&&state.zenMode){
    e.preventDefault();toggleZenMode();return;
  }
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault();palette.open();return;
  }
  if(e.key==='Escape')closeMobileNav();
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){
    if(state.view==='editor'){e.preventDefault();saveEntry();}
    else if(state.view==='github'&&gh.editing){e.preventDefault();githubController.saveFromGithubView();}
  }
});
}
