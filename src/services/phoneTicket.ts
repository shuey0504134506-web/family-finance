import {getFunctions, httpsCallable} from 'firebase/functions';
import {app,auth} from '../firebase/config';

export type Ticket={directSupported?:boolean;directLast?:string;businessDefault?:boolean;transcription?:boolean;pending?:boolean;lines?:{id:string;businessAccess?:boolean;last:string;phone?:string}[];pin?:string;did:string;until?:number;dry?:boolean;linked?:boolean;last?:string;guided?:boolean;audio?:string};
export const requestPhoneTicket=async (uid:string,data:unknown)=>{
  if(auth.currentUser?.uid!==uid)throw Error();
  const result=await httpsCallable<unknown,Ticket>(getFunctions(app,'europe-west1'),'phoneTicket',{timeout:15000})(data);
  if(auth.currentUser?.uid!==uid)throw Error();
  return result.data;
};
