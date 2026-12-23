import { useRef, useState } from 'react';
import { suppressLock } from '../../services/lockSuppress';
import { BACKGROUND_CHOICES, backgroundImage, fileToBackground, useHomeBackgroundValue } from '../../services/homeBackground';
import { useReadyAuth } from '../auth/AuthContext';

import {saveImage} from '../../services/accountImages';
import {isLocalAccount} from '../../services/localAccount';
export function HomeBackgroundControl() {
  const { user } = useReadyAuth();
  const data = useHomeBackgroundValue(user.uid);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  async function save(value:string|null){
    setError('');
    try{await saveImage(user,'background',value);}
    catch{setError('לא הצלחנו לשמור את הרקע.');}
  }
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      await save(await fileToBackground(file));
    } catch {
      setError('לא הצלחנו להשתמש בקובץ הזה. יש לבחור תמונה (JPG, PNG או WebP).');
    }
  };

  return (
    <div className="stack">
      <p className="muted small">
        {isLocalAccount(user)?'נשמר במכשיר הזה בלבד.':'רקע חדש יסונכרן עם החשבון בכל המכשירים ויופיע גם במסך הנעילה.'}
        {!isLocalAccount(user)&&data&&<button className="link-btn" type="button" onClick={()=>void (async()=>{
          try{
            await save(data.length>900000?await fileToBackground(new File([await (await fetch(data)).blob()],'background.jpg',{type:'image/jpeg'})):data);
          }catch{setError('לא הצלחנו לשמור את הרקע.');}
        })()}>סנכרון הרקע הקיים</button>}
      </p>
      <div className="field logo-control">
        <span className="field-label">תמונת רקע</span>
        <div className="background-choices" role="group" aria-label="בחירת רקע">{BACKGROUND_CHOICES.map(b => <button key={b.id} type="button" className="background-choice" aria-pressed={b.id === 'default' ? !data : data === `preset:${b.id}`} onClick={()=>void save(b.id==='default'?null:`preset:${b.id}`)}><img src={b.src} alt=""/><span>{b.name}</span></button>)}</div>
        <div className="logo-row">
          <img className="logo-preview" src={backgroundImage(data)} alt="" width={56} height={56} />
          <button type="button" className="btn btn-secondary" onClick={() => { suppressLock(); input.current?.click(); }}>
            {data ? 'החלפת תמונה' : 'הוספת תמונה'}
          </button>
          {data && (
            <button type="button" className="btn btn-secondary" onClick={() => void save(null)}>
              חזרה לנוף ההרים
            </button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {error && (
          <div className="field-error" role="alert">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
