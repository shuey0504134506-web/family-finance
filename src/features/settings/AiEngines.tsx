import {mergeSessionKeys,setSessionKeys,useSessionProviders} from '../../services/sessionAi';
import {useEffect,useState} from 'react';
import {doc} from 'firebase/firestore';
import {httpsCallable,getFunctions} from 'firebase/functions';
import {app,auth,db} from '../../firebase/config';
import {onSnapshot} from '../../firebase/cacheFirst';
import {describeAiError} from '../../services/aiService';
import {isLocalAccount} from '../../services/localAccount';
import {useReadyAuth} from '../auth/AuthContext';
import {saveAiKeyBatches} from './aiKeyBatches';
import {CloudflareAccountFields} from './CloudflareAccountFields';
import {cloudflareSelectionPayload,initialCloudflareSelection,recoverCloudflareSelection} from './cloudflareSelection';

const engines=[
  ['google','Google Gemini','https://aistudio.google.com/apikey'],
  ['groq','Groq','https://console.groq.com/keys'],
  ['openrouter','OpenRouter','https://openrouter.ai/settings/keys'],
  ['cloudflare','Cloudflare','https://dash.cloudflare.com/profile/api-tokens'],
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

type EngineProps={onBusy?:(busy:boolean)=>void};

export function AiEngines(props:EngineProps){
  const {user}=useReadyAuth();
  return <EngineFields key={user.uid} {...props}/>;
}

function EngineFields({onBusy}:EngineProps){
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
  const [patch,set]=useState<Patch>({});
  const [cloudflare,setCloudflare]=useState(initialCloudflareSelection);
  const [revision,start]=useState<number>();
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const [success,done]=useState('');
  if(isLocalAccount(user))return <p>בחשבון מנותק הנתונים נשארים במכשיר. מנועי AI והקו הטלפוני זמינים בחשבון מקוון בלבד.</p>;
  function change(id:string,value:string|null){
    if(id==='cloudflare')setCloudflare(initialCloudflareSelection);
    start(revision??status?.revision);
    set({...patch,[id]:value});fail('');done('');
  }
  const keys=Object.fromEntries(Object.entries(patch).filter(([,v])=>v===null||v.trim()).map(([k,v])=>[k,v?.trim()??null]));
  async function save(){
    if(busy||!status||persistent===undefined||auth.currentUser?.uid!==user.uid)return;
    wait(true);onBusy?.(true);fail('');done('');
    try{
      const call=httpsCallable<unknown,Status & {cloudflareAccountId?:string}>(getFunctions(app,'europe-west1'),'saveAiKeys');
      const isCurrent=()=>auth.currentUser?.uid===user.uid;
      const result=await saveAiKeyBatches(keys,revision??status.revision,isCurrent,async (batch,current)=>{
        const next=mergeSessionKeys(user.uid,batch);
        const selected=cloudflareSelectionPayload(batch.cloudflare,cloudflare);
        const {data}=persistent?await call({uid:user.uid,revision:current,keys:batch,...selected}):
          await call({uid:user.uid,temporary:true,keys:batch,...selected});
        if(isCurrent()){
          setSessionKeys(user.uid,persistent?{}:next,batch.cloudflare?data.cloudflareAccountId:undefined);
          if('cloudflare' in batch)setCloudflare(initialCloudflareSelection);
        }
        return {revision:data.revision,enabled:(persistent?data.providers.length:Object.keys(next).length)>0};
      });
      if(!result||!isCurrent())return;
      set(result.pending);
      start(result.failure?(result.saved?.revision??revision??status.revision):undefined);
      if(result.failure){
        const recovery=result.failure.phase==='cloudflare'&&result.pending.cloudflare ? recoverCloudflareSelection(result.failure.cause,cloudflare) : undefined;
        if(recovery)setCloudflare(recovery);
        else fail(describeAiError(result.failure.cause));
        if(result.saved)done(persistent?'חלק מהשינויים נשמרו. השלימו את השדות שנותרו או נקו אותם כדי להמשיך.':
          'חלק מהשינויים הופעלו זמנית. בדקו את השדות שנותרו.');
      }else if(result.saved){
        done(result.saved.enabled?'מנועי AI הוגדרו בהצלחה. מעכשיו אפשר לשאול שאלות בסקירת AI ולהוסיף פעולות באמצעות AI.':
          'כל המפתחות הוסרו. מנועי AI כבויים.');
      }
    }catch(e){fail(describeAiError(e));}
    finally{wait(false);onBusy?.(false);}
  }
  return <div className="stack engines">
    <div className="setup-tip"><strong>מפתח אחד מספיק כדי להתחיל</strong>
      <p>מפתח API הוא קוד אישי וסודי שמחבר את האפליקציה לחשבון שלך אצל ספק בינה מלאכותית. הוא מאפשר לקבל סקירה של ההכנסות וההוצאות ולהפוך תיאור במילים לפעולות שמאשרים לפני השמירה.</p>
      <p>פותחים את הקישור שליד שם החברה, נכנסים או נרשמים, בוחרים יצירת מפתח חדש, מעתיקים אותו ומדביקים בשורה של אותה חברה. אין לשלוח את הקוד לאיש, גם לא לתמיכה.</p>
    </div>
    <p>אפשר להוסיף עד חמישה מפתחות. אם ספק לא זמין, הבקשה עשויה לעבור לספק הבא שהגדרת. לתמלול הקלטות ולחיבור הקו הטלפוני צריך מפתח של Groq.</p>
    {persistent===false&&<p role="status" className="setup-tip">הפעלה זמנית בלבד. המפתחות יישמרו בזיכרון עד לרענון, לסגירת המסך בדפדפן או ליציאה מהחשבון. הם יישלחו לשרת עם כל בקשה לצורך הפעלת המנוע. הקו הטלפוני יהיה זמין רק לאחר הפעלת שמירה מוצפנת קבועה.</p>}
    <details><summary>מה חשוב לדעת לפני האישור?</summary>
      <p>בשמירה קבועה המפתחות נשמרים מוצפנים בשרת עבור החשבון שלך ואינם מוצגים שוב. לכל ספק תנאים ומכסות משלו. שימוש בחשבון בתשלום עלול לגרור חיובים ישירות אצל הספק. יש לבדוק את מסלול החיוב לפני השימוש.</p>
      <p>האישור שומר את ההגדרות. הבדיקה מול המנוע מתבצעת בשימוש בפועל, אחרי אישור העברת הנתונים. ב־Cloudflare נבדקת גם גישה לחשבון בזמן השמירה.</p>
      <p>כדי להחליף מפתח מדביקים חדש במקומו. להסרה בוחרים הסרה ואישור. לביטול המפתח עצמו נכנסים לאתר החברה. החלפה או הסרה של Groq מחייבת חיבור מחדש של הטלפון.</p>
    </details>
    {status===null?<p role="alert">לא ניתן לקרוא את הגדרות המנועים.</p>:!status?<p>טוען…</p>:engines.map(([id,name,url])=>{
      const saved=(persistent?status.providers:temporaryProviders).includes(id),removed=patch[id]===null;
      return <div className="engine-row" key={id}>
        <div><strong dir="ltr">{name}</strong><a href={url} rel="noreferrer" target="_blank">קבלת מפתח ↗</a></div>
        <input className="input" aria-label={name} dir="ltr" type="password" autoComplete="new-password" spellCheck={false} maxLength={400} disabled={busy||removed} value={patch[id]??''}
          placeholder={removed?'יוסר באישור':saved?'מפתח שמור ••••':'הדבקת מפתח אישי'} onChange={e=>change(id,e.target.value)}/>
        {id==='cloudflare'&&!!patch.cloudflare?.trim()&&
          <CloudflareAccountFields selection={cloudflare} disabled={busy} onChange={setCloudflare} onClear={()=>change(id,'')} />}
        {saved&&<button type="button" className="link-btn" disabled={busy} onClick={()=>change(id,removed?'':null)}>{removed?'ביטול הסרה':'הסרה'}</button>}
      </div>;
    })}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="btn btn-primary" type="button" disabled={!status||persistent===undefined||busy||!Object.keys(keys).length} onClick={()=>void save()}>{busy?'שומר…':persistent===false?'אישור להפעלה זמנית':'אישור'}</button>
    {success&&<div className="setup-tip" role="status">{success}</div>}
  </div>;
}
