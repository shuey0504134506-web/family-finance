import {useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {googleLogin} from '../../firebase/config';
import {markSignedIn} from '../../services/lockSuppress';
import {clearRecoverySession} from '../../domain/recoverySession';

export function GoogleButton({signup=false,busy,setBusy}:{signup?:boolean;busy:boolean;setBusy:(value:boolean)=>void}){
  const [error,setError]=useState('');
  if(Capacitor.isNativePlatform()||import.meta.env.VITE_PHONE_ENTRY==='true')return null;
  async function start(){
    if(busy)return;
    setBusy(true);setError('');
    try{
      const uid=await googleLogin();
      clearRecoverySession();
      markSignedIn(uid);
    }catch(e){
      const code=(e as {code?:string}).code;
      if(code==='auth/popup-closed-by-user'||code==='auth/cancelled-popup-request')return;
      setError(code==='auth/popup-blocked'?'הדפדפן חסם את חלון Google. יש לאפשר חלונות קופצים לאתר ולנסות שוב.':
        code==='auth/account-exists-with-different-credential'?'כבר קיים חשבון עם הכתובת הזו. אפשר להיכנס דרך המייל והסיסמה.':
        'לא ניתן להתחבר עם Google כרגע. אפשר לנסות שוב או להמשיך עם מייל וסיסמה.');
    }finally{setBusy(false);}
  }
  return <div className="stack"><button type="button" className="btn btn-secondary google-auth" disabled={busy} onClick={()=>void start()}>{signup?'הרשמה באמצעות Google':'כניסה באמצעות Google'}</button>
    {error&&<p role="alert" className="form-error">{error}</p>}</div>;
}
