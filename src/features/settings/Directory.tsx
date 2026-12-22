import {Children,isValidElement,useState,type ReactNode} from 'react';
import {useOpenSection} from './SectionPages';
const userGroups=[
  ['חשבון ואבטחה','account','security','lang'],
  ['הבית והעסק','mode','defaults','manage','homebg'],
  ['חיבורים','engines','phone'],
  ['מידע ופעולות רגישות','about','delete']
];
const adminGroups=[
  ['תמונת מצב','summary','activity','signups','clients'],
  ['משתמשים ופניות','approval','accounts','messages','outgoing','development'],
  ['בקרה','log']
];
const hints:Record<string,string>={
  manage:'צ׳קים, מעשרות, חישובים, גיבוי ושחזור',security:'נעילה וסיסמה',mode:'ניהול עסקים, משק בית והעברת פעולות',
  defaults:'מטבע ואמצעי תשלום',engines:'מפתחות אישיים לשירותי AI',account:'שם, דוא״ל וטלפון',
  clients:'מכשירים ועדכונים',log:'היסטוריית שינויים',approval:'הרשאות כניסה והמתנה לאישור'
};
export function Directory({children,admin=false}:{children:ReactNode;admin?:boolean}){
  const [open]=useOpenSection();
  const [query,search]=useState('');
  const groups=admin?adminGroups:userGroups;
  const items=Children.toArray(children).filter(x=>isValidElement<{id:string;title:string}>(x));
  if(open)return <div className="acc-list">{children}</div>;
  const term=query.trim().toLowerCase().replace(/[׳״'"]/g,'');
  const visible=items.filter(x=>(x.props.title+' '+(hints[x.props.id]??'')+' '+groups.find(g=>g.includes(x.props.id))?.[0]).toLowerCase().replace(/[׳״'"]/g,'').includes(term));
  return <div className="stack settings-directory">
    <input type="search" className="input" aria-label="חיפוש בהגדרות" placeholder={admin?'חיפוש בכלי הניהול':'חיפוש בהגדרות'} value={query} onChange={e=>search(e.target.value)}/>
    {!visible.length&&<div role="status">אין תוצאות. <button className="link-btn" onClick={()=>search('')}>ניקוי החיפוש</button></div>}
    {[...groups,['נוסף',...items.map(x=>x.props.id).filter(id=>!groups.some(g=>g.includes(id)))]].map(([label,...ids])=>{
      const rows=ids.flatMap(id=>visible.filter(x=>x.props.id===id));
      return rows.length?<section key={label}><h2 className="subhead">{label}</h2><div className="acc-list">{rows}</div></section>:null;
    })}
  </div>;
}
