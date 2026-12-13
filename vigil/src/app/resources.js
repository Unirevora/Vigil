function script(file){
  return new Promise((resolve,reject)=>{
    const node=document.createElement('script');
    node.src='vendor/codemirror/'+file+'.js';
    node.onload=resolve;
    node.onerror=()=>{node.remove();reject(new Error(file));};
    document.head.append(node);
  });
}

let pending;
export function ensureWriting(){
  if(!pending)pending=(async()=>{
    if(!globalThis.CodeMirror)await script('codemirror');
    if(!CodeMirror.modes.markdown)await script('markdown');
    if(!CodeMirror.commands.newlineAndIndentContinueMarkdownList)await script('continuelist');
    return true;
  })().catch(()=>{pending=null;return false;});
  return pending;
}
export function preloadWriting(event){
  if(!pending&&event.target.closest?.('[data-action="new"],[data-action="edit"],[data-action="resume-draft"],[data-action="github-edit-full"]'))ensureWriting();
}
