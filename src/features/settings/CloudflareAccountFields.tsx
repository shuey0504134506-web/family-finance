import type { Selection } from './cloudflareSelection';

type Props = {
  selection: Selection;
  disabled: boolean;
  onChange: (next: Selection) => void;
  onClear: () => void;
};

export function CloudflareAccountFields({ selection, disabled, onChange, onClear }: Props) {
  const { id, choices, manual, error } = selection;
  const pick = (value: string) => onChange({ ...selection, id: value, error: '' });
  return <>
    {error && <p role="alert">{error}</p>}
    {!!choices.length && !manual && <label>חשבון Cloudflare
      <select className="input" value={id} disabled={disabled} onChange={(event) => pick(event.target.value)}>
        <option value="">בחירת חשבון</option>
        {choices.map((account) => <option key={account.id} value={account.id} translate="no">
          {account.name} · {account.id.slice(-6)}
        </option>)}
      </select>
    </label>}
    <button type="button" className="link-btn" disabled={disabled} aria-expanded={manual}
      onClick={() => onChange({ ...selection, id: '', manual: !manual, error: '' })}>
      {manual ? 'חזרה לזיהוי אוטומטי' : 'הזנת מזהה חשבון ידנית'}
    </button>
    {manual && <label>מזהה חשבון Cloudflare (Account ID)
      <input className="input" type="text" dir="ltr" autoComplete="off" spellCheck={false}
        value={id} disabled={disabled} onChange={(event) => pick(event.target.value)} />
      <small>במסך הבית של Cloudflare פתחו את התפריט ליד החשבון ובחרו Copy account ID. כך אפשר להשתמש במפתח Workers AI קיים בלי להוסיף הרשאת קריאת חשבון.</small>
    </label>}
    <button type="button" className="link-btn" disabled={disabled} onClick={onClear}>ניקוי השדה והמשך בלי שינוי ב־Cloudflare</button>
  </>;
}
