import { useCategoryAutoScroll } from './useCategoryAutoScroll';
import { PencilIcon, TrashIcon } from '../../components/icons';
import { updateCategory } from '../../services/categoryService';
import { setDebtHidden } from '../../services/debtCategoriesService';
import type { Space } from '../../domain/spaces';
import { useRef, useState, type PointerEvent } from 'react';
import { ScreenHeader } from '../../components/ScreenHeader';
import { debtCategories } from '../../domain/debt';
import { inSpace } from '../../domain/spaces';
import { type Kind, type Item } from '../../domain/categoryManagement';
import { useCategories } from '../../hooks/useCategories';
import { useDebts } from '../../hooks/useDebts';
import { useHiddenDebtCategories } from '../../hooks/useHiddenDebtCategories';
import { applyCategoryChange, mergeHistory, splitMerge, type Merge } from '../../services/categoryManagement';
import { isLocalAccount } from '../../services/localAccount';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSpaces } from '../spaces/SpacesContext';
import './categories.css';
import { Editor } from './CategoryEditor';

const tabs = [
  ['expense', 'הוצאות'],
  ['income', 'הכנסות'],
  ['debt', 'חובות'],
] as const;

export function CategoryScreen() {
  const { user } = useReadyAuth();
  const space = useSpace();
  const { nameOf } = useSpaces();
  return (
    <div className={'app-shell scope-' + space.scope}>
      <ScreenHeader title={`ניהול קטגוריות · ${nameOf(space)}`} />
      <main className="content">
        <Manager space={space} key={user.uid + ':' + space.key} />
      </main>
    </div>
  );
}

export function SetupCategories() {
  const { spaces, nameOf } = useSpaces();
  const [key, select] = useState('');
  const space = spaces.find((s) => s.key === key) ?? spaces[0];
  if (!space) return null;
  return (
    <div className="stack">
      <p className="setup-tip">
        אפשר להמשיך עם כל קטגוריות המערכת או להתאים את הרשימה. בחרו אילו קטגוריות להציג, שנו שמות והוסיפו משלכם.
        השינויים נשמרים מיד וניתנים לשינוי בכל עת בניהול קטגוריות.
      </p>
      {spaces.length > 1 && (
        <div className="segmented">
          {spaces.map((s) => (
            <button key={s.key} aria-pressed={space.key === s.key} onClick={() => select(s.key)}>
              {nameOf(s)}
            </button>
          ))}
        </div>
      )}
      <Manager space={space} key={space.key} setup />
    </div>
  );
}

function Manager({ space, setup = false }: { space: Space; setup?: boolean }) {
  const { user } = useReadyAuth();
  const [kind, select] = useState<Kind>('expense');
  const [first, pick] = useState<Item>();
  const [edit, open] = useState<Item[]>();
  const [over, highlight] = useState('');
  const [status, report] = useState('');
  const [history, show] = useState<Merge[]>();
  const [busy, wait] = useState(false);
  const [ghost, lift] = useState<{ item: Item; x: number; y: number; width: number; dx: number; dy: number }>();
  async function historyAction(id?: string) {
    if (busy || (id && !window.confirm('לפרק את האיחוד? פעולות שנוספו אחריו יישארו בקטגוריה הראשית.'))) return;
    wait(true);
    report('');
    try {
      if (id) await splitMerge(user.uid, isLocalAccount(user), space, id);
      show(await mergeHistory(user.uid, isLocalAccount(user), space));
    } catch {
      report(
        'בדקו את החיבור. אם הקטגוריות או התקציבים השתנו, יש לפתור את ההתנגשות או לפרק קודם את האיחוד המאוחר.',
      );
    } finally {
      wait(false);
    }
  }
  const drag = useRef<Item>();
  const { point, listRef } = useCategoryAutoScroll(!!ghost, drag, highlight);
  const cats = useCategories(user.uid, space);
  const debts = useDebts(user.uid);
  const prefs = useHiddenDebtCategories(user.uid, space.key);
  const all: Item[] =
    kind === 'debt'
      ? debtCategories(
          [...debts.debts.filter((d) => inSpace(d, space)), ...prefs.added.map((category) => ({ category }))],
          [],
        ).map((name) => ({ id: name, name }))
      : cats.categories.filter((c) => inSpace(c, space) && c.type === kind);
  const hidden = kind === 'debt' ? prefs.hidden : cats.categories.filter((c) => !c.active).map((c) => c.id);
  const items = all.filter((item) => !hidden.includes(item.id));
  const removed = all.filter((item) => hidden.includes(item.id));
  async function toggle(item: Item, hide: boolean) {
    if (busy) return;
    if (
      hide &&
      !setup &&
      !window.confirm('למחוק את הקטגוריה מהרשימה? הפעולות הקיימות יישמרו וניתן לשחזר את הקטגוריה.')
    )
      return;
    reset();
    wait(true);
    try {
      if (kind === 'debt') await setDebtHidden(user.uid, space.key, item.name, hide);
      else
        await updateCategory(
          user.uid,
          cats.categories.find((c) => c.id === item.id)!,
          { active: !hide },
        );
    } catch {
      report('השינוי לא נשמר. בדקו את החיבור ורעננו את הרשימה.');
    } finally {
      wait(false);
    }
  }
  const loading = kind === 'debt' ? debts.loading || prefs.loading : cats.loading;
  const failed = kind === 'debt' && (debts.error || prefs.error);
  function reset() {
    lift(undefined);
    drag.current = undefined;
    highlight('');
    pick(undefined);
    report('');
  }
  function pair(target?: Item) {
    const source = drag.current ?? first;
    reset();
    if (target && source && target.id !== source.id) open([source, target]);
  }
  function hit(e: PointerEvent) {
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-category]')
      ?.dataset.category;
    return id === undefined ? undefined : items[Number(id)];
  }
  return (
    <div className="stack category-manager">
      <div className="segmented category-tabs">
        {tabs.map(([value, title]) => (
          <button
            type="button"
            key={value}
            aria-pressed={kind === value}
            onClick={() => {
              reset();
              select(value);
            }}
          >
            {title}
          </button>
        ))}
      </div>
      {!first && (
        <button
          type="button"
          className="btn btn-primary"
          disabled={loading || failed}
          onClick={() => {
            reset();
            open([]);
          }}
        >
          הוספת קטגוריה
        </button>
      )}
      {!setup && (
        <div className="setup-tip">
          <p>
            <strong>שינוי שם</strong> מעדכן את כל הפעולות בקטגוריה, גם משנים קודמות.
          </p>
          <p>
            <strong>לאיחוד</strong> גררו את הידית של קטגוריה אל קטגוריה אחרת, או לחצו על סמל החצים המתאחדים בשתי
            השורות. בחרו שם ואשרו.
          </p>
        </div>
      )}
      {first && (
        <div className="category-choice" role="status">
          <span>
            בחרו קטגוריה לאיחוד עם <bdi>{first.name}</bdi>
          </span>
          <button className="link-btn" onClick={reset}>
            ביטול
          </button>
        </div>
      )}
      {status && <p role="status">{status}</p>}
      {failed ? (
        <p role="alert">טעינת הקטגוריות נכשלה.</p>
      ) : loading ? (
        <p>טוען…</p>
      ) : !items.length ? (
        <p>אין קטגוריות להצגה.</p>
      ) : (
        <ul ref={listRef} className="category-list">
          {items.map((item, index) => (
            <li
              key={item.id}
              data-category={index}
              data-id={item.id}
              className={over === item.id || first?.id === item.id ? 'picked' : ''}
              style={{ opacity: ghost?.item.id === item.id ? 0.35 : 1 }}
            >
              {setup ? (
                <input
                  type="checkbox"
                  aria-label={item.name}
                  checked
                  disabled={busy}
                  onChange={() => void toggle(item, true)}
                />
              ) : (
                <span
                  className="category-grip"
                  aria-hidden="true"
                  onPointerDown={(e) => {
                    if (!e.isPrimary || e.button !== 0) return;
                    e.preventDefault();
                    reset();
                    point.current = { clientX: e.clientX, clientY: e.clientY };
                    drag.current = item;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const { x, y, width } = e.currentTarget.parentElement!.getBoundingClientRect();
                    lift({ item, x, y, width, dx: e.clientX - x, dy: e.clientY - y });
                  }}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !drag.current) return;
                    const { clientX: x, clientY: y } = e;
                    lift((g) => g && { ...g, x: x - g.dx, y: y - g.dy });
                    point.current = { clientX: x, clientY: y };
                    highlight(hit(e)?.id ?? '');
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId) && drag.current) pair(hit(e));
                  }}
                  onLostPointerCapture={() => {
                    if (drag.current) reset();
                  }}
                  onPointerCancel={reset}
                >
                  ⠿
                </span>
              )}
              <strong dir="auto">{item.name}</strong>
              <div>
                {!first && (
                  <button
                    className="txc-icon"
                    title="שינוי שם"
                    aria-label={`שינוי שם: ${item.name}`}
                    onClick={() => {
                      reset();
                      open([item]);
                    }}
                  >
                    <PencilIcon />
                  </button>
                )}
                {!setup && !first && (
                  <button
                    type="button"
                    className="txc-icon"
                    disabled={busy}
                    aria-label={`מחיקה: ${item.name}`}
                    onClick={() => void toggle(item, true)}
                  >
                    <TrashIcon />
                  </button>
                )}
                {!setup && items.length > 1 && (
                  <button
                    className="txc-icon"
                    title="איחוד"
                    aria-label={`${first?.id === item.id ? 'ביטול' : 'איחוד'}: ${item.name}`}
                    aria-pressed={first?.id === item.id}
                    onClick={() => {
                      if (first) pair(item);
                      else {
                        report('');
                        pick(item);
                      }
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      fill="none"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path
                        d={
                          first?.id === item.id
                            ? 'M6 6l12 12M18 6L6 18'
                            : 'M5 21v-3c0-5 7-4 7-10V3m7 18v-3c0-5-7-4-7-10M7 8l5-5 5 5'
                        }
                      />
                    </svg>
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {removed.length > 0 && (
        <details open={setup || undefined}>
          <summary>קטגוריות שהוסרו</summary>
          <div className="category-bubbles">
            {removed.map((item) => (
              <button
                className="chip-option"
                key={item.id}
                type="button"
                disabled={busy}
                onClick={() => void toggle(item, false)}
              >
                + {item.name}
              </button>
            ))}
          </div>
        </details>
      )}
      {ghost && (
        <ul
          aria-hidden="true"
          className="category-list category-ghost"
          style={{ left: ghost.x, top: ghost.y, width: ghost.width }}
        >
          <li>
            <span className="category-grip">⠿</span>
            <strong>{ghost.item.name}</strong>
            <div>שינוי שם איחוד</div>
          </li>
        </ul>
      )}
      {!setup && (
        <button
          type="button"
          className="link-btn"
          disabled={busy}
          aria-expanded={!!history}
          onClick={() => (history ? show(undefined) : void historyAction())}
        >
          היסטוריית איחודים
        </button>
      )}
      {history && (
        <div className="card stack">
          {!history.length && <p>אין איחודים מתועדים במרחב הזה.</p>}
          {history.map((m) => (
            <div className="row-between" key={m.id}>
              <div>
                {m.items.map((x) => x.name).join(' + ')} ← {m.name}
                <br />
                <small>
                  {tabs.find((t) => t[0] === m.kind)?.[1]} · {new Date(m.at).toLocaleDateString('he-IL')}
                </small>
              </div>
              <button type="button" className="link-btn" disabled={busy} onClick={() => void historyAction(m.id)}>
                פירוק איחוד
              </button>
            </div>
          ))}
        </div>
      )}
      {edit && (
        <Editor
          kind={kind}
          items={edit}
          all={all}
          close={() => open(undefined)}
          save={async (name) => {
            await applyCategoryChange(user.uid, isLocalAccount(user), space, { kind, items: edit, name });
            show(undefined);
            open(undefined);
            report(edit.length ? 'השינוי נשמר בכל התקופות.' : 'הקטגוריה נוספה בהצלחה.');
          }}
        />
      )}
    </div>
  );
}
