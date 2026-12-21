import { useLayoutEffect, useRef, useState } from 'react';
import { validChange, type Kind, type Item } from '../../domain/categoryManagement';

export function Editor({
  kind,
  items,
  all,
  close,
  save,
}: {
  kind: Kind;
  items: Item[];
  all: Item[];
  close: () => void;
  save: (name: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const creating = items.length === 0;
  const merge = items.length === 2;
  const [choice, choose] = useState(merge ? 0 : -1);
  const [draft, set] = useState(items.length === 1 ? items[0].name : '');
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const name = choice < 0 ? draft.trim() : items[choice].name;
  async function submit() {
    if (lock.current) return;
    if (creating && all.some((x) => x.name.trim().toLowerCase() === name.toLowerCase()))
      return fail('כבר קיימת קטגוריה בשם הזה.');
    if (!validChange({ kind, items, name }, all))
      return fail(creating ? 'שם לא תקין.' : 'בדקו שהשם תקין ופנוי ושהקטגוריות עדיין קיימות.');
    lock.current = true;
    wait(true);
    fail('');
    try {
      await save(name);
    } catch (e) {
      fail(
        e instanceof Error && e.message === 'budget-conflict'
          ? 'לא ניתן לחבר תקציבים במטבעות שונים או בסכום גבוה מהמותר.'
          : 'השינוי לא נשמר. בדקו את החיבור ורעננו את הרשימה.',
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="setup-dialog category-editor"
      aria-labelledby="category-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2 id="category-title">
          {creating ? 'קטגוריה חדשה' : merge ? 'בחרו את שם הקטגוריה המאוחדת' : 'שינוי שם'}
        </h2>
        {merge && (
          <div className="choice-rows">
            {[...items, { id: '', name: 'שם חדש' }].map((item, i) => {
              const index = i === 2 ? -1 : i;
              return (
                <label className="check-row" key={item.id}>
                  <input
                    type="radio"
                    name="category"
                    disabled={busy}
                    checked={choice === index}
                    onChange={() => {
                      choose(index);
                      fail('');
                    }}
                  />
                  <bdi>{item.name}</bdi>
                </label>
              );
            })}
          </div>
        )}
        {choice < 0 && (
          <label>
            שם הקטגוריה
            <input
              className="input"
              required
              disabled={busy}
              value={draft}
              maxLength={kind === 'debt' ? 40 : 60}
              onChange={(e) => {
                set(e.target.value);
                fail('');
              }}
            />
          </label>
        )}
        {!creating && (
          <p>
            {merge
              ? 'כל הפעולות בשתי הקטגוריות יעברו לשם הנבחר. ניתן לפרק את האיחוד בהיסטוריית האיחודים.'
              : 'השם החדש יופיע בכל הפעולות הקודמות.'}
          </p>
        )}
        {kind === 'expense' && merge && <p>התקציבים של שתי הקטגוריות יחוברו בכל תקופה.</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="btn btn-primary"
          disabled={busy || !name || (items.length === 1 && name === items[0].name)}
        >
          {busy ? 'שומר…' : creating ? 'הוספה' : merge ? 'אישור האיחוד' : 'שמירה'}
        </button>
        <button type="button" className="link-btn" disabled={busy} onClick={close}>
          ביטול
        </button>
      </form>
    </dialog>
  );
}
