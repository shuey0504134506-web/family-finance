import {businessSpace,HOUSEHOLD_SPACE} from '../../domain/spaces';
import {CategoryBubbles} from '../../components/CategoryBubbles';
import {phoneDefaults} from '../../services/phoneDefaults';
import {useCategories} from '../../hooks/useCategories';
import {useEffect, useState} from 'react';
import {getFunctions, httpsCallable} from 'firebase/functions';
import {app,auth} from '../../firebase/config';
import type {Category} from '../../domain/types';
import {isLocalAccount} from '../../services/localAccount';
import {useReadyAuth} from '../auth/AuthContext';

type Ticket={directSupported?:boolean;directLast?:string;businessDefault?:boolean;transcription?:boolean;pending?:boolean;lines?:{id:string;businessAccess?:boolean;last:string;phone?:string}[];pin?:string;did:string;until?:number;dry?:boolean;linked?:boolean;last?:string;guided?:boolean;audio?:string};
const call=async (uid:string,data:unknown)=>{
  if(auth.currentUser?.uid!==uid)throw Error();
  const result=await httpsCallable<unknown,Ticket>(getFunctions(app,'europe-west1'),'phoneTicket',{timeout:15000})(data);
  if(auth.currentUser?.uid!==uid)throw Error();
  return result.data;
};
export function PhoneSettings({uid}:{uid:string}){
  return <PhoneExpense key={uid} uid={uid}/>;
}
export function PhoneAccess(){
  const {user}=useReadyAuth();
  const allowed=!isLocalAccount(user);
  return allowed?<PhoneSettings key={user.uid} uid={user.uid}/>:<p role="status">הקו זמין בחשבון מקוון בלבד.</p>;
}
function CategoryField({categories,value,change,income,businessId}:{businessId?:string;income:boolean;categories:Category[];value:string;change:(v:string)=>void}){
  return <div className="field"><span>קטגוריה</span>
    <CategoryBubbles value={value} change={change} items={categories.filter(c=>c.type===(income?'income':'expense')&&c.active&&(businessId?c.scope==='business'&&(c.businessId||'main')===businessId:c.scope==='household'))}/>
  </div>;
}
export function PhoneExpense({uid}:{uid:string}) {
  const [ticket,setTicket]=useState<Ticket|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,notify]=useState('');
  const [consent,approve]=useState(false);
  const [phone,setPhone]=useState('');
  const [byCode,setByCode]=useState(false);
  const number=phone.replace(/[ ()-]/g,'').replace(/^\+972/,'0');
  const validNumber=/^0(?:[57]\d{8}|[23489]\d{7})$/.test(number);
  const direct=ticket?.directSupported&&!byCode;
  const [allowLine,setAllowLine]=useState('');
  const [disconnect,setDisconnect]=useState('');
  useEffect(()=>{
    if(busy)return;
    let active=true;
    let timer:number|undefined;
    async function refresh(){
      try{
        const r=await call(uid,{status:true});
        if(!active)return;
        notify('');
        setTicket(old=>r.pending&&old?.pin&&old.until===r.until?{...r,pin:old.pin}:r);
        if(r.pending)timer=window.setTimeout(refresh,7000);
      }catch{
        if(active)notify('לא ניתן לבדוק את השיוך. בדקו את החיבור ואת הרשאת הפעולות בחשבון ונסו שוב.');
      }
    }
    if(!ticket)void refresh();
    else if(ticket.pending)timer=window.setTimeout(refresh,Math.min(7000,Math.max(500,(ticket.until??Date.now()+7000)-Date.now())));
    return ()=>{active=false;window.clearTimeout(timer);};
  },[busy,ticket,uid]);
  async function request(mode:'direct'|'issue'|'cancelCode'|'disconnect'|'refresh'|'business',lineId?:string,businessAccess?:boolean){
    if(busy)return;
    setBusy(true);notify('');
    try{
      if(mode==='issue'||mode==='direct'){
        const r=await call(uid,{consent,additional:true,defaults:phoneDefaults(),
          ...(mode==='direct'?{addNumber:number}:{})});
        setTicket(r);approve(false);setPhone('');
      }else{
        if(mode==='business')await call(uid,{lineId,businessAccess});
        if(mode==='disconnect')await call(uid,{cancel:true,lineId:disconnect});
        if(mode==='cancelCode')await call(uid,{cancelCode:true});
        const r=await call(uid,{status:true});
        setTicket(old=>r.pending&&old?.pin&&old.until===r.until?{...r,pin:old.pin}:r);
        if(mode==='disconnect')notify('המספר נותק והקוד בוטל.');
      }
      setAllowLine('');setDisconnect('');
    }catch{
      notify(mode==='direct'?'לא ניתן לחבר את המספר כרגע. בדקו את המספר או נסו חיבור בקוד.':mode==='issue'?'לא ניתן להפיק קוד כעת.':'לא ניתן לבדוק את השיוך. בדקו את החיבור ואת הרשאת הפעולות בחשבון ונסו שוב.');
    }finally{setBusy(false);}
  }
  return <div className="stack">
    <a className="btn btn-secondary" href="tel:0772293354"><bdi>077-229-3354</bdi></a>
    <section className="stack" aria-live="polite">
      <h3 className="subhead">מספרים מחוברים</h3>
      {message?<p role="status">{message}</p>:!ticket&&<p>בודקים אילו מספרים מחוברים…</p>}
      {!ticket&&<button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>void request('refresh')}>בדיקת השיוך</button>}
      {ticket&&!ticket.linked&&<p className="muted">עדיין אין מספר מחובר לחשבון הזה.</p>}
      {ticket?.lines?.map(line=><div key={line.id} className="card stack">
        <div style={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:'0.5rem'}}>
          <span className="chip tone-income">מחובר</span>
          <strong dir="ltr" translate="no">{line.phone?.replace(/^(0[0-9]{1,2})([0-9]{3})([0-9]{4})$/,'$1-$2-$3')??'•••-•••-'+line.last}</strong>
        </div>
        {!line.phone&&<small>המספר המלא יוצג אחרי השיחה הבאה ממנו.</small>}
        {ticket?.guided&&line.businessAccess!==undefined&&(line.businessAccess?
          <button type="button" disabled={busy} className="btn btn-secondary" onClick={()=>void request('business',line.id,false)}>ביטול גישה לעסקים</button>:
          allowLine===line.id?<div className="stack">
            <p>מי שמתקשר מהמספר הזה יוכל לשמוע יתרות ותנועות ולהוסיף פעולות בכל העסקים בחשבון, כולל עסקים שיתווספו בעתיד.</p>
            <button type="button" disabled={busy} className="btn btn-primary" onClick={()=>void request('business',line.id,true)}>אישור גישה לעסקים</button>
            <button type="button" className="link-btn" onClick={()=>setAllowLine('')}>ביטול</button>
          </div>:<button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>setAllowLine(line.id)}>גישה לעסקים מהמספר הזה</button>)}
        {disconnect===line.id?<><button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>void request('disconnect')}>אישור ניתוק המספר וביטול הקוד</button>
          <button className="link-btn" type="button" onClick={()=>setDisconnect('')}>ביטול</button></>:
          <button type="button" className="link-btn" disabled={busy} onClick={()=>setDisconnect(line.id)}>ניתוק המספר</button>}
      </div>)}
    </section>
    <h3 className="subhead">{ticket?.linked?'חיבור מספר נוסף':'חיבור מספר טלפון'}</h3>
    {ticket?.transcription===false&&<p>התמלול האוטומטי אינו זמין כרגע. פעולות שדורשות פענוח של הקלטה ימתינו להשלמה בהתראות.</p>}
    {!ticket&&<button type="button" className="btn btn-primary" disabled>הפקת קוד חד־פעמי</button>}
    {ticket?.directLast?<div className="card stack" role="status">
      <strong>ממתינים לשיחה מהמספר שמסתיים בספרות</strong>
      <bdi dir="ltr">{ticket.directLast}</bdi>
      <p>חייגו מהמספר שהוספתם תוך חמש דקות עם זיהוי מתקשר גלוי. הקישו 1 לאישור החיבור.</p>
      <a className="btn btn-primary" href={'tel:'+ticket.did}><bdi>{ticket.did}</bdi></a>
    </div>:<>
    {ticket?.directSupported&&!ticket.pin&&<button type="button" className="link-btn" disabled={busy}
      onClick={()=>{setByCode(!byCode);approve(false);notify('');}}>
      {direct?'חיבור באמצעות קוד במקום מספר':'חיבור בהזנת מספר ללא קוד'}
    </button>}
    {direct&&!ticket?.pin?<div className="stack">
      <label>מספר הטלפון לחיבור
        <input className="input" type="tel" inputMode="tel" dir="ltr" autoComplete="off" maxLength={24}
          placeholder="050-1234567" value={phone} disabled={busy} onChange={e=>{setPhone(e.target.value);approve(false);}}/>
      </label>
      {phone&&!validNumber&&<small>הזינו מספר ישראלי מלא כולל קידומת.</small>}
      <p>לאחר ההוספה חייגו מהמספר הזה לקו והקישו 1 לאישור. אין צורך בקוד.</p>
    </div>:<p>הפיקו קוד כאן והתקשרו לקו מהמספר החדש עם זיהוי מתקשר גלוי. הקשת הקוד תחבר את המספר לחשבון הזה ותשאיר את שאר המספרים מחוברים.</p>}
    {ticket?.pin?<div className="card stack" role="status">
      <strong style={{fontSize:'1.35rem',textAlign:'center',overflowWrap:'anywhere'}} translate="no" dir="ltr">{ticket.pin}</strong>
      <p>הקוד תקף לחמש דקות ולשימוש אחד. אל תשתפו אותו.</p>
    </div>:ticket&&<>
      {ticket.pending&&<p>בקשת חיבור חדשה תבטל את הקוד הקודם.</p>}
      <p>{ticket.businessDefault?'מספר חדש יקבל גישה למשק הבית ולכל העסקים בחשבון, גם לעסקים שיתווספו בהמשך. כל מי שמתקשר ממנו יוכל להוסיף פעולות ולשמוע יתרות ותנועות ללא קוד נוסף. אפשר לבטל גישה לעסקים לכל מספר בנפרד.':'כל מי שמתקשר ממספר מחובר יוכל להוסיף פעולות ולשמוע את יתרת משק הבית והתנועות האחרונות ללא קוד נוסף.'}</p>
      {ticket.guided&&ticket.directSupported&&<p>מספר מחובר יוכל גם לשמוע קניות ומשימות פתוחות בחשבונות שהורשו לו.</p>}
      <label className="check-row"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>approve(e.target.checked)}/>
        {ticket.transcription===false?'אני מסכים לשמירת ההקלטות בימות המשיח לצורך השמעה והשלמת הפעולה באפליקציה. עותקים עשויים להישמר גם לאחר ביטול.':ticket.guided?'אני מסכים לשמירת הקלטות בימות המשיח ולתמלול באמצעות Groq אחרי אישור בטלפון לצורך שמירה אוטומטית. עותקים עשויים להישמר גם לאחר ביטול.':'אני מסכים להקלטה בימות המשיח לתמלול באמצעות Groq ולניתוח התמלול ושמות הקטגוריות באמצעות ספקי ה־AI של המערכת. עותקים עשויים להישמר גם לאחר ביטול.'}</label>
      {direct?<button type="button" className="btn btn-primary" disabled={busy||!consent||!validNumber} onClick={()=>void request('direct')}>הוספת מספר ללא קוד</button>:
      <button type="button" className="btn btn-primary" disabled={busy||!consent} onClick={()=>void request('issue')}>{ticket.linked?'הפקת קוד למספר נוסף':'הפקת קוד חד־פעמי'}</button>}
    </>}
    </>}
    {ticket?.pending&&<button type="button" className="link-btn" disabled={busy} onClick={()=>void request('cancelCode')}>{ticket.directLast?'ביטול בקשת החיבור':'ביטול הקוד'}</button>}
    {ticket&&<button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>void request('refresh')}>בדיקת השיוך</button>}
    {ticket?.guided!==false?<ol style={{paddingInlineStart:'1.3em'}}>
      <li>לאחר החיבור אפשר לחייג ממספר גלוי ולבחור פעולה מיד.</li>
      <li>להוספה הקישו 1. הזינו את הסכום, הקליטו את השם וסיימו בסולמית. להכנסה או להוצאה בחרו קטגוריה בהקשה לפי הרשימה שתושמע.</li>
      <li>{ticket?.transcription===false?'הקישו 1 לאישור. פתחו את ההתראות באפליקציה כדי להאזין להקלטה ולהשלים פרטים חסרים.':'הקישו 1 לאישור. אפשר לנתק מיד. הפעולה תישמר אוטומטית אחרי התמלול. אם חסר פרט או שהזיהוי אינו ברור, תקבלו הודעה להשלמה עם ההקלטות.'}</li>
      {ticket?.lines?.some(line=>line.businessAccess)&&<li>בתפריט הבחירה הקישו 1 למשק הבית או בחרו עסק לפי שמו. בתפריטים הקישו 0 להחלפת חשבון. היתרה המשולבת כוללת את משק הבית ואת העסקים שנכללים בסיכום.</li>}
      <li>הקישו 2 ליתרת החודש בחשבון שנבחר, 3 להוצאות אחרונות או 4 להכנסות אחרונות.</li>
      {ticket?.directSupported&&<li>הקישו 5 לרשימת הקניות או 6 למשימות פתוחות. אחרי כל פריט הקישו 1 לסימון כנקנה או כבוצע, 2 למעבר לבא בלי סימון, 3 להשהיה או להמשך. לחזרה לתפריט הראשי הקישו 4. ללא הקשה ההקראה תמשיך אוטומטית.</li>}
    </ol>:<ol style={{paddingInlineStart:'1.3em'}}>
      <li>לאחר החיבור אפשר לחייג ממספר גלוי ולבחור פעולה מיד.</li>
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
export type PhoneDraft={businessId?:string;businessName?:string;recordings?:Partial<Record<RecordingField,string>>;kind?:string;title?:string;direction?:string;amountText:string;counterparty:string;categoryId:string;payment:string;date:string};
export function PhoneCorrection({uid,id,draft}:{uid:string;id:string;draft:PhoneDraft}){
  const {categories}=useCategories(uid,draft.businessId?businessSpace(draft.businessId):HOUSEHOLD_SPACE);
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
      if(!remove&&!list&&!goods&&kind!=="debt"&&!categoryId)throw Error();
      await call(uid,{kind,title,direction,amountText:amountText.replace(',','.'),counterparty,
        categoryId,payment,resolve:id,discard:remove});
    }
    catch{report(true);wait(false);}
  }
  return <form className="stack" onSubmit={e=>{e.preventDefault();void resolve(false);}}>
    {draft.businessName&&<strong translate="no" dir="auto">{draft.businessName}</strong>}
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
    <CategoryField businessId={draft.businessId} income={data.kind==='income'} categories={categories} value={data.categoryId} change={v=>change('categoryId',v)}/>}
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
