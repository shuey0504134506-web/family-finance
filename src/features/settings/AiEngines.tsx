import {mergeSessionKeys,setSessionKeys,useSessionProviders} from '../../services/sessionAi';
import {useEffect,useRef,useState} from 'react';
import {doc} from 'firebase/firestore';
import {httpsCallable,getFunctions} from 'firebase/functions';
import {app,auth,db} from '../../firebase/config';
import {onSnapshot} from '../../firebase/cacheFirst';
import {describeAiError} from '../../services/aiService';
import {isLocalAccount} from '../../services/localAccount';
import {useReadyAuth} from '../auth/AuthContext';

// Account templates accept canonical permission IDs and select one account.
// Workers AI Read allows inference; no permission to edit assets is needed.
const template=encodeURIComponent(JSON.stringify([
  {key:'a92d2450e05d4e7bb7d0a64968f83d11',type:'read'},
  {key:'c1fde68c7bcc44588cbb6ddbc16d6480',type:'read'},
]));
const cloudflareUrl='https://dash.cloudflare.com/?to=/:account/api-tokens&name=Family%20Finance&permissionGroupKeys='+template;
type Account={id:string;name:string};
const engines=[
  ['google','Google Gemini','https://aistudio.google.com/apikey'],
  ['groq','Groq','https://console.groq.com/keys'],
  ['openrouter','OpenRouter','https://openrouter.ai/settings/keys'],
  ['cloudflare','Cloudflare',cloudflareUrl],
  ['zai','Z.ai','https://z.ai/manage-apikey/apikey-list'],
] as const;
type Status={providers:string[];revision:number};
type Patch=Record<string,string|null>;
export function useEngines(){
  const {user}=useReadyAuth();
  const uid=user.uid,local=isLocalAccount(user);
  const [state,set]=useState<{uid:string;status:Status|null}>();
  useEffect(()=>{
    if(local)return;
    return onSnapshot(doc(db,'aiAccess',uid),snap=>{
      const data=snap.data();
      set({uid,status:data?.personal===true?{providers:data.providers,revision:data.revision}:{providers:[],revision:0}});
    },()=>set({uid,status:null}));
  },[uid,local]);
  return state?.uid===uid?state.status:undefined;
}

export function AiEngines({onBusy,onDirty}:{onBusy?:(busy:boolean)=>void;onDirty?:(dirty:boolean)=>void}){
  const {user}=useReadyAuth();
  const status=useEngines();
  const temporaryProviders=useSessionProviders(user.uid);
  const [persistent,available]=useState<boolean>();
  const local=isLocalAccount(user);
  useEffect(()=>{
    if(local)return;
    let live=true;
    const check=httpsCallable<unknown,{persistent:boolean}>(getFunctions(app,'europe-west1'),'saveAiKeys');
    void check({uid:user.uid,checkOnly:true}).then(r=>{if(live)available(r.data.persistent);})
      .catch(()=>{if(live)fail('לא ניתן לבדוק את זמינות המנועים. נסו לפתוח את המסך מחדש.');});
    return ()=>{live=false;};
  },[user.uid,local]);
  const [accountId,setAccountId]=useState('');
  const [accounts,setAccounts]=useState<Account[]>([]);
  const [manual,showManual]=useState(false);
  const [cloudError,setCloudError]=useState('');
  const [invalid,setInvalid]=useState<string[]>([]);
  const [patch,set]=useState<Patch>({});
  const [revision,start]=useState<number>();
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const [success,done]=useState('');
  const confirmation=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(success)confirmation.current?.showModal();
  },[success]);
  function change(id:string,value:string|null){
    if(id==='cloudflare'){
      setAccounts([]);setAccountId('');setCloudError('');showManual(false);
    }
    setInvalid(old=>old.filter(name=>name!==id));
    start(revision??status?.revision);
    set({...patch,[id]:value});fail('');done('');
  }
  const keys=Object.fromEntries(Object.entries(patch).filter(([,v])=>v===null||v.trim()).map(([k,v])=>[k,v?.trim()??null]));
  const dirty=Object.keys(keys).length>0;
  useEffect(()=>{onDirty?.(dirty);},[dirty,onDirty]);
  if(isLocalAccount(user))return <p>בחשבון מנותק הנתונים נשארים במכשיר. מנועי AI והקו הטלפוני זמינים בחשבון מקוון בלבד.</p>;
  async function save(){
    if(busy||!status||persistent===undefined||auth.currentUser?.uid!==user.uid)return;
    wait(true);onBusy?.(true);fail('');
    try{
      const call=httpsCallable<unknown,Status&{cloudflareAccountId?:string}>(getFunctions(app,'europe-west1'),'saveAiKeys');
      const pending={...keys};
      const bad=Object.keys(keys).filter(id=>keys[id]!==null&&!/^[A-Za-z0-9._~+/=-]{20,400}$/.test(keys[id] as string));
      setInvalid(bad);
      const valid=Object.entries(keys).filter(([id])=>!bad.includes(id));
      // Commit other changes first. A Cloudflare check must never roll them back.
      const batches=[valid.filter(([id])=>id!=='cloudflare'),valid.filter(([id])=>id==='cloudflare')];
      let current=revision,enabled=false,saved=false;
      for(const entries of batches){
        if(!entries.length)continue;
        const batch=Object.fromEntries(entries);
        const next=mergeSessionKeys(user.uid,batch);
        const selected=batch.cloudflare&&accountId.trim()?{cloudflareAccountId:accountId.trim()}:{};
        try{
          const {data}=await call({uid:user.uid,keys:batch,...selected,...(persistent?{revision:current}:{temporary:true})});
          if(auth.currentUser?.uid!==user.uid)return;
          setSessionKeys(user.uid,persistent?{}:next,data.cloudflareAccountId);
          current=data.revision;
          enabled=(persistent?data.providers.length:Object.keys(next).length)>0;
          saved=true;
          for(const [id] of entries)delete pending[id];
          if('cloudflare' in batch){
            setAccountId('');setAccounts([]);setCloudError('');showManual(false);
          }
        }catch(e){
          if(auth.currentUser?.uid!==user.uid)return;
          const details=(e as {details?:{reason?:string;accounts?:Account[]}})?.details;
          if(batch.cloudflare&&details?.reason){
            setAccounts(details.accounts??[]);
            showManual(details.reason!=='choose');
            setCloudError(details.reason==='choose'?'בחרו את חשבון Cloudflare לחיבור ולחצו על אישור.':
              details.reason==='id'?'מזהה החשבון צריך להכיל 32 תווים.':
              details.reason==='workers'?'בדקו שהמפתח שייך לחשבון ושיש לו הרשאת Workers AI Read.':
              'לא זיהינו את החשבון. הדביקו את מזהה החשבון או צרו מפתח בקישור למעלה.');
          }else fail(describeAiError(e));
          break;
        }
      }
      if(auth.currentUser?.uid!==user.uid)return;
      set(pending);
      const partial=Object.keys(pending).length>0;
      start(partial?current:undefined);
      if(partial){
        if(saved)done(persistent?'חלק מהשינויים נשמרו. השלימו את השדות שנותרו או נקו אותם כדי להמשיך.':'חלק מהשינויים הופעלו זמנית. בדקו את השדות שנותרו.');
        else if(bad.length)fail('בדקו את המפתחות המסומנים.');
      }else done(enabled?'מנועי AI הוגדרו בהצלחה. מעכשיו אפשר לשאול שאלות בסקירת AI ולהוסיף פעולות באמצעות AI.':'כל המפתחות הוסרו. מנועי AI כבויים.');
    }catch(e){fail(describeAiError(e));}
    finally{wait(false);onBusy?.(false);}
  }
  return <div className="stack engines">
    <div className="setup-tip"><strong>מפתח אחד מספיק כדי להתחיל</strong>
      <p>מפתח API הוא קוד אישי וסודי שמחבר את האפליקציה לחשבון שלך אצל ספק בינה מלאכותית. הוא מאפשר לקבל סקירה של ההכנסות וההוצאות ולהפוך תיאור במילים לפעולות שמאשרים לפני השמירה.</p>
      <p>פותחים את הקישור שליד שם החברה, נכנסים או נרשמים, בוחרים יצירת מפתח חדש, מעתיקים אותו ומדביקים בשורה של אותה חברה. אין לשלוח את הקוד לאיש, גם לא לתמיכה.</p>
    </div>
    <p>אפשר להוסיף עד חמישה מפתחות. אם ספק לא זמין, הבקשה עשויה לעבור לספק הבא שהגדרת. לתמלול אוטומטי של הקלטות צריך מפתח של Groq.</p>
    {persistent===false&&<p role="status" className="setup-tip">הפעלה זמנית בלבד. המפתחות יישמרו בזיכרון עד לרענון, לסגירת המסך בדפדפן או ליציאה מהחשבון. הם יישלחו לשרת עם כל בקשה לצורך הפעלת המנוע. זמינות החיבור הטלפוני תלויה בהרשאות החשבון. אפשר לבדוק אותה תחת ״רישום פעולות בטלפון״. הקלטות מהקו שדורשות תמלול ימתינו להשלמה ידנית בהתראות.</p>}
    <details><summary>מה חשוב לדעת לפני האישור?</summary>
      <p>בשמירה קבועה המפתחות נשמרים מוצפנים בשרת עבור החשבון שלך ואינם מוצגים שוב. לכל ספק תנאים ומכסות משלו. שימוש בחשבון בתשלום עלול לגרור חיובים ישירות אצל הספק. יש לבדוק את מסלול החיוב לפני השימוש.</p>
      <p>האישור שומר את ההגדרות. הבדיקה מול המנוע מתבצעת בשימוש בפועל, אחרי אישור העברת הנתונים. ב־Cloudflare נבדקת גם גישה לחשבון בזמן השמירה.</p>
      <p>כדי להחליף מפתח מדביקים חדש במקומו. להסרה בוחרים הסרה ואישור. לביטול המפתח עצמו נכנסים לאתר החברה. החלפה או הסרה של Groq מחייבת חיבור מחדש של הטלפון.</p>
    </details>
    {status===null?<p role="alert">לא ניתן לקרוא את הגדרות המנועים.</p>:!status?<p>טוען…</p>:engines.map(([id,name,url])=>{
      const saved=(persistent?status.providers:temporaryProviders).includes(id),removed=patch[id]===null;
      return <div className="engine-row" key={id}>
        <div><strong dir="ltr">{name}</strong><a href={url} rel="noreferrer" target="_blank">קבלת מפתח ↗</a></div>
        {id==='cloudflare'&&!removed&&<p className="small">בקישור ״קבלת מפתח״ בחרו חשבון, אשרו את ההרשאות המוכנות והדביקו כאן את המפתח. ננסה לזהות את החשבון אוטומטית.</p>}
        <input className="input" aria-invalid={invalid.includes(id)||undefined} aria-label={name} dir="ltr" type="password" autoComplete="new-password" spellCheck={false} maxLength={400} disabled={busy||removed} value={patch[id]??''}
          placeholder={removed?'יוסר באישור':saved?'מפתח שמור ••••':'הדבקת מפתח אישי'} onChange={e=>change(id,e.target.value)}/>
        {invalid.includes(id)&&<p role="alert">בדקו שהדבקתם את המפתח המלא ללא רווחים.</p>}
        {id==='cloudflare'&&patch.cloudflare&&<>
          {cloudError&&<p role="alert">{cloudError}</p>}
          {accounts.length>0&&!manual&&<label>חשבון Cloudflare
            <select className="input" value={accountId} disabled={busy} onChange={e=>{setAccountId(e.target.value);setCloudError('');}}>
              <option value="">בחירת חשבון</option>
              {accounts.map(a=><option key={a.id} value={a.id} translate="no">{a.name} · {a.id.slice(-6)}</option>)}
            </select>
          </label>}
          <button type="button" className="link-btn" disabled={busy} aria-expanded={manual}
            onClick={()=>{showManual(!manual);setAccountId('');setCloudError('');}}>
            {manual?'חזרה לזיהוי אוטומטי':'הזנת מזהה חשבון ידנית'}
          </button>
          {manual&&<label>מזהה חשבון Cloudflare (Account ID)
            <input className="input" dir="ltr" autoComplete="off" value={accountId} disabled={busy}
              onChange={e=>{setAccountId(e.target.value);setCloudError('');}}/>
            <small>במסך הבית של Cloudflare פתחו את התפריט ליד החשבון ובחרו Copy account ID. כך אפשר להשתמש במפתח Workers AI קיים בלי להוסיף הרשאת קריאת חשבון.</small>
          </label>}
          <button type="button" className="link-btn" disabled={busy} onClick={()=>change(id,'')}>ניקוי השדה והמשך בלי שינוי ב־Cloudflare</button>
        </>}
        {saved&&<button type="button" className="link-btn" disabled={busy} onClick={()=>change(id,removed?'':null)}>{removed?'ביטול הסרה':'הסרה'}</button>}
      </div>;
    })}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="btn btn-primary" type="button" disabled={!status||persistent===undefined||busy||!Object.keys(keys).length} onClick={()=>void save()}>{busy?'שומר…':persistent===false?'אישור להפעלה זמנית':'אישור'}</button>
    <dialog className="setup-dialog" ref={confirmation} aria-labelledby="engine-result" onClose={()=>done('')}>
      <div className="stack">
        <strong id="engine-result">{success}</strong>
        {persistent===false&&temporaryProviders.length>0&&<p>ההפעלה זמנית. ברענון, בסגירת הלשונית או ביציאה מהחשבון המפתחות יימחקו.</p>}
        <button type="button" className="btn btn-primary" onClick={()=>confirmation.current?.close()}>אישור</button>
      </div>
    </dialog>
  </div>;
}
