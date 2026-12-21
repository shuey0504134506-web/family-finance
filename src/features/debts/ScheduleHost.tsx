import {useEffect} from 'react';
import {useDebts} from '../../hooks/useDebts';
import {todayIso} from '../../domain/dates';
import {dueRows} from '../../domain/repayment';
import {postDue} from '../../services/repayment';
import {isLocalAccount} from '../../services/localAccount';
import {useReadyAuth} from '../auth/AuthContext';
import {useSyncNotice} from '../sync/SyncNotice';

export function ScheduleHost(){
  const {user}=useReadyAuth();
  const {debts}=useDebts(user.uid);
  const {reportFailure}=useSyncNotice();
  useEffect(()=>{
    if(!debts.some(d=>d.schedule))return;
    let stopped=false;
    const run=async()=>{
      const today=todayIso();
      for(const d of debts){
        if(stopped)return;
        if(dueRows(d,today).length)try{await postDue(user.uid,isLocalAccount(user),d.id,today);}
        catch{if(!stopped)reportFailure('רישום התשלום מהלוח נכשל. בדקו את החיבור ואת היסטוריית התשלומים.');}
      }
    };
    void run();
    const resume=()=>{if(!document.hidden)void run();};
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    const timer=setInterval(resume,60000);
    return ()=>{stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',resume);window.removeEventListener('online',resume);};
  },[debts,user,reportFailure]);
  return null;
}
