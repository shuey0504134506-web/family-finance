import { listNotice } from '../../native/listNotice';
import {useState} from 'react';
import type {Transaction} from '../../domain/types';
import {currencyOf} from '../../domain/currency';
import {paymentLabelOf} from '../../domain/payment';
import {getLang} from '../../i18n/lang';
import { useCheques } from '../../hooks/useCheques';

export function ExcelButton({items,filename,uid,disabled}:{items:readonly Transaction[];filename:string;uid:string;disabled:boolean}){
  const [busy,setBusy]=useState(false);
  const checks=useCheques(uid);
  async function download(){
    setBusy(true);
    try{
      const [xlsx,{saveFile}]=await Promise.all([import('@e965/xlsx'),import('../../native/saveFile')]);
      const due=new Map(checks?.rows.filter(c=>c.kind==='postedCheque').map(c=>[c.transaction.id,c.transaction.date]));
      const en=getLang()==='en';
      const columns=en?['Date','Name','Category','Amount','Currency','Payment method','Note','Pending cheque due date']:
        ['תאריך','שם','קטגוריה','סכום','מטבע','אמצעי תשלום','הערה','תאריך פירעון'];
      const rows=items.map(t=>[t.date,t.counterparty,t.categoryName,t.amountAgorot/100,currencyOf(t),paymentLabelOf(t),t.note,due.get(t.id)??'']);
      const sheet=xlsx.utils.aoa_to_sheet([columns,...rows]);
      sheet['!cols']=[14,28,24,16,12,24,42,26].map(wch=>({wch}));
      const book=xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(book,sheet,'Transactions');
      const data=xlsx.write(book,{bookType:'xlsx',type:'base64'});
      listNotice(await saveFile(filename+'.xlsx',data,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',true));
    }catch{window.alert('שמירת הרשימה נכשלה. נסו שוב.');}
    finally{setBusy(false);}
  }
  return <button type="button" className="icon-btn" aria-label="הורדת Excel" title="הורדת Excel" onClick={download} disabled={disabled||busy||!items.length}>
    <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
  </button>;
}
