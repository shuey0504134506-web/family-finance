import { useRef, useState } from 'react';
import { suppressLock } from '../../services/lockSuppress';
import { Modal } from '../../components/Modal';
import { MAX_ATTACHMENTS } from '../../domain/attachment';
import { fileToAttachment } from '../../services/attachmentImage';
import { saveImage } from '../../native/saveFile';

/** צירוף תמונות (קבלה, תלוש) לפעולה: הוספה מהמצלמה או מהגלריה, תצוגה מוגדלת והסרה. */
export function AttachmentsField({
  images,
  onChange,
  processing,
  setProcessing,
  loading,
  failed,
  isIncome,
}: {
  images: string[];
  onChange: (images: string[] | ((previous: string[]) => string[])) => void;
  processing: boolean;
  setProcessing: (value: boolean) => void;
  loading: boolean;
  failed: boolean;
  /** הכנסה: "תלוש או אסמכתה". הוצאה: "קבלה או חשבונית". */
  isIncome: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [viewing, setViewing] = useState<number | null>(null);
  const full = images.length >= MAX_ATTACHMENTS;

  const download = async (index: number) => {
    const src = images[index];
    if (!src) return;
    setError('');
    try {
      await saveImage(`${isIncome ? 'asmachta' : 'receipt'}-${index + 1}`, src);
    } catch {
      setError('לא הצלחנו לשמור את התמונה.');
    }
  };

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    const selected = Array.from(files).slice(0, MAX_ATTACHMENTS - images.length);
    setProcessing(true);
    for (const file of selected) {
      try {
        const image = await fileToAttachment(file);
        onChange(previous => previous.length < MAX_ATTACHMENTS ? [...previous, image] : previous);
      } catch {
        setError('לא הצלחנו להשתמש באחד הקבצים. יש לבחור תמונה (JPG, PNG או WebP).');
      }
    }
    setProcessing(false);
  };

  return (
    <div className="field attachments">
      <span className="field-label">{isIncome ? 'תלוש או אסמכתה (תמונה, לא חובה)' : 'קבלה או חשבונית (תמונה, לא חובה)'}</span>
      {loading ? (
        <div className="muted small" role="status">
          טוען תמונות…
        </div>
      ) : failed ? (
        <div className="field-error" role="alert">
          לא הצלחנו לטעון את התמונות השמורות. יש לבדוק את החיבור. השינויים בתמונות לא יישמרו עכשיו.
        </div>
      ) : (
        <>
          {images.length > 0 && (
            <ul className="att-grid">
              {images.map((src, i) => (
                <li key={i}>
                  <button type="button" className="att-thumb" onClick={() => setViewing(i)} aria-label={`הצגת תמונה ${i + 1}`}>
                    <img src={src} alt="" />
                  </button>
                  <button
                    type="button"
                    className="att-remove"
                    aria-label={`הסרת תמונה ${i + 1}`}
                    onClick={() => onChange(previous => previous.filter((_, j) => j !== i))}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {processing ? <span role="status">מעבד תמונות…</span> : full ? (
            <div className="muted small">הגעת למקסימום ({MAX_ATTACHMENTS} תמונות)</div>
          ) : (
            <div className="att-actions">
              <button type="button" className="btn btn-secondary" onClick={() => { suppressLock(); camera.current?.click(); }}>
                צילום עכשיו
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => { suppressLock(); input.current?.click(); }}>
                בחירה מהמכשיר
              </button>
            </div>
          )}
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              void onFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              void onFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </>
      )}
      {error && (
        <div className="field-error" role="alert">
          {error}
        </div>
      )}
      {viewing !== null && images[viewing] && (
        <Modal title="תמונה מצורפת" onClose={() => setViewing(null)}>
          <img className="att-full" src={images[viewing]} alt="" />
          <div className="stack attachment-modal-actions">
          <button type="button" className="btn btn-primary" onClick={() => void download(viewing)}>
            שמירה במכשיר
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setViewing(null)}>
            סגירה
          </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
