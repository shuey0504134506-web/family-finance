import {useState} from 'react';

export function CategoryBubbles({items,value,change,compact=false,clearable=false}:{
  items:readonly {id:string;name:string}[];
  value:string;
  change:(id:string)=>void;
  compact?:boolean;
  clearable?:boolean;
}){
  const [open,set]=useState(false);
  const current=items.find(c=>c.id===value);
  return <div className="category-bubbles" role="group" aria-label="קטגוריה">
    {compact&&<button type="button" className="chip-option" aria-expanded={open}
      onClick={()=>set(!open)}>{current?.name||'בחירת קטגוריה'} ▾</button>}
    {(!compact||open)&&items.map(c=><button key={c.id} type="button" className="chip-option"
      aria-pressed={c.id===value} onClick={()=>{change(clearable&&value===c.id?'':c.id);set(false);}}>{c.name}</button>)}
  </div>;
}
