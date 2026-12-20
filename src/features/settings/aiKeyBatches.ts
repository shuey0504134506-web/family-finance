type KeyPatch = Record<string, string | null>;
type SavedBatch = { revision: number; enabled: boolean };

/** Save independent provider edits before running Cloudflare's account check. */
export async function saveAiKeyBatches(
  keys: KeyPatch,
  revision: number,
  isCurrent: () => boolean,
  apply: (keys: KeyPatch, revision: number) => Promise<SavedBatch>,
) {
  const entries = Object.entries(keys);
  const batches = [entries.filter(([id]) => id !== 'cloudflare'), entries.filter(([id]) => id === 'cloudflare')];
  const pending = { ...keys };
  let saved: SavedBatch | undefined;
  let failure: { cause: unknown; phase: 'general' | 'cloudflare' } | undefined;
  for (const batch of batches) {
    if (!isCurrent()) return;
    if (!batch.length) continue;
    try {
      saved = await apply(Object.fromEntries(batch), saved?.revision ?? revision);
      if (!isCurrent()) return;
      for (const [id] of batch) delete pending[id];
    } catch (cause) {
      if (!isCurrent()) return;
      failure = { cause, phase: batch.some(([id]) => id === 'cloudflare') ? 'cloudflare' : 'general' };
      break;
    }
  }
  return { pending, saved, failure };
}
