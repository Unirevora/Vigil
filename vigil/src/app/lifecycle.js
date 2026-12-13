export function mountLifecycle({state,gh,changedDraft,saveDraftLocal}){
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveDraftLocal();});
window.addEventListener('pagehide',saveDraftLocal);
window.addEventListener('beforeunload',e=>{
  if((state.view==='editor'&&changedDraft()&&!saveDraftLocal())||
     (state.view==='github'&&gh.editing&&gh.dirty)){e.preventDefault();e.returnValue='';}
});
}
