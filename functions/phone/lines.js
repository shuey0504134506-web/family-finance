'use strict';
const {createCipheriv,createDecipheriv,randomBytes}=require('node:crypto');

// Migrate the previous single hashed phone without asking its owner to re-enrol.
function linesOf(owner){
  if(Array.isArray(owner?.lines))return owner.lines;
  return owner?.linked&&owner.number?[{number:owner.number,last:owner.last}]:[];
}
function linkedState(lines,epoch,defaults){
  return {lines,epoch,defaults,linked:lines.length>0,number:lines[0]?.number||'',last:lines[0]?.last||''};
}
function seal(phone,number,uid,hash){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',Buffer.from(hash('display:'+uid),'hex'),iv);
  cipher.setAAD(Buffer.from(number));
  const data=Buffer.concat([cipher.update(phone,'utf8'),cipher.final()]);
  return {number,last:phone.slice(-4),sealed:Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64')};
}
function display(line,uid,hash){
  const id=hash('disconnect:'+uid+':'+line.number);
  const masked={id,last:line.last};
  if(!line.sealed)return masked;
  try{
    const bytes=Buffer.from(line.sealed,'base64');
    const decipher=createDecipheriv('aes-256-gcm',Buffer.from(hash('display:'+uid),'hex'),bytes.subarray(0,12));
    decipher.setAAD(Buffer.from(line.number));
    decipher.setAuthTag(bytes.subarray(12,28));
    const phone=Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString();
    return {...masked,phone};
  }catch{return masked;}
}
module.exports={linesOf,linkedState,seal,display};
