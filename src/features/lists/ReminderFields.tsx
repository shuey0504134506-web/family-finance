import { Field } from '../../components/Field';
import { todayIso } from '../../domain/dates';
import { REMIND_LABELS, validateTaskDraft, type RemindMode, type TaskDraft } from '../../domain/tasks';

export function ReminderFields({
  draft,
  errors,
  onChange,
}: {
  draft: TaskDraft;
  errors: ReturnType<typeof validateTaskDraft>;
  onChange: (draft: TaskDraft) => void;
}) {
  return (
    <>
      <div className="field">
        <label htmlFor="remind-mode">תזכורת</label>
        <select
          id="remind-mode"
          className="input"
          value={draft.remind}
          onChange={(e) => {
            const remind = e.target.value as RemindMode;
            onChange({
              ...draft,
              remind,
              remindDate: remind === 'date' && !draft.remindDate ? todayIso() : draft.remindDate,
            });
          }}
        >
          {(Object.keys(REMIND_LABELS) as RemindMode[]).map((mode) => (
            <option key={mode} value={mode}>
              {REMIND_LABELS[mode]}
            </option>
          ))}
        </select>
        <div className="field-hint">התזכורת קופצת בכניסה לאפליקציה, עד שמסמנים "בוצע".</div>
      </div>
      {draft.remind === 'date' && (
        <Field
          label="תאריך התזכורת"
          type="date"
          dir="ltr"
          value={draft.remindDate}
          onChange={(e) => onChange({ ...draft, remindDate: e.target.value })}
          error={errors.remindDate}
        />
      )}
    </>
  );
}
