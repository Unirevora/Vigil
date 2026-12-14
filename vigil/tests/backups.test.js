import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  BackupRepository,BACKUP_KEY,BACKUP_LIMIT,BACKUP_DB_NAME,BACKUP_STORE
} from '../src/storage/backups.js';

class Store {
  map=new Map();
  failWrites=false;
  get length(){return this.map.size;}
  key(index){return [...this.map.keys()][index]??null;}
  getItem(key){return this.map.has(key)?this.map.get(key):null;}
  setItem(key,value){if(this.failWrites)throw new Error('QuotaExceeded');this.map.set(key,String(value));}
  removeItem(key){this.map.delete(key);}
}
const sample={id:'first',title:'我的手记',content:'内容',date:'2026-11-13',
  createdAt:'2026-11-13T00:00:00.000Z',updatedAt:'2026-11-13T00:00:00.000Z'};
const legacyRepo=storage=>new BackupRepository(storage,{indexedDB:null});

function createFakeIndexedDB({failOpen=false}={}){
  const state={failOpen,failWrites:false};
  const databases=new Map();
  class FakeRequest {
    constructor(){this.onsuccess=null;this.onerror=null;this.result=undefined;this.error=null;}
  }
  function open(name){
    const request=new FakeRequest();
    queueMicrotask(()=>{
      if(state.failOpen){request.error=new Error('IDB unavailable');request.onerror?.();return;}
      let db=databases.get(name);
      if(!db){
        const stores=new Map();
        db={
          stores,
          objectStoreNames:{contains:store=>stores.has(store)},
          createObjectStore(store){stores.set(store,new Map());return {};},
          transaction(storeName,mode='readonly'){
            if(!stores.has(storeName))throw new Error('NotFoundError');
            const tx={oncomplete:null,onerror:null,onabort:null,error:null,aborted:false,active:true,pending:0};
            const complete=()=>{
              if(tx.aborted||tx.pending>0||!tx.active)return;
              const check=()=>{
                if(tx.aborted||tx.pending>0||!tx.active)return;
                tx.active=false;
                queueMicrotask(()=>tx.oncomplete?.());
              };
              queueMicrotask(check);
            };
            const fail=(error,request)=>{
              if(tx.aborted)return;
              tx.aborted=true;tx.active=false;tx.error=error;request.error=error;
              queueMicrotask(()=>{request.onerror?.();tx.onerror?.();tx.onabort?.();});
            };
            const queue=(write,operation)=>{
              const request=new FakeRequest();
              if(!tx.active){request.error=new Error('TransactionInactiveError');queueMicrotask(()=>request.onerror?.());return request;}
              tx.pending++;
              queueMicrotask(()=>{
                if(tx.aborted){tx.pending--;fail(request.error||new Error('Aborted'),request);return;}
                if(write&&state.failWrites){tx.pending--;fail(new Error('QuotaExceededError'),request);return;}
                try{request.result=operation();request.onsuccess?.();}
                catch(error){tx.pending--;fail(error,request);return;}
                tx.pending--;
                complete();
              });
              return request;
            };
            tx.objectStore=()=>{
              const map=stores.get(storeName);
              return {
                getAll:()=>queue(false,()=>[...map.values()].map(record=>structuredClone(record))),
                get:id=>queue(false,()=>map.has(id)?structuredClone(map.get(id)):undefined),
                put:record=>queue(true,()=>{map.set(record.id,structuredClone(record));return record.id;}),
                delete:id=>queue(true,()=>{map.delete(id);return undefined;}),
                clear:()=>queue(true,()=>{map.clear();return undefined;})
              };
            };
            tx.abort=()=>{
              if(tx.aborted||!tx.active)return;
              tx.aborted=true;tx.active=false;tx.error=tx.error||new Error('AbortError');
              queueMicrotask(()=>{tx.onerror?.();tx.onabort?.();});
            };
            return tx;
          }
        };
        databases.set(name,db);
        request.result=db;
        request.onupgradeneeded?.();
        request.onsuccess?.();
      }else{
        request.result=db;
        request.onsuccess?.();
      }
    });
    return request;
  }
  return {indexedDB:{open},state,databases};
}

test('存储层：备份生成、跨实例读取、返回副本内容',async()=>{
  const storage=new Store();
  const repo=legacyRepo(storage);
  const saved=await repo.create([sample],'manual','手动副本');
  const reloaded=await legacyRepo(storage).list();
  assert.equal(reloaded.length,1);
  assert.equal(reloaded[0].id,saved.id);
  assert.equal(reloaded[0].entries[0].content,'内容');
  assert.equal(repo.mode,'localStorage');
});
test('存储层：滚动上限严格为五份，最新保留',async()=>{
  const repo=legacyRepo(new Store());
  for(let i=0;i<8;i++){
    await repo.create([{...sample,content:'第'+i}]);
  }
  const backups=await repo.list();
  assert.equal(backups.length,BACKUP_LIMIT);
  assert.equal(new Set(backups.map(b=>b.id)).size,5);
  assert.equal(backups.some(b=>b.entries[0].content==='第7'),true);
  assert.equal(backups.some(b=>b.entries[0].content==='第0'),false);
});
test('存储层：删除指定副本不触碰别的副本或正式手记',async()=>{
  const repo=legacyRepo(new Store());
  const a=await repo.create([sample]);
  const b=await repo.create([]);
  assert.equal(await repo.remove(a.id),true);
  assert.equal((await repo.list()).length,1);
  assert.equal((await repo.list())[0].id,b.id);
});
test('存储层：不允许将损坏备份静默置零',async()=>{
  const storage=new Store();
  storage.map.set(BACKUP_KEY,'{broken');
  const repo=legacyRepo(storage);
  await assert.rejects(()=>repo.create([sample]),/无法解析/);
  assert.equal(storage.getItem(BACKUP_KEY),'{broken');
});
test('存储层：备份写入失败保留已有历史记录',async()=>{
  const storage=new Store();
  const repo=legacyRepo(storage);
  await repo.create([sample]);
  const old=storage.getItem(BACKUP_KEY);
  storage.failWrites=true;
  await assert.rejects(()=>repo.create([]),/QuotaExceeded/);
  assert.equal(storage.getItem(BACKUP_KEY),old);
});
test('存储层：备份条目结构校验失败时不写入',async()=>{
  const storage=new Store();
  const repo=legacyRepo(storage);
  await assert.rejects(()=>repo.create([{...sample,date:'2026-02-30'}]),/字段无效/);
  assert.equal(storage.getItem(BACKUP_KEY),null);
});

{
  const entry={id:'one',date:'2026-11-15',title:'私密札记',content:'# 今晚',createdAt:'2026-11-15T00:00:00.000Z',updatedAt:'2026-11-15T00:00:00.000Z'};
  const legacyPayload=backups=>JSON.stringify({schemaVersion:1,backups});
  const legacyBackup=overrides=>({
    id:'past',reason:'manual',label:'旧备份',createdAt:'2026-11-15T00:00:00.000Z',entries:[entry],
    ...overrides
  });

  test('存储层：连续相同内容只保留一份快照，不重写安全备份',async()=>{
    const db=new Store(),repo=legacyRepo(db);
    const a=await repo.create([entry]);
    const raw=db.getItem(BACKUP_KEY);
    const b=await repo.create([entry]);
    assert.equal(a.id,b.id);
    assert.equal((await repo.list()).length,1);
    assert.equal(db.getItem(BACKUP_KEY),raw);
    await repo.create([{...entry,content:'# 改动'}]);
    assert.equal((await repo.list()).length,2);
    assert.equal((await repo.get(a.id)).entries[0].content,'# 今晚');
  });

  test('存储层：旧备份持久化格式和读取行为不变',async()=>{
    const db=new Store(),repo=legacyRepo(db);
    db.setItem(BACKUP_KEY,legacyPayload([legacyBackup()]));
    assert.equal((await repo.list())[0].entries[0].title,'私密札记');
    const copy=await repo.create([entry]);
    assert.equal(copy.id,'past');
  });

  test('索引库：读写、去重、删除与跨实例读取',async()=>{
    const {indexedDB}=createFakeIndexedDB();
    const storage=new Store();
    const repo=new BackupRepository(storage,{indexedDB});
    const first=await repo.create([entry],'manual','手动副本');
    assert.equal(repo.mode,'indexedDB');
    assert.equal(storage.getItem(BACKUP_KEY),null);
    const duplicate=await repo.create([entry]);
    assert.equal(duplicate.id,first.id);
    const second=await repo.create([{...entry,content:'# 改动'}]);
    assert.notEqual(second.id,first.id);
    const reloaded=new BackupRepository(storage,{indexedDB});
    const list=await reloaded.list();
    assert.equal(list.length,2);
    assert.equal(list[0].id,second.id);
    assert.equal((await reloaded.get(first.id)).entries[0].content,'# 今晚');
    assert.equal(await reloaded.remove(first.id),true);
    assert.equal(await reloaded.remove('missing'),false);
    assert.equal((await reloaded.list()).length,1);
    assert.ok(reloaded.usage().bytes>0);
    assert.equal(reloaded.usage().count,1);
  });

  test('索引库：滚动保留最近五份并清理旧记录',async()=>{
    const {indexedDB,databases}=createFakeIndexedDB();
    const repo=new BackupRepository(new Store(),{indexedDB});
    for(let i=0;i<8;i++)await repo.create([{...entry,content:'第'+i}]);
    const backups=await repo.list();
    assert.equal(backups.length,BACKUP_LIMIT);
    assert.equal(backups[0].entries[0].content,'第7');
    assert.equal(backups.some(b=>b.entries[0].content==='第0'),false);
    assert.equal(databases.get(BACKUP_DB_NAME).stores.get(BACKUP_STORE).size,BACKUP_LIMIT);
  });

  test('索引库：旧 localStorage 备份迁移后移除旧键，内容与顺序保持',async()=>{
    const {indexedDB}=createFakeIndexedDB();
    const storage=new Store();
    const older=legacyBackup({id:'older',createdAt:'2026-11-14T00:00:00.000Z',entries:[{...entry,content:'# 旧'}]});
    const newer=legacyBackup({id:'newer',createdAt:'2026-11-16T00:00:00.000Z'});
    storage.setItem(BACKUP_KEY,legacyPayload([newer,older]));
    const repo=new BackupRepository(storage,{indexedDB});
    const list=await repo.list();
    assert.deepEqual(list.map(b=>b.id),['newer','older']);
    assert.equal(list[1].entries[0].content,'# 旧');
    assert.equal(storage.getItem(BACKUP_KEY),null);
    const again=await new BackupRepository(storage,{indexedDB}).list();
    assert.deepEqual(again.map(b=>b.id),['newer','older']);
  });

  test('索引库：损坏的旧备份阻止迁移且不改写旧键或索引库',async()=>{
    const {indexedDB,databases}=createFakeIndexedDB();
    const storage=new Store();
    const broken=legacyPayload([legacyBackup(),legacyBackup()]);
    storage.setItem(BACKUP_KEY,broken);
    const repo=new BackupRepository(storage,{indexedDB});
    await assert.rejects(()=>repo.list(),/数据结构异常/);
    assert.equal(storage.getItem(BACKUP_KEY),broken);
    assert.equal(databases.has(BACKUP_DB_NAME),true);
    assert.equal(databases.get(BACKUP_DB_NAME).stores.get(BACKUP_STORE).size,0);
  });

  test('索引库：写入失败保留原有备份，不产生半份记录',async()=>{
    const fake=createFakeIndexedDB();
    const repo=new BackupRepository(new Store(),{indexedDB:fake.indexedDB});
    const saved=await repo.create([entry]);
    fake.state.failWrites=true;
    await assert.rejects(()=>repo.create([{...entry,content:'# 新'}]),/QuotaExceeded/);
    const list=await new BackupRepository(new Store(),{indexedDB:fake.indexedDB}).list();
    assert.equal(list.length,1);
    assert.equal(list[0].id,saved.id);
    assert.equal(list[0].entries[0].content,'# 今晚');
  });

  test('索引库：旧备份文件损坏时即使索引库可用也拒绝覆盖',async()=>{
    const {indexedDB}=createFakeIndexedDB();
    const storage=new Store();
    storage.setItem(BACKUP_KEY,'{broken');
    const repo=new BackupRepository(storage,{indexedDB});
    await assert.rejects(()=>repo.list(),/无法解析/);
    assert.equal(storage.getItem(BACKUP_KEY),'{broken');
  });

  test('存储层：IndexedDB 不可用时回退 localStorage，原行为不变',async()=>{
    const {indexedDB}=createFakeIndexedDB({failOpen:true});
    const storage=new Store();
    const repo=new BackupRepository(storage,{indexedDB});
    await repo.create([entry]);
    assert.equal(repo.mode,'localStorage');
    assert.ok(storage.getItem(BACKUP_KEY).includes(entry.id));
    assert.deepEqual(repo.usage(),{bytes:0,count:0});
    assert.equal((await repo.list()).length,1);
  });
}

{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  test('数据控制器与主程序等待异步备份完成，再执行破坏性写入',()=>{
    const data=read('src/ui/data-controller.js');
    const main=read('src/main.js');
    assert.match(data,/async function makeBackup\(/);
    assert.match(data,/await backups\.create\(entries,reason,label\);await refreshBackups\(\)/);
    for(const operation of [
      "if(!await makeBackup(state.entries,'before-delete',`删除「${entry.title}」前`))return;",
      "if(state.entries.length&&!await makeBackup(state.entries,'before-import','导入前备份'))return;",
      "if(!await makeBackup(state.entries,'before-delete','清除示例前'))return;",
      "if(!await makeBackup(state.entries,'before-restore','恢复前备份'))return;",
      "if(!await makeBackup(state.entries,'before-task','修改任务前快照'))return;"
    ])assert.ok(data.includes(operation),operation);
    assert.match(main,/async function refreshBackups\(\)/);
    assert.match(main,/refreshDrafts\(\);await refreshBackups\(\);/);
    assert.match(main,/const ok=await dataController\.makeBackup\(state\.entries,'autosave','保存手记'\);/);
    assert.match(main,/state\.storageUsage=storageFootprint\(storage,'vigil-',state\.backupUsage\)/);
  });
}
