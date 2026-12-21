import {useEffect,useState} from 'react';
import {collection,query,where,doc,getDoc,type writeBatch} from 'firebase/firestore';
import {auth,db} from '../firebase/config';
import {onSnapshot} from '../firebase/cacheFirst';
import {dated,chequeMode,type Cheque,type ChequeMode} from '../domain/cheque';
import {todayIso} from '../domain/dates';
import {moveStore} from './moveStore';

export function useMode(uid:string){
  const [state,set]=useState<{uid:string;mode:ChequeMode}>();
  useEffect(()=>onSnapshot(doc(db,'users',uid,'settings','chequeMode'),
    snap=>set({uid,mode:chequeMode(snap.data())}),()=>set(undefined)),[uid]);
  return state?.uid===uid?state.mode:undefined;
}

export async function readMode(uid:string){
  return chequeMode((await getDoc(doc(db,'users',uid,'settings','chequeMode'))).data());
}

// Keep the due date separate. The ledger always uses the same transaction ID.
export function queueCheque(batch:ReturnType<typeof writeBatch>,uid:string,c:Cheque){
  const t=c.transaction;
  batch.set(doc(db,'users',uid,'settings','cheque_'+t.id),c);
  if(c.kind==='postedCheque'){
    batch.set(doc(db,'users',uid,c.scope==='business'?'businessTransactions':'householdTransactions',t.id),dated(t,c.issued));
  }
}

export function useCheques(uid:string){
  const [list,set]=useState<{uid:string;rows:Cheque[];error?:boolean}>();
  useEffect(()=>onSnapshot(query(collection(db,'users',uid,'settings'),where('kind','in',['cheque','postedCheque','returnedCheque'])),snap=>{
    const rows=snap.docs.map(d=>d.data() as Cheque).sort((a,b)=>a.transaction.date.localeCompare(b.transaction.date));
    set({uid,rows});
  },()=>set({uid,rows:[],error:true})),[uid]);
  return list?.uid===uid?list:undefined;
}

export async function settle(uid:string,local:boolean,c:Cheque,action:'automatic'|'manual'|'cancel'|'return'|'defer',date:string){
  const {sdk,db}=await moveStore(local);
  const ref=(key:string)=>sdk.doc(db,'users',uid,'settings',key);
  const id=c.transaction.id;
  await sdk.runTransaction(db,async tx=>{
    const source=ref('cheque_'+id);
    const live=(await tx.get(source)).data() as Cheque;
    if(!live)return;
    const t=live.transaction;
    if(auth.currentUser?.uid!==uid||live.kind!==c.kind||live.scope!==c.scope||t.date!==c.transaction.date||t.id!==id||t.updatedAt!==c.transaction.updatedAt)throw Error();
    if(action==='automatic'&&(live.kind!=='cheque'||(await tx.get(ref('chequeMode'))).data()?.automatic!==true||t.date>todayIso()))return;
    const target=sdk.doc(db,'users',uid,c.scope==='business'?'businessTransactions':'householdTransactions',id);
    const record=(await tx.get(target)).data() as Cheque['transaction']|undefined;
    if(auth.currentUser?.uid!==uid)throw Error();
    if(record && (record.paymentMethod!=='check'||record.businessId!==t.businessId))throw Error();
    if(live.kind==='postedCheque'&&!record)throw Error();
    if(action==='cancel'||action==='return'){
      if(record && live.kind!=='postedCheque')throw Error();
      if(record)tx.delete(target);
      if(action==='return'){
        tx.set(source,{...live,kind:'returnedCheque',transaction:dated(record??t,t.date)});
      }else tx.delete(source);
      return;
    }
    if(live.kind==='returnedCheque')throw Error();
    if(action==='defer'){
      tx.set(source,{...live,transaction:{...dated(record??t,date),updatedAt:Date.now()}});
      return;
    }
    if(!record){
      if(date>todayIso())throw Error();
      tx.set(target,{...dated(t,action==='automatic'?t.date:date),updatedAt:Date.now()});
    }
    tx.delete(source);
  });
}
