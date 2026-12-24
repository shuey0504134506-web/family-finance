import {Children,isValidElement,useState,type ReactNode} from 'react';
import {useOpenSection} from './SectionPages';
import {directorySearch} from './directorySearch';
export function Directory({children,admin=false}:{children:ReactNode;admin?:boolean}){
  const [open]=useOpenSection();
  const [query,search]=useState('');
  const {groups,matches}=directorySearch(admin,query);
  const items=Children.toArray(children).filter(x=>isValidElement<{id:string;title:string}>(x));
  if(open)return <div className="acc-list">{children}</div>;
  const visible=items.filter(item=>matches(item.props));
  return <div className="stack settings-directory">
    <input type="search" className="input" aria-label="חיפוש בהגדרות" placeholder={admin?'חיפוש בכלי הניהול':'חיפוש בהגדרות'} value={query} onChange={e=>search(e.target.value)}/>
    {!visible.length&&<div role="status">אין תוצאות. <button className="link-btn" onClick={()=>search('')}>ניקוי החיפוש</button></div>}
    {[...groups,['נוסף',...items.map(x=>x.props.id).filter(id=>!groups.some(g=>g.includes(id)))]].map(([label,...ids])=>{
      const rows=ids.flatMap(id=>visible.filter(x=>x.props.id===id));
      return rows.length?<section key={label}><h2 className="subhead">{label}</h2><div className="acc-list">{rows}</div></section>:null;
    })}
  </div>;
}
