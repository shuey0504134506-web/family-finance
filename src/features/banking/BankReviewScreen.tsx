import { tr } from '../../i18n/translate';
import { useState, useRef } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Amount } from '../../components/Amount';
import { CURRENCY_CODES, isCurrencyCode } from '../../domain/currency';
import { formatDisplayDate } from '../../domain/dates';
import { parseShekelsToAgorot } from '../../domain/money';
import { choicesFor, choiceKey, choiceText, parseChoiceKey } from '../../domain/payment';
import { inSpace } from '../../domain/spaces';
import { approveBankSelection, canApproveBankRow, editBankRow, requiresReconciliation, type BankReviewRow } from '../../domain/bankReview';
import type { TransactionDraft } from '../../domain/transactionInput';
import { useReadyAuth } from '../auth/AuthContext';
import { useCategories } from '../../hooks/useCategories';
import { useCustomMethods } from '../../hooks/useCustomMethods';
import { useSpaces } from '../spaces/SpacesContext';
import { useBankReview } from './BankReviewContext';

export function BankReviewScreen() {
  const { enabled } = useBankReview();
  return enabled ? <BankReviewContent /> : <Navigate to="/notifications" replace />;
}

function BankReviewContent() {
  const { user } = useReadyAuth();
  const { rows, change, error } = useBankReview();
  const { spaces, nameOf, ready } = useSpaces();
  const { categories, loading } = useCategories(user.uid);
  const methods = useCustomMethods(user.uid);
  const navigate = useNavigate();
  const [edited, setEdited] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const waiting = rows.filter(row => row.decision === 'waiting');
  const selected = waiting.filter(row => row.selected);
  const available = (row: BankReviewRow) => {
    const space = spaces.find(s=>s.key===row.spaceKey);
    return space ? categories.filter(c=>c.active && inSpace(c,space)) : [];
  };
  const valid = (row: BankReviewRow) => ready && !loading && canApproveBankRow(row, available(row), spaces.some(s=>s.key===row.spaceKey));
  function update(row: BankReviewRow, patch: Partial<TransactionDraft>, spaceKey?: string) {
    change(current => current.map(r => r.id===row.id ? editBankRow(r,patch,spaceKey ?? r.spaceKey) : r));
  }
  function decide(row: BankReviewRow, decision: 'dismissed' | 'select') {
    change(current=>current.map(r=>r.id!==row.id||r.decision!=='waiting'?r:
      decision==='dismissed'? {...r,decision,selected:false}: {...r,selected:!r.selected}));
  }
  function approve() {
    if (lock.current) return;
    lock.current=true;
    try {
      const success = change(current=>{
        const next=approveBankSelection(current,valid);
        if (!next) throw new Error('Invalid selection');
        return next;
      });
      if (success) { setMessage('הפעולות אושרו בהדגמה בלבד. לא נרשמו הכנסות או הוצאות.'); setEdited(null); }
    } finally { lock.current=false; }
  }
  const later = () => navigate('/notifications', { replace: true });
  return <div className="app-shell">
    <ScreenHeader title="פעולות מהבנק ומחברות האשראי" onBack={later}/>
    <main className="content stack ai-action-entry">
      <p className="muted small">מצב הדגמה בלבד — לא מחובר לבנק ולא משנה את המאזנים.</p>
      {error && <p role="alert" className="field-error">לא ניתן לשמור או לקרוא את טיוטות ההדגמה במכשיר.</p>}
      {message && <p role="status">{message}</p>}
      {!waiting.length && <p className="muted">אין פעולות שממתינות לאישור.</p>}
      <ol className="tx-list ai-action-review" aria-label="פעולות שממתינות לאישור">
        {waiting.map((row,i) => {
          const draft=row.draft;
          const blocked=row.sourceChanged||requiresReconciliation(row.source);
          const amount=parseShekelsToAgorot(draft.amountText);
          const payment=choicesFor(draft.type,methods[draft.type]);
          const category=available(row).find(c=>c.id===draft.categoryId && c.type===draft.type);
          const space=spaces.find(s=>s.key===row.spaceKey);
          const paymentKey=choiceKey({method:draft.paymentMethod,label:draft.paymentLabel});
          return <li key={row.id} className="txc ai-action-review-row">
            <div className="txc-top"><div className="txc-head">
              <strong className="txc-title" dir="auto" translate="no">{draft.counterparty}</strong>
              <span className="txc-date">{formatDisplayDate(draft.date)}</span>
            </div></div>
            <div className="txc-mid">
              <span className="txc-chips">
                <span className="txc-chip">{draft.type==='income'?'הכנסה':'הוצאה'}</span>
                {category&&<span className="txc-chip" translate="no">{category.name}</span>}
                <span className="txc-chip">{choiceText({method:draft.paymentMethod,label:draft.paymentLabel})}</span>
                {space&&<span className="txc-chip" translate="no">{nameOf(space)}</span>}
              </span>
              {amount!==null&&isCurrencyCode(draft.currency)&&<Amount agorot={amount} currency={draft.currency} className={draft.type==='income'?'tone-income':'tone-expense'}/>}
            </div>
            {blocked ? <p className="field-error">התנועה דורשת התאמה לפני רישום כדי למנוע ספירה כפולה.</p> : !valid(row)&&<p className="field-error">יש להשלים את השדות החסרים לפני השמירה.</p>}
            <div className="ai-action-row-controls">
              <label className="check-row"><input type="checkbox" checked={row.selected} disabled={blocked||error} onChange={()=>decide(row,'select')}/> אישור הפעולה</label>
              <button type="button" className="btn btn-secondary" aria-expanded={edited===row.id} aria-label={'עריכת פעולה '+(i+1)} onClick={()=>setEdited(edited===row.id?null:row.id)}>{edited===row.id?'סיום עריכה':'עריכת פעולה'}</button>
              <button type="button" className="btn btn-secondary" disabled={error} onClick={()=>decide(row,'dismissed')}>דחיית פעולה</button>
            </div>
            {edited===row.id&&<fieldset className="stack ai-action-fields" disabled={error}>
              <label>תחום<select className="input" value={row.spaceKey} onChange={e=>update(row,{},e.target.value)}><option value="">בחר תחום</option>{spaces.map(s=><option key={s.key} value={s.key}>{nameOf(s)}</option>)}</select></label>
              <label>סוג פעולה<select className="input" value={draft.type} onChange={e=>update(row,{type:e.target.value as TransactionDraft['type'], paymentMethod:'transfer',paymentLabel:'',isTithePayment:false})}><option value="expense">הוצאה</option><option value="income">הכנסה</option></select></label>
              <label>סכום<input className="input" inputMode="decimal" value={draft.amountText} onChange={e=>update(row,{amountText:e.target.value})}/></label>
              <label>מטבע<select className="input" value={draft.currency} onChange={e=>update(row,{currency:e.target.value as TransactionDraft['currency']})}>{CURRENCY_CODES.map(c=><option key={c}>{c}</option>)}</select></label>
              <label>תאריך<input className="input" type="date" value={draft.date} onChange={e=>update(row,{date:e.target.value})}/></label>
              <label>שם<input className="input" value={draft.counterparty} maxLength={120} onChange={e=>update(row,{counterparty:e.target.value})}/></label>
              <label>קטגוריה<select className="input" value={draft.categoryId} onChange={e=>update(row,{categoryId:e.target.value})}><option value="">בחר קטגוריה</option>{available(row).filter(c=>c.type===draft.type).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>אמצעי תשלום<select className="input" value={paymentKey} onChange={e=>{const p=parseChoiceKey(e.target.value); update(row,{paymentMethod:p.method,paymentLabel:p.label??''});}}>{payment.map(p=><option key={choiceKey(p)} value={choiceKey(p)}>{choiceText(p)}</option>)}</select></label>
              <label>הערה<input className="input" maxLength={1000} value={draft.note} onChange={e=>update(row,{note:e.target.value})}/></label>
              {draft.type==='income'?<label>מעשרות<select className="input" value={draft.titheStatus} onChange={e=>update(row,{titheStatus:e.target.value as TransactionDraft['titheStatus']})}><option value="liable">חייב במעשר</option><option value="exempt">פטור ממעשר</option></select></label>:<label className="check-row"><input type="checkbox" checked={draft.isTithePayment} onChange={e=>update(row,{isTithePayment:e.target.checked})}/> תשלום מעשר</label>}
              <p className="muted small" translate="no">{row.source.description} · {row.source.date} · {(row.source.signedAgorot/100).toFixed(2)} {row.source.currency}</p>
            </fieldset>}
          </li>;
        })}
      </ol>
      <div className="ai-action-footer-content">
        <button className="btn btn-primary" type="button" disabled={error||!selected.length||!selected.every(valid)} onClick={approve}>{tr(`אישור הפעולות שנבחרו (${selected.length})`)}</button>
        <button className="btn btn-secondary" type="button" onClick={later}>אחר כך</button>
      </div>
    </main>
  </div>;
}

export function BankDemoSettings() {
  const { enabled,rows,loadDemo,error } = useBankReview();
  const navigate=useNavigate();
  if (!enabled) return null;
  return <div className="stack">
    <p>מצב הדגמה בלבד — לא מחובר לבנק ולא משנה את המאזנים.</p>
    <button type="button" className="btn btn-primary" onClick={loadDemo} disabled={error}>קבלת תנועות לדוגמה</button>
    {!!rows.filter(r=>r.decision==='waiting').length&&<button type="button" className="btn btn-secondary" onClick={()=>navigate('/notifications')}>התראות והודעות</button>}
    {error&&<p className="field-error" role="alert">לא ניתן לשמור או לקרוא את טיוטות ההדגמה במכשיר.</p>}
  </div>;
}
