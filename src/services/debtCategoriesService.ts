import {doc,runTransaction} from 'firebase/firestore';
import {onSnapshot} from '../firebase/cacheFirst';
import {db} from '../firebase/config';
import {catalog,replaceCatalog,validCatalog,type DebtEntry} from '../domain/categoryManagement';

export function subscribeHiddenDebtCategories(uid:string,change:(v:DebtEntry[])=>void,error:(e:Error)=>void){
  return onSnapshot(doc(db,'users',uid,'settings','debtCategories'),snap=>{
    const entries=snap.data()?.hidden??[];
    if(validCatalog(entries))change(entries);
    else error(Error('invalid debt catalog'));
  },error);
}
export function setDebtHidden(uid:string,space:string,name:string,hide:boolean){
  return runTransaction(db,async tx=>{
    const ref=doc(db,'users',uid,'settings','debtCategories');
    const entries=(await tx.get(ref)).data()?.hidden??[];
    if(!validCatalog(entries))throw Error();
    const current=catalog(entries,space);
    const hidden=current.hidden.filter(x=>x!==name);
    if(hide)hidden.push(name);
    tx.set(ref,{hidden:replaceCatalog(entries,{...current,hidden}),updatedAt:Date.now()});
  });
}
