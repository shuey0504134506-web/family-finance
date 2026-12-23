import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { onSnapshot } from '../../firebase/cacheFirst';
import { useReadyAuth } from '../auth/AuthContext';
import { useSyncNotice } from '../sync/SyncNotice';

const Setup = lazy(() => import('./FirstRunSetup').then(module => ({ default: module.FirstRunSetup })));

// Keep the background inert while the wizard chunk loads. Never mark setup
// complete merely because the user has reached the loading state.
function LoadingSetup() {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    heading.current?.focus();
    return () => modal.close();
  }, []);
  return (
    <dialog ref={dialog} className="first-run" aria-labelledby="setup-loading" onCancel={event => event.preventDefault()}>
      <section className="stack">
        <h1 id="setup-loading" ref={heading} tabIndex={-1}>טוען…</h1>
      </section>
    </dialog>
  );
}

export function FirstRun({children,disabled}:{children:ReactNode;disabled:boolean}){
  const {user}=useReadyAuth();
  const {reportFailure}=useSyncNotice();
  const [show,set]=useState(false);
  const uid=user.uid;
  useEffect(()=>onSnapshot(doc(db,'users',uid,'settings','firstRun'),snap=>{
    set(snap.data()?.completed===false);
  },()=>set(false)),[uid]);
  return <>{children}{show&&!disabled&&<Suspense fallback={<LoadingSetup />}><Setup key={uid} finish={()=>{
    set(false);
    void setDoc(doc(db,'users',uid,'settings','firstRun'),{completed:true}).catch(()=>reportFailure('לא הצלחנו לשמור את סיום ההדרכה.'));
  }}/></Suspense>}</>;
}
