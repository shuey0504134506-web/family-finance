import * as sdk from 'firebase/firestore';
import {db} from '../firebase/config';
export async function moveStore(local:boolean){
  if(local)throw Error('Local store unavailable');
  return {sdk,db};
}
