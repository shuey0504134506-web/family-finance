import {useMode,useCheques,queueCheque} from '../../services/cheques';
import {cheque} from "../../domain/cheque";
import {ChequeDialog} from "./ChequeDialog";
import {doc as checkDoc,writeBatch} from "firebase/firestore";
import {db as checkDb} from "../../firebase/config";
import {applyCategoryChange} from '../../services/categoryManagement';
import {isLocalAccount} from '../../services/localAccount';

import { useContext, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AttachmentsField } from './AttachmentsField';
import { SimilarActionsDialog } from '../standing/SimilarActionsDialog';
import { findSimilarAfter, orderFromTransaction } from '../../domain/standingOrder';
import { useStandingOrders } from '../../hooks/useStandingOrders';
import { linkTransactionsToOrder, loadTransactionsAfter, orderContinuingAfter, saveStandingOrder } from '../../services/standingOrderService';
import { getAttachments, saveAttachments } from '../../services/attachmentService';
import { useCustomMethods } from '../../hooks/useCustomMethods';
import { choiceKey, choiceText, choicesFor, validateCustomMethod, type PaymentChoice } from '../../domain/payment';
import { saveCustomMethods } from '../../services/paymentMethodsService';
import { defaultsKey, readFormDefaults } from '../../services/formDefaults';
import { CURRENCY_CODES, CURRENCY_SYMBOLS, currencySymbol, getCurrency } from '../../domain/currency';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { CategoryChip } from '../../components/CategoryChip';
import { CategoryDialog } from '../../components/CategoryDialog';
import { Field } from '../../components/Field';
import { useManualRate } from '../../components/ManualRateDialog';
import { Icon } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { todayIso } from '../../domain/dates';
import {
  buildTransaction,
  draftFromTransaction,
  validateDraft,
  type DraftErrors,
  type TransactionDraft,
} from '../../domain/transactionInput';
import { businessIdOf, inSpace, type Space } from '../../domain/spaces';
import {
  type StandingOrder,
  type Transaction,
  type TransactionType,
} from '../../domain/types';
import { useCategories } from '../../hooks/useCategories';
import { createCategory, deleteCategory, updateCategory } from '../../services/categoryService';
import { newId } from '../../services/ids';
import {
  getTransaction,
  saveTransaction,
} from '../../services/transactionService';
import { useReadyAuth } from '../auth/AuthContext';
import { useMonth } from '../month/MonthContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';
import { AI_SUPPORTED, useAiActionAccess } from '../../services/aiService';
import { AiActionEntry } from './AiActionEntry';
import { WideLayoutContext } from '../shell/WideLayoutContext';

const isType = (value: string | undefined): value is TransactionType =>
  value === 'income' || value === 'expense';

/** הוספה: /:scope/add/:type  |  עריכה: /:scope/edit/:id */
export function TransactionFormScreen({ mode }: { mode: 'add' | 'edit' }) {
  const params = useParams();
  const space = useSpace();

  if (mode === 'add') {
    if (!isType(params.type)) return <Navigate to={`/${space.key}`} replace />;
    return <AddLoader space={space} type={params.type} />;
  }
  if (!params.id) return <Navigate to={`/${space.key}`} replace />;
  return <EditLoader space={space} id={params.id} />;
}

function AddLoader({ space, type }: { space: Space; type: TransactionType }) {
  const month = useMonth();
  // המזהה נוצר פעם אחת בפתיחת הטופס: לחיצה כפולה או ניסיון חוזר לא יוצרים כפילות.
  const [id] = useState(newId);
  const formDefault = useMemo(() => readFormDefaults()[defaultsKey(space.scope, type)] ?? {}, [space.scope, type]);
  const initial = useMemo<TransactionDraft>(
    () => ({
      type,
      amountText: '',
      date: month.selected === month.current ? todayIso() : `${month.selected}-01`,
      counterparty: '',
      categoryId: '',
      paymentMethod: formDefault.payment?.method ?? 'cash',
      paymentLabel: formDefault.payment?.label ?? '',
      note: '',
      titheStatus: 'liable',
      isTithePayment: false,
      currency: formDefault.currency ?? getCurrency(),
    }),
    // ערכי ברירת המחדל נקבעים פעם אחת בפתיחה. שינוי חודש בזמן הקלדה לא יאפס את הטופס.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return <TransactionForm space={space} id={id} initial={initial} existing={null} />;
}

function EditLoader({ space, id }: { space: Space; id: string }) {
  const { user } = useReadyAuth();
  const [state, setState] = useState<
    { kind: 'loading' } | { kind: 'missing' } | { kind: 'error' } | { kind: 'ready'; tx: Transaction }
  >({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    getTransaction(user.uid, space.scope, id)
      .then((tx) => {
        // פעולה של עסק אחר אינה נפתחת מתוך עסק זה (היא הייתה "עוברת" אליו בשמירה).
        const mine = tx && (space.scope === 'household' || businessIdOf(tx) === space.businessId);
        if (!cancelled) setState(tx && mine ? { kind: 'ready', tx } : { kind: 'missing' });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [user.uid, space.scope, space.businessId, id]);

  if (state.kind === 'loading') {
    return (
      <div className="app-shell">
        <ScreenHeader title="עריכת פעולה" />
        <main className="content">
          <div className="card notice-card" role="status">
            טוען…
          </div>
        </main>
      </div>
    );
  }
  if (state.kind !== 'ready') {
    return (
      <div className="app-shell">
        <ScreenHeader title="עריכת פעולה" />
        <main className="content">
          <div className="card error-card" role="alert">
            {state.kind === 'missing'
              ? 'הפעולה לא נמצאה. ייתכן שנמחקה.'
              : 'לא הצלחנו לטעון את הפעולה. יש לבדוק את החיבור ולנסות שוב.'}
          </div>
        </main>
      </div>
    );
  }
  return (
    <TransactionForm
      space={space}
      id={state.tx.id}
      initial={draftFromTransaction(state.tx)}
      existing={state.tx}
    />
  );
}

function TransactionForm({
  space,
  id,
  initial,
  existing,
}: {
  space: Space;
  id: string;
  initial: TransactionDraft;
  existing: Transaction | null;
}) {
  const navigate = useNavigate();
  const { user } = useReadyAuth();
  const { nameOf } = useSpaces();
  const month = useMonth();
  const scope = space.scope;
  const { reportFailure } = useSyncNotice();
  const { categories, loading: categoriesLoading } = useCategories(user.uid,space);
  const canUseAi=useAiActionAccess(user.uid,(user as {offlineOnly?:boolean}).offlineOnly===true);
  const [aiOpen,setAiOpen]=useState(false);
  const wide=useContext(WideLayoutContext);

  const [draft, setDraft] = useState<TransactionDraft>(initial);
  const manualRate=useManualRate(user.uid,(user as {offlineOnly?:boolean}).offlineOnly===true);
  // מזהה הוראת קבע חדשה, נוצר פעם אחת בפתיחת הטופס (כמו מזהה הפעולה)
  const [newOrderId] = useState(newId);
  // אם אי אפשר לקרוא הוראות קבע (למשל כללי השרת עוד לא עודכנו) לא מציעים את הסימון, כדי שלא תיכשל שמירת הפעולה
  const { error: ordersError } = useStandingOrders(user.uid);
  const standingAllowed = !ordersError || !!existing?.standingOrderId;
  const [suggest, setSuggest] = useState<{ order: StandingOrder; candidates: Transaction[]; targetMonth: string } | null>(null);
  const [suggestBusy, setSuggestBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [errors, setErrors] = useState<DraftErrors>({});
  // מונע שליחה כפולה גם אם לוחצים מהר מכפי שהמסך מתעדכן.
  const submitted = useRef(false);
  // פרטים נוספים (תאריך, מטבע, אמצעי תשלום, מעשר) מוסתרים בהוספה, ופתוחים בעריכה.
  const [showDetails, setShowDetails] = useState(existing !== null);

  // תמונות מצורפות (קבלה, תלוש). בעריכה נטענות מהחשבון; נשמרות רק אם השתנו ורק אם נטענו בהצלחה.
  const [attachments, setAttachments] = useState<string[]>([]);
  const savedAttachments = useRef<string[]>([]);
  const [attLoading, setAttLoading] = useState(existing !== null);
  const [attFailed, setAttFailed] = useState(false);
  useEffect(() => {
    if (!existing) return undefined;
    let cancelled = false;
    getAttachments(user.uid, id)
      .then((images) => {
        if (cancelled) return;
        savedAttachments.current = images;
        setAttachments(images);
        setAttLoading(false);
        if (images.length > 0) setShowDetails(true);
      })
      .catch(() => {
        if (cancelled) return;
        setAttFailed(true);
        setAttLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.uid, id, existing]);

  // קטגוריות שנוספו עכשיו מהטופס, כדי שיופיעו מיד גם לפני שהמנוי מתעדכן
  const [added, setAdded] = useState<Array<{ id: string; name: string }>>([]);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState('');

  // צורת תשלום / הכנסה: האפשרויות המובנות, אלה שהוספת, ובעריכה גם הערך השמור.
  const custom = useCustomMethods(user.uid);
  const [addingPayment, setAddingPayment] = useState(false);
  const [managingMethod, setManagingMethod] = useState<string | null>(null);
  const [newPayment, setNewPayment] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const paymentChoices = useMemo(
    () => choicesFor(draft.type, custom[draft.type], { method: initial.paymentMethod, label: initial.paymentLabel }),
    [draft.type, custom, initial.paymentMethod, initial.paymentLabel],
  );
  const selectPayment = (choice: PaymentChoice) =>
    setDraft((d) => ({ ...d, paymentMethod: choice.method, paymentLabel: choice.label ?? '' }));
  const onAddPayment = () => {
    const problem = validateCustomMethod(newPayment, custom[draft.type], draft.type);
    if (problem) return setPaymentError(problem);
    const name = newPayment.trim();
    saveCustomMethods(user.uid, { ...custom, [draft.type]: [...custom[draft.type], name] }).catch(() =>
      reportFailure('לא הצלחנו לשמור את האמצעי החדש. יש לנסות שוב.'),
    );
    selectPayment({ method: 'other', label: name });
    setNewPayment('');
    setPaymentError('');
    setAddingPayment(false);
  };

  const options = useMemo(() => {
    const base = categories
      .filter(
        (c) =>
          inSpace(c, space) &&
          c.type === draft.type &&
          // קטגוריה שהושבתה נשארת זמינה לפעולה שכבר משתמשת בה
          (c.active || c.id === existing?.categoryId),
      )
      .map((c) => ({ id: c.id, name: c.name }));
    const known = new Set(base.map((c) => c.id));
    // פעולה ישנה שהקטגוריה שלה נמחקה: נשארת זמינה בעריכה בשמה השמור, כדי שלא יידרש לבחור מחדש
    const orphan =
      existing && existing.type === draft.type && !categories.some((c) => c.id === existing.categoryId)
        ? [{ id: existing.categoryId, name: existing.categoryName }]
        : [];
    return [...base, ...orphan, ...added.filter((c) => !known.has(c.id) && !orphan.some((o) => o.id === c.id))];
  }, [categories, space, draft.type, existing, added]);

  const [managing, setManaging] = useState<string | null>(null);
  const managed = managing ? categories.find((c) => c.id === managing) : undefined;
  const failCategory = () => reportFailure('לא הצלחנו לסנכרן את שינוי הקטגוריות. יש לנסות שוב.');

  const onAddCategory = () => {
    const name = newCategoryName.trim();
    if (!name) return setCategoryError('יש להזין שם לקטגוריה.');
    if (name.length > 60) return setCategoryError('השם ארוך מדי (עד 60 תווים).');
    const same = options.find((c) => c.name.trim() === name);
    const dormant = categories.find(
      (c) => !c.active && inSpace(c, space) && c.type === draft.type && c.name.trim() === name,
    );
    if (!same && dormant) {
      // קטגוריה מושבתת באותו שם: מפעילים אותה מחדש במקום ליצור כפילות
      updateCategory(user.uid, dormant, { active: true }).catch(failCategory);
      setAdded((previous) => [...previous, { id: dormant.id, name: dormant.name }]);
      update('categoryId', dormant.id);
    } else if (same) {
      // כבר קיימת קטגוריה בשם הזה: בוחרים אותה במקום ליצור כפילות
      update('categoryId', same.id);
    } else {
      const sortOrder =
        Math.max(-1, ...categories.filter((c) => inSpace(c, space) && c.type === draft.type).map((c) => c.sortOrder)) + 1;
      const { id, saved } = createCategory(user.uid, scope, draft.type, name, sortOrder, space.businessId);
      saved.catch(() => reportFailure('לא הצלחנו לסנכרן את הקטגוריה החדשה. יש לנסות שוב.'));
      setAdded((previous) => [...previous, { id, name }]);
      update('categoryId', id);
    }
    setNewCategoryName('');
    setCategoryError('');
    setAddingCategory(false);
  };

  const isIncome = draft.type === 'income';
  const title = `${existing ? 'עריכת' : 'הוספת'} ${isIncome ? 'הכנסה' : 'הוצאה'}`;

  const update = <K extends keyof TransactionDraft>(key: K, value: TransactionDraft[K]) => {
    setDraft((previous) => ({ ...previous, [key]: value }));
  };

  const leave = (targetMonth?: string) => {
    if (targetMonth) month.setMonth(targetMonth);
    if (window.history.length > 1) navigate(-1);
    else navigate(`/${space.key}`, { replace: true });
  };

  const mode=useMode(user.uid);
  const checks=useCheques(user.uid);
  const [chequeDate,ask]=useState('');
  const onSubmit = async (event?: FormEvent, due?:string) => {
    event?.preventDefault();
    if (submitted.current) return;

    const found = validateDraft(draft, options.map((c) => c.id));
    setErrors(found);
    if (found.date) setShowDetails(true);
    if (Object.keys(found).length > 0) return;

    const category = options.find((c) => c.id === draft.categoryId);
    if (!category) return;
    const pending=draft.paymentMethod==='check'&&existing?.paymentMethod!=='check';
    if(pending&&!due){ask(draft.date||todayIso());return;}
    const editingCheck=existing?.paymentMethod==='check';
    const tracked=checks?.rows.find(c=>c.scope===scope&&c.transaction.id===id&&c.kind==='postedCheque');
    if((pending&&!mode)||(editingCheck&&(!checks||checks.error))){
      reportFailure('הגדרות הצ׳קים לא נטענו. נסו שוב.');return;
    }
    if (!await manualRate.ensure(mode==='immediate'?draft.date:due??draft.date,draft.currency,getCurrency())) return;
    if (submitted.current) return;

    const transaction = buildTransaction({ ...draft, standingOrder: !!draft.standingOrder && standingAllowed && !pending }, {
      id,
      categoryName: category.name,
      now: Date.now(),
      createdAt: existing?.createdAt,
      businessId: space.businessId,
      standingOrderId: existing?.standingOrderId ?? newOrderId,
    });

    submitted.current = true;
    // הוראת קבע חדשה: נוצרת יחד עם הפעולה הראשונה שלה
    const newOrder =
      transaction.standingOrderId && !existing?.standingOrderId
        ? orderFromTransaction(transaction, scope, { id: transaction.standingOrderId, now: Date.now(), today: todayIso() })
        : null;
    // לא ממתינים לשרת: בלי אינטרנט ההבטחה מתממשת רק בסנכרון. הפעולה נשמרת במכשיר
    // ומופיעה מיד ברשימה כ"ממתין לסנכרון". אם השרת דוחה אותה, מציגים הודעה.
    if (newOrder) {
      saveStandingOrder(user.uid, newOrder).catch(() =>
        reportFailure('לא הצלחנו לשמור את הוראת הקבע. יש לנסות שוב.'),
      );
    }
    const save=()=>{
      if(!tracked&&(!pending||!due))return saveTransaction(user.uid, scope, transaction);
      const batch=writeBatch(checkDb);
      if(tracked&&transaction.paymentMethod!=='check'){
        batch.delete(checkDoc(checkDb,'users',user.uid,'settings','cheque_'+id));
        batch.set(checkDoc(checkDb,'users',user.uid,scope==='business'?'businessTransactions':'householdTransactions',id),transaction);
      }else queueCheque(batch,user.uid,cheque(scope,transaction,tracked?.transaction.date??due!,!!tracked||mode==='immediate'));
      if(existing&&!tracked&&mode!=='immediate')batch.delete(checkDoc(checkDb,'users',user.uid,scope==='business'?'businessTransactions':'householdTransactions',id));
      return batch.commit();
    };
    save().catch(() =>
      reportFailure('לא הצלחנו לסנכרן פעולה אחרונה, והיא לא נשמרה בשרת. יש לבדוק ולהזין אותה שוב.'),
    );
    if (!attLoading && !attFailed && JSON.stringify(attachments) !== JSON.stringify(savedAttachments.current)) {
      saveAttachments(user.uid, id, attachments).catch(() =>
        reportFailure('לא הצלחנו לשמור את התמונות המצורפות. יש לנסות שוב.'),
      );
    }
    if (!newOrder) {
      if(pending&&mode!=='immediate')navigate('/'+space.key+'/future?checks=1',{replace:true});
      else leave(transaction.yearMonth);
      return;
    }
    // מחפשים פעולות דומות בחודשים שאחרי, כדי להציע לקטלג גם אותן. לא מעכבים את המשתמש יותר מרגע.
    setFinishing(true);
    const timeout = new Promise<Transaction[]>((resolve) => window.setTimeout(() => resolve([]), 1500));
    Promise.race([loadTransactionsAfter(user.uid, scope, transaction.date), timeout])
      .catch(() => [] as Transaction[])
      .then((later) => {
        const candidates = findSimilarAfter(transaction, later);
        if (candidates.length === 0) leave(transaction.yearMonth);
        else setSuggest({ order: newOrder, candidates, targetMonth: transaction.yearMonth });
      });
  };

  const confirmSimilar = (selected: Transaction[]) => {
    if (!suggest) return;
    setSuggestBusy(true);
    const last = selected.reduce((max, t) => (t.date > max ? t.date : max), selected[0].date);
    const order = orderContinuingAfter(suggest.order, last, todayIso(), Date.now());
    linkTransactionsToOrder(user.uid, scope, selected, order, Date.now()).catch(() =>
      reportFailure('לא הצלחנו לקטלג את הפעולות הדומות. יש לנסות שוב.'),
    );
    leave(suggest.targetMonth);
  };

  const aiEditor=aiOpen && !existing && canUseAi ? (
    <AiActionEntry key={user.uid} uid={user.uid} space={space} categories={categories} inline={wide}
      onClose={()=>setAiOpen(false)} onSaved={()=>{setAiOpen(false);navigate(`/${space.key}`);}}/>
  ) : null;
  // Keep this form mounted so Back returns to the unsaved manual draft.
  if(wide&&aiEditor)return aiEditor;
  return (
    <div className={`app-shell scope-${scope}`}>
      <ScreenHeader title={`${title} · ${nameOf(space)}`} />
      <main className="content">
        {!existing && AI_SUPPORTED && canUseAi && <button type="button" className="card ai-card" disabled={categoriesLoading} onClick={()=>setAiOpen(true)}><span className="ai-card-icon" aria-hidden="true">✦</span><span className="ai-card-text"><b>יצירת פעולות באמצעות AI</b></span></button>}
        {chequeDate&&<ChequeDialog initial={chequeDate} close={()=>ask('')} accept={date=>{ask('');void onSubmit(undefined,date);}}/>}
        {aiEditor}
        <form className="card form-card" onSubmit={onSubmit} noValidate>
          <Field
            label={`סכום (${currencySymbol(draft.currency)})`}
            inputMode="decimal"
            autoComplete="off"
            autoFocus={!existing}
            placeholder="0.00"
            value={draft.amountText}
            onChange={(e) => update('amountText', e.target.value)}
            error={errors.amount}
          />

          <Field
            label={isIncome ? 'מקור ההכנסה / שם הלקוח' : 'שם הספק / בית העסק'}
            autoComplete="off"
            value={draft.counterparty}
            onChange={(e) => update('counterparty', e.target.value)}
            error={errors.counterparty}
          />

          <div className="field">
            <span className="field-label" id="tx-category-label">
              קטגוריה
            </span>
            <div
              className={`chip-group${errors.category ? ' chip-group-error' : ''}`}
              role="radiogroup"
              aria-labelledby="tx-category-label"
              aria-invalid={errors.category ? true : undefined}
            >
              {categoriesLoading && options.length === 0 && <span className="muted small">טוען…</span>}
              {options.map((c) => (
                <CategoryChip
                  key={c.id}
                  label={c.name}
                  selected={draft.categoryId === c.id}
                  onSelect={() => update('categoryId', c.id)}
                  onManage={categories.some((x) => x.id === c.id) ? () => setManaging(c.id) : undefined}
                />
              ))}
            </div>
            {errors.category && <div className="field-error">{errors.category}</div>}
            {managed && (
              <CategoryDialog
                name={managed.name}
                onClose={() => setManaging(null)}
                nameError={(n) => {
                  const name = n.trim();
                  if (!name || name.length > 60) return 'שם לא תקין.';
                  const taken = categories.some(
                    (x) => x.id !== managed.id && inSpace(x, space) && x.type === managed.type && x.name.trim() === name,
                  );
                  return taken ? 'כבר קיימת קטגוריה בשם הזה.' : null;
                }}
                onRename={(n) => {
                  void applyCategoryChange(user.uid,isLocalAccount(user),space,{kind:managed.type,items:[managed],name:n})
                    .then(()=>setAdded(previous=>previous.map(x=>x.id===managed.id?{...x,name:n}:x)))
                    .catch(failCategory);
                }}
                onDelete={() => {
                  if (draft.categoryId === managed.id) update('categoryId', '');
                  setAdded((previous) => previous.filter((x) => x.id !== managed.id));
                  deleteCategory(user.uid, managed.id).catch(failCategory);
                }}
                deleteText="למחוק את הקטגוריה? פעולות שכבר נרשמו בה נשארות עם שמה, והתקציב שלה יימחק."
              />
            )}
            {addingCategory ? (
              <div className="inline-add">
                <input
                  className={`input${categoryError ? ' input-error' : ''}`}
                  aria-label="שם הקטגוריה החדשה"
                  autoFocus
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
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
            <span className="field-label" id="tx-payment-label">
              {isIncome ? 'צורת הכנסה' : 'צורת תשלום'}
            </span>
            <div
              className={`chip-group${errors.paymentMethod ? ' chip-group-error' : ''}`}
              role="radiogroup"
              aria-labelledby="tx-payment-label"
            >
              {paymentChoices.map((choice) => {
                const active = choiceKey(choice) === choiceKey({ method: draft.paymentMethod, label: draft.paymentLabel });
                const mine = choice.method === 'other' && !!choice.label && custom[draft.type].includes(choice.label);
                return (
                  <CategoryChip
                    key={choiceKey(choice)}
                    label={choiceText(choice)}
                    selected={active}
                    onSelect={() => selectPayment(choice)}
                    onManage={mine ? () => setManagingMethod(choice.label ?? null) : undefined}
                    manageLabel="מחיקת אמצעי התשלום"
                  />
                );
              })}
            </div>
            {errors.paymentMethod && <div className="field-error">{errors.paymentMethod}</div>}
            {managingMethod && (
              <CategoryDialog
                title="ניהול אמצעי תשלום"
                name={managingMethod}
                onClose={() => setManagingMethod(null)}
                deleteText="למחוק את האמצעי מהרשימה? פעולות שכבר נרשמו איתו נשארות עם שמו."
                onDelete={() => {
                  saveCustomMethods(user.uid, { ...custom, [draft.type]: custom[draft.type].filter((x) => x !== managingMethod) }).catch(() =>
                    reportFailure('לא הצלחנו לשמור את השינוי. יש לנסות שוב.'),
                  );
                  if (draft.paymentMethod === 'other' && draft.paymentLabel === managingMethod) selectPayment({ method: 'cash' });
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

          <div className="field">
            <label htmlFor="tx-note">הערה (לא חובה)</label>
            <textarea
              id="tx-note"
              className={`input textarea${errors.note ? ' input-error' : ''}`}
              rows={3}
              value={draft.note}
              onChange={(e) => update('note', e.target.value)}
            />
            {errors.note && <div className="field-error">{errors.note}</div>}
          </div>

          <button
            type="button"
            className="link-btn details-toggle"
            aria-expanded={showDetails}
            aria-controls="tx-details"
            onClick={() => setShowDetails((v) => !v)}
          >
            {showDetails ? 'הסתרת פרטים נוספים' : 'פרטים נוספים'}
          </button>
          {showDetails && (
            <div id="tx-details" className="tx-details">
          <Field
            label="תאריך"
            type="date"
            value={draft.date}
            onChange={(e) => update('date', e.target.value)}
            error={errors.date}
          />

          <div className="field">
            <span className="field-label" id="tx-currency-label">
              מטבע
            </span>
            <div className="chip-group" role="radiogroup" aria-labelledby="tx-currency-label">
              {CURRENCY_CODES.map((code) => (
                <button
                  key={code}
                  type="button"
                  role="radio"
                  aria-checked={draft.currency === code}
                  className={`chip-option${draft.currency === code ? ' is-active' : ''}`}
                  onClick={async () => {if(await manualRate.ensure(draft.date,code,getCurrency())) update('currency',code);}}
                >
                  {CURRENCY_SYMBOLS[code]} {code}
                </button>
              ))}
            </div>
          </div>

          {isIncome && scope === 'household' && (
            <div className="field">
              <label htmlFor="tx-tithe-status">חייב במעשר</label>
              <select
                id="tx-tithe-status"
                className="input"
                value={draft.titheStatus}
                onChange={(e) => update('titheStatus', e.target.value === 'exempt' ? 'exempt' : 'liable')}
              >
                <option value="liable">חייב במעשר</option>
                <option value="exempt">פטור ממעשר</option>
              </select>
            </div>
          )}

          {!isIncome && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.isTithePayment}
                onChange={(e) => update('isTithePayment', e.target.checked)}
              />
              <span>זהו תשלום מעשר</span>
            </label>
          )}

          {standingAllowed && draft.paymentMethod!=='check' && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={!!draft.standingOrder}
              onChange={(e) => update('standingOrder', e.target.checked)}
            />
            <span>
              {isIncome
                ? 'הוראת קבע: ההכנסה תיכנס אוטומטית כל חודש בתאריך הזה'
                : 'הוראת קבע: ההוצאה תיווצר אוטומטית כל חודש בתאריך הזה'}
            </span>
          </label>
          )}

          <AttachmentsField images={attachments} onChange={setAttachments} loading={attLoading} failed={attFailed} isIncome={isIncome} />

            </div>
          )}

          <p className="muted small">{`הפעולה תישמר ב: ${nameOf(space)}`}</p>
          <button type="submit" className="btn btn-primary" disabled={finishing}>
            {existing ? 'שמירת שינויים' : 'שמירה'}
          </button>
        </form>

      </main>
      {manualRate.dialog}
      {suggest && (
        <SimilarActionsDialog
          order={suggest.order}
          candidates={suggest.candidates}
          busy={suggestBusy}
          onConfirm={confirmSimilar}
          onSkip={() => leave(suggest.targetMonth)}
        />
      )}
    </div>
  );
}
