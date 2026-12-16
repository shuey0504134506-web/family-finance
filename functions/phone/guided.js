'use strict';

const {end, payments, read, safe}=require('./core');

const actions=['הוצאה','הכנסה','חוב כספי','חוב מצרכים','משימה','קניות'];
const kinds=['expense','income','debt','goods','task','shopping'];
const paymentFields={
  cash:'למזומן',direct:'לדיירקט',credit:'לאשראי',transfer:'להעברה',check:'לשיק',
};
const fields={
  expense:['shekels','agorot','counterparty','category','payment'],
  income:['shekels','agorot','counterparty','category','payment'],
  debt:['direction','shekels','agorot','counterparty','payment'],
  goods:['direction','counterparty','title'],
  task:['title'],
  shopping:['title'],
};
const keys=['אחת','שתיים','שלוש','ארבע','חמש','שש'];

function amount(agorot){
  const value=Math.abs(agorot);
  return Math.floor(value/100)+' שקלים'+(value%100?' ועוד '+value%100+' אגורות':'');
}

function nextKey(s){
  s.key='guided'+(++s.sequence);
  return s.key;
}

function play(s,phase,labels,prefix=''){
  Object.assign(s,{phase,labels});
  delete s.prefix;
  return options(s,prefix);
}

function options(s,prefix=''){
  // A single read keeps DTMF active throughout playback and avoids a
  // timeout and HTTP round trip between consecutive menu choices.
  const parts=s.labels.map((label,index)=>label+' הקישו '+keys[index]);
  if(prefix)parts.unshift(prefix);
  return read(parts.join('.t-'),nextKey(s));
}

function main(s,prefix=''){
  return play(s,'guidedMain',['להוספת פעולות','לבירור יתרת החודש','להוצאות אחרונות','להכנסות אחרונות'],
    prefix||(s.dry?'בדיקה ללא שמירה ':'')+'ברוכים הבאים לניהול כספים');
}

function post(s,prefix){
  return play(s,'guidedPost',['לסיום','להוספת פעולה','לתפריט הראשי'],prefix);
}

const actionMenu=s=>play(s,'guidedAction',actions.map(label=>'ל'+label));
const pinPrompt=(s,prefix='')=>'read=t-'+prefix+'הקישו את קוד הבירור בן שש הספרות='+nextKey(s)+',,6,6,12,No';

function paymentKeys(kind){
  return kind==='income'?['cash','transfer','check']:Object.keys(paymentFields);
}

function fieldPrompt(s,random){
  const field=fields[s.draft.kind][s.field];
  if(!field){
    const d=s.draft;
    const summary=[actions[kinds.indexOf(d.kind)],d.amountText&&amount(Math.round(Number(d.amountText)*100)),
      d.direction==='owe'?'אני חייב':d.direction==='owed'?'חייבים לי':'',payments[d.payment]].filter(Boolean).join(' ');
    return play(s,'guidedConfirm',['לאישור תמלול ושמירה אוטומטית','לביטול'],summary);
  }
  if(field==='direction')return play(s,'guidedDirection',['אם אתם חייבים','אם חייבים לכם']);
  if(field==='payment')return play(s,'guidedPayment',paymentKeys(s.draft.kind).map(key=>paymentFields[key]));
  s.phase='guidedField';
  const key=nextKey(s);
  if(field==='shekels')return 'read=t-הקישו סכום בשקלים שלמים וסיימו בסולמית='+key+',,6,1,12,No';
  if(field==='agorot')return 'read=t-הקישו אגורות בין אפס לתשעים ותשע וסיימו בסולמית אם אין אגורות הקישו אפס='+key+',,2,1,12,No';
  const label=field==='counterparty'?'את שם העסק או האדם':field==='category'?'את שם הקטגוריה':
    s.draft.kind==='shopping'?'את שם הפריט':s.draft.kind==='task'?'את המשימה':'את פרטי המצרכים';
  s.file=random();
  return 'read=t-הקליטו '+label+'.t-בסיום הקישו סולמית='+key+',,record,/9,'+s.file+',no,no,no,1,30';
}

function advance(s,random){
  s.field++;
  return fieldPrompt(s,random);
}

function close(s,message){
  s.phase='closed';
  return end(message);
}

function guidedStep(s,b,random,date){
  const input=b[s.key];
  if(s.phase==='guidedPin'){
    if(typeof input!=='string'||!/^\d{6}$/.test(input))return close(s,'לא התקבל קוד הבירור');
    return {account:s.account,pin:input};
  }
  if(s.phase==='guidedField'){
    const field=fields[s.draft.kind][s.field];
    if(field==='shekels'||field==='agorot'){
      if(typeof input!=='string'||!/^\d{1,6}$/.test(input))return close(s,'לא נקלט סכום לא נשמר דבר');
      if(field==='shekels')s.shekels=Number(input);
      else{
        if(Number(input)>99||(!s.shekels&&Number(input)===0))return close(s,'הסכום אינו תקין לא נשמר דבר');
        s.draft.amountText=s.shekels+'.'+String(Number(input)).padStart(2,'0');
      }
    }else{
      if(typeof input!=='string'||!input||/^(?:next|timeout|no|error|failed)$/i.test(input))
        return close(s,'לא נקלטה הקלטה לא נשמר דבר');
      s.draft.recordings[field]=s.file;
      delete s.file;
    }
    return advance(s,random);
  }
  if(input==='next'&&Object.hasOwn(s,'prefix')){
    delete s.prefix;
    // Calls started on the previous release may still send a timeout marker.
    return options(s);
  }
  if(typeof input!=='string'||!/^\d$/.test(input)||Number(input)<1||Number(input)>s.labels.length)
    return close(s,'לא נבחרה אפשרות');
  const choice=Number(input)-1;
  switch(s.phase){
    case 'guidedMain':
      if(choice===0)return actionMenu(s);
      s.phase='guidedPin';
      s.account=choice;
      return {account:choice};
    case 'guidedPost':
      if(choice===0)return close(s,'תודה ולהתראות');
      return choice===1?actionMenu(s):main(s,'התפריט הראשי');
    case 'guidedAction':
      s.id='tel_'+random();
      s.draft={kind:kinds[choice],date,text:actions[choice],amountText:'',counterparty:'',categoryId:'',
        payment:'',title:'',direction:'',recordings:{}};
      s.field=0;
      return fieldPrompt(s,random);
    case 'guidedDirection':
      s.draft.direction=choice===0?'owe':'owed';
      return advance(s,random);
    case 'guidedPayment':
      s.draft.payment=paymentKeys(s.draft.kind)[choice];
      return advance(s,random);
    case 'guidedConfirm':
      return choice===0?{save:true}:post(s,'הפעולה בוטלה');
    default:
      return close(s,'לא נבחרה אפשרות');
  }
}

async function accountMessage(t,db,uid,option,date){
  const rows=db.collection('users/'+uid+'/householdTransactions');
  if(option===1){
    const snap=await t.get(rows.where('yearMonth','==',date.slice(0,7)));
    const balance=snap.docs.reduce((sum,doc)=>{
      const row=doc.data();
      if(!Number.isSafeInteger(row.amountAgorot))return sum;
      return sum+(row.type==='income'?row.amountAgorot:row.type==='expense'?-row.amountAgorot:0);
    },0);
    return 'יתרת התנועות במשק הבית בחודש הנוכחי '+(balance<0?'מינוס ':balance>0?'פלוס ':'')+amount(balance);
  }
  const type=option===2?'expense':'income';
  const label=option===2?'הוצאות':'הכנסות';
  const snap=await t.get(rows.where('type','==',type).orderBy('date','desc').limit(3));
  const entries=snap.docs.map(doc=>doc.data()).filter(row=>Number.isSafeInteger(row.amountAgorot))
    .map(row=>[String(row.date||'').split('-').reverse().map(safe).join(' '),amount(row.amountAgorot)].join(' '));
  return entries.length?label+' אחרונות.t-'+entries.join('.t-'):'אין '+label+' להצגה';
}

module.exports={main,post,pinPrompt,guidedStep,accountMessage};
