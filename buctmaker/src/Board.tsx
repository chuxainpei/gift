import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import type {GameController} from './game/useGame';
import type {Mood} from './scene/mesh';
import {house,preheat} from './scene/mesh';
import {drawTable,makeTable,initial,cameraTilt,type Target} from './scene/walk';
import {swipeDirection} from './game/boardRotation';
import {ChevronLeft,ChevronRight,RotateCcw} from 'lucide-react';
import {modelAt,tierOf} from './cities/buct';
import {paintScenery,type SceneryView} from './scene/scenery';
import type {WeatherContact} from './scene/weatherEffects';
import {isTall,buildingScale,displayHeights} from './scene/modelTuning';
export const galleryLayout=[
 'technology','teaching-one','advanced-innovation',null,
 'yifu-library',null,'teaching-two','gym',
 'zizhu-dining','changping-library',null,'main-teaching',
 null,'track','activities',null,
].map(model=>model?tierOf(model):0);
function surface(c:HTMLCanvasElement,dpr=Math.min(2.6,Math.max(1.35,devicePixelRatio)),r=c.getBoundingClientRect()){
 const w=r.width,h=r.height;if(w<12||h<12)return null;
 const a=Math.round(w*dpr),b=Math.round(h*dpr);if(c.width!==a||c.height!==b){c.width=a;c.height=b}
 const g=c.getContext('2d')!;g.setTransform(a/w,0,0,b/h,0,0);
 return {g,w,h}
}
export function Board({game,mood,guide,focus,zoom,onZoom,onScale,select,onPaint,playable,contact}:{playable:boolean;contact:RefObject<WeatherContact>;onPaint:()=>void;game:GameController;mood:Mood;guide:boolean;focus?:number;zoom:number;onZoom:(n:number)=>void;onScale:(n:number)=>void;select:(v:number)=>void}){
 const motion=useRef<HTMLCanvasElement>(null),view=useRef<SceneryView|undefined>(undefined),ref=useRef<HTMLCanvasElement>(null),marks=useRef<Target[]>([]),start=useRef<{x:number;y:number;id:number;view:number;playable:boolean}|null>(null);
 type Point={x:number;y:number};
 type Pinch={distance:number;center:Point;scale:number;pan:Point};
 const contacts=useRef(new Map<number,Point>()),pinch=useRef<Pinch|null>(null),block=useRef(false);
 const [pan,setPan]=useState<Point>({x:0,y:0}),panning=useRef<Point>({x:0,y:0}),scale=useRef(zoom);
 const pending=useRef(0);
 function measure(){
  const [a,b]=Array.from(contacts.current.values());
  const r=ref.current!.getBoundingClientRect();
  return {distance:Math.max(4,Math.hypot(a.x-b.x,a.y-b.y)),center:{x:(a.x+b.x-r.width)/2-r.left,y:(a.y+b.y-r.height)/2-r.top}}
 }
 function beginPinch(){
  start.current=null;block.current=true;
  if(contacts.current.size===2)pinch.current={...measure(),scale:scale.current,pan:panning.current}
 }
 function renderPinch(){
  pending.current=0;onScale(scale.current);setPan(panning.current)
 }
 function updatePinch(){
  const p=pinch.current,c=ref.current;if(!p||!c||contacts.current.size!==2)return;
  const m=measure(),next=Math.max(.65,Math.min(1.85,Math.round(p.scale*m.distance/p.distance*100)/100));
  const factor=next/p.scale,rx=Math.max(0,next-1)*c.clientWidth/2,ry=Math.max(0,next-1)*Math.min(c.clientHeight,c.clientWidth*.78)/2;
  const bounded=(x:number,limit:number)=>Math.max(-limit,Math.min(limit,x));
  panning.current={x:bounded(m.center.x-(p.center.x-p.pan.x)*factor,rx),y:bounded(m.center.y-(p.center.y-p.pan.y)*factor,ry)};
  scale.current=next;if(!pending.current)pending.current=requestAnimationFrame(renderPinch)
 }
 function forget(id:number){
  const p=contacts.current;if(!p.has(id))return;
  p.delete(id);start.current=null;
  if(pending.current){cancelAnimationFrame(pending.current);renderPinch()}
  if(p.size===2)beginPinch();else if(p.size<2)pinch.current=null;
  if(!p.size)block.current=false
 }
 useEffect(()=>{
  const clear=()=>{contacts.current.clear();pinch.current=null;start.current=null;block.current=false;cancelAnimationFrame(pending.current);pending.current=0};
  window.addEventListener('blur',clear);return()=>{clear();window.removeEventListener('blur',clear)}
 },[]);
 useLayoutEffect(()=>{
  if(!contacts.current.size)scale.current=zoom;
  if(zoom<=1&&(panning.current.x||panning.current.y)){panning.current={x:0,y:0};setPan(panning.current)}
 },[zoom]);
 useEffect(()=>{
  const canvas=motion.current;if(!canvas||game.reduced)return;
  const g=canvas.getContext('2d')!;let raf=0,last=0,elapsed=0;
  const tick=(now:number)=>{
   const v=view.current;
   if(v&&(!last||now-last>=32)){
    elapsed+=last?Math.min(65,now-last)/1000:0;last=now;
    const dpr=Math.min(1.6,devicePixelRatio||1),w=Math.round(v.w*dpr),h=Math.round(v.h*dpr);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    g.setTransform(w/v.w,0,0,h/v.h,0,0);
    paintScenery(g,v,elapsed)
   }
   raf=requestAnimationFrame(tick)
  };
  const change=()=>{cancelAnimationFrame(raf);last=0;if(!document.hidden)raf=requestAnimationFrame(tick)};
  document.addEventListener('visibilitychange',change);change();
  return()=>{cancelAnimationFrame(raf);document.removeEventListener('visibilitychange',change)}
 },[game.reduced]);
 const fading=useRef<HTMLCanvasElement>(null),priorMood=useRef(mood);
 const blend=useRef<{old:Mood;animation:Animation}|null>(null);
 const [label,setLabel]=useState(''),last=useRef(game.events);
 const pos=game.boardRotationStep,events=game.events,board=guide?galleryLayout:game.current.run.board;
 const show=game.showLabels;
 useLayoutEffect(()=>{
  const c=ref.current!,oldCanvas=fading.current!;let frame=0,warming=0;
  const animate=last.current!==events&&events.length&&!game.reduced&&!guide;
  last.current=events;
  const nowMood=priorMood.current;
  const shift=nowMood.night!==mood.night||nowMood.season!==mood.season||nowMood.snow!==mood.snow||nowMood.wet!==mood.wet;
  if(shift){
   blend.current?.animation.cancel();blend.current=null;
   if(!game.reduced&&c.closest('.folio')?.getAttribute('data-climate')!=='off'&&c.width>0&&oldCanvas.animate){
    oldCanvas.width=c.width;oldCanvas.height=c.height;oldCanvas.getContext('2d')!.drawImage(c,0,0);
    const animation=oldCanvas.animate([{opacity:1},{opacity:0}],{duration:12000,easing:'cubic-bezier(.35,0,.35,1)'});
    blend.current={old:nowMood,animation};
    animation.onfinish=()=>{if(blend.current?.animation===animation){blend.current=null;oldCanvas.width=1;oldCanvas.height=1}}
   }
   priorMood.current=mood
  }
  if(game.reduced||c.closest('.folio')?.getAttribute('data-climate')==='off'){blend.current?.animation.cancel();blend.current=null}
  let face=c.dataset.motion||animate?surface(c):null,ghost=blend.current?surface(oldCanvas):null;
  let opening=0;
  const draw=(t=1,hold=false,prepared?:ReturnType<typeof drawTable>)=>{
   if(!face)return;
   const {g,w,h}=face;
   const options={width:w,height:h,offsetX:zoom>1?pan.x:0,offsetY:zoom>1?pan.y:0,board,rotation:pos,labels:show,focus:guide?focus:undefined,guide,zoom,events:guide?[]:events,live:!game.reduced,t};
   if(!prepared&&(!c.dataset.motion||(shift&&!animate))&&t===1){
    // Paint only complete frames; pending first views are discarded on a resize or a new game.
    const work=makeTable(g,{...options,...mood});
    const slice=()=>{
     const limit=performance.now()+5;
     do{const row=work.next();if(row.done){draw(t,hold,row.value);return}}while(performance.now()<limit);
     opening=window.setTimeout(slice,0)
    };
    clearTimeout(opening);opening=window.setTimeout(slice,0);return
   }
   const r=prepared??drawTable(g,{...options,...mood});
   if(ghost&&blend.current&&!hold)drawTable(ghost.g,{...options,...blend.current.old});
   view.current=r.scenery;marks.current=r.marks;contact.current={roofs:r.roofs,ponds:r.ponds,unit:r.unit};
   if(t===1){
    c.dataset.occupied=String(board.filter(Boolean).length);c.dataset.numbers=show?board.filter(Boolean).join(','):'';
    c.dataset.extents=r.span.toFixed(1);c.dataset.roadSpan=r.roadSpan.toFixed(1);c.dataset.labelBoxes=JSON.stringify(r.bounds.map(box=>box.map(q=>Math.round(q*100)/100)));
    const initialPaint=!c.dataset.motion;c.dataset.motion='rest';if(initialPaint)onPaint();
    if(!guide){
     const values=Array.from(new Set(board.filter(Boolean))).sort((a,b)=>b-a);
     const next=values.filter(v=>v<2048&&board.indexOf(v)!==board.lastIndexOf(v)&&!values.includes(v*2)).map(v=>v*2);
     const angle=initial+pos*Math.PI/4,tilt=cameraTilt(w,h);
     c.dataset.tilt=String(tilt);
     const jobs=next.map(v=>()=>preheat(v,buildingScale(v)*r.unit,angle,tilt,mood));
     if(values[0]<1024&&next.includes(values[0]*2))jobs.push(()=>preheat(values[0]*4,40,initial,tilt,mood));
     const warm=()=>{jobs.shift()?.();if(jobs.length)warming=requestAnimationFrame(warm)};
     if(jobs.length)warming=requestAnimationFrame(warm)
    }
   }
  };
  // A ResizeObserver fires once on registration. It must not flash the final position before frame one.
  const observer=new ResizeObserver(([{contentRect:b}])=>{
   if(face&&Math.abs(b.width-face.w)<.1&&Math.abs(b.height-face.h)<.1)return;
   face=surface(c,undefined,b);ghost=blend.current?surface(oldCanvas,undefined,b):null;cancelAnimationFrame(frame);draw()
  });observer.observe(c);
  if(animate){
   const merge=events.some(m=>m.merged),duration=game.moveMode==='slide'?(merge?560:380):(merge?425:250);
   let begin=-1;c.dataset.motion=merge?'merging':'moving';
   const tick=(now:number)=>{if(begin<0)begin=now;const t=Math.min(1,(now-begin)/duration);draw(t);if(t<1)frame=requestAnimationFrame(tick)};
   frame=requestAnimationFrame(tick)
  }else draw(1,shift);
  return ()=>{cancelAnimationFrame(frame);cancelAnimationFrame(warming);clearTimeout(opening);observer.disconnect()}
 },[pos,show,zoom,pan,board,mood.night,mood.season,mood.snow,mood.wet,guide,focus,events,game.reduced,game.moveMode,mood.off]);
 function pick(x:number,y:number){
  const r=ref.current!.getBoundingClientRect();
  let score=1.7,n=0;
  for(const m of marks.current){const a=((x-r.left-m.x)/m.w)**2+((y-r.top-m.y)/m.h)**2;if(a<score){score=a;n=m.value}}
  return n
 }
 return <>{!game.reduced&&<canvas aria-hidden="true" className="scenery-layer" ref={motion}/>}<canvas aria-hidden="true" className="old-map" ref={fading}/><canvas id="campus" ref={ref} tabIndex={0} data-view={pos} data-board={board.join(',')} data-gallery={guide?'true':'false'}
 aria-label={guide?'十一座建筑，点选查看':'单指滑动合成，双指捏合缩放棋盘。'} title={label||undefined}
 onWheel={e=>{if(!e.ctrlKey&&Math.abs(e.deltaY)>1)onZoom(Math.sign(-e.deltaY))}}
 onPointerDown={e=>{
  // Do not let a down-event on an unfinished board become the first move.
  if(e.button!==0||!e.currentTarget.dataset.motion)return;const t=contacts.current;
  t.set(e.pointerId,{x:e.clientX,y:e.clientY});e.currentTarget.setPointerCapture(e.pointerId);
  if(t.size>1)beginPinch();
  else if(!block.current){scale.current=zoom;start.current={x:e.clientX,y:e.clientY,id:e.pointerId,view:pos,playable}}
 }}
 onPointerMove={e=>{
  const t=contacts.current;
  if(t.has(e.pointerId)){
   t.set(e.pointerId,{x:e.clientX,y:e.clientY});if(t.size===2)updatePinch();return
  }
  if(start.current||e.pointerType!=='mouse')return;const v=pick(e.clientX,e.clientY);const name=game.city.buildings.find(k=>k.value===Math.min(2048,v))?.name['zh-CN'];setLabel(name||'');e.currentTarget.style.cursor=name?'pointer':guide?'grab':'move'
 }}
 onLostPointerCapture={e=>forget(e.pointerId)} onPointerCancel={e=>forget(e.pointerId)}
 onPointerUp={e=>{
  const a=start.current,valid=!block.current&&contacts.current.size===1&&contacts.current.has(e.pointerId);
  forget(e.pointerId);if(!valid||!a||a.id!==e.pointerId||a.view!==pos)return;
  const x=e.clientX-a.x,y=e.clientY-a.y;
  if(Math.hypot(x,y)<23){const v=pick(e.clientX,e.clientY);if(v)select(v);return}
  if(guide){if(Math.abs(x)>25)game.rotateBoard(x>0?1:-1);return}
  if(a.playable&&playable){const dir=swipeDirection(x,y,pos);if(dir)game.play(dir)}
 }}/></>
}
// Only one small secondary preview per frame. The board and input should go first.
const pendingMinis=new Set<()=>void>();
function nextMini(){
 const first=pendingMinis.values().next().value;
 if(first&&!document.querySelector('#campus[data-motion]')){requestAnimationFrame(nextMini);return}
 if(first){pendingMinis.delete(first);first()}
 if(pendingMinis.size)requestAnimationFrame(nextMini)
}
export function Mini({value,mood,large=false,angle=initial}:{value:number;mood:Mood;large?:boolean;angle?:number}){
 const ref=useRef<HTMLCanvasElement>(null);
 useLayoutEffect(()=>{
  const c=ref.current!;
  let rect:DOMRectReadOnly;
  const draw=()=>{
   const s=surface(c,large?2:1.8,rect);if(!s)return;
   const {g,w,h}=s;g.clearRect(0,0,w,h);const v=Math.min(value,2048);
   const tilt=large?.468:Number(document.getElementById('campus')?.dataset.tilt)||.56,model=modelAt(v);
   const height=displayHeights[model]??.36;
   const unit=large?Math.min(w*.448,h/(1.16+.93*height)):Math.min(w*.54,h/(isTall(v)?1.59:1.22));const mid=h*.48+unit*height*.43;
   const si=Math.sin(angle),co=Math.cos(angle);
   if(large){
    const q=(x:number,z:number,y:number)=>[w/2+(x*co-z*si)*unit,mid+((x*si+z*co)*tilt-y)*unit]as [number,number];
    const block=(y:number,color:string)=>{g.beginPath();for(const [x,z]of[[-.84,-.60],[.84,-.60],[.84,.60],[-.84,.60]])g.lineTo(...q(x,z,y));g.closePath();g.fillStyle=color;g.fill();g.strokeStyle=mood.night?'#182c2d':'#8f816c';g.lineWidth=.8;g.stroke()};
    block(-.035,mood.night?'#71675c':'#cdb796');block(0,mood.night?'#988c76':'#e8dbc0');
    // Second Teaching already includes courtyard trees in its depth-tested mesh.
    if(model!=='buct-teaching-two')for(const [x,z]of[[-.73,.52],[-.68,.52],[.72,.5],[.67,.5],[-.75,-.52],[.71,-.51]]){
     const [a,b]=q(x,z,.012);g.fillStyle=mood.snow?'#d8dccc':mood.season==='autumn'?'#d69d55':'#95ae5c';g.beginPath();g.ellipse(a,b,unit*.034,unit*.024,0,0,Math.PI*2);g.fill();g.stroke();
     if(Math.abs(x)>.69&&z>.4){const R=.069*unit;g.strokeStyle='#695647';g.lineWidth=1.75;g.beginPath();g.moveTo(a,b);g.lineTo(a,b-R*2.55);g.stroke();g.fillStyle=mood.snow||mood.season==='winter'?'#d8dccc':mood.season==='autumn'?'#d69d55':mood.season==='spring'?'#ecb2a9':'#95ae5c';g.beginPath();for(let i=0;i<=32;i++){const t=i*Math.PI/16,r=R*(1+.08*Math.sin(i*1.28));g.lineTo(a+Math.cos(t)*r,b-R*2.47+Math.sin(t)*r*1.27)}g.closePath();g.lineWidth=1;g.fill();g.stroke();g.beginPath();g.moveTo(a,b-R);g.lineTo(a,b-R*2.0);g.lineTo(a-R*.38,b-R*2.39);g.moveTo(a,b-R*1.8);g.lineTo(a+R*.38,b-R*2.4);g.stroke()}
    }
   }
   house(g,value,w/2,mid,unit,angle,tilt,mood,large);
  };
  const observer=new ResizeObserver(([{contentRect:r}])=>{
   rect=r;if(large){draw();return}
   if(r.width<12||r.height<12)return;
   if(!pendingMinis.size)requestAnimationFrame(nextMini);
   pendingMinis.add(draw)
  });observer.observe(c);return ()=>{observer.disconnect();pendingMinis.delete(draw)}
 },[value,mood.season,mood.snow,mood.wet,mood.night,large,angle]);
 return <canvas data-model={value} ref={ref} aria-hidden="true" className={large?'big-model':'tiny-model'}/>
}
export function Study({mood,value}:{mood:Mood;value:number}){
 const [rot,turn]=useState(0),x=useRef<number|null>(null);
 return <div className="study">
 <div tabIndex={0} className="turntable" role="group" aria-label="左右拖动旋转建筑" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);x.current=e.clientX}}
  onPointerMove={e=>{if(x.current===null)return;const d=e.clientX-x.current;if(Math.abs(d)>6){turn(a=>a+Math.sign(d)*Math.max(1,Math.round(Math.abs(d)/8)));x.current=e.clientX}}}
  onPointerUp={()=>x.current=null} onPointerCancel={()=>x.current=null} onLostPointerCapture={()=>x.current=null}
  onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();turn(r=>r+(e.key==='ArrowRight'?1:-1))}}}>
 <Mini value={value} mood={mood} large angle={initial+((rot%48)+48)%48*Math.PI/24}/></div>
 <div className="spin"><button aria-label="模型左转" onClick={()=>turn(a=>a-3)}><ChevronLeft/></button>
 <button onClick={()=>turn(0)} aria-label="恢复建筑视角"><RotateCcw/> 拖动旋转</button>
 <button aria-label="模型右转" onClick={()=>turn(a=>a+3)}><ChevronRight/></button></div>
 </div>
}
