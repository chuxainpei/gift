import {chromium,webkit,devices}from'@playwright/test';
import{strict as a}from'node:assert';import{readFileSync as read,writeFileSync as write}from'node:fs';import{createServer}from'node:http';
const name='buctmaker-install-shell-v1',entry='/buctmaker/',html=read('proof/BUCTMaker-0.6.8.html','utf8');
let marker='one';
const server=createServer((q,r)=>{
 const path=new URL(q.url,'http://localhost').pathname;
 if(path===entry||path===entry+'index.html'){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});r.end(html.replace('<html lang="zh-CN"','<html data-proof="'+marker+'" lang="zh-CN"'));return}
 if(/^\/buctmaker\/(sw\.js|manifest\.json|icon-(180|192|512)\.png)$/.test(path)){const f=path.split('/').at(-1);r.writeHead(200,{'Content-Type':f.endsWith('.png')?'image/png':f.endsWith('.js')?'application/javascript':'application/json'});r.end(read('public/'+f));return}
 r.writeHead(200,{'Content-Type':'text/html'});r.end('<!doctype html><title>Outside scope</title>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const b=await chromium.launch({headless:true,executablePath:process.env.CHROME,args:['--disable-dev-shm-usage']});const out={errors:[]};
try{
 const profile=await b.newContext({...devices['Pixel 7'],deviceScaleFactor:1});const page=await profile.newPage();
 page.on('pageerror',e=>out.errors.push(e.message));
 await page.goto(origin+entry);
 await page.locator('#campus[data-motion=rest]').waitFor();
 await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/buctmaker/sw.js'));
 const c=await page.context().newCDPSession(page);
 const errors=(await c.send('Page.getInstallabilityErrors')).installabilityErrors;a.deepEqual(errors,[]);
 const pwa=await page.evaluate(async()=>({scope:(await navigator.serviceWorker.ready).scope,manifest:await(await fetch('manifest.json')).json(),touchIcon:document.querySelector('[rel=apple-touch-icon]').href}));
 a.equal(pwa.scope,origin+entry);a.equal(pwa.manifest.display,'standalone');
 a.equal(pwa.manifest.start_url,entry);a.equal(pwa.manifest.name,'叠个北化');a.match(pwa.touchIcon,/icon-180.png$/);
 await page.evaluate(async pair=>{const c=await caches.open(pair[0]);await c.put('/separate-cache',new Response('safe'));},['pwa-other-scope-data']);
 const before=await page.locator('#campus').getAttribute('data-board');
 await page.getByRole('button',{name:'开始游戏',exact:true}).tap();
 for(const k of ['ArrowRight','ArrowDown','ArrowLeft','ArrowUp']){
  await page.keyboard.press(k);if(await page.locator('#campus').getAttribute('data-board')!==before)break
 }
 await page.waitForFunction(b=>document.querySelector('#campus')?.dataset.board!==b,before);
 const last=await page.locator('#campus').getAttribute('data-board');
 await page.locator('.folio[data-stored=true]').waitFor();
 a.notEqual(last,before);out.network={status:'same-origin camera intact', last};
 marker='two';await page.reload();await page.locator('html[data-proof=two]').waitFor({state:'attached'});
 await page.locator('#campus[data-motion=rest]').waitFor();
 a.equal(await page.locator('#campus').getAttribute('data-board'),last);
 await page.context().setOffline(true);
 // A new launch can still open the game and its local save without a network.
 const offline=await page.context().newPage();await offline.goto(origin+entry);await offline.locator('html[data-proof=two]').waitFor({state:'attached'});
 await offline.locator('#campus[data-motion=rest]').waitFor();a.equal(await offline.locator('#campus').getAttribute('data-board'),last);
 a.equal(await offline.evaluate(async()=>await caches.has('pwa-other-scope-data')),true);
 out.offline={board:last,updated:true,pwa};out.installabilityErrors=errors;
 await page.context().setOffline(false);
 await offline.goto(origin+'/outside/');a.equal(await offline.title(),'Outside scope');
 a.equal(await offline.evaluate(()=>!!navigator.serviceWorker.controller),false);
 a.deepEqual(out.errors,[]);await page.close();await offline.close();

 const wk=await webkit.launch();try{
  const p=await wk.newPage({...devices['iPhone 15'],deviceScaleFactor:1});
  await p.goto(origin+entry);
  await p.locator('#campus[data-motion=rest]').waitFor();
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/buctmaker/sw.js'));
  const i=await p.evaluate(async()=>({
   touch:document.querySelector('[rel=apple-touch-icon]').getAttribute('sizes'),mode:document.querySelector('[name=apple-mobile-web-app-capable]').content,
   img:(await createImageBitmap(await(await fetch('icon-180.png')).blob())).width,scope:(await navigator.serviceWorker.ready).scope}));
  a.deepEqual(i,{touch:'180x180',mode:'yes',img:180,scope:origin+entry});out.webkit=i
 }finally{await wk.close()}
 console.log(JSON.stringify(out));write('proof/pwa-068.json',JSON.stringify(out,null,2));
}finally{await b.close();server.close()}
