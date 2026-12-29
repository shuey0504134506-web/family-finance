'use strict';
const {expense,payments,safe,fail}=require('./core');
const titles={goods:'חוב מצרכים',shopping:'פריט לקניות',task:'משימה',debt:'חוב',standing:'הוראת קבע',expense:'הוצאה',income:'הכנסה'};
const money=x=>typeof x==='string'&&/^\d{1,6}(\.\d{1,2})?$/.test(x)&&+x>0;
const valid=(x,n)=>typeof x==='string'&&x.length<=n&&!!safe(x);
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
module.exports={build,notice};
