import {useState} from 'react';
import {Modal} from '../../components/Modal';
import {isValidIsoDate} from '../../domain/dates';
export function ChequeDialog({initial,close,accept,name}:{name?:string;initial:string;close:()=>void;accept:(date:string)=>void}){
  const [date,set]=useState(initial);
  return <Modal title="תאריך פירעון הצ׳ק" onClose={close}><div className="stack">
    {name&&<strong>{name}</strong>}<p className="setup-tip">הצ׳ק יופיע בתנועות העתידיות עד לאישור הפירעון או לרישום אוטומטי לפי הגדרות החשבון.</p>
    <label>תאריך פירעון<input type="date" className="input" value={date} onChange={e=>set(e.target.value)}/></label>
    <button type="button" className="btn btn-primary" disabled={!isValidIsoDate(date)} onClick={()=>accept(date)}>אישור תאריך</button>
    <button type="button" className="link-btn" onClick={close}>ביטול</button>
  </div></Modal>;
}
