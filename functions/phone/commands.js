'use strict';
const {spokenAmount}=require('../ai/action-drafts');
const {spokenPayment}=require('./spoken');

const trim=s=>s.replace(/^[\s:.,،!?-]+|[\s:.,،!?-]+$/gu,'');
const add=/^(?:נא |בבקשה )?(?:תוסיף|תוסיפי|הוסף|הוסיפו|להוסיף|תוסיפו|תרשום|תרשמי|שים|שימי)(?: לי)?\s+/u;
function segmentsOf(text){
  // Keep verbs such as "לקנות" inside a task, and do not split a request before its target.
  return text.replace(/חוב (כספי|מצרכים)[:.,]?\s+אני חייבת? ל/gu,'חוב $1 ל')
    .replace(/(?:^|[\s,.:;])(?:ו)?(?:תוסיף|תוסיפי|הוסף|הוסיפו|להוסיף|תוסיפו|תרשום|תרשמי|שים|שימי)(?: לי)?\s+(?=ל?רשימת (?:ה)?קניות|משימה|חוב |ל?קניות)/gu,' ')
    .split(/(?:[;!?\n]+|[.,]\s*|\s+)(?:ו)?(?=(?:¤\d+¤)*(?:הוצאתי|שילמתי|קיבלתי|הכנסתי|קניתי|הכנסה|הוצאה|משימה|תזכורת|ל?רשימת (?:ה)?קניות|קניי?ה|(?<!רשימת )ל?קניות|אני חייבת?|חוב(?:ות)?(?=\s+(?:מצרכים|במצרכים|כספי|חפצים|ל|מ|של |על |עבור |נוסף |בסך))|לוויתי|הלוויתי|הוראת קבע)(?:\s|:|$))/u)
    .map(trim).filter(Boolean).map((text,i)=>({id:i+1,text}));
}
function listItems(line,local,rows){
  const text=line.replace(add,'');
  const task=/^(?:משימה|תזכורת|תזכיר לי)(?=[:\s]|$)[:\s]*(?:חדשה\s+)?/u;
  if(task.test(text))return [{...local,kind:'task',title:trim(text.replace(task,''))}];
  const shopping=/^(?:ל?רשימת (?:ה)?קניות|קניי?ה|ל?קניות|צריך לקנות|לקנות)(?=[:\s]|$)[:\s]*(?:את )?/u;
  if(!shopping.test(text))return null;
  const rest=trim(text.replace(shopping,'').replace(/(?:\s+|,\s*)ו?עוד כמה דברים[.!?]*$/u,''));
  let names=rest.split(/\s*[,،;]\s*(?:ו(?=[א-ת]{2,}))?|\s+ועוד\s+|\s+ו(?=[א-ת]{2,}(?:\s|$|,))/u).map(trim).filter(Boolean);
  if(names.length===1&&rows.length>1&&rows.every(r=>r.kind==='shopping'&&r.title&&rest.includes(r.title)))names=rows.map(r=>r.title);
  return (names.length?names:['']).map(title=>({...local,kind:'shopping',title,text:title||line}));
}
function debtItem(line,local,rows,defaults){
  if(!/^חוב(?:\s|:|$)/.test(line))return null;
  const moneyUnit=/שקל(?:ים)?|₪|ש"ח/.test(line);
  const cash=/^חוב כספי/.test(line)||moneyUnit;
  const goods=/^חוב (?:ב?מצרכים|חפצים)/.test(line);
  const body=trim(line.replace(/^חוב(?: (?:כספי|ב?מצרכים|חפצים))?[:\s]*/,''));
  const who=/^(?:אני חייבת? ל|לוויתי מ|ל(?!י )|מ(?!שפחת )|הלוויתי ל)(.+)$/u.exec(body);
  const owed=/^(?:מ(?!שפחת )|הלוויתי ל)/.test(body);
  const from=body.match(/^(.+?) חייב(?:ת|ים)? לי (.+)$/);
  const direction=from||owed?'owed':who?'owe':'';
  const words=(from?from[1]+' '+from[2]:who?.[1]||body).split(/\s+/);
  const start=from?from[1].split(/\s+/).length:words[0]==='משפחת'?2:1;
  let index=words.findIndex((word,i)=>i>=start&&(/^\d/.test(word)||spokenAmount(word)||/^(?:בסך|סכום|על|של)$/.test(word)));
  if(index<0)index=start;
  const name=trim(words.slice(0,index).join(' '));
  const item=trim(words.slice(index).join(' ').replace(/^(?:בסך|סכום|על|של)\s+/,''));
  const candidate=rows.length===1&&rows[0].kind==='debt'?rows[0]:null;
  if(goods||(!cash&&item&&/(?:ביצים|ביצה|חלב|קמח|סוכר|לחם|ספר|בקבוק|חפץ|כוס|שמן)/.test(item)&&!local.amountText)){
    return {...local,kind:'goods',direction,counterparty:name,title:item,amountText:'',payment:'',review:cash||!direction};
  }
  const first=body.match(/^(\d+(?:[.,]\d+)?)\s*(?:שקל(?:ים)?|₪)?\s+ל(.+?)$/);
  if(first&&goods===false&&cash&& !direction&&spokenPayment(line)===''){
    return {...local,kind:'debt',amountText:first[1].replace(',','.'),counterparty:first[2],direction:'owe',payment:defaults.expense||'cash'};
  }
  const amount=item.match(/^(\d+(?:[.,]\d+)?)(?=\s|$)/)?.[1]?.replace(',','.')||spokenAmount(item)?.value;
  const payment=spokenPayment(line);
  return {...local,kind:'debt',direction:direction||candidate?.direction||local.direction,
    counterparty:direction&&amount?name:candidate?.counterparty||local.counterparty,
    amountText:amount||candidate?.amountText||local.amountText,
    payment:payment===null?'':payment||candidate?.payment||local.payment||defaults.expense||'cash',
    review:(!cash&&!local.amountText)||/דולר|אירו|יורו|[$€£]|ועוד\s+\d/.test(line)||rows.length>1};
}
module.exports={segmentsOf,listItems,debtItem};
