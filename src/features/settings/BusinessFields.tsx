import { useEffect, useState } from 'react';
import { useBusinessLogo } from '../../hooks/useBusinessLogo';
import { saveLogo } from '../../services/logoService';
import { LogoControl } from './LogoControl';
import { Field } from '../../components/Field';
import { validateSpaceName } from '../../domain/spaces';

/** שדה שם שנשמר אוטומטית ביציאה מהשדה, אם השם תקין ושונה. שם לא תקין חוזר לערך השמור. */
export function NameField({
  label,
  value,
  fieldLabel,
  onSave,
}: {
  label: string;
  value: string;
  fieldLabel: string;
  onSave: (name: string) => void;
}) {
  const [text, setText] = useState(value);
  const [error, setError] = useState('');

  // עדכון משמכשיר אחר (או אחרי שמירה) מתעדכן בשדה.
  useEffect(() => setText(value), [value]);

  const commit = () => {
    const problem = validateSpaceName(text, fieldLabel);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    if (text.trim() !== value.trim()) onSave(text.trim());
  };

  return (
    <Field
      label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      error={error || undefined}
      autoComplete="off"
    />
  );
}

/** לוגו של עסק קיים: משתנה ונשמר מיד. */
export function BusinessLogo({
  uid,
  businessId,
  onFail,
}: {
  uid: string;
  businessId: string;
  onFail: () => void;
}) {
  const logo = useBusinessLogo(uid, businessId);
  const [local, setLocal] = useState<string | null | undefined>(undefined);
  const shown = local === undefined ? logo : local;
  useEffect(() => setLocal(undefined), [logo]);
  return (
    <LogoControl
      data={shown}
      onChange={(data) => {
        setLocal(data);
        saveLogo(uid, businessId, data).catch(onFail);
      }}
    />
  );
}
