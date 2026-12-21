import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { changeLang } from '../../i18n/lang';
import { saveAiKeyBatches } from './aiKeyBatches';
import { CloudflareAccountFields } from './CloudflareAccountFields';
import {
  cloudflareSelectionPayload, initialCloudflareSelection as initial, recoverCloudflareSelection,
} from './cloudflareSelection';

const a = 'a'.repeat(32);
const b = 'b'.repeat(32);
const choose = { code: 'functions/invalid-argument', details: { reason: 'choose', accounts: [
  { id: a, name: 'First', token: 'never returned' }, { id: b, name: 'Second' }, { id: 'bad', name: 'Malformed' },
] } };
const mockDraft = 'synthetic-cloudflare';
afterEach(() => changeLang('he'));

it('requires an explicit server-listed choice and does not return extra provider fields', () => {
  const state = recoverCloudflareSelection(choose, initial)!;
  expect(state.choices).toEqual([{ id: a, name: 'First' }, { id: b, name: 'Second' }]);
  expect(() => cloudflareSelectionPayload(mockDraft, state)).toThrow();
  expect(() => cloudflareSelectionPayload(mockDraft, { ...state, id: 'c'.repeat(32) })).toThrow();
  expect(cloudflareSelectionPayload(mockDraft, { ...state, id: b })).toEqual({ cloudflareAccountId: b });
  expect(cloudflareSelectionPayload(mockDraft, initial)).toEqual({});
});

it('validates manual IDs and never forwards an ID with no pending key or a removal', () => {
  const manual = { ...initial, manual: true, id: ' ' + a + ' ' };
  expect(cloudflareSelectionPayload(mockDraft, manual)).toEqual({ cloudflareAccountId: a });
  expect(() => cloudflareSelectionPayload(mockDraft, { ...manual, id: '' })).toThrow();
  expect(cloudflareSelectionPayload(null, manual)).toEqual({});
  expect(cloudflareSelectionPayload(undefined, manual)).toEqual({});
  expect(recoverCloudflareSelection({ code: 'functions/unavailable', details: choose.details }, initial)).toBeUndefined();
});

it('retries only the remaining Cloudflare key, with the selected ID and updated revision', async () => {
  let selection = initial;
  const apply = vi.fn(async (patch: Record<string, string | null>, revision: number) => {
    const selectionPayload = cloudflareSelectionPayload(patch.cloudflare, selection);
    if (patch.cloudflare && !selectionPayload.cloudflareAccountId) throw choose;
    return { revision: revision + 1, enabled: true };
  });
  const first = await saveAiKeyBatches({ groq: 'synthetic-other', cloudflare: mockDraft }, 3, () => true, apply);
  expect(first?.failure?.phase).toBe('cloudflare');
  expect(first?.saved?.revision).toBe(4);
  selection = { ...recoverCloudflareSelection(first?.failure?.cause, initial)!, id: b };
  const next = await saveAiKeyBatches(first!.pending, 4, () => true, apply);
  expect(apply.mock.calls).toEqual([[{ groq: 'synthetic-other' }, 3], [{ cloudflare: mockDraft }, 4], [{ cloudflare: mockDraft }, 4]]);
  expect(next).toMatchObject({ pending: {}, saved: { revision: 5 } });
});

it('renders accessible controls and translates prompts, not account names', () => {
  changeLang('en');
  const state = recoverCloudflareSelection(choose, initial)!;
  const render = (selection: typeof state) => renderToStaticMarkup(<CloudflareAccountFields
    selection={selection} disabled={false} onChange={() => {}} onClear={() => {}} />);
  expect(render(state)).toContain('Choose a Cloudflare account and select Confirm.');
  expect(render(state)).toContain('First');
  expect(render({ ...state, manual: true })).toContain('Cloudflare Account ID');
  expect(render({ ...state, manual: true })).not.toContain('<select');
});
