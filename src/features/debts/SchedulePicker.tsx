import {useState} from 'react';
import {Modal} from '../../components/Modal';
import {Amount} from '../../components/Amount';
import {readSchedule} from "../../services/scheduleImport";
import type {Instalment} from '../../domain/repayment';
import type {CurrencyCode} from '../../domain/currency';
import {formatDisplayDate} from '../../domain/dates';

export function SchedulePicker({amount,currency,onPick,close}:{amount:number;currency:CurrencyCode;onPick:(rows:Instalment[])=>void;close:()=>void}){
  const [rows,set]=useState<Instalment[]>([]);
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  async function load(file:File){
    wait(true);fail('');set([]);
    try{
      set(await readSchedule(file, amount));
    }catch{fail('בדקו שהקרן תואמת לסכום החוב, שהתאריכים עולים ושיש גיליון יחיד עם עמודות תאריך, קרן וריבית. עד 500 תשלומים ו־5 MB.');}
    finally{wait(false);}
  }
  return <Modal title="הוספת לוח סילוקין" onClose={close}>
    <div className="stack">
      <div className="setup-tip">לוח סילוקין מפרט כמה קרן וריבית משלמים בכל מועד. אחרי שמירת החוב יירשמו באפליקציה התשלומים שמועדיהם הגיעו, כולל תשלומי עבר, והריבית תירשם כהוצאה. אין חיוב בנקאי. ודאו שהתשלומים לא נרשמו כבר.</div>
      <p>בחרו Excel או CSV במטבע החוב עם עמודות תאריך, קרן וריבית. לתשלום ללא ריבית כתבו 0. לדוגמה</p>
      <div dir="ltr">01/01/2027, 500, 12.50</div>
      <input type="file" accept=".xlsx,.xls,.csv" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value='';}}/>
      {error&&<p role="alert">{error}</p>}
      {!!rows.length&&<>
        <strong>{rows.length} תשלומים · קרן <Amount agorot={amount} currency={currency}/> · ריבית <Amount agorot={rows.reduce((a,b)=>a+b.interest,0)} currency={currency}/></strong>
        <div style={{maxHeight:'28vh',overflow:'auto'}}><table><thead><tr><th>תאריך</th><th>קרן</th><th>ריבית</th></tr></thead><tbody>
          {rows.map(r=><tr key={r.date}><td>{formatDisplayDate(r.date)}</td><td>{(r.principal/100).toFixed(2)}</td><td>{(r.interest/100).toFixed(2)}</td></tr>)}
        </tbody></table></div>
        <button type="button" className="btn btn-primary" onClick={()=>onPick(rows)}>אישור הלוח והרישום האוטומטי</button>
      </>}
    </div>
  </Modal>;
}
