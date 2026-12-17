import {useSyncExternalStore} from 'react';
import {onAuthStateChanged} from 'firebase/auth';
import {auth} from '../firebase/config';

// Temporary keys never enter storage, chat history, Firestore, or a backup.
type Keys=Record<string,string>;
let active: {uid:string;keys:Keys;revision:number;cloudflareAccountId?:string}|undefined;
let stop:(()=>void)|undefined;
const listeners=new Set<()=>void>();
function subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};}
function clear(){
  stop?.();stop=undefined;
  active=undefined;
  listeners.forEach(fn=>fn());
}
export function useSessionProviders(uid:string){
  const current=useSyncExternalStore(subscribe,()=>active);
  return current?.uid===uid?Object.keys(current.keys):[];
}
export function mergeSessionKeys(uid:string,patch:Record<string,string|null>){
  if(auth.currentUser?.uid!==uid)throw Error('auth/user-changed');
  const keys:Keys=active?.uid===uid?{...active.keys}:{};
  for(const [name,v] of Object.entries(patch)){
    if(v)keys[name]=v;
    else delete keys[name];
  }
  return keys;
}
export function setSessionKeys(uid:string,keys:Keys,accountId?:string){
  if(auth.currentUser?.uid!==uid)throw Error('auth/user-changed');
  if(!Object.keys(keys).length){clear();return;}
  const same=active?.uid===uid&&active.keys.cloudflare===keys.cloudflare;
  const cloudflareAccountId=keys.cloudflare?(accountId??(same?active?.cloudflareAccountId:undefined)):undefined;
  active={uid,keys,revision:Date.now(),cloudflareAccountId};
  stop?.();
  stop=onAuthStateChanged(auth,user=>{if(user?.uid!==uid)clear();});
  listeners.forEach(fn=>fn());
}
export function sessionPayload():{sessionKeys?:Keys;sessionOwner?:string;sessionRevision?:number;cloudflareAccountId?:string}{
  if(!active||auth.currentUser?.uid!==active.uid)return {};
  return {...(active.cloudflareAccountId?{cloudflareAccountId:active.cloudflareAccountId}:{}),sessionKeys:active.keys,sessionOwner:active.uid,sessionRevision:active.revision};
}
