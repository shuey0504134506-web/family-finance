'use strict';

const {matchesCategory}=require('./spaces');
const {randomBytes}=require('node:crypto');
const {prepareActionInput}=require('../ai/action-drafts');
const payments={direct:'דיירקט',cash:'מזומן',credit:'אשראי',transfer:'העברה',check:'שיק'};
function parse(text,allowIncome=false) {
  const input=text.trim().replace(/^(הוצאתי|שילמתי) ([\d.]+)(?: שקל(?:ים)?| ₪)? ב(?!מזומן|אשראי|דיירקט|העברה|שיק|צ׳ק)([א-ת])/u,'$1 $2 עבור $3');
  const {drafts,segments}=prepareActionInput({text:input,currency:'ILS',categories:[],
    payments:Object.keys(payments).flatMap(key=>[{key,type:'expense'},{key,type:'income'}]),
    date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date())});
  const d=drafts[0];
  if(segments.length || drafts.length!==1 || (d.type!=='expense'&&!(allowIncome&&d.type==='income')) || d.currency!=='ILS' ||
    !/^\d{1,6}(\.\d{1,2})?$/.test(d.amountText) || +d.amountText<=0) return null;
  return d;
}

const fail=()=>{throw Error('invalid phone session')};
const end=t=>'id_list_message=t-'+t+'&go_to_folder=hangup';
const safe=t=>t.replace(/[^א-תa-zA-Z0-9 ]/gu,' ').trim();
const read=(t,key)=>'read=t-'+t+'='+key+',,1,1,8,No';
// Yemot read fields 5, 11–13: wait one second, play once, pass the
// non-digit marker next on timeout. Only an actual 1 can commit.
const timed=(text,key)=>'read=t-'+text+'='+key+',,1,1,1,No,,,,,1,Ok,next';
function confirmation(summary,choice,round){
  return timed(summary+'.t-'+choice+' הקישו אחת','choice'+round);
}
function record(s){
  return 'read=t-הקליטו את הפעולות שברצונכם להוסיף.t-בסיום הקישו סולמית=clip'+s.round+',,record,/9,'+s.file+',no,no,no,1,45';
}
function expense(d,category,id,time,businessId){
  if(!d || !Object.hasOwn(payments,d.payment) || !safe(d.counterparty) ||
     category?.active!==true || !matchesCategory(category,businessId)||!['expense','income'].includes(category.type)||
     !safe(category.name)||category.name.length>60) fail();
  const [year,month]=d.date.split('-').map(Number);
  return {id,...(businessId?{businessId}:{}),type:category.type,currency:'ILS',amountAgorot:Math.round(+d.amountText*100),year,month,date:d.date,
    yearMonth:d.date.slice(0,7),counterparty:d.counterparty,categoryId:category.id,
    categoryName:category.name,paymentMethod:d.payment,note:'',titheStatus:'liable',
    isTithePayment:false,createdAt:time,updatedAt:time};
}
function review(row,round,dry){
  const n=row.amountAgorot;
  const amount=Math.floor(n/100)+' שקלים'+(n%100?' ועוד '+n%100+' אגורות':'');
  return confirmation((dry?'ניסוי ללא שמירה ':'')+'הוצאה למשק הבית '+amount+' '+safe(row.counterparty)+' '+payments[row.paymentMethod]+' בקטגוריה '+safe(row.categoryName),'לאישור',round);
}
function step(s,b,hash,time){
  if(!s||s.until<=time||s.phone!==hash(b.ApiPhone)) fail();
  if(s.phase==='start'){
    if(!b.pin)return 'read=t-ניהול כספים הקישו את הקוד החד פעמי=pin,,8,8,12,No';
    if(!/^\d{8}$/.test(b.pin)||hash(b.pin)!==s.pin){
      if(++s.errors>=3)s.phase='closed';
      return end('קוד שגוי');
    }
    s.call=hash(b.ApiCallId);delete s.pin;s.phase='agree';
    return read((s.dry?'ניסוי בנתוני דוגמה בלבד ':'')+'ההקלטה תישמר בימות המשיח ותישלח לגרוק לתמלול להסכמה הקישו אחת לביטול שתיים','agree');
  }
  if(s.call!==hash(b.ApiCallId))fail();
  if(s.phase==='agree'&&b.agree==='1'){
    s.phase='record';s.round=1;s.file=randomBytes(16).toString('hex');return record(s);
  }
  if(s.phase==='record' && b['clip'+s.round]){
    s.phase='working';return {file:s.file};
  }
  if(s.phase==='review'){
    const key=s.menu||'choice';
    const choice=b[key+s.round];
    if(choice==='next'&&key!=='cancel'){
      if(key==='choice'&&s.round<3){
        s.menu='again';
        return timed('להקלטה מחדש הקישו שתיים','again'+s.round);
      }
      s.menu='cancel';
      return read('לביטול הקישו שלוש','cancel'+s.round);
    }
    if(choice==='1')return {commit:true};
    if(choice==='2'&&s.round<3){
      delete s.menu;delete s.items;delete s.row;delete s.partial;s.round++;s.file=randomBytes(16).toString('hex');s.phase='record';return record(s);
    }
  }
  if(!['agree','review'].includes(s.phase))fail();
  s.phase='closed';delete s.row;return end('בוטל לא נשמר דבר');
}
module.exports={confirmation,parse,expense,step,review,end,fail,read,safe,payments,timed};
