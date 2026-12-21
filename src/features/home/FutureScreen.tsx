import {useEffect,useState} from 'react';
import {doc,setDoc} from 'firebase/firestore';
import {Link} from 'react-router-dom';
import {db} from '../../firebase/config';
import {onSnapshot} from '../../firebase/cacheFirst';
import {settle,useCheques} from '../../services/cheques';
import {isLocalAccount} from '../../services/localAccount';
import {useReadyAuth} from '../auth/AuthContext';
import {useSpace} from '../spaces/SpaceRoute';
import {useSpaces} from '../spaces/SpacesContext';
import {useSyncNotice} from '../sync/SyncNotice';
import {ScreenHeader} from '../../components/ScreenHeader';
import {Amount} from '../../components/Amount';
import {addMonths,todayIso,formatDisplayDate} from '../../domain/dates';
import {inSpace,businessIdOf,type Space} from '../../domain/spaces';
import type {Cheque} from '../../domain/cheque';
import {currencyOf} from '../../domain/currency';
import {useTransactionsUpTo} from '../../hooks/useTransactionsUpTo';
import {useDebts} from '../../hooks/useDebts';
import {dueRows} from '../../domain/repayment';
import {forecastTotals,type ForecastEntry} from '../../domain/cashForecast';
import {useStandingOrders} from '../../hooks/useStandingOrders';
import {dueDatesUpTo,dueDateIn} from '../../domain/standingOrder';
import {FutureTransactionsCard} from './FutureTransactionsCard';
import {ChequeDialog} from '../transactions/ChequeDialog';

function useMode(uid:string){
  const [mode,set]=useState<boolean>();
  useEffect(()=>onSnapshot(doc(db,'users',uid,'settings','chequeMode'),s=>set(s.data()?.automatic===true),()=>set(undefined)),[uid]);
  return mode;
}
export function ChequeHost(){
  const {user}=useReadyAuth();
  const {reportFailure}=useSyncNotice();
  const automatic=useMode(user.uid);
  const list=useCheques(user.uid);
  useEffect(()=>{
    if(!automatic||!list?.rows.length)return;
    let stopped=false;
    const run=async()=>{
      for(const c of list.rows){
        if(stopped||document.hidden)return;
        if(c.transaction.date<=todayIso())try{await settle(user.uid,isLocalAccount(user),c,'automatic',c.transaction.date);}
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
    <h3 className="subhead">מועד רישום צ׳קים</h3>
    <div className="segmented">{['אישור ידני','בתאריך הפירעון'].map((name,i)=><button type="button" key={name} disabled={mode===undefined} aria-pressed={mode===!!i} onClick={()=>{
      if(i&&!mode&&!window.confirm('להפעיל רישום אוטומטי בכל המרחבים, כולל צ׳קים שמועד הפירעון שלהם כבר עבר?'))return;
      void setDoc(doc(db,'users',user.uid,'settings','chequeMode'),{automatic:!!i}).catch(()=>reportFailure('שמירת ההגדרה נכשלה.'));
    }}>{name}</button>)}</div>
    <p className="setup-tip">{mode?'בפתיחת האפליקציה צ׳קים שהגיע מועד פירעונם נרשמים לפי התאריך שנקבע, ללא אימות מול הבנק.':'הצ׳ק יירשם רק כשתאשרו שנפרע. אפשר לעדכן את המועד לפני האישור.'}</p>
    {spaces.map(s=><Link className="btn btn-secondary" key={s.key} to={'/'+s.key+'/future?checks=1'}>תאריכי פירעון צ׳קים · {nameOf(s)}</Link>)}
  </section>;
}
export function chequeRows(list:Cheque[],space:Space):ForecastEntry[]{
  return list.filter(c=>inSpace({scope:c.scope,businessId:c.transaction.businessId},space)).map(({transaction:t})=>({
    id:t.id,name:t.counterparty||t.categoryName,category:t.categoryName,type:t.type,amountAgorot:t.amountAgorot,currency:currencyOf(t),date:t.date,source:'cheque'
  }));
}
export function FutureScreen(){
  const {user}=useReadyAuth();
  const space=useSpace();
  const {nameOf}=useSpaces();
  const {reportFailure}=useSyncNotice();
  const today=todayIso(),month=today.slice(0,7);
  const [range,set]=useState(location.href.includes('checks=1')?-1:0);
  const [edit,change]=useState<Cheque>();
  const [busy,wait]=useState(false);
  const list=useCheques(user.uid);
  const orders=useStandingOrders(user.uid);
  const debts=useDebts(user.uid);
  const end=dueDateIn(addMonths(month,Math.max(0,range)),31);
  const feed=useTransactionsUpTo(user.uid,space.scope,end.slice(0,7),true);
  const records=feed.all.filter(t=>space.scope==='household'||businessIdOf(t)===space.businessId);
  const booked=new Set(records.map(t=>t.id));
  const rows=chequeRows(list?.rows??[],space).filter(r=>!booked.has(r.id)&&(range<0||r.date!<=end));
  if(range>=0){
    for(const t of records)if(t.date>today&&t.date<=end)rows.push({id:t.id,date:t.date,name:t.counterparty||t.categoryName,type:t.type,category:t.categoryName,amountAgorot:t.amountAgorot,currency:currencyOf(t),source:'entered'});
    for(const o of orders.orders.filter(o=>inSpace(o,space)))for(const date of dueDatesUpTo(o,end)){
      if(date>today&&!records.some(t=>t.standingOrderId===o.id&&t.date===date))rows.push({id:o.id+date,date,name:o.name,type:o.type,category:o.categoryName,amountAgorot:o.amountAgorot,currency:currencyOf(o),source:'order'});
    }
    for(const d of debts.debts.filter(d=>inSpace(d,space)))for(const r of dueRows(d,end))
      rows.push({id:d.id+r.date,date:r.date,name:d.name,type:'expense',category:'החזר חוב',amountAgorot:r.principal+r.interest,currency:currencyOf(d),source:'loan'});
  }
  rows.sort((a,b)=>a.date!.localeCompare(b.date!));
  async function apply(c:Cheque,action:'defer'|'manual'|'cancel',date=today){
    if(busy||action==='cancel'&&!window.confirm('לבטל את הצ׳ק הממתין?'))return;
    wait(true);
    try{await settle(user.uid,isLocalAccount(user),c,action,date);change(undefined);}
    catch{reportFailure('עדכון הצ׳ק נכשל. בדקו חיבור ונסו שוב.');}
    finally{wait(false);}
  }
  const failed=feed.error||list?.error||orders.error||debts.error;
  const loading=!list||feed.loading||orders.loading||debts.loading;
  return <div className="app-shell"><ScreenHeader title={`הוצאות והכנסות עתידיות · ${nameOf(space)}`} rows={failed||loading?[]:rows.map(r=>[r.date!,r.name,r.type==='expense'?'הוצאה':'הכנסה',String(r.amountAgorot/100),r.currency])}/>
    <main className="content stack">
      <div className="segmented">{([[0,'החודש'],[2,'שלושה חודשים'],[11,'שנה'],[-1,'כל הצ׳קים']] as const).map(([n,label])=><button key={n} aria-pressed={range===n} onClick={()=>set(n)}>{label}</button>)}</div>
      <div className="setup-tip">התזרים המתוכנן כולל צ׳קים ממתינים גם אם מועד הפירעון עבר. החזר הלוואה כולל קרן וריבית, אך רק הריבית נרשמת כהוצאה. <Link to="/settings?s=manage">הגדרות צ׳קים</Link></div>
      {failed?<p role="alert">טעינת הנתונים נכשלה.</p>:loading?<p>טוען…</p>:!rows.length?<p>אין תנועות מתוכננות בטווח זה.</p>:<>
        {[...forecastTotals(rows)].map(([code,v])=><section className="card stack" key={code}>
          <div className="row-between">נכנס <Amount className="tone-income" agorot={v.income} currency={code}/> יוצא <Amount className="tone-expense" agorot={v.expense} currency={code}/></div>
          <strong>הפרש מתוכנן <Amount agorot={v.income-v.expense} currency={code}/></strong>
        </section>)}
        {rows.map(r=>{
          const c=r.source==='cheque'?list?.rows.find(x=>x.transaction.id===r.id):undefined;
          return <section key={r.source+r.id} className="card stack">
            <div className="row-between"><strong>{r.name}</strong><Amount className={r.type==='expense'?'tone-expense':'tone-income'} agorot={r.amountAgorot} currency={r.currency}/></div>
            <small>{formatDisplayDate(r.date!)} · {c?'צ׳ק ממתין':r.source==='order'?'הוראת קבע':r.category} {c&&r.date!<today?'· עבר המועד':''}</small>
            {c&&<div className="form-actions">
              <button className="btn btn-primary" disabled={busy} onClick={()=>{if(window.confirm('לאשר שהצ׳ק נפרע ולרשום אותו היום?'))void apply(c,'manual');}}>נפרע היום</button>
              <button className="link-btn" disabled={busy} onClick={()=>change(c)}>שינוי מועד</button>
              <button className="link-btn" disabled={busy} onClick={()=>void apply(c,'cancel')}>ביטול צ׳ק</button>
            </div>}
          </section>;
        })}
      </>}
      {range===0&&<FutureTransactionsCard uid={user.uid} space={space} records={records} today={today} loading={loading} error={!!failed}/>}
      {edit&&<ChequeDialog initial={edit.transaction.date} close={()=>change(undefined)} accept={date=>void apply(edit,'defer',date)}/>}
    </main>
  </div>;
}
