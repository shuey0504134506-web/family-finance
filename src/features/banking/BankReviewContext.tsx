import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { privateStorage } from '../../services/devicePrivacy';
import { isLocalAccount } from '../../services/localAccount';
import { useReadyAuth } from '../auth/AuthContext';
import { getLang } from '../../i18n/lang';
import { CaspionConsent } from '../../domain/caspionConsent';
import { parseCaspionExport } from '../../domain/caspionImport';
import type { Category } from '../../domain/types';
import type { Space } from '../../domain/spaces';
import type { BankPilotFile, BankPilotStore } from './BankPilotStore';
import { todayIso } from '../../domain/dates';
import { bankMovementId, ingestBankMovements, type BankMovement, type BankReviewRow } from '../../domain/bankReview';

import { CaspionSession } from '../../domain/caspionSession';
import type { CaspionId as LabSource } from '../../domain/caspionProviders';
type LabRead = (source:LabSource, day:string)=>Promise<BankMovement[]>;
const Context = createContext<{
  enabled: boolean;
  pilot?: boolean;
  replayIds?: readonly LabSource[];
  runLab?: (source:LabSource|'repeat', confirmed:boolean)=>void;
  labBusy?: boolean;
  importFile?: (read:()=>Promise<string>,confirmed:boolean)=>Promise<void>;
  chooseFile?: (confirmed:boolean)=>Promise<void>;
  stopWatch?: ()=>void;
  watching?: boolean;
  reconciliationRequired?: boolean;
  importStatus?: {count:number;skipped:number}|null;
  approvePilot?: (rows:readonly BankReviewRow[],spaces:readonly Space[],categories:readonly Category[])=>Promise<void>;
  flush?: ()=>Promise<void>;
  rows: BankReviewRow[];
  change: (fn: (rows: BankReviewRow[]) => BankReviewRow[]) => boolean;
  loadDemo: () => void;
  error: boolean;
}>({ enabled: false, rows: [], change: () => false, loadDemo: () => {}, error: false });

export const useBankReview = () => useContext(Context);

export function bankDemoEnabled(user: { uid: string }): boolean {
  return import.meta.env.VITE_BANK_REVIEW_DEMO === 'true' && isLocalAccount(user);
}

export function BankReviewProvider({ children, pilot, file, embedded, replayIds }: { children: ReactNode; replayIds?:readonly LabSource[]; embedded?: LabRead; pilot?: BankPilotStore; file?: BankPilotFile }) {
  const { user } = useReadyAuth();
  if(pilot&&import.meta.env.VITE_CASPION_PILOT==='true'&&isLocalAccount(user)) return <CaspionProvider store={pilot} file={file} uid={user.uid}>{children}</CaspionProvider>;
  return <DemoProvider replayIds={replayIds} embedded={isLocalAccount(user) ? embedded : undefined}>{children}</DemoProvider>;
}

function DemoProvider({ children, embedded, replayIds }: { children: ReactNode; replayIds?:readonly LabSource[]; embedded?:LabRead }) {
  const { user } = useReadyAuth();
  const enabled = bankDemoEnabled(user) || !!embedded;
  const session = useRef(new CaspionSession());
  const [watching,setWatching] = useState(false);
  const [labBusy,setLabBusy] = useState(false);
  const [labStatus,setLabStatus] = useState<{count:number;skipped:number}|null>(null);
  const labRows = useRef<BankReviewRow[]>([]);
  useEffect(()=>{
    if(!embedded)return;
    const current=session.current;
    const onHide=()=>{
      if(document.visibilityState!=='visible'){
        current.stop();
        setWatching(false);
        setLabBusy(false);
      }
    };
    document.addEventListener('visibilitychange',onHide);
    return ()=>{current.stop();document.removeEventListener('visibilitychange',onHide);};
  },[embedded,user.uid]);
  const key = 'ff.bankReview.demo.v1.' + user.uid;
  function read(): BankReviewRow[] {
    if(embedded) return labRows.current;
    const raw: unknown = JSON.parse(privateStorage.getItem(key) ?? '[]');
    if (!Array.isArray(raw) || raw.some(r => r?.source?.provider !== 'demo')) throw new Error('Invalid demo data');
    return raw as BankReviewRow[];
  }
  const [error, setError] = useState(false);
  const [rows, setRows] = useState<BankReviewRow[]>(() => {
    if (!enabled) return [];
    try { return read(); } catch { return []; }
  });
  useEffect(() => {
    if (!enabled || embedded) return;
    function refresh() {
      try {
        const raw: unknown = JSON.parse(privateStorage.getItem(key) ?? '[]');
        if (!Array.isArray(raw) || raw.some(r => r?.source?.provider !== 'demo')) throw new Error('Invalid demo data');
        setRows(raw as BankReviewRow[]);
        setError(false);
      } catch { setError(true); }
    }
    refresh();
    const onStorage = (event: StorageEvent) => { if (event.key === key) refresh(); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [enabled, key, embedded]);
  function change(fn: (rows: BankReviewRow[]) => BankReviewRow[]) {
    if (!enabled) return false;
    try {
      const next = fn(read());
      if(embedded)labRows.current=next;
      else privateStorage.setItem(key, JSON.stringify(next));
      setRows(next);
      setError(false);
      return true;
    } catch { setError(true); return false; }
  }
  function cancelLab() {
    session.current.stop();
    setLabBusy(false);
    setWatching(false);
  }
  function runLab(source:LabSource|'repeat',confirmed:boolean) {
    if(!embedded||confirmed!==true||labBusy||!replayIds?.length)return;
    if(source!=='repeat'&&!replayIds.includes(source))return;
    const day=todayIso(); // keep the sample transaction IDs stable across midnight
    const repeat=source==='repeat';
    setLabBusy(true);setWatching(repeat);setLabStatus(null);setError(false);
    try {
      session.current.start({
        confirmed,repeat,sources:source==='repeat'?replayIds:[source],
        active:()=>document.visibilityState==='visible',
        read:id=>embedded(id,day),
        publish:movements=>{
          const previous=read();
          const next=ingestBankMovements(previous,movements,Date.now());
          if(!change(()=>next))throw Error('demo-state');
          setLabStatus({count:next.length-previous.length,skipped:0});
        },
        end:failed=>{setLabBusy(false);setWatching(false);setError(failed);},
      });
    }catch{cancelLab();setError(true);}
  }
  function loadDemo() {
    if(embedded)return;
    const base = { provider: 'demo', connectionId: 'synthetic-bank', accountId: 'sample-account', date: todayIso(), currency: 'ILS', status: 'booked' } as const;
    const movements: BankMovement[] = [
      {...base, movementId:'sample-purchase', description:'חנות לדוגמה', signedAgorot:-25000, paymentMethod:'direct', kind:'purchase'},
      {...base, movementId:'sample-income', description:'משכורת לדוגמה', signedAgorot:850000, paymentMethod:'transfer', kind:'income'},
      {...base, movementId:'sample-credit', accountId:'sample-card', description:'תחבורה לדוגמה', signedAgorot:-18000, paymentMethod:'credit', kind:'purchase'},
      {...base, movementId:'sample-withdrawal', description:'משיכת מזומן לדוגמה', signedAgorot:-20000, paymentMethod:'cash', kind:'withdrawal'},
    ];
    change(existing => ingestBankMovements(existing, movements.filter(m => !existing.some(r => r.id === bankMovementId(m))), Date.now()));
  }
  return <Context.Provider value={{ enabled, rows, change, loadDemo, error, runLab:embedded?runLab:undefined, replayIds, labBusy, watching, stopWatch:cancelLab, importStatus:labStatus }}>{children}</Context.Provider>;
}

function CaspionProvider({store,file,uid,children}:{store:BankPilotStore;file?:BankPilotFile;uid:string;children:ReactNode}){
  const [rows,setRows]=useState<BankReviewRow[]>([]);
  const [error,setError]=useState(false);
  const [watching,setWatching]=useState(false);
  const [reconciliationRequired,setReconciliationRequired]=useState(false);
  const [status,setStatus]=useState<{count:number;skipped:number}|null>(null);
  const token=useRef<string|null>(null);
  const mounted=useRef(false);
  const busy=useRef(false);
  const consent=useRef(new CaspionConsent());
  const dirty=useRef(false);
  const timer=useRef<ReturnType<typeof setInterval>>();
  function stopWatch(){
    consent.current.revoke();
    if(timer.current)clearInterval(timer.current);
    timer.current=undefined;
    const old=token.current;token.current=null;
    if(old)void file?.revoke(old).catch(()=>{});
    if(mounted.current)setWatching(false);
  }
  useEffect(()=>{
    mounted.current=true;
    const refresh=()=>{try{setRows(store.read());store.assertImportSafe();setReconciliationRequired(false);}catch(e){if(e instanceof Error&&e.message==='bank-restore-reconciliation'){setReconciliationRequired(true);}else setError(true);}};
    refresh();const unsub=store.subscribe(refresh);
    // The counter and grant are mutable session state, not a DOM ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return ()=>{mounted.current=false;unsub();consent.current.revoke();if(timer.current)clearInterval(timer.current);const old=token.current;token.current=null;if(old)void file?.revoke(old).catch(()=>{});};
  },[store,file]);
  function change(fn:(rows:BankReviewRow[])=>BankReviewRow[]){
    if(!mounted.current)return false;
    try{store.change(fn);return true;}catch{setError(true);return false;}
  }
  async function importText(text:string,revision=consent.current.current()){
    if(!mounted.current||!consent.current.permits(revision))return;
    store.assertImportSafe();
    const parsed=await parseCaspionExport(text,uid);
    if(!mounted.current||!consent.current.permits(revision))return;
    store.assertImportSafe();
    const previous=store.read();
    const next=ingestBankMovements(previous,parsed.movements,Date.now());
    if(JSON.stringify(next)!==JSON.stringify(previous)){
      store.change(current=>ingestBankMovements(current,parsed.movements,Date.now()));
      dirty.current=true;
    }
    if(dirty.current){await store.flush();dirty.current=false;}
    if(mounted.current&&consent.current.permits(revision)){setStatus({count:next.length-previous.length,skipped:parsed.skipped});setError(false);}
  }
  async function manual(read:()=>Promise<string>,confirmed:boolean){
    if(busy.current||confirmed!==true)return;
    stopWatch();
    const revision=consent.current.begin(confirmed);
    busy.current=true;
    try{store.assertImportSafe();const text=await read();if(mounted.current&&consent.current.permits(revision))await importText(text,revision);}
    catch{if(mounted.current&&consent.current.permits(revision))setError(true);}
    finally{if(consent.current.permits(revision))consent.current.revoke();busy.current=false;}
  }
  async function readWatch(){
    if(busy.current||!token.current||!file||!consent.current.permits(consent.current.current()))return;
    const grant=token.current,revision=consent.current.current();
    busy.current=true;
    try{store.assertImportSafe();const text=await file.read(grant);if(mounted.current&&token.current===grant)await importText(text,revision);}
    catch{if(mounted.current&&consent.current.permits(revision))setError(true);}
    finally{busy.current=false;}
  }
  async function choose(confirmed:boolean){
    if(!file||busy.current||confirmed!==true)return;
    stopWatch();
    const revision=consent.current.begin(confirmed);
    busy.current=true;
    let selected:string|null=null;
    try{store.assertImportSafe();selected=await file.choose(getLang());}
    catch{if(mounted.current&&consent.current.permits(revision))setError(true);}
    finally{busy.current=false;}
    if(!selected){if(consent.current.permits(revision))consent.current.revoke();return;}
    if(!mounted.current||!consent.current.permits(revision)){await file.revoke(selected).catch(()=>{});return;}
    token.current=selected;setWatching(true);
    await readWatch();
    if(mounted.current&&token.current===selected)timer.current=setInterval(()=>void readWatch(),60_000);
  }
  return <Context.Provider value={{enabled:true,pilot:true,rows,change,error,loadDemo:()=>{},importFile:manual,
    chooseFile:file?choose:undefined,stopWatch,watching,reconciliationRequired,importStatus:status,
    approvePilot:(selection,spaces,categories)=>store.approve(selection,spaces,categories),flush:()=>store.flush()}}>{children}</Context.Provider>;
}
