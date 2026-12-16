'use strict';

const {build,notice}=require('./actions');

function normalized(text){
  return text.normalize('NFKC').toLowerCase().replace(/[\u0591-\u05c7]/gu,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

function categoryFor(text,categories,kind){
  const name=normalized(text);
  if(!name)return null;
  const eligible=categories.filter(c=>c.active===true&&c.scope==='household'&&c.type===kind);
  const exact=eligible.filter(c=>normalized(c.name)===name);
  if(exact.length)return exact.length===1?exact[0]:null;
  const spoken=name.replace(/^(?:ב?קטגוריה|ב?קטגוריית|הקטגוריה היא) /u,'');
  const matches=eligible.filter(c=>normalized(c.name)===spoken);
  return matches.length===1?matches[0]:null;
}

function clean(value){
  if(typeof value!=='string')return '';
  const text=value.trim().replace(/[.!?,]+$/u,'').trim();
  if(!/[א-תa-z0-9]/i.test(text)||/^(תודה( רבה)?|כתוביות.*|לא ברור|מוזיקה|תודה שצפיתם|לא יודע|לא יודעת)$/iu.test(text))return '';
  return text;
}

// The job and the ledger share a single identifier. A delayed retry cannot
// recreate an entry after a manual correction or a successful commit.
async function processJob({db,ref,authorize,speech}){
  const job=await db.runTransaction(async t=>{
    const value=(await t.get(ref)).data();
    if(!value)return null;
    if(value.claimedUntil>Date.now())throw Error('Processing in progress');
    const allowed=await authorize(t,value);
    t.set(ref,{...value,claimedUntil:Date.now()+90000});
    return {...value,allowed};
  });
  if(!job)return;
  const {uid,id,draft}=job;
  const heard={};
  if(job.allowed){
    await Promise.all(Object.entries(draft.recordings).map(async ([field,file])=>{
      try{heard[field]=clean(await speech(uid,file,field));}
      catch{heard[field]='';}
    }));
  }
  await db.runTransaction(async t=>{
    if(!(await t.get(ref)).data())return;
    const base='users/'+uid+'/';
    const eventRef=db.doc(base+'notificationEvents/'+id);
    const allowed=job.allowed&&await authorize(t,job);
    const data={...draft,counterparty:heard.counterparty||'',title:heard.title||''};
    let category=null;
    if(allowed&&heard.category){
      const snap=await t.get(db.collection(base+'categories'));
      category=categoryFor(heard.category,snap.docs.map(d=>({...d.data(),id:d.id})),data.kind);
      data.categoryId=category?.id||'';
    }
    const now=Date.now();
    const row=allowed&&build(data,category,id,now);
    if(row){
      const {collection,event}=notice(data.kind,row,now);
      t.create(db.doc(base+collection+'/'+id),row);
      t.create(eventRef,event);
    }else{
      const body=[data.text,data.amountText,data.counterparty,data.title,heard.category].filter(Boolean).join(' ').slice(0,450);
      t.create(eventRef,{title:'פעולה מהטלפון ממתינה להשלמה',body,date:now,popup:true,phoneDraft:data});
    }
    t.delete(ref);
  });
}

module.exports={processJob};
