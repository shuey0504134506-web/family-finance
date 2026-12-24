import {moveStore} from './moveStore';
import {auth} from '../firebase/config';
import {businessIdOf,DEFAULT_BUSINESS_ID,type Business} from '../domain/spaces';
import type {Category,Transaction} from '../domain/types';
import {newId} from './ids';

function requireCurrentAccount(uid:string){
  if(auth.currentUser?.uid!==uid)throw Error('Account changed');
}

export async function loadHousehold(uid:string,local:boolean){
  requireCurrentAccount(uid);
  const {sdk,db}=await moveStore(local);
  requireCurrentAccount(uid);
  const snapshot=await sdk.getDocsFromServer(sdk.collection(db,'users',uid,'householdTransactions'));
  requireCurrentAccount(uid);
  if(!local&&snapshot.metadata.hasPendingWrites)throw Error();
  return snapshot.docs.map(d=>({...d.data(),id:d.id} as Transaction)).sort((a,b)=>b.date.localeCompare(a.date));
}

export function movedRow(row:Transaction,businessId:string,categoryId:string,now:number){
  const copy={...row,businessId,categoryId,updatedAt:now};
  // Only historical transactions move. Future occurrences belong to the original order.
  delete copy.standingOrderId;
  return copy;
}
const key=(type:string,name:string)=>type+'|'+(name.trim()||'ללא קטגוריה');
export async function moveSelected(uid:string,local:boolean,target:Business,rows:Transaction[],progress:(n:number)=>void){
  if(!rows.length||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error();
  if (rows.some(row => row.paymentMethod === 'check')) throw Error('cheque-transfer');
  requireCurrentAccount(uid);
  const {sdk,db}=await moveStore(local);
  requireCurrentAccount(uid);
  const ref=(name:string,id:string)=>sdk.doc(db,'users',uid,name,id);
  const categories=await sdk.getDocsFromServer(sdk.collection(db,'users',uid,'categories'));
  requireCurrentAccount(uid);
  const mapping=new Map<string,string>();
  for(const d of categories.docs){
    const c=d.data() as Category;
    if(c.active&&c.scope==='business'&&businessIdOf(c)===target.id)mapping.set(key(c.type,c.name),d.id);
  }
  // Each chunk fits comfortably below Firestore's write/size limits, including missing categories.
  for(let i=0;i<rows.length;i+=90){
    const group=rows.slice(i,i+90);
    const planned=new Map<string,Category>();
    for(const row of group){
      const k=key(row.type,row.categoryName);
      if(!mapping.has(k)){
        const id=newId(),now=Date.now();
        mapping.set(k,id);
        planned.set(id,{id,type:row.type,name:row.categoryName.trim()||'ללא קטגוריה',scope:'business',businessId:target.id,active:true,isDefault:false,createdAt:now,updatedAt:now,sortOrder:now});
      }
    }
    await sdk.runTransaction(db,async tx=>{
      requireCurrentAccount(uid);
      const business=await tx.get(ref('businesses',target.id));
      if(!business.exists()){
        if(target.id!==DEFAULT_BUSINESS_ID||(await tx.get(sdk.doc(db,'users',uid))).data()?.businessName!==target.name)throw Error();
      }else if(business.data()?.name!==target.name)throw Error();
      const checks=await Promise.all(group.map(async row=>{
        const source=ref('householdTransactions',row.id),dest=ref('businessTransactions',row.id);
        const [before,after]=await Promise.all([tx.get(source),tx.get(dest)]);
        if ((await tx.get(ref('settings','cheque_'+row.id))).exists()) throw Error('cheque-transfer');
        const current=before.data();
        if(!current||after.exists()||Object.keys(current).length!==Object.keys(row).length||
          Object.entries(row).some(([field,v])=>current[field]!==v))throw Error('changed');
        return {source,dest,row,category:mapping.get(key(row.type,row.categoryName))!};
      }));
      await Promise.all([...new Set(checks.map(c=>c.category))].map(async id=>{
        const snap=await tx.get(ref('categories',id));
        if(planned.has(id)){if(snap.exists())throw Error();return;}
        const c=snap.data() as Category;
        if(!c?.active||c.scope!=='business'||businessIdOf(c)!==target.id||mapping.get(key(c.type,c.name))!==id)throw Error();
      }));
      requireCurrentAccount(uid);
      for(const [id,c] of planned)tx.set(ref('categories',id),c);
      for(const {source,dest,row,category} of checks){
        tx.set(dest,movedRow(row,target.id,category,Date.now()));
        tx.delete(source);
      }
    });
    requireCurrentAccount(uid);
    progress(i+group.length);
  }
}
