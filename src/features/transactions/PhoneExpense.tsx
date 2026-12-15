import {phoneDefaults} from '../../services/phoneDefaults';
import {useCategories} from '../../hooks/useCategories';
import {useEffect, useState} from 'react';
import {getFunctions, httpsCallable} from 'firebase/functions';
import {app,auth} from '../../firebase/config';
import type {Category} from '../../domain/types';
import {useAiActionAccess} from '../../services/aiService';
import {useReadyAuth} from '../auth/AuthContext';

type Ticket={pending?:boolean;lines?:{id:string;last:string;phone?:string}[];pin?:string;did:string;until?:number;dry?:boolean;linked?:boolean;last?:string};
const call=async (uid:string,data:unknown)=>{
  if(auth.currentUser?.uid!==uid)throw Error();
  const result=await httpsCallable<unknown,Ticket>(getFunctions(app,'europe-west1'),'phoneTicket')(data);
  if(auth.currentUser?.uid!==uid)throw Error();
  return result.data;
};
export function PhoneSettings({uid}:{uid:string}){
  return <PhoneExpense key={uid} uid={uid}/>;
}
export function PhoneAccess(){
  const {user}=useReadyAuth();
  const allowed=useAiActionAccess(user.uid,(user as {offlineOnly?:boolean}).offlineOnly===true);
  return allowed?<PhoneSettings key={user.uid} uid={user.uid}/>:<p role="status">נדרשת הרשאה ליצירת פעולות באמצעות AI.</p>;
}
function CategoryField({categories,value,change,income}:{income:boolean;categories:Category[];value:string;change:(v:string)=>void}){
  return <label>קטגוריה
    <select className="input" required value={value} onChange={e=>change(e.target.value)}>
      <option value="">בחירת קטגוריה</option>
      {categories.filter(c=>c.type===(income?'income':'expense')&&c.active&&c.scope==='household').map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  </label>;
}
export function PhoneExpense({uid}:{uid:string}) {
  const [ticket,setTicket]=useState<Ticket|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,notify]=useState('');
  const [consent,approve]=useState(false);
  const [disconnect,setDisconnect]=useState('');
  useEffect(()=>{
    if(busy)return;
    let active=true;
    let timer:number|undefined;
    async function refresh(){
      try{
        const r=await call(uid,{status:true});
        if(!active)return;
        setTicket(old=>r.pending&&old?.pin&&old.until===r.until?{...r,pin:old.pin}:r);
        if(r.pending)timer=window.setTimeout(refresh,7000);
      }catch{
        if(active)notify('לא ניתן לאמת את מצב הקו.');
      }
    }
    if(!ticket)void refresh();
    else if(ticket.pending)timer=window.setTimeout(refresh,Math.min(7000,Math.max(500,(ticket.until??Date.now()+7000)-Date.now())));
    return ()=>{active=false;window.clearTimeout(timer);};
  },[busy,ticket,uid]);
  async function request(mode:'issue'|'cancelCode'|'disconnect'|'refresh'){
    if(busy)return;
    setBusy(true);notify('');
    try{
      if(mode==='issue'){
        const r=await call(uid,{consent,additional:true,defaults:phoneDefaults()});
        setTicket(r);approve(false);
      }else{
        if(mode==='disconnect')await call(uid,{cancel:true,lineId:disconnect});
        if(mode==='cancelCode')await call(uid,{cancelCode:true});
        const r=await call(uid,{status:true});
        setTicket(old=>r.pending&&old?.pin&&old.until===r.until?{...r,pin:old.pin}:r);
        if(mode==='disconnect')notify('המספר נותק והקוד בוטל.');
      }
      setDisconnect('');
    }catch{
      notify(mode==='issue'?'לא ניתן להפיק קוד כעת.':'לא ניתן לאמת את מצב הקו.');
    }finally{setBusy(false);}
  }
  return <div className="stack">
    <a className="btn btn-secondary" href="tel:0772293354"><bdi>077-229-3354</bdi></a>
    <section className="stack" aria-live="polite">
      <h3 className="subhead">מספרים מחוברים</h3>
      {ticket&&!ticket.linked&&<p className="muted">עדיין אין מספר מחובר לחשבון הזה.</p>}
      {ticket?.lines?.map(line=><div key={line.id} className="card stack">
        <div style={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:'0.5rem'}}>
          <span className="chip tone-income">מחובר</span>
          <strong dir="ltr" translate="no">{line.phone?.replace(/^(0[0-9]{1,2})([0-9]{3})([0-9]{4})$/,'$1-$2-$3')??'•••-•••-'+line.last}</strong>
        </div>
        {!line.phone&&<small>המספר המלא יוצג אחרי השיחה הבאה ממנו.</small>}
        {disconnect===line.id?<><button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>void request('disconnect')}>אישור ניתוק המספר וביטול הקוד</button>
          <button className="link-btn" type="button" onClick={()=>setDisconnect('')}>ביטול</button></>:
          <button type="button" className="link-btn" disabled={busy} onClick={()=>setDisconnect(line.id)}>ניתוק המספר</button>}
      </div>)}
    </section>
    <h3 className="subhead">{ticket?.linked?'חיבור מספר נוסף':'חיבור מספר טלפון'}</h3>
    <strong>מקישים את הקוד רק פעם אחת. בשיחות הבאות מאותו מספר לא צריך קוד נוסף.</strong>
    <p>הפיקו קוד כאן והתקשרו לקו מהמספר החדש עם זיהוי מתקשר גלוי. הקשת הקוד תחבר את המספר לחשבון הזה ותשאיר את שאר המספרים מחוברים.</p>
    {ticket?.pin?<div className="card stack" role="status">
      <strong style={{fontSize:'1.35rem',textAlign:'center',overflowWrap:'anywhere'}} translate="no" dir="ltr">{ticket.pin}</strong>
      <p>הקוד תקף לחמש דקות ולשימוש אחד. אל תשתפו אותו.</p>
    </div>:ticket&&<>
      {ticket.pending&&<p>הפקת קוד חדש תבטל את הקוד הקודם.</p>}
      <p>כל מי שמתקשר ממספר מחובר יוכל להוסיף פעולות למשק הבית.</p>
      <label className="check-row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>approve(e.target.checked)}/>
        אני מסכים להקלטה בימות המשיח לתמלול באמצעות Groq ולניתוח התמלול ושמות הקטגוריות באמצעות ספקי ה־AI של המערכת. עותקים עשויים להישמר גם לאחר ביטול.</label>
      <button type="button" className="btn btn-primary" disabled={busy||!consent} onClick={()=>void request('issue')}>{ticket.linked?'הפקת קוד למספר נוסף':'הפקת קוד חד־פעמי'}</button>
    </>}
    {ticket?.pending&&<button type="button" className="link-btn" disabled={busy} onClick={()=>void request('cancelCode')}>ביטול הקוד</button>}
    <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>void request('refresh')}>בדיקת השיוך</button>
    <p role="status">{message}</p>
    <ol style={{paddingInlineStart:'1.3em'}}>
      <li>אשרו הקלטה והפיקו קוד. חייגו מהטלפון האישי עם מספר גלוי והקישו את הקוד פעם אחת.</li>
      <li>הקישו 1 להקלטה. אפשר לומר כמה פעולות בהקלטה אחת. למשל, הוצאתי 50 שקל במכולת במזומן בקטגוריה מזון ושילמתי 80 שקל בתחנת הדלק באשראי בקטגוריה תחבורה. בסיום הקישו סולמית (#).</li>
      <li>אמרו את שם הקטגוריה. אם לא ציינתם אמצעי תשלום, הקו ישתמש בברירת המחדל הרגילה שהגדרתם למשק הבית. אפשר לומר גם משימה להתקשר לבנק, חוב מצרכים לדוד שלוש ביצים, חוב כספי לדוד עשרה שקלים או תוסיף לרשימת קניות חלב, ביצים וגבינה.</li>
      <li>אפשר לציין תאריך לכל פעולה, למשל אתמול, לפני שלושה ימים או בכ״ה בכסלו. בלי תאריך תירשם הפעולה להיום לפי שעון ישראל.</li>
      <li>הקשיבו לתמלול ולפירוט. הקישו 1 פעם אחת לאישור כל הפעולות, 2 להקלטה מחדש או 3 לביטול. אם חסרים פרטים, 1 ישמור את הפעולות המלאות וישלח רק את החסרות להשלמה במרכז ההודעות.</li>
    </ol>
  </div>;
}

export type PhoneDraft={datedTask?:boolean;kind?:string;title?:string;direction?:string;amountText:string;counterparty:string;categoryId:string;payment:string;date:string};
export function PhoneCorrection({uid,id,draft}:{uid:string;id:string;draft:PhoneDraft}){
  const {categories}=useCategories(uid);
  const [data,set]=useState({kind:'expense',title:'',direction:'',...draft});
  const goods=data.kind==='goods';
  const list=data.kind==='task'||data.kind==='shopping';
  const [busy,wait]=useState(false);
  const [error,report]=useState(false);
  const [discard,ask]=useState(false);
  const change=(key:keyof PhoneDraft,v:string)=>set(old=>({...old,[key]:v}));
  async function resolve(remove:boolean){
    if(busy)return;
    wait(true);report(false);
    try{await call(uid,{...data,resolve:id,discard:remove,amountText:data.amountText.replace(',','.')});}
    catch{report(true);wait(false);}
  }
  return <form className="stack" onSubmit={e=>{e.preventDefault();void resolve(false);}}>
    <p>הפעולה עדיין לא נשמרה.</p>
    {(!list||(data.kind==='task'&&data.datedTask))&&<>
      {!data.date&&<p role="status">התאריך לא ברור. יש לבחור תאריך לפני השמירה.</p>}
      <label>{data.kind==='task'?'תאריך התזכורת':'תאריך'}
        <input type="date" className="input" required value={data.date} onChange={e=>change('date',e.target.value)}/>
      </label>
    </>}
    <label>סוג פעולה<select className="input" value={data.kind} onChange={e=>set({...data,kind:e.target.value,categoryId:''})}>
      <option value="expense">הוצאה</option><option value="income">הכנסה</option><option value="debt">חוב כספי</option><option value="goods">מצרכים / חפצים</option><option value="standing">הוראת קבע</option><option value="task">משימה</option><option value="shopping">רשימת קניות</option>
    </select></label>
    {list?<label>תיאור<input className="input" required maxLength={data.kind==='task'?200:120} value={data.title} onChange={e=>change('title',e.target.value)}/></label>:<>
    {goods?<label>תיאור<input className="input" required maxLength={1000} value={data.title} onChange={e=>change('title',e.target.value)}/></label>:<label>סכום בשקלים<input className="input" inputMode="decimal" required pattern="[0-9]{1,6}([.,][0-9]{1,2})?" value={data.amountText} onChange={e=>change('amountText',e.target.value)}/></label>}
    <label>שם העסק או האדם<input className="input" required maxLength={goods||data.kind==='debt'?80:100} value={data.counterparty} onChange={e=>change('counterparty',e.target.value)}/></label>
    {goods||data.kind==='debt'?<label>כיוון החוב<select required className="input" value={data.direction} onChange={e=>change('direction',e.target.value)}>
      <option value="">בחירה</option><option value="owe">אני חייב</option><option value="owed">חייבים לי</option></select></label>:
    <CategoryField income={data.kind==='income'} categories={categories} value={data.categoryId} change={v=>change('categoryId',v)}/>}
    {!goods&&<label>אמצעי תשלום<select required className="input" value={data.payment} onChange={e=>change('payment',e.target.value)}>
      <option value="">בחירת אמצעי תשלום</option><option value="cash">מזומן</option><option value="direct">דיירקט</option><option value="credit">אשראי</option><option value="transfer">העברה</option><option value="check">שיק</option>
    </select></label>}
    </>}
    <button type="submit" className="btn btn-primary" disabled={busy||(goods?(!data.title.trim()||!data.counterparty.trim()):list?!data.title.trim():!data.counterparty.trim()||!(Number(data.amountText.replace(',','.'))>0))}>אישור ושמירת הפעולה</button>
    {discard?<><button disabled={busy} type="button" className="btn btn-secondary" onClick={()=>void resolve(true)}>מחיקת הטיוטה ללא רישום</button>
    <button type="button" className="link-btn" onClick={()=>ask(false)}>ביטול</button></>:<button type="button" disabled={busy} className="link-btn" onClick={()=>ask(true)}>מחיקת טיוטה</button>}
    {error&&<p role="alert">לא ניתן לעדכן את הטיוטה. בדקו את החיבור ואת הפרטים.</p>}
  </form>;
}
