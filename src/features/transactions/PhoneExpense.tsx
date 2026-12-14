import {useCategories} from '../../hooks/useCategories';
import {useEffect, useState} from 'react';
import {getFunctions, httpsCallable} from 'firebase/functions';
import {app,auth} from '../../firebase/config';
import type {Category} from '../../domain/types';

type Ticket={repeat:boolean;pin:string;did:string;until:number;dry:boolean};
export function PhoneSettings({uid}:{uid:string}){
  const {categories}=useCategories(uid);
  return <PhoneExpense key={uid} uid={uid} categories={categories} standalone/>;
}
export function PhoneExpense({uid,categories,standalone=false}:{uid:string;categories:Category[];standalone?:boolean}) {
  const [categoryId,choose]=useState('');
  const [ticket,setTicket]=useState<Ticket|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,notify]=useState('');
  const [reusable,setReusable]=useState(false);
  const [consent,approve]=useState(false);
  useEffect(()=>{
    if(!ticket)return;
    const timer=setTimeout(()=>{setTicket(null);notify(ticket.repeat?'הקוד הוסתר ונשאר בתוקף':'תוקף הקוד הסתיים');},Math.max(0,Math.min(300000,ticket.until-Date.now())));
    return ()=>clearTimeout(timer);
  },[ticket]);
  async function request(cancel:boolean){
    if(busy||auth.currentUser?.uid!==uid)return;
    setBusy(true);notify('');
    try {
      const call=httpsCallable<unknown,Ticket>(getFunctions(app,'europe-west1'),'phoneTicket');
      const result=await call(cancel?{cancel:true}:{categoryId,consent,reusable});
      if(auth.currentUser?.uid!==uid)return;
      setTicket(cancel?null:result.data);
      if(cancel){approve(false);notify('הבקשה בוטלה. הוצאה שכבר נשמרה לא תימחק.');}
    }catch{notify(cancel?'הביטול לא אומת. אין לאשר את השיחה.':'לא ניתן להפיק קוד כעת.');}
    finally{setBusy(false);}
  }
  const form=<div className="stack">
    {ticket?<p>{ticket.dry?'ניסוי ללא שמירה. השתמשו בנתוני דוגמה בלבד.':'לאחר אישור בשיחה ההוצאה תירשם במשק הבית.'}
      {' '}חייגו <a href={'tel:'+ticket.did}>{ticket.did}</a> והקישו <bdi>{ticket.pin}</bdi>. {ticket.repeat?'קוד אישי ל־90 יום לאותה קטגוריה. שמרו אותו במקום בטוח. הקוד יוסתר בעוד חמש דקות ויבוטל אחרי שלוש טעויות.':'הקוד לשימוש אחד תוך חמש דקות.'}
    </p>:<>
      <label>קטגוריית ההוצאה
        <select value={categoryId} disabled={busy} onChange={e=>choose(e.target.value)}>
          <option value="">בחירת קטגוריה</option>
          {categories.filter(c=>c.type==='expense'&&c.active&&c.scope==='household').map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label className="check-row"><input type="checkbox" checked={reusable} disabled={busy} onChange={e=>setReusable(e.target.checked)}/>
        קוד אישי לשיחות חוזרות למשך 90 יום בקטגוריה שנבחרה. הפקת קוד מחליפה כל קוד קודם.</label>
      <label className="check-row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>approve(e.target.checked)}/>
        אני מסכים להקלטה בימות המשיח ולתמלול באמצעות Groq. עותקים עשויים להישמר גם לאחר ביטול.</label>
      <button type="button" className="btn btn-secondary" disabled={busy||!categoryId||!consent} onClick={()=>void request(false)}>{reusable?'הפקת קוד אישי':'הפקת קוד חד־פעמי'}</button>
    </>}
    <button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>void request(true)}>ביטול קוד ושיחה פעילה</button>
    <p role="status">{message}</p>
  </div>;
  return standalone ? form : <details><summary>רישום הוצאה בטלפון</summary>{form}</details>;
}

