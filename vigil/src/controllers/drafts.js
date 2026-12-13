import {NEW_DRAFT_ID} from '../storage/drafts.js';
import {charCount} from '../core/format.js';
import {confirmDialog} from '../ui/feedback.js';
export function createDraftController({state,gh,drafts,$,refreshDrafts,getEditor,scheduleMarkdownPreview}){
  let draftTimer=null;
  function changedDraft(){
    return state.view==='editor' && state.draft!==null && state.draftDirty;
  }
  function draftKey(){return state.draftKey||NEW_DRAFT_ID;}
  function updateDraftStatus(message,invalid=false){
    state.draftStatus=message;
    if($('#draftStatus'))$('#draftStatus').textContent=message;
  }
  function trackDraftFromInputs(){
    if(!state.draft)return;
    state.draft={
      title:$('#entryTitle')?.value??state.draft.title,
      date:$('#entryDate')?.value??state.draft.date,
      content:getEditor()?.getValue()??$('#entryContent')?.value??state.draft.content,
      tags:($('#entryTags')?.value??state.draft.tags.join(',')).split(/[,，]/).map(x=>x.trim()).filter(Boolean).slice(0,8),
      mood:$('#entryMood')?.value??state.draft.mood
    };
    if($('#editorWordCount'))$('#editorWordCount').textContent=`${charCount(state.draft.content)} 字`;
    state.draftDirty=true;
    scheduleDraftSave();
    scheduleMarkdownPreview();
  }
  function scheduleDraftSave(){
    clearTimeout(draftTimer);
    if(!changedDraft()){updateDraftStatus('内容与已保存版本一致');return;}
    updateDraftStatus('正在保存草稿…');
    draftTimer=setTimeout(()=>saveDraftLocal(),650);
  }
  function saveDraftLocal(){
    clearTimeout(draftTimer);draftTimer=null;
    if(state.view!=='editor'||!state.draft)return true;
    const signature=JSON.stringify(state.draft);
    if(signature===state.originalDraft){
      state.draftDirty=false;
      state.draftSavedSignature=null;
      if(state.drafts.some(d=>d.key===draftKey())){
        try{drafts.remove(draftKey());refreshDrafts();}catch{}
      }
      updateDraftStatus('内容与已保存版本一致');
      return true;
    }
    if(!state.draftDirty||signature===state.draftSavedSignature)return true;
    try{
      const old=state.entries.find(e=>e.id===state.editingId);
      drafts.save(draftKey(),state.draft,state.editorOrigin==='github'?(gh.note?.sha||''):(old?.updatedAt||''));
      state.draftSavedSignature=signature;
      state.draftDirty=false;
      refreshDrafts();
      updateDraftStatus('草稿已自动保存');
      return true;
    }catch(error){
      state.draftError=error.message;
      updateDraftStatus('草稿保存失败，请先复制内容');
      return false;
    }
  }
  async function canLeave(){
    if(state.view==='editor'&&changedDraft()&&!saveDraftLocal())
      return confirmDialog({title:'草稿保存失败',description:'离开后可能丢失未存的修改，请先手动备份文字。',confirmText:'仍要离开',danger:true});
    if(state.view==='github' && gh.editing && gh.dirty)
      return confirmDialog({title:'有尚未提交的仓库修改',description:'离开将放弃尚未提交到 GitHub 的改动。',confirmText:'放弃修改',danger:true});
    return true;
  }
  function cancelDraftSave(){clearTimeout(draftTimer);draftTimer=null;}
  return {changedDraft,draftKey,updateDraftStatus,trackDraftFromInputs,scheduleDraftSave,saveDraftLocal,canLeave,cancelDraftSave};
}
