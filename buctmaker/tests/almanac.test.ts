import {describe,it,expect} from 'vitest';
import {weatherDeck,period,skies,calm,seasons,phases} from '../src/game/almanac';
describe('one-minute sky',()=>{
 for(const seed of [0,.1,.49,.6,.9,.999999]){
  it('handles repeated random samples '+seed,()=>{
   const next=weatherDeck(()=>seed),frames=Array.from({length:84},()=>next());
   for(const [i,f] of frames.entries()){
    expect(f.kind).not.toEqual(frames[i-1]?.kind);
    expect(f.season).toEqual(seasons[i%seasons.length]);
    expect(f.phase).toEqual(phases[i%phases.length]);
    if(f.kind==='snow')expect(f.season).toEqual('winter');
    if(f.season==='winter')expect(f.kind).not.toEqual('rain');
    if(i%8===7)expect(frames.slice(i-7,i+1).some(v=>v.kind==='snow')).toBe(true)
   }
  })
 }
 it('has different weather runs and holds every state for one minute',()=>{
  let x=17;const next=weatherDeck(()=>{x=(x*48271)%2147483647;return x/2147483647});
  const samples=Array.from({length:300},()=>next().kind);
  expect([...new Set(samples)].sort()).toEqual([...skies].sort());expect(period).toBe(60000)
 })
 it('disables the timeline without a flash',()=>expect(calm).toEqual({kind:'off',season:'spring',phase:'morning',night:false}))
})

