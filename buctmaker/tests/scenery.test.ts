import {describe,expect,it} from 'vitest';
import {roadPoint,streamX} from '../src/scene/scenery';
describe('physical scenery paths',()=>{
 it('follows the defined road, including the rounded turns',()=>{
  let min=Infinity,max=0;
  for(let j=0;j<1600;j++){
   const p=roadPoint(j/40),k=Math.max(Math.abs(p.x),Math.abs(p.z));
   min=Math.min(min,k);max=Math.max(max,k);
  }
  expect(min).toBeGreaterThan(2.06);
  expect(max).toBeLessThan(2.22);
 });
 it('takes a steady small step even at the seam and through each bend',()=>{
  for(let j=-80;j<1600;j++){
   const t=j/40,a=roadPoint(t),b=roadPoint(t+.025),d=Math.hypot(a.x-b.x,a.z-b.z);
   expect(d).toBeGreaterThan(.024);
   expect(d).toBeLessThanOrEqual(.0250001);
  }
 });
 it('never lets the river center out past the map',()=>{
  for(let j=-252;j<=252;j++)expect(streamX(j/100)).toBeGreaterThan(2.3),expect(streamX(j/100)).toBeLessThan(2.47);
 });
});
