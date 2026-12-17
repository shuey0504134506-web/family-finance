'use strict';
const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const {HttpsError}=require('firebase-functions/v2/https');
const {FREE_MODELS}=require('./routing');

function encryptionKey(){
  const key=Buffer.from(process.env.AI_VAULT_KEY || '', 'base64');
  if(key.length!==32) throw new HttpsError('failed-precondition','שירות שמירת המפתחות אינו זמין כרגע.');
  return key;
}
function seal(uid,providers){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv);
  cipher.setAAD(Buffer.from('personal-ai/v1/'+uid));
  const data=Buffer.concat([cipher.update(JSON.stringify(providers)),cipher.final()]);
  return {iv:iv.toString('base64'),data:data.toString('base64'),tag:cipher.getAuthTag().toString('base64')};
}
function open(uid,record){
  const cipher=createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(record.iv,'base64'));
  cipher.setAAD(Buffer.from('personal-ai/v1/'+uid));
  cipher.setAuthTag(Buffer.from(record.tag,'base64'));
  return JSON.parse(Buffer.concat([cipher.update(Buffer.from(record.data,'base64')),cipher.final()]).toString());
}
const accountPattern=/^[a-f0-9]{32}$/i;
async function cloudflareAccount(token,selected){
  const invalid=(reason,accounts=[])=>new HttpsError('invalid-argument',
    'לא ניתן לחבר את Cloudflare. בדקו את המפתח ואת החשבון שנבחר.',{reason,accounts});
  if(selected!==undefined&&(typeof selected!=='string'||!accountPattern.test(selected)))throw invalid('id');
  const signal=AbortSignal.timeout(8000);
  async function get(path,reason){
    try{
      const response=await fetch('https://api.cloudflare.com/client/v4/accounts'+path,{
        headers:{Authorization:'Bearer '+token},redirect:'error',signal
      });
      if(response.status===401||response.status===403)throw invalid(reason);
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!data?.success||!Array.isArray(data.result))throw Error();
      return data.result;
    }catch(error){
      if(error instanceof HttpsError)throw error;
      throw new HttpsError('unavailable','לא ניתן לבדוק את Cloudflare כרגע. נסו שוב בעוד רגע.');
    }
  }
  let id=selected;
  if(!id){
    const accounts=(await get('?per_page=50','discovery'))
      .filter(item=>typeof item?.id==='string'&&accountPattern.test(item.id))
      .map(item=>({id:item.id,name:typeof item.name==='string'?item.name.slice(0,80):''}));
    if(!accounts.length)throw invalid('discovery');
    if(accounts.length>1)throw invalid('choose',accounts);
    id=accounts[0].id;
  }
  // Check access without running inference or sending any financial information.
  await get('/'+id+'/ai/models/search?per_page=1','workers');
  return id;
}
async function changes(input,accountId){
  if(!input || typeof input!=='object'||Array.isArray(input)||!Object.keys(input).length)
    throw new HttpsError('invalid-argument','יש להזין מפתח או לבחור הסרה.');
  const patch={};
  for(const [id,key] of Object.entries(input)){
    if(!Object.hasOwn(FREE_MODELS,id)|| (key!==null && (typeof key!=='string'||!(/^[A-Za-z0-9._~+/=-]{20,400}$/).test(key))))
      throw new HttpsError('invalid-argument','יש לבדוק את פורמט המפתח.');
    patch[id]=key===null?null:{apiKey:key,model:'auto',enabled:true,freeConfirmed:true};
  }
  if(patch.cloudflare)patch.cloudflare.accountId=await cloudflareAccount(patch.cloudflare.apiKey,accountId);
  return patch;
}
async function savePersonal(db,uid,input){
  const patch=await changes(input.keys,input.cloudflareAccountId);
  const ref=db.collection('aiVault').doc(uid);
  const access=db.collection('aiAccess').doc(uid);
  return db.runTransaction(async tx=>{
    const record=(await tx.get(ref)).data();
    if((record?.revision??0)!==input.revision)throw new HttpsError('failed-precondition','המפתחות השתנו. יש לפתוח מחדש את ההגדרות.');
    const providers=record?open(uid,record):{};
    for(const [id,value] of Object.entries(patch)){
      if(value)providers[id]=value;
      else delete providers[id];
    }
    const ids=Object.keys(providers), enabled=ids.length>0;
    const revision=Date.now();
    const actionsAt=patch.groq!==undefined?revision:record?.actionsAt??revision;
    if(enabled)tx.set(ref,{...seal(uid,providers),revision,actionsAt});
    else tx.delete(ref);
    const status={personal:true,providers:ids,enabled,actionsEnabled:enabled,actionsAt,revision:enabled?revision:0};
    tx.set(access,status);
    return status;
  });
}
async function personalConfig(db,uid,input){
  if(input?.sessionKeys){
    if(input.sessionOwner!==uid)throw new HttpsError('permission-denied','החשבון התחלף.');
    const providers=await changes(input.sessionKeys,input.cloudflareAccountId);
    if(Object.values(providers).some(v=>!v))throw new HttpsError('invalid-argument','מפתח לא תקין.');
    return {providers,updatedAt:Number(input.sessionRevision)||0,model:'auto',perUserDaily:200,reviewCacheEnabled:false};
  }
  const record=(await db.collection('aiVault').doc(uid).get()).data();
  if(!record)throw new HttpsError('failed-precondition','יש להוסיף מפתח אישי בהגדרות תחת מנועי AI.');
  const providers=open(uid,record);
  return {providers,updatedAt:record.revision,model:'auto',perUserDaily:200};
}
module.exports={personalConfig,savePersonal,changes,seal,open};
