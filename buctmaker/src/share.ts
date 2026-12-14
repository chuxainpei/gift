import {drawTable} from './scene/walk';
import {house,type Mood} from './scene/mesh';
import type {Frame} from './game/almanac';
import {galleryLayout} from './Board';import {displayHeights,isTall} from './scene/modelTuning';import {modelAt} from './cities/buct';
// Original 29×29 matrix provided by the owner. Payload: https://pkusi.com/buctmaker
// Preserve module geometry and a full four-module white quiet zone on every side.
const rows=[534418815,273919553,391832413,391944029,391293533,272738113,534074751,2011136,224830047,247278021,174394395,10256322,121796960,102660579,175519141,362040864,351540714,151090635,349762723,138304609,282181624,1151251,534301527,272826641,391365114,390341008,391858749,273853346,532683731];
const dateNames={spring:'春',summer:'夏',autumn:'秋',winter:'冬'};
const light={morning:'清晨',noon:'正午',afternoon:'午后',sunset:'日落',twilight:'薄暮',night:'夜晚',dawn:'破晓'};
type Card={board:number[];score:number;moves:number;seen:number;value:number;name:string;labels:boolean;guide:boolean;rotation:number;sky:Frame};
export function poster(o:Card){
 const {sky,guide}=o,night=sky.night;
 const mood:Mood={season:sky.season,night,snow:sky.kind==='snow',wet:sky.kind==='rain',off:sky.kind==='off'};
 const c=document.createElement('canvas');c.width=1440;c.height=1800;
 const g=c.getContext('2d')!;
 const paper=night?'#223636':'#f6f3e8',ink=night?'#f6ecd7':'#273f35',muted=night?'#b5c7b9':'#65735e',
   accent=night?'#f3b08b':'#a34d36',hair=night?'#55736a':'#c9cdb8',stub=night?'#2b4540':'#e7eddd';
 const rect=(x:number,y:number,w:number,h:number,f:string)=>{g.fillStyle=f;g.fillRect(x,y,w,h)};
 const circle=(x:number,y:number,r:number,f:string)=>{g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=f;g.fill()};
 const text=(s:string,x:number,y:number,size:number,color=ink,weight=600,align:CanvasTextAlign='left')=>{
  g.font=weight+' '+size+'px Outfit,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';g.fillStyle=color;g.textAlign=align;g.fillText(s,x,y)
 };
 const rule=(y:number)=>{rect(78,y,1284,2,hair);circle(78,y+1,4,muted);circle(1362,y+1,4,muted)};
 rect(0,0,1440,1800,paper);
 for(let y=294;y<1340;y+=29)for(let x=56;x<1400;x+=29)circle(x,y,1.16,hair);
 g.strokeStyle=hair;g.lineWidth=2;g.strokeRect(35,35,1370,1730);
 // Chinese title and a seasonal square seal. No extraneous attribution or host label.
 text('叠个北化',83,198,102,ink,750);
 g.strokeStyle=accent;g.lineWidth=4;g.beginPath();g.roundRect(524,100,57,62,10);g.stroke();
 text(dateNames[sky.season],552.5,148,40,accent,700,'center');
 text(guide?'建筑图鉴':'校园合成记',1360,180,41,muted,550,'right');
 rule(251);
 // Hand-drawn skyline ornament. The actual game state is redrawn, not cropped
 // out of a device screenshot. Zoom, finger pan and menu states cannot cut it off.
 circle(1175,398,81,night?'#ffe4a3':'#ed986f');
 if(night)circle(1141,375,69,paper);
 const cloud=(x:number,y:number,k:number)=>{
  g.save();g.translate(x,y);g.scale(k,k);g.fillStyle=night?'#354d47':'#fffdf5';g.strokeStyle=hair;g.lineWidth=2.8;
  g.beginPath();g.moveTo(-118,0);g.quadraticCurveTo(-101,-30,-60,-24);g.bezierCurveTo(-46,-68,-1,-64,15,-38);g.quadraticCurveTo(57,-58,72,-18);g.quadraticCurveTo(108,-21,119,0);g.closePath();g.fill();g.stroke();
  g.fillStyle=hair;g.fillRect(-78,15,83,2);g.fillRect(26,15,55,2);g.restore()
 };
 cloud(1235,457,.96);cloud(211,459,.87);
 if(!night){for(const [x,y] of [[310,358],[378,387],[255,343]]){g.beginPath();g.moveTo(x-22,y-5);g.quadraticCurveTo(x-6,y-8,x,y+5);g.quadraticCurveTo(x+11,y-11,x+22,y-11);g.strokeStyle=muted;g.lineWidth=4;g.stroke()}}
 else for(const [x,y]of [[212,379],[322,349],[390,449],[1022,375],[1318,343]]){rect(x-8,y,17,3,'#f5d68d');rect(x-1,y-7,3,17,'#f5d68d')}
 const plate=document.createElement('canvas');plate.width=1360;plate.height=940;
 drawTable(plate.getContext('2d')!,{...mood,width:1360,height:940,board:guide?galleryLayout:o.board,rotation:o.rotation,labels:o.labels,guide,zoom:.975});
 g.drawImage(plate,40,353);
 text(sky.kind==='off'?'四季校园':dateNames[sky.season]+'季 · '+light[sky.phase],720,1313,33,muted,550,'center');
 rect(36,1367,1368,397,stub);
 for(let x=51;x<1395;x+=22)rect(x,1366,12,2,muted);
 circle(35,1367,17,paper);circle(1405,1367,17,paper);
 text(guide?'收录建筑':'本局得分',88,1468,36,muted);
 const num=guide?'11':o.score.toLocaleString('en-US');
 text(num,83,1604,Math.min(126,Math.floor(860/num.length)),ink,700);
 text((guide?'图鉴':o.moves.toLocaleString('en-US')+' 步')+'  ·  已发现 '+o.seen+' / 11',88,1700,34,muted,500);
 // An enlarged collectible building, separate from the miniature of the entire board.
 const unit=isTall(o.value)?151:185;
 house(g,o.value,800,1515+unit*.44*(displayHeights[modelAt(o.value)]??.4),unit,Math.atan2(9,12),.49,mood,true);
 text(o.name,800,1700,37,ink,650,'center');
 const qx=1050,qy=1395,d=8;rect(qx,qy,d*37,d*37,'#fff');
 for(let y=0;y<29;y++)for(let x=0;x<29;x++)if(rows[y]>>>28-x&1)rect(qx+(x+4)*d,qy+(y+4)*d,d,d,'#1c322a');
 text('扫码来玩',qx+d*18.5,1740,32,ink,600,'center');
 return c
}
// File-only sharing keeps Photos' “Save Image” action available on Apple devices.
// iPad can have a desktop UA; app WebViews can replace the UA entirely.
function handheld(){
 const {userAgent,platform,maxTouchPoints,vendor}=navigator;
 const id=userAgent+' '+platform;
 return /iPhone|iPad|iPod|Android/i.test(id)||maxTouchPoints>0&&
  (/Macintosh|MacIntel/i.test(id)||/Apple/i.test(vendor)||CSS.supports('-webkit-touch-callout','default'))
}
function imageFile(src:string,name:string){
 if(!navigator.share||!navigator.canShare||!window.File)return;
 try{
  const bytes=atob(src.slice(src.indexOf(',')+1)),data=new Uint8Array(bytes.length);
  for(let i=0;i<data.length;i++)data[i]=bytes.charCodeAt(i);
  const jpeg=src.startsWith('data:image/jpeg;');
  const file=new File([data],name+(jpeg?'.jpg':'.png'),{type:jpeg?'image/jpeg':'image/png'});
  const share={files:[file]};
  if(navigator.canShare(share))return share
 }catch{/* Unsupported file API: keep the full-resolution image available. */}
}
async function send(data:ShareData){
 try{await navigator.share(data);return true}
 catch(e){return (e as DOMException)?.name==='AbortError'} // Don't re-open anything after Cancel.
}
function preview(src:string,share?:ShareData){
 const box=document.createElement('dialog'),im=document.createElement('img'),bar=document.createElement('div');
 const caption=document.createElement('strong'),close=document.createElement('button');
 box.id='photo-preview';box.setAttribute('aria-label','保存校园明信片');
 box.style.cssText='padding:12px;text-align:center;max-width:calc(100vw - 20px);';
 bar.style.cssText='display:flex;align-items:center;gap:8px;justify-content:space-between;margin:0 0 8px';
 caption.textContent='长按图片保存到相册';
 close.textContent='完成';close.className='solid';close.onclick=()=>box.close();
 bar.append(caption,close);
 im.src=src;im.alt='叠个北化 · 校园明信片';
 im.style.cssText='display:block;width:100%;height:auto;max-width:calc(80vh - 94px);max-width:calc(80dvh - 94px);margin:auto;border-radius:6px;-webkit-touch-callout:default;-webkit-user-select:auto;user-select:auto;touch-action:auto';
 box.append(bar,im);
 if(share){
  const retry=document.createElement('button');
  retry.textContent='打开系统分享';retry.className='plain';retry.style.marginTop='9px';
  retry.onclick=async()=>{if(await send(share))box.close()};
  box.append(retry)
 }
 box.onclose=()=>box.remove();box.onclick=e=>{if(e.target===box)box.close()};
 document.body.append(box);box.showModal()
}
export async function saveCard(o:Card){
 const name='叠个北化-'+(o.guide?'建筑图鉴':o.score+'分');
 if(handheld()){
  // Do not await fonts, toBlob, fetch or a frame before share: older Safari
  // needs the file and navigator.share() inside the original tap handler.
  const c=poster(o),src=c.toDataURL('image/jpeg',.96);c.width=c.height=0;
  if(!src.startsWith('data:image/'))throw Error('IMAGE');
  const data=imageFile(src,name);
  if(data&&navigator.userActivation?.isActive!==false&&await send(data))return;
  preview(src,data);return
 }
 await document.fonts.ready;
 const c=poster(o),blob=await new Promise<Blob|null>(ok=>c.toBlob(ok,'image/png'));if(!blob)throw Error('PNG');
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name+'.png';
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000+1000)
}
