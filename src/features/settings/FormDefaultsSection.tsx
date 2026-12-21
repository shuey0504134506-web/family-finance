import {ChoiceSelector} from '../../components/ChoiceSelector';
import { useState } from 'react';
import { CURRENCY_CODES, CURRENCY_NAMES, CURRENCY_SYMBOLS, getCurrency, type CurrencyCode } from '../../domain/currency';
import { choiceKey, choiceText, choicesFor, parseChoiceKey } from '../../domain/payment';
import type { Scope, TransactionType } from '../../domain/types';
import { hiddenMethods, useCustomMethods } from '../../hooks/useCustomMethods';
import { defaultsKey, readFormDefaults, writeFormDefaults, type FormDefaults } from '../../services/formDefaults';
import { useReadyAuth } from '../auth/AuthContext';

const CASES: ReadonlyArray<{ scope: Scope; type: TransactionType; title: string }> = [
  { scope: 'household', type: 'income', title: 'הכנסה במשק הבית' },
  { scope: 'household', type: 'expense', title: 'הוצאה במשק הבית' },
  { scope: 'business', type: 'income', title: 'הכנסה בעסק' },
  { scope: 'business', type: 'expense', title: 'הוצאה בעסק' },
];

/**
 * ברירות מחדל לטופס ההוספה (מטבע וצורת תשלום), בנפרד להכנסה והוצאה ולעסק ולמשק הבית,
 * ברירות המחדל נשמרות במכשיר הזה. אמצעי תשלום אישיים מוסיפים ומוחקים בטופס עצמו.
 */
export function FormDefaultsSection() {
  const { user } = useReadyAuth();
  const custom = useCustomMethods(user.uid);
  const [defaults, setDefaults] = useState<FormDefaults>(readFormDefaults);
  const change = (next: FormDefaults) => {
    setDefaults(next);
    writeFormDefaults(next);
    for (const type of ['expense','income'] as const) {
      const key = defaultsKey('household', type);
      if (defaults[key]?.payment !== next[key]?.payment) {
        void import('../../services/phoneDefaults').then(({syncPhoneDefaults}) => syncPhoneDefaults(user.uid, type)).catch(() => undefined);
      }
    }
  };

  return (
    <div className="settings-form">
      {CASES.map(({ scope, type, title }) => {
        const k = defaultsKey(scope, type);
        const entry = defaults[k] ?? {};
        const options = choicesFor(type, custom[type], undefined, hiddenMethods(user.uid, type));
        const paymentKey = entry.payment && options.some((o) => choiceKey(o) === choiceKey(entry.payment!)) ? choiceKey(entry.payment) : !entry.payment && options.some(o => o.method === 'cash') ? 'cash' : '';
        return (
          <details key={k} className="defaults-block">
            <summary className="subhead">{title}</summary>
            <div className="field">
              <ChoiceSelector bubbles label={type==='income'?'צורת הכנסה':'צורת תשלום'} value={paymentKey}
                options={options.map(o=>choiceKey(o))} render={key=>choiceText(parseChoiceKey(key))}
                onChange={key=>change({...defaults,[k]:{...entry,payment:parseChoiceKey(key)}})}/>
            </div>
            <div className="field">
              <ChoiceSelector<CurrencyCode> bubbles label="מטבע" value={entry.currency??getCurrency()} options={CURRENCY_CODES}
                render={code=><>{CURRENCY_SYMBOLS[code]} {CURRENCY_NAMES[code]} ({code})</>}
                onChange={currency=>change({...defaults,[k]:{...entry,currency}})}/>
            </div>
          </details>
        );
      })}
      <div className="field-hint">
        הערכים האלה נבחרים מראש בכל פעולה חדשה. נשמרים במכשיר הזה בלבד. התאריך תמיד היום (או החודש שבו אתה נמצא).
      </div>
    </div>
  );
}
