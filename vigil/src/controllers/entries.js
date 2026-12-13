import {filterEntries} from '../core/entries.js';
import {backgroundSearch,listSignature} from '../ui/views/entries.js';
import {entryPage} from '../ui/views/entry-cards.js';

export function createEntriesController({state,repo,$,render}){
  let worker,library,idle,serial=0;
  const results=new WeakMap();
  const directory=()=>state.entryLayout==='directory';
  const active=()=>Boolean(state.query?.trim() || Object.values(state.filters).some(Boolean));
  const search=()=>filterEntries(state.entries,state.query,state.order,state.filters);

  function release(){
    clearTimeout(idle);
    worker?.terminate();
    worker=library=null;
  }

  function update(node,list){
    node.removeAttribute('aria-busy');
    results.set(node,list);
    node.innerHTML=entryPage(list,active(),directory());
    $('#resultCount').textContent=`${list.length} 篇`;
    const count=$('#pageTitleCount');
    count.textContent=String(list.length);
    count.setAttribute('aria-label',`${list.length} 篇手记`);
    $('[data-action="export-filtered"]').disabled=repo.readOnly||!list.length;
  }

  function syncFilters(){
    $('[data-action="reset-list-filters"]').hidden=!active();
    for(const key of ['all','favorite','pending','recent']){
      const button=$(`[data-action="filter-${key}"]`);
      const selected=key==='all'?!active():Boolean(state.filters[key]);
      button.classList.toggle('selected',selected);
      button.setAttribute('aria-pressed',String(selected));
    }
    document.querySelectorAll('[data-action="filter-tag"]').forEach(button=>{
      button.classList.toggle('active',button.dataset.tag===(state.filters.tag||''));
    });
  }

  function refreshList(){
    const node=$('#entryResults');
    if(!node)return;
    const request=++serial;
    syncFilters();
    if(!backgroundSearch(state))return update(node,search());
    const signature=listSignature(state);
    const current=()=>request===serial&&node.isConnected&&signature===listSignature(state);
    const fallback=()=>{
      release();
      if(current())update(node,search());
    };
    node.setAttribute('aria-busy','true');
    $('#resultCount').textContent='检索中…';
    $('[data-action="export-filtered"]').disabled=true;
    clearTimeout(idle);
    try{
      worker??=new Worker(new URL('./entries-worker.js',import.meta.url),{type:'module'});
      worker.onerror=event=>{event.preventDefault();fallback();};
      worker.onmessage=({data:{serial:response,ids}})=>{
        if(response!==request||!current())return;
        clearTimeout(idle);
        idle=setTimeout(release,45000);
        const byId=new Map(state.entries.map(entry=>[entry.id,entry]));
        update(node,ids.map(id=>byId.get(id)).filter(Boolean));
      };
      // Send only searchable fields once per repository snapshot. Subsequent
      // keystrokes transfer the query, never the whole library or legacy data.
      const entries=library===state.entries?null:state.entries.map(
        ({id,title,content,tags,updatedAt,date,favorite})=>({id,title,content,tags,updatedAt,date,favorite})
      );
      worker.postMessage({serial:request,entries,query:state.query,order:state.order,filters:state.filters});
      library=state.entries;
      idle=setTimeout(fallback,15000);
    }catch{fallback();}
  }

  function filterTo(value){
    state.filters={...state.filters,...value};
    if(state.view==='entries')refreshList();else render();
  }

  function changeLayout(button){
    const node=$('#entryResults');
    if(!node)return;
    state.entryLayout=button.dataset.layout;
    node.classList.toggle('directory-grid',directory());
    document.querySelectorAll('[data-action="entry-layout"]').forEach(option=>{
      option.setAttribute('aria-pressed',String(option===button));
    });
    refreshList();
  }

  function loadMore(button){
    const node=$('#entryResults');
    if(!node||node.hasAttribute('aria-busy'))return;
    const list=results.get(node)??search();
    results.set(node,list);
    const start=Number(button.dataset.offset);
    const restoreFocus=button===document.activeElement;
    button.insertAdjacentHTML('afterend',entryPage(list,active(),directory(),start));
    if(restoreFocus)button.nextElementSibling?.querySelector('[data-action="read"]')?.focus({preventScroll:true});
    button.remove();
  }

  function refreshFavorite(id){
    if(!['entries','home'].includes(state.view))return false;
    const node=$('#entryResults');
    if(node&&(state.filters.favorite||node.hasAttribute('aria-busy'))){
      refreshList();
      return true;
    }
    const entry=state.entries.find(item=>item.id===id);
    const buttons=document.querySelectorAll('.favorite-button[data-action="favorite"]');
    for(const button of buttons){
      if(button.dataset.id!==id)continue;
      button.classList.toggle('is-favorite',entry.favorite);
      button.title=entry.favorite?'取消收藏':'收藏手记';
      button.setAttribute('aria-label',button.title);
      button.setAttribute('aria-pressed',String(entry.favorite));
    }
    return true;
  }
  return {refreshList,filterTo,changeLayout,loadMore,refreshFavorite};
}
