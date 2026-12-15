'use strict';
// Single-process, allowlisted sandbox. No access to production accounts.
const {randomBytes,timingSafeEqual}=require('node:crypto');
const {prepareActionInput}=require('../functions/ai/action-drafts');
const payments={direct:'דיירקט',cash:'מזומן',credit:'אשראי',transfer:'העברה',check:'שיק'};
function parse(text) {
  const input=text.trim().replace(/^(הוצאתי|שילמתי) ([\d.]+)(?: שקל(?:ים)?| ₪)? ב(?!מזומן|אשראי|דיירקט|העברה|שיק|צ׳ק)([א-ת])/u,'$1 $2 עבור $3');
  const {drafts,segments}=prepareActionInput({text:input,currency:'ILS',categories:[],
    payments:Object.keys(payments).map(key=>({key,type:'expense'})),
    date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(new Date())});
  const d=drafts[0];
  if(segments.length || drafts.length!==1 || d.type!=='expense' || d.currency!=='ILS' ||
    !/^\d{1,6}(\.\d{1,2})?$/.test(d.amountText) || +d.amountText<=0) return null;
  return d;
}
const end=t=>'id_list_message=t-'+t+'&go_to_folder=hangup';
const reject=end('לא ניתן להמשיך בשיחה');
const equal=(a,b)=>typeof a==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a),Buffer.from(b));
function pilot(env,transcribe,now=Date.now){
  const {HOOK,PHONE,DID,PIN}=env;
  if(!HOOK || HOOK.length<32 || !/^0\d{8,9}$/.test(PHONE||'') ||
     !/^0\d{8,9}$/.test(DID||'') || !/^\d{6}$/.test(PIN||'')) throw Error('Missing pilot settings');
  const calls=new Map();
  let attempts=[];
  return async b=>{
    if(!equal(b.secret,HOOK)||b.ApiPhone!==PHONE||b.ApiDID!==DID||
       !/^[\w.-]{1,100}$/.test(b.ApiCallId||'')) return reject;
    const id=b.ApiCallId, time=now();
    for(const [key,s] of calls) if(time>=s.expiry) calls.delete(key);
    let s=calls.get(id);
    if(!s){
      attempts=attempts.filter(t=>time-t<600000);
      if(attempts.length>=5 || b.pin || b.clip || b.confirm) return reject;
      attempts.push(time);
      s={phase:'pin',expiry:time+180000,file:randomBytes(12).toString('hex')};
      calls.set(id,s);
      return 'read=t-קו ניסוי ללא שמירה בחשבון הקישו קוד אישי=pin,,6,6,8,Digits';
    }
    if(s.phase==='pin'){
      s.phase='closed';
      if(!equal(b.pin,PIN)||b.clip||b.confirm) return reject;
      s.phase='consent';
      return 'read=t-הקלטה תישמר בימות המשיח ותישלח לגרוק לתמלול השתמשו בנתוני דוגמה בלבד להסכמה הקישו אחת=agree,,1,1,8,Digits';
    }
    if(s.phase==='consent'){
      s.phase='closed';
      if(b.agree!=='1'||b.clip||b.confirm) return reject;
      s.phase='record';
      return 'read=t-אמרו הוצאה אחת ובסיום הקישו סולמית=clip,,record,/9,'+s.file+',no,no,no,1,15';
    }
    if(s.phase==='record'){
      s.phase='closed';
      if(!b.clip||b.confirm) return reject;
      // Never fetch an incoming path or URL.
      try {
        const d=parse(await transcribe(s.file));
        if(!d || now()>=s.expiry) return end('לא זוהתה הוצאה בודדת לא נשמר דבר');
        const cents=Math.round(+d.amountText*100);
        const amount=Math.floor(cents/100)+' שקלים'+(cents%100?' ועוד '+cents%100+' אגורות':'');
        s.phase='review';
        return 'read=t-הוצאה של '+amount+' '+d.counterparty.replace(/[^א-ת ]/gu,' ')+' '+(payments[d.payment]||'')+' לאישור ניסוי הקישו אחת לביטול שתיים=confirm,,1,1,8,Digits';
      } catch {return end('התמלול נכשל לא נשמר דבר');}
    }
    if(s.phase!=='review') return reject;
    s.phase='closed';
    return end(b.confirm==='1'?'הניסוי אושר לא נרשמה הוצאה בחשבון':'בוטל לא נשמר דבר');
  };
}
module.exports={pilot,parse};
