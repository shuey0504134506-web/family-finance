import type {Scope,Transaction} from './types';
import {isValidIsoDate} from './dates';
export type Cheque={kind:'cheque'|'postedCheque'|'returnedCheque';scope:Scope;transaction:Transaction;issued:string};
export function dated(t:Transaction,date:string):Transaction{
  if(!isValidIsoDate(date)||t.paymentMethod!=='check')throw Error('Invalid cheque');
  return {...t,date,yearMonth:date.slice(0,7),year:Number(date.slice(0,4)),month:Number(date.slice(5,7))};
}
export function cheque(scope:Scope,t:Transaction,date:string,immediate=false):Cheque{
  return {kind:immediate?'postedCheque':'cheque',scope,issued:t.date,transaction:dated(t,date)};
}

export type ChequeMode='immediate'|'manual'|'automatic';
export function chequeMode(setting?:{automatic?:boolean}):ChequeMode{
  return !setting?'immediate':setting.automatic?'automatic':'manual';
}
