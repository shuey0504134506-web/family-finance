import {auth} from '../firebase/config';
import {dueRows} from '../domain/repayment';
import type {Debt} from '../domain/debt';
import type {Transaction} from '../domain/types';
import {moveStore} from './moveStore';

// Read the latest debt and the deterministic expense IDs in the same transaction.
export async function postDue(uid:string,local:boolean,id:string,today:string){
  const {sdk,db}=await moveStore(local);
  const ref=sdk.doc(db,'users',uid,'debts',id);
  return sdk.runTransaction(db,async tx=>{
    const d=(await tx.get(ref)).data() as Debt;
    if(!d||d.id!==id)return;
    const rows=dueRows(d,today).slice(0,100);
    if(!rows.length)return;
    const now=Date.now();
    const payments=[...d.payments];
    const expenses=await Promise.all(rows.filter(r=>r.interest).map(async r=>{
      const key='interest-'+id+'-'+r.date;
      const row=sdk.doc(db,'users',uid,d.scope==='business'?'businessTransactions':'householdTransactions',key);
      if((await tx.get(row)).exists())throw Error('Expense already exists');
      const expense:Transaction={id:key,type:'expense',amountAgorot:r.interest,date:r.date,yearMonth:r.date.slice(0,7),
        year:Number(r.date.slice(0,4)),month:Number(r.date.slice(5,7)),counterparty:d.name,
        categoryId:'loan-interest',categoryName:'ריבית',paymentMethod:d.paymentMethod,
        ...(d.paymentLabel?{paymentLabel:d.paymentLabel}:{}),...(d.businessId?{businessId:d.businessId}:{}),
        ...(d.currency?{currency:d.currency}:{}),note:'ריבית לפי לוח סילוקין',titheStatus:'exempt',
        isTithePayment:false,createdAt:now,updatedAt:now};
      return {row,expense};
    }));
    if(auth.currentUser?.uid!==uid)throw Error('account changed');
    for(const r of rows)payments.push({id:'plan-'+r.date,date:r.date,amountAgorot:r.principal});
    for(const {row,expense} of expenses)tx.set(row,expense);
    tx.set(ref,{...d,payments,updatedAt:now});
  });
}
