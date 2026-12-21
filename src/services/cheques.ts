import {useEffect,useState} from 'react';
import {collection,query,where} from 'firebase/firestore';
import {auth,db} from '../firebase/config';
import {onSnapshot} from '../firebase/cacheFirst';
import {dated,type Cheque} from '../domain/cheque';
import {todayIso} from '../domain/dates';
import {moveStore} from './moveStore';

export function useCheques(uid:string){
  const [list,set]=useState<{uid:string;rows:Cheque[];error?:boolean}>();
  useEffect(()=>onSnapshot(query(collection(db,'users',uid,'settings'),where('kind','==','cheque')),snap=>{
    const rows=snap.docs.map(d=>d.data() as Cheque).sort((a,b)=>a.transaction.date.localeCompare(b.transaction.date));
    set({uid,rows});
  },()=>set({uid,rows:[],error:true})),[uid]);
  return list?.uid===uid?list:undefined;
}

export async function settle(uid:string,local:boolean,c:Cheque,action:'automatic'|'manual'|'cancel'|'defer',date:string){
  const {sdk,db}=await moveStore(local);
  const ref=(key:string)=>sdk.doc(db,'users',uid,'settings',key);
  const id=c.transaction.id;
  await sdk.runTransaction(db,async tx=>{
    const source=ref('cheque_'+id);
    const live=(await tx.get(source)).data() as Cheque;
    if(!live)return;
    const t=live.transaction;
    if(auth.currentUser?.uid!==uid||live.scope!==c.scope||t.date!==c.transaction.date||t.id!==id||t.updatedAt!==c.transaction.updatedAt)throw Error();
    if(action==='automatic'&&((await tx.get(ref('chequeMode'))).data()?.automatic!==true||t.date>todayIso()))return;
    const target=sdk.doc(db,'users',uid,c.scope==='business'?'businessTransactions':'householdTransactions',id);
    const exists=(await tx.get(target)).exists();
    if(auth.currentUser?.uid!==uid)throw Error();
    if(action==='defer'&&!exists){
      tx.set(source,{...live,transaction:{...dated(t,date),updatedAt:Date.now()}});
      return;
    }
    if(!exists&&action!=='cancel'){
      if(date>todayIso())throw Error();
      tx.set(target,{...dated(t,action==='automatic'?t.date:date),updatedAt:Date.now()});
    }
    tx.delete(source);
  });
}
