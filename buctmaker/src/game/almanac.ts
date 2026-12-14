import type {Season} from '../scene/mesh';
import type {Weather} from './weather';
type Sky=Exclude<Weather,'off'>;
export const seasons:Season[]=['spring','summer','autumn','winter'];
export const seasonNames={spring:'春',summer:'夏',autumn:'秋',winter:'冬'};
export const phaseNames={morning:'清晨',noon:'正午',afternoon:'午后',sunset:'日落',twilight:'暮色',night:'夜晚',dawn:'黎明'};
export const phases=['morning','noon','afternoon','sunset','twilight','night','dawn'] as const;
export type Phase=typeof phases[number];
export type Frame={kind:Weather,season:Season,phase:Phase,night:boolean};
export const calm:Frame={kind:'off',season:'spring',phase:'morning',night:false};
export const period=60_000;
export const skies:Sky[]=['clear','cloudy','fog','rain','snow'];
// One minute per state. Keep a real season/solar sequence, shuffling plausible weather without repeats.
export function weatherDeck(random:()=>number=Math.random){
 let i=0,previous:Sky|undefined,missedSnow=false,bag:Sky[]=[];
 return ():Frame=>{
  const phase=phases[i%phases.length],season=seasons[i++%4],winter=season==='winter';
  let kind:Sky;
  if(winter&&(missedSnow||random()<.72)){kind='snow';missedSnow=false}
  else{
   if(winter)missedSnow=true;
   const viable=(w:Sky)=>w!==previous&&(!winter||w!=='rain');
   if(!bag.some(viable))bag=skies.filter(w=>w!=='snow');
   const pool=bag.filter(viable);kind=pool[Math.min(pool.length-1,Math.floor(random()*pool.length))];
   bag.splice(bag.indexOf(kind),1)
  }
  previous=kind;
  return {kind,season,phase,night:phase==='twilight'||phase==='night'}
 }
}

