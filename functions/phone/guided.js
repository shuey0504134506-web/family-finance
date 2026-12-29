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
const categoryPageSize=7;
const keys=['אחת','שתיים','שלוש','ארבע','חמש','שש','שבע','שמונה','תשע'];
// Silent answers in a row before an abandoned call is released.
const maxSilent=10;
const mainHint='בכל שלב ניתן להקיש אפס לתפריט הראשי';

const join=(...parts)=>parts.filter(Boolean).join('.t-');

function amount(agorot){
  const value=Math.abs(agorot);
  return Math.floor(value/100)+' שקלים'+(value%100?' ועוד '+value%100+' אגורות':'');
}

function nextKey(s){
  s.key='guided'+(++s.sequence);
  return s.key;
}

// title is repeated when the menu is replayed; intro is heard only once.
function play(s,phase,labels,title='',intro=''){
  Object.assign(s,{phase,labels,title});
  return options(s,join(intro,title));
}

function options(s,prefix=''){
  // A single read keeps DTMF active throughout playback and avoids a
  // timeout and HTTP round trip between consecutive menu choices.
  const parts=s.labels.flatMap((label,index)=>label?[label+' הקישו '+keys[index]]:[]);
  if(s.phase==='guidedList')return read(join(prefix,parts.join(' ')),nextKey(s));
  // Group the short navigation choices into one audio segment, even
  // on a full middle page with both directions.
  if(s.phase==='guidedCategory'){
    const count=Math.min(categoryPageSize,s.categoryChoices.length-s.categoryPage*categoryPageSize);
    if(parts.length>count+1)parts.push(parts.splice(count).join(' '));
  }
  if(prefix)parts.unshift(prefix);
  return read(parts.join('.t-'),nextKey(s));
}

function clear(s){
  delete s.list;
  delete s.recent;
  delete s.draft;
  delete s.categoryChoices;
  delete s.shekels;
  delete s.file;
  delete s.defaulted;
  delete s.repay;
}

function selectSpace(s,page=0,intro=''){
  clear(s);
  delete s.business;
  s.page=page;
  const start=page*5;
  const labels=['למשק הבית',...s.businesses.slice(start,start+5).map((b,i)=>'לעסק '+(safe(b.name).replace(/ +/g,' ')||String(start+i+1))),
    'לבירור יתרה משולבת'];
  if(start+5<s.businesses.length)labels.push('לעסקים נוספים');
  if(page>0)labels.push('לעמוד הקודם');
  return play(s,'guidedSpaces',labels,'בחרו חשבון',intro);
}

function begin(s,list){
  const welcome=join((s.dry?'בדיקה ללא שמירה ':'')+'ברוכים הבאים לניהול כספים',mainHint);
  s.silent=0;
  if(!list.length)return main(s,welcome);
  s.businesses=list;
  return selectSpace(s,0,welcome);
}

function main(s,intro=''){
  clear(s);
  const labels=['להוספת פעולות','לבירור יתרת החודש','להוצאות אחרונות','להכנסות אחרונות',
    'לשמיעת רשימת הקניות','לשמיעת המשימות הפתוחות'];
  if(s.businesses?.length)labels.push('להחלפת חשבון');
  // Undo stays on key 8, with or without the account switch on key 7.
  if(s.last){
    while(labels.length<7)labels.push(null);
    labels.push('לביטול הפעולה האחרונה');
  }
  return play(s,'guidedMain',labels,'',intro);
}

// The business list changed during the call: choose the account again.
function refresh(s,list){
  delete s.business;
  const notice='רשימת העסקים השתנתה';
  if(list.length){
    s.businesses=list;
    return selectSpace(s,0,notice);
  }
  delete s.businesses;
  return main(s,notice);
}

// postChoices mirrors the spoken labels, so the menu can change with context.
function post(s,message,another=false){
  const menu=[
    another&&['another','לפריט קניות נוסף'],
    ['add',another?'להוספת פעולה אחרת':'להוספת פעולה'],
    ['end','לסיום'],
    s.last&&['undo','לביטול הפעולה האחרונה'],
    s.recent&&['more','להמשך חיפוש תנועות קודמות'],
  ].filter(Boolean);
  s.postChoices=menu.map(([choice])=>choice);
  return play(s,'guidedPost',menu.map(([,label])=>label),'',message);
}

// Remember what was just saved, so it can be undone during this call.
function saved(s,dry){
  const kind=s.draft.kind;
  if(!dry)s.last={id:s.id,summary:s.summary,...(s.draft.businessId?{businessId:s.draft.businessId}:{})};
  delete s.draft;
  delete s.defaulted;
  delete s.repay;
  return post(s,dry?'ניסוי ללא שמירה':s.manualOnly?'הטיוטה נשלחה להשלמה באפליקציה':
    'הפעולה נקלטה בהצלחה אם יידרשו פרטים נוספים תתקבל הודעה באפליקציה',kind==='shopping');
}

function confirmUndo(s){
  return play(s,'guidedUndo',['לאישור הביטול','להשארת הפעולה'],'ביטול הפעולה האחרונה '+s.last.summary);
}

// Delete only a row nobody touched since it was created.
async function undo(t,db,s){
  const base='users/'+s.uid+'/';
  const {id,businessId}=s.last;
  // A draft completed in the app may have changed kind, so look everywhere.
  const names=[businessId?'businessTransactions':'householdTransactions','debts','tasks','shoppingItems','standingOrders'];
  const refs=[base+'notificationEvents/'+id,...names.map(name=>base+name+'/'+id)].map(path=>db.doc(path));
  const docs=await t.getAll(...refs);
  const found=docs.map((doc,i)=>({ref:refs[i],row:doc.data()})).filter(x=>x.row);
  const touched=found.filter(x=>x.ref!==refs[0]).some(({row})=>
    row.updatedAt!==row.createdAt||row.bought===true||row.done===true||row.payments?.length);
  delete s.last;
  if(!found.length)return post(s,'הפעולה כבר אינה קיימת');
  if(touched)return post(s,'הפעולה שונתה באפליקציה ולכן לא בוטלה');
  for(const {ref} of found)t.delete(ref);
  return post(s,'הפעולה בוטלה ונמחקה');
}

const actionMenu=s=>{
  clear(s);
  return play(s,'guidedAction',actions.map(label=>'ל'+label));
};
function startDraft(s,index,random,date){
  clear(s);
  s.id='tel_'+random();
  s.draft={...(s.business?{businessId:s.business.id,businessName:s.business.name}:{}),kind:kinds[index],date,text:actions[index],amountText:'',counterparty:'',categoryId:'',
    payment:'',title:'',direction:'',recordings:{}};
  s.field=0;
  return fieldPrompt(s,random);
}
function paymentKeys(kind){
  return kind==='income'?['cash','transfer','check']:Object.keys(paymentFields);
}

function fieldPrompt(s,random,notice=''){
  const field=fields[s.draft.kind][s.field];
  if(!field){
    const d=s.draft;
    const summary=[actions[kinds.indexOf(d.kind)],d.amountText&&amount(Math.round(Number(d.amountText)*100)),
      d.direction==='owe'?'אני חייב':d.direction==='owed'?'חייבים לי':'',payments[d.payment],d.categoryLabel].filter(Boolean).join(' ');
    s.summary=summary;
    const labels=[s.manualOnly?'לשמירת טיוטה להשלמה באפליקציה':'לאישור תמלול ושמירה אוטומטית','לביטול'];
    if(s.defaulted)labels.push('לשינוי אמצעי התשלום');
    return play(s,'guidedConfirm',labels,summary,notice);
  }
  if(field==='direction')return play(s,'guidedDirection',['אם אתם חייבים','אם חייבים לכם'],'',notice);
  if(field==='category')return {categories:true};
  if(field==='payment'){
    // The app's default applies to expenses and income; debts always ask.
    const preset=s.defaults?.[s.draft.kind];
    if(!s.repay&&['expense','income'].includes(s.draft.kind)&&paymentKeys(s.draft.kind).includes(preset)){
      s.draft.payment=preset;
      s.defaulted=true;
      return advance(s,random);
    }
  }
  if(field==='payment')return play(s,'guidedPayment',paymentKeys(s.draft.kind).map(key=>paymentFields[key]),'',notice);
  s.phase='guidedField';
  const key=nextKey(s);
  if(field==='shekels')
    return 'read=t-'+join(notice,'הקישו סכום בשקלים שלמים וסיימו בסולמית')+'='+key+',,6,1,12,No,,,,,,Ok,none';
  // Zero is reserved for the main menu, so "no agorot" is an empty answer.
  if(field==='agorot')
    return 'read=t-'+join(notice,'הקישו אגורות וסיימו בסולמית אם אין אגורות הקישו סולמית')+'='+key+',,2,1,8,No,,,,,,Ok,none';
  const label=field==='counterparty'?'את שם העסק או האדם':
    s.draft.kind==='shopping'?'את שם הפריט':s.draft.kind==='task'?'את המשימה':'את פרטי המצרכים';
  s.file=random();
  return 'read=t-'+join(notice,'הקליטו '+label,'בסיום הקישו סולמית')+'='+key+',,record,/9,'+s.file+',no,no,no,1,30';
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
// The category names are heard at once, with no title or page number.
function categoryPage(s,page,notice=''){
  s.categoryPage=page;
  const start=page*categoryPageSize;
  const labels=s.categoryChoices.slice(start,start+categoryPageSize).map(c=>'ל'+c.name);
  // Keep 8 and 9 fixed, including on a short final page. Firestore arrays
  // use explicit nulls so the spoken key and accepted key stay identical.
  if(start+categoryPageSize<s.categoryChoices.length)labels.push('לקטגוריות נוספות');
  if(page){
    while(labels.length<8)labels.push(null);
    labels.push('לעמוד הקודם');
  }
  return play(s,'guidedCategory',labels,'',notice);
}

function chooseCategory(s,input,random){
  const page=s.categoryPage;
  const start=page*categoryPageSize;
  if(input==='9'&&page>0)return categoryPage(s,page-1);
  if(input==='8'&&start+categoryPageSize<s.categoryChoices.length)return categoryPage(s,page+1);
  const selected=/^[1-7]$/.test(input)&&s.categoryChoices[start+Number(input)-1];
  if(!selected)return categoryPage(s,page,'בחירה לא תקינה');
  s.draft.categoryId=selected.id;
  s.draft.categoryLabel=selected.name;
  delete s.categoryChoices;
  return advance(s,random);
}

function advance(s,random){
  s.field++;
  return fieldPrompt(s,random);
}

function close(s,message){
  s.phase='closed';
  return end(message);
}

// Ask the current question again, always under a new value name.
function again(s,random,notice=''){
  switch(s.phase){
    case 'guidedField':return fieldPrompt(s,random,notice);
    case 'guidedCategory':return categoryPage(s,s.categoryPage,notice);
    case 'guidedItem':return speakItem(s,s.item,notice);
    case 'guidedPaused':return pauseList(s);
    default:return options(s,join(notice,s.title));
  }
}

function fieldInput(s,input,random){
  const field=fields[s.draft.kind][s.field];
  if(field!=='shekels'&&field!=='agorot'){
    if(!input||/^(?:none|next|timeout|no|error|failed)$/i.test(input))
      return again(s,random,'לא נקלטה הקלטה');
    s.draft.recordings[field]=s.file;
    delete s.file;
    return advance(s,random);
  }
  if(input==='0')return main(s);
  if(field==='shekels'){
    if(!/^\d{1,6}$/.test(input))return again(s,random,'לא נקלט סכום');
    s.shekels=Number(input);
    return advance(s,random);
  }
  const agorot=input==='none'?0:/^\d{1,2}$/.test(input)?Number(input):-1;
  if(agorot<0)return again(s,random,'הסכום אינו תקין');
  if(!s.shekels&&!agorot){
    s.field--;
    return fieldPrompt(s,random,'הסכום אינו תקין');
  }
  s.draft.amountText=s.shekels+'.'+String(agorot).padStart(2,'0');
  return advance(s,random);
}

function guidedStep(s,b,random,date){
  const input=typeof b[s.key]==='string'?b[s.key]:'';
  // A list item times out on purpose, to continue to the next one.
  const playing=s.phase==='guidedItem'||s.phase==='guidedScan';
  const silent=!playing&&(input===''||input==='none'||input==='wait');
  s.silent=silent?(s.silent||0)+1:0;
  if(s.silent>maxSilent)return close(s,'לא התקבלה תגובה להתראות');

  if(s.phase==='guidedField')return fieldInput(s,input,random);
  if(input==='0')return main(s);
  if(s.phase==='guidedPaused')return input==='3'?{list:true}:pauseList(s);
  if(playing){
    if(input==='3')return pauseList(s);
    if(s.phase==='guidedScan')return {list:true};
    if(input==='1'&&s.phase==='guidedItem')return {list:true,mark:true};
    if(input==='2'||input==='next'||input==='None')return {list:true};
    // Replay the same item without writing for an unrecognized digit.
    return again(s,random);
  }
  if(silent)return again(s,random);
  if(s.phase==='guidedCategory')return chooseCategory(s,input,random);
  const choice=/^[1-9]$/.test(input)?Number(input)-1:-1;
  if(choice<0||!s.labels[choice])return again(s,random,'בחירה לא תקינה');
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
      if(choice===6)return selectSpace(s);
      if(choice===7)return confirmUndo(s);
      if(choice>=4){
        s.list={shopping:choice===4,cursor:''};
        return {list:true};
      }
      return {account:choice};
    case 'guidedList':
      if(choice===1)return close(s,'תודה ולהתראות');
      s.list={shopping:s.list.shopping,cursor:''};
      return {list:true};
    case 'guidedPost':{
      const picked=s.postChoices[choice];
      if(picked==='more')return {account:s.recent.option};
      delete s.recent;
      if(picked==='another')return startDraft(s,kinds.indexOf('shopping'),random,date);
      if(picked==='add')return actionMenu(s);
      if(picked==='undo')return confirmUndo(s);
      return close(s,'תודה ולהתראות');
    }
    case 'guidedUndo':
      return choice===0?{undo:true}:post(s,'הפעולה נשארה');
    case 'guidedAction':
      return startDraft(s,choice,random,date);
    case 'guidedDirection':
      s.draft.direction=choice===0?'owe':'owed';
      return advance(s,random);
    case 'guidedPayment':
      s.draft.payment=paymentKeys(s.draft.kind)[choice];
      return advance(s,random);
    case 'guidedConfirm':
      if(choice===2){
        s.repay=true;
        delete s.defaulted;
        s.field=fields[s.draft.kind].indexOf('payment');
        return fieldPrompt(s,random);
      }
      return choice===0?{save:true}:post(s,'הפעולה בוטלה');
    default:
      return main(s);
  }
}

function combinedPost(s,message){
  return play(s,'guidedCombined',['לסיום','לבחירת חשבון'],'',message);
}

// Bind key 1 to the exact item just spoken, even if the list changes.
function version(doc,row){
  const stamp=doc.updateTime;
  return createHash('sha256').update(JSON.stringify([
    row.name,row.title,row.createdAt,row.updatedAt,stamp?.seconds,stamp?.nanoseconds
  ])).digest('base64url');
}

function pauseList(s){
  s.phase='guidedPaused';
  return 'read=t-ההקראה מושהית להמשך הקישו שלוש='+nextKey(s)+',,1,1,30,No,,,,,1,Ok,wait';
}

function speakItem(s,title,notice=''){
  s.phase='guidedItem';
  s.item=title;
  const controls=s.list.shopping?'לסימון כנקנה הקישו אחת לפריט הבא הקישו שתיים':
    'לסימון כבוצעה הקישו אחת למשימה הבאה הקישו שתיים';
  return timed(join(notice,title,controls+' להשהיה הקישו שלוש'),nextKey(s));
}

async function listPrompt(t,db,s,mark=false,now=Date.now()){
  const list=s.list;
  const {shopping}=list;
  const businessId=s.business?.id;
  const path='users/'+s.uid+(shopping?'/shoppingItems':'/tasks');
  const flag=shopping?'bought':'done';
  let query=db.collection(path).where('scope','==',businessId?'business':'household');
  if(businessId&&businessId!=='main')query=query.where('businessId','==',businessId);
  query=query.orderBy(FieldPath.documentId());
  const readPage=limit=>t.get((list.cursor?query.startAfter(list.cursor):query).limit(limit));
  let update,firstPage,notice='';
  const resume=s.phase==='guidedPaused'&&list.version;
  if(mark||resume){
    if(mark&&(s.dry||s.phase!=='guidedItem'||!list.cursor||!list.version))throw Error('invalid item');
    const ref=db.doc(path+'/'+list.cursor);
    // The current row and the next candidate share a transaction snapshot.
    // Revalidate before marking. A paused call only rereads its current row.
    const [doc,next]=await Promise.all([t.get(ref),mark?readPage(1):undefined]);
    firstPage=next;
    const row=doc.data();
    if(matchesCategory(row,businessId)&&!row[flag]&&version(doc,row)===list.version){
      if(resume)return speakItem(s,safe(shopping?row.name:row.title).replace(/ +/g,' ').trim());
      update=()=>t.set(ref,{...row,[flag]:true,updatedAt:now});
    }else notice='הפריט השתנה ולא סומן';
  }
  delete list.version;
  delete list.next;
  // Read one record for the common case. Bound scans of completed history.
  let result;
  for(const limit of [1,12,35]){
    const {docs}=firstPage||await readPage(limit);
    firstPage=undefined;
    for(const doc of docs){
      list.cursor=doc.id;
      const row=doc.data();
      if(!matchesCategory(row,businessId)||row[flag])continue;
      const raw=shopping?row.name:row.title;
      const title=typeof raw==='string'?safe(raw).replace(/ +/g,' ').trim():'';
      if(!title)continue;
      list.version=version(doc,row);
      list.heard=true;
      result=speakItem(s,title,notice);
      break;
    }
    if(result)break;
    if(docs.length<limit){
      const message=list.heard?'סוף הרשימה':shopping?'אין פריטים לקנייה':'אין משימות פתוחות';
      result=play(s,'guidedList',['לשמיעה חוזרת','לסיום'],message,notice);
      break;
    }
  }
  if(!result){
    s.phase='guidedScan';
    result=timed(join(notice,'מחפש פריטים נוספים'),nextKey(s));
  }
  // Firestore requires all reads before writes. The cursor and mark commit together.
  if(update)update();
  return result;
}

async function monthly(t,rows,date,include){
  const snap=await t.get(rows.where('yearMonth','==',date.slice(0,7)));
  return snap.docs.reduce((sum,doc)=>{
    const row=doc.data();
    if(!include(row)||!Number.isSafeInteger(row.amountAgorot))return sum;
    return sum+(row.type==='income'?row.amountAgorot:row.type==='expense'?-row.amountAgorot:0);
  },0);
}

async function recent(t,rows,option,s){
  // Use the existing descending date index. The document ID breaks ties
  // across page boundaries, including when many rows share a date.
  const query=rows.orderBy('date','desc').orderBy(FieldPath.documentId(),'desc');
  const type=option===2?'expense':'income';
  const id=s.business?.id;
  const results=[];
  let cursor=s.recent;
  const remaining=cursor?.remaining??3;
  delete s.recent;
  // Bound each callback even when a requested type or business is rare.
  for(const limit of [12,36,96]){
    const page=await t.get((cursor?query.startAfter(cursor.date,cursor.id):query).limit(limit));
    for(const doc of page.docs){
      const row=doc.data();
      if(row.type!==type||(id&&!belongs(row,id))||!Number.isSafeInteger(row.amountAgorot))continue;
      results.push(row);
      if(results.length===remaining)return results;
    }
    if(page.docs.length<limit)return results;
    const last=page.docs.at(-1);
    cursor={date:last.data().date,id:last.id};
  }
  s.recent={...cursor,option,remaining:remaining-results.length};
  return results;
}

// Date, amount, name, category, payment method and note. Missing parts are skipped.
function describe(row){
  const spoken=value=>typeof value==='string'?safe(value).replace(/ +/g,' ').slice(0,80):'';
  const category=spoken(row.categoryName);
  return [String(row.date||'').split('-').reverse().map(safe).join(' '),amount(row.amountAgorot),
    spoken(row.counterparty),category&&'בקטגוריה '+category,
    Object.hasOwn(payments,row.paymentMethod)&&'ב'+payments[row.paymentMethod],
    spoken(row.note)&&'הערה '+spoken(row.note)].filter(Boolean).join(' ');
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
  const continuing=!!s.recent;
  const label=option===2?'הוצאות':'הכנסות';
  const entries=(await recent(t,rows,option,s)).map(describe);
  if(entries.length)return label+' אחרונות.t-'+entries.join('.t-');
  if(s.recent)return 'לא נמצאו '+label+' בחלק הזה של הרשימה';
  return 'אין '+label+(continuing?' נוספות':'')+' להצגה';
}

module.exports={categoryPrompt,begin,refresh,post,saved,undo,combinedPost,guidedStep,accountMessage,listPrompt};
