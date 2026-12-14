import {chromium,webkit,devices}from'@playwright/test';
import{createServer}from'node:http';import{readFileSync as read,writeFileSync as write}from'node:fs';
import{createHash}from'node:crypto';import{strict as a}from'node:assert';
const html=read('proof/BUCTMaker-0.6.8.html'),apk=read('public/buctmaker-android.apk');
const s=createServer((req,r)=>{
 const n=new URL(req.url,'http://localhost').pathname.split('/').at(-1);
 if(n==='buctmaker-android.apk'){r.setHeader('Content-Type','application/vnd.android.package-archive');r.end(apk);return}
 if(['sw.js','manifest.json','icon-180.png','icon-192.png','icon-512.png'].includes(n)){
  r.setHeader('Content-Type',n.endsWith('.js')?'application/javascript':n.endsWith('.json')?'application/json':'image/png');r.end(read('public/'+n));return
 }
 r.setHeader('Content-Type','text/html; charset=utf-8');r.end(html);
});await new Promise(r=>s.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+s.address().port+'/buctmaker/',out={},errors=[];
const bs={webkit:await webkit.launch(),chromium:await chromium.launch({executablePath:process.env.CHROME,args:['--disable-dev-shm-usage']})};
const sample=(p)=>p.evaluate(()=>{
 const pages=['#campus','.scenery-layer'].map(s=>document.querySelector(s));
 return pages.map(c=>c.toDataURL('image/png'))
});
try{
 for(const [kind,o] of [['webkit',devices['iPhone 15']],['chromium',devices['Pixel 7']]]){
  const p=await bs[kind].newPage({...o,deviceScaleFactor:1,reducedMotion:'no-preference',acceptDownloads:true});
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
   const k='buctmaker-siji2:';localStorage.setItem(k+'ambient','0');localStorage.setItem(k+'sound','0');localStorage.setItem(k+'weather','off');sessionStorage.setItem(k+'started','1');
  });
  await p.goto(url);await p.locator('#campus[data-motion=rest]').waitFor();
  await p.waitForFunction(()=>{
   const c=document.querySelector('.scenery-layer');if(!c||c.width<320)return false;
   const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=4)if(d[i]>120)return true;return false
  });
  await p.waitForTimeout(180);
  const p1=await sample(p);await p.waitForTimeout(440);const p2=await sample(p);
  a.ok(p1[0]===p2[0],'street animation never re-rasterizes board');a.notEqual(p1[1],p2[1],'overlay actually drew new frames');
  a.ok(p2[1].length>1000);
  await p.screenshot({path:'proof/scenery-'+kind+'.png'});
  const v0=await p.locator('#campus').getAttribute('data-board');
  await p.getByRole('button',{name:'棋盘右转'}).tap();
  await p.locator('#campus[data-view="1"][data-motion=rest]').waitFor();
  await p.waitForTimeout(140);const p3=await sample(p);a.notEqual(p3[0],p2[0]);a.notEqual(p3[1],p2[1]);
  a.equal(v0,await p.locator('#campus').getAttribute('data-board'));
  await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});
  const hidden=await sample(p);await p.waitForTimeout(260);a.deepEqual(await sample(p),hidden);
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForTimeout(220);a.notEqual((await sample(p))[1],hidden[1]);
  const settings=p.getByRole('button',{name:'打开设置'});
  await settings.click();const menu=p.locator('#settings-popover');await menu.waitFor();
  const dl=menu.locator('a[href$=".apk"]');
  a.equal(await dl.count(),kind==='chromium'?1:0);
  if(kind==='chromium'){
   await p.waitForTimeout(250);
   const [d]=await Promise.all([p.waitForEvent('download'),dl.click()]);
   a.equal(d.suggestedFilename(),'叠个北化-Android.apk');
   a.deepEqual(read(await d.path()),apk)
  }
  const reduced=menu.getByRole('button',{name:'减少动态'});
  if(await reduced.count()===0){await settings.click();await menu.waitFor()}
  await reduced.click();await p.locator('.scenery-layer').waitFor({state:'detached'});
  out[kind]={sceneRepaint:true,terrainUnchanged:true,rotates:true,hiddenPauses:true,reducedPauses:true,showsApk:kind==='chromium'};
  await p.close()
 }
 a.deepEqual(errors,[]);
 console.log(JSON.stringify(out));write('proof/live-068.json',JSON.stringify({out,errors,html:createHash('sha256').update(html).digest('hex'),apk:createHash('sha256').update(apk).digest('hex')},null,2));
}finally{await Promise.all(Object.values(bs).map(b=>b.close()));s.close()}
