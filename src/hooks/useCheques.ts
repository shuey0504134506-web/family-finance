import {useState, useEffect} from 'react';
import {collection, query, where, doc} from 'firebase/firestore';
import {db} from '../firebase/config';
import {onSnapshot} from '../firebase/cacheFirst';
import {chequeMode, type Cheque, type ChequeMode} from '../domain/cheque';

export function useMode(uid:string){
  const [state,set]=useState<{uid:string;mode:ChequeMode}>();
  useEffect(()=>onSnapshot(doc(db,'users',uid,'settings','chequeMode'),
    snap=>set({uid,mode:chequeMode(snap.data())}),()=>set(undefined)),[uid]);
  return state?.uid===uid?state.mode:undefined;
}

export function useCheques(uid:string){
  const [list,set]=useState<{uid:string;rows:Cheque[];error?:boolean}>();
  useEffect(()=>onSnapshot(query(collection(db,'users',uid,'settings'),where('kind','in',['cheque','postedCheque','returnedCheque'])),snap=>{
    const rows=snap.docs.map(d=>d.data() as Cheque).sort((a,b)=>a.transaction.date.localeCompare(b.transaction.date));
    set({uid,rows});
  },()=>set({uid,rows:[],error:true})),[uid]);
  return list?.uid===uid?list:undefined;
}
