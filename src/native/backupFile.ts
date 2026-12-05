import { Capacitor } from '@capacitor/core';
import { suppressLock } from '../services/lockSuppress';
import { saveToDownloads } from './fileSaver';

/** Native backups always use a new name. Older versions of the plugin also receive
 * a unique name, so neither the Downloads nor Documents fallback overwrites a backup.
 * Browser downloads cannot confirm that the user actually saved the file. */
export async function saveBackupFile(filename: string, content: string): Promise<{ location: string; confirmed: boolean }> {
  if (Capacitor.isNativePlatform()) {
    filename = filename.replace(/\.json$/i, '') + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomUUID() + '.json';
    const path = await saveToDownloads(filename, content, 'application/json');
    if (path) return { location: path, confirmed: true };
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    // חלון הרשאה של המערכת מוציא את האפליקציה לרקע לרגע; זו לא עזיבה.
    suppressLock();
    try {
      await Filesystem.requestPermissions();
    } catch {
      // באנדרואיד 11 ומעלה אין צורך בהרשאה לקבצים שהאפליקציה יצרה
    }
    await Filesystem.writeFile({
      path: filename,
      data: content,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return { location: 'Documents/' + filename, confirmed: true };
  }
  suppressLock();
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { location: filename, confirmed: false };
}
