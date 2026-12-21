'use strict';

const {matchesCategory}=require('./spaces');
const {build,notice}=require('./actions');

function normalized(text){
  return text.normalize('NFKC').toLowerCase().replace(/[\u0591-\u05c7]/gu,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

function categoryFor(text,categories,kind,businessId){
  const name=normalized(text);
  if(!name)return null;
  const eligible=categories.filter(c=>c.active===true&&matchesCategory(c,businessId)&&c.type===kind);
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

// The fallback draft and ledger entry share an ID. A manual correction
// or discard while the provider is responding always wins.
async function processJob({db,job,authorize,speech}){
  const {uid,id,draft}=job;
  const base='users/'+uid+'/';
  const eventRef=db.doc(base+'notificationEvents/'+id);
  const canTranscribe=await db.runTransaction(t=>authorize(t,job));
  const heard={};
  if(canTranscribe){
    await Promise.all(Object.entries(draft.recordings).map(async ([field,file])=>{
      try{heard[field]=clean(await speech(uid,file,field));}
      catch{heard[field]='';}
    }));
  }
  await db.runTransaction(async t=>{
    const pending=(await t.get(eventRef)).data();
    if(!pending?.phoneDraft||!pending.processingUntil)return;
    const allowed=canTranscribe&&await authorize(t,job);
    const data={...draft,counterparty:heard.counterparty||'',title:heard.title||''};
    let category=null;
    if(allowed&&draft.categoryId){
      const cat=(await t.get(db.doc(base+'categories/'+draft.categoryId))).data();
      if(cat?.active===true&&cat.type===data.kind&&matchesCategory(cat,draft.businessId))
        category={...cat,id:draft.categoryId};
      else data.categoryId='';
    }else if(allowed&&heard.category){
      const snap=await t.get(db.collection(base+'categories'));
      category=categoryFor(heard.category,snap.docs.map(d=>({...d.data(),id:d.id})),data.kind,draft.businessId);
      data.categoryId=category?.id||'';
    }
    const now=Date.now();
    const row=allowed&&build(data,category,id,now,draft.businessId);
    if(row){
      const {collection,event}=notice(data.kind,row,now);
      t.create(db.doc(base+collection+'/'+id),row);
      t.set(eventRef,event);
    }else{
      const body=[draft.businessName,data.text,data.amountText,data.counterparty,data.title,heard.category].filter(Boolean).join(' ').slice(0,450);
      t.set(eventRef,{title:'פעולה מהטלפון ממתינה להשלמה',body,date:now,popup:true,phoneDraft:data});
    }
  });
}

module.exports={processJob};
