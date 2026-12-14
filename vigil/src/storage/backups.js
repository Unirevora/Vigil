import {makeDataset,validateDataset} from './schema.js';

export const BACKUP_KEY='vigil-mvp-backups-v1';
export const BACKUP_LIMIT=5;
export const BACKUP_DB_NAME='vigil-backups-v1';
export const BACKUP_STORE='backups';

function makeId(){
  return globalThis.crypto?.randomUUID?.() ||
    `backup-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function validateBackup(raw,index){
  if(!raw || typeof raw!=='object' || Array.isArray(raw) ||
     typeof raw.id!=='string' || !raw.id ||
     typeof raw.createdAt!=='string' ||
     typeof raw.reason!=='string' || typeof raw.label!=='string' ||
     !Array.isArray(raw.entries)) {
    throw new Error(`第 ${index+1} 份备份元信息异常。`);
  }
  return {
    id:raw.id,
    createdAt:raw.createdAt,
    reason:raw.reason,
    label:raw.label,
    entries:validateDataset(makeDataset(raw.entries))
  };
}

function parseLegacyPayload(raw){
  let payload;
  try{payload=JSON.parse(raw);}
  catch{throw new Error('本地备份记录无法解析，禁止覆盖。');}
  if(!payload || payload.schemaVersion!==1 || !Array.isArray(payload.backups) ||
      payload.backups.length>BACKUP_LIMIT) {
    throw new Error('本地备份数据结构异常，禁止覆盖。');
  }
  const ids=new Set();
  return payload.backups.map((backup,i)=>{
    const item=validateBackup(backup,i);
    if(ids.has(item.id))throw new Error('本地备份数据结构异常，禁止覆盖。');
    ids.add(item.id);
    return item;
  }).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}

function readLegacy(storage){
  let raw=null;
  try{raw=storage?.getItem?.(BACKUP_KEY) ?? null;}
  catch{return null;}
  return raw===null?null:parseLegacyPayload(raw);
}

function makeSnapshot(entries,reason,label){
  return {
    id:makeId(),
    createdAt:new Date().toISOString(),
    reason,
    label,
    entries:validateDataset(makeDataset(entries))
  };
}

function createLocalStorageBackend(storage){
  function list(){
    const raw=storage.getItem(BACKUP_KEY);
    if(raw===null)return [];
    return parseLegacyPayload(raw);
  }
  function write(backups){
    if(backups.length>BACKUP_LIMIT)throw new Error('备份数量超出上限。');
    storage.setItem(BACKUP_KEY,JSON.stringify({schemaVersion:1,backups}));
  }
  return {
    mode:'localStorage',
    async list(){return list();},
    async create(entries,reason='manual',label='手动备份'){
      const snapshot=makeSnapshot(entries,reason,label);
      const backups=list();
      const previous=backups[0];
      if(previous&&JSON.stringify(previous.entries)===JSON.stringify(snapshot.entries)){
        return previous;
      }
      write([snapshot,...backups].slice(0,BACKUP_LIMIT));
      return snapshot;
    },
    async get(id){return list().find(b=>b.id===id)??null;},
    async remove(id){
      const current=list();
      const rest=current.filter(b=>b.id!==id);
      if(rest.length===current.length)return false;
      write(rest);
      return true;
    },
    usage(){return {bytes:0,count:0};}
  };
}

function requestResult(request){
  return new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('备份数据库请求失败。'));
  });
}

function transactionDone(transaction){
  return new Promise((resolve,reject)=>{
    transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error||new Error('备份数据库写入失败。'));
    transaction.onabort=()=>reject(transaction.error||new Error('备份数据库事务已中止。'));
  });
}

async function runTransaction(db,mode,work){
  const transaction=db.transaction(BACKUP_STORE,mode);
  const done=transactionDone(transaction);
  done.catch(()=>{});
  try{
    const result=await work(transaction.objectStore(BACKUP_STORE));
    await done;
    return result;
  }catch(error){
    try{transaction.abort();}catch{}
    throw error;
  }
}

function openDatabase(factory,name){
  return new Promise((resolve,reject)=>{
    let request;
    try{request=factory.open(name,1);}
    catch(error){reject(error);return;}
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains(BACKUP_STORE)){
        db.createObjectStore(BACKUP_STORE,{keyPath:'id'});
      }
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('无法打开备份数据库。'));
    request.onblocked=()=>reject(new Error('备份数据库被占用。'));
  });
}

function readRows(rows){
  if(!Array.isArray(rows)||rows.length>BACKUP_LIMIT){
    throw new Error('本地备份数据结构异常，禁止覆盖。');
  }
  const ids=new Set();
  return rows.map((raw,index)=>{
    const snapshot=validateBackup(raw,index);
    if(ids.has(snapshot.id))throw new Error('本地备份数据结构异常，禁止覆盖。');
    ids.add(snapshot.id);
    return {snapshot,seq:Number.isFinite(raw.seq)?raw.seq:0,raw};
  }).sort((a,b)=>b.seq-a.seq||b.snapshot.createdAt.localeCompare(a.snapshot.createdAt));
}

function measure(backups){
  return {bytes:2*JSON.stringify({schemaVersion:1,backups}).length,count:backups.length};
}

function createIndexedDbBackend(db){
  let lastUsage={bytes:0,count:0};
  async function list(){
    const rows=await runTransaction(db,'readonly',async store=>readRows(await requestResult(store.getAll())));
    const backups=rows.map(row=>row.snapshot);
    lastUsage=measure(backups);
    return backups;
  }
  async function replace(backups){
    if(backups.length>BACKUP_LIMIT)throw new Error('备份数量超出上限。');
    const validated=backups.map((item,index)=>validateBackup(item,index));
    await runTransaction(db,'readwrite',async store=>{
      await requestResult(store.clear());
      for(let index=0;index<validated.length;index++){
        const snapshot=validated[index];
        await requestResult(store.put({...snapshot,seq:validated.length-index}));
      }
    });
    return list();
  }
  return {
    mode:'indexedDB',
    list,
    replace,
    async create(entries,reason='manual',label='手动备份'){
      const snapshot=makeSnapshot(entries,reason,label);
      const result=await runTransaction(db,'readwrite',async store=>{
        const rows=readRows(await requestResult(store.getAll()));
        const previous=rows[0]?.snapshot;
        if(previous&&JSON.stringify(previous.entries)===JSON.stringify(snapshot.entries)){
          return previous;
        }
        const seq=(rows[0]?.seq??0)+1;
        await requestResult(store.put({...snapshot,seq}));
        for(const extra of rows.slice(BACKUP_LIMIT-1)){
          await requestResult(store.delete(extra.snapshot.id));
        }
        return snapshot;
      });
      await list();
      return result;
    },
    async get(id){
      const rows=await runTransaction(db,'readonly',async store=>{
        const row=await requestResult(store.get(id));
        return row===undefined?null:validateBackup(row,0);
      });
      return rows;
    },
    async remove(id){
      const removed=await runTransaction(db,'readwrite',async store=>{
        const rows=readRows(await requestResult(store.getAll()));
        if(!rows.some(row=>row.snapshot.id===id))return false;
        await requestResult(store.delete(id));
        return true;
      });
      if(removed)await list();
      return removed;
    },
    usage(){return lastUsage;}
  };
}

async function migrateLegacy(storage,backend){
  const legacy=readLegacy(storage);
  if(!legacy)return;
  const existing=await backend.list();
  const known=new Map(existing.map(backup=>[backup.id,backup]));
  const merged=[...existing];
  for(const backup of legacy){
    if(!known.has(backup.id))merged.push(backup);
  }
  merged.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const kept=merged.slice(0,BACKUP_LIMIT);
  const ids=kept.map(backup=>backup.id).join('\n');
  if(!existing.length||kept.some(backup=>!known.has(backup.id))||
     ids!==existing.map(backup=>backup.id).join('\n')){
    await backend.replace(kept);
  }
  const stored=await backend.list();
  if(stored.length!==kept.length||kept.some(backup=>!stored.some(item=>item.id===backup.id))){
    throw new Error('备份迁移校验失败，已保留原记录。');
  }
  try{if(typeof storage?.removeItem==='function')storage.removeItem(BACKUP_KEY);}catch{}
}

export class BackupRepository {
  constructor(storage=globalThis.localStorage,options={}){
    this.storage=storage;
    this.options=options;
    this.backend=null;
    this.pending=null;
  }
  #indexedDB(){
    if(Object.prototype.hasOwnProperty.call(this.options,'indexedDB')){
      return this.options.indexedDB??null;
    }
    try{return globalThis.indexedDB??null;}
    catch{return null;}
  }
  async ready(){
    if(this.backend)return this.backend;
    this.pending??=this.#open().catch(error=>{
      this.pending=null;
      throw error;
    });
    return this.pending;
  }
  async #open(){
    const indexedDB=this.#indexedDB();
    if(indexedDB){
      let db=null;
      try{db=await openDatabase(indexedDB,BACKUP_DB_NAME);}
      catch{db=null;}
      if(db){
        const backend=createIndexedDbBackend(db);
        await migrateLegacy(this.storage,backend);
        this.backend=backend;
        return backend;
      }
    }
    this.backend=createLocalStorageBackend(this.storage);
    return this.backend;
  }
  async list(){return (await this.ready()).list();}
  async create(entries,reason='manual',label='手动备份'){
    return (await this.ready()).create(entries,reason,label);
  }
  async get(id){return (await this.ready()).get(id);}
  async remove(id){return (await this.ready()).remove(id);}
  usage(){return this.backend?.usage()||{bytes:0,count:0};}
  get mode(){return this.backend?.mode||'pending';}
}
