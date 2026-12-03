import { afterEach, expect, it, vi } from 'vitest';
import { readAiActionPermissions, saveAiActionPermissions } from './aiActionPermissions';

afterEach(() => vi.unstubAllGlobals());

it('remembers independent voice permissions for one account and supports revocation', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });

  expect(readAiActionPermissions('first')).toBeNull();
  saveAiActionPermissions('first', { text: true, recording: false, dictation: true });
  expect(readAiActionPermissions('first')).toEqual({ text: true, recording: false, dictation: true });
  expect(readAiActionPermissions('second')).toBeNull();
  saveAiActionPermissions('first', { text: false, recording: false, dictation: false });
  expect(readAiActionPermissions('first')?.text).toBe(false);
});

it('does not infer consent from corrupt storage or truthy non-boolean values', () => {
  vi.stubGlobal('localStorage', { getItem: () => '{"text":"true","recording":1,"dictation":true}' });
  expect(readAiActionPermissions('corrupt')).toEqual({ text: false, recording: false, dictation: true });
  vi.stubGlobal('localStorage', { getItem: () => '{broken' });
  expect(readAiActionPermissions('corrupt')).toBeNull();
});
