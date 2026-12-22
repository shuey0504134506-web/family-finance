import { suppressLock } from '../../services/lockSuppress';
import { IMPORT_ERROR_TEXT, ImportReadFailure, readImportFile } from '../../services/importService';
import { useRef, useState } from 'react';
import { shoppingKey, shoppingPreview } from '../../domain/import/shopping';
import { buildShoppingItem, validateItemName } from '../../domain/tasks';
import { inSpace } from '../../domain/spaces';
import { newId } from '../../services/ids';
import { addShoppingItems } from '../../services/listService';
import { useLists } from '../lists/ListsContext';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSyncNotice } from '../sync/SyncNotice';

export function ShoppingImport() {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ReturnType<typeof shoppingPreview>>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function read(file?: File) {
    if (!file) return;
    setMessage('');
    setBusy(true);
    try {
      const data = shoppingPreview(await readImportFile(file));
      setPreview(data);
      if (!data) setMessage('לא זוהתה רשימת קניות. הוסיפו כותרת ״מוצר״ לעמודת המוצרים.');
    } catch (e) {
      setMessage(e instanceof ImportReadFailure ? IMPORT_ERROR_TEXT[e.code] : IMPORT_ERROR_TEXT.unreadable);
    } finally {
      setBusy(false);
    }
  }
  if (preview) return <ShoppingReview preview={preview} reset={() => setPreview(null)} />;
  return <>
    <input ref={input} type="file" hidden accept=".xlsx,.xls,.csv,.txt,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={e => { void read(e.target.files?.[0]); e.target.value = ''; }} />
    <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { suppressLock(); input.current?.click(); }}>
      {busy ? 'קורא…' : 'ייבוא רשימת קניות'}
    </button>
    <small className="muted">בחרו קובץ Excel או CSV עם עמודת ״מוצר״, או רשימה פשוטה עם מוצר בכל שורה. אפשר להוסיף ״כמות״, ״יחידה״ ו״יש לי״. פריטים שסומנו ״כן״ יידלגו.</small>
    {message && <p role="alert">{message}</p>}
  </>;
}

function ShoppingReview({ preview, reset }: {
  preview: NonNullable<ReturnType<typeof shoppingPreview>>;
  reset: () => void;
}) {
  const { user } = useReadyAuth();
  const space = useSpace();
  const { items, loading, error } = useLists();
  const { reportFailure } = useSyncNotice();
  const [excluded, setExcluded] = useState(new Set<string>());
  const lock = useRef(false);
  const existing = new Set(items.filter(i => !i.bought && inSpace(i, space)).map(i => shoppingKey(i.name)));
  const reason = (line: string) => validateItemName(line) || (existing.has(shoppingKey(line)) ? 'כבר ברשימה' : '');
  const selected = preview.lines.filter(line => !reason(line) && !excluded.has(line));
  const blocked = loading || error || !selected.length || selected.length > 450;
  function save() {
    if (blocked || lock.current) return;
    lock.current = true;
    const now = Date.now();
    void addShoppingItems(user.uid, selected.map(name => buildShoppingItem(name, {
      id: newId(), scope: space.scope, businessId: space.businessId, now,
    }))).catch(() => {
      lock.current = false;
      reportFailure('לא הצלחנו לסנכרן את רשימת הקניות. יש לנסות שוב.');
    });
    reset();
  }

  return <div className="stack">
  <p>רק הפריטים המסומנים יתווספו לרשימה. לא יירשמו הוצאות.</p>
  {preview.skipped > 0 && <p>שורות שדולגו (כולל כפילויות ופריטים שיש בבית): {preview.skipped}</p>}
  {preview.ignored > 0 && <p>גיליונות שלא זוהו כרשימת קניות: {preview.ignored}</p>}
  {error ? <p role="alert">לא ניתן לבדוק כפילויות כרגע.</p> : loading ? <p>בודק כפילויות…</p> :
    preview.lines.map(line => {
      const problem = reason(line);
      return <label key={line} style={{overflowWrap:'anywhere'}}>
        <input type="checkbox" disabled={!!problem} checked={!problem && !excluded.has(line)}
          onChange={e => {
            const next = new Set(excluded);
            if (e.target.checked) next.delete(line);
            else next.add(line);
            setExcluded(next);
          }} /> {line} {problem && <small>({problem})</small>}
      </label>;
    })}
  {!preview.lines.length && <p>אין פריטים לייבוא.</p>}
  {selected.length > 450 && <p>אפשר לבחור עד 450 פריטים בכל ייבוא.</p>}
  <button type="button" className="btn btn-primary" disabled={blocked} onClick={save}>הוספה לרשימת הקניות ({selected.length})</button>
    <button type="button" className="link-btn" onClick={reset}>ביטול</button>
  </div>;
}
