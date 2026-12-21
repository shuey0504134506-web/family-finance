import {useLayoutEffect,useRef,useState,type TouchEvent} from 'react';
import type {Space} from '../domain/spaces';

export function useSwipe(key:string,next:Space|null,previous:Space|null,go:(space:Space)=>void){
  const [preview,set]=useState<Space|null>(null);
  const start=useRef<{x:number;y:number;face:HTMLElement;dx:number;target?:Space}>();
  const timer=useRef<number>();
  const reset=()=>{
    window.clearTimeout(timer.current);
    timer.current=undefined;
    const face=start.current?.face;
    if(face){
      face.removeAttribute('data-turn');
      face.style.removeProperty('transform');
      face.style.removeProperty('transition');
    }
    start.current=undefined;
  };
  useLayoutEffect(()=>{set(null);return reset;},[key]);
  function move(event:TouchEvent<HTMLElement>){
    const s=start.current;
    if(!s||timer.current!==undefined)return;
    if(event.touches.length!==1){reset();set(null);return;}
    const dx=event.touches[0].clientX-s.x,dy=event.touches[0].clientY-s.y;
    if(!s.target){
      if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;
      if(Math.abs(dx)<Math.abs(dy)*1.5){reset();return;}
    }
    const target=dx>0?next:previous;
    if(!target){reset();set(null);return;}
    if(target!==s.target){s.target=target;set(target);}
    s.dx=dx;
    s.face.dataset.turn=dx>0?'right':'left';
    draw(s.face,dx);
  }
  function draw(face:HTMLElement,dx:number){
    const width=face.offsetWidth;
    const ratio=Math.min(1,Math.abs(dx)/width);
    const sign=dx>0?1:-1;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const side=face.nextElementSibling as HTMLElement|null;
    const angle=reduced?0:55;
    face.style.transform=`perspective(1100px) translateX(${sign*ratio*100}%) rotateY(${sign*ratio*angle}deg)`;
    if(side?.classList.contains('space-preview')){
      side.style.transformOrigin=sign>0?'right center':'left center';
      side.style.transform=`perspective(1100px) translateX(${-sign*(1-ratio)*100}%) rotateY(${-sign*(1-ratio)*angle}deg)`;
    }
  }
  useLayoutEffect(()=>{
    const s=start.current;
    if(preview&&s)draw(s.face,s.dx);
  },[preview]);
  function finish(cancel:boolean){
    const s=start.current;
    if(!s||timer.current!==undefined)return;
    const target=s.target;
    if(!target){reset();return;}
    const commit=!cancel&&Math.abs(s.dx)>=Math.min(70,s.face.offsetWidth*.22);
    const duration=window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:210;
    const side=s.face.nextElementSibling as HTMLElement|null;
    s.face.style.transition='transform '+duration+'ms ease-out';
    if(side?.classList.contains('space-preview'))side.style.transition=s.face.style.transition;
    draw(s.face,Math.sign(s.dx)*(commit?s.face.offsetWidth:0.01));
    timer.current=window.setTimeout(()=>{
      reset();set(null);
      if(commit)go(target);
    },duration);
  }
  return {preview,handlers:{
    onTouchStart(e:TouchEvent<HTMLElement>){
      if(timer.current!==undefined)return;
      if(e.touches.length!==1){finish(true);return;}
      if((e.target as HTMLElement).closest('input,textarea,select,dialog,[contenteditable=true]'))return;
      start.current={x:e.touches[0].clientX,y:e.touches[0].clientY,dx:0,face:e.currentTarget};
    },
    onTouchMove:move,onTouchEnd:()=>finish(false),onTouchCancel:()=>finish(true)
  }};
}
