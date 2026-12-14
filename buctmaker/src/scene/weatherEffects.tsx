import {useEffect,useRef,type RefObject} from 'react';
import type {Season} from './mesh';
import type {Phase} from '../game/almanac';
import type {Weather} from '../game/weather';
export type WeatherContact={roofs:number[][];ponds:number[][];unit:number};
const cap=(x:number)=>Math.max(0,Math.min(x,1));
const drift=(x:number)=>x-Math.floor(x),TAU=2*Math.PI;
const seq=(i:number)=>drift(i*.61803398875+.312);
const pollen={spring:'#c85f739e',summer:'#d7b63baf',autumn:'#be7029ac',winter:'#e6effacc'};
function blob(g:CanvasRenderingContext2D,x:number,y:number,rx:number,ry:number,color:string){
 g.beginPath();g.ellipse(x,y,rx,ry,0,0,TAU);g.fillStyle=color;g.fill()
}
function sprite(night:boolean){
 const c=document.createElement('canvas');c.width=220;c.height=82;
 const g=c.getContext('2d')!,a=night?'#b1c1d5':'#fffef5';
 for(const [x,y,r,f] of [[33,50,35,.65],[65,42,42,.88],[103,27,48,1],[138,36,43,.9],[173,46,40,.62]]){
  const wash=g.createRadialGradient(x,y,r*.09,x,y,r);
  wash.addColorStop(0,a);wash.addColorStop(.44,a+'8c');wash.addColorStop(1,a+'00');
  g.globalAlpha=f;g.fillStyle=wash;g.fillRect(x-r,y-r,2*r,2*r);
 }
 return c
}
export function WeatherLayer({kind,season,phase,night,gust,paused,frameReady,contact}:{kind:Weather;season:Season;phase:Phase;night:boolean;gust:number;paused:boolean;frameReady:boolean;contact:RefObject<WeatherContact>}){
 const ref=useRef<HTMLCanvasElement>(null),prior=useRef(kind),wind=useRef({pulse:0,at:-1e9});
 if(gust&&gust!==wind.current.pulse)wind.current={pulse:gust,at:performance.now()};
 useEffect(()=>{
  const c=ref.current!,g=c.getContext('2d')!,cloud=sprite(night),from=prior.current,began=performance.now();prior.current=kind;
  let w=0,h=0,id=0;
  const scene=(type:Weather,t:number,a:number,blow:number)=>{
   if(!a)return;
   const rain=type==='rain',snow=type==='snow',fog=type==='fog',cloudy=type==='cloudy';
   const view=contact.current;
   if(cloudy||fog||rain||snow){
    const n=fog?4:cloudy?3:2;
    g.globalAlpha=a*(fog?.25:cloudy?.53:.29);
    for(let i=0;i<n;i++){
     const bound=w*(fog?.98:.49+i*.075),x=w*drift(.14+i*.38+t*(fog?.000014:.000011)+blow*.1)-bound*.54;
     const y=h*(fog?.17+i*.16:.018+i*.09);
     g.drawImage(cloud,x,y,bound,h*(fog?.18:cloudy?.15:.112));
    }
   }
   if(rain){
    // Two depth bands: near drops longer and faster, distant drops lighter.
    for(let k=0;k<2;k++){
     const n=Math.min(100,Math.round((w+h)/(k?10:7))),len=6+k*7;
     g.globalAlpha=a*(k?.60:.36);g.lineWidth=k?.92:.66;g.strokeStyle=night?'#d9f1f9':'#395f72';g.beginPath();
     for(let i=0;i<n;i++){
      const x=(w+44)*drift(seq(i*3+k)+t*(-.000061-k*.000034)-.083*blow)-22;
      const y=(h+36)*drift(seq(i*5+k+11)+t*(k?.00064:.00038)*(1+i%4*.092))-18;
      g.moveTo(x,y);g.lineTo(x-2-len*.24-5*blow,y+len+i%4);
     }g.stroke();
    }
    // A drop ends at an actual, current projected roof coordinate, then splashes.
    const roof=view.roofs,ponds=view.ponds,u=view.unit;
    g.lineWidth=Math.min(1.35,Math.max(.75,u*.018));
    g.strokeStyle=night?'#e8faff':'#f7fcff';
    const n=Math.min(22,Math.ceil(roof.length/3));
    for(let i=0;i<n;i++){
     const k=t/(405+i%4*37)+seq(i),p=drift(k),[x,y]=roof[(i*43+Math.floor(k)*13)%roof.length];
     if(p<.61){
      const q=1-p/.61,L=13+i%6*3;
      g.globalAlpha=a*(.35+.42*(1-q));g.beginPath();
      g.moveTo(x+(q+.18)*L*.51,y-(q+.18)*L*1.7);g.lineTo(x+q*L*.51,y-q*L*1.7);g.stroke()
     }else{
      const f=(p-.61)/.39,R=.8+f*u*.048;
      g.globalAlpha=a*(1-f)*.92;g.beginPath();g.moveTo(x-R,y-f*3);g.quadraticCurveTo(x-R*.63,y-2-f*2,x,y);
      g.quadraticCurveTo(x+R*.59,y-2-f*2,x+R,y-f*3);g.stroke();
      if(f<.31)blob(g,x,y,.9,.63,'#fcffffdc')
     }
    }
    for(let i=0;i<ponds.length;i++){
     const [x,y]=ponds[i],p=drift(t/(1030+37*i)+seq(i)),r=1+p*u*.10;
     g.globalAlpha=a*.74*(1-p);g.beginPath();g.ellipse(x,y,r,r*.49,0,0,TAU);g.stroke()
    }
   }else if(snow){
    for(let k=0;k<2;k++)for(let i=0,n=Math.min(108,Math.ceil((w+h)/(k?15:10)));i<n;i++){
     const x=w*drift(seq(i*3+k)+t*.000029+Math.sin(t*.001+i)*.024+blow*.18);
     const y=h*drift(seq(i*5+k)+t*(k?.00011:.000065)*(1+i%3*.12));
     const r=.65+k*.55+i%3*.22;
     g.globalAlpha=a*(k?.67:.41);
     if(!night&&k)blob(g,x+.45,y+.52,r,r,'#8babc1');
     blob(g,x,y,r,r,night?'#eff8ff':'#ffffff');
     if(k&&i%9===0){
      g.beginPath();g.moveTo(x-2.1,y);g.lineTo(x+2.1,y);g.moveTo(x,y-2.1);g.lineTo(x,y+2.1);g.lineWidth=.55;g.strokeStyle='#f5fcff';g.stroke()
     }
    }
   }
   if(!rain&&!snow&&(season!=='winter'||blow)){
    const n=Math.round((season==='autumn'?22:15)+blow*14);
    for(let i=0;i<n;i++){
     const x=w*drift(seq(i*5)+t*(.000023+(i%4)*.000003)+blow*.19);
     const y=h*(.12+.83*drift(seq(i*2)+t*(season==='autumn'?.000088:.000042)+Math.cos(t*.002+i)*.032));
     const r=1+(i%4)*.38+(season==='autumn'?.65:0);
     g.globalAlpha=a*(.38+blow*.35)*(.69+.31*Math.sin(t*.003+i));
     if(season==='summer'&&night){blob(g,x,y,r*2.7,r*2.7,'#d4f19d38');blob(g,x,y,r*.6,r*.6,'#f6ef9e')}
     else{g.save();g.translate(x,y);g.rotate(t*.003+i);blob(g,0,0,r,r*.43,pollen[season]);g.restore()}
    }
   }
   if(type==='clear'){
    const x=w*({dawn:.21,morning:.24,noon:.52,afternoon:.62,sunset:.82,twilight:.77,night:.76}[phase]),y=h*(phase==='noon'?.055:.092),r=Math.min(15,w*.043);
    g.globalAlpha=a*(night?.47:.40);
    blob(g,x,y,r*1.65,r*1.65,night?'#d3dced26':'#f4bd8a2c');
    if(night){
     g.fillStyle='#ffecb9';g.beginPath();g.arc(x,y,r*.72,0,TAU);g.arc(x+r*.31,y-r*.24,r*.70,0,TAU);g.fill('evenodd');
     for(let i=0;i<16;i++){
      g.globalAlpha=a*(.36+.25*Math.cos(t*.0017+i));
      blob(g,w*(.05+.9*seq(i*2)),h*(.025+.20*seq(i*3)),.63+i%3*.21,.63+i%3*.21,'#ffeca9')
     }
    }else blob(g,x,y,r,r,phase==='sunset'?'#d47755':'#ebad69')
   }
  };
  const frame=(t:number)=>{
   if(!w||document.hidden)return;
   const age=(t-wind.current.at)/1560,blow=age>=0&&age<1?Math.sin(age*Math.PI):0;
   const fade=paused||from===kind?1:cap((t-began)/12000);
   g.clearRect(0,0,w,h);
   if(fade<1)scene(from,t,1-fade,blow);
   scene(kind,t,fade,blow);g.globalAlpha=1;
   const marks=String(kind==='rain'?contact.current.roofs.length:0);if(c.dataset.roofHits!==marks)c.dataset.roofHits=marks;
  };
  const resize=new ResizeObserver(([{contentRect:r}])=>{
   w=r.width;h=r.height;c.width=Math.round(w);c.height=Math.round(h);
   g.setTransform(c.width/Math.max(1,w),0,0,c.height/Math.max(1,h),0,0);frame(performance.now())
  });resize.observe(c);
  const tick=()=>{const t=performance.now();frame(t);id=window.setTimeout(tick,t-wind.current.at<1560?32:kind==='rain'||kind==='snow'?44:83)};
  if(!paused)id=window.setTimeout(tick,150);
  return()=>{resize.disconnect();clearTimeout(id)}
 },[kind,night,season,phase,paused,frameReady,contact]);
 return <canvas className="weather-layer" ref={ref} aria-hidden="true"/>
}
