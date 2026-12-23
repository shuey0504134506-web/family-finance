'use strict';
const {onCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
const {randomInt,randomBytes,createHmac,timingSafeEqual}=require('node:crypto');
const {linesOf,linkedState,seal,display}=require('./lines');
const {extract,prepare,preview}=require('./batch');
const {build,notice}=require('./actions');
const {fail,step,end}=require('./core');
const vaultEnabled=require('../ai/vault-mode');
const {businesses,matchesCategory}=require('./spaces');
// Household access is the default; access to businesses requires per-line approval.
const allowsBusinesses=line=>line.businessAccess===true;
const guided=require('./guided');
const {processJob}=require('./automatic');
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
const {read,payments}=require('./core');
const digits=x=>typeof x==='string'&&/^0[2-9]\d{7,8}$/.test(x);
const catOK=c=>c?.scope==='household'&&c.active===true&&['income','expense'].includes(c.type);
const random=()=>randomBytes(16).toString('hex');
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date());
const {requirePhoneIdentity,checkBusinessSession}=require('./authorization');
module.exports=function install({secrets=[],transcribe,region,draftActions}){
  const opts={region,maxInstances:2,minInstances:0,concurrency:8,timeoutSeconds:60};
  async function config(){
    const db=getFirestore(),c=(await db.doc('phoneConfig/paired').get()).data();
    if(!c?.initialized||!c.token||!digits(c.did)||!/^[a-f0-9]{64}$/.test(c.hook))fail();
    const hash=x=>createHmac('sha256',c.hook).update(x).digest('hex');
    return {db,c,hash};
  }
  async function access(t,db,uid,ai=true){
    const get=p=>t.get(db.doc(p)).then(d=>d.data());
    // Each step still rechecks identity and grants, including transaction retries.
    // Overlap Auth with one Firestore round trip for the access documents.
    const refs=[db.doc('approvals/'+uid)];
    if(ai)refs.push(db.doc('aiAccess/'+uid));
    const [[approval,permission]]=await Promise.all([
      t.getAll(...refs),requirePhoneIdentity(getAuth(),uid)
    ]);
    const a=approval.data();
    if(!a||(a.status!=='approved'&&!(a.status==='pending'&&(await get('config/approval'))?.required!==true))||
       (a.payment&&!(a.payment.dueAt>Date.now())))fail();
    // Older clients can remove Auth without removing approvals.
    if(!ai)return;
    const grant=permission.data();
    if(grant?.actionsEnabled===true){
      if(grant.personal===true){
        if(grant.providers?.includes('groq'))return grant.actionsAt||0;
      }else if(!vaultEnabled&&(await get('phoneConfig/paired'))?.guided!==false&&
        (await get('aiConfig/main'))?.actionsEnabled===true)return grant.actionsAt||0;
    }
    if(ai==='optional')return null;
    fail();
  }

  // New guided pairings use a phone-specific generation. Existing numeric
  // generations must pass their original revocation check before migration.
  const independent=owner=>typeof owner?.epoch==='string'&&owner.epoch.startsWith('phone:')||
    linesOf(owner).some(line=>line.independent===true);
  const speechEpoch=link=>Object.hasOwn(link,'speechEpoch')?link.speechEpoch:link.epoch;
  async function validatePair(t,db,uid,owner,epoch,guidedMode){
    if(!owner||owner.epoch!==epoch)return false;
    if(guidedMode&&independent(owner)){
      await access(t,db,uid,false);
      return true;
    }
    return epoch===await access(t,db,uid);
  }
  async function category(t,db,uid,id,businessId){
    if(typeof id!=='string'||!id||id.length>120||id.includes('/'))fail();
    const cat=(await t.get(db.doc('users/'+uid+'/categories/'+id))).data();
    return matchesCategory(cat,businessId)&&cat.active===true&&['expense','income'].includes(cat.type)?{...cat,id}:null;
  }
  const phoneTicket=onCall(opts,async req=>{
    if(!req.auth)throw new HttpsError('unauthenticated','Sign in');
    const uid=req.auth.uid,b=req.data||{};
    const {db,c,hash}=await config();
    const owner=db.doc('phoneOwners/'+hash('uid:'+uid));
    if(b.playRecording!==undefined){
      const {playRecording:id,field}=b;
      if(typeof id!=='string'||!/^tel_[a-f0-9]{32}$/.test(id)||
        !['category','counterparty','title'].includes(field)||c.live!==true)fail();
      const file=await db.runTransaction(async t=>{
        await access(t,db,uid,c.guided===false);
        const draft=(await t.get(db.doc('users/'+uid+'/notificationEvents/'+id))).data()?.phoneDraft;
        const name=draft?.recordings?.[field];
        if(typeof name!=='string'||!/^[a-f0-9]{32}$/.test(name))fail();
        return name;
      });
      const audio=await download(file,c.token);
      return {audio};
    }
    return db.runTransaction(async t=>{
      const old=(await t.get(owner)).data();
      const stored=linesOf(old);
      // A direct invitation is indexed by the caller hash. An expired slot
      // may already belong to another user; never delete its replacement.
      const pendingRef=old?.pending?db.doc('phoneCodes/'+old.pending):null;
      const ownedLinks=new Set();
      if(b.cancel===true||b.consent===true){
        for(const line of stored){
          const link=(await t.get(db.doc('phoneLinks/'+line.number))).data();
          if(link?.uid===uid&&link.epoch===old.epoch)ownedLinks.add(line.number);
        }
      }
      let ownsPending=false;
      if(pendingRef){
        const invite=(await t.get(pendingRef)).data();
        ownsPending=invite?.uid===uid&&invite.directId===old.directId;
      }
      if(b.cancel===true){
        // Old clients can only see the primary number. Never remove hidden siblings.
        const target=b.lineId===undefined?stored[0]:stored.find(line=>display(line,uid,hash).id===b.lineId);
        if(b.lineId!==undefined&&!target)fail();
        if(target&&ownedLinks.has(target.number))t.delete(db.doc('phoneLinks/'+target.number));
        if(ownsPending)t.delete(pendingRef);
        const keep=stored.filter(line=>line!==target);
        if(keep.length)t.set(owner,linkedState(keep,old.epoch,old.defaults||{}));
        else{
          t.delete(owner);
          t.delete(db.doc('phoneInquiryPins/'+hash(uid)));
          t.delete(db.doc('phoneInquiryAttempts/'+hash(uid)));
        }
        t.delete(db.doc('phoneSessions/'+hash(uid)));
        return {cancelled:true};
      }
      if(b.cancelCode===true){
        if(old?.pending){
          if(ownsPending)t.delete(pendingRef);
          if(stored.length)t.set(owner,linkedState(stored,old.epoch,old.defaults||{}));
          else t.delete(owner);
        }
        return {cancelled:true};
      }
      if(b.resolve){
        await access(t,db,uid,c.guided===false);
        if(!/^tel_[a-f0-9]{32}$/.test(b.resolve)||c.live!==true)fail();
        const base='users/'+uid+'/',ref=db.doc(base+'notificationEvents/'+b.resolve);
        const n=(await t.get(ref)).data();
        if(!n?.phoneDraft)fail();
        if(b.discard!==true){
          const businessId=n.phoneDraft.businessId;
          if(businessId&&!(await businesses(t,db,uid)).some(item=>item.id===businessId))fail();
          const d={...b,kind:b.kind||n.phoneDraft.kind||'expense',date:n.phoneDraft.date};
          const cat=d.categoryId?await category(t,db,uid,d.categoryId,businessId):null;
          const row=build(d,cat,b.resolve,Date.now(),businessId);
          if(!row)fail();
          const {collection,event}=notice(d.kind,row,Date.now());
          t.create(db.doc(base+collection+'/'+b.resolve),row);
          t.set(ref,event);
        }else t.delete(ref);
        return {resolved:true};
      }
      const guidedMode=c.guided!==false;
      const speech=await access(t,db,uid,guidedMode?'optional':true);
      const valid=old&&(guidedMode&&independent(old)||speech!==null&&old.epoch===speech);
      const epoch=valid?old.epoch:guidedMode?'phone:'+random():speech;
      const transcription=vaultEnabled&&speech!==null;
      if(b.businessAccess!==undefined){
        if(typeof b.businessAccess!=='boolean'||old?.epoch!==epoch||c.guided===false)fail();
        const line=stored.find(item=>display(item,uid,hash).id===b.lineId);
        if(!line)fail();
        const ref=db.doc('phoneLinks/'+line.number);
        const link=(await t.get(ref)).data();
        if(link?.uid!==uid||link.epoch!==epoch)fail();
        line.businessAccess=b.businessAccess;
        t.set(ref,{...link,businessAccess:b.businessAccess,version:random()});
        t.set(owner,{...old,lines:stored});
        return {updated:true};
      }
      const defaults=old?.defaults||{};
      const direct=b.addNumber!==undefined;
      let number,slot;
      if(direct){
        if(b.consent!==true||b.additional!==true||b.status||typeof b.addNumber!=='string'||
           !/^0(?:[57]\d{8}|[23489]\d{7})$/.test(b.addNumber)||b.addNumber===c.did)fail();
        number=hash('number:'+b.addNumber);
        slot=hash('invite:'+number);
        const link=(await t.get(db.doc('phoneLinks/'+number))).data();
        const current=(await t.get(db.doc('phoneCodes/'+slot))).data();
        if((link&&(link.uid!==uid||link.epoch===epoch))||
           (current?.until>Date.now()&&current.uid!==uid))
          throw new HttpsError('failed-precondition','Number unavailable');
      }
      if(b.defaults){
        for(const type of ['expense','income']){
          if(!Object.hasOwn(b.defaults,type)||(b.seed===true&&Object.hasOwn(defaults,type)))continue;
          const value=b.defaults[type];
          if(value===''){delete defaults[type];continue;}
          if(typeof value!=='string'||!Object.hasOwn(payments,value)||
            (type==='income'&&!['cash','transfer','check'].includes(value)))fail();
          defaults[type]=value;
        }
        if(!direct&&((old?.linked&&old.epoch===epoch)||old?.pending))t.set(owner,{...old,defaults});
      }
      const lines=old?.epoch===epoch?stored:[];
      const waiting=ownsPending&&old.epoch===epoch&&old.until>Date.now();
      const info={directSupported:true,directLast:waiting&&old.directId?old.directLast:'',businessDefault:false,linked:lines.length>0,last:lines[0]?.last||'',did:c.did,
        lines:lines.map(line=>({...display(line,uid,hash),businessAccess:allowsBusinesses(line)})),guided:c.guided!==false,transcription,dry:c.live!==true,pending:waiting,until:old?.until||0};
      if(b.status)return info;
      if(b.consent!==true)fail();
      if(lines.length&&b.additional!==true)return info;
      if(old?.epoch!==epoch)for(const line of stored)if(ownedLinks.has(line.number))t.delete(db.doc('phoneLinks/'+line.number));
      if(old?.issued>Date.now()-10000)throw new HttpsError('resource-exhausted','Please wait');
      const until=Date.now()+300000;
      if(direct){
        const directId=random(),directLast=b.addNumber.slice(-4);
        if(ownsPending&&old.pending!==slot)t.delete(pendingRef);
        t.set(db.doc('phoneCodes/'+slot),{uid,epoch,speechEpoch:transcription?speech:null,directId,until,expiresAt:new Date(until)});
        t.set(owner,{...linkedState(lines,epoch,defaults),pending:slot,until,issued:Date.now(),directId,directLast});
        return {...info,pending:true,directLast,until};
      }
      const pin=String(randomInt(1000000000,10000000000));
      const pending=hash('code:'+pin);
      if(ownsPending)t.delete(pendingRef);
      t.create(db.doc('phoneCodes/'+pending),{uid,epoch,speechEpoch:transcription?speech:null,until,expiresAt:new Date(until)});
      t.set(owner,{...linkedState(lines,epoch,defaults),pending,until,issued:Date.now()});
      return {...info,directLast:'',pending:true,pin,until,dry:c.live!==true};
    });
  });
  const phoneExpense=onRequest({...opts,secrets},async(req,res)=>{
    const started=performance.now();
    let stage='config',configMs=0,authMs=0,listMs=0,attempts=0;
    res.set('Cache-Control','no-store').type('text/plain');
    try{
      const b=req.body;
      if(req.method!=='POST'||!req.is('application/x-www-form-urlencoded')||req.rawBody.length>8192||
        typeof b?.secret!=='string'||!/^[a-f0-9]{64}$/.test(b.secret)||!digits(b.ApiPhone)||
        typeof b.ApiCallId!=='string'||!/^[-\w.]{1,100}$/.test(b.ApiCallId))fail();
      const {db,c,hash}=await config();
      if(!timingSafeEqual(Buffer.from(b.secret),Buffer.from(c.hook))||c.did!==b.ApiDID)fail();
      configMs=Math.round(performance.now()-started);
      stage='session';
      const number=hash('number:'+b.ApiPhone),call=hash('call:'+c.did+':'+b.ApiCallId);
      const linkRef=db.doc('phoneLinks/'+number),ref=db.doc('phoneCalls/'+call);
      const dry=c.live!==true;
      async function verify(t,s,link){
        if(!s||s.phone!==number||s.call!==call||s.until<=Date.now()||s.dry!==dry)fail();
        if(link?.uid!==s.uid||link.version!==s.version||link.epoch!==s.epoch)fail();
        if(s.phase.startsWith('guided')&&s.phoneOnly===true){
          if(c.guided===false)fail();
          await access(t,db,s.uid,false);
        }else if(link.epoch!==await access(t,db,s.uid))fail();
        checkBusinessSession(link,s);
        return true;
      }
      const outcome=await db.runTransaction(async t=>{
        attempts++;
        const [sessionDoc,linkDoc]=await t.getAll(ref,linkRef);
        const now=Date.now(),s=sessionDoc.data();
        if(!s){
          let link=linkDoc.data();
          let available=[];
          if(!link){
            const guard=db.doc('phoneAttempts/'+number);
            let key,codeRef,code;
            if(!b.pin){
              key=hash('invite:'+number);
              codeRef=db.doc('phoneCodes/'+key);
              code=(await t.get(codeRef)).data();
              if(code?.directId&&code.until>now){
                const confirm='join'+hash(code.directId+':'+call).slice(0,12);
                if(!Object.hasOwn(b,confirm))return read('אם ביקשתם באפליקציה לחבר את המספר הזה לחשבון שלכם בחמש הדקות האחרונות הקישו אחת לאישור.t-אם לא ביקשתם חיבור נתקו כעת.t-להקשת קוד הקישו שתיים',confirm);
                if(b[confirm]==='1'){
                  if(code.until<=Date.now())fail();
                }else if(b[confirm]==='2')code=null;
                else return end('המספר לא חובר');
              }else code=null;
              if(!code)return 'read=t-ברוכים הבאים לניהול כספים.t-כדי לחבר את מספר הטלפון לחשבון שלכם פתחו באפליקציה את מסך הוספת פעולות באמצעות בינה מלאכותית ובחרו ברישום פעולות בטלפון.t-הפיקו קוד חד פעמי והקישו אותו כעת.t-בשיחות הבאות מהמספר הזה לא תצטרכו להקיש קוד נוסף=pin,,10,10,18,No';
            }else{
              const attempt=(await t.get(guard)).data();
              const count=attempt?.until>now?attempt.count:0;
              if(count>=5)return end('נסו שוב בעוד רבע שעה');
              if(typeof b.pin!=='string'||!/^\d{10}$/.test(b.pin))fail();
              key=hash('code:'+b.pin);
              codeRef=db.doc('phoneCodes/'+key);
              code=(await t.get(codeRef)).data();
              if(!code||code.until<=now){
                t.set(guard,{count:count+1,until:now+900000,expiresAt:new Date(now+900000)});
                return end('הקוד שגוי או פג תוקף');
              }
            }
            const owner=db.doc('phoneOwners/'+hash('uid:'+code.uid)),old=(await t.get(owner)).data();
            if(old?.pending!==key||old.directId!==code.directId||!await validatePair(t,db,code.uid,old,code.epoch,c.guided!==false))fail();
            link={uid:code.uid,epoch:code.epoch,version:random()};
            if(c.guided!==false)link.speechEpoch=speechEpoch(code);
            const lines=linesOf(old);
            lines.push({...seal(b.ApiPhone,number,code.uid,hash),independent:c.guided!==false});
            t.set(owner,linkedState(lines,code.epoch,old.defaults||{}));
            t.create(linkRef,link);t.delete(codeRef);t.delete(guard);
          }else{
            const owner=db.doc('phoneOwners/'+hash('uid:'+link.uid));
            const old=(await t.get(owner)).data(),lines=linesOf(old);
            const index=lines.findIndex(line=>line.number===number);
            if(index<0||old.epoch!==link.epoch)fail();
            if(!await validatePair(t,db,link.uid,old,link.epoch,c.guided!==false))
              return end('יש לשייך מחדש באפליקציה');
            if(c.guided!==false&&allowsBusinesses(link))available=await businesses(t,db,link.uid);
            if(!lines[index].sealed||c.guided!==false&&!independent(old)){
              if(!lines[index].sealed)lines[index]={...lines[index],...seal(b.ApiPhone,number,link.uid,hash)};
              if(c.guided!==false)for(const line of lines)line.independent=true;
              t.set(owner,{...old,lines});
            }
          }
          const session={...link,call,phone:number,phase:'agree',dry,id:'tel_'+random(),
            until:now+300000,expiresAt:new Date(now+300000)};
          if(c.guided!==false){
            session.phoneOnly=true;
            session.manualOnly=!vaultEnabled||speechEpoch(link)===null;
            session.sequence=0;
            session.prompt=guided.begin(session,available);
          }
          t.create(ref,session);
          return session.prompt||read((dry?'בדיקה ללא שמירה ':'')+'ברוכים הבאים לניהול כספים.t-להוספת פעולות באמצעות בינה מלאכותית הקישו אחת','agree');
        }
        if(s.phase==='closed')return end('השיחה הסתיימה');
        const beforeCheck=performance.now();
        await verify(t,s,linkDoc.data());
        authMs=Math.round(performance.now()-beforeCheck);
        stage=s.phase.startsWith('guided')?'menu':'classic';
        if(s.phase.startsWith('guided')){
          const replay=!Object.hasOwn(b,s.key);
          // Only consult speech permissions when entering recorded entry.
          if(!replay&&s.phase==='guidedMain'&&b[s.key]==='1'){
            const expected=speechEpoch(linkDoc.data());
            const grant=expected===null?null:(await t.get(db.doc('aiAccess/'+s.uid))).data();
            s.manualOnly=!vaultEnabled||grant?.actionsEnabled!==true||grant.personal!==true||
              !grant.providers?.includes('groq')||(grant.actionsAt||0)!==expected;
          }
          let job;
          let prompt=replay?s.prompt:guided.guidedStep(s,b,random,today());
          if(s.businesses?.length){
            const current=await businesses(t,db,s.uid);
            if(current.length!==s.businesses.length||current.some((item,i)=>{
              const previous=s.businesses[i];
              return item.id!==previous.id||item.name!==previous.name||item.include!==previous.include;
            })){
              t.set(ref,{phase:'closed',expiresAt:new Date(now+86400000)});
              return end('רשימת העסקים השתנתה אנא חייגו מחדש');
            }
          }
          if(replay)return prompt;
          if(prompt.categories)prompt=await guided.categoryPrompt(t,db,s,dry);
          else if(prompt.save){
            if(!dry&&s.manualOnly){
              t.create(db.doc('users/'+s.uid+'/notificationEvents/'+s.id),{
                title:'פעולה מהטלפון ממתינה להשלמה',body:s.draft.text,date:now,popup:true,
                phoneDraft:s.draft,
              });
            }else if(!dry){
              job={uid:s.uid,id:s.id,phone:s.phone,version:s.version,epoch:s.epoch,draft:s.draft};
              t.create(db.doc('users/'+s.uid+'/notificationEvents/'+s.id),{
                title:'פעולה מהטלפון ממתינה להשלמה',body:s.draft.text,date:now,popup:false,
                phoneDraft:s.draft,processingUntil:now+60000,
              });
            }
            delete s.draft;
            prompt=guided.post(s,dry?'ניסוי ללא שמירה':s.manualOnly?'הטיוטה נשלחה להשלמה באפליקציה':'הפעולה נקלטה בהצלחה אם יידרשו פרטים נוספים תתקבל הודעה באפליקציה');
          }else if(prompt.list){
            stage=s.list.shopping?'shopping':'tasks';
            const listStart=performance.now();
            prompt=dry?guided.post(s,'השמעת רשימות אינה זמינה במצב בדיקה'):await guided.listPrompt(t,db,s,prompt.mark===true,now);
            listMs=Math.round(performance.now()-listStart);
          }else if(prompt.account){
            stage='account';
            const message=dry?'בירור יתרה ותנועות אינו זמין במצב בדיקה':
              await guided.accountMessage(t,db,s.uid,prompt.account,today(),s);
            prompt=prompt.account===4?guided.combinedPost(s,message):guided.post(s,message);
          }
          if(s.phase==='closed')t.set(ref,{phase:'closed',expiresAt:new Date(now+86400000)});
          else{
            s.prompt=prompt;
            s.until=now+300000;
            s.expiresAt=new Date(s.until);
            t.set(ref,s);
          }
          return job?{job,prompt}:prompt;
        }
        const next=step(s,{...b,ApiPhone:number,ApiCallId:call},x=>x,now);
        const close=()=>t.set(ref,{phase:'closed',expiresAt:new Date(now+86400000)});
        if(next.commit){
          const items=s.items;
          if(!items?.length)fail();
          // Firestore transactions require all reads before the first write.
          for(const {row} of items){
            if(!row?.categoryId)continue;
            const cat=await category(t,db,s.uid,row.categoryId);
            if(!cat||cat.name!==row.categoryName||cat.type!==row.type)fail();
          }
          const base='users/'+s.uid+'/';
          if(!dry)for(const {id,kind,row,partial} of items){
            const refEvent=db.doc(base+'notificationEvents/'+id);
            if(partial)t.create(refEvent,{
              title:'פעולה מהטלפון ממתינה להשלמה',body:partial.text,date:now,popup:true,phoneDraft:partial});
            else{
              const {collection,event}=notice(kind,row,now);
              t.create(db.doc(base+collection+'/'+id),row);
              t.create(refEvent,event);
            }
          }
          close();
          const pending=items.filter(x=>x.partial).length;
          if(dry)return end('לא נשמר דבר');
          if(items.length===1)return end(pending?'הטיוטה נשלחה להשלמה במרכז ההודעות':'הפעולה נשמרה');
          return end('נשמרו '+(items.length-pending)+' פעולות'+(pending?' ונשלחו להשלמה '+pending:''));
        }
        if(s.phase==='closed')close();else t.set(ref,s);
        return next;
      });
      if(outcome.job){
        stage='saving';
        // Keep the request alive until processing ends, even if the caller hangs up.
        // Only the transaction which created the draft can reach this branch.
        try{await finishApproved(db,c,outcome.job);}
        catch{return res.send(outcome.prompt);}
        return res.send(outcome.prompt);
      }
      if(!outcome.file)return res.send(outcome);
      stage='speech';
      const check=async t=>{
        const [sessionDoc,linkDoc]=await t.getAll(ref,linkRef);
        const s=sessionDoc.data();
        if(s?.phase!=='working'||s.file!==outcome.file)fail();
        await verify(t,s,linkDoc.data());
        return {s};
      };
      const audio=await download(outcome.file,c.token);
      const {s}=await db.runTransaction(check);
      const {text}=await transcribe({auth:{uid:s.uid},data:{audio,consent:true,mime:'audio/wav',lang:'he'}},true);
      const {cats,defaults}=await db.runTransaction(async t=>{
        await check(t);
        const owner=(await t.get(db.doc('phoneOwners/'+hash('uid:'+s.uid)))).data();
        const cats=(await t.get(db.collection('users/'+s.uid+'/categories'))).docs.map(d=>({...d.data(),id:d.id})).filter(catOK);
        return {cats,defaults:owner?.defaults||{}};

      });
      // Provider calls and ID generation stay outside retryable transactions.
      const spokenDate=today();
      const drafts=await extract(text,spokenDate,cats,s.uid,draftActions,defaults);
      const items=drafts.map((d,i)=>prepare(d,i?'tel_'+random():s.id,cats,Date.now()));
      return res.send(await db.runTransaction(async t=>{
        const {s}=await check(t);
        s.phase='review';s.items=items;s.spokenDate=spokenDate;
        t.set(ref,s);
        return preview(s,text);
      }));
    }catch{return res.send(end('לא ניתן לאשר את הפעולה בדקו באפליקציה לפני ניסיון נוסף'));}
    finally{
      // Only slow requests. No audio, input, identifiers, URLs or response text.
      const totalMs=Math.round(performance.now()-started);
      if(totalMs>=1500)console.info(JSON.stringify({event:'slowPhoneRequest',stage,totalMs,configMs,authMs,listMs,attempts}));
    }
  });
  async function finishApproved(db,c,job){
    await processJob({
      db,job,
      async authorize(t,job){
        if(c.live!==true)return false;
        const link=(await t.get(db.doc('phoneLinks/'+job.phone))).data();
        if(link?.uid!==job.uid||link.version!==job.version||link.epoch!==job.epoch)return false;
        try{
          const consent=speechEpoch(link);
          if(!vaultEnabled||consent===null||await access(t,db,job.uid)!==consent)return false;
          return !job.draft.businessId||(allowsBusinesses(link)&&
            (await businesses(t,db,job.uid)).some(item=>item.id===job.draft.businessId));
        }
        catch(error){
          if(error.message==='invalid phone session')return false;
          throw error;
        }
      },
      async speech(uid,file,field){
        if(!vaultEnabled)return '';
        const audio=await download(file,c.token);
        const result=await transcribe({auth:{uid},data:{audio,consent:true,mime:'audio/wav',lang:'he'}},true,field);
        return result.text;
      },
    });
  }
  return {phoneExpense,phoneTicket};
};
