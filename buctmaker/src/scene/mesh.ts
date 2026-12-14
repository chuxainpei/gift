// Original flat-colour, inked software renderer. Geometry is evaluated in 3D, not substituted by photos.
// Each visible building has its own depth test; only legitimate creases and silhouettes are inked.
// A small LRU lets identical buildings reuse a raster between moves. Every camera change reprojects it.
import {inflateSync} from 'fflate';
import {models,materials,precision} from './data';
import {modelAt} from '../cities/buct';
export {models};
const col:Record<string,string>={
 glass:'78a6ab',roofglass:'9dbbc3',roof:'7c7f88',steel:'8c968e',ivory:'ffefd4',white:'fff9e5',screen:'f5efdc',
 dark:'385454',brick:'c77757',clay:'b96042',copper:'d89469',concrete:'c9bdac',pave:'d6c8af',blueglass:'668fa3',
 shadowglass:'506f73',cream:'f1e7d0',silver:'c9c5b7',metal:'657170',garden:'99bb65',sandstone:'dfbb8d',
 maroon:'8d4838',shade:'966e53',gold:'efab54',track:'5bafc5',trackline:'bce5df',stand:'72adba',turf:'95c466',
 terrace:'bf7865',coping:'e9c5ad',seam:'edb697',meadow:'9f995e',chalk:'fffdf3',join:'656971',eaves:'b4b6b3',tin:'5e655e',skylight:'a5c9cd'
};
const alter:Record<string,Record<string,string>>={
 'buct-main-teaching':{cream:'efcda2',silver:'e0c598',roof:'8f8077'},'buct-yifu-library':{cream:'f0e7c7',silver:'c1bba3',glass:'78a2a1'},
 'buct-technology':{cream:'f7ebd1',glass:'7fa7a6',blueglass:'649aa7',roof:'7c7f88'},
 'buct-zizhu-dining':{brick:'ce7954',roof:'797376'},'buct-advanced-innovation':{cream:'f4ecd6',sandstone:'efe7cb',blueglass:'618f9b',silver:'d5dbd6'},
 'buct-gym':{roof:'92999c',brick:'bb6249'},'buct-teaching-one':{clay:'b1684e',roof:'7e7d84'},'buct-teaching-two':{brick:'b75d43',clay:'9f4636',shadowglass:'4e6364',roof:'b06657'},
 'buct-activities':{glass:'7caaaf',screen:'faf1d9',roof:'999fa2'},'buct-changping-library':{brick:'bc6747',clay:'ad543f',copper:'d69b70'}
};
export type Season='spring'|'summer'|'autumn'|'winter';
export type Mood={season:Season;night:boolean;snow:boolean;wet?:boolean;off?:boolean};
const cache=new Map<string,HTMLCanvasElement>();
const rainSites=new WeakMap<HTMLCanvasElement,number[]>();
// Per-mesh indexed triangle buffer: transform each shared vertex once per view.
type Mesh={positions:Float32Array;triangles:Uint16Array;ink:Uint8Array};
const decoded=new Map<number,Mesh>();
export function decode(value:number):Mesh{
 const old=decoded.get(value);if(old)return old;
 const key=modelAt(value);
 const [n,t,data]=models[key],bytes=inflateSync(Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
 const raw=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const positions=new Float32Array(n*3),triangles=new Uint16Array(t*3);let offset=0;
 for(const a of [positions,triangles])for(let axis=0;axis<3;axis++){
  let last=0;
  for(let i=axis;i<a.length;i+=3){
   last=(last+raw.getInt16(offset,true))<<16>>16;offset+=2;
   a[i]=a===positions?last/precision:last
  }
 }
 const mesh={positions,triangles,ink:bytes.slice(offset)};
 decoded.set(value,mesh);return mesh
}
const clamp=(x:number)=>Math.max(0,Math.min(255,Math.round(x)));
function paint(mat:string,model:string,s:number,m:Mood,snow=0):number{
 let p=alter[model]?.[mat]??col[mat]??'e8d1a8'
 const n=parseInt(p,16);let r=(n>>16)*s,g=(n>>8&255)*s,b=(n&255)*s;
 if(m.wet){
  const isWindow=/glass|skylight/.test(mat);
  r=r*.79+(isWindow?15:4);g=g*.85+7;b=b*.88+(isWindow?22:13);
 }
 if(snow){
  const cap=snow===2?.87:snow===3?.67:.39;
  r=r*(1-cap)+245*s*cap;g=g*(1-cap)+247*s*cap;b=b*(1-cap)+250*s*cap;
 }
 if(m.night){
  if(['glass','shadowglass','blueglass'].includes(mat)){r=242*s;g=185*s;b=100*s}
  else{r=r*.53+10;g=g*.58+15;b=b*.62+25}
 }
 return ((255<<24)|(clamp(b)<<16)|(clamp(g)<<8)|clamp(r))>>>0
}
function raster(value:number,angle:number,tilt:number,pixels:number,m:Mood){
 return bake(value,angle,tilt,pixels,m,false).next().value!
}
export function* prepare(v:number,unit:number,angle:number,tilt:number,m:Mood){
 yield* bake(Math.min(2048,v),angle,tilt,sizeFor(unit),m,true)
}
function* bake(value:number,angle:number,tilt:number,pixels:number,m:Mood,staged:boolean){
 const L=Math.max(100,Math.min(1000,Math.ceil(pixels/4)*4));
 const W=L,H=L, key=[value,angle.toFixed(4),tilt.toFixed(3),L,m.night,m.snow,m.wet].join('/');
 const hit=cache.get(key);
 if(hit){cache.delete(key);cache.set(key,hit);return hit}
 const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
 // Each cached sprite is uploaded from a CPU-side depth buffer. A GPU
 // readback at this point would serialize the terrain queue in WebKit.
 const g=canvas.getContext('2d',{willReadFrequently:true})!;
 const img=g.createImageData(W,H),out=new Uint32Array(img.data.buffer),z=new Float32Array(W*H).fill(-99),grp=new Uint8Array(W*H);
 const dy=Math.sqrt(1-tilt*tilt),si=Math.sin(angle),co=Math.cos(angle),fac=W/1.9;
 const model=modelAt(value);
 const ht=(model==='buct-teaching-one'?1.46:model==='buct-track'?1.14:model==='buct-gym'?1.19:model==='buct-activities'?1.12:1);
 const mesh=decode(value),v=mesh.positions,idx=mesh.triangles,projected=new Float32Array(v.length);
 if(staged)yield;
 let left=W,top=H,right=0,bottom=0;
 for(let i=0;i<v.length;i+=3){
  const d=v[i]*si+v[i+2]*co,y=v[i+1]*ht;
  projected[i]=W*.5+fac*(v[i]*co-v[i+2]*si);projected[i+1]=H*.67+fac*(tilt*d-dy*y);projected[i+2]=dy*d+tilt*y;
  left=Math.min(left,projected[i]);right=Math.max(right,projected[i]);
  top=Math.min(top,projected[i+1]);bottom=Math.max(bottom,projected[i+1])
 }
 const palette=new Uint32Array(materials.length*12),sample:number[]=[];
 for(let i=0;i<materials.length*3;i++){
  const light=i%3===1?1.04:i%3===0?.82:.97,mat=materials[Math.floor(i/3)];
  for(let snow=0;snow<4;snow++)palette[i*4+snow]=paint(mat,model,light,m,snow);
 }
 for(let k=0;k<idx.length;k+=3){
  if(staged&&k%768===0)yield;
  const key=mesh.ink[k/3],group=key%3+1;
  const a=3*idx[k],b=3*idx[k+1],c=3*idx[k+2];
  const topFace=group===2,high=Math.min(v[a+1],v[b+1],v[c+1])>.06;
  const mat=materials[Math.floor(key/3)];
  const snow=m.snow&&topFace?high?2:/^(garden|turf|meadow|terrace|pave|concrete|stand|track|road)$/.test(mat)?1:0:0;
  const ink=palette[key*4+snow],plain=palette[key*4+(snow===2?3:0)];
  const ax=projected[a],ay=projected[a+1],az=projected[a+2],bx=projected[b],by=projected[b+1],bz=projected[b+2],cx=projected[c],cy=projected[c+1],cz=projected[c+2];
  const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay,det=ux*vy-uy*vx;if(Math.abs(det)<1e-7)continue;
  const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))),x1=Math.min(W-1,Math.ceil(Math.max(ax,bx,cx))),
        y0=Math.max(0,Math.floor(Math.min(ay,by,cy))),y1=Math.min(H-1,Math.ceil(Math.max(ay,by,cy)));
  const ds=vy/det,dt=-uy/det;
  for(let y=y0;y<=y1;y++){
   let s=((x0+.5-ax)*vy-(y+.5-ay)*vx)/det,h=(ux*(y+.5-ay)-uy*(x0+.5-ax))/det;
   for(let x=x0;x<=x1;x++,s+=ds,h+=dt){
    if(s<-.000002||h<-.000002||s+h>1.000002)continue;
    const index=y*W+x,dep=az+(bz-az)*s+(cz-az)*h;
    if(dep<z[index]-.000001)continue;
    z[index]=dep;grp[index]=group;
    let speck=true;
    if(snow){
     // The exposed horizontal surfaces wear powder; seams and dirty lower
     // surfaces let some original material through without coating walls.
     const patch=((x>>3)*13+(y>>2)*19+((x+y)>>4)*7)%43;
     speck=patch>=4;
    }
    out[index]=speck?ink:plain
   }
  }
 }
 // A contour pass: no edges on triangulation diagonals, no painted drop shadows or lighting bloom.
 const pen=m.night?[24,36,37]:[65,64,55];
 const rw=Math.max(1,Math.round(W*.0026));
 // Transparent space cannot have an ink contour. Test only the conservative projected bounds.
 const xmin=Math.max(rw,Math.floor(left)),xmax=Math.min(W-rw,Math.ceil(right)+1);
 const ymin=Math.max(rw,Math.floor(top)),ymax=Math.min(H-rw,Math.ceil(bottom)+1);
 for(let y=ymin;y<ymax;y++){
  if(staged&&y%32===0)yield;
  const row=y*W;
  for(let i=row+xmin;i<row+xmax;i++){
   if(!grp[i])continue;
   let a=0;
   for(let q=0;q<4;q++){
    const j=i+(q===0?-rw:q===1?rw:q===2?-W*rw:W*rw);
    if(!grp[j])a=Math.max(a,.93);
    else if(z[i]-z[j]>.046)a=Math.max(a,.42);
    else if(grp[i]!==grp[j]&&z[i]>z[j])a=Math.max(a,.23)
   }
   if(m.wet&&grp[i]===2&&a<.02&&((i-row)%11===y%11)&&y%7===0&&grp[i+rw*2]===2&&grp[i-W*rw*2]===2)sample.push(i-row,y);
   if(a)for(let k=0;k<3;k++)img.data[i*4+k]=img.data[i*4+k]*(1-a)+pen[k]*a
  }
 }
 g.putImageData(img,0,0);
 let area=W*H;for(const el of cache.values())area+=el.width*el.height;
 for(const [id,el] of cache){if(area<9e6)break;area-=el.width*el.height;cache.delete(id)}
 if(sample.length)rainSites.set(canvas,sample);
 cache.set(key,canvas);return canvas
}
const sizeFor=(unit:number)=>Math.max(240,Math.min(540,Math.ceil(unit*1.9*2.1/60)*60));
export function preheat(v:number,unit:number,angle:number,tilt:number,m:Mood){
 raster(Math.min(2048,v),angle,tilt,sizeFor(unit),m)
}
export function house(g:CanvasRenderingContext2D,value:number,x:number,y:number,unit:number,angle:number,tilt:number,m:Mood,detail=false,scale=1){
 const v=Math.min(2048,value),w=unit*1.9*scale;
 // A pulse changes the display scale only, never the raster cache key.
 const c=raster(v,angle,tilt,detail?Math.min(1000,Math.round(w*1.78)):sizeFor(unit),m);
 g.imageSmoothingEnabled=true;g.imageSmoothingQuality=detail?'high':'medium';g.drawImage(c,x-w*.5,y-w*.67,w,w);
 const sites=rainSites.get(c);
 if(!sites?.length)return;
 const n=sites.length>>1,points:number[][]=[];
 for(let i=0;i<Math.min(n,12);i++){
  const q=2*Math.floor((i+.45)*n/Math.min(n,12));
  points.push([x+w*(sites[q]/c.width-.5),y+w*(sites[q+1]/c.height-.67)])
 }
 return points
}



