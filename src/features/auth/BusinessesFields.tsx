import { Field } from '../../components/Field';
import { MAX_SPACE_NAME } from '../../domain/spaces';

/** עסקים נוספים, לפי בחירה. שמות העסק הראשון ומשק הבית מופיעים יחד בטופס. */
export function AdditionalBusinessesFields({
  extras,
  onExtras,
}: {
  extras: string[];
  onExtras: (value: string[]) => void;
}) {
  const setAt = (index: number, value: string) => onExtras(extras.map((x, i) => (i === index ? value : x)));
  return (
    <>
      {extras.map((name, index) => (
        <div key={index} className="inline-add">
          <Field
            label={`עסק נוסף ${index + 1}`}
            value={name}
            maxLength={MAX_SPACE_NAME}
            onChange={(e) => setAt(index, e.target.value)}
            autoComplete="off"
          />
          <button type="button" className="btn btn-secondary" onClick={() => onExtras(extras.filter((_, i) => i !== index))}>
            הסרת השדה
          </button>
        </div>
      ))}
      {extras.length < 8 && (
        <button type="button" className="btn btn-secondary" onClick={() => onExtras([...extras, ''])}>
          הוספת עסק נוסף
        </button>
      )}
    </>
  );
}

export function HouseholdNameField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Field
      label="שם משק הבית (לא חובה)"
      value={value}
      maxLength={MAX_SPACE_NAME}
      onChange={event => onChange(event.target.value)}
      autoComplete="off"
      hint='למשל "משפחת כהן" או "הבית שלי". אפשר לשנות בהגדרות.'
    />
  );
}

export function BusinessesFields({
  householdName,
  onHouseholdName,
  extras,
  onExtras,
}: {
  householdName: string;
  onHouseholdName: (value: string) => void;
  extras: string[];
  onExtras: (value: string[]) => void;
}) {
  return <>
    <AdditionalBusinessesFields extras={extras} onExtras={onExtras} />
    <HouseholdNameField value={householdName} onChange={onHouseholdName} />
  </>;
}
