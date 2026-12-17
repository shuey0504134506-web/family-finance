'use strict';
const {HttpsError}=require('firebase-functions/v2/https');
const types={
  pdf:['application/pdf','255044462d'],
  png:['image/png','89504e470d0a1a0a'],
  jpg:['image/jpeg','ffd8ff'],
};
function canonicalFileName(name, extension){
  const stem=String(name||'').replace(/\.[^.]*$/,'').replace(/[^a-zA-Zא-ת0-9_-]/g,'-').slice(0,70)||'guide';
  return stem+'.'+extension;
}
function referencesFile(approval,id){
  return [approval?.notice,...(approval?.noticeHistory??[])].some(notice=>notice?.file?.id===id);
}
function validateFile(input){
  const reject=()=>{throw new HttpsError('invalid-argument','אפשר לצרף PDF, PNG או JPG עד 700 ק״ב.');};
  if(!input||typeof input.data!=='string'||input.data.length>960000)reject();
  const bytes=Buffer.from(input.data,'base64');
  if(bytes.length>700*1024||bytes.toString('base64')!==input.data)reject();
  const ext=Object.keys(types).find(key=>input.mime===types[key][0]&&bytes.subarray(0,8).toString('hex').startsWith(types[key][1]));
  if(!ext)reject();
  if(ext==='pdf'&&!bytes.subarray(-1024).includes('%%EOF'))reject();
  return {name:canonicalFileName(input.name,ext),mime:types[ext][0],data:input.data};
}
async function attach(db,file){
  if(!file)return null;
  const checked=validateFile(file);
  const ref=db.collection('noticeFiles').doc();
  await ref.create({...checked,createdAt:Date.now()});
  return {id:ref.id,name:checked.name};
}
async function download(db,uid,id){
  if(typeof id!=='string'||!/^[a-zA-Z0-9]{20}$/.test(id))throw new HttpsError('invalid-argument','קובץ לא תקין.');
  const access=(await db.collection('approvals').doc(uid).get()).data();
  if(!referencesFile(access,id))
    throw new HttpsError('permission-denied','אין גישה לקובץ.');
  const record=(await db.collection('noticeFiles').doc(id).get()).data();
  if(!record)throw new HttpsError('not-found','הקובץ אינו זמין.');
  return validateFile(record);
}
module.exports={attach,download,validateFile};
