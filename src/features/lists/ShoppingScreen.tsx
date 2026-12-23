import { ShoppingImport } from '../import/ShoppingReview';
import { useState, type FormEvent } from 'react';
import { Field } from '../../components/Field';
import { RestoreIcon, TrashIcon } from '../../components/icons';
import { ScreenHeader } from '../../components/ScreenHeader';
import { buildShoppingItem, sortItems, validateItemName, type ShoppingItem } from '../../domain/tasks';
import { inSpace, type Space } from '../../domain/spaces';
import { deleteBoughtItems, deleteShoppingItem, saveShoppingItem } from '../../services/listService';
import { newId } from '../../services/ids';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpaces } from '../spaces/SpacesContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSyncNotice } from '../sync/SyncNotice';
import { useLists } from './ListsContext';


/** רשימת קניות לעסק או למשק בית. "נקנה" מסמן ומעביר לתחתית הרשימה. */
export function ShoppingScreen() {
  const { user } = useReadyAuth();
  const space = useSpace();
  return <ShoppingBody space={space} uid={user.uid} />;
}

function ShoppingBody({ space, uid }: { space: Space; uid: string }) {
  const { nameOf } = useSpaces();
  const { items, loading, error } = useLists();
  const { reportFailure } = useSyncNotice();
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const mine = sortItems(items.filter((i) => inSpace(i, space)));
  const toBuy = mine.filter((i) => !i.bought);
  const bought = mine.filter((i) => i.bought);

  const persist = (item: ShoppingItem) =>
    saveShoppingItem(uid, item).catch(() => reportFailure('לא הצלחנו לסנכרן את רשימת הקניות. יש לנסות שוב.'));

  const onAdd = (event: FormEvent) => {
    event.preventDefault();
    const problem = validateItemName(name);
    setNameError(problem ?? '');
    if (problem) return;
    void persist(buildShoppingItem(name, { id: newId(), scope: space.scope, businessId: space.businessId, now: Date.now() }));
    setName('');
  };

  const toggle = (item: ShoppingItem) => void persist({ ...item, bought: !item.bought, updatedAt: Date.now() });

  return (
    <div className="app-shell">
      <ScreenHeader rows={mine.map(i=>[i.name,i.bought?'✓':'○'])} title={`רשימת קניות · ${nameOf(space)}`} />
      <main className="content lists-page" aria-busy={loading}>


        <form className="card settings-form" onSubmit={onAdd} noValidate>
          <Field label="פריט חדש" value={name} onChange={(e) => setName(e.target.value)} error={nameError || undefined} autoComplete="off" />
          <button type="submit" className="btn btn-primary">
            הוספה לרשימה
          </button>
        </form>
        <div className="card stack">
          <ShoppingImport key={uid + space.key} />
        </div>

        {error ? (
          <div className="card error-card" role="alert">
            לא הצלחנו לטעון את הרשימה. יש לבדוק את החיבור ולנסות שוב.
          </div>
        ) : loading ? (
          <div className="card notice-card" role="status">טוען…</div>
        ) : toBuy.length === 0 ? (
          <div className="card notice-card" role="status">אין פריטים לקנות.</div>
        ) : (
          <ul className="task-list" aria-label="לקנות">
            {toBuy.map((item) => (
              <li id={`shopping-${item.id}`} key={item.id} className="task-row">
                <span className="task-main task-title">{item.name}</span>
                <button type="button" className="txc-icon" onClick={() => toggle(item)} aria-label="נקנה">✓
                </button>
              </li>
            ))}
          </ul>
        )}

        {bought.length > 0 && (
          <>
            <h2 className="section-title">נקנו ({bought.length})</h2>
            <ul className="task-list" aria-label="נקנו">
              {bought.map((item) => (
                <li id={`shopping-${item.id}`} key={item.id} className="task-row is-done">
                  <span className="task-main task-title">{item.name}</span>
                  <button type="button" className="txc-icon" onClick={() => toggle(item)} aria-label="החזרה"><RestoreIcon />
                  </button>
                  <button
                    type="button"
                    className="txc-icon"
                    aria-label={`מחיקת ${item.name}`}
                    onClick={() => deleteShoppingItem(uid, item.id).catch(() => reportFailure('לא הצלחנו לסנכרן את המחיקה.'))}
                  >
                    <TrashIcon />
                  </button>
                </li>
              ))}
            </ul>
            {confirmClear ? (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  deleteBoughtItems(uid, bought.map((i) => i.id)).catch(() => reportFailure('לא הצלחנו לסנכרן את הניקוי.'));
                  setConfirmClear(false);
                }}
              >
                לחיצה נוספת: מחיקת כל הפריטים שנקנו
              </button>
            ) : (
              <button type="button" className="btn btn-danger-outline" onClick={() => setConfirmClear(true)}>
                ניקוי הפריטים שנקנו
              </button>
            )}
          </>
        )}
      </main>
    </div>
  );
}
