import { useState, type FormEvent } from 'react';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { buildTask, validateTaskDraft, type Task, type TaskDraft } from '../../domain/tasks';
import { ReminderFields } from './ReminderFields';

export function EditTaskDialog({
  task,
  onClose,
  onSave,
  onDelete,
}: {
  task: Task;
  onClose: () => void;
  onSave: (task: Task) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState<TaskDraft>({
    title: task.title,
    remind: task.remind,
    remindDate: task.remindDate,
  });
  const [errors, setErrors] = useState<ReturnType<typeof validateTaskDraft>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateTaskDraft(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    onSave(
      buildTask(draft, {
        id: task.id,
        scope: task.scope,
        businessId: task.businessId,
        now: Date.now(),
        createdAt: task.createdAt,
        done: task.done,
      }),
    );
  };

  return (
    <Modal title="עריכת משימה" onClose={onClose}>
      <form className="settings-form" onSubmit={submit} noValidate>
        <Field
          label="משימה"
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          error={errors.title}
          autoComplete="off"
        />
        <ReminderFields draft={draft} errors={errors} onChange={setDraft} />
        <button type="submit" className="btn btn-primary">
          אישור
        </button>
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          ביטול
        </button>
        {confirmDelete ? (
          <button type="button" className="btn btn-danger" onClick={onDelete}>
            לחיצה נוספת למחיקה סופית
          </button>
        ) : (
          <button type="button" className="btn btn-danger-outline" onClick={() => setConfirmDelete(true)}>
            מחיקת המשימה
          </button>
        )}
      </form>
    </Modal>
  );
}
