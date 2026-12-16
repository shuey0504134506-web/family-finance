import {useState,useRef} from 'react';
import {type Business} from '../../domain/spaces';
import {currencyOf} from '../../domain/currency';
import {formatShekels} from '../../domain/money';
import type {Transaction} from '../../domain/types';
import {isLocalAccount} from '../../services/localAccount';
import {loadHousehold,moveSelected} from '../../services/moveTransactions';
import {useReadyAuth} from '../auth/AuthContext';

export function MoveTransactions({business}:{business:Business}){
  const {user}=useReadyAuth(), local=isLocalAccount(user);
  const dialog=useRef<HTMLDialogElement>(null);
  const [items,list]=useState<Transaction[]>([]);
  const [selected,select]=useState(new Set<string>());
  const [step,set]=useState<'loading'|'choose'|'confirm'|'moving'|'done'|'error'>('loading');
  const [count,report]=useState(0);
  const guard=useRef(false);
  const chosen=items.filter(r=>selected.has(r.id));
  async function open(){
    dialog.current?.showModal();set('loading');select(new Set());report(0);
    try{list(await loadHousehold(user.uid,local));set('choose');}catch{set('error');}
  }
  async function move(){
    if(guard.current)return;
    guard.current=true;set('moving');
    try{await moveSelected(user.uid,local,business,chosen,report);set('done');}
    catch{set('error');}finally{guard.current=false;}
  }
  const busy=step==='moving'||step==='loading';
  return <>
    <button type="button" className="btn btn-secondary" onClick={()=>void open()}>העברת פעולות מהבית לעסק</button>
    <dialog ref={dialog} className="setup-dialog" aria-label="העברת פעולות" onCancel={e=>{if(busy)e.preventDefault();}}>
      <div className="stack">
      <h2>ממשק הבית אל {business.name}</h2>
      {step==='loading'&&<p role="status">טוען את הפעולות מכל התקופות…</p>}
      {step==='choose'&&(items.length?<><p>בחרו הכנסות והוצאות ששייכות לעסק. הפעולות יעברו עם הקבלות ויוסרו ממשק הבית.</p>
        <label className="check-row"><input type="checkbox" checked={selected.size===items.length} onChange={e=>select(new Set(e.target.checked?items.map(r=>r.id):[]))}/>בחירת כל הפעולות ({items.length})</label>
        <div className="move-list">{items.map(row=><label key={row.id}>
          <input type="checkbox" checked={selected.has(row.id)} onChange={()=>{const next=new Set(selected);if(!next.delete(row.id))next.add(row.id);select(next);}}/>
          <span><strong>{row.counterparty||row.categoryName}</strong><small>{row.date} · {row.categoryName}</small></span>
          <span>{row.type==='income'?'הכנסה':'הוצאה'} <bdi>{formatShekels(row.amountAgorot,{currency:currencyOf(row)})}</bdi></span>
        </label>)}</div>
        <button type="button" className="btn btn-primary" disabled={!chosen.length} onClick={()=>set('confirm')}>בדיקת הבחירה ({chosen.length})</button>
      </>:<p>אין פעולות במשק הבית.</p>)}
      {step==='confirm'&&<>
        <p>להעביר {chosen.length} פעולות לעסק ״{business.name}״? הן ייצאו מסיכומי הבית. קטגוריות חסרות יתווספו לעסק. תקציבים, חובות והוראות קבע עתידיות יישארו בבית.</p>
        <p className="setup-tip">{business.excludeFromHousehold?'נטו העסק לא ייכלל בהכנסות הבית.':'נטו העסק עשוי להיכלל בהכנסות הבית. להפרדה מלאה בטלו את הסימון ליד העסק.'}</p>
        <p>מומלץ לשמור גיבוי לפני ההעברה. אין ביטול אוטומטי.</p>
        <button className="btn btn-primary" type="button" onClick={()=>void move()}>אישור העברה</button>
        <button type="button" className="link-btn" onClick={()=>set('choose')}>חזרה לבחירה</button>
      </>}
      {step==='moving'&&<p role="status">מעביר… {count} מתוך {chosen.length}</p>}
      {step==='done'&&<p role="status">הועברו בהצלחה {count} פעולות לעסק ״{business.name}״.</p>}
      {step==='error'&&<p role="alert">לא ניתן להשלים את הפעולה. אושרה העברה של {count} פעולות. יש לוודא שהסנכרון הסתיים ולפתוח מחדש את הרשימה כדי לבדוק מה נשאר.</p>}
      <button className="link-btn" type="button" disabled={busy} onClick={()=>dialog.current?.close()}>סגירה</button>
      </div>
    </dialog>
  </>;
}
