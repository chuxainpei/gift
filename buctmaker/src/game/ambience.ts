import {useLayoutEffect,useRef,useState} from 'react';
import type {Frame} from './almanac';

// Original soft wind bed. A looping white-noise source feeds two bands plus slow, slight gusts.
// No audio files, microphone or network. The browser decides whether the foreground bed may autoplay.
export function timbre(s:Frame){
 const {kind,night,season}=s;
 const leaves={spring:1450,summer:2000,autumn:1080,winter:530}[season];
 const wet={rain:2100,snow:-240,clear:240,fog:-410,cloudy:0,off:-460}[kind];
 const level={rain:.144,snow:.090,clear:.117,fog:.109,cloudy:.128,off:.09}[kind];
 return {cutoff:Math.max(270,leaves+wet)*(night?.77:1),level:level*(night?.76:1),wind:{spring:370,summer:415,autumn:261,winter:157}[season],air:kind==='rain'?.046:kind==='snow'?.009:.023}
}
function wind(ctx:AudioContext,bus:GainNode){
 const source=ctx.createBufferSource(),master=ctx.createGain(),lp=ctx.createBiquadFilter(),bp=ctx.createBiquadFilter(),body=ctx.createGain(),air=ctx.createGain();
 const noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*4.17),ctx.sampleRate),data=noise.getChannelData(0);
 let x=52711;
 for(let i=0;i<data.length;i++){x^=x<<13;x^=x>>>17;x^=x<<5;data[i]=x/2147483648}
 source.buffer=noise;source.loop=true;
 lp.type='lowpass';lp.Q.value=-1.7;bp.type='bandpass';bp.Q.value=.65;
 master.gain.value=body.gain.value=air.gain.value=0;
 source.connect(lp).connect(body).connect(master);source.connect(bp).connect(air).connect(master);
 const gust=ctx.createOscillator(),mod=ctx.createGain();gust.frequency.value=.0821;mod.gain.value=.085;
 const breathe=ctx.createGain();breathe.gain.value=.915;gust.connect(mod).connect(breathe.gain);master.connect(breathe).connect(bus);
 source.start();gust.start();
 function to(p:AudioParam,v:number,t:number){p.cancelScheduledValues(ctx.currentTime);p.setTargetAtTime(v,ctx.currentTime,t)}
 return{
  update(s:Frame,on:boolean,first=false){
   const f=timbre(s),fade=first?.12:2.7;
   to(lp.frequency,f.cutoff,fade);to(bp.frequency,f.wind,fade);to(body.gain,f.level,fade);to(air.gain,f.air,fade);
   to(master.gain,on?1:0,on?.15:.036)
  },
  gust(){const t=ctx.currentTime;master.gain.cancelScheduledValues(t);master.gain.setTargetAtTime(1.55,t,.17);master.gain.setTargetAtTime(1,t+.48,.42)},
  stop(){source.stop();gust.stop();breathe.disconnect();source.disconnect();gust.disconnect()}
 }
}

// A two-note opening cue and short wooden, pentatonic merge tones. One shared
// output remains connected; the wind and cue each respect a separate preference.
function ring(a:AudioContext,bus:GainNode,hz:number,delay:number,volume:number,tail:number){
 const t=a.currentTime+delay,osc=a.createOscillator(),gain=a.createGain();
 osc.type='sine';osc.frequency.setValueAtTime(hz*1.013,t);osc.frequency.exponentialRampToValueAtTime(hz,t+.029);
 gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(volume,t+.011);gain.gain.exponentialRampToValueAtTime(.00001,t+tail);
 osc.connect(gain).connect(bus);osc.start(t);osc.stop(t+tail+.02);
}

type AudioGraph={
 a:AudioContext;bus:GainNode;fx:GainNode;bed?:ReturnType<typeof wind>;
 watch?:number;pending?:{value:number;stamp:number}
};
function notes(g:AudioGraph,value:number){
 const {a,fx}=g;
 if(value<0){ring(a,fx,392,0,.087,.44);ring(a,fx,587.33,.108,.067,.64);return}
 if(!value){ring(a,fx,196,0,.033,.16);return}
 const f=[293.66,329.63,392,440,523.25][(Math.log2(value)-1)%5];
 ring(a,fx,f,0,.074,.42);ring(a,fx,f*1.5,.058,.042,.48)
}
function release(g:AudioGraph){
 clearTimeout(g.watch);g.a.onstatechange=null;g.pending=undefined;
 try{g.bed?.stop();g.bus.disconnect();void g.a.close()?.catch(()=>{})}catch{/* already closed */}
}
export function useCampusSound(sky:Frame,windOn:boolean,cuesOn:boolean,started:boolean){
 const graph=useRef<AudioGraph|null>(null),opts=useRef({sky,windOn,cuesOn,started});
 const [blocked,flag]=useState(false),away=useRef(false),lastRetry=useRef(-1e6);
 opts.current={sky,windOn,cuesOn,started};
 const active=()=>!document.hidden&&!away.current;
 const wanted=()=>active()&&(opts.current.windOn||opts.current.cuesOn);
 function ambient(g:AudioGraph){
  if(!g.bed){g.bed=wind(g.a,g.bus);g.bed.update(opts.current.sky,true,true)}
 }
 function check(g:AudioGraph){
  if(g!==graph.current||!wanted())return;
  if(g.a.state==='running'){
   clearTimeout(g.watch);g.watch=undefined;flag(false);
   if(opts.current.windOn)ambient(g);
   const pending=g.pending;g.pending=undefined;
   if(pending&&opts.current.cuesOn&&performance.now()-pending.stamp<750)notes(g,pending.value);
  }else if(!g.watch){
   // iOS may enter "interrupted"; a blocked resume() can remain pending indefinitely.
   g.watch=window.setTimeout(()=>{g.watch=undefined;
    if(g===graph.current&&wanted()&&g.a.state!=='running'){g.pending=undefined;flag(true)}
   },700)
  }
 }
 function play(g:AudioGraph,value:number){
  if(g.a.state==='running')notes(g,value);
  else g.pending={value,stamp:performance.now()} // never replay a backlog of moves after a phone call
 }
 // Every gesture gets a synchronous fresh resume(), even if autoplay has a pending promise.
 function unlock(cue=false,bed=opts.current.windOn,tones=opts.current.cuesOn){
  if(!active()||(!bed&&!tones))return true;
  try{
   let g=graph.current;
   if(!g||g.a.state==='closed'){
    const Audio=window.AudioContext||(window as any).webkitAudioContext;
    const a:AudioContext=new Audio(),bus=a.createGain(),fx=a.createGain();
    fx.connect(bus);bus.connect(a.destination);g=graph.current={a,bus,fx};
    const ref=g;a.onstatechange=()=>check(ref)
   }
   const current=g;
   if(g.a.state!=='running'){
    const done=()=>check(current);
    g.a.resume()?.then(done,done)
   }
   if(bed&&g.a.state==='running')ambient(g);
   if(cue&&tones){g.fx.gain.value=1;play(g,-1)}
   check(g);return true
  }catch{flag(true);return false}
 }
 useLayoutEffect(()=>{
  const g=graph.current;
  if(g){
   g.fx.gain.value=cuesOn?1:0;
   if(!cuesOn)g.pending=undefined;
   g.bed?.update(sky,windOn)
  }
  if(!windOn&&!cuesOn){
   flag(false);if(g){clearTimeout(g.watch);g.watch=undefined}
  }
  if(windOn&&(!g||!g.bed))unlock(false);
  if(!windOn&&g){
   const id=setTimeout(()=>{
    if(graph.current!==g||opts.current.windOn)return;
    g.bed?.stop();g.bed=undefined;
    if(!opts.current.cuesOn){graph.current=null;release(g)}
   },260);
   return()=>clearTimeout(id)
  }
 },[sky,windOn,cuesOn]);
 useLayoutEffect(()=>{
  const wake=(e:Event)=>{
   if(!e.isTrusted||!wanted())return;
   const target=e.target instanceof Element?e.target:null;
   // Start and manual retry have their own click handlers. Other touches can unlock a resumed tab.
   if(target?.closest('#start-game,#audio-retry'))return;
   if(!opts.current.started&&e.type!=='keydown'&&!target?.closest('#campus'))return;
   if(graph.current?.a.state!=='running')unlock()
  };
  const leave=()=>{
   away.current=true;const g=graph.current;if(!g)return;
   g.pending=undefined;clearTimeout(g.watch);g.watch=undefined;
   if(g.a.state==='running')void g.a.suspend()?.then(()=>{if(wanted()&&g===graph.current)unlock()},()=>{})
  };
  const front=()=>{
   if(document.hidden)return;away.current=false;
   if(wanted()&&(opts.current.windOn||graph.current))unlock()
  };
  const visibility=()=>document.hidden?leave():front();
  const events=['pointerdown','touchstart','pointerup','touchend','keydown','click'];
  const session=(navigator as Navigator&{audioSession?:EventTarget}).audioSession;
  for(const n of events)window.addEventListener(n,wake,{capture:true,passive:true});
  window.addEventListener('pageshow',front);window.addEventListener('focus',front);
  window.addEventListener('pagehide',leave);document.addEventListener('visibilitychange',visibility);
  session?.addEventListener('statechange',front);
  return()=>{
   for(const n of events)window.removeEventListener(n,wake,true);
   window.removeEventListener('pageshow',front);window.removeEventListener('focus',front);
   window.removeEventListener('pagehide',leave);document.removeEventListener('visibilitychange',visibility);
   session?.removeEventListener('statechange',front);
   const g=graph.current;graph.current=null;if(g)release(g)
  }
 },[]);
 return {unlock,blocked:blocked&&(cuesOn||windOn),
  retry(){
   const g=graph.current,now=performance.now();
   if(g?.a.state==='running'&&now-lastRetry.current<620)return true;
   lastRetry.current=now;
   if(g&&g.a.state!=='running'){graph.current=null;release(g)}
   return unlock(true)
  },
  gust(){if(opts.current.windOn){unlock(false);graph.current?.bed?.gust()}},
  move(merged:number){
   if(!opts.current.cuesOn||!active())return;
   if(!graph.current||graph.current.a.state==='closed')unlock();
   if(graph.current)play(graph.current,merged)
  }}
}

