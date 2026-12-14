import {storageFootprint} from '../storage/footprint.js';
import {SETTINGS_TABS,settingsView} from '../ui/views/settings.js';
import {mountThemedSelects,closeThemedSelect} from '../ui/themed-select.js';
import {syncTabIndicators} from '../ui/tab-indicator.js';
export function createSettingsController({state,storage,$,settingsLayer,mobileMedia}){
  const settingsBackground=[$('.shell'),$('.glass-dock')];
  let settingsReturnFocus=null;
  function renderSettings({preserveScroll=true,animateTabs=true}={}){
    if(settingsLayer.inert)return;
    const previous=$('#settings-content');
    const scrollTop=preserveScroll?previous?.scrollTop||0:0;
    const focused=document.activeElement;
    const restoreFocus=settingsLayer.contains(focused);
    closeThemedSelect();
    state.storageUsage=storageFootprint(storage,'vigil-',state.backupUsage);
    $('#settingsWindow').innerHTML=settingsView(state);
    mountThemedSelects(settingsLayer);
    syncTabIndicators(settingsLayer,{animate:animateTabs&&state.appearance.motionMode!=='off'});
    $('#settings-content').scrollTop=scrollTop;
    if(restoreFocus){
      const id=focused.id;
      const action=focused.dataset.action;
      const replacement=id?document.getElementById(id):
        action&&!focused.dataset.id?settingsLayer.querySelector(`[data-action="${CSS.escape(action)}"]`):null;
      (replacement?.getClientRects().length&&!replacement.disabled?replacement:
        settingsLayer.querySelector('[role="tab"][aria-selected="true"]')).focus({preventScroll:true});
    }
  }
  function setSettingsTab(tab){
    state.settingsTab=SETTINGS_TABS.some(([key])=>key===tab)?tab:'appearance';
    renderSettings({preserveScroll:false});
    settingsLayer.querySelector('[role="tab"][aria-selected="true"]')?.focus({preventScroll:true});
  }
  function openSettings(tab='appearance',trigger=document.activeElement){
    if(!settingsLayer.inert){setSettingsTab(tab);return;}
    settingsReturnFocus=trigger;
    closeThemedSelect();
    settingsLayer.inert=false;
    settingsLayer.classList.toggle('from-compact-sidebar',$('.shell').classList.contains('sidebar-collapsed'));
    settingsLayer.classList.toggle('from-zen',state.zenMode);
    state.settingsTab=tab;
    renderSettings({preserveScroll:false,animateTabs:false});
    settingsLayer.classList.add('is-open');
    for(const region of settingsBackground)region.inert=true;
    document.querySelectorAll('[data-action="open-settings"]').forEach(button=>button.setAttribute('aria-expanded','true'));
    settingsLayer.querySelector('.settings-close').focus({preventScroll:true});
  }
  function closeSettings({restoreFocus=true}={}){
    if(settingsLayer.inert)return;
    closeThemedSelect();
    settingsLayer.inert=true;
    settingsLayer.classList.remove('is-open');
    for(const region of settingsBackground)region.inert=false;
    document.querySelectorAll('[data-action="open-settings"]').forEach(button=>button.setAttribute('aria-expanded','false'));
    if(restoreFocus){
      const fallback=mobileMedia.matches?$('.header-settings'):$('.sidebar-settings');
      const target=settingsReturnFocus?.getClientRects().length&&settingsReturnFocus!==document.body
        ?settingsReturnFocus:fallback?.getClientRects().length?fallback:$('#mainContent');
      target.focus({preventScroll:true});
    }
    settingsReturnFocus=null;
  }
  return {renderSettings,setSettingsTab,openSettings,closeSettings};
}
