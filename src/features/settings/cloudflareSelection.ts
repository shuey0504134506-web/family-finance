import { isCloudflareAccountId } from '../../domain/cloudflareAccount';

export type AccountChoice = { id: string; name: string };
export type Selection = {
  id: string;
  choices: readonly AccountChoice[];
  manual: boolean;
  error: string;
};
export const initialCloudflareSelection: Selection = { id: '', choices: [], manual: false, error: '' };

export class CloudflareSelectionError extends Error {}

export function cloudflareSelectionPayload(key: string | null | undefined, selection: Selection) {
  if (!key) return {};
  const id = selection.id.trim();
  if (selection.manual) {
    if (!isCloudflareAccountId(id)) throw new CloudflareSelectionError('מזהה החשבון צריך להכיל 32 תווים הקסדצימליים.');
  } else if (selection.choices.length && !selection.choices.some((choice) => choice.id === id)) {
    throw new CloudflareSelectionError('בחרו את חשבון Cloudflare לחיבור ולחצו על אישור.');
  } else if (!id) {
    return {};
  }
  if (!isCloudflareAccountId(id)) throw new CloudflareSelectionError('מזהה החשבון צריך להכיל 32 תווים הקסדצימליים.');
  return { cloudflareAccountId: id };
}

export function recoverCloudflareSelection(cause: unknown, current: Selection): Selection | undefined {
  if (cause instanceof CloudflareSelectionError) return { ...current, error: cause.message };
  if (!cause || typeof cause !== 'object') return;
  const { code, details } = cause as { code?: unknown; details?: { reason?: unknown; accounts?: unknown } };
  if (code !== 'functions/invalid-argument' || !details) return;
  if (details.reason === 'choose') {
    const unique = new Map<string, AccountChoice>();
    if (Array.isArray(details.accounts)) {
      for (const entry of details.accounts.slice(0, 50)) {
        if (isCloudflareAccountId(entry?.id)) {
          unique.set(entry.id, { id: entry.id, name: typeof entry.name === 'string' ? entry.name.slice(0, 80) : '' });
        }
      }
    }
    if (unique.size) return {
      id: '', choices: [...unique.values()], manual: false,
      error: 'בחרו את חשבון Cloudflare לחיבור ולחצו על אישור.',
    };
  } else if (details.reason === 'workers') {
    return { ...current, error: 'בדקו שהמפתח שייך לחשבון ושיש לו הרשאת Workers AI Read.' };
  } else if (details.reason === 'id') {
    return { ...current, manual: true, error: 'מזהה החשבון צריך להכיל 32 תווים הקסדצימליים.' };
  } else if (details.reason !== 'discovery') {
    return;
  }
  return { ...initialCloudflareSelection, manual: true, error: 'לא זיהינו את החשבון. הדביקו את מזהה החשבון או צרו מפתח בקישור למעלה.' };
}
