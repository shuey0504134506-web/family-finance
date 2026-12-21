import { useState } from 'react';
import { choiceKey, choiceText, type PaymentChoice } from '../domain/payment';
import type { usePaymentOptions } from '../hooks/useCustomMethods';
import { CategoryChip } from './CategoryChip';
import { CategoryDialog } from './CategoryDialog';
import { Icon } from './Icon';

export function PaymentOptions({ catalog, selected, select, labelId, historical }: {
  catalog: ReturnType<typeof usePaymentOptions>;
  selected: PaymentChoice;
  select: (choice: PaymentChoice) => void;
  labelId: string;
  historical: boolean;
}) {
  const [managing, manage] = useState<PaymentChoice | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  function close() {
    setAdding(false);
    setName('');
    setError('');
  }
  function add(value: string) {
    const problem = catalog.add(value, select);
    if (problem) setError(problem);
    else close();
  }
  return <>
    <div className="chip-group" role="radiogroup" aria-labelledby={labelId}>
      {catalog.options.map(choice => (
        <CategoryChip key={choiceKey(choice)} label={choiceText(choice)}
          selected={choiceKey(choice) === choiceKey(selected)}
          onSelect={() => select(choice)} onManage={() => manage(choice)}
          manageLabel={'מחיקת אמצעי התשלום ' + choiceText(choice)} />
      ))}
    </div>
    {!catalog.has(choiceKey(selected)) && <div className="field-hint">
      {historical ? <>האמצעי השמור בפעולה זו - {choiceText(selected)}</> : 'יש לבחור או להוסיף אמצעי תשלום.'}
    </div>}
    {managing && <CategoryDialog title="ניהול אמצעי תשלום" name={choiceText(managing)}
      onClose={() => manage(null)}
      deleteText={managing.method === 'other'
        ? 'למחוק את האמצעי מהרשימה? פעולות וחובות שכבר נרשמו איתו נשארים עם שמו.'
        : 'להסיר את האמצעי מהרשימה במכשיר הזה? פעולות וחובות קיימים יישמרו. אפשר להחזיר אותו דרך אמצעי חדש.'}
      onDelete={() => { catalog.remove(managing); }} />}
    {adding ? <div className="inline-add">
      {catalog.hidden.length > 0 && <div className="chip-group" role="group" aria-label="החזרת אמצעי תשלום">
        {catalog.hidden.map(method => <button type="button" className="chip-option" key={method}
          onClick={() => add(choiceText({ method }))}>+ {choiceText({ method })}</button>)}
      </div>}
      <input className={error ? 'input input-error' : 'input'} autoFocus aria-label="שם האמצעי החדש"
        value={name} onChange={e => setName(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(name); } }} />
      {error && <div className="field-error">{error}</div>}
      <div className="inline-add-actions">
        <button type="button" className="btn btn-primary" onClick={() => add(name)}>הוספה</button>
        <button type="button" className="btn btn-secondary" onClick={close}>ביטול</button>
      </div>
    </div> : <button type="button" className="link-btn" onClick={() => setAdding(true)}>
      <Icon name="plus" /> אמצעי חדש
    </button>}
  </>;
}
