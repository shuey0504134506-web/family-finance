'use strict';
const {recognize,build,notice}=require('./actions');
const {payments,safe,read,fail}=require('./core');

// Keep the original wording for evidence. A single segment may still produce several drafts.
function segmentsOf(text){
  return text.trim().split(/(?:[;!?\n]+|[.,]\s+|\s+)(?:ו)?(?=(?:הוצאתי|שילמתי|קיבלתי|הכנסתי|קניתי|הכנסה|הוצאה|משימה|רשימת קניות|אני חייבת?|הוראת קבע)\s)/u)
    .map(x=>x.trim()).filter(Boolean).map((text,i)=>({id:i+1,text}));
}
const methods=Object.entries(payments).flatMap(([key,name])=>['expense','income'].map(type=>({name,key,type})));
function protect(d){
  const name=d.counterparty||'';
  if(name&&(name===d.text||/(?:הוצאתי|שילמתי|קיבלתי|קטגוריה|קטגוריית|במזומן|באשראי|בדיירקט|בהעברה|בשיק|שקלים|\d+\s*שקל)/u.test(name)))d.counterparty='';
  return d;
}
async function extract(text,date,cats,uid,analyze){
  const segments=segmentsOf(text);
  if(!segments.length||segments.length>20)fail();
  let result;
  if(analyze){
    try{
      result=await analyze({auth:{uid},data:{text,date,currency:'ILS',consent:true,payments:methods,
        categories:cats.map(({id,type,name})=>({id,type,name}))}},segments);
    }catch(error){
      if(!['unavailable','resource-exhausted'].includes(error.code))throw error;
    }
  }
  const out=[];
  for(const segment of segments){
    const rows=result?.drafts.filter(d=>d.sourceId===segment.id)||[];
    const local=recognize(segment.text,date,cats);
    const nums=segment.text.match(/\d+(?:[.,]\d+)?\s*(?:שקל(?:ים)?|₪)/g)||[];
    if(!rows.length){
      if(nums.length>1||/ועוד\s+\d/.test(segment.text)){
        local.counterparty='';local.amountText='';
      }
      out.push(protect(local));continue;
    }
    const uncertain=result.unresolved.includes(segment.text)||nums.length>rows.length;
    for(const row of rows){
      const kind=row.kind==='transaction'?row.type:row.kind;
      const d={kind,date,text:(rows.length===1?segment.text:row.evidence).slice(0,300),
        amountText:row.amountText||'',counterparty:row.counterparty||'',title:row.title||'',
        payment:row.payment||'',categoryId:row.categoryId||'',direction:row.direction||''};
      if(kind==='standing'&&row.type!=='expense'||row.currency&&row.currency!=='ILS')fail();
      if(row.date)d.date=row.date;
      if(rows.length===1&&local.kind===kind&&local.categoryId)d.categoryId=local.categoryId;
      const cat=cats.find(c=>c.id===d.categoryId);
      if(cat&&!segment.text.includes(cat.name)&&local.categoryId!==cat.id)d.categoryId='';
      if(uncertain)d.review=true;
      out.push(protect(d));
    }
    // Preserve unparsed words for manual completion without posting an extra transaction.
    if(uncertain&&rows.length>1)out[out.length-1].text=segment.text.slice(0,300);
  }
  if(!out.length||out.length>20)fail();
  return out;
}
function prepare(d,id,cats,now){
  const row=build(d,cats.find(c=>c.id===d.categoryId),id,now);
  if(row&&!d.review)return {id,kind:d.kind,row};
  return {id,kind:d.kind,partial:d};
}
function preview(s,text){
  const parts=s.items.map(({kind,row,partial},i)=>{
    const label=(s.items.length>1?'פעולה '+(i+1)+' ':'')+(row?.date&&row.date!==s.spokenDate?'בתאריך '+row.date.split('-').reverse().join(' ')+' ':'');
    return label+(row?safe(notice(kind,row,Date.now()).event.body):
      'חסרים פרטים '+safe(partial.text));
  });
  const pending=s.items.filter(x=>x.partial).length;
  const choice=!pending?'לאישור אחת':pending===parts.length?'לשליחה להשלמה באפליקציה אחת':
    'לאישור הפעולות המלאות ושליחת החסרות להשלמה באפליקציה אחת';
  return read([(s.dry?'ניסוי ללא שמירה ':'')+'שמעתי',safe(text.replace(/(\d)\.(\d)/g,'$1 נקודה $2')),'פירוט',...parts,choice,
    s.round<3?'להקלטה מחדש שתיים':'','לביטול שלוש'].join(' '),'choice'+s.round);
}
module.exports={extract,prepare,preview};
