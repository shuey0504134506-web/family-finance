'use strict';
const {onCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const {getFirestore}=require('firebase-admin/firestore');
const {randomInt,randomBytes,createHmac,timingSafeEqual}=require('node:crypto');
const {fail,step,expense,parse,review,end}=require('./core');
async function download(file,token,send=fetch){
  const signal=AbortSignal.timeout(10000);
  const response=await send('https://www.call2all.co.il/ym/api/DownloadFile',{
    method:'POST',body:new URLSearchParams({token:token,path:'ivr2:9/'+file+'.wav'}),
    signal,redirect:'error'});
  if(!response.ok) throw Error('download');
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
    size+=chunk.length;
    if(size>1200000) throw Error('size');
    chunks.push(chunk);
  }
  const wav=Buffer.concat(chunks);
  if(wav.length<44||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE') throw Error('wav');

  return wav.toString('base64');
}
// Server-only sandbox: explicitly paired account and caller. Server-only configuration follows the aiConfig pattern.
module.exports=function install({transcribe,region}){
  const opts={region,maxInstances:1,minInstances:0,concurrency:4,timeoutSeconds:60};
  async function config(){
    const c=(await getFirestore().doc('phoneConfig/paired').get()).data();
    if(!c||c.initialized!==true)fail();
    if(!/^0\d{8,9}$/.test(c.phone)||!/^0\d{8,9}$/.test(c.did)||
      typeof c.hook!=='string'||c.hook.length<32||!c.uid||!c.token)fail();
    const hash=x=>createHmac('sha256',c.hook).update(String(x)).digest('hex');
    const db=getFirestore();
    return {c,db,hash,ref:db.collection('phoneSessions').doc(hash(c.uid))};
  }
  async function access(t,db,c,id){
    const get=path=>t.get(db.doc(path)).then(r=>r.data());
    const [account,ai,policy,cat]=await Promise.all([
      get('approvals/'+c.uid),get('aiAccess/'+c.uid),get('aiConfig/main'),
      get('users/'+c.uid+'/categories/'+id)]);
    if(account?.status!=='approved'||(account.payment&&!(account.payment.dueAt>Date.now()))||
      ai?.actionsEnabled!==true||policy?.actionsEnabled!==true||
      cat?.active!==true||cat.scope!=='household'||cat.type!=='expense')fail();
    return {id,name:cat.name,type:cat.type,scope:cat.scope,active:cat.active};
  }
  const phoneTicket=onCall(opts,async req=>{
    if(!req.auth)throw new HttpsError("unauthenticated","Sign in");
    const {c,db,ref,hash}=await config();
    if(!req.auth||req.auth.uid!==c.uid)throw new HttpsError('permission-denied','אין הרשאה');
    const {cancel,categoryId,consent,reusable}=req.data||{};
    if(cancel===true){await ref.delete();return {cancelled:true};}
    if(consent!==true||typeof categoryId!=='string'||!categoryId||categoryId.length>100||categoryId.includes('/'))fail();
    const pin=String(randomInt(10000000,100000000));
    const repeat=reusable===true;
    const until=Date.now()+(repeat?90*86400000:300000);
    const dry=c.live!==true;
    await db.runTransaction(async t=>{
      await access(t,db,c,categoryId);
      t.set(ref,{phone:hash(c.phone),pin:hash(pin),repeat,until,expiresAt:new Date(until),categoryId,
        phase:'start',dry,errors:0,id:'tel_'+randomBytes(16).toString('hex')});
    });
    return {pin,until,repeat,dry,did:c.did};
  });
  const phoneExpense=onRequest(opts,async(req,res)=>{
    res.set('Cache-Control','no-store').type('text/plain');
    try{
      if(req.method!=='POST'||!req.is('application/x-www-form-urlencoded')||req.rawBody.length>8192||!/^([a-f0-9]{64})$/.test(req.body?.secret))fail();
      const {c,db,ref,hash}=await config(),b=req.body;
      if(typeof b.secret!=='string'||Buffer.byteLength(b.secret)!==Buffer.byteLength(c.hook)||
        !timingSafeEqual(Buffer.from(b.secret),Buffer.from(c.hook))||b.ApiDID!==c.did||b.ApiPhone!==c.phone||
        typeof b.ApiCallId!=='string'||!/^[-\w.]{1,100}$/.test(b.ApiCallId))fail();
      const outcome=await db.runTransaction(async t=>{
        let s=(await t.get(ref)).data();
        const now=Date.now();
        if(!s||s.until<=now||s.dry!==(c.live!==true)||s.phone!==hash(c.phone))fail();
        function reset(){
          const {phone,pin,repeat,until,expiresAt,categoryId,dry}=s;
          return {phone,pin,repeat,until,expiresAt,categoryId,dry,phase:'start',errors:0,
            id:'tel_'+randomBytes(16).toString('hex')};
        }
        function finish(){
          if(s.repeat)t.set(ref,reset());else t.delete(ref);
        }
        if(s.repeat&&s.phase!=='start'&&s.callUntil<=now)s=reset();
        if(s.repeat&&s.phase==='start'){
          if(!b.pin)return 'read=t-ניהול כספים הקישו קוד אישי=pin,,8,8,12,Digits';
          if(typeof b.pin!=='string'||!/^\d{8}$/.test(b.pin)||hash(b.pin)!==s.pin){
            if(++s.errors>=3)t.delete(ref);else t.set(ref,s);
            return end('קוד שגוי');
          }
          await access(t,db,c,s.categoryId);
          const marker=db.doc('phoneCallIds/'+hash(c.did+'|'+b.ApiCallId));
          if((await t.get(marker)).data())fail();
          t.create(marker,{expiresAt:s.expiresAt});
          s.callUntil=now+300000;
        }
        const savedPin=s.pin;
        const next=step(s,b,hash,now);
        if(s.repeat)s.pin=savedPin;

        if(next.commit){
          const cat=await access(t,db,c,s.categoryId);
          if(cat.name!==s.row.categoryName||s.row.categoryId!==cat.id||s.row.id!==s.id)fail();
          if(!s.dry)t.create(db.doc('users/'+c.uid+'/householdTransactions/'+s.id),s.row);
          finish();
          return end(s.dry?'הניסוי הצליח לא נשמר דבר':'ההוצאה נשמרה');
        }
        if(next.file)await access(t,db,c,s.categoryId);
        if(s.phase==='closed')finish();else t.set(ref,s);
        return next;
      });
      if(!outcome.file)return res.send(outcome);
      const audio=await download(outcome.file,c.token);
      const check=async t=>{
        const s=(await t.get(ref)).data();
        if(s?.phase!=='working'||s.file!==outcome.file||s.until<=Date.now()||(s.repeat&&s.callUntil<=Date.now())||s.call!==hash(b.ApiCallId))fail();
        const cat=await access(t,db,c,s.categoryId);
        return {s,cat};
      };
      await db.runTransaction(check);
      const {text}=await transcribe({auth:{uid:c.uid},data:{audio,consent:true,mime:'audio/wav',lang:'he'}},true);
      const draft=parse(text);
      return res.send(await db.runTransaction(async t=>{
        const {s,cat}=await check(t);
        if(!draft||!draft.counterparty||!draft.payment){
          if(s.repeat){s.callUntil=0;t.set(ref,s);}else t.delete(ref);return end('חסר סכום שם עסק או אמצעי תשלום לא נשמר דבר');
        }
        s.row=expense(draft,cat,s.id,Date.now());s.phase='review';
        t.set(ref,s);return review(s.row,s.round,s.dry);
      }));
    }catch{return res.send(end('לא ניתן לאשר את הפעולה בדקו באפליקציה לפני ניסיון נוסף'));}
  });
  return {phoneExpense,phoneTicket};
};

