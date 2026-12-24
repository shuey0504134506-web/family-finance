import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Amount } from '../../components/Amount';
import { currencyOf, getCurrency } from '../../domain/currency';
import { conversionNote } from '../../domain/fx';
import { PencilIcon, TrashIcon } from '../../components/icons';
import { parseSpaceKey } from '../../domain/spaces';
import { paymentLabelOf } from '../../domain/payment';
import type { TransactionRecord } from '../../domain/types';
import { trackSyncConfirmation } from '../../domain/syncConfirmation';
import { useCheques } from '../../hooks/useCheques';
import { deleteTransaction } from '../../services/transactionService';
import { useReadyAuth } from '../auth/AuthContext';
import { useSettings } from '../settings/SettingsContext';
import { useSyncNotice } from '../sync/SyncNotice';

/** "2026-10-07" -> "07/10/2026" */
function fullDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

const SYNCED_FLASH_MS = 4000;
const HIGHLIGHT_MS = 3500;

/**
 * רשימת פעולות החודש. כל פעולה מציגה את מצב השמירה שלה בכנות:
 * "נשמר במכשיר – ממתין לסנכרון" כל עוד השרת לא אישר,
 * ו"נשמר וסונכרן" לכמה שניות מרגע שהשרת אישר.
 */
export function TransactionList({
  spaceKey,
  items,
  highlightId,
}: {
  spaceKey: string;
  items: readonly TransactionRecord[];
  /** פעולה להבלטה לכמה רגעים (למשל אחרי מעבר מהחיפוש) */
  highlightId?: string;
}) {
  const navigate = useNavigate();
  const { user } = useReadyAuth();
  const settings = useSettings();
  const checks = useCheques(user.uid);
  const pending = new Map(checks?.rows.filter(c=>c.kind==='postedCheque'&&c.scope===parseSpaceKey(spaceKey)?.scope).map(c=>[c.transaction.id,c.transaction.date]));
  const { reportFailure } = useSyncNotice();
  const scope = parseSpaceKey(spaceKey)?.scope ?? 'household';
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [justSynced, setJustSynced] = useState<ReadonlySet<string>>(new Set());
  const previousPending = useRef<Map<string, number>>(new Map());
  const [flashId, setFlashId] = useState<string | null>(null);
  const highlightPresent = items.some(i => i.id === highlightId);

  // הבלטה חד-פעמית: גלילה לפעולה, וצביעה שנעלמת אחרי כמה שניות.
  useEffect(() => {
    if (!highlightId || !highlightPresent) { setFlashId(null); return; }
    setFlashId(highlightId);
    document.getElementById(`tx-${highlightId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const timer = window.setTimeout(() => setFlashId(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlightId, highlightPresent]);

  useEffect(() => {
    const { waiting, confirmed: completed } = trackSyncConfirmation(previousPending.current, items);
    previousPending.current = waiting;
    if (completed.length === 0) return;

    setJustSynced((current) => new Set([...current, ...completed]));
  }, [items]);

  useEffect(() => {
    if (justSynced.size === 0) return;
    const timer = window.setTimeout(() => setJustSynced(new Set()), SYNCED_FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [justSynced]);

  if (items.length === 0) {
    return (
      <div className="card notice-card" role="status">
        אין עדיין פעולות בחודש הזה.
      </div>
    );
  }

  const onDelete = (id: string) => {
    setConfirmingId(null);
    deleteTransaction(user.uid, scope, id, items.some(t=>t.id===id&&t.paymentMethod==='check')).catch(() =>
      reportFailure('לא הצלחנו לסנכרן את המחיקה. הפעולה עשויה להופיע שוב.'),
    );
  };

  return (
    <ul className="tx-list" aria-label="פעולות החודש">
      {items.map((item) => {
        const isIncome = item.type === 'income';
        const title = item.counterparty || item.categoryName;
        const edit = () => navigate(`/${spaceKey}/edit/${item.id}`);
        return (
          <li key={item.id} id={`tx-${item.id}`} className={`txc${flashId === item.id ? ' is-highlight' : ''}`}>
            <div className="txc-top">
              <button type="button" className="txc-head" onClick={edit} aria-label={`${title}, לעריכה`}>
                <span className="txc-title">{title}</span>
                <span className="txc-date">{fullDate(item.date)}</span>
              </button>
              <span className="txc-actions">
                <button type="button" className="txc-icon" onClick={edit} aria-label={`עריכה: ${title}`}>
                  <PencilIcon />
                </button>
                <button
                  type="button"
                  className="txc-icon"
                  onClick={() => setConfirmingId(item.id)}
                  aria-label={`מחיקה: ${title}`}
                >
                  <TrashIcon />
                </button>
              </span>
            </div>
            <div className="txc-mid">
              <span className="txc-chips">
                <span className="txc-chip">{item.categoryName}</span>
                <span className="txc-chip">{paymentLabelOf(item)}</span>
                {item.isTithePayment ? <span className="txc-chip">מעשר</span> : null}
              </span>
              <Amount agorot={item.amountAgorot} currency={currencyOf(item)} className={isIncome ? 'tone-income' : 'tone-expense'} />
            </div>
            {pending.has(item.id)&&<button className="link-btn" onClick={()=>navigate('/'+spaceKey+'/future?checks=1')}>ממתין לפירעון · {fullDate(pending.get(item.id)!)}</button>}
            {item.mainAgorot !== undefined ? (
              <div className="txc-note txc-converted">
                {conversionNote(item, isIncome, settings.currencyChangedAt)}{' '}
                <Amount agorot={item.mainAgorot} />
              </div>
            ) : currencyOf(item) !== getCurrency() ? (
              <div className="txc-note txc-converted">שער ההמרה ליום הזה עדיין לא נטען</div>
            ) : null}
            {item.note ? <div className="txc-note">{item.note}</div> : null}
            {item.pendingSync ? (
              <div className="tx-sync tx-sync-pending">נשמר במכשיר – ממתין לסנכרון</div>
            ) : justSynced.has(item.id) ? (
              <div className="tx-sync tx-sync-done">נשמר וסונכרן</div>
            ) : null}
            {confirmingId === item.id && (
              <div className="txc-confirm" role="alertdialog" aria-label="אישור מחיקה">
                <span>למחוק את הפעולה? אי אפשר לשחזר.</span>
                <span className="txc-confirm-actions">
                  <button type="button" className="btn btn-danger" onClick={() => onDelete(item.id)}>
                    כן, למחוק
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setConfirmingId(null)}>
                    ביטול
                  </button>
                </span>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
