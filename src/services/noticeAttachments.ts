import { httpsCallable, getFunctions } from 'firebase/functions';
import { app, auth } from '../firebase/config';
import { saveToDownloads } from '../native/fileSaver';
import { saveBrowserBlob } from '../native/saveFile';

export type FileInfo = { id: string; name: string };
export type Payload = { name: string; mime: string; data: string };
export function filePayload(file?: File): Promise<Payload | null> {
  if (!file) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () => reject(Error('file'));
    reader.onload = () =>
      resolve({ name: file.name, mime: file.type, data: String(reader.result).split(',')[1]! });
    reader.readAsDataURL(file);
  });
}

export function restoreAttachment(file: Payload | null) {
  if (file) return new File([decodeAttachment(file)], file.name, { type: file.mime });
}
function decodeAttachment(file: Payload) {
  return Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
}
export async function downloadAttachment(id: string) {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  const { data } = await httpsCallable<unknown, Payload>(
    getFunctions(app, 'europe-west1'),
    'downloadNoticeFile',
  )({ id });
  if (auth.currentUser?.uid !== uid) return false;
  if (await saveToDownloads(data.name, data.data, data.mime, true)) return true;
  return (
    (await saveBrowserBlob(new Blob([decodeAttachment(data)], { type: data.mime }), data.name)) !== 'cancelled'
  );
}
