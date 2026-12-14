import {readSave,type CitySave} from './storage';
// Read at most the prior game's current record. Never create/upgrade or write the old database.
export async function previousGame():Promise<CitySave|undefined>{
 const read=(input:string|null)=>readSave({getItem:()=>input,setItem:()=>{}},['buct'],'zh-CN').cities.buct;
 try{
  if(typeof indexedDB.databases==='function'&&(await indexedDB.databases()).some(d=>d.name==='buctmaker-siji')){
   const saved=await new Promise<CitySave|undefined>(resolve=>{
    const req=indexedDB.open('buctmaker-siji');
    const timeout=setTimeout(()=>resolve(undefined),1300);
    const done=(v?:CitySave)=>{clearTimeout(timeout);resolve(v)};
    req.onupgradeneeded=()=>req.transaction?.abort();
    req.onerror=req.onblocked=()=>done();
    req.onsuccess=()=>{const db=req.result;
     try{const q=db.transaction('progress','readonly').objectStore('progress').get('current');
      q.onerror=()=>done();q.onsuccess=()=>done(read(JSON.stringify(q.result)));}catch{done()}finally{db.close()}
    }
   });
   if(saved)return saved
  }
 }catch{/* private mode */}
 try{return read(localStorage.getItem('buctmaker-siji:v1'))}catch{return undefined}
}
