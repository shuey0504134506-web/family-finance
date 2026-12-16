import * as sdk from './firestore';
import {db} from './config';
// A cloud move must commit both halves on the server, never via separate outbox operations.
export async function moveStore(local:boolean){
  if(local)return {sdk,db};
  await sdk.waitForPendingWrites(db);
  const real=await import('firebase-real/firestore');
  return {sdk:real,db:real.getFirestore()};
}
