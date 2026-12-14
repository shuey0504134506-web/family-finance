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
const {read,safe,payments}=require('./core');
const digits=x=>typeof x==='string'&&/^0[2-9]\d{7,8}$/.test(x);
const catOK=c=>c?.scope==='household'&&c.active===true&&c.type==='expense';
const random=()=>randomBytes(16).toString('hex');
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date());
module.exports=function install({transcribe,region}){
  const opts={region,maxInstances:2,minInstances:0,concurrency:8,timeoutSeconds:60};
  async function config(){
    const db=getFirestore(),c=(await db.doc('phoneConfig/paired').get()).data();
    if(!c?.initialized||!c.token||!digits(c.did)||!/^[a-f0-9]{64}$/.test(c.hook))fail();
    const hash=x=>createHmac('sha256',c.hook).update(x).digest('hex');
    return {db,c,hash};
  }
  async function access(t,db,uid,ai=true){
    const get=p=>t.get(db.doc(p)).then(d=>d.data());
    const a=await get('approvals/'+uid);
    if(!a||(a.status!=='approved'&&!(a.status==='pending'&&(await get('config/approval'))?.required!==true))||
       (a.payment&&!(a.payment.dueAt>Date.now())))fail();
    if(!ai)return;
    const grant=await get('aiAccess/'+uid);
    if(grant?.actionsEnabled!==true||(await get('aiConfig/main'))?.actionsEnabled!==true)fail();
    return grant.actionsAt||0;
  }
  async function category(t,db,uid,id){
    if(typeof id!=='string'||!id||id.length>120||id.includes('/'))fail();
    const cat=(await t.get(db.doc('users/'+uid+'/categories/'+id))).data();
    return catOK(cat)?{...cat,id}:null;
  }
  const phoneTicket=onCall(opts,async req=>{
    if(!req.auth)throw new HttpsError('unauthenticated','Sign in');
    const uid=req.auth.uid,b=req.data||{};
    const {db,c,hash}=await config();
    const owner=db.doc('phoneOwners/'+hash('uid:'+uid));
    return db.runTransaction(async t=>{
      const old=(await t.get(owner)).data();
      if(b.cancel===true){
        if(old?.linked)t.delete(db.doc('phoneLinks/'+old.number));
        if(old?.pending)t.delete(db.doc('phoneCodes/'+old.pending));
        t.delete(owner);
        t.delete(db.doc('phoneSessions/'+hash(uid)));
        return {cancelled:true};
      }
      if(b.resolve){
        await access(t,db,uid,false);
        if(!/^tel_[a-f0-9]{32}$/.test(b.resolve)||c.live!==true)fail();
        const base='users/'+uid+'/',ref=db.doc(base+'notificationEvents/'+b.resolve);
        const n=(await t.get(ref)).data();
        if(!n?.phoneDraft)fail();
        if(b.discard!==true){
          const cat=await category(t,db,uid,b.categoryId);
          if(typeof b.counterparty!=='string'||!safe(b.counterparty)||b.counterparty.length>100||
             typeof b.amountText!=='string'||!/^\d{1,6}(\.\d{1,2})?$/.test(b.amountText)||+b.amountText<=0||
             typeof b.payment!=='string'||!Object.hasOwn(payments,b.payment))fail();
          const row=expense({counterparty:b.counterparty.trim(),amountText:b.amountText,payment:b.payment,
            date:n.phoneDraft.date},cat,b.resolve,Date.now());
          t.create(db.doc(base+'householdTransactions/'+b.resolve),row);
        }
        t.delete(ref);return {resolved:true};
      }
      const epoch=await access(t,db,uid);
      if(b.status)return {linked:!!old?.linked&&old.epoch===epoch,last:old?.last||'',did:c.did};
      if(!digits(b.phone)||b.consent!==true||!await category(t,db,uid,b.categoryId))fail();
      const number=hash('number:'+b.phone);
      const link=(await t.get(db.doc('phoneLinks/'+number))).data();
      if(link&&link.uid!==uid)throw new HttpsError('already-exists','Number already linked');
      if(link&&link.epoch===epoch){
        t.set(db.doc('phoneLinks/'+number),{...link,categoryId:b.categoryId});
        return {linked:true,did:c.did,last:old.last};
      }
      if(link)t.delete(db.doc('phoneLinks/'+number));
      if(old?.issued>Date.now()-10000)throw new HttpsError('resource-exhausted','Please wait');
      const pin=String(randomInt(10000000,100000000)),until=Date.now()+300000;
      const pending=hash('code:'+number+':'+pin);
      if(old?.pending)t.delete(db.doc('phoneCodes/'+old.pending));
      t.create(db.doc('phoneCodes/'+pending),{uid,number,epoch,until,categoryId:b.categoryId,expiresAt:new Date(until)});
      t.set(owner,{...(link?{}:old),pending,issued:Date.now()});
      return {pin,until,did:c.did,dry:c.live!==true};
    });
  });
  const phoneExpense=onRequest(opts,async(req,res)=>{
    res.set('Cache-Control','no-store').type('text/plain');
    try{
      const b=req.body;
      if(req.method!=='POST'||!req.is('application/x-www-form-urlencoded')||req.rawBody.length>8192||
        typeof b?.secret!=='string'||!/^[a-f0-9]{64}$/.test(b.secret)||!digits(b.ApiPhone)||
        typeof b.ApiCallId!=='string'||!/^[-\w.]{1,100}$/.test(b.ApiCallId))fail();
      const {db,c,hash}=await config();
      if(!timingSafeEqual(Buffer.from(b.secret),Buffer.from(c.hook))||c.did!==b.ApiDID)fail();
      const number=hash('number:'+b.ApiPhone),call=hash('call:'+c.did+':'+b.ApiCallId);
      const linkRef=db.doc('phoneLinks/'+number),ref=db.doc('phoneCalls/'+call);
      const dry=c.live!==true;
      async function verify(t,s){
        if(!s||s.phone!==number||s.call!==call||s.until<=Date.now()||s.dry!==dry)fail();
        const link=(await t.get(linkRef)).data();
        if(link?.uid!==s.uid||link.version!==s.version||link.epoch!==await access(t,db,s.uid))fail();
        return category(t,db,s.uid,s.categoryId);
      }
      const outcome=await db.runTransaction(async t=>{
        const now=Date.now(),s=(await t.get(ref)).data();
        if(!s){
          let link=(await t.get(linkRef)).data();
          if(!link){
            if(!b.pin)return 'read=t-ניהול כספים הקישו קוד הפעלה חד פעמי ממסך הוספת פעולות=pin,,8,8,12,Digits';
            const guard=db.doc('phoneAttempts/'+number),attempt=(await t.get(guard)).data();
            const count=attempt?.until>now?attempt.count:0;
            if(count>=5)return end('נסו שוב בעוד רבע שעה');
            if(typeof b.pin!=='string'||!/^\d{8}$/.test(b.pin))fail();
            const key=hash('code:'+number+':'+b.pin),codeRef=db.doc('phoneCodes/'+key);
            const code=(await t.get(codeRef)).data();
            if(!code||code.until<=now||code.number!==number){
              t.set(guard,{count:count+1,until:now+900000,expiresAt:new Date(now+900000)});
              return end('הקוד שגוי או פג תוקף');
            }
            const owner=db.doc('phoneOwners/'+hash('uid:'+code.uid)),old=(await t.get(owner)).data();
            if(old?.pending!==key||code.epoch!==await access(t,db,code.uid))fail();
            link={uid:code.uid,epoch:code.epoch,categoryId:code.categoryId,version:random()};
            if(old.linked&&old.number!==number)t.delete(db.doc('phoneLinks/'+old.number));
            t.set(owner,{linked:true,number,last:b.ApiPhone.slice(-4),epoch:code.epoch});
            t.create(linkRef,link);t.delete(codeRef);t.delete(guard);
          }else if(link.epoch!==await access(t,db,link.uid))return end('יש לשייך מחדש באפליקציה');
          t.create(ref,{...link,call,phone:number,phase:'agree',dry,id:'tel_'+random(),until:now+300000,expiresAt:new Date(now+300000)});
          return read((dry?'בדיקה ללא שמירה ':'')+'להקלטת הוצאה ותמלול בגרוק הקישו אחת לביטול שתיים','agree');
        }
        if(s.phase==='closed')return end('השיחה הסתיימה');
        const cat=await verify(t,s);
        const next=step(s,{...b,ApiPhone:number,ApiCallId:call},x=>x,now);
        const close=()=>t.set(ref,{phase:'closed',expiresAt:new Date(now+86400000)});
        if(next.commit){
          if(!s.partial&&(!cat||cat.name!==s.row.categoryName))fail();
          if(!dry){
            const base='users/'+s.uid+'/';
            if(s.partial)t.create(db.doc(base+'notificationEvents/'+s.id),{
              title:'הוצאה מהטלפון ממתינה להשלמה',body:s.partial.text,date:now,popup:true,phoneDraft:s.partial});
            else t.create(db.doc(base+'householdTransactions/'+s.id),s.row);
          }
          close();return end(dry?'לא נשמר דבר':s.partial?'הטיוטה נשלחה להשלמה במרכז ההודעות':'ההוצאה נשמרה');
        }
        if(s.phase==='closed')close();else t.set(ref,s);
        return next;
      });
      if(!outcome.file)return res.send(outcome);
      const check=async t=>{
        const s=(await t.get(ref)).data();
        if(s?.phase!=='working'||s.file!==outcome.file)fail();
        const cat=await verify(t,s);
        return {s,cat};
      };
      const audio=await download(outcome.file,c.token);
      const {s}=await db.runTransaction(check);
      const {text}=await transcribe({auth:{uid:s.uid},data:{audio,consent:true,mime:'audio/wav',lang:'he'}},true);
      const draft=parse(text);
      return res.send(await db.runTransaction(async t=>{
        const {s,cat}=await check(t);
        s.phase='review';
        if(!draft||!safe(draft.counterparty||'')||!Object.hasOwn(payments,draft.payment)||!cat){
          s.partial={text:text.slice(0,300),amountText:draft?.amountText||'',counterparty:draft?.counterparty||'',
            payment:draft?.payment||'',date:draft?.date||today(),categoryId:cat?.id||''};
          t.set(ref,s);
          return read('חסרים פרטים זוהה '+safe(text).slice(0,110)+' לשליחה להשלמה באפליקציה הקישו אחת '+(s.round<3?'להקלטה מחדש שתיים ':'')+'לביטול שלוש','choice'+s.round);
        }
        s.row=expense(draft,cat,s.id,Date.now());t.set(ref,s);return review(s.row,s.round,dry);
      }));
    }catch{return res.send(end('לא ניתן לאשר את הפעולה בדקו באפליקציה לפני ניסיון נוסף'));}
  });
  return {phoneExpense,phoneTicket};
};
