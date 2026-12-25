import {doc,deleteDoc,setDoc,getDoc} from 'firebase/firestore';
import {auth,db} from '../firebase/config';
import {dated,chequeMode,type Cheque,type ChequeMode} from '../domain/cheque';
import {todayIso} from '../domain/dates';
import {moveStore} from './moveStore';

export async function readMode(uid:string){
  return chequeMode((await getDoc(doc(db,'users',uid,'settings','chequeMode'))).data());
}

// Keep the due date separate. The ledger always uses the same transaction ID.
export function queueCheque(batch:{ set(ref: ReturnType<typeof doc>, data: object): unknown },uid:string,c:Cheque){
  const t=c.transaction;
  batch.set(doc(db,'users',uid,'settings','cheque_'+t.id),c);
  if(c.kind==='postedCheque'){
    batch.set(doc(db,'users',uid,c.scope==='business'?'businessTransactions':'householdTransactions',t.id),dated(t,c.issued));
  }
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

export function saveChequeMode(uid: string, mode: ChequeMode) {
  const ref = doc(db, 'users', uid, 'settings', 'chequeMode');
  return mode === 'immediate' ? deleteDoc(ref) : setDoc(ref, {automatic: mode === 'automatic'});
}
