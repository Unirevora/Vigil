import {filterEntries,reuseEntryIndex} from '../core/entries.js';

let library=[];
self.onmessage=({data:{serial,entries,query,order,filters}})=>{
  if(entries){
    reuseEntryIndex(library,entries);
    library=entries;
  }
  const ids=filterEntries(library,query,order,filters).map(entry=>entry.id);
  self.postMessage({serial,ids});
};
