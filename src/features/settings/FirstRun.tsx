import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {doc,setDoc} from 'firebase/firestore';
import {db} from '../../firebase/config';
import {onSnapshot} from '../../firebase/cacheFirst';
import {useReadyAuth} from '../auth/AuthContext';
import {useSpaces} from '../spaces/SpacesContext';
import {addBusiness} from '../../services/businessService';
import {validateSpaceName} from '../../domain/spaces';
import {overallBudgetId} from '../../domain/budget';
import {currencySymbol} from '../../domain/currency';
import {parseShekelsToAgorot} from '../../domain/money';
import {saveBudget,subscribeBudgets} from '../../services/budgetService';
import type {Budget} from '../../domain/types';
import {isLocalAccount} from '../../services/localAccount';
import {AiEngines,useEngines} from './AiEngines';
import {PhoneSettings} from '../transactions/PhoneExpense';
import {HomeBackgroundControl} from './HomeBackgroundControl';
import {LockSection} from './LockSection';
import {useSyncNotice} from '../sync/SyncNotice';

const steps=['רגע לפני שמתחילים','הבית והעסק','תקציב חודשי','מנועי AI','חיבור טלפוני','רקע למסך הבית','נעילת האפליקציה','החשבון שלך מוגדר!'];
export function FirstRun({children,disabled}:{children:ReactNode;disabled:boolean}){
  const {user}=useReadyAuth();
  const {reportFailure}=useSyncNotice();
  const [show,set]=useState(false);
  const uid=user.uid;
  useEffect(()=>onSnapshot(doc(db,'users',uid,'settings','firstRun'),snap=>{
    set(snap.data()?.completed===false);
  },()=>set(false)),[uid]);
  return <>{children}{show&&!disabled&&<Setup key={uid} finish={()=>{
    set(false);
    void setDoc(doc(db,'users',uid,'settings','firstRun'),{completed:true}).catch(()=>reportFailure('לא הצלחנו לשמור את סיום ההדרכה.'));
  }}/>}</>;
}

function Setup({finish}:{finish:()=>void}){
  const {user}=useReadyAuth(),local=isLocalAccount(user);
  const {businesses,householdName}=useSpaces();
  const engines=useEngines();
  const [step,go]=useState(0);
  const [name,rename]=useState('');
  const [separate,setSeparate]=useState(false);
  const [draft,update]=useState<Record<string,string>>({});
  const [budgets,load]=useState<Budget[]>();
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>subscribeBudgets(user.uid,load,()=>fail('לא ניתן לקרוא את התקציבים. אפשר לדלג.')),[user.uid]);
  const dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const modal=dialog.current;
    if(!modal)return;
    modal.showModal();
    return ()=>modal.close();
  },[]);
  useLayoutEffect(()=>{
    dialog.current?.scrollTo(0,0);
    heading.current?.focus({preventScroll:true});
  },[step]);
  const spaces=[{id:'',name:householdName},...businesses].map(s=>{
    const scope=s.id?'business' as const:'household' as const;
    const key=overallBudgetId(scope,s.id);
    return {...s,key,scope,old:budgets?.find(b=>b.id===key)};
  });
  function change(next:number){fail('');go(next);}
  function clearBusinessDraft(){rename('');setSeparate(false);}
  async function next(){
    if(busy)return;
    fail('');
    try{
      if(step===1&&name.trim()){
        const issue=validateSpaceName(name,'שם עסק');
        if(issue)return fail(issue);
        if(businesses.some(b=>b.name===name.trim()))return fail('כבר קיים עסק בשם הזה.');
        wait(true);
        await addBusiness(user.uid,name,Math.max(0,...businesses.map(b=>b.sortOrder))+1,separate).saved;
        clearBusinessDraft();
      }
      if(step===2){
        const amounts=spaces.filter(s=>draft[s.key]?.trim()).map(s=>({...s,amount:parseShekelsToAgorot(draft[s.key]!)}));
        if(amounts.some(s=>!s.amount||s.amount<0))return fail('הזינו סכום חיובי או השאירו שדה ריק.');
        wait(true);
        for(const s of amounts)await saveBudget(user.uid,s.scope,s.key,s.amount!,s.old?.createdAt,s.id);
        update({});
      }
      change(step+1);
    }catch{fail('לא ניתן לסיים את השמירה. בדקו את החיבור ואת הנתונים לפני ניסיון נוסף.');}
    finally{wait(false);}
  }
  return <dialog ref={dialog} className="first-run" aria-labelledby="setup-step" onCancel={event=>event.preventDefault()}><section className="stack">
    {step>0&&step<7&&<><small>הגדרת החשבון · {step} מתוך 6</small><progress value={step} max={6}/></>}
    <h1 id="setup-step" tabIndex={-1} ref={heading}>{steps[step]}</h1>
    {step===0&&<><p>נשמח לעבור איתך על כמה הגדרות שיעזרו לך להתחיל. אפשר לדלג על כל שלב ולחזור אליו אחר כך דרך ההגדרות או מסך התקציב.</p>
    <div className="setup-tip">נתחיל בבית ובעסק, נגדיר תקציב ונכיר את מנועי ה־AI ואת הקו הטלפוני. בסוף נבחר רקע ואופן נעילה.</div></>}
    {step===1&&<>
      <p>במשק הבית רושמים משכורות, קניות, שכר דירה ושאר הוצאות המשפחה. לעסק יש מסך משלו, עם הכנסות מלקוחות, תשלומים לספקים, קטגוריות, תקציב וסיכומים נפרדים. אפשר לעבור בין המסכים בלי להחליף חשבון.</p>
      <div className="setup-tip">לדוגמה, אם נכנסו לעסק 8,000 ₪ ויצאו 3,000 ₪, הבית יראה הכנסה של 5,000 ₪. להפרדה מלאה אפשר לבטל את הכללת הנטו בהגדרות תחת ״ייעוד האפליקציה״. שם אפשר גם להעביר פעולות שכבר נרשמו בבית.</div>
      {businesses.map(b=><strong key={b.id}>עסק קיים · {b.name}</strong>)}
      <label>שם העסק החדש (לא חובה)<input className="input" value={name} maxLength={60} disabled={busy} onChange={e=>rename(e.target.value)}/></label>
      {name.trim()&&<label className="check-row">
        <input type="checkbox" disabled={busy} checked={separate} onChange={e=>setSeparate(e.target.checked)}/>
        לנהל בנפרד ולהשאיר את נטו העסק מחוץ להכנסות הבית
      </label>}
    </>}
    {step===2&&<>
      <p>כמה נרצה להוציא בכל חודש? קובעים מסגרת נפרדת לכל מסך. הסכומים חוזרים מדי חודש ואפשר לשנות אותם או לחלק לקטגוריות במסך התקציב. שדה ריק משאיר את המצב הקיים.</p>
      {spaces.map(s=><label key={s.key}>{s.name} ({currencySymbol()})<input className="input" type="text" inputMode="decimal" disabled={busy||!budgets} value={draft[s.key]??''} placeholder={s.old?String(s.old.amountAgorot/100):'סכום חודשי'} onChange={e=>update({...draft,[s.key]:e.target.value})}/></label>)}
    </>}
    {step===3&&<><AiEngines onBusy={wait}/>{!local&&<small>לשמירת המפתחות יש ללחוץ על ״אישור״ לפני המעבר לשלב הבא.</small>}</>}
    {step===4&&<><p>אפשר לדווח על פעולות בשיחה גם בלי לפתוח את האפליקציה. מחברים כל מספר בנפרד בעזרת קוד חד־פעמי. לאחר החיבור הראשון אפשר לבחור ״חיבור מספר נוסף״. כל המספרים ידווחו לאותו משק בית.</p>
      {local?<p>הקו זמין בחשבון מקוון בלבד.</p>:engines?.providers.includes('groq')?<PhoneSettings uid={user.uid}/>:<p className="setup-tip">לתמלול השיחות צריך מפתח Groq. אפשר לחזור שלב אחד או להגדיר אותו בהמשך.</p>}</>}
    {step===5&&<><p>בחרו מראה נעים למסך הבית. הרקע נשמר במכשיר הזה מיד עם הבחירה.</p><HomeBackgroundControl/></>}
    {step===6&&<><p>כדי להגן על הנתונים גם כשהמכשיר עובר לידיים אחרות, בחרו איך ומתי לנעול. בחירות שהושלמו נשמרות מיד במכשיר הזה.</p><LockSection/></>}
    {step===7&&<p>בואו נתחיל! הוסיפו את ההוצאה או ההכנסה הראשונה ובחרו קטגוריה. הסיכום במסך הבית יתעדכן עם כל פעולה. גם את השלבים שדילגתם עליהם אפשר להשלים בהמשך.</p>}
    {error&&<p role="alert" className="form-error">{error}</p>}
    <div className="setup-nav">
      <button type="button" className="btn btn-primary" disabled={busy} onClick={()=>step===7?finish():void next()}>{busy?'שומר…':step===0?'מתחילים':step>=6?'אישור':step===1&&name.trim()?'הוספת עסק והמשך':step===2?'שמירה והמשך':'המשך'}</button>
      {step<7&&<button type="button" className="link-btn" disabled={busy} onClick={()=>{if(step===1)clearBusinessDraft();if(step===2)update({});change(step?step+1:7);}}>{step?'דילוג':'דילוג על הכול'}</button>}
      {step>0&&step<7&&<button type="button" className="link-btn" disabled={busy} onClick={()=>change(step-1)}>חזרה</button>}
    </div>
  </section></dialog>;
}
