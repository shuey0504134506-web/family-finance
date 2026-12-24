import { Capacitor } from '@capacitor/core';
import { suppressLock } from '../services/lockSuppress';
import { tr } from '../i18n/translate';

const prefix = 'data:image/jpeg;base64,';
const MAX_IMAGES = 30;

function jpegPayloads(images: readonly string[]) {
  if (!images.length || images.length > MAX_IMAGES) throw Error('invalid-images');
  return images.map(image => {
    if (!image.startsWith(prefix) || image.length > 2_000_000) throw Error('invalid-image');
    const payload = image.slice(prefix.length);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) throw Error('invalid-image');
    return payload;
  });
}

/** Native WebViews may not expose navigator.share. Use one file per image
 * through the platform share sheet, only after the user selects Share. */
export async function shareDevelopmentNotes(text: string, images: readonly string[]) {
  const payloads = jpegPayloads(images);
  suppressLock();
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    if (!(await Share.canShare()).value) throw Error('share-unavailable');
    // A receiving app can read a shared URI after the share sheet closes.
    // Prune only our own expired directories on future shares.
    try {
      const { files: stale } = await Filesystem.readdir({ path: 'exports', directory: Directory.Cache });
      for (const entry of stale) {
        if (entry.type === 'directory' && /^development-[0-9a-f-]{36}$/i.test(entry.name)
          && entry.mtime > 0 && Date.now() - entry.mtime > 3600000) {
          await Filesystem.rmdir({ path: 'exports/' + entry.name, directory: Directory.Cache, recursive: true }).catch(() => undefined);
        }
      }
    } catch { /* first export or cache unavailable */ }
    const folder = 'exports/development-' + crypto.randomUUID();
    const files: string[] = [];
    try {
      for (const [index, data] of payloads.entries()) {
        const result = await Filesystem.writeFile({
          directory: Directory.Cache,
          path: folder + '/screen-' + (index + 1) + '.jpg',
          data,
          recursive: true,
        });
        files.push(result.uri);
      }
    } catch (error) {
      await Filesystem.rmdir({ path: folder, directory: Directory.Cache, recursive: true }).catch(() => undefined);
      throw error;
    }
    await Share.share({ text, files, dialogTitle: tr('שיתוף הערות לפיתוח') });
    return;
  }
  const files = payloads.map((payload, index) => {
    const bytes = Uint8Array.from(atob(payload), char => char.charCodeAt(0));
    return new File([bytes], 'screen-' + (index + 1) + '.jpg', { type: 'image/jpeg' });
  });
  if (!navigator.canShare?.({ files })) throw Error('share-unavailable');
  await navigator.share({ text, files });
}
