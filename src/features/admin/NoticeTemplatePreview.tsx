import { useState } from 'react';
import { destinations, MAX_TEMPLATE_LENGTH, parseTemplate, type NoticeTemplate } from '../../../functions/notice-content.mjs';
import { useLang } from '../../i18n/useLang';
import { tr } from '../../i18n/translate';
import instructions from './Family-Finance-Messages.txt?raw';
import '../notifications/notifications.css';
import './noticeTemplate.css';

type Check = { template: NoticeTemplate } | { error: string };

export function NoticePreview({ template }: { template: NoticeTemplate }) {
  return <section className="card stack notice-template-card" aria-label={tr('תצוגה מקדימה')}>
    {template.title ? <strong translate="no">{template.title}</strong> : <strong>הודעה מהמנהל</strong>}
    <p className="notification-body" translate="no">{template.text}</p>
    {template.content.buttons.length > 0 && <div className="stack notice-links">
      {template.content.buttons.map(({ target, label }, index) => <span className={'btn btn-' + (index ? 'outline' : 'primary')}
        key={index} translate="no">
        <span>{label}{!Object.hasOwn(destinations, target) && <small dir="ltr">{new URL(target).host} ↗</small>}</span>
      </span>)}
    </div>}
    {template.content.poll && <div className="stack notice-links">
      <strong translate="no">{template.content.poll.question}</strong>
      {template.content.poll.options.map(option => <button key={option} type="button" className="btn btn-outline"
        disabled translate="no">{option}</button>)}
    </div>}
  </section>;
}

export function NoticeTemplatePreview({ onUse }: { onUse?: (template: NoticeTemplate) => void }) {
  useLang();
  const [source, setSource] = useState('');
  const [check, setCheck] = useState<Check | null>(null);
  function validate() {
    try { setCheck({ template: parseTemplate(source) }); }
    catch (error) { setCheck({ error: error instanceof Error ? error.message : 'קוד JSON לא תקין' }); }
  }

  return <details className="notice-template">
    <summary>תצוגת JSON לבדיקה בלבד</summary>
    <div className="stack">
      <p>{onUse ? 'אפשר להעתיק את הכותרת, ההודעה, הכפתורים והסקר לטופס לפני השליחה.' :
        'התצוגה לא משנה את טופס השליחה ולא שולחת הודעה.'}</p>
      <a download="Family-Finance-Messages.txt" href={'data:text/plain;charset=utf-8,' + encodeURIComponent(instructions)}>
        הורדת קובץ ההנחיות
      </a>
      <label className="stack">קוד ההודעה
        <textarea className="input" dir="ltr" rows={7} maxLength={MAX_TEMPLATE_LENGTH} value={source}
          onChange={event => { setSource(event.target.value); setCheck(null); }} />
      </label>
      <button className="btn btn-outline" type="button" disabled={!source.trim()} onClick={validate}>בדיקה ותצוגה מקדימה</button>
      {check && ('error' in check ? <p role="alert">{tr(check.error)}</p> : <>
        <NoticePreview template={check.template} />
        {onUse && <button className="btn btn-outline" type="button" onClick={() => onUse(check.template)}>העתקה לטופס</button>}
      </>)}
    </div>
  </details>;
}
