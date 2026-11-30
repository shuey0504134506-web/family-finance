import { useEffect, useState } from 'react';
import { loadAdminAi, saveAdminAi, saveManagedProvider, setAiAccess, testManagedProvider, type ManagedProvider, type ReviewControls, type AdminAiInfo, type AdminUserRow } from '../../services/adminService';

const providerInfo = {
  google: { name: 'Google Gemini', limits: 'מגבלות בקשות וטוקנים לפי המודל, הפרויקט והמסלול', url: 'https://ai.google.dev/gemini-api/docs/rate-limits' },
  groq: { name: 'GroqCloud', limits: 'מגבלות בקשות וטוקנים לדקה וליום לפי המודל והארגון. תמלול נמדד גם לפי משך אודיו', url: 'https://console.groq.com/docs/rate-limits' },
  openrouter: { name: 'OpenRouter', limits: 'מגבלות בקשות לפי החשבון ומסלול המודלים החינמיים', url: 'https://openrouter.ai/docs/api-reference/limits' },
  cloudflare: { name: 'Cloudflare Workers AI', limits: 'המכסה של Cloudflare נמדדת ב-Neurons. מוני האפליקציה מודדים בקשות וטוקנים שדווחו', url: 'https://developers.cloudflare.com/workers-ai/platform/pricing/' },
  zai: { name: 'Z.AI', limits: 'מגבלות לפי המודל והחשבון במודלי Flash החינמיים', url: 'https://docs.z.ai/guides/overview/rate-limit' },
};

function ProviderCard({ config, primary, busy, run }: {
  config: ManagedProvider;
  primary: boolean;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [confirmed, setConfirmed] = useState(config.freeConfirmed);
  const [model, setModel] = useState(config.model);
  const [testMessage, setTestMessage] = useState('');
  const [key, setKey] = useState('');
  const [accountId, setAccountId] = useState(config.accountId);
  const [daily, setDaily] = useState(config.dailyLimit?.toString() ?? '');
  const [monthly, setMonthly] = useState(config.monthlyLimit?.toString() ?? '');
  const [makePrimary, setMakePrimary] = useState(primary);
  const details = providerInfo[config.provider];
  const { day, month } = config.usage;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    void run(async () => {
      await saveManagedProvider({
        provider: config.provider, enabled, freeConfirmed: confirmed, model, apiKey: key.trim(),
        accountId: accountId.trim(), primary: enabled && makePrimary,
        dailyLimit: daily === '' ? null : Number(daily),
        monthlyLimit: monthly === '' ? null : Number(monthly),
      });
      setKey('');
    });
  }

  return (
    <details className="card" open={config.enabled || undefined}>
      <summary>{details.name} · {config.enabled ? 'פעיל' : config.hasKey ? 'מושהה' : 'זמין להוספה'}{primary && config.enabled ? ' · ראשי' : ''}</summary>
      <form className="stack" onSubmit={submit}>
        <p className="muted small">{details.limits} · <a href={details.url} target="_blank" rel="noreferrer">מגבלות אצל הספק</a></p>
        <dl className="detail-list">
          <div><dt>היום</dt><dd>{day.requests ?? 0}{config.dailyLimit != null ? ` מתוך ${config.dailyLimit}` : ''} בקשות · {day.successes ?? 0} הצלחות · {day.failures ?? 0} כשלים</dd></div>
          <div><dt>החודש</dt><dd>{month.requests ?? 0}{config.monthlyLimit != null ? ` מתוך ${config.monthlyLimit}` : ''} בקשות · {(month.tokens ?? 0).toLocaleString()} טוקנים מדווחים</dd></div>
          {month.completed ? <div><dt>זמן ניסיון ממוצע</dt><dd>{((month.totalMs ?? 0) / month.completed / 1000).toFixed(1)} שניות</dd></div> : null}
          {month.inputTokens !== undefined && <div><dt>טוקני קלט מדווחים</dt><dd>{month.inputTokens.toLocaleString()}</dd></div>}
          {month.outputTokens !== undefined && <div><dt>טוקני פלט מדווחים</dt><dd>{month.outputTokens.toLocaleString()}</dd></div>}
          {month.cachedTokens !== undefined && <div><dt>טוקנים ממטמון הספק</dt><dd>{month.cachedTokens.toLocaleString()}</dd></div>}
          {Object.entries(month.models ?? {}).map(([modelId, usage]) => (
            <div key={modelId}><dt dir="ltr">{modelId}</dt><dd>{usage.completed} דיווחים · {usage.successes ?? 0} הצלחות · {usage.failures ?? 0} כשלים</dd></div>
          ))}
          {month.lastAt && <div><dt>תוצאה אחרונה</dt><dd>{month.lastStatus} · {new Date(month.lastAt).toLocaleString()}</dd></div>}
        </dl>
        <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> ספק פעיל</label>
        <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> אישרתי שהחשבון במסלול ללא חיוב</label>
        <label><input type="checkbox" checked={enabled && makePrimary} disabled={!enabled || primary} onChange={e => setMakePrimary(e.target.checked)} /> ספק ראשי לסקירה</label>
        <label>{config.hasKey ? 'החלפת מפתח API (ריק שומר את הקיים)' : 'מפתח API'}<input className="input" type="password" dir="ltr" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} /></label>
        {config.provider === 'cloudflare' && <label>Cloudflare Account ID<input className="input" dir="ltr" value={accountId} onChange={e => setAccountId(e.target.value)} /></label>}
        <label>מודל מועדף<select className="input" dir="ltr" value={model} onChange={e => setModel(e.target.value)}>
          <option value="auto">Auto</option>
          {config.models.map(choice => <option key={choice}>{choice}</option>)}
        </select></label>
        <label>תקרת בקשות יומית באפליקציה<input className="input" type="number" min="0" max="1000000" placeholder="ללא תקרה נוספת" value={daily} onChange={e => setDaily(e.target.value)} /></label>
        <label>תקרת בקשות חודשית באפליקציה<input className="input" type="number" min="0" max="1000000" placeholder="ללא תקרה נוספת" value={monthly} onChange={e => setMonthly(e.target.value)} /></label>
        <button className="btn btn-secondary" type="submit" disabled={busy}>שמירת ספק</button>
        {config.enabled && <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => void run(async () => {
          setTestMessage('');
          const result = await testManagedProvider(config.provider);
          setTestMessage(result.status === 200 ? `הספק השיב בהצלחה · ${result.model}` : `הספק דחה את בקשת הבדיקה · HTTP ${result.status}`);
        })}>בדיקת חיבור עם בקשת דמה</button>}
        {testMessage && <p role="status">{testMessage}</p>}
      </form>
    </details>
  );
}

/** סקירת AI: מפתח, מכסות, כיבוי כללי, ומי מורשה להשתמש. כל ההגבלות נאכפות בשרת. */
export function AiAdminSection({ users }: { users: AdminUserRow[] }) {
  const [info, setInfo] = useState<AdminAiInfo | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [controls, setControls] = useState<ReviewControls | null>(null);
  const [perUser, setPerUser] = useState('');
  const [global, setGlobal] = useState('');
  const [search, setSearch] = useState('');

  const load = () => {
    setError('');
    return loadAdminAi()
      .then((r) => {
        setInfo(r);
        setPrompt(r.reviewPrompt ?? '');
        setControls(r.reviewControls ?? null);
        setPerUser(String(r.perUserDaily));
        setGlobal(String(r.globalDaily));
      })
      .catch(() => setError('לא הצלחנו לטעון את הגדרות ה-AI. ייתכן שפונקציות השרת עדיין לא עודכנו.'));
  };
  useEffect(() => { void load(); }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (caught) {
      const message = (caught as { message?: string })?.message;
      setError(message && !/internal/i.test(message) ? message : 'הפעולה נכשלה. יש לנסות שוב.');
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = () =>
    run(async () => {
      await saveAdminAi({
        perUserDaily: Number(perUser),
        globalDaily: Number(global),
      });
    });

  if (!info) {
    return error ? (
      <div className="stack">
        <div className="form-error" role="alert">{error}</div>
        <button type="button" className="btn btn-secondary" onClick={load}>ניסיון חוזר</button>
      </div>
    ) : (
      <p className="muted small" role="status">טוען…</p>
    );
  }

  const access = new Set(info.accessUids);
  const q = search.trim().toLowerCase();
  const shown = users.filter((u) => !q || u.email.toLowerCase().includes(q));

  return (
    <div className="stack">
      <dl className="detail-list">
        <div><dt>מפתח API</dt><dd>{info.hasKey ? `מוגדר (…${info.keyHint})` : 'לא הוגדר'}</dd></div>
        <div><dt>מורשים</dt><dd>{info.accessUids.length}</dd></div>
        <div><dt>שאלות שנשאלו היום</dt><dd>{`${info.usedToday} מתוך ${info.globalDaily}`}</dd></div>
        <div><dt>החודש: שאלות וטוקנים</dt><dd>{`${info.monthQuestions ?? 0} · ${(info.monthTokens ?? 0).toLocaleString('en-US')}`}</dd></div>
        {info.reviewRoutes && <div><dt>החודש: מענה מקומי בשרת ופגיעות במטמון</dt><dd>{info.reviewRoutes.local ?? 0} מקומי · {info.reviewRoutes.cache ?? 0} מטמון</dd></div>}
        {info.last && (
          <div>
            <dt>השאלה האחרונה (אבחון)</dt>
            <dd dir="ltr">
              {info.last.error
                ? `ERROR · ${info.last.error}`
                : `${info.last.finish || '?'} · prompt ${(info.last.promptTokens ?? 0).toLocaleString('en-US')} · thinking ${(info.last.thoughtTokens ?? 0).toLocaleString('en-US')} · output ${(info.last.outputTokens ?? 0).toLocaleString('en-US')} · ${info.last.answerChars ?? 0} chars · ${((info.last.ms ?? 0) / 1000).toFixed(1)}s`}
            </dd>
          </div>
        )}
      </dl>

      <h3 className="subhead">ספקים ומכסות</h3>
      <p className="muted small">הנתונים נספרים מהפעלת המעקב וכוללים ניסיונות וגיבויים מהאפליקציה. מכסות החשבון אצל הספק עשויות לכלול גם שימוש מחוץ לאפליקציה. ערך ריק משאיר את התקרה ללא הגבלה נוספת, ו-0 חוסם בקשות.</p>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={load}>רענון נתוני שימוש</button>
      {info.providers?.map(config => <ProviderCard key={JSON.stringify([config.provider, config.enabled, config.freeConfirmed, config.model, config.accountId, config.dailyLimit, config.monthlyLimit, config.hasKey, info.primaryProvider])}
        config={config} primary={info.primaryProvider === config.provider} busy={busy} run={run} />)}
      {!info.providers && <p role="status">הגדרות ספקים יהיו זמינות לאחר עדכון פונקציות השרת.</p>}
      {controls && <details className="card">
        <summary>חיסכון במכסת סקירה</summary>
        <form className="stack" onSubmit={e => {
          e.preventDefault();
          void run(() => saveAdminAi({ reviewControls: controls }));
        }}>
          <label><input type="checkbox" checked={controls.cacheEnabled} onChange={e => setControls({ ...controls, cacheEnabled: e.target.checked })} /> מטמון תשובות קצר בזיכרון השרת</label>
          <label>מספר פניות מרבי לספקים בשאלה אחת<input className="input" type="number" required min={1} max={12} value={controls.maxProviderRequests || ''} onChange={e => setControls({ ...controls, maxProviderRequests: Number(e.target.value) })} /></label>
          <label>תקרת טוקני פלט לבקשה<input className="input" type="number" required min={256} max={8192} value={controls.maxOutputTokens || ''} onChange={e => setControls({ ...controls, maxOutputTokens: Number(e.target.value) })} /></label>
          <button type="submit" className="btn btn-secondary" disabled={busy}>שמירת מגבלות סקירה</button>
        </form>
      </details>}
      {info.reviewPrompt !== undefined && <details className="card">
        <summary>פרומפט סקירת AI</summary>
        <label>הנחיות לספקי הסקירה<textarea className="input" rows={12} maxLength={12000} value={prompt} onChange={e => setPrompt(e.target.value)} /></label>
        <p className="muted small">ההנחיות חלות על הסקירה אצל ספקים חיצוניים. שמירת שדה ריק מחזירה את ברירת המחדל.</p>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(() => saveAdminAi({ reviewPrompt: prompt }))}>שמירת פרומפט</button>
      </details>}
      <label className="field-label" htmlFor="ai-user">מכסה יומית למשתמש (שאלות)</label>
      <input id="ai-user" className="input" inputMode="numeric" value={perUser} onChange={(e) => setPerUser(e.target.value)} />
      <label className="field-label" htmlFor="ai-global">תקרה יומית לכל המשתמשים ביחד</label>
      <input id="ai-global" className="input" inputMode="numeric" value={global} onChange={(e) => setGlobal(e.target.value)} />
      <div className="form-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveSettings()}>שמירת הגדרות</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(() => saveAdminAi({ enabled: !info.enabled }))}>
          {info.enabled ? 'כיבוי כללי של ה-AI' : 'הפעלה מחדש'}
        </button>
      </div>
      {!info.enabled && <p className="muted small">ה-AI כבוי כרגע לכולם.</p>}
      {error && <div className="form-error" role="alert">{error}</div>}

      <p className="muted small">
        הצריכה לפי משתמש נרשמת בכל שאלה (שאלות וטוקנים), כך שאפשר לדעת מי גרם לעלות. אם בעתיד תעבור לתעריף בתשלום, מחירי הטוקנים נקבעים לפי מחירון הספק של המודל.
      </p>
      <h3 className="subhead">מי מורשה</h3>
      <input className="input" aria-label="חיפוש חשבון לפי אימייל" placeholder="חיפוש לפי אימייל" value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="ai-saved">
        {shown.map((u) => (
          <li key={u.uid} className="ai-saved-row">
            <span className="ai-saved-main">
              {u.email}
              {info.usage?.[u.uid] && (
                <span className="muted small">
                  {` · היום ${info.usage[u.uid].today} · החודש ${info.usage[u.uid].month} שאלות, ${info.usage[u.uid].monthTokens.toLocaleString('en-US')} טוקנים · סך הכול ${info.usage[u.uid].total}`}
                </span>
              )}
            </span>
            <button
              type="button"
              className={`btn btn-small ${access.has(u.uid) ? 'btn-primary' : 'btn-secondary'}`}
              disabled={busy}
              aria-pressed={access.has(u.uid)}
              onClick={() => void run(() => setAiAccess(u.uid, !access.has(u.uid)))}
            >
              {access.has(u.uid) ? 'מורשה' : 'ללא גישה'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
