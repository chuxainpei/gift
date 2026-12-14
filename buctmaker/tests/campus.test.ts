import {it,expect} from 'vitest';
import {buct} from '../src/cities/buct';
import {validatePacks} from '../src/cities/validate';
import {models,decode} from '../src/scene/mesh';
import {SAVE_KEY} from '../src/game/storage';
import {DB_NAME} from '../src/game/repository';
import {galleryLayout} from '../src/Board';

it('features the 11 sourced landmarks with newly authored model geometry and no duplicates',()=>{
 expect(()=>validatePacks([buct],Object.keys(models))).not.toThrow();
 expect([...galleryLayout].filter(Boolean).sort((a,b)=>a-b)).toEqual(buct.buildings.map(x=>x.value));
 let refs=0,shared=0;
 for(const item of buct.buildings){
  const v=decode(item.value),[n,t]=models[item.model];expect(n).toBeGreaterThan(500);
  expect(v.positions.length).toBe(3*n);expect(v.positions.every(Number.isFinite)).toBe(true);
  expect(v.triangles.length).toBe(3*t);expect(v.ink.length).toBe(t);
  expect(v.triangles.every(k=>k>=0&&k<n)).toBe(true);
  refs+=t*3;shared+=n
 }
 expect(shared).toBeLessThan(refs*.4);
 expect(new Set(buct.buildings.map(m=>m.name['zh-CN'])).size).toBe(11)
});
it('uses independent local storage and database from both D and unadapted game',()=>{
 expect([SAVE_KEY,DB_NAME]).toEqual(['buctmaker-siji2:v1','buctmaker-siji2']);
 expect(['citymaker','buctmaker-d']).not.toContain(DB_NAME);
 expect(['citymaker:v1','buctmaker-d:v1']).not.toContain(SAVE_KEY)
})


it('orders every merge tier by building size without breaking the model lookup',()=>{
 const expected=['track','main-teaching','yifu-library','zizhu-dining','activities','gym',
  'teaching-two','teaching-one','technology','advanced-innovation','changping-library'];
 expect(buct.buildings.map(({model,value})=>[model,value])).toEqual(
  expected.map((model,i)=>['buct-'+model,2**(i+1)]));
 expect(decode(128)).toBe(decode(buct.buildings.find(b=>b.model==='buct-teaching-two')!.value));
});
