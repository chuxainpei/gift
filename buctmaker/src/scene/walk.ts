// A small pedestrian campus drawn in map space. This is a game, not a cadastral reconstruction.
// Trees, roads, the two bridges and people are newly authored illustrative geometry.
import {house,prepare,type Mood} from './mesh';
import {buildingScale} from './modelTuning';
import {streamX as drawStream} from './scenery';
import type {Movement} from '../game/engine';
export type XY=[number,number];
export type Target={x:number;y:number;i:number;value:number;w:number;h:number};
export type MapOptions=Mood&{
 width:number;height:number;board:number[];rotation:number;zoom:number;offsetX?:number;offsetY?:number;
 focus?:number;labels:boolean;events?:Movement[];t?:number;guide?:boolean;live?:boolean;
};
export const initial=Math.atan2(9,12)
export const cameraTilt=(w:number,h:number)=>w<565&&h>w*.75?.684:.602;
const PI=Math.PI,TAU=Math.PI*2,half=2.54;
const seed=(i:number)=>{const s=Math.sin(i*712.16+3.44)*98271.913;return s-Math.floor(s)}
const bark='#755843';
const plants={
 spring:[['#bcd380','#90a75b','#627844'],['#f3bfbe','#dd928e','#ad6862'],['#cbd991','#9cb65f','#6e8347'],['#fad3c2','#e8a393','#ad7466']],
 summer:[['#a0c465','#80a758','#587744'],['#729c62','#5f8755','#43684a'],['#b2cd76','#7b9f57','#567441'],['#7dad6b','#71965c','#48684e']],
 autumn:[['#e8aa56','#cb803c','#9f5e30'],['#d8774d','#bf6443','#904b32'],['#b1b860','#8f9849','#656d39'],['#ecc76a','#dca13f','#966c2d']],
 winter:[['#dbddd2','#b5c1b0','#8c9e96'],['#f4f2e6','#c7cfc9','#9ab0ae'],['#a3b8b0','#869e97','#567d74'],['#edead9','#c5c6b8','#959a8b']]
}
type Landscape={key:string;occupancy:number;tiles:HTMLCanvasElement[];image:HTMLCanvasElement;before?:HTMLCanvasElement};
const landscape=new WeakMap<CanvasRenderingContext2D,Landscape>();
const smooth=(x:number)=>{const n=Math.min(1,Math.max(0,x));return n*n*(3-2*n)};
// Drop into the exact same renderer for a still frame, a gesture or a shared postcard.
// The first layout, unlike a moving frame, can yield while preparing the hidden plates.
export function drawTable(g:CanvasRenderingContext2D,o:MapOptions){
 return makeTable(g,o,false).next().value!
}
export function* makeTable(g:CanvasRenderingContext2D,o:MapOptions,staged=true){
 const {width:W,height:H,rotation,night,season}=o,tilt=cameraTilt(W,H),angle=initial+rotation*PI/4,co=Math.cos(angle),si=Math.sin(angle);
 const span=Math.abs(co)+Math.abs(si),ground=2*half*span,roadWidth=4.59*span;
 // Similar triangles in projected board units: a narrow portrait can bleed only
 // the decorative tips. Never scale past the inset perimeter road at 100%.
 const bleed=W<570&&H>W*.7?Math.min(8,W*.025):-12;
 const u=Math.min((W+bleed)/ground,(W-Math.min(22,W*.055))/roadWidth,(H-10)/(ground*tilt+.65))*o.zoom;
 const ox=W/2+(o.offsetX||0),oy=H/2+.09*u+(o.offsetY||0),dy=Math.sqrt(1-tilt*tilt);
 const winter=season==='winter',snow=o.snow,wet=o.wet;
 const ink=night?'#192729':'#625b4f',paper=night?'#304445':'#fff9ec',stone=night?'#837b6a':'#ebe1ca',
 path=night?(wet?'#677b7c':'#827e72'):wet?'#c2c8bf':'#e5dac4',road=night?(wet?'#414f5c':'#555e64'):wet?'#899fa8':'#b3acb0',
 water=night?'#497780':snow?'#aac6d1':wet?'#6e9ba6':'#8cbcc0',grass=night?(snow?'#b0c4c9':'#586e51'):snow?'#eef1ed':winter?'#c3c3a2':season==='autumn'?'#c9c17c':season==='spring'?'#b7d584':'#a3c47b',
 lawn=night?(snow?'#a7bcc2':'#737f60'):snow?'#e5eeef':winter?'#d1d2b7':season==='autumn'?'#d9ce8f':season==='spring'?'#d0dda1':'#c0d595',
 pitch=night?(snow?'#a2b4bd':'#92886e'):snow?'#f2f6f3':wet?'#dadccf':'#efe6ce',
 leaf=plants[winter?'winter':season],lw=Math.max(.5,u*.0053);
 const P=(x:number,z:number,h=0):XY=>[ox+u*(x*co-z*si),oy+u*(tilt*(x*si+z*co)-dy*h)];
 const entries:{depth:number;paint:()=>void}[]=[];
 const enqueue=(x:number,z:number,paint:()=>void)=>entries.push({depth:x*si+z*co,paint});
 const cell=(i:number):XY=>[i%4-1.5,Math.floor(i/4)-1.5];
 const marks:Target[]=[],roofs:number[][]=[],labels:(()=>void)[]=[],bounds:number[][]=[];
 const progress=o.t??1, dst=g;
 const key=[g.canvas.width,g.canvas.height,rotation,o.zoom,ox,oy,season,night,snow,wet,o.guide,o.live].join('/');
 const occupancy=o.board.reduce((a,v,i)=>v?a|(1<<i):a,0);
 let layer=landscape.get(g);
 if(!layer||layer.key!==key||layer.occupancy!==occupancy){
  const before=layer?.key===key&&progress<1?layer.image:undefined;
  const empty=()=>{const z=document.createElement('canvas');z.width=dst.canvas.width;z.height=dst.canvas.height;return z};
  const tiles=layer?.key===key?layer.tiles:[];
  // Prepare both terrain states only on a new view. A move then needs a bounded set of 16 stamp masks.
  if(!tiles.length)for(const filled of [0,1]){
   const plate=empty();tiles.push(plate);
   g=plate.getContext('2d',{willReadFrequently:true})!;g.setTransform(dst.getTransform());
 const line=(pts:XY[],c:string,n=lw)=>{g.beginPath();for(const [x,y] of pts)g.lineTo(x,y);g.strokeStyle=c;g.lineWidth=n;g.stroke()};
 const poly=(pts:XY[],c:string,stroke?:string,n=lw)=>{g.beginPath();for(const [x,y]of pts)g.lineTo(x,y);g.closePath();g.fillStyle=c;g.fill();if(stroke){g.strokeStyle=stroke;g.lineWidth=n;g.stroke()}};
 const rect=(x:number,z:number,w:number,d:number,c:string,b?:string,h=0,l=lw)=>poly([P(x-w/2,z-d/2,h),P(x+w/2,z-d/2,h),P(x+w/2,z+d/2,h),P(x-w/2,z+d/2,h)],c,b,l);
 const dot=(x:number,y:number,rx:number,ry:number,c:string,b?:string,n=lw)=>{if(rx<=0||ry<=0)return;g.beginPath();g.ellipse(x,y,rx,ry,0,0,TAU);g.fillStyle=c;g.fill();if(b){g.lineWidth=n;g.strokeStyle=b;g.stroke()}};
 const box=(x:number,z:number,w:number,d:number,base:number,h:number,front:string,side:string,top:string,pen=ink)=>{
  const x1=x+Math.sign(si||1)*w/2,z1=z+Math.sign(co||1)*d/2;
  poly([P(x-w/2,z1,base),P(x+w/2,z1,base),P(x+w/2,z1,h),P(x-w/2,z1,h)],front,pen,lw*.8);
  poly([P(x1,z-d/2,base),P(x1,z+d/2,base),P(x1,z+d/2,h),P(x1,z-d/2,h)],side,pen,lw*.8);rect(x,z,w,d,top,pen,h,lw*.8)
 };
 g.save();g.lineJoin='round';g.lineCap='round';g.clearRect(0,0,W,H);
 // An illustrated cut-away edge, not a shadow.
 box(0,0,half*2,half*2,-.205,-.125,night?'#5b5a4c':'#ceb99c',night?'#514c46':'#bcab95',stone);
 box(0,0,half*2,half*2,-.125,-.042,night?'#716c5e':'#e2d0af',night?'#615c53':'#cfbea6',stone);
 box(0,0,half*2,half*2,-.042,0,night?'#818375':'#eee3c9',night?'#838679':'#ded2b8',stone);
 for(let i=0;i<48;i++){
  const x=-half+.04+seed(i+99)*(half*2-.16),z=half*Math.sign(co),a=seed(i+21)*.104+.064;
  line([P(x,z,-a),P(x+.009+seed(i)*.035,z,-a)],night?'#74715c':'#b4a388',lw*.7)
 }
 // The campus ring and three narrower streets in each direction.
 rect(0,0,5.06,5.06,grass);
 rect(0,0,4.59,4.59,path,ink);
 rect(0,0,4.46,4.46,road,'#827969');
 rect(0,0,4.12,4.12,path,'#857c70');
 for(const side of [-1,1]){
  for(let j=-9;j<=9;j++){
   const k=j*.214;
   rect(k,side*2.144,.109,.012,'#f6e6b9');rect(side*2.144,k,.012,.109,'#f6e6b9')
  }
  for(let a=-2;a<=2;a++){
   for(let j=-2;j<=2;j++){rect(a+j*.032,side*2.146,.017,.132,'#f4eed9');rect(side*2.146,a+j*.032,.132,.017,'#f4eed9')}
  }
 }
 if(snow||wet)for(let i=0;i<57;i++){
  const side=i%4,p=side%2?1:-1,q=seed(i+29)*4.15-2.075,l=2.075+.14*seed(31+i),length=.024+.055*seed(i+51);
  const [a,b]=side<2?[P(p*l,q),P(p*l,q+length)]:[P(q,p*l),P(q+length,p*l)];
  line([a,b],snow?(i%3===0?'#f8fcff':'#deebed'):night?'#94b4be':'#b5d0d3',lw*(snow?1.12:.69));
 }
 const river:XY[]=[];
 for(let i=0;i<=60;i++){const z=-2.52+i*5.04/60;river.push(P(drawStream(z)-.094,z))}
 for(let i=60;i>=0;i--){const z=-2.52+i*5.04/60;river.push(P(Math.min(2.535,drawStream(z)+.125),z))}
 poly(river,water,'#5e7772');
 for(let i=0;i<(o.live?44:97);i++){
  const z=(seed(i+32)-.5)*4.96,x=drawStream(z)+.124*(seed(252+i)-.49),[a,b]=P(x,z);
  line([[a,b],[a+u*(.007+.061*seed(i)),b]],i%4===0?'#669595':'#deeddd',lw*(i%5===0?1:.6))
 }
 if(staged)yield;
 // Smoothly bevel the corners of the 16 plots; inactive plots are lawns, not fake buildings.
 const plot=(x:number,z:number,side:number,c:string,b:string)=>{
  const a=side/2,t=.052;
  poly([P(x-a+t,z-a),P(x+a-t,z-a),P(x+a,z-a+t),P(x+a,z+a-t),P(x+a-t,z+a),P(x-a+t,z+a),P(x-a,z+a-t),P(x-a,z-a+t)],c,b,lw*.96)
 };
 for(let i=0;i<16;i++){
  const [x,z]=cell(i),v=filled;
  plot(x,z,.999,night?'#67685d':'#d1c6b2',night?'#9d9987':'#eee3cd');
  plot(x,z,.94,stone,night?'#666860':'#9b907d');
  plot(x,z,.873,v?pitch:lawn,night?'#717767':'#acac86');
  const field=v||o.guide;
  for(let n=0;n<(field?6:32);n++){
   const a=seed(i*231+n+77)-.5,b=seed(i*117+n+944)-.5;
   const [px,py]=P(x+a*.78,z+b*.78);
   if(!v&&season==='autumn'&&!snow&&n%4===0)dot(px,py,.019*u,.008*u,n%3?'#bd844b':'#cb9947');
   else if(!v&&n%6===0)line([[px-.009*u,py-.011*u],[px,py],[px+.009*u,py-.018*u]],winter?'#bcbba2':night?'#7e966b':'#9bb16b',lw*.9);
   else dot(px,py,.0035*u,.0028*u,n%3===1?'#fbf4cd':winter?'#aab0a3':'#9aab69')
  }
  if(!v){
   // Four small registration marks, with no panels or stock icons over the field.
   for(const a of [-1,1])for(const b of [-1,1]){
    const X=x+a*.365,Z=z+b*.365;
    line([P(X-.055*a,Z),P(X,Z),P(X,Z-.055*b)],night?'#849367':winter?'#bec1b8':'#acb679',lw*.97)
   }
  }else{
   rect(x,z,.81,.64,night?'#978972':'#ddcdb3',undefined);
   rect(x,z+.3,.135,.28,night?'#ada18a':'#e6d2b3')
  }
 }
 if(staged)yield;
 function tree(x:number,z:number,h:number,n:number,cedar=false){
  enqueue(x,z,()=>{
   const [a,b]=P(x,z),s=h*u,rx=s*.326;
   const colors=leaf[n%leaf.length],t=lw*(s<17?.62:1);
   g.save();if(night)g.globalAlpha=.83;
   line([[a,b],[a+s*.016,b-s*.33],[a-s*.016,b-s*.7]],bark,s*.061);
   line([[a-.007*s,b-.31*s],[a-.165*s,b-.59*s]],bark,s*.031);
   line([[a+.005*s,b-.31*s],[a+.172*s,b-.57*s]],bark,s*.033);
   if(cedar){
    for(let j=0;j<3;j++){
     const y=b-s*(.22+j*.19),w=s*(.247-j*.043);
     poly([[a-w,y],[a,y-s*.49],[a+w,y],[a+.053*s,y+.023*s],[a,y+.049*s]],winter?'#90a89b':night?'#446653':'#668857',ink,t);
     poly([[a-w,y],[a,y-s*.49],[a,y+.049*s]],winter?'#b5c8bf':'#8bab63')
    }
   }else{
    const centre=b-s*.622,H=s*(.296+seed(n+61)*.064),sides=36;
    const crown:XY[]=[];
    for(let j=0;j<sides;j++){
     const r=(j/sides-.22)*TAU,rnd=1+.06*Math.sin(j*1.58+n)+.105*(seed(n*71+j)-.5);
     crown.push([a+Math.cos(r)*rx*rnd,centre+Math.sin(r)*H*rnd])
    }
    poly(crown,colors[1],ink,t);
    const lite=crown.slice(14,35).map(([xx,yy]):XY=>[a+(xx-a)*.94,centre+(yy-centre)*.961]);
    lite.push([a+rx*.53,centre-.13*H],[a+.19*rx,centre-.2*H],[a-.04*rx,centre+.15*H],[a-.32*rx,centre+.055*H],[a-.5*rx,centre+.49*H]);
    poly(lite,colors[0]);
    if(snow){
     // Snow rests on upper branches, not over the whole canopy.
     dot(a-rx*.19,centre-H*.64,rx*.66,H*.32,night?'#c1d5de':'#f6fcf9');
     dot(a+rx*.32,centre-H*.32,rx*.36,H*.23,night?'#aebfcb':'#e8f1ee')
    }
    line([[a,b-.232*s],[a,b-.58*s],[a-rx*.41,centre-.013*s]],bark,t*1.1);
    line([[a,b-.47*s],[a+rx*.4,b-.615*s]],bark,t);
    for(let j=0;j<11;j++){
     const xx=a+(seed(n*83+j)-.5)*1.43*rx,yy=centre+(seed(n*115+3+j)-.53)*1.41*H;
     line([[xx,yy],[xx+.055*rx,yy-.045*rx],[xx+.116*rx,yy]],j%3===0?colors[2]:j%3===1?colors[1]:paper,.61*t)
    }
   }
   g.restore()
  })
 }
 // Four small seasonal gardens occupy empty plots only. No extra buildings or fake values.
 const gardenPlots=o.guide?[3,5,10,12,15]:[0,2,5,7,8,10,13,15];
 for(const i of gardenPlots){
  if(filled)continue;
  const [x,z]=cell(i),pond=[3,5,10].includes(i);
  if(pond){
   const ring:XY[]=[];
   for(let n=0;n<42;n++){
    const a=n/42*TAU,l=1+.096*Math.sin(a*4+i)+.19*Math.cos(2*a+i);
    ring.push(P(x+l*Math.cos(a)*.265,z+l*Math.sin(a)*.216))
   }
   poly(ring,water,night?'#5e8385':'#91a89a',lw*1.3);
   for(let k=0;k<8;k++){
    const [a,b]=P(x+.33*(seed(k*2+9*i)-.5),z+.246*(seed(k+7*i)-.5));
    line([[a,b],[a+u*(.019+.044*seed(k)),b]],k%3?'#cde5d7':'#739e9c',lw*.77)
   }
   const [a,b]=P(x+.046,z+.013);
   dot(a,b,.04*u,.022*u,'#fff7db',ink,lw*.6);dot(a-.025*u,b-.022*u,.016*u,.018*u,'#f7efce',ink,lw*.56);dot(a-.043*u,b-.018*u,.012*u,.006*u,'#bf7948');
   for(let k=0;k<5;k++){
    const r=1.45+k*.26,[a,b]=P(x+.20*Math.cos(r),z+.16*Math.sin(r));
    dot(a,b,(.018+seed(k)*.024)*u,.015*u,night?'#6c946f':'#839e5b',ink,lw*.44)
   }
  }else{
   const a=(i%4===0?.10:-.19);rect(x,z+a,.77,.048,path);rect(x-.13,z+.07,.052,.66,path);
   for(const side of [-1,1]){
    const X=x+.18*side,Z=z+a+.073*side;
    box(X,Z,.14,.043,.016,.047,'#bd885f','#926548','#deb785');
    line([P(X-.062,Z+.02,.04),P(X-.062,Z+.02,.082),P(X+.062,Z+.02,.082),P(X+.062,Z+.02,.04)],'#90664f',lw*1.16)
   }
  }
  const count=pond?4:6;
  for(let n=0;n<count;n++){
   const X=x+(n%2===0?.26:-.28)+.08*(seed(i+n*17)-.5),Z=z+(n>=2?.20:-.26)+.115*(seed(i*n+17)-.5);
   tree(X,Z,.127+.153*seed(n+i*7+23),n+i+4,(i+n)%8===0)
  }
  for(let j=0;j<15;j++){
   const [a,b]=P(x+.53*(seed(j+77)-.5),z-.306+.051*(seed(i*6+j)-.5));
   dot(a,b,.009*u,.007*u,j%2===0?leaf[i%4][1]:'#fff0c9')
  }
 }
 if(staged)yield;
 // Foliage does not move with the playing pieces.
 for(let i=0;i<17;i++){
  const y=-2.34+i*.288;
  if(Math.abs(y)>.24)tree(-2.406+.043*(seed(i)-.4),y,.206+.213*seed(i+54),i+30,i%6===1);
  if(i%4!==1)tree(y,-2.39+.074*(seed(i+27)-.5),.21+.175*seed(i+46),i+17,i%4===2);
  if(Math.abs(y)>.44&&i<16)tree(y,2.393+.061*(seed(i+88)-.5),.18+.144*seed(i+67),i+6,i%8===1)
 }
 for(let j=0;j<9;j++){const zz=-2.12+j*.52;if(Math.abs(zz-1.35)>.14&&Math.abs(zz+.74)>.15)tree(drawStream(zz)-.114,zz,.18+.133*seed(j+117),j+7)}
 for(let i=0;i<4;i++)for(let j=0;j<4;j++){
  const x=i-1.5,z=j-1.5,k=i+j*4;
  tree(x-.367,z-.353,.101+.064*seed(k+31),k);
  if(!filled||o.guide)tree(x+.363,z-.32,.122+.056*seed(k+21),k+1,k%4===0);
  for(let n=0;n<4;n++){const a=x+.26+n*.033,b=z+.348;enqueue(a,b,()=>{const [px,py]=P(a,b);dot(px,py-.013*u,.021*u,.018*u,leaf[(k+2)%4][1],ink,.45*lw)})}
 }
 function bridge(z:number){
  const middle=drawStream(z);
  enqueue(middle,z,()=>{
   for(let i=0;i<14;i++){
    const x=middle-.163+i*.024,h=.017+.06*Math.sin(i*PI/13);
    box(x,z,.026,.16,0,h,'#c49764','#ae734d','#f6daac',bark)
   }
   for(const side of [-1,1]){
    const rail:XY[]=[];
    for(let i=0;i<=13;i++){const x=middle-.163+i*.024,h=.023+.06*Math.sin(i*PI/13);
      rail.push(P(x,z+side*.085,h+.06));if(i%3===0||i===13)line([P(x,z+side*.085,h),P(x,z+side*.085,h+.073)],'#7c4a34',lw*1.58)
    }
    line(rail,'#994d38',lw*2.2)
   }
  })
 }
 bridge(1.35);bridge(-.74);
 function gate(x:number,z:number){
  enqueue(x,z,()=>{
   box(x,z,.77,.137,0,.042,'#c0ad91','#aca293','#dac7aa');
   for(const a of [-.313,-.26,.26,.313])box(x+a,z,.037,.089,.04,.173,'#bb6b48','#974f36','#d0a06d');
   box(x,z,.71,.122,.148,.217,'#f6e7c6','#bd825f','#d6b289');
   box(x,z,.744,.139,.216,.237,'#626561','#53575c','#818084');
   if(co>.25){
    const [ax,ay]=P(x-.001,z+.064,.185);
    g.save();g.translate(ax,ay);g.transform(co,si*tilt,0,dy,0,0);
    g.fillStyle='#ae6445';g.fillRect(-.147*u,-.008*u,.294*u,.016*u);g.fillStyle='#925238';g.fillRect(-.134*u,-.021*u,.268*u,.007*u);g.restore()
   }
  })
 }
 gate(0,2.384);
 function traveler(x:number,z:number,j:number){
  enqueue(x,z,()=>{
   const [a,b]=P(x,z),k=u*(.068+.033*seed(j+19)),coat=['#b95c43','#d3a33d','#4b7774','#f4e6c7','#627e9a','#c98472'][j%6];
   line([[a-.15*k,b],[a,b-.36*k],[a+.14*k,b-.05*k]],'#4e504b',.085*k);
   line([[a-.21*k,b-.37*k],[a-.02*k,b-.64*k],[a+.218*k,b-.39*k]],coat,.11*k);
   line([[a,b-.37*k],[a,b-.64*k]],coat,k*.3);
   dot(a,b-.82*k,k*.147,k*.157,'#f2c39c',ink,lw*.55);
   dot(a-.022*k,b-.898*k,k*.157,k*.093,j%7===0?'#c8694c':'#504437')
  })
 }
 if(!o.live)for(let j=0;j<20;j++){const p=((j*13)%23)/5.2-2.12;traveler(j%2?p:(j%4===0?-2.026:2.035),j%2?(j%4===3?2.034:-2.029):p,j)}
 for(let j=0;j<7;j++)traveler((j%3)-1.04,seed(j+77)*3.2-1.625,j+60);
 function bus(x:number,z:number,color:string,vertical=false){
  const a=vertical?.105:.29,b=vertical?.29:.105;
  enqueue(x,z,()=>{
   box(x,z,a,b,.01,.067,color,'#814c36',color);
   box(x,z,a*.966,b*.966,.064,.119,'#789299','#626c70','#eae1ca');
   for(const k of [-.11,-.06,-.01,.04,.09]){
    if(vertical)box(x,z+k,a,.005,.069,.118,paper,paper,paper);
    else box(x+k,z,.005,b,.069,.118,paper,paper,paper)
   }
   box(x,z,a,b,.119,.132,'#eee0be','#c5b395','#fff4da');
   for(const k of [-.082,.082]){
    const [px,py]=vertical?P(x+.052*Math.sign(si),z+k,.022):P(x+k,z+.052*Math.sign(co),.022);
    dot(px,py,.023*u,.024*u,'#414647');dot(px,py,.011*u,.011*u,'#c3b799')
   }
  })
 }
 if(!o.live){bus(-.77,-2.144,'#c96949');bus(-2.143,.655,'#c3965b',true)}
 if(!o.live)for(const z of [-1.59,-.07,1.76]){
  const x=drawStream(z);
  enqueue(x,z,()=>{const [a,b]=P(x,z);dot(a,b,.041*u,.021*u,'#fff8d9',ink,lw*.65);dot(a-.027*u,b-.027*u,.019*u,.019*u,'#faf2d3',ink,lw*.6);dot(a-.049*u,b-.027*u,.012*u,.008*u,'#be7047')})
 }
 function post(x:number,z:number){
  enqueue(x,z,()=>{const [a,b]=P(x,z),h=u*.148;line([[a,b],[a,b-h],[a+.025*u,b-h]],ink,lw*1.52);dot(a+.025*u,b-h+.009*u,.015*u,.015*u,night?'#ffd989':'#fff1c1',ink,lw*.89)})
 }
 for(const n of [-1.8,-.6,.6,1.8]){post(n,-2.29);post(n,2.29);post(-2.29,n)}
 entries.sort((a,b)=>a.depth-b.depth);let count=0;for(const e of entries){e.paint();if(staged&&++count%32===0)yield}entries.length=0;
 g.restore();g=dst;if(staged)yield;
  }
  const image=empty(),q=image.getContext('2d',{willReadFrequently:true})!;
  q.setTransform(dst.getTransform());q.drawImage(tiles[0],0,0,W,H);
  q.beginPath();
  for(let i=0;i<16;i++)if(o.board[i]){
    const [x,z]=cell(i);const h=.499;
    q.moveTo(...P(x-h,z-h));q.lineTo(...P(x+h,z-h));q.lineTo(...P(x+h,z+h));q.lineTo(...P(x-h,z+h));q.closePath()
  }
  q.clip();q.drawImage(tiles[1],0,0,W,H);
  layer={key,occupancy,image,before,tiles};landscape.set(g,layer)
 }
 if(staged){
  yield;
  for(const v of new Set(o.board))if(v){
   yield* prepare(v,buildingScale(v)*u,angle,tilt,o);yield
  }
 }
 g.save();g.clearRect(0,0,W,H);
 if(layer.before&&progress<.72){g.drawImage(layer.before,0,0,W,H);g.globalAlpha=smooth((progress-.05)/.67)}
 else layer.before=undefined;
 g.drawImage(layer.image,0,0,W,H);g.globalAlpha=1;
 const moving=progress<1&&o.events?.length;
 const slide=smooth(progress/.58),handoff=smooth((progress-.48)/.31),birth=smooth((progress-.67)/.33);
 const glyph=(i:number,value:number,x:number,z:number,pop=1,opacity=1,tag=1)=>{
  if(opacity<.002)return;
  const [a,b]=P(x,z-.041);
  const size=buildingScale(value)*u;
  marks.push({i,value,x:a,y:b-.054*u,w:.52*u,h:.343*u});
  enqueue(x,z,()=>{g.globalAlpha=opacity;const sites=house(g,value,a,b,size,angle,tilt,o,false,pop);if(sites&&opacity>.7)roofs.push(...sites);g.globalAlpha=1});
  if(o.labels&&tag>.002)labels.push(()=>{
   g.globalAlpha=tag;
   const text=''+value;
   const f=Math.min(20,Math.max(W<370?10:11,u*.143));
   g.font='650 '+f+'px Outfit, sans-serif';g.textAlign='center';g.textBaseline='middle';
   const bw=Math.max(f*1.53,g.measureText(text).width+f*.70),bh=f*1.29;
   const X=a,Y=b+u*.205;bounds.push([X-bw/2,Y-bh/2,bw,bh]);
   const active=value===o.focus;
   g.beginPath();g.roundRect(X-bw/2,Y-bh/2,bw,bh,bh*.23);
   g.fillStyle=active?'#af513d':value>=128?'#315849':night?'#e6e0c9':'#fffaf0';g.fill();
   g.strokeStyle=active?'#924332':value>=128?'#284635':'#77705f';g.lineWidth=Math.max(.6,f*.052);g.stroke();
   g.fillStyle=value>=128||active?'#fff9e8':'#263c35';g.fillText(text,X,Y+f*.047);g.globalAlpha=1
  })
 };
 if(moving){
  let reached=0,paired=0;
  const collapse=smooth((progress-.41)/.29);
  for(const m of o.events!){
   reached|=1<<m.to;
   const [x,z]=cell(m.from),[x2,z2]=cell(m.to);
   if(m.merged){
    const second=(paired&(1<<m.to))!==0;paired|=1<<m.to;
    const transparency=(1-handoff)*(second?1-smooth((progress-.35)/.20):1);
    glyph(m.to,m.value,x+(x2-x)*slide,z+(z2-z)*slide,1-.105*collapse,transparency,1-smooth((progress-.14)/.27))
   }else glyph(m.to,m.value,x+(x2-x)*slide,z+(z2-z)*slide)
  }
  o.board.forEach((v,i)=>{
   if(!v)return;const [x,z]=cell(i);
   if((paired&(1<<i))!==0){
    // Incoming bodies settle before the new building gently rises and comes into focus.
    const lift=smooth((progress-.51)/.34),settle=smooth((progress-.82)/.18);
    glyph(i,v,x,z,.885+.163*lift-.048*settle,handoff,smooth((progress-.64)/.24))
   }else if(!(reached&(1<<i)))glyph(i,v,x,z,.76+.24*birth,birth,birth)
  })
 }else{
  o.board.forEach((v,i)=>{if(v){const [x,z]=cell(i);glyph(i,v,x,z)}})
 }
 entries.sort((a,b)=>a.depth-b.depth);entries.forEach(e=>e.paint());labels.forEach(p=>p());
 const ponds=wet?[P(2.39,-1.66),P(2.39,-.28),P(2.38,.58),P(2.41,1.83),...[[2.18,.64],[-1.42,2.18],[-2.12,.29],[.22,2.13]].map(([x,z])=>P(x,z))]:[];
 g.restore();return {marks,unit:u,span:ground*u,roadSpan:roadWidth*u,bounds,roofs,ponds,scenery:{w:W,h:H,u,ox,oy,si,co,tilt,dy,night,snow,wet:!!wet}}
}



