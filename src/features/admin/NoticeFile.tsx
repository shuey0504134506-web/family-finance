import { useState } from 'react';
import { downloadAttachment, type FileInfo } from '../../services/noticeAttachments';
import { suppressLock } from '../../services/lockSuppress';
export function FilePicker({ file, choose, busy }: { file?: File; choose: (file?: File) => void; busy: boolean }) {
  const [error, set] = useState(false);
  return (
    <div className="notice-file">
      <label>
        צירוף קובץ · PDF, JPG או PNG עד 700 ק״ב
        <input
          type="file"
          disabled={busy}
          accept="application/pdf,image/png,image/jpeg"
          onClick={() => suppressLock()}
          onChange={(e) => {
            const input = e.target.files?.[0];
            e.target.value = '';
            if (!input) return;
            const invalid =
              input.size > 700 * 1024 ||
              !input.size ||
              !['application/pdf', 'image/png', 'image/jpeg'].includes(input.type);
            set(invalid);
            choose(invalid ? undefined : input);
          }}
        />
      </label>
      {file && (
        <button type="button" className="link-btn" disabled={busy} onClick={() => choose()}>
          {file.name} · הסרה
        </button>
      )}
      {error && <p role="alert">בדקו את סוג הקובץ ואת הגודל שלו.</p>}
    </div>
  );
}
export function NoticeDownload({ file }: { file: FileInfo }) {
  const [busy, wait] = useState(false);
  const [message, notify] = useState('');
  async function save() {
    if (busy) return;
    wait(true);
    notify('');
    try {
      if (!(await downloadAttachment(file.id))) return;
      notify('הקובץ הועבר להורדה.');
    } catch {
      notify('לא ניתן להוריד את הקובץ. בדקו את החיבור ונסו שוב.');
    } finally {
      wait(false);
    }
  }
  return (
    <div className="notice-file">
      <button type="button" className="link-btn" disabled={busy} onClick={() => void save()}>
        הורדת קובץ · <bdi>{file.name}</bdi>
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
