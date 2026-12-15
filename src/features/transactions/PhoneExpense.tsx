import {phoneDefaults} from '../../services/phoneDefaults';
import {useCategories} from '../../hooks/useCategories';
import {useEffect, useState} from 'react';
import {getFunctions, httpsCallable} from 'firebase/functions';
import {app,auth} from '../../firebase/config';
import type {Category} from '../../domain/types';
import {useAiActionAccess} from '../../services/aiService';
import {useReadyAuth} from '../auth/AuthContext';

type Ticket={pin?:string;did:string;until?:number;dry?:boolean;linked?:boolean;last?:string};
const call=async (uid:string,data:unknown)=>{
  if(auth.currentUser?.uid!==uid)throw Error();
  const result=await httpsCallable<unknown,Ticket>(getFunctions(app,'europe-west1'),'phoneTicket')(data);
  if(auth.currentUser?.uid!==uid)throw Error();
  return result.data;
};
export function PhoneSettings({uid}:{uid:string}){
  return <PhoneExpense key={uid} uid={uid} standalone/>;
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
export function PhoneExpense({uid,standalone=false}:{uid:string;standalone?:boolean}) {
  const [ticket,setTicket]=useState<Ticket|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,notify]=useState('');
  const [consent,approve]=useState(false);
  const [open,setOpen]=useState(standalone);
  const [disconnect,setDisconnect]=useState(false);
  useEffect(()=>{
    if(!open||busy||ticket)return;
    let active=true;
    void call(uid,{status:true}).then(r=>{if(active)setTicket(r);}).catch(()=>{if(active)notify('לא ניתן לאמת את מצב הקו.');});
    return ()=>{active=false;};
  },[open,busy,ticket,uid]);
  useEffect(()=>{
    if(!ticket?.until)return;
    const timer=setTimeout(()=>setTicket(null),Math.max(0,ticket.until-Date.now()));
    return ()=>clearTimeout(timer);
  },[ticket]);
  async function request(cancel:boolean){
    if(busy)return;
    setBusy(true);notify('');
    try {
      const r=await call(uid,cancel?{cancel:true}:{consent,defaults:phoneDefaults()});
      setTicket(cancel?null:r);setDisconnect(false);
      if(cancel){approve(false);notify('המספר נותק והקוד בוטל.');}
    }catch(e){notify((e as {code?:string}).code==='functions/already-exists'?'המספר כבר משויך. יש לנתק אותו בחשבון הקודם.':cancel?'הביטול לא אומת. אין לאשר את השיחה.':'לא ניתן להפיק קוד כעת.');}
    finally{setBusy(false);}
  }
  const form=<div className="stack">
    <a className="btn btn-secondary" href="tel:0772293354"><bdi>077-229-3354</bdi></a>
    <strong>מקישים את הקוד רק פעם אחת. בשיחות הבאות מאותו מספר לא צריך קוד נוסף.</strong>
    <ol style={{paddingInlineStart:'1.3em'}}>
      <li>אשרו הקלטה והפיקו קוד. חייגו מהטלפון האישי עם מספר גלוי והקישו את הקוד פעם אחת.</li>
      <li>הקישו 1 להקלטה. אפשר לומר כמה פעולות בהקלטה אחת. למשל, הוצאתי 50 שקל במכולת במזומן בקטגוריה מזון ושילמתי 80 שקל בתחנת הדלק באשראי בקטגוריה תחבורה. בסיום הקישו סולמית (#).</li>
      <li>אמרו את שם הקטגוריה. אם לא ציינתם אמצעי תשלום, הקו ישתמש בברירת המחדל הרגילה שהגדרתם למשק הבית. אפשר לומר גם משימה להתקשר לבנק, חוב מצרכים לדוד שלוש ביצים, חוב כספי לדוד עשרה שקלים או תוסיף לרשימת קניות חלב, ביצים וגבינה.</li>
      <li>הקשיבו לתמלול ולפירוט. הקישו 1 פעם אחת לאישור כל הפעולות, 2 להקלטה מחדש או 3 לביטול. אם חסרים פרטים, 1 ישמור את הפעולות המלאות וישלח רק את החסרות להשלמה במרכז ההודעות.</li>
    </ol>
    {ticket?.linked&&<p role="status">הקו פעיל למספר שמסתיים בספרות <bdi>{ticket.last}</bdi>. <a href={'tel:'+ticket.did}>{ticket.did}</a></p>}
    {ticket?.pin?<div role="status" className="stack">
      <p>הקוד תקף לחמש דקות ולשימוש אחד. אל תשתפו אותו.</p>
      <a href={'tel:'+ticket.did}>{ticket.did}</a><strong dir="ltr">{ticket.pin}</strong>
      <button type="button" className="btn btn-secondary" onClick={()=>setTicket(null)}>בדיקת השיוך</button>
    </div>:!ticket?.linked&&<>
      <p>אחרי ההפעלה הקו יזהה את המספר ללא קוד עד לניתוק או ביטול הרשאה. כל מי שמתקשר מהמספר יוכל לרשום הוצאות.</p>
      <label className="check-row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>approve(e.target.checked)}/>
        אני מסכים להקלטה בימות המשיח לתמלול באמצעות Groq ולניתוח התמלול ושמות הקטגוריות באמצעות ספקי ה־AI של המערכת. עותקים עשויים להישמר גם לאחר ביטול.</label>
      <button type="button" className="btn btn-primary" disabled={busy||!consent} onClick={()=>void request(false)}>הפקת קוד חד־פעמי</button>
    </>}
    {disconnect?<><button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>void request(true)}>אישור ניתוק המספר וביטול הקוד</button>
    <button type="button" className="link-btn" onClick={()=>setDisconnect(false)}>ביטול</button></>:
    <button className="link-btn" type="button" disabled={busy} onClick={()=>setDisconnect(true)}>ניתוק מספר או ביטול קוד</button>}
    <p role="status">{message}</p>
  </div>;
  return standalone?form:<details className="card" onToggle={e=>setOpen(e.currentTarget.open)}><summary>רישום פעולות בטלפון</summary>{open&&form}</details>;
}

export type PhoneDraft={kind?:string;title?:string;direction?:string;amountText:string;counterparty:string;categoryId:string;payment:string;date:string};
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
    <p>הפעולה עדיין לא נשמרה.</p><time>{draft.date}</time>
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
