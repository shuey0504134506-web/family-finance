'use strict';

const {end, payments, read, safe, timed}=require('./core');

const {belongs,matchesCategory}=require('./spaces');
const {createHash}=require('node:crypto');
const {FieldPath}=require('firebase-admin/firestore');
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
const keys=['אחת','שתיים','שלוש','ארבע','חמש','שש','שבע','שמונה','תשע'];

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
  if(s.businesses?.length&&s.phase!=='guidedSpaces')parts.push('להחלפת חשבון הקישו אפס');
  if(s.phase==='guidedList'){
    // The read timeout is armed after playback. Emit controls only at the end.
    if(s.list.next)return timed(prefix,nextKey(s));
    return read(prefix+'.t-'+parts.join(' '),nextKey(s));
  }
  if(prefix)parts.unshift(prefix);
  return read(parts.join('.t-'),nextKey(s));
}

function selectSpace(s,page=0,prefix=''){
  delete s.list;
  delete s.draft;
  delete s.categoryChoices;
  delete s.business;
  delete s.shekels;
  s.page=page;
  const start=page*5;
  const labels=['למשק הבית',...s.businesses.slice(start,start+5).map((b,i)=>'לעסק '+(safe(b.name).replace(/ +/g,' ')||String(start+i+1))),
    'לבירור יתרה משולבת'];
  if(start+5<s.businesses.length)labels.push('לעסקים נוספים');
  if(page>0)labels.push('לעמוד הקודם');
  return play(s,'guidedSpaces',labels,prefix||'בחרו חשבון');
}

function begin(s,list){
  if(!list.length)return main(s);
  s.businesses=list;
  return selectSpace(s,0,(s.dry?'בדיקה ללא שמירה ':'')+'ברוכים הבאים לניהול כספים');
}

function main(s,prefix=''){
  delete s.list;
  return play(s,'guidedMain',['להוספת פעולות','לבירור יתרת החודש','להוצאות אחרונות','להכנסות אחרונות',
    'לשמיעת רשימת הקניות','לשמיעת המשימות הפתוחות'],
    prefix||(s.dry?'בדיקה ללא שמירה ':'')+'ברוכים הבאים לניהול כספים');
}

function post(s,prefix){
  return play(s,'guidedPost',['לסיום','להוספת פעולה','לתפריט הראשי'],prefix);
}

const actionMenu=s=>play(s,'guidedAction',actions.map(label=>'ל'+label));
function paymentKeys(kind){
  return kind==='income'?['cash','transfer','check']:Object.keys(paymentFields);
}

function fieldPrompt(s,random){
  const field=fields[s.draft.kind][s.field];
  if(!field){
    const d=s.draft;
    const summary=[actions[kinds.indexOf(d.kind)],d.amountText&&amount(Math.round(Number(d.amountText)*100)),
      d.direction==='owe'?'אני חייב':d.direction==='owed'?'חייבים לי':'',payments[d.payment],d.categoryLabel].filter(Boolean).join(' ');
    return play(s,'guidedConfirm',['לאישור תמלול ושמירה אוטומטית','לביטול'],summary);
  }
  if(field==='direction')return play(s,'guidedDirection',['אם אתם חייבים','אם חייבים לכם']);
  if(field==='category')return {categories:true};
  if(field==='payment')return play(s,'guidedPayment',paymentKeys(s.draft.kind).map(key=>paymentFields[key]));
  s.phase='guidedField';
  const key=nextKey(s);
  if(field==='shekels')return 'read=t-הקישו סכום בשקלים שלמים וסיימו בסולמית='+key+',,6,1,12,No';
  if(field==='agorot')return 'read=t-הקישו אגורות בין אפס לתשעים ותשע וסיימו בסולמית אם אין אגורות הקישו אפס='+key+',,2,1,12,No';
  const label=field==='counterparty'?'את שם העסק או האדם':
    s.draft.kind==='shopping'?'את שם הפריט':s.draft.kind==='task'?'את המשימה':'את פרטי המצרכים';
  s.file=random();
  return 'read=t-הקליטו '+label+'.t-בסיום הקישו סולמית='+key+',,record,/9,'+s.file+',no,no,no,1,30';
}

// Cache the announced order for this call. Recheck the selected ID before posting.
async function categoryPrompt(t,db,s,dry){
  const base='users/'+s.uid+'/';
  const id=s.business?.id;
  const kind=s.draft.kind;
  if(dry)s.categoryChoices=[{id:'demo',name:kind==='income'?'משכורת':'מזון'}];
  else{
    const cats=await t.get(db.collection(base+'categories'));
    const eligible=cats.docs.map(d=>({...d.data(),id:d.id})).filter(c=>
      c.active===true&&c.type===kind&&matchesCategory(c,id)&&typeof c.name==='string'&&safe(c.name));
    const month=s.draft.date.slice(0,7);
    const previous=new Date(Date.UTC(+month.slice(0,4),+month.slice(5)-2,1)).toISOString().slice(0,7);
    const counts=new Map();
    const rows=db.collection(base+(id?'businessTransactions':'householdTransactions'));
    for(const period of [month,previous]){
      const snap=await t.get(rows.where('yearMonth','==',period));
      for(const d of snap.docs){
        const row=d.data();
        if(row.type===kind&&(!id||belongs(row,id)))counts.set(row.categoryId,(counts.get(row.categoryId)||0)+1);
      }
    }
    s.categoryChoices=eligible.sort((a,b)=>(counts.get(b.id)||0)-(counts.get(a.id)||0)
      ||(a.sortOrder||0)-(b.sortOrder||0)||(a.id<b.id?-1:1)).map(c=>({id:c.id,name:safe(c.name)}));
  }
  if(!s.categoryChoices.length)return post(s,'אין קטגוריות פעילות יש להוסיף קטגוריה באפליקציה הפעולה לא נשמרה');
  return categoryPage(s,0);
}
function categoryPage(s,page){
  s.categoryPage=page;
  const start=page*7;
  const labels=s.categoryChoices.slice(start,start+7).map(c=>'ל'+c.name);
  if(start+7<s.categoryChoices.length)labels.push('לקטגוריות נוספות');
  if(page)labels.push('לעמוד הקודם');
  return play(s,'guidedCategory',labels,'בחרו קטגוריה');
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
  if(s.phase==='guidedBuyNumber'){
    if(input==='0')return {list:true};
    if(typeof input!=='string'||!/^\d{1,5}$/.test(input)||!s.list.entries[Number(input)-1])
      return askNumber(s,'מספר הפריט לא נמצא');
    s.list.selected=Number(input);
    return {buy:'preview'};
  }
  if(s.phase==='guidedBuyConfirm'){
    if(input==='1')return {buy:'commit'};
    delete s.list.selected;
    return {list:true};
  }
  if(s.phase==='guidedPin')return main(s);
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
  if(input==='0'&&s.businesses?.length)return selectSpace(s);
  if(s.phase==='guidedList'&&input==='next'&&s.list.next){
    s.list.cursor=s.list.next;
    return {list:true};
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
    case 'guidedSpaces':{
      if(choice===0)return main(s,'משק הבית');
      const offset=s.page*5;
      const list=s.businesses.slice(offset,offset+5);
      if(choice<=list.length){
        s.business=list[choice-1];
        return main(s,'עסק '+safe(s.business.name));
      }
      if(choice===list.length+1)return {account:4};
      const forward=offset+5<s.businesses.length&&choice===list.length+2;
      return selectSpace(s,s.page+(forward?1:-1));
    }
    case 'guidedCombined':
      return choice===0?close(s,'תודה ולהתראות'):selectSpace(s);
    case 'guidedMain':
      if(choice===0)return actionMenu(s);
      if(choice>=4){
        s.list={shopping:choice===4,cursor:''};
        return {list:true};
      }
      return {account:choice};
    case 'guidedList':
      if(choice===1)return main(s,'התפריט הראשי');
      if(choice===2)return close(s,'תודה ולהתראות');
      if(choice===3&&s.list.shopping&&s.list.entries?.length)return askNumber(s);
      if(choice===0)delete s.list.entries;
      // 1 restarts the whole list. Honor a pending 4 from an older call.
      s.list.cursor=choice===3&&s.list.next?s.list.next:'';
      return {list:true};
    case 'guidedPost':
      if(choice===0)return close(s,'תודה ולהתראות');
      return choice===1?actionMenu(s):main(s,'התפריט הראשי');
    case 'guidedAction':
      s.id='tel_'+random();
      s.draft={...(s.business?{businessId:s.business.id,businessName:s.business.name}:{}),kind:kinds[choice],date,text:actions[choice],amountText:'',counterparty:'',categoryId:'',
        payment:'',title:'',direction:'',recordings:{}};
      s.field=0;
      return fieldPrompt(s,random);
    case 'guidedDirection':
      s.draft.direction=choice===0?'owe':'owed';
      return advance(s,random);
    case 'guidedCategory':{
      const start=s.categoryPage*7;
      const selected=s.categoryChoices.slice(start,start+7)[choice];
      if(!selected)return categoryPage(s,s.categoryPage+(choice===7&&start+7<s.categoryChoices.length?1:-1));
      s.draft.categoryId=selected.id;
      s.draft.categoryLabel=selected.name;
      delete s.categoryChoices;
      return advance(s,random);
    }
    case 'guidedPayment':
      s.draft.payment=paymentKeys(s.draft.kind)[choice];
      return advance(s,random);
    case 'guidedConfirm':
      return choice===0?{save:true}:post(s,'הפעולה בוטלה');
    default:
      return close(s,'לא נבחרה אפשרות');
  }
}

function combinedPost(s,message){
  return play(s,'guidedCombined',['לסיום','לבחירת חשבון'],message);
}

function askNumber(s,prefix=''){
  s.phase='guidedBuyNumber';
  delete s.list.selected;
  return 'read=t-'+(prefix?prefix+'.t-':'')+'הקישו מספר פריט וסולמית לחזרה ללא סימון הקישו אפס וסולמית='+nextKey(s)+',,5,1,8,No';
}

// Bind spoken numbers to the version heard, never to a new query position.
function version(row){
  return createHash('sha256').update(JSON.stringify([row.name,row.createdAt,row.updatedAt])).digest('base64url');
}

async function shoppingChoice(t,db,s,mode,now){
  const list=s.list;
  const entry=list.entries[list.selected-1];
  const ref=db.doc('users/'+s.uid+'/shoppingItems/'+entry.id);
  const row=(await t.get(ref)).data();
  if(!matchesCategory(row,s.business?.id)||row.bought||version(row)!==entry.version){
    delete list.selected;
    return listPrompt(t,db,s,'הפריט השתנה או כבר נקנה לא בוצע סימון');
  }
  if(mode==='preview'){
    return play(s,'guidedBuyConfirm',['לאישור','לביטול'],'לסמן כנקנה את '+safe(row.name));
  }
  // Read the remaining items before writing. Both changes commit together.
  const selected=list.selected;
  delete list.selected;
  if(selected>=list.segmentStart)list.cursor=entry.id;
  const result=await listPrompt(t,db,s,'הפריט סומן כנקנה');
  t.set(ref,{...row,bought:true,updatedAt:now});
  return result;
}

// One bounded read per callback. Advance only past rows already handled.
// Short lists play in a single response, long lists continue on timed silence.
async function listPrompt(t,db,s,notice=''){
  const {shopping,cursor}=s.list;
  const businessId=s.business?.id;
  let query=db.collection('users/'+s.uid+(shopping?'/shoppingItems':'/tasks'))
    .where('scope','==',businessId?'business':'household');
  if(businessId&&businessId!=='main')query=query.where('businessId','==',businessId);
  query=query.orderBy(FieldPath.documentId());
  if(cursor)query=query.startAfter(cursor);
  const limit=48;
  const {docs}=await t.get(query.limit(limit+1));
  const chunks=[];
  const entries=shopping?(s.list.entries??=[]):[];
  const numbers=new Map(entries.map((entry,i)=>[entry.id,i+1]));
  if(shopping)s.list.segmentStart=entries.length+1;
  let length=0,processed=0;
  for(const doc of docs){
    if(processed===limit)break;
    const row=doc.data();
    if(matchesCategory(row,businessId)&&!row[shopping?'bought':'done']){
      const raw=shopping?row.name:row.title;
      const title=typeof raw==='string'?safe(raw).replace(/ +/g,' ').trim():'';
      if(title){
        const number=numbers.get(doc.id)||entries.length+1;
        const phrase=shopping?'מספר '+number+' '+title:title;
        if(length&&length+phrase.length+5>420)break;
        if(shopping){
          if(!entries.length)chunks.push('רשימת הקניות לסימון פריט כנקנה הקישו ארבע בכל שלב');
          entries[number-1]={id:doc.id,version:version(row)};
          s.list.segmentStart=Math.min(s.list.segmentStart,number);
        }else if(!length&&!cursor)chunks.push('משימות פתוחות');
        const separator=length&&!shopping?' וגם ':' ';
        if(!chunks.length||chunks.at(-1).length+separator.length+phrase.length>180)chunks.push(phrase);
        else chunks[chunks.length-1]+=separator+phrase;
        length+=separator.length+phrase.length;
      }
    }
    processed++;
  }
  s.list.next=processed<docs.length?docs[processed-1].id:'';
  const message=length?chunks.join('.t-'):s.list.next?'מחפש פריטים נוספים':
    cursor?'סוף הרשימה':shopping?'אין פריטים לקנייה':'אין משימות פתוחות';
  const labels=['לשמיעה חוזרת','לתפריט הראשי','לסיום'];
  if(entries.length)labels.push('לסימון פריט כנקנה');
  return play(s,'guidedList',labels,notice?notice+'.t-'+message:message);
}

async function monthly(t,rows,date,include){
  const snap=await t.get(rows.where('yearMonth','==',date.slice(0,7)));
  return snap.docs.reduce((sum,doc)=>{
    const row=doc.data();
    if(!include(row)||!Number.isSafeInteger(row.amountAgorot))return sum;
    return sum+(row.type==='income'?row.amountAgorot:row.type==='expense'?-row.amountAgorot:0);
  },0);
}

async function recent(t,rows,type,id){
  const query=rows.where('type','==',type).orderBy('date','desc');
  const results=[];
  const size=id?40:3;
  let cursor;
  do{
    const page=await t.get((cursor?query.startAfter(cursor):query).limit(size));
    for(const doc of page.docs){
      const row=doc.data();
      if((!id||belongs(row,id))&&Number.isSafeInteger(row.amountAgorot))results.push(row);
      if(results.length===3)return results;
    }
    cursor=page.docs.length===size&&id?page.docs.at(-1):null;
  }while(cursor);
  return results;
}

async function accountMessage(t,db,uid,option,date,s={}){
  const base='users/'+uid+'/';
  const id=s.business?.id;
  const rows=db.collection(base+(id?'businessTransactions':'householdTransactions'));
  if(option===1||option===4){
    let balance=await monthly(t,rows,date,row=>!id||belongs(row,id));
    let label=id?'בעסק '+safe(s.business.name):'במשק הבית';
    if(option===4){
      const included=new Set(s.businesses.filter(b=>b.include).map(b=>b.id));
      if(included.size)balance+=await monthly(t,db.collection(base+'businessTransactions'),date,row=>included.has(row.businessId||'main'));
      label='המשולבת במשק הבית ובעסקים הכלולים בסיכום';
    }
    return 'יתרת התנועות '+label+' בחודש הנוכחי '+(balance<0?'מינוס ':balance>0?'פלוס ':'')+amount(balance);
  }
  const type=option===2?'expense':'income';
  const label=option===2?'הוצאות':'הכנסות';
  const entries=(await recent(t,rows,type,id)).map(row=>[String(row.date||'').split('-').reverse().map(safe).join(' '),amount(row.amountAgorot)].join(' '));
  return entries.length?label+' אחרונות.t-'+entries.join('.t-'):'אין '+label+' להצגה';
}

module.exports={shoppingChoice,categoryPrompt,begin,main,post,combinedPost,guidedStep,accountMessage,listPrompt};
