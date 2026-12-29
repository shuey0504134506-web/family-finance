'use strict';

const {matchesCategory}=require('./spaces');
const payments={direct:'דיירקט',cash:'מזומן',credit:'אשראי',transfer:'העברה',check:'שיק'};

const fail=()=>{throw Error('invalid phone session')};
const end=t=>'id_list_message=t-'+t+'&go_to_folder=hangup';
const safe=t=>t.replace(/[^א-תa-zA-Z0-9 ]/gu,' ').trim();
// Yemot read fields 12-13: accept an empty answer and send "none" instead of
// dropping the caller, so the server can replay the menu.
const read=(t,key)=>'read=t-'+t+'='+key+',,1,1,8,No,,,,,,Ok,none';
// Wait one second, play once, send "next" on timeout.
const timed=(text,key)=>'read=t-'+text+'='+key+',,1,1,1,No,,,,,1,Ok,next';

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
module.exports={expense,end,fail,read,safe,payments,timed};
