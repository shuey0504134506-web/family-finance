import { useId } from 'react';
import { destinations, noticeLimits, type Content, type NoticeButton } from '../../../functions/notice-content.mjs';
import './noticeTemplate.css';

export function ManualNoticeEditor({ draft, change }: { draft: Content; change: (next: Content) => void }) {
  const uid = useId();
  const { buttons, poll } = draft;
  const setButtons = (next: NoticeButton[]) => change({ ...draft, buttons: next });
  const setPoll = (next: Content['poll']) => change({ ...draft, poll: next });
  const setButton = (index: number, next: NoticeButton) =>
    setButtons(buttons.map((button, i) => i === index ? next : button));

  return <details className="notice-template">
    <summary>עריכת כפתורים וסקר</summary>
    <div className="stack">
      {buttons.map((button, index) => {
        const internal = Object.hasOwn(destinations, button.target);
        return <fieldset key={index} className="stack notice-draft-group">
          <legend>{`כפתור ${index + 1}`}</legend>
          <label className="stack">כיתוב הכפתור
            <input className="input" maxLength={noticeLimits.buttonLabel} value={button.label}
              onChange={event => setButton(index, { ...button, label: event.target.value })} />
          </label>
          <div className="stack">
            <label htmlFor={`${uid}-target-${index}`}>יעד הכפתור</label>
            <select id={`${uid}-target-${index}`} className="input" value={internal ? button.target : 'external'}
              onChange={event => setButton(index, { ...button, target: event.target.value === 'external' ? '' : event.target.value })}>
              {Object.entries(destinations).map(([target, label]) => <option key={target} value={target}>{label}</option>)}
              <option value="external">קישור חיצוני</option>
            </select>
          </div>
          {!internal && <label className="stack">קישור HTTPS
            <input className="input" dir="ltr" inputMode="url" maxLength={noticeLimits.target}
              value={button.target} onChange={event => setButton(index, { ...button, target: event.target.value })} />
          </label>}
          <button className="btn btn-outline" type="button" onClick={() => setButtons(buttons.filter((_, i) => i !== index))}>
            הסרת כפתור
          </button>
        </fieldset>;
      })}
      <button className="btn btn-outline" type="button" disabled={buttons.length >= noticeLimits.buttons}
        onClick={() => setButtons([...buttons, { label: '', target: 'home' }])}>הוספת כפתור</button>
      {poll ? <fieldset className="stack notice-draft-group">
        <legend>סקר להודעה</legend>
        <label className="stack">שאלת הסקר
          <input className="input" maxLength={noticeLimits.question} value={poll.question}
            onChange={event => setPoll({ ...poll, question: event.target.value })} />
        </label>
        {poll.options.map((answer, index) => <div className="stack" key={index}>
          <label className="stack">{`תשובה ${index + 1}`}
            <input className="input" maxLength={noticeLimits.option} value={answer} onChange={event => {
              const value = event.target.value;
              setPoll({ ...poll, options: poll.options.map((option, i) => i === index ? value : option) });
            }} />
          </label>
          {poll.options.length > noticeLimits.minOptions &&
            <button className="btn btn-outline" type="button" onClick={() => setPoll({
              ...poll, options: poll.options.filter((_, i) => i !== index),
            })}>הסרת תשובה</button>}
        </div>)}
        <button className="btn btn-outline" type="button" disabled={poll.options.length >= noticeLimits.maxOptions}
          onClick={() => setPoll({ ...poll, options: [...poll.options, ''] })}>הוספת תשובה</button>
        <button className="btn btn-outline" type="button" onClick={() => setPoll(undefined)}>הסרת הסקר</button>
      </fieldset> : <button className="btn btn-outline" type="button"
        onClick={() => setPoll({ question: '', options: Array<string>(noticeLimits.minOptions).fill('') })}>הוספת סקר</button>}
    </div>
  </details>;
}
