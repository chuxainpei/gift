// World-space props use the same orthographic projection as the campus.
export type XY=[number,number];
export type SceneryView={w:number;h:number;u:number;ox:number;oy:number;si:number;co:number;tilt:number;dy:number;night:boolean;snow:boolean;wet:boolean};
const TAU=2*Math.PI,R=2.145,rad=.175,L=2*(R-rad),arc=rad*Math.PI/2;
const loop=4*(L+arc),mod=(p:number,n:number)=>((p%n)+n)%n;
export const streamX=(z:number)=>2.383+.034*Math.sin(z*5)+.032*Math.sin(z*2.5+.64);
// Distance follows all four edges continuously, with a tangential arc at every corner.
export function roadPoint(distance:number){
 const v=mod(distance,loop),side=Math.floor(v/(L+arc)),step=v-side*(L+arc),a=step<L?0:(step-L)/rad;
 const x=step<L?-R+rad+step:R-rad+Math.sin(a)*rad,
  z=step<L?-R:-R+rad-Math.cos(a)*rad;
 const angle=side*Math.PI/2,co=Math.cos(angle),si=Math.sin(angle);
 return {x:x*co-z*si,z:x*si+z*co,angle:angle+a};
}
const pollen=['#b85e47','#d1a53f','#3a7975','#f4e6c7','#617f9c','#c98472'];
const riverClear=(z:number)=>Math.abs(z-1.35)>.17&&Math.abs(z+.74)>.17;
export function paintScenery(g:CanvasRenderingContext2D,v:SceneryView,t:number){
 const {w,h,u,ox,oy,si,co,tilt,dy,night,snow,wet}=v;
 const P=(x:number,z:number,y=0):XY=>[ox+u*(x*co-z*si),oy+u*(tilt*(x*si+z*co)-dy*y)];
 const dot=(x:number,y:number,rx:number,ry:number,c:string)=>{
  g.beginPath();g.ellipse(x,y,Math.max(.18,rx),Math.max(.18,ry),0,0,TAU);g.fillStyle=c;g.fill()
 };
 const line=(a:XY,b:XY,c:string,width=.7)=>{
  g.beginPath();g.moveTo(...a);g.lineTo(...b);g.lineWidth=width;g.strokeStyle=c;g.stroke()
 };
 const poly=(points:XY[],color:string,stroke='')=>{
  g.beginPath();g.moveTo(...points[0]);for(let i=1;i<points.length;i++)g.lineTo(...points[i]);
  g.closePath();g.fillStyle=color;g.fill();
  if(stroke){g.strokeStyle=stroke;g.lineWidth=Math.max(.42,u*.0055);g.stroke()}
 };
 const dash=(i:number,o:number)=>mod(i*.61803398875+o,1);
 g.clearRect(0,0,w,h);g.save();g.lineJoin='round';g.lineCap='round';

 // Surface tracer streaks move downstream and disappear under the two bridges,
 // not over them. The visible ripples keep their projected size while rotating.
 const speed=snow?.15:wet?.57:.47;
 for(let i=0;i<53;i++){
  const z=-2.49+4.98*dash(i,t*speed/4.98),d=.027+(i%6)*.015;
  if(!riverClear(z)||z+d>2.51||!riverClear(z+d))continue;
  const a=(dash(i*3,0)-.51)*.13,alpha=(Math.sin(t*1.1+i)+1)*.5;
  g.globalAlpha=.3+.43*alpha;
  line(P(streamX(z)+a,z),P(streamX(z+d)+a*.92,z+d),night?'#bce6ed':snow?'#feffff':i%4===0?'#547f8a':'#e8ffec',Math.max(.54,u*.0084))
 }
 g.globalAlpha=1;
 if(!snow)for(let i=0;i<3;i++){
  const z=-2.21+4.42*dash(i,.13+t*.047),x=streamX(z)+Math.sin(t*2+i)*.022;
  if(!riverClear(z))continue;
  const [a,b]=P(x,z,.012+.007*Math.sin(4*t+i)),[s,e]=P(x,z+.092);
  line([a-.03*u,b+.008*u],[s,e],'#c2e7e1a3');
  line([a+.03*u,b+.008*u],[s,e],'#c2e7e1a3');
  dot(a,b,u*.034,u*.018,night?'#ead9aa':'#fff8d8');
  const [d,f]=P(x,z+.025,.043);
  dot(d,f,u*.014,u*.014,'#f9ebc7');dot(d+.013*u,f+.003*u,u*.011,u*.006,'#a96646')
 }

 // The pavement is independent of buildings, so little walkers never cross
 // play tiles or claim a hit target. A step follows the camera and the feet.
 for(let i=0;i<12;i++){
  const q=-1.92+3.84*dash(i,t*(i%2?-.018:.022)),side=i%4;
  const [a,b]=P(side===0?-2.022:side===1?2.023:q,side===2?-2.02:side===3?2.023:q);
  const s=u*(.068+i%4*.011),step=Math.sin(t*11+i*2)*s*.235;
  line([a-step,b],[a,b-s*.45],night?'#d4c1a2':'#4a4b46',Math.max(.45,s*.088));
  line([a+step,b-s*.04],[a,b-s*.45],night?'#b3beab':'#4a4b46',Math.max(.45,s*.088));
  line([a,b-s*.38],[a,b-s*.71],pollen[i%6],s*.30);
  dot(a,b-s*.83,s*.145,s*.151,'#e9b98e')
 }

 function car({x,z,angle}:ReturnType<typeof roadPoint>,red:boolean){
  const ax=Math.cos(angle),az=Math.sin(angle),bx=-az,bz=ax;
  const Q=(f:number,s:number,y:number)=>P(x+ax*f+bx*s,z+az*f+bz*s,y);
  const routeDepth=ax*si+az*co,sideDepth=bx*si+bz*co;
  const lane=Math.sign(sideDepth||1),face=Math.sign(routeDepth||1);
  const len=red?.147:.116,wid=red?.046:.039,top=red?.126:.098;
  const ink=night?'#233334':'#535247',body=red?(night?'#92543f':'#bd634c'):(night?'#8a7255':'#cfaa64');
  poly([Q(-len,-wid,0),Q(len,-wid,0),Q(len,wid,0),Q(-len,wid,0)],night?'#172823b0':'#4b4a4035');
  for(const f of [-len*.61,len*.61]){
   const [a,b]=Q(f,lane*wid,.024);dot(a,b,u*.019,u*.023,'#293337');dot(a,b,u*.009,u*.011,'#aeaca0')
  }
  const rail=lane*wid;
  poly([Q(-len,rail,.033),Q(len,rail,.033),Q(len,rail,top-.022),Q(-len,rail,top-.022)],body,ink);
  poly([Q(face*len,-wid,.033),Q(face*len,wid,.033),Q(face*len,wid,top-.022),Q(face*len,-wid,top-.022)],red?'#8f5543':'#9e804f',ink);
  const windows=night?'#ffdb93':'#709399';
  for(let j=0;j<(red?5:3);j++){
   const f=-len*.77+j*len*(red?.34:.48),q=f+len*.24;
   poly([Q(f,rail,top*.51),Q(q,rail,top*.51),Q(q,rail,top*.84),Q(f,rail,top*.84)],windows,ink)
  }
  poly([Q(face*len,-wid*.75,top*.55),Q(face*len,wid*.75,top*.55),Q(face*len,wid*.75,top*.84),Q(face*len,-wid*.75,top*.84)],windows,ink);
  poly([Q(-len,-wid,top),Q(len,-wid,top),Q(len,wid,top),Q(-len,wid,top)],snow?'#f1f4f0':red?'#efe5c7':'#fff3d1',ink);
  poly([Q(-len,rail,top-.019),Q(len,rail,top-.019),Q(len,rail,top),Q(-len,rail,top)],night?'#ae9e7f':'#dfcfaa',ink);
  if(night)for(const s of [-.025,.025]){const [a,b]=Q(len,s,.055);dot(a,b,u*.011,u*.009,'#ffe584')}
 }
 // Keep the two buses separated along the loop and paint their real scene order.
 const vehicles=[{p:roadPoint(1.42+t*.62+.12*Math.sin(t*.73)),red:true},{p:roadPoint(loop*.57+t*.62+.18*Math.sin(t*.57+1.1)),red:false}];
 vehicles.sort((a,b)=>(a.p.x-b.p.x)*si+(a.p.z-b.p.z)*co);
 for(const {p,red} of vehicles)car(p,red);
 g.restore();
}
