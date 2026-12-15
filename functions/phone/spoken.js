'use strict';
const {payments}=require('./core');
const aliases={דיירקט:'direct',דירקט:'direct',דביט:'direct',מזומן:'cash',אשראי:'credit',העברה:'transfer',שיק:'check',צק:'check'};
const clean=s=>s.replace(/[׳'״"]/g,'').trim();
function directVariant(word){
  if(!/^די[א-ת]{3,5}$/.test(word))return false;
  // A single substitution, deletion or insertion in a payment context.
  return ['דיירקט','דירקט'].some(target=>{
    if(Math.abs(word.length-target.length)>1)return false;
    let i=0;
    while(i<word.length&&word[i]===target[i])i++;
    return word.slice(i+(word.length>=target.length?1:0))===target.slice(i+(target.length>=word.length?1:0));
  });
}
function spokenPayment(text){
  const hits=new Set();
  const explicit=/(?:אמצעי|צורת|אופן)\s+(?:ה)?תשלום\s*[:־-]?\s*/u.test(text);
  for(const match of text.matchAll(/(?:^|\s)([א-ת׳'״"]+)(?=[.,!?;:\s]|$)/gu)){
    const word=clean(match[1]),token=word.replace(/^ב/,'');
    const prefix=text.slice(0,match.index).trim();
    const context=word.startsWith('ב')||/(?:תשלום|שילמתי|כרטיס)[:־-]?$/.test(prefix);
    if(!context&&!explicit&&!/^(?:דיירקט|דירקט|דיינקט)$/.test(word))continue;
    const key=aliases[token]||((context||explicit||token==='דיינקט')&&directVariant(token)?'direct':'');
    if(key)hits.add(key);
  }
  if(hits.size===1)return [...hits][0];
  if(hits.size>1||explicit||/(?:^|\s)(?:ב?ביט|ב?פייבוקס|ב?פייפאל|ב?אפל פיי|ב?גוגל פיי|ב?כרטיס|ללא תשלום)(?:\s|$|[.,])/.test(text))return null;
  return '';
}
function fields(text,cats){
  const labels=[...text.matchAll(/(?:^|[\s.,])((?:שם\s+)?(?:ה)?עסק|סכום|קטגוריה|(?:צורת|אמצעי|אופן)\s+ה?תשלום)\s*[:־-]?\s+/gu)];
  const values={};
  for(const [i,m] of labels.entries()){
    const key=m[1].endsWith('עסק')?'name':m[1].endsWith('תשלום')?'method':m[1];
    if(Object.hasOwn(values,key))return {};
    values[key]=text.slice(m.index+m[0].length,labels[i+1]?.index).trim().replace(/[.,!?]+$/,'').trim();
  }
  const amount=values['סכום']?.match(/^(\d{1,6}(?:\.\d{1,2})?)\s*(?:שקל(?:ים)?|₪|ש"ח)?$/);
  const type=/^(?:הכנסה|קיבלתי|הכנסתי)/.test(text)?'income':'expense';
  const matches=cats.filter(c=>c.type===type&&c.name===values['קטגוריה']);
  if(!amount||!values.name||values.name.length>80||/[.!?]/.test(values.name)||matches.length!==1)return {};
  return {amountText:amount[1],counterparty:values.name,categoryId:matches[0].id,kind:type};
}
function settle(d,text,defaults){
  if(!['expense','income'].includes(d.kind))return d;
  const spoken=spokenPayment(text);
  if(spoken===null){d.payment='';d.review=true;return d;}
  const fallback=defaults?.[d.kind];
  if(spoken)d.payment=spoken;
  else if(Object.hasOwn(payments,fallback))d.payment=fallback;
  return d;
}
module.exports={fields,settle,spokenPayment};
