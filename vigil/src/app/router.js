
export function createRouter({state,gh,render,canLeave,openSettings,closeSettings,resetDraft,closeMobileNav}){
  function navigate(view){
    // Preserve routes for older calls while presenting one cohesive calendar/season page.
    if(view==='calendar'){state.seasonTab='calendar';view='chronicle';}
    else if(view==='almanac'){state.seasonTab='almanac';view='chronicle';}
    if(view==='data'||view==='settings'){openSettings(view==='data'?'data':'appearance');return;}
    closeSettings({restoreFocus:false});
    if(state.view==='editor'&&view!=='editor')resetDraft();
    if(state.view==='github'&&view!=='github'){gh.editing=false;gh.dirty=false;}
    state.view=view;render();
    closeMobileNav();
    try{window.scrollTo({top:0,left:0,behavior:'instant'});}catch{window.scrollTo(0,0);}
  }
  async function leaveTo(view){if(await canLeave())navigate(view);}
  return {navigate,leaveTo};
}
