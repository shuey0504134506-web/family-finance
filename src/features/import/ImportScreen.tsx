import { shoppingPreview } from '../../domain/import/shopping';
import { ShoppingReview } from './ShoppingReview';
import {CategoryBubbles} from '../../components/CategoryBubbles';
import {ChequeDialog} from "../transactions/ChequeDialog";
import { useEffect, useMemo, useRef, useState } from 'react';
import { suppressLock } from '../../services/lockSuppress';
import { Link } from 'react-router-dom';
import { Amount } from '../../components/Amount';
import { ScreenHeader } from '../../components/ScreenHeader';
import { formatDisplayDate } from '../../domain/dates';
import { importedTransactionId } from '../../domain/import/ids';
import { normalizeName } from '../../domain/import/match';
import { detectLayout, ROLE_LABELS, withColumn, type ColumnRole, type Layout } from '../../domain/import/layout';
import { parseSheet, type ImportRow, type RejectedImportRow } from '../../domain/import/parse';
import { buildImportTransactions, matchKey, reviewChoice, planRows, rowProblem, type PlannedRow, type RowChoice } from '../../domain/import/plan';
import type { Sheet } from '../../domain/import/text';
import { choiceKey, choiceText, choicesFor } from '../../domain/payment';
import { inSpace } from '../../domain/spaces';
import { useCategories } from '../../hooks/useCategories';
import { hiddenMethods, useCustomMethods } from '../../hooks/useCustomMethods';
import {
  commitImport,
  IMPORT_ERROR_TEXT,
  ImportReadFailure,
  loadExistingForImport,
  readImportFile,
  type ExistingForImport,
} from '../../services/importService';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpace } from '../spaces/SpaceRoute';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';

const PAGE = 100;



/** התפקידים שמוצגים לתיקון ידני. */
const EDITABLE_ROLES: ColumnRole[] = ['date', 'description', 'amount', 'debit', 'credit', 'card', 'category', 'details', 'detailsExtra'];

function headerLabels(sheet: Sheet, layout: Layout): string[] {
  const width = Math.max(0, ...sheet.rows.slice(0, 60).map((r) => r.length));
  const head = layout.headerRow >= 0 ? sheet.rows[layout.headerRow] ?? [] : [];
  return Array.from({ length: width }, (_, i) => {
    const text = String(head[i] ?? '').trim();
    return text ? `${i + 1}. ${text}` : `עמודה ${i + 1}`;
  });
}

type Filter = 'all' | 'new' | 'dups' | 'nocat' | 'rejected';

export function ImportScreen() {
  const { user } = useReadyAuth();
  const space = useSpace();
  const { nameOf } = useSpaces();
  const { reportFailure } = useSyncNotice();
  const { categories: allCategories } = useCategories(user.uid,space);
  const custom = useCustomMethods(user.uid);
  const fileInput = useRef<HTMLInputElement>(null);

  const [shopping, setShopping] = useState<ReturnType<typeof shoppingPreview>>(null);
  const [stage, setStage] = useState<'pick' | 'review' | 'done'>('pick');
  const [fileName, setFileName] = useState('');
  const [pendingSheets, setPendingSheets] = useState<Sheet[]>([]);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [overrides, setOverrides] = useState<Record<string, Layout>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState<ExistingForImport | null>(null);
  const [existingFailed, setExistingFailed] = useState(false);
  const [edits, setEdits] = useState<Record<string, Partial<Pick<ImportRow, 'date' | 'name'>>>>({});
  const [choices, setChoices] = useState<Record<string, Partial<RowChoice>>>({});
  const [filter, setFilter] = useState<Filter>('all');
  const [shown, setShown] = useState(PAGE);
  const [result, setResult] = useState<{ saved: number; skipped: number; queued: boolean } | null>(null);

  const categories = useMemo(() => allCategories.filter((c) => c.active && inSpace(c, space)), [allCategories, space]);
  const catOptions = useMemo(() => categories.map((c) => ({ id: c.id, name: c.name, type: c.type })), [categories]);
  const categoryIds = useMemo(() => new Set(categories.map((c) => c.id)), [categories]);

  // פריסה וניתוח של כל גיליון
  const analyzed = useMemo(
    () =>
      sheets.map((sheet) => {
        const layout = overrides[sheet.name] ?? detectLayout(sheet.rows);
        const rejected: RejectedImportRow[] = [];
        return { sheet, layout, rows: layout ? parseSheet(sheet, layout, rejected) : ([] as ImportRow[]), rejected };
      }),
    [sheets, overrides],
  );
  const sourceRows = useMemo(() => analyzed.flatMap((a) => a.rows), [analyzed]);
  const rows = useMemo(() => sourceRows.map(row => ({ ...row, ...edits[importedTransactionId(space.key, row.key)] })), [sourceRows, edits, space.key]);
  const rejected = useMemo(() => analyzed.flatMap(a => a.rejected), [analyzed]);
  const range = useMemo(() => {
    if (sourceRows.length === 0) return null;
    let min = sourceRows[0]!.date;
    let max = min;
    for (const { date } of sourceRows) {
      if (date < min) min = date;
      if (date > max) max = date;
    }
    return { min, max };
  }, [sourceRows]);

  // הפעולות הקיימות: להשוואת כפילויות וללמידת קטגוריות
  useEffect(() => {
    if (!range) return;
    let cancelled = false;
    setExisting(null);
    setExistingFailed(false);
    const from = '1990-01-01';
    const to = '2100-12-31';
    loadExistingForImport(user.uid, space, from, to)
      .then((list) => !cancelled && setExisting(list))
      .catch(() => {
        if (cancelled) return;
        setExisting([]);
        setExistingFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [range, user.uid, space]);

  const planned = useMemo<PlannedRow[]>(
    () => (existing ? planRows(rows, space.key, existing, catOptions) : []),
    [rows, existing, space.key, catOptions],
  );
  const choiceOf = (p: PlannedRow): RowChoice => reviewChoice(p, choices[p.id]).choice;

  const stats = useMemo(() => {
    const pending: PlannedRow[] = [];
    let selected = 0;
    let ready = 0;
    let missing = 0;
    let dups = 0;
    for (const p of planned) {
      const { choice: c, pending: needsDecision } = reviewChoice(p, choices[p.id]);
      if (needsDecision) pending.push(p);
      if (p.match.level !== 'none') dups++;
      if (!c.selected) continue;
      selected++;
      if (rowProblem(p, c, categoryIds)) missing++;
      else ready++;
    }
    return { pending, selected, ready, missing, dups };
  }, [planned, choices, categoryIds]);

  const visible = useMemo(() => {
    return planned.filter((p) => {
      const c = reviewChoice(p, choices[p.id]).choice;
      if (filter === 'new') return p.match.level === 'none' && !rowProblem(p, c, categoryIds);
      if (filter === 'rejected') return !!rowProblem(p, c, categoryIds);
      if (filter === 'dups') return p.match.level === 'exact' || p.match.level === 'likely' || p.match.level === 'possible';
      if (filter === 'nocat') return !c.categoryId && p.row.currency !== null;
      return true;
    });
  }, [planned, choices, filter, categoryIds]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const read = await readImportFile(file);
      const preview = shoppingPreview(read);
      if (preview) {
        setShopping(preview);
        setPendingSheets(read);
        setFileName(file.name);
        return;
      }
      setSheets(read);
      setOverrides({});
      setChoices({});
      setEdits({});
      setFilter('all');
      setShown(PAGE);
      setFileName(file.name);
      setStage('review');
    } catch (e) {
      setError(e instanceof ImportReadFailure ? IMPORT_ERROR_TEXT[e.code] : IMPORT_ERROR_TEXT.unreadable);
    } finally {
      setBusy(false);
    }
  };

  const patch = (id: string, change: Partial<RowChoice>) => setChoices((prev) => ({ ...prev, [id]: { ...prev[id], ...change } }));

  const setCategory = (p: PlannedRow, categoryId: string) => {
    const key = `${p.row.type}:${normalizeName(p.row.name)}`;
    setChoices((prev) => {
      const next = { ...prev, [p.id]: { ...prev[p.id], categoryId } };
      // אותו עסק בשורות אחרות שעוד לא נבחרה להן קטגוריה ידנית
      for (const q of planned) {
        if (q.id !== p.id && `${q.row.type}:${normalizeName(q.row.name)}` === key && next[q.id]?.categoryId === undefined) {
          next[q.id] = { ...next[q.id], categoryId };
        }
      }
      return next;
    });
  };

  const bulk = (fn: (p: PlannedRow, c: RowChoice) => boolean) => {
    setChoices((prev) => {
      const next = { ...prev };
      for (const p of planned) {
        const { choice, pending } = reviewChoice(p, prev[p.id]);
        if (!pending) next[p.id] = { ...next[p.id], selected: fn(p, choice) };
      }
      return next;
    });
  };

  const assignMissing = (type: 'income' | 'expense', categoryId: string) => {
    if (!categoryId) return;
    setChoices((prev) => {
      const next = { ...prev };
      for (const p of planned) {
        const c = reviewChoice(p, prev[p.id]).choice;
        if (p.row.type === type && !c.categoryId) next[p.id] = { ...next[p.id], categoryId };
      }
      return next;
    });
  };

  const [ask,choose]=useState<{id:string;date:string;counterparty:string}>();
  const [dates,saveDates]=useState<Record<string,string>>({});
  const onImport = async () => {
    if (existingFailed || stats.pending.length > 0 || stats.missing > 0) return;
    const items = planned.map((p) => ({ planned: p, choice: choiceOf(p) })).filter(({ planned: p, choice }) => choice.selected && !rowProblem(p, choice, categoryIds));
    const transactions = buildImportTransactions(items, { categories: catOptions, now: Date.now(), businessId: space.scope === 'business' ? space.businessId : undefined });
    if (transactions.length === 0) return;
    const pending=transactions.find(t=>t.paymentMethod==='check'&&!dates[t.id]);
    if(pending){choose(pending);return;}
    setBusy(true);
    try {
      const { outcome, settled } = await commitImport(user.uid, space, transactions,dates);
      settled.catch(() => reportFailure('חלק מהפעולות המיובאות לא נשמרו בשרת. יש לבדוק את החיבור ולנסות שוב: ייבוא חוזר אינו יוצר כפילויות.'));
      setResult({ saved: transactions.length, skipped: stats.selected - transactions.length, queued: outcome === 'queued' });
      setStage('done');
    } catch {
      setError('השמירה נכשלה. יש לנסות שוב: ייבוא חוזר אינו יוצר כפילויות.');
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setStage('pick');saveDates({});
    setShopping(null);
    setPendingSheets([]);
    setSheets([]);
    setOverrides({});
    setChoices({});
      setEdits({});
    setResult(null);
    setError('');
    setExisting(null);
  };

  const title = `ייבוא נתונים · ${nameOf(space)}`;

  if (shopping) return <ShoppingReview preview={shopping} title={title} reset={reset} financial={() => {
    setShopping(null);
    setSheets(pendingSheets);
    setStage('review');
  }} />;

  if (stage === 'done' && result) {
    return (
      <div className="app-shell">
        <ScreenHeader title={title} />
        <main className="content">
          <div className="card notice-card" role="status">
            <p className="center-title">{`נשמרו ${result.saved} פעולות`}</p>
            {result.queued ? <p className="muted">אין חיבור מהיר לשרת: הפעולות נשמרו במכשיר ויסונכרנו כשהחיבור יחזור.</p> : null}
            {result.skipped > 0 ? <p className="muted">{`${result.skipped} שורות מסומנות לא יובאו כי חסרה להן קטגוריה. אפשר לייבא שוב את הקובץ: שורות שכבר נשמרו יזוהו ולא יוכפלו.`}</p> : null}
          </div>
          <Link className="btn btn-primary" to={`/${space.key}/list/expense`}>
            לרשימת ההוצאות
          </Link>
          <button type="button" className="btn btn-secondary" onClick={reset}>
            ייבוא קובץ נוסף
          </button>
        </main>
      </div>
    );
  }

  if (stage === 'pick') {
    return (
      <div className="app-shell">
        <ScreenHeader title={title} />
        <main className="content">
          <div className="card stack">
            <div className="setup-tip"><p>
              מעלים קובץ תנועות מהבנק או מחברת האשראי (Excel או CSV). האפליקציה מזהה את מבנה הקובץ, משייכת קטגוריות לפי מה שכבר הזנת, ומסמנת שורות שכבר קיימות אצלך. לפני השמירה אפשר לבחור מה לייבא.
            </p>
            <p>אפשר גם לייבא רשימת קניות מ־Excel או CSV. בשורה הראשונה כתבו ״מוצר״ ואפשר להוסיף עמודות ״כמות״, ״יחידה״ ו״יש לי״. סמנו ״כן״ ליד מה שכבר יש בבית. לפני ההוספה בוחרים פריטים ומאשרים. פריטים זהים יופיעו פעם אחת בלבד, ללא רישום הוצאה.</p>
            <p className="muted small">נתמכים: קובצי xlsx, xls ו-csv, וגם קבצי "אקסל" שהבנק שומר כטבלת HTML. קובצי PDF לא נתמכים. הקובץ נקרא רק במכשיר שלך ואינו נשלח לשום מקום.</p></div>
            <input ref={fileInput} type="file" hidden accept=".xlsx,.xls,.csv,.txt,.htm,.html,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { suppressLock(); fileInput.current?.click(); }}>
              {busy ? 'קורא…' : 'בחירת קובץ'}
            </button>
            {error ? <div className="field-error" role="alert">{error}</div> : null}
          </div>
        </main>
      </div>
    );
  }

  const unusable = analyzed.filter((a) => !a.layout || (a.rows.length === 0));
  return (
    <div className="app-shell">
      <ScreenHeader title={title} />
      <main className="content imp">
        {ask&&<ChequeDialog name={ask.counterparty} initial={ask.date} close={()=>choose(undefined)} accept={date=>{saveDates({...dates,[ask.id]:date});choose(undefined);}}/>}
        <div className="card imp-summary">
          <div className="imp-file">{fileName}</div>
          <div className="muted small">
            {range ? `${rows.length} שורות · ${formatDisplayDate(range.min)} – ${formatDisplayDate(range.max)}` : 'לא נמצאו שורות תנועות'}
          </div>
          <button type="button" className="link-btn" onClick={reset}>
            החלפת קובץ
          </button>
        </div>

        {analyzed.map(({ sheet, layout, rows: sheetRows }) =>
          layout ? (
            <details key={sheet.name} className="card imp-columns" open={layout.confidence === 'guess' || sheetRows.length === 0}>
              <summary>
                {`זיהוי עמודות · ${sheet.name} (${sheetRows.length} שורות)`}
                {layout.confidence === 'guess' ? <span className="imp-badge imp-badge-warn">נוחש, יש לאשר</span> : null}
              </summary>
              {layout.confidence === 'guess' ? <p className="muted small">לא זוהו כותרות מוכרות, ולכן העמודות נוחשו לפי התוכן. כדאי לבדוק שהן נכונות.</p> : null}
              <div className="imp-col-grid">
                {EDITABLE_ROLES.map((role) => (
                  <label key={role} className="imp-col-field">
                    <span>{ROLE_LABELS[role]}</span>
                    <select
                      value={layout.columns[role] ?? -1}
                      onChange={(e) => setOverrides((prev) => ({ ...prev, [sheet.name]: withColumn(layout, role, Number(e.target.value)) }))}
                    >
                      <option value={-1}>לא קיימת</option>
                      {headerLabels(sheet, layout).map((label, i) => (
                        <option key={i} value={i}>{label}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
          ) : null,
        )}
        {unusable.length > 0 ? (
          <div className="card notice-card" role="status">
            {`לא זוהו תנועות בגיליון: ${unusable.map((u) => u.sheet.name).join(', ')}.`}
          </div>
        ) : null}

        {rejected.length > 0 && <details className="card" open>
          <summary>{`שורות שנדחו (${rejected.length})`}</summary>
          <ul>{rejected.map(r => <li key={r.sheet + ':' + r.line}>{r.sheet} · {r.line}: {r.reason}</li>)}</ul>
        </details>}
        {rows.length === 0 ? null : existing === null ? (
          <div className="card notice-card" role="status">בודק מול הפעולות הקיימות…</div>
        ) : (
          <>
            {existingFailed ? <div className="card error-card" role="alert">לא הצלחנו לקרוא את הפעולות הקיימות, ולכן לא נבדקו כפילויות ולא נלמדו קטגוריות.</div> : null}
            {categories.length === 0 ? <div className="card error-card" role="alert">אין קטגוריות. יש להוסיף קטגוריה לפני הייבוא.</div> : null}

            <div className="imp-tools card">
              <div className="imp-tabs" role="tablist" aria-label="סינון שורות">
                {([['all', `הכול (${planned.length})`], ['new', 'חדשות'], ['dups', `חשודות בכפילות (${stats.dups})`], ['rejected', 'נדחו / לבדיקה'], ['nocat', 'ללא קטגוריה']] as [Filter, string][]).map(([key, label]) => (
                  <button key={key} type="button" role="tab" aria-selected={filter === key} className={`imp-tab${filter === key ? ' active' : ''}`} onClick={() => { setFilter(key); setShown(PAGE); }}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="imp-bulk">
                <button type="button" className="link-btn" onClick={() => bulk((p, c) => c.selected || (p.match.level === 'none' && !rowProblem(p, c, categoryIds)))}>סימון הכול</button>
                <button type="button" className="link-btn" onClick={() => bulk(() => false)}>ניקוי</button>
                <button type="button" className="link-btn" onClick={() => bulk((p, c) => p.match.level === 'none' && !rowProblem(p, c, categoryIds))}>רק חדשות</button>
              </div>
              {(['expense', 'income'] as const).map((type) => {
                const missing = planned.filter((p) => p.row.type === type && !choiceOf(p).categoryId).length;
                if (missing === 0) return null;
                return (
                  <div key={type} className="imp-col-field">
                    <span>{`${missing} ${type === 'expense' ? 'הוצאות' : 'הכנסות'} ללא קטגוריה: שיוך כולן ל…`}</span>
                    <CategoryBubbles items={categories.filter(c=>c.type===type)} value="" change={id=>assignMissing(type,id)}/>
                  </div>
                );
              })}
            </div>

            <ul className="imp-list">
              {visible.slice(0, shown).map((p) => (
                <ImportRowItem
                  key={p.id}
                  planned={p}
                  choice={choiceOf(p)}
                  categories={categories.filter((c) => c.type === p.row.type)}
                  methods={choicesFor(p.row.type, custom[p.row.type], { method: p.row.payment }, hiddenMethods(user.uid, p.row.type))}
                  problem={rowProblem(p, choiceOf(p), categoryIds)}
                  onSelect={(selected) => patch(p.id, { selected, approvedMatch: selected ? matchKey(p) : undefined })}
                  onCategory={(id) => setCategory(p, id)}
                  onPayment={(paymentKey) => patch(p.id, { paymentKey })}
                  onEdit={(change) => {
                    setEdits(prev => ({ ...prev, [p.id]: { ...prev[p.id], ...change } }));
                    patch(p.id, { selected: reviewChoice(p, choices[p.id]).pending || choiceOf(p).selected, approvedMatch: undefined });
                  }}
                />
              ))}
            </ul>
            {visible.length > shown ? (
              <button type="button" className="btn btn-secondary" onClick={() => setShown((n) => n + PAGE)}>
                {`הצגת עוד (${visible.length - shown})`}
              </button>
            ) : null}
            {visible.length === 0 ? <div className="card notice-card">אין שורות להצגה בסינון הזה.</div> : null}

            <div className="imp-footer">
              {stats.pending.length > 0 && <div className="imp-warn imp-decisions" role="alert">
                <button type="button" className="link-btn" onClick={() => { setFilter('dups'); setShown(PAGE); }}>יש לבדוק חשד לכפילות לאחר עריכה</button>
                {stats.pending.map(p => <div className="imp-decision" key={p.id}>
                  <span translate="no">{p.row.name} · {formatDisplayDate(p.row.date)} </span>
                  <Amount agorot={p.row.amountAgorot} currency={p.row.currency ?? undefined} />
                  <button type="button" className="link-btn" onClick={() => patch(p.id, { selected: true, approvedMatch: matchKey(p) })}>אישור ייבוא השורה</button>
                  <button type="button" className="link-btn" onClick={() => patch(p.id, { selected: false })}>הוצאה מהייבוא</button>
                </div>)}
              </div>}
              {stats.missing > 0 ? <div className="imp-warn" role="status">{`${stats.missing} שורות מסומנות דורשות תיקון לפני הייבוא`}</div> : null}
              {error ? <div className="field-error" role="alert">{error}</div> : null}
              <button type="button" className="btn btn-primary" disabled={busy || existingFailed || stats.pending.length > 0 || stats.missing > 0 || stats.ready === 0} onClick={() => void onImport()}>
                {busy ? 'שומר…' : `ייבוא ${stats.ready} פעולות`}
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

const MATCH_TEXT = { exact: 'כבר יובאה', likely: 'כנראה קיימת', possible: 'ייתכן שקיימת', none: '' } as const;

function ImportRowItem({
  planned,
  choice,
  categories,
  methods,
  problem,
  onSelect,
  onCategory,
  onPayment,
  onEdit,
}: {
  planned: PlannedRow;
  choice: RowChoice;
  categories: { id: string; name: string }[];
  methods: ReturnType<typeof choicesFor>;
  problem: string | null;
  onSelect: (selected: boolean) => void;
  onCategory: (id: string) => void;
  onPayment: (key: string) => void;
  onEdit: (change: Partial<Pick<ImportRow, 'date' | 'name'>>) => void;
}) {
  const { row, match } = planned;
  const level = match.level;
  const flags = [
    row.cardLumpSum ? 'נראה כחיוב כרטיס אשראי מסכם' : '',
    row.pending ? 'טרם נקלטה' : '',
    row.refund ? 'זיכוי' : '',
    row.currency === null ? 'מטבע לא נתמך' : '',
  ].filter(Boolean);
  const mark = choice.selected && problem ? 'incomplete' : choice.selected ? 'on' : 'off';
  return (
    <li className={`imp-row imp-${mark}`}>
      <input type="checkbox" className="imp-check" checked={choice.selected} disabled={row.currency === null || level === 'exact'} onChange={(e) => onSelect(e.target.checked)} aria-label={`ייבוא ${row.name || 'שורה'}`} />
      <div className="imp-main">
        <div className="imp-line">
          <input className="input imp-name" aria-label="שם העסק" value={row.name} maxLength={120} onChange={e => onEdit({ name: e.target.value })} />
          <Amount agorot={row.amountAgorot} className={row.type === 'income' ? 'tone-income' : 'tone-expense'} currency={row.currency ?? undefined} />
        </div>
        <div className="imp-meta muted small">
          {[formatDisplayDate(row.date), row.card ? `כרטיס ${row.card}` : '', row.issuerCategory].filter(Boolean).join(' · ')}
        </div>
        <label className="imp-col-field"><span>תאריך העסקה</span><input className="input" type="date" value={row.date} onChange={e => onEdit({ date: e.target.value })} /></label>
        {row.details && <p className="muted small">{row.details}</p>}
        {problem && <p className="field-error">{problem}</p>}
        {flags.length > 0 || level !== 'none' ? (
          <div className="imp-badges">
            {level !== 'none' ? <span className={`imp-badge imp-badge-${level}`}>{`${MATCH_TEXT[level]}${level === 'exact' ? '' : ` · ${Math.round(match.probability * 100)}%`}`}</span> : null}
            {flags.map((f) => <span key={f} className="imp-badge imp-badge-warn">{f}</span>)}
          </div>
        ) : null}
        {match.existing && level !== 'none' ? (
          <div className="imp-dup muted small">
            {`קיימת: ${match.existing.counterparty || 'ללא שם'} · ${formatDisplayDate(match.existing.date)} · ${(match.existing.amountAgorot / 100).toFixed(2)}`}
          </div>
        ) : null}
        <div className="imp-selects">
          <CategoryBubbles compact clearable items={categories} value={choice.categoryId} change={onCategory}/>
          <select aria-label="אמצעי תשלום" value={choice.paymentKey} onChange={(e) => onPayment(e.target.value)}>
            {methods.map((m) => <option key={choiceKey(m)} value={choiceKey(m)}>{choiceText(m)}</option>)}
          </select>
        </div>
      </div>
    </li>
  );
}
