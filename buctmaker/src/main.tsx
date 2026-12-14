import {useState,useEffect,useRef,useLayoutEffect,type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';import {inflateSync} from 'fflate';
import {ArrowLeft,ArrowRight,BookOpen,Glasses,Wind,Check,ChevronRight,Cloud,CloudFog,CloudRain,CloudSnow,CloudOff,History,Menu,Minus,Moon,Plus,RotateCcw,RotateCw,Settings2,Sun,Undo2,X,RefreshCcw,Map as MapIcon,Download,CheckCircle2,Volume2,VolumeX} from 'lucide-react';
import {cities,validatePacks} from './cities/packs';
import {type Save,browserStorage,readSave,freshCity} from './game/storage';
import {browserDatabase,IndexedDbRepository,type GameRepository,type BattleRecord} from './game/repository';
import {useArrowKeys,useGame} from './game/useGame';
import {type Weather} from './game/weather';
import {models} from './scene/mesh';
import {Board,Mini,Study} from './Board';
import {WeatherLayer,type WeatherContact} from './scene/weatherEffects';
import {SettingsPopover} from './SettingsPopover';import {mark} from './mark';import {useCampusSound} from './game/ambience';import {saveCard} from './share';
import './lettering.css';import './folio.css';import {weatherDeck,period,calm,seasonNames,phaseNames} from './game/almanac';import {previousGame} from './game/previous';
// The portable build has the same stylesheet as dist, compressed with the model codec.
const css=document.getElementById('folio-style')?.textContent;
if(css){const el=document.createElement('style');el.textContent=new TextDecoder().decode(inflateSync(Uint8Array.from(atob(css),b=>b.charCodeAt(0))));document.head.appendChild(el)}
validatePacks(cities,Object.keys(models));
const university=cities[0], names=university.buildings;
const labels:Record<Weather,string>={clear:'晴',rain:'雨',snow:'雪',fog:'雾',cloudy:'多云',off:'关'};
const icons:Record<Weather,ReactNode>={clear:<Sun/>,rain:<CloudRain/>,snow:<CloudSnow/>,fog:<CloudFog/>,cloudy:<Cloud/>,off:<CloudOff/>};
function pref(k:string,fallback:string){try{return localStorage.getItem('buctmaker-siji2:'+k)??fallback}catch{return fallback}}
function setPref(k:string,v:string){try{localStorage.setItem('buctmaker-siji2:'+k,v)}catch{/* ephemeral storage */}}
function Frame({title,close,children,large=false}:{title:string;close:()=>void;children:ReactNode;large?:boolean}){
 const el=useRef<HTMLDialogElement>(null);
 const onClose=useRef(close);onClose.current=close;
 useLayoutEffect(()=>{const box=el.current!;const cancel=(e:Event)=>{e.preventDefault();onClose.current()};box.addEventListener('cancel',cancel);box.showModal();return()=>{box.removeEventListener('cancel',cancel);box.close()}},[]);
 return <dialog ref={el} aria-label={title} className={large?'expanded':''} onClick={e=>{if(e.target===e.currentTarget)close()}}>
 <div className="modal-pad"><div className="modal-head"><span className="caption">{title}</span><button className="icon" aria-label="关闭" onClick={close}><X/></button></div>{children}</div></dialog>
}
const entered='buctmaker-siji2:started';
function inSession(){try{return location.hash==='#atlas'||sessionStorage.getItem(entered)==='1'}catch{return location.hash==='#atlas'}}
function Boot(){
 const [repo]=useState(()=>new IndexedDbRepository(['buct'],browserDatabase(),browserStorage(),undefined,'zh-CN'));
 const [ready,give]=useState<{save:Save;initialSound:boolean}|null>(null);
 useEffect(()=>{
  let live=true;
  repo.load().catch(()=>readSave(browserStorage(),['buct'],'zh-CN')).then(async s=>{
   let firstGame=false;
   if(!s.cities.buct){
    const previous=await previousGame();
    s.cities.buct=previous??freshCity();
    if(!previous){firstGame=true;s.showLabels??=false}
   }
   s.city='buct';s.locale='zh-CN';
   void document.fonts.load('650 23px Outfit','0123456789').catch(()=>{});
   if(live){
    const sound=pref('sound','');
    const initialSound=sound!=='0';
    if(firstGame&&sound==='')setPref('sound','1');
    give({save:s,initialSound})
   }
  });return ()=>{live=false;repo.close()}
 },[repo]);
 return ready?<Game data={ready.save} repo={repo} initialSound={ready.initialSound}/>:<main className="loading" role="status">正在加载棋盘…</main>
}
function Game({data,repo,initialSound}:{data:Save;repo:GameRepository;initialSound:boolean}){
 const [started,enter]=useState(inSession),[settled,settle]=useState(false);
 const [forecast,showForecast]=useState(false),[gust,stir]=useState(0);
 const weatherUI=useRef<HTMLDivElement>(null),contact=useRef<WeatherContact>({roofs:[],ponds:[],unit:0});
 const [deck]=useState(()=>weatherDeck());
 const [sky,setSky]=useState(()=>pref('weather','on')==='off'?calm:deck());
 const {season,kind:weather,night}=sky,auto=weather!=='off';
 useEffect(()=>{if(!auto)return;const id=setTimeout(()=>setSky(deck()),period);return()=>clearTimeout(id)},[auto,deck,sky]);
 useEffect(()=>{
  if(!forecast)return;
  const closeForecast=(e:PointerEvent)=>{if(!e.composedPath().includes(weatherUI.current!))showForecast(false)};
  const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){showForecast(false);weatherUI.current?.querySelector('button')?.focus()}};
  document.addEventListener('pointerdown',closeForecast,true);document.addEventListener('keydown',esc);
  return()=>{document.removeEventListener('pointerdown',closeForecast,true);document.removeEventListener('keydown',esc)}
 },[forecast]);
 const toggleAtmosphere=()=>{setPref('weather',auto?'off':'on');setSky(auto?calm:deck())};
 const game=useGame(data,repo),{current,modal,setModal,stored,highest,next}=game;
 const {run,session}=current;
 useLayoutEffect(()=>{
  const root=document.documentElement,value=night?'dark':'light';
  root.dataset.theme=root.style.colorScheme=value;
  const folio=document.querySelector('.folio');
  const paper=(folio&&getComputedStyle(folio).getPropertyValue('--sky-tone').trim())||(night?'#263c47':'#f6f3e9');
  root.style.setProperty('--viewport-paper',paper);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content',paper)
 },[night,weather,season,sky.phase]);
 const [guide,setGuide]=useState(location.hash==='#atlas'),[zoom,zset]=useState(100);
 const [focus,setFocus]=useState(2048);
 const [history,list]=useState<BattleRecord[]>([]);
 const [sound,setSound]=useState(initialSound);
 const [toast,say]=useState('');
 const [wind,toggleWind]=useState(()=>pref('ambient','1')==='1');
 const audio=useCampusSound(sky,wind,sound,started);
 const recoverSound=()=>{if(!audio.retry())say('当前浏览器无法播放声音')};
 const begin=()=>{
  if(started||!settled)return;
  audio.unlock(true);
  try{sessionStorage.setItem(entered,'1')}catch{/* The game also works in a private tab. */}
  enter(true)
 };
 const currentBook=typeof modal==='object'&&modal?modal:null;
 const mood={season,night,snow:weather==='snow',wet:weather==='rain',off:!auto},isFinished=!guide&&run.status!=='playing',seen=current.discovered.length;
 const zoomTo=(n:number)=>zset(Math.min(185,Math.max(65,Math.round(n*100))));
 const zoomBy=(steps:number)=>zset(z=>Math.min(185,Math.max(65,z+steps*5)));
 const setTab=(show:boolean)=>{showForecast(false);setGuide(show);zset(100);setModal(null);if(show)setFocus(2048);location.hash=show?'atlas':'play'};
 const enabled=started&&settled&&!guide&&!modal&&!isFinished;
 useArrowKeys(enabled,game.play,game.boardRotationStep);
 const quick=(value:number)=>{setFocus(Math.min(value,2048));game.inspect(value)};
 const step=(n:number)=>{const i=names.findIndex(b=>b.value===Math.min(currentBook?.value||focus,2048));quick(names[(i+11+n)%11].value)};
 useEffect(()=>{const hash=()=>setGuide(location.hash==='#atlas');window.addEventListener('hashchange',hash);return()=>window.removeEventListener('hashchange',hash)},[]);
 useEffect(()=>{if(modal==='history')repo.history().then(list).catch(()=>list([]))},[modal,repo]);
 useEffect(()=>{if(!toast)return;const id=setTimeout(()=>say(''),2100);return()=>clearTimeout(id)},[toast]);
 useEffect(()=>{
  if(!modal)return;
  const k=(e:KeyboardEvent)=>{if(!currentBook||e.target instanceof HTMLCanvasElement||(e.target as HTMLElement)?.closest('.turntable'))return;
   if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}};
  window.addEventListener('keydown',k);return()=>window.removeEventListener('keydown',k)
 });
 useLayoutEffect(()=>{if(game.events.length)audio.move(game.events.find(e=>e.merged)?.value||0)},[game.events]);
 const gate=!guide&&!started;
 const skyName=auto?`${seasonNames[season]} · ${phaseNames[sky.phase]} · ${labels[weather]}`:'天气已暂停';
 const start=<button type="button" className="solid" id="start-game" disabled={!settled} onClick={begin}>
  <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 4.8a2 2 0 0 1 3-1.73l12.4 7.2a2 2 0 0 1 0 3.46L8 20.93a2 2 0 0 1-3-1.73Z"/></svg>
  开始游戏</button>;
 const close=()=>setModal(null);
 const restore=()=>{zset(100);const pos=game.boardRotationStep;if(pos!==0){const n=pos>4?8-pos:pos;for(let i=0;i<n;i++)game.rotateBoard(pos>4?1:-1)}};
 const undo=<button className="undo" disabled={!run.undo} onClick={game.doUndo} aria-label="撤回上一步"><Undo2/>撤回</button>;
 const turnLeft=<button aria-label="棋盘左转" onClick={()=>game.rotateBoard(-1)}><RotateCcw/></button>;
 const turnRight=<button aria-label="棋盘右转" onClick={()=>game.rotateBoard(1)}><RotateCw/></button>;
 const plate=names.find(b=>b.value===Math.min(2048,guide?focus:highest))??names[0];
 function savePicture(){
  void saveCard({board:run.board,score:run.score,moves:session.moves,seen,value:plate.value,name:plate.name['zh-CN'],
   labels:game.showLabels,guide,rotation:game.boardRotationStep,sky}).catch(()=>say('当前浏览器无法导出图片'))
 }
 return <div className={'folio '+(guide?'guide':'play')+' sky-'+weather} data-stage={gate?'ready':'play'} data-phase={sky.phase} data-ambient={wind?'on':'off'} data-still={game.reduced?'true':'false'} data-season={season} data-climate={weather} data-night={String(night)} data-zoom={zoom} data-stored={String(stored)}>
 <header className="topbar"><div className="identity"><img alt="" src={mark}/><h1>叠个北化</h1></div>
 <nav className="tabs" aria-label="主要页面"><button aria-current={!guide?'page':undefined} onClick={()=>setTab(false)}>棋盘</button><button aria-current={guide?'page':undefined} onClick={()=>setTab(true)}>建筑图鉴</button><button onClick={()=>setModal('history')}>对局记录</button></nav>
 <div className="toptools"><button id="how" className="plain" onClick={()=>setModal('help')} aria-label="玩法说明"><BookOpen/>玩法说明</button><button className="solid new" onClick={()=>setModal('restart')}><RefreshCcw/>新一局</button><button className="icon settings" aria-label="打开设置" aria-haspopup="dialog" aria-expanded={modal==='settings'} aria-controls={modal==='settings'?'settings-popover':undefined} onClick={()=>{showForecast(false);modal==='settings'?close():setModal('settings')}}><Settings2 className="wide-only"/><Menu className="small-only"/></button></div></header>
 <main className="stage"><section className="folio-panel">
 {!guide?<div className="scoring"><div><span>得分</span><strong id="score" data-length={String(run.score).length}>{run.score.toLocaleString('en-US')}</strong></div><div><span>个人最佳</span><strong id="best" data-length={String(current.best).length}>{current.best.toLocaleString('en-US')}</strong></div><div><span>步数</span><strong id="moves">{session.moves}</strong></div></div>:<div className="guide-header"><span>已发现 <b>{seen}</b> / 11</span><span>建筑图鉴</span></div>}
 {gate?null:!guide?<section className="destination"><div className="section-label">已发现 <span>{seen} / 11</span></div>
 <button className="discovery" onClick={()=>quick(plate.value)}><Mini mood={mood} value={plate.value}/><span><strong>{plate.name['zh-CN']}</strong><small>{plate.value}</small></span><ChevronRight/></button>
 <div className="meter" aria-hidden="true">{names.map(n=><i key={n.value} className={current.discovered.includes(n.value)?'done':''}/>)}</div>
 <div className="next">{next?'下一座：'+next.name['zh-CN']:'十一座建筑已全部发现'}</div></section>:
 <section className="index-list"><div className="section-label">建筑目录 <span>11</span></div><div className="landmarks">{names.map(n=><button key={n.value} data-landmark={n.value} className={focus===n.value?'chosen':''} onClick={()=>quick(n.value)}><em>{n.value}</em>{n.name['zh-CN']}<ChevronRight/></button>)}</div></section>}
 {!gate&&<div className="panel-actions">{guide?<button className="solid" onClick={()=>setTab(false)}><MapIcon/>回到这一局</button>:<>{undo}<button id="toGallery" onClick={()=>setTab(true)}><BookOpen/>图鉴</button></>}</div>}
 </section>
 <section className="map-area" aria-label="校园地图">
 <div className="map-tools">
 <div className="sky-control" ref={weatherUI}>
 <button id="weather-toggle" className="weather-master" type="button" aria-label="天气与季节" title={skyName} aria-expanded={forecast} aria-controls={forecast?'sky-panel':undefined} data-live={auto} onClick={()=>showForecast(!forecast)}>{night&&weather==='clear'?<Moon/>:icons[weather]}</button>
 {forecast&&<section className="sky-panel" id="sky-panel" aria-label="天气与季节"><h2>{skyName}</h2>
 <p>{auto?'每分钟自动变换，季节、光线和声音一起变化。':'开启后，校园会随四季和昼夜变化。'}</p>
 <div><button type="button" aria-pressed={auto} onClick={toggleAtmosphere}>{auto?'暂停天气':'开启天气'}</button>
 {auto&&<button type="button" onClick={()=>{stir(v=>v+1);if(started)audio.gust();showForecast(false);weatherUI.current?.querySelector('button')?.focus();say(weather==='rain'?'风吹斜了雨丝':weather==='snow'?'风卷起了雪花':'校园里刮过一阵风')}}><Wind/>吹一阵风</button>}</div></section>}
 </div>
 <button id="labels-toggle" type="button" className="label-master" aria-label="模型下方数字" aria-controls="campus" aria-pressed={game.showLabels} title={game.showLabels?'隐藏模型下方数字':'显示模型下方数字'} onClick={game.toggleLabels}><Glasses aria-hidden="true"/></button><i/>
 <button aria-label="缩小" onClick={()=>zoomBy(-1)} disabled={zoom===65}><Minus/></button><button className="percent" aria-label={zoom+'% 缩放复位'} onClick={()=>zset(100)}>{zoom}%</button><button aria-label="放大" onClick={()=>zoomBy(1)} disabled={zoom===185}><Plus/></button>
 </div>
 <button className="needle" aria-label="恢复视角和缩放" onClick={restore}><CompassFace angle={game.boardRotationStep*45}/></button>
 <div className="axes"><i/><i/><i/><i/></div>
 <div className="sky-caption">{auto&&<span key={skyName}>{skyName}</span>}{started&&audio.blocked&&<button type="button" id="audio-retry" onTouchEnd={recoverSound} onClick={recoverSound}><Volume2/>点按开启声音</button>}</div>
 <div className="canvas-slot">{auto&&<WeatherLayer kind={weather} season={season} phase={sky.phase} night={night} gust={gust} paused={game.reduced||!settled} frameReady={settled} contact={contact}/>}
 <Board contact={contact} onPaint={()=>settle(true)} playable={enabled} game={game} mood={mood} guide={guide} focus={focus} zoom={zoom/100} onZoom={zoomBy} onScale={zoomTo} select={quick}/>
 </div>
 {!gate&&<div className="hint">{guide?'点选建筑，拖动旋转':'单指滑动合成，双指缩放'}</div>}
 {gate?start:<div className="board-dock"><div className="turnbar">{turnLeft}<span>{guide?'旋转地图':'旋转棋盘'}</span>{turnRight}<i/><button className="camera" aria-label="存图，导出校园明信片" onClick={savePicture}><Download/>存图</button>
 {!guide&&<><i/>{undo}</>}</div>
 {guide?<div className="mobile-index"><button aria-label="图鉴上一座" onClick={()=>setFocus(names[(names.indexOf(plate)+10)%11].value)}><ArrowLeft/></button><button data-landmark={plate.value} className="which" onClick={()=>quick(plate.value)}><Mini mood={mood} value={plate.value}/><span>{plate.name['zh-CN']}<small>{plate.value}</small></span><ChevronRight/></button><button aria-label="图鉴下一座" onClick={()=>setFocus(names[(names.indexOf(plate)+1)%11].value)}><ArrowRight/></button></div>:next&&<div className="phone-next"><button onClick={()=>quick(plate.value)}><Mini mood={mood} value={plate.value}/><span><small>已发现 · {seen} / 11</small>{plate.name['zh-CN']}</span></button><ArrowRight/><button onClick={()=>quick(next.value)}><Mini mood={mood} value={next.value}/><span><small>下一座 · {next.value}</small>{next.name['zh-CN']}</span></button></div>}
 </div>}
 {!gate&&isFinished&&!modal&&<div className="outcome"><div><img src={mark} alt=""/><h2>{run.status==='won'?'昌平图书馆，落成！':'这一局已完成'}</h2><p>{run.score} 分 · {session.moves} 步</p><div className="buttons">{run.status==='won'?<button className="solid" onClick={game.keepBuilding}>继续合成</button>:undo}<button onClick={()=>setModal('restart')}>重新开始</button><button onClick={()=>setTab(true)}>看图鉴</button></div></div></div>}
 </section></main>
 {stored===false&&<div role="status" className="toast">存档不可用，退出可能丢失进度</div>}
 <div className="sr" aria-live="polite">{game.announcement}</div>{toast&&<div role="status" className="toast">{toast}</div>}
 {currentBook&&<Frame title={'建筑图鉴  /  '+('0'+Math.log2(Math.min(2048,currentBook.value))).slice(-2)+'  ·  11'} close={close} large>
 <h2>{currentBook.name['zh-CN']}</h2><Study key={currentBook.model} value={currentBook.value} mood={mood}/>
 <div className="captioned"><strong>{currentBook.value}</strong><span>{current.discovered.includes(Math.min(2048,currentBook.value))?'已发现':'图鉴预览'}</span></div>
 
 <div className="book-arrows"><button onClick={()=>step(-1)}><ArrowLeft/>上一座</button><button onClick={()=>step(1)}>下一座<ArrowRight/></button></div>
 </Frame>}
 {modal==='history'&&<Frame title="对局记录" close={close}><h2>校园足迹</h2><div className="history">
 {history.length?history.map(v=><div key={v.id}><History/><span>{new Date(v.endedAt??v.startedAt).toLocaleDateString('zh-CN')} · {v.moves} 步<br/>{v.outcome==='won'?'抵达图书馆':v.outcome==='lost'?'已结束':'重新开局'}</span><b>{v.score} 分</b></div>):<p>还没有结束的对局。当前这一局已经走了 {session.moves} 步。</p>}</div></Frame>}
 {modal==='restart'&&<Frame title="新一局" close={close}><h2>{game.pendingMode?'切换玩法并重开？':'重新开局？'}</h2><p>本局 {run.score} 分、{session.moves} 步会记入对局记录。保留历史最佳和已发现的建筑。</p><div className="buttons"><button onClick={close}>取消</button><button className="solid" id="confirmRestart" onClick={()=>{game.restart();setGuide(false);zset(100);if(location.hash==='#atlas')location.hash='play'}}>确认重开</button></div></Frame>}
 {modal==='help'&&<Frame title="玩法说明" close={close}><h2>从操场到图书馆</h2><p>沿棋盘道路滑动，或按方向键、WASD。两座相同建筑相遇会合并，数值相加。合成 2048，就能见到昌平图书馆。</p><p>点建筑就能旋转查看，图鉴里可预览全部十一座。单指滑动，双指捏合缩放。点罗盘可恢复视角和大小。</p>
 <div className="buttons"><button className="solid" onClick={close}>知道了</button></div></Frame>}
 {modal==='settings'&&<SettingsPopover close={close}><h2>游戏设置</h2>
 <div className="settings-list">
 <button className="small-only" onClick={()=>setModal('history')}><History/>对局记录<ChevronRight/></button>
 <button className="small-only" onClick={()=>setModal('help')}><BookOpen/>玩法说明<ChevronRight/></button>
 <button className="small-only" onClick={()=>setModal('restart')}><RefreshCcw/>新一局<ChevronRight/></button>
 <button aria-pressed={game.showLabels} onClick={game.toggleLabels}>棋盘显示数字 {game.showLabels?<CheckCircle2/>:<span>关</span>}</button>
 <button id="ambient-toggle" aria-pressed={wind} onClick={()=>{if(started&&!wind)audio.unlock(false,true);setPref('ambient',wind?'0':'1');toggleWind(!wind)}}>环境白噪音 {wind?<Volume2/>:<VolumeX/>}</button>
 <button aria-pressed={sound} onClick={()=>{if(started&&!sound&&!audio.unlock(true,wind,true)){say('当前浏览器无法播放声音');return}setPref('sound',sound?'0':'1');setSound(!sound)}}>合成音效 {sound?<Volume2/>:<VolumeX/>}</button>
 <button aria-pressed={game.reduced} onClick={()=>game.setReduced(v=>!v)}>减少动态 {game.reduced?<CheckCircle2/>:<span>关</span>}</button>
 </div><h3>每次移动</h3><div className="buttons">{(['slide','step']as const).map(v=><button aria-pressed={game.moveMode===v} onClick={()=>game.setMoveMode(v)} key={v}>{game.moveMode===v&&<Check/>}{v==='slide'?'滑到底':'只走一格'}</button>)}</div></SettingsPopover>}
 </div>
}
function CompassFace({angle}:{angle:number}){
 return <svg viewBox="0 0 60 67" style={{transform:'rotate('+angle+'deg)'}} aria-hidden="true"><circle cx="30" cy="36" r="23" stroke="currentColor" fill="none" strokeWidth=".6"/>{Array.from({length:32},(_,i)=><path key={i} d={i%4?'M30 15v1.4':'M30 14v3.5'} stroke="currentColor" strokeWidth=".7" transform={'rotate('+(i*11.25)+' 30 36)'}/>)}<path d="m30 17 4 19-4 3-4-3Z" fill="#b4543c"/><path d="M30 55 26 36l4 2 4-2Z" fill="#527561"/><text textAnchor="middle" fill="currentColor" x="30" y="10" fontFamily="Outfit,sans-serif" fontSize="10">N</text></svg>
}
createRoot(document.getElementById('root')!).render(<Boot/>)


