'use strict';
const {parse,expense,payments,safe,fail}=require('./core');
const clean=x=>String(x||'').replace(/[.,!?״"׳']/g,'').replace(/\s+/g,' ').trim();
const titles={goods:'חוב מצרכים',shopping:'פריט לקניות',task:'משימה',debt:'חוב',standing:'הוראת קבע',expense:'הוצאה',income:'הכנסה'};
const money=x=>typeof x==='string'&&/^\d{1,6}(\.\d{1,2})?$/.test(x)&&+x>0;
const valid=(x,n)=>typeof x==='string'&&x.length<=n&&!!safe(x);
function recognize(input,date,categories){
  const text=input.trim().replace(/[.!?]+$/,'').replace(/[,،]\s+/g,' ').replace(/\s+/g,' ');
  const d={kind:'expense',date,text:text.slice(0,300),amountText:'',counterparty:'',categoryId:'',payment:'',title:'',direction:''};
  const list=/^(?:(?:הוסף|תוסיף|הוסיפו|תוסיפי) )?(?:ל?רשימת (?:ה)?קניות|קניות|לקניות|צריך לקנות|לקנות|משימה|תזכורת|תזכיר לי)[: ]*(.*)$/u.exec(text);
  if(list){d.kind=/משימה|תזכורת|תזכיר לי/.test(list[0].slice(0,list[0].length-list[1].length))?'task':'shopping';d.title=list[1].replace(/^את /,'').trim();return d;}
  const debt=/^(?:חוב[: ]+)?(?:(?:אני חייב(?:ת)? ל|לוויתי מ)(.+?)|(.+?) חייב(?:ת)? לי|הלוויתי ל(.+?)) (\d+(?:\.\d{1,2})?)(?: שקלים| שקל| ₪)?(?: ב?(מזומן|אשראי|דיירקט|העברה|שיק))?$/u.exec(text);
  if(debt||/^(?:חוב|אני חייב|לוויתי|הלוויתי)| חייב(?:ת)? לי/.test(text)){
    d.kind='debt';
    if(debt){d.direction=debt[1]?'owe':'owed';d.counterparty=debt[1]||debt[2]||debt[3];d.amountText=debt[4];d.payment=Object.keys(payments).find(k=>payments[k]===debt[5])||'';}
    return d;
  }
  const pieces=text.split(/ (?:ב?קטגוריה|בקטגוריית|לקטגוריה)[: ]+/u);
  const line=pieces[0].replace(/^הוראת קבע[: ]+/, 'הוצאתי ').replace(/^הוצאה /,'הוצאתי ').replace(/^הכנסה /,'קיבלתי ');
  const type=/^(?:קיבלתי|הכנסתי)/.test(line)?'income':'expense';
  d.kind=text.startsWith('הוראת קבע ')?'standing':type;
  const spoken=pieces.length===2?pieces[1]:'';
  const suffix=spoken.match(/ (?:במזומן|באשראי|בדיירקט|בהעברה|בשיק)$/)?.[0]||'';
  const parsed=parse(line+suffix,true);
  if(parsed&&parsed.type===type)Object.assign(d,{amountText:parsed.amountText,counterparty:parsed.counterparty,payment:parsed.payment});
  const matches=categories.filter(c=>c.active&&c.type===type&&c.scope==='household'&&clean(c.name)===clean(spoken.slice(0,spoken.length-suffix.length))&&clean(c.name));
  if(matches.length===1)d.categoryId=matches[0].id;
  return d;
}
function build(d,cat,id,time,businessId){
  const space=businessId?{scope:'business',businessId}:{scope:'household'};
  const common={id,...space,createdAt:time,updatedAt:time};
  const kind=d.kind||'expense';
  if(!Object.hasOwn(titles,kind))fail();
  if(kind==='shopping'||kind==='task'){
    if(!valid(d.title,kind==='shopping'?120:200))return null;
    return kind==='shopping'?{...common,name:d.title.trim(),bought:false}:{...common,title:d.title.trim(),done:false,remind:'none',remindDate:''};
  }
  // Match GOODS_CATEGORY and GOODS_AGOROT in src/domain/debt.ts.
  if(kind==='goods'){
    if(!valid(d.title,1000)||!valid(d.counterparty,80)||!['owe','owed'].includes(d.direction))return null;
    return {...common,direction:d.direction,name:d.counterparty.trim(),amountAgorot:1,
      category:'מצרכים / חפצים',paymentMethod:'cash',date:d.date,note:d.title.trim(),payments:[]};
  }
  if(!money(d.amountText)||!valid(d.counterparty,kind==='debt'?80:100)||typeof d.payment!=='string'||!Object.hasOwn(payments,d.payment))return null;
  if(kind==='debt'){
    if(!['owe','owed'].includes(d.direction))return null;
    return {...common,direction:d.direction,name:d.counterparty.trim(),amountAgorot:Math.round(+d.amountText*100),currency:'ILS',category:'אחר',paymentMethod:d.payment,date:d.date,note:'',payments:[]};
  }
  const type=kind==='income'?'income':'expense';
  if(!cat||cat.type!==type||cat.id!==d.categoryId)return null;
  const tx=expense(d,cat,id,time,businessId);
  if(kind!=='standing')return tx;
  const {counterparty,year,month,yearMonth,date,...rest}=tx;
  return {...rest,...space,name:counterparty,dayOfMonth:Number(date.slice(8)),nextDue:date,active:true};
}
function notice(kind,row,now){
  const paths={goods:['debts','debts#debt-'],shopping:['shoppingItems','shopping#shopping-'],task:['tasks','tasks#task-'],debt:['debts','debts#debt-'],standing:['standingOrders','standing#'],expense:['householdTransactions','edit/'],income:['householdTransactions','edit/']};
  const [target,path]=paths[kind];
  const collection=row.businessId&&target==='householdTransactions'?'businessTransactions':target;
  const space=!row.businessId?'household':row.businessId==='main'?'business':'business.'+encodeURIComponent(row.businessId);
  const amount=kind==='goods'?0:row.amountAgorot;
  const body=[titles[kind],row.direction==='owe'?'אני חייב':row.direction==='owed'?'חייבים לי':'',amount?Math.floor(amount/100)+' שקלים'+(amount%100?' ועוד '+amount%100+' אגורות':''):'',row.counterparty||row.title||row.name,kind==='goods'?row.note:payments[row.paymentMethod],row.categoryName?'בקטגוריה '+row.categoryName:''].filter(Boolean).join(' ');
  return {collection,event:{title:'פעולה נרשמה בטלפון',body,date:now,popup:false,to:'/'+space+'/'+path+row.id}};
}
module.exports={recognize,build,notice};
