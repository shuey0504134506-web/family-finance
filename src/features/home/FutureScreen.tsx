import {currencyOf} from '../../domain/currency';
import {useEffect,useState} from 'react';
import {doc,setDoc,deleteDoc} from 'firebase/firestore';
import {Link,useSearchParams} from 'react-router-dom';
import {db} from '../../firebase/config';

import {settle,useCheques,useMode} from '../../services/cheques';
import {isLocalAccount} from '../../services/localAccount';
import {useReadyAuth} from '../auth/AuthContext';
import {useSpace} from '../spaces/SpaceRoute';
import {useSpaces} from '../spaces/SpacesContext';
import {useSyncNotice} from '../sync/SyncNotice';
import {ScreenHeader} from '../../components/ScreenHeader';
import {Amount} from '../../components/Amount';
import {todayIso,formatDisplayDate} from '../../domain/dates';
import {inSpace} from '../../domain/spaces';
import type {Cheque} from '../../domain/cheque';
import {useTransactionsUpTo} from '../../hooks/useTransactionsUpTo';
import {FutureTransactionsCard} from './FutureTransactionsCard';
import {ChequeDialog} from '../transactions/ChequeDialog';

export function ChequeHost(){
  const {user}=useReadyAuth();
  const {reportFailure}=useSyncNotice();
  const automatic=useMode(user.uid);
  const list=useCheques(user.uid);
  useEffect(()=>{
    if(automatic!=='automatic'||!list?.rows.length)return;
    let stopped=false;
    const run=async()=>{
      for(const c of list.rows){
        if(stopped||document.hidden)return;
        if(c.kind==='cheque'&&c.transaction.date<=todayIso())try{await settle(user.uid,isLocalAccount(user),c,'automatic',c.transaction.date);}
        catch{if(!stopped)reportFailure('לא הצלחנו לרשום צ׳ק שהגיע מועדו. בדקו את התנועות העתידיות.');}
      }
    };
    void run();
    const timer=setInterval(run,60000);
    document.addEventListener('visibilitychange',run);
    window.addEventListener('online',run);
    return ()=>{stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',run);window.removeEventListener('online',run);};
  },[automatic,list,user,reportFailure]);
  return null;
}
export function ChequeSettings(){
  const {user}=useReadyAuth();
  const mode=useMode(user.uid);
  const {spaces,nameOf}=useSpaces();
  const {reportFailure}=useSyncNotice();
  return <section className="stack">
    <div className="segmented">{([['immediate','רישום מיידי'],['automatic','בתאריך הפירעון'],['manual','אישור ידני']] as const).map(([key,name])=><button type="button" key={key} disabled={!mode} aria-pressed={mode===key} onClick={()=>{
      if(key===mode)return;
      if(key==='automatic'&&!window.confirm('להפעיל רישום אוטומטי בכל המרחבים, כולל צ׳קים שמועד הפירעון שלהם כבר עבר?'))return;
      const ref=doc(db,'users',user.uid,'settings','chequeMode');
      void (key==='immediate'?deleteDoc(ref):setDoc(ref,{automatic:key==='automatic'})).catch(()=>reportFailure('שמירת ההגדרה נכשלה.'));
    }}>{name}</button>)}</div>
    <p className="setup-tip">{mode==='immediate'?'צ׳קים חדשים יירשמו מיד בתאריך הפעולה, כמו באשראי. אישור הפירעון יסיים את המעקב בלי לרשום אותם שוב.':mode==='automatic'?'בפתיחת האפליקציה צ׳קים שהגיע מועד פירעונם נרשמים לפי התאריך שנקבע, ללא אימות מול הבנק.':'הצ׳ק יירשם רק כשתאשרו שנפרע. אפשר לעדכן את המועד לפני האישור.'}</p>
    {spaces.map(s=><Link className="btn btn-secondary" key={s.key} to={'/'+s.key+'/future?checks=1'}>תאריכי פירעון צ׳קים · {nameOf(s)}</Link>)}
  </section>;
}
export function FutureScreen(){
  const [params]=useSearchParams();
  const {user}=useReadyAuth();
  const space=useSpace();
  const {nameOf}=useSpaces();
  const today=todayIso();
  const checks=params.get('checks')==='1';
  const feed=useTransactionsUpTo(user.uid,space.scope,today.slice(0,7),!checks);
  if(checks)return <ChequeScreen/>;
  return <div className="app-shell">
    <ScreenHeader title={`הוצאות והכנסות עתידיות · ${nameOf(space)}`}/>
    <main className="content stack">
      <Link className="btn btn-secondary" to="?checks=1">הצגת צ׳קים עתידיים</Link>
      <FutureTransactionsCard expanded uid={user.uid} space={space} records={feed.all} today={today} loading={feed.loading} error={!!feed.error}/>
    </main>
  </div>;
}

function ChequeScreen(){
  const {user}=useReadyAuth();
  const space=useSpace();
  const {nameOf}=useSpaces();
  const {reportFailure}=useSyncNotice();
  const [edit,change]=useState<Cheque>();
  const [busy,wait]=useState(false);
  const mode=useMode(user.uid);
  const list=useCheques(user.uid);
  const rows=list?.rows.filter(c=>inSpace({scope:c.scope,businessId:c.transaction.businessId},space))??[];
  const pending=rows.filter(c=>c.kind!=='returnedCheque');
  const returned=rows.filter(c=>c.kind==='returnedCheque');
  const today=todayIso();
  async function apply(c:Cheque,action:'defer'|'manual'|'cancel'|'return',date=today){
    if(busy)return;
    if(action==='return'&&!window.confirm('לסמן שהצ׳ק חזר? הוא יוסר מהתזרים ומהסיכומים ויישמר ברשימת הצ׳קים שחזרו.'))return;
    if(action==='cancel'&&!window.confirm(c.kind==='postedCheque'?'לבטל את הצ׳ק ולהסיר גם את הפעולה הרשומה?':'לבטל את הצ׳ק הממתין?'))return;
    wait(true);
    try{await settle(user.uid,isLocalAccount(user),c,action,date);change(undefined);}
    catch{reportFailure('עדכון הצ׳ק נכשל. בדקו חיבור ונסו שוב.');}
    finally{wait(false);}
  }
  return <div className="app-shell">
    <ScreenHeader title={`צ׳קים · ${nameOf(space)}`} rows={pending.map(({transaction:t})=>[t.date,t.counterparty||t.categoryName,t.type==='expense'?'הוצאה':'הכנסה',String(t.amountAgorot/100),currencyOf(t)])}/>
    <main className="content stack">
      <div className="setup-tip">
        {(mode==='immediate'||pending.some(c=>c.kind==='postedCheque'))&&<p>צ׳קים ברישום מיידי כבר נכללו בהוצאות ובהכנסות ביום הפעולה. כאן מוצגים רק המועדים שבהם הכסף צפוי לצאת מהחשבון או להיכנס אליו. הפירעון לא יירשם פעמיים.</p>}
        <Link to="/settings?s=manage">הגדרות צ׳קים</Link>
      </div>
      {list?.error?<p role="alert">טעינת הנתונים נכשלה.</p>:!list?<p>טוען…</p>:!pending.length?<p>אין צ׳קים ממתינים לפירעון.</p>:pending.map(c=>{
        const r=c.transaction;
        return <section key={r.id} className="card stack">
          <div className="row-between"><strong>{r.counterparty||r.categoryName}</strong><Amount className={r.type==='expense'?'tone-expense':'tone-income'} agorot={r.amountAgorot} currency={currencyOf(r)}/></div>
          <strong>{r.type==='expense'?'צפוי לצאת מהחשבון':'צפוי להיכנס לחשבון'} · {formatDisplayDate(r.date)}</strong>
          <small>{c.kind==='postedCheque'?'נרשם · ממתין לפירעון':'צ׳ק ממתין'} {r.date<today?'· עבר המועד':''}</small>
            {c&&<div className="form-actions" style={{flexWrap:'wrap'}}>
              <button className="btn btn-primary" disabled={busy} onClick={()=>{if(window.confirm(c.kind==='postedCheque'?'לאשר פירעון ללא שינוי בתאריך הפעולה המקורי?':'לאשר שהצ׳ק נפרע ולרשום אותו היום?'))void apply(c,'manual');}}>נפרע היום</button>
              <button className="link-btn" disabled={busy} onClick={()=>change(c)}>שינוי מועד</button>
              <button className="link-btn" disabled={busy} onClick={()=>void apply(c,'return')}>צ׳ק חזר</button>
              <button className="link-btn" disabled={busy} onClick={()=>void apply(c,'cancel')}>ביטול צ׳ק</button>
            </div>}
          </section>;
        })}
      {returned.length>0&&<section className="card stack"><h3>צ׳קים שחזרו</h3>
        {returned.map(({transaction:t})=><div className="row-between" key={t.id}><span>{t.counterparty||t.categoryName} · {formatDisplayDate(t.date)}</span><Amount agorot={t.amountAgorot} currency={currencyOf(t)} className={t.type==='expense'?'tone-expense':'tone-income'}/></div>)}
      </section>}
      {edit&&<ChequeDialog initial={edit.transaction.date} close={()=>change(undefined)} accept={date=>void apply(edit,'defer',date)}/>}
    </main>
  </div>;
}
