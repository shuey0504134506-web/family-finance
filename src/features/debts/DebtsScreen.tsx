import {SchedulePicker} from './SchedulePicker';
import {validSchedule,type Instalment} from '../../domain/repayment';
import {addMonths} from '../../domain/dates';
import {PencilIcon,TrashIcon} from '../../components/icons';
import { useMemo, useState, type FormEvent } from 'react';
import { Amount } from '../../components/Amount';
import { Icon } from '../../components/Icon';
import { CategoryChip } from '../../components/CategoryChip';
import { CategoryDialog } from '../../components/CategoryDialog';
import { Field } from '../../components/Field';
import { ScreenHeader } from '../../components/ScreenHeader';
import { CURRENCY_CODES, CURRENCY_SYMBOLS, currencyOf, getCurrency, LEGACY_CURRENCY, type CurrencyCode } from '../../domain/currency';
import {
  balanceAgorot,
  debtTotals,
  GOODS_AGOROT,
  GOODS_CATEGORY,
  isGoodsDebt,
  isSettled,
  MAX_DEBT_CATEGORY,
  paidAgorot,
  validateDebt,
  validatePayment,
  type Debt,
  type DebtDirection,
} from '../../domain/debt';
import { managedDebtCategoryNames } from '../../domain/categoryManagement';
import { formatDisplayDate, todayIso } from '../../domain/dates';
import { parseShekelsToAgorot } from '../../domain/money';
import { choiceKey, choiceText, choicesFor, parseChoiceKey, paymentLabelOf, validateCustomMethod } from '../../domain/payment';
import { DEFAULT_BUSINESS_ID, inSpace } from '../../domain/spaces';
import { useCustomMethods } from '../../hooks/useCustomMethods';
import { useDebts } from '../../hooks/useDebts';
import { useHiddenDebtCategories } from '../../hooks/useHiddenDebtCategories';
import { saveCustomMethods } from '../../services/paymentMethodsService';
import { setDebtHidden } from '../../services/debtCategoriesService';
import { deleteDebt, saveDebt } from '../../services/debtService';
import { newId } from '../../services/ids';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';
import { useSpace } from '../spaces/SpaceRoute';

type Filter = 'open' | 'settled';

/** חובות של המרחב הנוכחי: "אני חייב" ו"חייבים לי". ספר נפרד, לא נספר בהכנסות, בהוצאות או בתקציב. */
export function DebtsScreen() {
  const { user } = useReadyAuth();
  const space = useSpace();
  const { nameOf } = useSpaces();
  const { debts: all, loading, error } = useDebts(user.uid);
  const debts = useMemo(() => all.filter((d) => inSpace(d, space)), [all, space]);
  const [filter, setFilter] = useState<Filter>('open');
  const [editing, setEditing] = useState<Debt | 'new' | null>(null);
  const [failure, setFailure] = useState('');

  const totals = useMemo(() => debtTotals(debts), [debts]);
  const openGoods = useMemo(() => debts.filter((d) => isGoodsDebt(d) && !isSettled(d)), [debts]);
  const goodsOwe = openGoods.filter((d) => d.direction === 'owe').length;
  const goodsOwed = openGoods.length - goodsOwe;
  const visible = debts.filter((d) => (filter === 'open' ? !isSettled(d) : isSettled(d)));

  const persist = (debt: Debt) => {
    setFailure('');
    saveDebt(user.uid, debt).catch(() => setFailure('לא הצלחנו לשמור. יש לנסות שוב.'));
  };
  const remove = (id: string) => {
    setFailure('');
    deleteDebt(user.uid, id).catch(() => setFailure('לא הצלחנו למחוק. יש לנסות שוב.'));
  };

  return (
    <div className={`app-shell scope-${space.scope}`}>
      <ScreenHeader rows={visible.map(d=>[d.name,d.direction==='owe'?'אני חייב':'חייבים לי',isGoodsDebt(d)?d.note:(balanceAgorot(d)/100)+' '+currencyOf(d),d.date])} title={`חובות · ${nameOf(space)}`} />
      <main className="content lists-page" aria-busy={loading}>
        {error && (
          <div className="card error-card" role="alert">
            לא הצלחנו לטעון את החובות. יש לבדוק את החיבור ולנסות שוב.
          </div>
        )}
        {failure && (
          <div className="form-error" role="alert">
            {failure}
          </div>
        )}

        {editing ? (
          <DebtForm
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? null : editing}
            debts={debts}
            onCancel={() => setEditing(null)}
            onSave={(debt) => {
              persist(debt);
              setEditing(null);
            }}
            spaceBusinessId={space.scope === 'business' ? space.businessId : undefined}
            scope={space.scope}
          />
        ) : (
          <>
            <section className="card" aria-label="סיכום חובות">
              <h2 className="card-title">סיכום יתרות פתוחות</h2>
              {totals.length === 0 && openGoods.length === 0 ? (
                <p className="muted">אין חובות פתוחים.</p>
              ) : (
                totals.map((t) => (
                  <dl className="detail-list" key={t.currency}>
                    <div>
                      <dt>אני חייב</dt>
                      <dd>
                        <Amount agorot={t.oweAgorot} currency={t.currency} className={t.oweAgorot > 0 ? 'tone-expense' : undefined} />
                      </dd>
                    </div>
                    <div>
                      <dt>חייבים לי</dt>
                      <dd>
                        <Amount agorot={t.owedAgorot} currency={t.currency} className={t.owedAgorot > 0 ? 'tone-income' : undefined} />
                      </dd>
                    </div>
                    <div>
                      <dt>מאזן</dt>
                      <dd>
                        <Amount agorot={t.owedAgorot - t.oweAgorot} currency={t.currency} />
                      </dd>
                    </div>
                  </dl>
                ))
              )}
              {openGoods.length > 0 && (
                <dl className="detail-list">
                  <div>
                    <dt>מצרכים וחפצים שאני חייב להחזיר</dt>
                    <dd>{goodsOwe}</dd>
                  </div>
                  <div>
                    <dt>מצרכים וחפצים שחייבים לי</dt>
                    <dd>{goodsOwed}</dd>
                  </div>
                </dl>
              )}
            </section>

            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
              הוספת חוב
            </button>


            <div className="setup-tip">כסף שמקבלים בהלוואה מחזירים בהמשך, ולכן הקרן והחזריה אינם הכנסה או הוצאה. בחוב כספי שאני חייב אפשר לצרף לוח סילוקין במקום תאריך יעד. הריבית בלוח נרשמת כהוצאה במועד התשלום עם פתיחת האפליקציה.</div>
            {loading ? (
              <div className="card notice-card" role="status">
                טוען…
              </div>
            ) : visible.length === 0 ? (
              <p className="muted">{filter === 'open' ? 'אין חובות פתוחים.' : 'אין חובות ששולמו או הוחזרו.'}</p>
            ) : (
              <ul className="debt-list">
                {visible.map((d) => (
                  <div id={`debt-${d.id}`} key={d.id}><DebtCard debt={d} onEdit={() => setEditing(d)} onChange={persist} onDelete={() => remove(d.id)} /></div>
                ))}
              </ul>
            )}
            <button type="button" className="link-btn" onClick={()=>setFilter(filter==='open'?'settled':'open')}>{filter==='open'?`הצגת חובות ששולמו או הוחזרו (${debts.filter(isSettled).length})`:'חזרה לחובות פתוחים'}</button>
          </>
        )}
      </main>
    </div>
  );
}

function DebtCard({
  debt,
  onEdit,
  onChange,
  onDelete,
}: {
  debt: Debt;
  onEdit: () => void;
  onChange: (debt: Debt) => void;
  onDelete: () => void;
}) {
  const [paying, setPaying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState('');
  const code = currencyOf(debt);
  const balance = balanceAgorot(debt);
  const plan=validSchedule(debt.schedule,debt.amountAgorot)?debt.schedule:[];
  const posted=new Set(debt.payments.map(p=>p.id));
  const paidInterest=plan.reduce((sum,r)=>sum+(posted.has('plan-'+r.date)?r.interest:0),0);
  const future=balance>0?plan.filter(r=>!posted.has('plan-'+r.date)):[];
  const next=addMonths(todayIso().slice(0,7),1);
  const nextDue=future.filter(r=>r.date.startsWith(next)).reduce((n,r)=>n+r.principal+r.interest,0);
  const total=debt.amountAgorot+paidInterest+future.reduce((n,r)=>n+r.interest,0);
  const tone=debt.direction==='owe'?'tone-expense':'tone-income';

  const addPayment = (e: FormEvent) => {
    e.preventDefault();
    const amount = parseShekelsToAgorot(amountText);
    const problem = validatePayment(debt, amount, date);
    if (problem || amount === null) return setError(problem ?? '');
    onChange({ ...debt, payments: [...debt.payments, { id: newId(), amountAgorot: amount, date }], updatedAt: Date.now() });
    setPaying(false);
    setAmountText('');
    setError('');
  };

  const removePayment = (id: string) =>
    onChange({ ...debt, payments: debt.payments.filter((p) => p.id !== id), updatedAt: Date.now() });

  if (isGoodsDebt(debt)) {
    const returned = isSettled(debt);
    const toggleReturned = () =>
      onChange({
        ...debt,
        payments: returned ? [] : [{ id: newId(), amountAgorot: GOODS_AGOROT, date: todayIso() }],
        updatedAt: Date.now(),
      });
    return (
      <li className="card debt-card">
        <div className="row-between">
          <strong>{debt.name}</strong>
          <span className={`chip ${debt.direction === 'owe' ? 'tone-expense' : 'tone-income'}`}>
            {debt.direction === 'owe' ? 'אני חייב' : 'חייבים לי'}
          </span>
        </div>
        <strong className={tone}>{debt.note}</strong>
        <div className="muted small">
          {GOODS_CATEGORY} · {formatDisplayDate(debt.date)}
          {debt.dueDate ? ` · יעד ${formatDisplayDate(debt.dueDate)}` : ''}
          {returned && debt.payments[0] ? ` · הוחזר ${formatDisplayDate(debt.payments[0].date)}` : ''}
        </div>
        {confirming ? (
          <div className="delete-confirm" role="alert">
            <span>{`למחוק את החוב: ${debt.name} · ${formatDisplayDate(debt.date)}?`}</span>
            <button type="button" className="btn btn-danger" onClick={onDelete}>
              כן, למחוק
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>
              ביטול
            </button>
          </div>
        ) : (
          <div className="form-actions">
            <button type="button" className={returned ? 'btn btn-secondary' : 'btn btn-primary'} onClick={toggleReturned}>
              {returned ? 'ביטול ההחזרה' : 'סימון כהוחזר'}
            </button>
            <button type="button" className="txc-icon" aria-label={`עריכת חוב ${debt.name}`} onClick={onEdit}>
              <PencilIcon />
            </button>
            <button type="button" className="txc-icon" aria-label={`מחיקת חוב: ${debt.name} · ${formatDisplayDate(debt.date)}`} onClick={() => setConfirming(true)}>
              <TrashIcon />
            </button>
          </div>
        )}
      </li>
    );
  }

  return (
    <li className="card debt-card">
      <div className="row-between">
        <strong>{debt.name}</strong>
        <span className={`chip ${debt.direction === 'owe' ? 'tone-expense' : 'tone-income'}`}>
          {debt.direction === 'owe' ? 'אני חייב' : 'חייבים לי'}
        </span>
      </div>
      <div className="muted small">
        {debt.category} · {paymentLabelOf(debt)} · {formatDisplayDate(debt.date)}
        {debt.dueDate ? ` · יעד ${formatDisplayDate(debt.dueDate)}` : ''}
      </div>
      <dl className="detail-list">
        <div>
          <dt>סכום מקורי</dt>
          <dd>
            <Amount agorot={debt.amountAgorot} currency={code} />
          </dd>
        </div>
        <div>
          <dt>שולם</dt>
          <dd>
            <Amount agorot={paidAgorot(debt)} currency={code} />
          </dd>
        </div>
        <div>
          <dt>יתרה</dt>
          <dd className={tone}>
            <Amount agorot={Math.max(0, balance)} currency={code} />
          </dd>
        </div>
      </dl>
      {(plan.length>0||paidAgorot(debt)>0)&&<div className="stack">
        <progress style={{width:'100%',accentColor:'var(--business)'}} aria-label="התקדמות פירעון" max={total} value={paidAgorot(debt)+paidInterest}/>
        <small>שולם <Amount agorot={paidAgorot(debt)+paidInterest} currency={code}/> מתוך <Amount agorot={total} currency={code}/> {plan.length>0?'כולל ריבית':''} · נותר <Amount agorot={total-paidAgorot(debt)-paidInterest} currency={code}/></small>
        {future.length>0&&<small>בחודש הבא צפוי לרדת <Amount agorot={nextDue} currency={code}/></small>}
      </div>}
      {debt.note && <p className="muted small">{debt.note}</p>}

      {debt.payments.length > 0 && (
        <ul className="tithe-months" aria-label="היסטוריית תשלומים">
          {debt.payments.map((p) => (
            <li key={p.id}>
              <span>{formatDisplayDate(p.date)}</span>
              <span>
                <Amount agorot={p.amountAgorot} currency={code} />{' '}
                <button type="button" hidden={!!plan.length} className="link-btn" aria-label={`מחיקת תשלום: ${debt.name} · ${formatDisplayDate(p.date)} · ${p.amountAgorot / 100}`} onClick={() => removePayment(p.id)}>
                  <TrashIcon />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {paying ? (
        <form onSubmit={addPayment} noValidate className="stack">
          <Field label={`סכום התשלום (${CURRENCY_SYMBOLS[code]})`} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          <Field label="תאריך" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary">
              שמירת תשלום
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setPaying(false)}>
              ביטול
            </button>
          </div>
        </form>
      ) : confirming ? (
        <div className="delete-confirm" role="alert">
          <span>{`למחוק את החוב והיסטוריית התשלומים שלו: ${debt.name} · ${formatDisplayDate(debt.date)}?`}</span>
          <button type="button" className="btn btn-danger" onClick={onDelete}>
            כן, למחוק
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>
            ביטול
          </button>
        </div>
      ) : (
        <div className="form-actions">
          {balance>0&&!!plan.length&&<button type="button" className="btn btn-primary" disabled={future.some(r=>r.date<=todayIso())} onClick={()=>{
            if(window.confirm('לרשום פירעון של יתרת הקרן ולהעביר לארכיון? ריבית עתידית ועמלות לא יירשמו.'))onChange({...debt,payments:[...debt.payments,{id:newId(),date:todayIso(),amountAgorot:balance}],updatedAt:Date.now()});
          }}>פירעון מלא</button>}
          {balance > 0 && !plan.length && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setAmountText(String(balance/100));
                setPaying(true);
              }}
            >
              רישום תשלום
            </button>
          )}
          <button type="button" className="txc-icon" aria-label={`עריכת חוב ${debt.name}`} onClick={onEdit}>
            <PencilIcon />
          </button>
          <button type="button" className="txc-icon" aria-label={`מחיקת חוב: ${debt.name} · ${formatDisplayDate(debt.date)}`} onClick={() => setConfirming(true)}>
            <TrashIcon />
          </button>
        </div>
      )}
    </li>
  );
}

function DebtForm({
  initial,
  debts,
  scope,
  spaceBusinessId,
  onSave,
  onCancel,
}: {
  initial: Debt | null;
  debts: readonly Debt[];
  scope: Debt['scope'];
  spaceBusinessId?: string;
  onSave: (debt: Debt) => void;
  onCancel: () => void;
}) {
  const { user } = useReadyAuth();
  const custom = useCustomMethods(user.uid);
  const [id] = useState(() => initial?.id ?? newId());
  const [goods, setGoods] = useState(initial ? isGoodsDebt(initial) : false);
  const [direction, setDirection] = useState<DebtDirection>(initial?.direction ?? 'owe');
  const [name, setName] = useState(initial?.name ?? '');
  const [amountText, setAmountText] = useState(initial && !isGoodsDebt(initial) ? String(initial.amountAgorot / 100) : '');
  const [currency, setCurrency] = useState<CurrencyCode>(initial ? currencyOf(initial) : getCurrency());
  const [category, setCategory] = useState(initial && !isGoodsDebt(initial) ? initial.category : '');
  const [newCategory, setNewCategory] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [extraCategories, setExtraCategories] = useState<string[]>([]);
  const [addingPayment, setAddingPayment] = useState(false);
  const [managingMethod, setManagingMethod] = useState<string | null>(null);
  const [newPayment, setNewPayment] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [payment, setPayment] = useState(
    choiceKey({ method: initial?.paymentMethod ?? 'cash', label: initial?.paymentLabel }),
  );
  const [date, setDate] = useState(initial?.date ?? todayIso());
  const [picker,pick]=useState(false);
  const [schedule,attach]=useState<Instalment[]|undefined>(initial?.schedule);
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [errors, setErrors] = useState<ReturnType<typeof validateDebt>>({});

  const { reportFailure } = useSyncNotice();
  const space = useSpace();
  const spaceKey = space.key;
  const { hidden: hiddenCategories, added } = useHiddenDebtCategories(user.uid, spaceKey);
  const [managing, setManaging] = useState<string | null>(null);
  const categories = useMemo(() => {
    const base = managedDebtCategoryNames(space, debts, { hidden: hiddenCategories, added }, initial?.category);
    return [...base, ...extraCategories.filter((c) => !base.includes(c))];
  }, [space, debts, hiddenCategories, added, initial?.category, extraCategories]);
  const failCategory = () => reportFailure('לא הצלחנו לסנכרן את שינוי הקטגוריות. יש לנסות שוב.');
  const choice = parseChoiceKey(payment);
  const methods = useMemo(() => choicesFor('expense', custom.expense, choice), [custom.expense, choice]);
  const chosenCategory = category;

  const onAddCategory = () => {
    const name = newCategory.trim();
    if (!name) return setCategoryError('יש להזין שם לקטגוריה.');
    if (name.length > MAX_DEBT_CATEGORY) return setCategoryError(`השם ארוך מדי (עד ${MAX_DEBT_CATEGORY} תווים).`);
    // קטגוריה קיימת: בוחרים אותה במקום ליצור כפילות
    if (!categories.includes(name)) setExtraCategories((previous) => [...previous, name]);
    setCategory(name);
    setNewCategory('');
    setCategoryError('');
    setAddingCategory(false);
  };

  const onAddPayment = () => {
    const problem = validateCustomMethod(newPayment, custom.expense, 'expense');
    if (problem) return setPaymentError(problem);
    const name = newPayment.trim();
    saveCustomMethods(user.uid, { ...custom, expense: [...custom.expense, name] }).catch(() =>
      reportFailure('לא הצלחנו לשמור את האמצעי החדש. יש לנסות שוב.'),
    );
    setPayment(choiceKey({ method: 'other', label: name }));
    setNewPayment('');
    setPaymentError('');
    setAddingPayment(false);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amount = goods ? GOODS_AGOROT : parseShekelsToAgorot(amountText);
    const found = validateDebt({
      name,
      amountAgorot: amount,
      category: goods ? GOODS_CATEGORY : chosenCategory,
      date,
      dueDate,
      note,
      paymentLabel: choice.label,
      goods,
    });
    if(schedule&&(goods||direction!=='owe'||!validSchedule(schedule,amount)||initial&&currencyOf(initial)!==currency))
      found.amount='לוח הסילוקין מחייב חוב כספי שאני חייב באותו סכום ומטבע.';
    if(schedule&&goods)found.note='יש להסיר תחילה את לוח הסילוקין.';
    if(!goods&&amount!==null&&initial&&amount<paidAgorot(initial))found.amount='הסכום נמוך ממה ששולם.';
    setErrors(found);
    if (Object.keys(found).length > 0 || amount === null) return;
    if (goods) {
      const now = Date.now();
      onSave({
        id,
        scope,
        ...(spaceBusinessId && scope === 'business' && spaceBusinessId !== DEFAULT_BUSINESS_ID ? { businessId: spaceBusinessId } : {}),
        direction,
        name: name.trim(),
        amountAgorot: GOODS_AGOROT,
        category: GOODS_CATEGORY,
        paymentMethod: 'cash',
        date,
        ...(dueDate ? { dueDate } : {}),
        note: note.trim(),
        // עריכה של חוב שכבר הוחזר משאירה אותו מוחזר
        payments: initial && isGoodsDebt(initial) ? initial.payments : [],
        createdAt: initial?.createdAt ?? now,
        updatedAt: now,
      });
      return;
    }
    // קטגוריה שהוסרה והוזנה שוב בשמה: חוזרת לרשימה
    if (hiddenCategories.includes(chosenCategory)) {
      setDebtHidden(user.uid, spaceKey, chosenCategory, false).catch(failCategory);
    }
    const now = Date.now();
    // שדות חדשים מושמטים כשהם ברירת מחדל, כדי שכללי Firestore ישנים לא ידחו את השמירה.
    const debt: Debt = {
      id,
      scope,
      ...(spaceBusinessId && scope === 'business' && spaceBusinessId !== DEFAULT_BUSINESS_ID ? { businessId: spaceBusinessId } : {}),
      direction,
      name: name.trim(),
      amountAgorot: amount,
      ...(currency !== LEGACY_CURRENCY ? { currency } : {}),
      ...(schedule?{schedule}:{}),
      category: chosenCategory,
      paymentMethod: choice.method,
      ...(choice.method === 'other' && choice.label ? { paymentLabel: choice.label } : {}),
      date,
      ...(dueDate ? { dueDate } : {}),
      note: note.trim(),
      payments: initial?.payments ?? [],
      createdAt: initial?.createdAt ?? now,
      updatedAt: now,
    };
    onSave(debt);
  };

  return (
    <form className="card stack" onSubmit={submit} noValidate>
      <h2 className="card-title">{initial ? 'עריכת חוב' : 'חוב חדש'}</h2>

      <div className="segmented" role="group" aria-label="מה החוב">
        {(
          [
            [false, 'כסף'],
            [true, 'מצרכים / חפצים'],
          ] as const
        ).map(([value, label]) => (
          <button key={label} type="button" className={goods === value ? 'is-active' : ''} aria-pressed={goods === value} onClick={() => setGoods(value)}>
            {label}
          </button>
        ))}
      </div>

      <div className="segmented" role="group" aria-label="סוג החוב">
        {(
          [
            ['owe', 'אני חייב'],
            ['owed', 'חייבים לי'],
          ] as const
        ).map(([value, label]) => (
          <button key={value} type="button" className={direction === value ? 'is-active' : ''} aria-pressed={direction === value} onClick={() => setDirection(value)}>
            {label}
          </button>
        ))}
      </div>

      <Field label={direction === 'owe' ? 'למי אני חייב' : 'מי חייב לי'} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
      {!goods && (
      <>
      <Field label={`סכום (${CURRENCY_SYMBOLS[currency]})`} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} error={errors.amount} />

      <div className="field">
        <span className="field-label" id="debt-currency-label">
          מטבע
        </span>
        <div className="chip-group" role="radiogroup" aria-labelledby="debt-currency-label">
          {CURRENCY_CODES.map((code) => (
            <button key={code} type="button" role="radio" aria-checked={currency === code} className={`chip-option${currency === code ? ' is-active' : ''}`} onClick={() => setCurrency(code)}>
              {CURRENCY_SYMBOLS[code]}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="field-label" id="debt-cat-label">
          קטגוריה
        </span>
        <div className={`chip-group${errors.category ? ' chip-group-error' : ''}`} role="radiogroup" aria-labelledby="debt-cat-label">
          {categories.map((c) => (
            <CategoryChip
              key={c}
              label={c}
              selected={category === c}
              onSelect={() => setCategory(c)}
              onManage={() => setManaging(c)}
            />
          ))}
        </div>
        {managing && (
          <CategoryDialog
            name={managing}
            onClose={() => setManaging(null)}
            deleteLabel="הסרה"
            confirmLabel="כן, להסיר"
            deleteText="להסיר את הקטגוריה מהרשימה? חובות שכבר נרשמו בה נשארים איתה. כדי להחזיר אותה, מוסיפים קטגוריה באותו שם."
            onDelete={() => {
              if (category === managing) setCategory('');
              setDebtHidden(user.uid, spaceKey, managing, true).catch(failCategory);
            }}
          />
        )}
        {errors.category && <div className="field-error">{errors.category}</div>}
        {addingCategory ? (
          <div className="inline-add">
            <input
              className={`input${categoryError ? ' input-error' : ''}`}
              aria-label="שם הקטגוריה החדשה"
              autoFocus
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onAddCategory();
                }
              }}
            />
            {categoryError && <div className="field-error">{categoryError}</div>}
            <div className="inline-add-actions">
              <button type="button" className="btn btn-primary" onClick={onAddCategory}>
                הוספה
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setAddingCategory(false);
                  setCategoryError('');
                }}
              >
                ביטול
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="link-btn" onClick={() => setAddingCategory(true)}>
            <Icon name="plus" /> קטגוריה חדשה
          </button>
        )}
      </div>

      <div className="field">
        <span className="field-label" id="debt-pay-label">
          {direction === 'owe' ? 'צורת קבלת ההלוואה' : 'צורת מתן ההלוואה'}
        </span>
        <div className="chip-group" role="radiogroup" aria-labelledby="debt-pay-label">
          {methods.map((m) => (
            <CategoryChip
              key={choiceKey(m)}
              label={choiceText(m)}
              selected={choiceKey(m) === payment}
              onSelect={() => setPayment(choiceKey(m))}
              onManage={m.method === 'other' && !!m.label && custom.expense.includes(m.label) ? () => setManagingMethod(m.label ?? null) : undefined}
              manageLabel="מחיקת אמצעי התשלום"
            />
          ))}
        </div>
        {managingMethod && (
          <CategoryDialog
            title="ניהול אמצעי תשלום"
            name={managingMethod}
            onClose={() => setManagingMethod(null)}
            deleteText="למחוק את האמצעי מהרשימה? פעולות וחובות שכבר נרשמו איתו נשארים עם שמו."
            onDelete={() => {
              saveCustomMethods(user.uid, { ...custom, expense: custom.expense.filter((x) => x !== managingMethod) }).catch(() =>
                reportFailure('לא הצלחנו לשמור את השינוי. יש לנסות שוב.'),
              );
              if (parseChoiceKey(payment).label === managingMethod) setPayment(choiceKey({ method: 'cash' }));
            }}
          />
        )}
        {addingPayment ? (
          <div className="inline-add">
            <input
              className={`input${paymentError ? ' input-error' : ''}`}
              aria-label="שם האמצעי החדש"
              autoFocus
              value={newPayment}
              onChange={(e) => setNewPayment(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onAddPayment();
                }
              }}
            />
            {paymentError && <div className="field-error">{paymentError}</div>}
            <div className="inline-add-actions">
              <button type="button" className="btn btn-primary" onClick={onAddPayment}>
                הוספה
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setAddingPayment(false);
                  setPaymentError('');
                }}
              >
                ביטול
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="link-btn" onClick={() => setAddingPayment(true)}>
            <Icon name="plus" /> אמצעי חדש
          </button>
        )}
      </div>
      </>
      )}

      <Field label="תאריך" type="date" value={date} onChange={(e) => setDate(e.target.value)} error={errors.date} />
      {!schedule&&<Field label="תאריך יעד לפירעון (לא חובה)" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} error={errors.dueDate} />}
      {!goods&&direction==='owe'&&!initial?.payments.length&&<button className="btn btn-primary" type="button" onClick={()=>schedule?attach(undefined):pick(true)}>{schedule?'הסרת לוח סילוקין':'הוספת לוח סילוקין'}</button>}
      {schedule&&<small>לוח סילוקין · {schedule.length} תשלומים עד {formatDisplayDate(schedule[schedule.length-1].date)}</small>}
      {picker&&<SchedulePicker amount={parseShekelsToAgorot(amountText)??0} currency={currency} close={()=>pick(false)} onPick={rows=>{attach(rows);setDueDate('');pick(false);}}/>}

      <div className="field">
        <label htmlFor="debt-note">{goods ? 'מה נלקח או הושאל (למשל: 2 ליטר חלב, סולם)' : 'הערה'}</label>
        <textarea id="debt-note" className="input textarea" value={note} onChange={(e) => setNote(e.target.value)} />
        {errors.note && <div className="field-error">{errors.note}</div>}
      </div>

      <div className="form-actions">
        <button type="submit" className="btn btn-primary">
          שמירה
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          ביטול
        </button>
      </div>
    </form>
  );
}
