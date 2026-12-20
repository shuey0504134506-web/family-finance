import { describe, expect, it, vi } from 'vitest';
import { saveAiKeyBatches } from './aiKeyBatches';

describe('AI key save batches', () => {
  it('retains the earlier update and retries only Cloudflare with the returned revision', async () => {
    const stored: Record<string, string> = { cloudflare: 'old-synthetic' };
    let revision = 41;
    let rejectCloudflare = true;
    const error = Error('synthetic Cloudflare failure');
    const apply = vi.fn(async (changes: Record<string, string | null>, expected: number) => {
      expect(expected).toBe(revision);
      if ('cloudflare' in changes && rejectCloudflare) throw error;
      for (const [id, value] of Object.entries(changes)) {
        if (value === null) delete stored[id];
        else stored[id] = value;
      }
      return { revision: ++revision, enabled: Object.keys(stored).length > 0 };
    });
    const first = await saveAiKeyBatches({ cloudflare: 'new-synthetic', groq: 'groq-synthetic' }, revision, () => true, apply);
    expect(apply.mock.calls).toEqual([[{ groq: 'groq-synthetic' }, 41], [{ cloudflare: 'new-synthetic' }, 42]]);
    expect(stored).toEqual({ groq: 'groq-synthetic', cloudflare: 'old-synthetic' });
    expect(first).toEqual({
      pending: { cloudflare: 'new-synthetic' }, saved: { revision: 42, enabled: true }, failure: { cause: error, phase: 'cloudflare' },
    });
    rejectCloudflare = false;
    const retry = await saveAiKeyBatches(first!.pending, first!.saved!.revision, () => true, apply);
    expect(apply.mock.lastCall).toEqual([{ cloudflare: 'new-synthetic' }, 42]);
    expect(retry?.pending).toEqual({});
    expect(stored).toEqual({ groq: 'groq-synthetic', cloudflare: 'new-synthetic' });
  });

  it('stops after a failed first batch and retains removals and replacements as drafts', async () => {
    const apply = vi.fn().mockRejectedValue(new Error('synthetic stale revision'));
    const patch = { cloudflare: 'replacement', groq: null };
    const result = await saveAiKeyBatches(patch, 10, () => true, apply);
    expect(apply.mock.calls).toEqual([[{ groq: null }, 10]]);
    expect(result?.pending).toEqual(patch);
    expect(result?.saved).toBeUndefined();
    expect(result?.failure?.phase).toBe('general');
  });

  it('does not send the second batch after the account changes', async () => {
    let current = true;
    const apply = vi.fn(async () => {
      current = false;
      return { revision: 2, enabled: true };
    });
    await expect(saveAiKeyBatches({ groq: 'dummy', cloudflare: 'dummy' }, 1, () => current, apply)).resolves.toBeUndefined();
    expect(apply).toHaveBeenCalledOnce();
  });
});
