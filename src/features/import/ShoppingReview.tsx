import { useRef, useState } from 'react';
import { ScreenHeader } from '../../components/ScreenHeader';
import { shoppingKey, type shoppingPreview } from '../../domain/import/shopping';
import { buildShoppingItem, validateItemName } from '../../domain/tasks';
import { inSpace } from '../../domain/spaces';
import { newId } from '../../services/ids';
import { addShoppingItems } from '../../services/listService';
import { useLists } from '../lists/ListsContext';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSyncNotice } from '../sync/SyncNotice';

export function ShoppingReview({ preview, title, reset, financial }: {
  preview: NonNullable<ReturnType<typeof shoppingPreview>>;
  title: string;
  reset: () => void;
  financial: () => void;
}) {
  const { user } = useReadyAuth();
  const space = useSpace();
  const { items, loading, error } = useLists();
  const { reportFailure } = useSyncNotice();
  const [excluded, setExcluded] = useState(new Set<string>());
  const [saved, setSaved] = useState(0);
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
      setSaved(0);
      reportFailure('לא הצלחנו לסנכרן את רשימת הקניות. יש לנסות שוב.');
    });
    setSaved(selected.length);
  }

  return <div className="app-shell">
    <ScreenHeader title={title} />
    <main className="content">
      <div className="card stack">
        <h2>ייבוא רשימת קניות</h2>
        {saved ? <p role="status">פריטים שנשלחו לשמירה ברשימת הקניות: {saved}. הסנכרון יושלם כשיהיה חיבור.</p> : <>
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
          <button className="btn btn-primary" disabled={blocked} onClick={save}>הוספה לרשימת הקניות ({selected.length})</button>
          <button className="link-btn" onClick={financial}>מעבר לבדיקת הקובץ כתנועות כספיות</button>
        </>}
        <button className="btn btn-secondary" onClick={reset}>בחירת קובץ אחר</button>
      </div>
    </main>
  </div>;
}
