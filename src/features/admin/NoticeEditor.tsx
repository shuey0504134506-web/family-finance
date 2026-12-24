import { checkNoticeDraft, emptyNoticeDraft } from './noticeDraft';
import { useState } from 'react';
import { destinations, noticeLimits, parseTemplate, type Content } from '../../../functions/notice-content.mjs';
import instructions from './Family-Finance-Messages.txt?raw';
import { NoticeContentPreview } from './NoticeContentPreview';

export function NoticeEditor({
  title,
  text,
  content,
  change,
  code,
  setCode,
}: {
  title: string;
  text: string;
  content: Content;
  change: (value: { title: string; text: string; content: Content }) => void;
  code: string | null;
  setCode: (s: string | null) => void;
}) {
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const { buttons, poll } = content;
  const update = (next: Content) => change({ title, text, content: next });
  function apply() {
    try {
      change(parseTemplate(code ?? ''));
      setCode(null);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const { content: preview = emptyNoticeDraft, error: warning } = checkNoticeDraft(content);
  return (
    <div className="stack notice-extras">
      <details>
        <summary>הנחיות ל-ChatGPT</summary>
        <p>העתיקו לצ׳אט והוסיפו במשפט מה תרצו לשלוח. את התשובה הדביקו כאן כקוד JSON.</p>
        <button
          type="button"
          className="btn btn-outline"
          onClick={async (e) => {
            const area = e.currentTarget.nextElementSibling as HTMLTextAreaElement;
            try {
              await navigator.clipboard.writeText(instructions);
              setCopied(true);
            } catch {
              area.focus();
              area.select();
              setCopied(false);
            }
          }}
        >
          {copied ? 'ההנחיות הועתקו' : 'העתקת ההנחיות'}
        </button>
        <textarea aria-label="הנחיות להעתקה ידנית" className="input" rows={4} readOnly value={instructions} />
        <a
          download="Family-Finance-Messages.txt"
          href={'data:text/plain;charset=utf-8,' + encodeURIComponent(instructions)}
        >
          הורדת קובץ ההנחיות
        </a>
      </details>
      {code !== null ? (
        <>
          <label>
            קוד ההודעה - החלה תחליף את הטיוטה
            <textarea
              dir="ltr"
              className="input"
              rows={8}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button type="button" className="btn btn-primary" onClick={apply}>
            החלה ותצוגה מקדימה
          </button>
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setCode(null);
              setError('');
            }}
          >
            חזרה ללא שינוי
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              setCode(
                text || title || buttons.length || poll
                  ? JSON.stringify({ title, text, ...content }, null, 2)
                  : '',
              )
            }
          >
            הדבקה או עריכה של קוד JSON
          </button>
          {buttons.map((b, i) => {
            const external = !Object.hasOwn(destinations, b.target);
            const edit = (target: string, label = b.label) =>
              update({ ...content, buttons: buttons.map((old, j) => (j === i ? { target, label } : old)) });
            return (
              <fieldset key={i} className="stack">
                <legend>כפתור {i + 1}</legend>
                <label>
                  כיתוב
                  <input
                    className="input"
                    maxLength={noticeLimits.buttonLabel}
                    value={b.label}
                    onChange={(e) => edit(b.target, e.target.value)}
                  />
                </label>
                <label>
                  יעד
                  <select
                    className="input"
                    value={external ? '' : b.target}
                    onChange={(e) => edit(e.target.value)}
                  >
                    {Object.entries(destinations).map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                    <option value="">קישור חיצוני</option>
                  </select>
                </label>
                {external && (
                  <input
                    aria-label="קישור חיצוני"
                    dir="ltr"
                    className="input"
                    placeholder="https://"
                    maxLength={noticeLimits.target}
                    value={b.target}
                    onChange={(e) => edit(e.target.value)}
                  />
                )}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => update({ ...content, buttons: buttons.filter((_, j) => i !== j) })}
                >
                  הסרת כפתור
                </button>
              </fieldset>
            );
          })}
          {buttons.length < noticeLimits.buttons && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => update({ ...content, buttons: [...buttons, { label: '', target: 'home' }] })}
            >
              + כפתור או קישור
            </button>
          )}
          {poll ? (
            <fieldset className="stack">
              <legend>סקר</legend>
              <label>
                שאלה
                <input
                  className="input"
                  maxLength={noticeLimits.question}
                  value={poll.question}
                  onChange={(e) => update({ buttons, poll: { ...poll, question: e.target.value } })}
                />
              </label>
              {poll.options.map((o, i) => (
                <label key={i}>
                  תשובה {i + 1}
                  <input
                    className="input"
                    maxLength={noticeLimits.option}
                    value={o}
                    onChange={(e) =>
                      update({
                        buttons,
                        poll: { ...poll, options: poll.options.map((v, j) => (j === i ? e.target.value : v)) },
                      })
                    }
                  />
                  {poll.options.length > noticeLimits.minOptions && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() =>
                        update({ buttons, poll: { ...poll, options: poll.options.filter((_, j) => i !== j) } })
                      }
                    >
                      הסרת תשובה
                    </button>
                  )}
                </label>
              ))}
              {poll.options.length < noticeLimits.maxOptions && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => update({ buttons, poll: { ...poll, options: [...poll.options, ''] } })}
                >
                  + תשובה
                </button>
              )}
              <button type="button" className="link-btn" onClick={() => update({ buttons })}>
                הסרת סקר
              </button>
            </fieldset>
          ) : (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => update({ buttons, poll: { question: '', options: ['', ''] } })}
            >
              + סקר
            </button>
          )}
          {warning && <p className="form-error">{warning}</p>}
          {(title || text || poll || buttons.length > 0) && (
            <fieldset className="stack">
              <legend>תצוגה מקדימה</legend>
              <strong>{title || 'הודעה מהמנהל'}</strong>
              <p>{text}</p>
              {!warning && <NoticeContentPreview content={preview} />}
            </fieldset>
          )}
        </>
      )}
    </div>
  );
}
