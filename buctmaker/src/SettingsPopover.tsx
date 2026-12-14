import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {Download} from 'lucide-react';
import './settings-popover.css';

// iPad desktop mode identifies as Mac. Embedded iOS views may replace Safari's UA.
function device(){
 const {userAgent,platform,vendor,maxTouchPoints}=navigator;
 const os=(navigator as Navigator&{userAgentData?:{platform?:string}}).userAgentData?.platform||'';
 const id=[userAgent,platform,os].join(' ');
 // Keep Android PWA and embedded browsers eligible; screen size and standalone
 // mode say nothing about the OS. Never infer Android from a generic touch screen.
 if(/iPhone|iPad|iPod|Macintosh|Mac OS|iOS\b/i.test(userAgent))return 'apple';
 if(/\bAndroid\b/i.test(id))return 'android';
 return /iPhone|iPad|iPod|Macintosh|MacIntel|Mac OS|macOS|iOS\b/i.test(id)
  || (maxTouchPoints>0&&(/Apple/i.test(vendor)||CSS.supports('-webkit-touch-callout','none')))?'apple':'other'
}

export function SettingsPopover({close,children}:{close:()=>void;children:ReactNode}){
 const os=device(),glass=os==='apple';
 const panel=useRef<HTMLDialogElement>(null),latest=useRef(close);
 latest.current=close;
 useLayoutEffect(()=>{
  const el=panel.current!, trigger=el.closest('.folio')?.querySelector<HTMLButtonElement>('.toptools .settings');
  const position=()=>{
   const anchor=trigger?.getBoundingClientRect();if(!anchor)return;
   const vv=window.visualViewport,x=vv?.offsetLeft??0,y=vv?.offsetTop??0;
   const width=vv?.width??window.innerWidth,height=vv?.height??window.innerHeight;
   const right=Math.max(10,x+width-anchor.right),top=Math.max(y+10,anchor.bottom+8);
   const left=Math.max(x+10,x+width-right-Math.min(268,width-20));
   el.style.setProperty('--menu-left',left+'px');
   el.style.setProperty('--menu-top',top+'px');
   el.style.setProperty('--menu-width',Math.min(268,width-20)+'px');
   el.style.setProperty('--menu-room',Math.max(96,y+height-top-11)+'px');
  };
  const dismiss=(refocus:boolean)=>{latest.current();if(refocus)trigger?.focus({preventScroll:true})};
  const outside=(event:PointerEvent)=>{
   const path=event.composedPath();
   if(path.includes(el)||(trigger&&path.includes(trigger)))return;
   if(event.target instanceof Element&&event.target.closest('#campus')){
    event.preventDefault();event.stopPropagation()
   }
   dismiss(false);
  };
  const keyboard=(event:KeyboardEvent)=>{
   if(event.key!=='Escape')return;
   event.preventDefault();event.stopPropagation();dismiss(true)
  };
  position();el.focus({preventScroll:true});
  window.addEventListener('resize',position);window.visualViewport?.addEventListener('resize',position);
  window.visualViewport?.addEventListener('scroll',position);
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('keydown',keyboard,true);
  return()=>{
   window.removeEventListener('resize',position);window.visualViewport?.removeEventListener('resize',position);
   window.visualViewport?.removeEventListener('scroll',position);
   document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',keyboard,true)
  };
 },[]);
 return <dialog open className={'settings-popover'+(glass?' apple-glass':'')} id="settings-popover" aria-label="偏好" ref={panel} tabIndex={-1}
  onPointerDown={glass?e=>{
   const el=e.currentTarget,r=el.getBoundingClientRect();
   el.style.setProperty('--shine',Math.round(e.clientX-r.left)+'px '+Math.round(e.clientY-r.top)+'px')
  }:undefined}>
  <div className="settings-popover-inner">{children}
   {os==='android'&&<a className="apk-link" href="/buctmaker/buctmaker-android.apk" download="叠个北化-Android.apk"><Download aria-hidden="true"/>下载安卓安装包</a>}
  </div>
 </dialog>
}


