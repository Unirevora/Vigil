import {todayISO} from '../core/format.js';
import {GITHUB_CONFIG_KEY,normalizeRepoConfig} from '../github/api.js';
import {KATEX_VERSION} from '../core/math.js';
export function createState({storage}){
  const gh={
    config:null,connected:false,loading:false,error:'',hasToken:false,showSettings:false,
    defaultBranch:'',folder:'',files:[],note:null,editing:false,dirty:false,formDraft:null,
    draftContent:'',newFileMode:false,newPath:'',cryptoKey:null,attributes:'',
    proxySettings:{mode:'env',host:'127.0.0.1',port:7890},proxyEffective:null,proxyLoaded:false,proxyBusy:false,proxyExpanded:false,anonymous:false,attributeWarning:'',connectionStage:'',connectTrace:'',browserCheck:'',browserBusy:false
  };
  try{const raw=storage.getItem(GITHUB_CONFIG_KEY);if(raw)gh.config=normalizeRepoConfig(JSON.parse(raw));}catch{}
  const state={
    entries:[],drafts:[],backups:[],view:'home',selectedId:null,editingId:null,
    entriesSource:'local',githubQuery:'',readerSource:'local',editorOrigin:'local',
    draftKey:null,draft:null,originalDraft:null,draftSavedSignature:null,draftStatus:'',
    query:'',order:'desc',filters:{},calendarMonth:todayISO().slice(0,7),
    calendarSelected:todayISO(),almanacDate:todayISO(),almanacPreview:false,seasonTab:'calendar',
    settingsTab:'appearance',aboutDiagnostics:null,katexAvailable:Boolean(KATEX_VERSION),
    editorFocus:false,editorOutlineOpen:false,zenMode:false,theme:'paper',editorMode:'live',appearance:null,github:gh,
    storageError:'',draftError:'',backupError:'',backupUnsafe:false,corruptStorage:false,migrated:false,
    backupUsage:{bytes:0,count:0}
  };
  return {state,gh};
}
