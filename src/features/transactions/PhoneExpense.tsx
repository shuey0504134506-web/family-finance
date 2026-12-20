import {phoneDefaults} from '../../services/phoneDefaults';
import {useCategories} from '../../hooks/useCategories';
import {useEffect, useRef, useState} from 'react';
import {getFunctions, httpsCallable} from 'firebase/functions';
import {app,auth} from '../../firebase/config';
import type {Category} from '../../domain/types';
import {useEngines} from '../settings/AiEngines';
import {useReadyAuth} from '../auth/AuthContext';
import {pairingStillPending,reconcilePairingStatus,withoutPairingCode} from './phonePairingStatus';

type Ticket={pending?:boolean;lines?:{id:string;last:string;phone?:string}[];pin?:string;did:string;until?:number;dry?:boolean;linked?:boolean;last?:string;guided?:boolean;audio?:string};
const call=async (uid:string,data:unknown,timeout?:number)=>{
  if(auth.currentUser?.uid!==uid)throw Error();
  const result=await httpsCallable<unknown,Ticket>(getFunctions(app,'europe-west1'),'phoneTicket',timeout===undefined?undefined:{timeout})(data);
  if(auth.currentUser?.uid!==uid)throw Error();
  return result.data;
};
const readPairingStatus=(uid:string)=>call(uid,{status:true},15_000);
const pairingStatusError='לא ניתן לאמת את מצב הקו.';

export function PhoneSettings({uid}:{uid:string}){
  return <PhoneExpense key={uid} uid={uid}/>;
}
export function PhoneAccess(){
  const {user}=useReadyAuth();
  const allowed=useEngines()?.providers.includes('groq');
  return allowed?<PhoneSettings key={user.uid} uid={user.uid}/>:<p role="status">יש להוסיף מפתח Groq בהגדרות תחת מנועי AI.</p>;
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
  const requestInFlight=useRef(false);
  const expiry=ticket?.pending?ticket.until:undefined;
  useEffect(()=>{
    if(!expiry)return;
    const expire=()=>setTicket(old=>old?.until===expiry?withoutPairingCode(old):old);
    const timer=window.setTimeout(expire,Math.max(0,expiry-Date.now()));
    return ()=>window.clearTimeout(timer);
  },[expiry]);
  useEffect(()=>{
    if(busy)return;
    let active=true;
    let timer:number|undefined;
    function schedule(){
      if(!pairingStillPending(ticket,Date.now()))return;
      timer=window.setTimeout(refresh,7_000);
    }
    async function refresh(){
      try{
        const r=await readPairingStatus(uid);
        if(!active)return;
        setTicket(old=>reconcilePairingStatus(old,r,Date.now()));
        notify(old=>old===pairingStatusError?'':old);
      }catch{
        if(!active)return;
        notify(pairingStatusError);
        schedule();
      }
    }
    if(!ticket)void refresh();
    else schedule();
    return ()=>{active=false;window.clearTimeout(timer);};
  },[busy,ticket,uid]);
  async function request(mode:'issue'|'cancelCode'|'disconnect'|'refresh'){
    if(requestInFlight.current)return;
    requestInFlight.current=true;
    setBusy(true);notify('');
    try{
      if(mode==='issue'){
        const r=await call(uid,{consent,additional:true,defaults:phoneDefaults()});
        setTicket(pairingStillPending(r,Date.now())?r:withoutPairingCode(r));
        approve(false);
      }else{
        if(mode==='disconnect')await call(uid,{cancel:true,lineId:disconnect});
        if(mode==='cancelCode')await call(uid,{cancelCode:true});
        if(mode!=='refresh')setTicket(old=>old&&withoutPairingCode(old));
        const r=await readPairingStatus(uid);
        setTicket(old=>reconcilePairingStatus(old,r,Date.now()));
        if(mode==='disconnect')notify('המספר נותק והקוד בוטל.');
      }
      setDisconnect('');
    }catch{
      notify(mode==='issue'?'לא ניתן להפיק קוד כעת.':pairingStatusError);
    }finally{requestInFlight.current=false;setBusy(false);}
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
      <p>כל מי שמתקשר ממספר מחובר יוכל להוסיף פעולות ולשמוע את יתרת משק הבית והתנועות האחרונות ללא קוד נוסף.</p>
      <label className="check-row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>approve(e.target.checked)}/>
        {ticket.guided?'אני מסכים לשמירת הקלטות בימות המשיח ולתמלול באמצעות Groq אחרי אישור בטלפון לצורך שמירה אוטומטית. עותקים עשויים להישמר גם לאחר ביטול.':'אני מסכים להקלטה בימות המשיח לתמלול באמצעות Groq ולניתוח התמלול ושמות הקטגוריות באמצעות ספקי ה־AI של המערכת. עותקים עשויים להישמר גם לאחר ביטול.'}</label>
      <button type="button" className="btn btn-primary" disabled={busy||!consent} onClick={()=>void request('issue')}>{ticket.linked?'הפקת קוד למספר נוסף':'הפקת קוד חד־פעמי'}</button>
    </>}
    {ticket?.pending&&<button type="button" className="link-btn" disabled={busy} onClick={()=>void request('cancelCode')}>ביטול הקוד</button>}
    <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>void request('refresh')}>בדיקת השיוך</button>
    <p role="status">{message}</p>
    {ticket?.guided?<ol style={{paddingInlineStart:'1.3em'}}>
      <li>הפיקו קוד חד־פעמי וחייגו ממספר גלוי. בשיחות הבאות מהמספר המחובר אפשר לבחור פעולה מיד.</li>
      <li>הקישו 1 להוספת פעולה ובחרו את הסוג. הזינו סכום במקשים והקליטו את הפרטים לפי ההנחיות. סיימו כל הקלטה בסולמית.</li>
      <li>הקישו 1 לאישור. אפשר לנתק מיד. הפעולה תישמר אוטומטית אחרי התמלול. אם חסר פרט או שהזיהוי אינו ברור, תקבלו הודעה להשלמה עם ההקלטות.</li>
      <li>הקישו 2 ליתרת תנועות משק הבית בחודש הנוכחי, 3 להוצאות אחרונות או 4 להכנסות אחרונות.</li>
    </ol>:<ol style={{paddingInlineStart:'1.3em'}}>
      <li>אשרו הקלטה והפיקו קוד. חייגו מהטלפון האישי עם מספר גלוי והקישו את הקוד פעם אחת.</li>
      <li>הקישו 1 להקלטה. אפשר לומר כמה פעולות בהקלטה אחת. למשל, הוצאתי 50 שקל במכולת במזומן בקטגוריה מזון ושילמתי 80 שקל בתחנת הדלק באשראי בקטגוריה תחבורה. בסיום הקישו סולמית (#).</li>
      <li>אמרו את שם הקטגוריה. אם לא ציינתם אמצעי תשלום, הקו ישתמש בברירת המחדל הרגילה שהגדרתם למשק הבית. אפשר לומר גם משימה להתקשר לבנק, חוב מצרכים לדוד שלוש ביצים, חוב כספי לדוד עשרה שקלים או תוסיף לרשימת קניות חלב, ביצים וגבינה.</li>
      <li>הקשיבו לתמלול ולפירוט. הקישו 1 פעם אחת לאישור כל הפעולות, 2 להקלטה מחדש או 3 לביטול. אם חסרים פרטים, 1 ישמור את הפעולות המלאות וישלח רק את החסרות להשלמה במרכז ההודעות.</li>
    </ol>}
  </div>;
}

const recordingLabels={
  counterparty:'שם העסק או האדם',category:'קטגוריה',title:'תיאור הפעולה',
} as const;
const recordingButtons={
  counterparty:'טעינת הקלטה של שם העסק או האדם',category:'טעינת הקלטה של קטגוריה',
  title:'טעינת הקלטה של תיאור הפעולה',
} as const;
type RecordingField=keyof typeof recordingLabels;
export type PhoneDraft={recordings?:Partial<Record<RecordingField,string>>;kind?:string;title?:string;direction?:string;amountText:string;counterparty:string;categoryId:string;payment:string;date:string};
export function PhoneCorrection({uid,id,draft}:{uid:string;id:string;draft:PhoneDraft}){
  const {categories}=useCategories(uid);
  const [data,set]=useState({kind:'expense',title:'',direction:'',...draft});
  const goods=data.kind==='goods';
  const list=data.kind==='task'||data.kind==='shopping';
  const [busy,wait]=useState(false);
  const [error,report]=useState(false);
  const [discard,ask]=useState(false);
  const [recording,setRecording]=useState<{field:RecordingField;blob:Blob}|null>(null);
  const [audioUrl,setAudioUrl]=useState('');
  const [loadingRecording,setLoadingRecording]=useState(false);
  const [recordingError,setRecordingError]=useState(false);
  useEffect(()=>{
    if(!recording)return;
    const url=URL.createObjectURL(recording.blob);
    setAudioUrl(url);
    return ()=>URL.revokeObjectURL(url);
  },[recording]);
  async function loadRecording(field:RecordingField){
    setLoadingRecording(true);setRecordingError(false);
    try{
      const {audio}=await call(uid,{playRecording:id,field});
      if(!audio)throw Error();
      const bytes=Uint8Array.from(atob(audio),c=>c.charCodeAt(0));
      setRecording({field,blob:new Blob([bytes],{type:'audio/wav'})});
    }catch{setRecordingError(true);}
    finally{setLoadingRecording(false);}
  }
  const change=(key:keyof PhoneDraft,v:string)=>set(old=>({...old,[key]:v}));
  async function resolve(remove:boolean){
    if(busy)return;
    wait(true);report(false);
    try{
      const {kind,title,direction,amountText,counterparty,categoryId,payment}=data;
      await call(uid,{kind,title,direction,amountText:amountText.replace(',','.'),counterparty,
        categoryId,payment,resolve:id,discard:remove});
    }
    catch{report(true);wait(false);}
  }
  return <form className="stack" onSubmit={e=>{e.preventDefault();void resolve(false);}}>
    <p>הפעולה עדיין לא נשמרה.</p><time>{draft.date}</time>
    {draft.recordings&&<div className="stack">
      {(Object.keys(recordingLabels) as RecordingField[]).filter(field=>draft.recordings?.[field]).map(field=>
        <button key={field} type="button" className="btn btn-secondary" disabled={busy||loadingRecording}
          onClick={()=>void loadRecording(field)}>{recordingButtons[field]}</button>)}
      {recording&&audioUrl&&<audio key={audioUrl} controls src={audioUrl} style={{maxWidth:'100%'}}
        aria-label={recordingLabels[recording.field]}/>}
      {loadingRecording&&<p role="status">ההקלטה נטענת.</p>}
      {recordingError&&<p role="alert">לא ניתן לטעון את ההקלטה.</p>}
    </div>}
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
