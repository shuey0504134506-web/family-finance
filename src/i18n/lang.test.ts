import { describe, expect, it, vi } from 'vitest';
import { applyDocumentLang, autoDetectLang, changeLang, deviceLang, getLang, setLangForTest, subscribeLang } from './lang';

describe('deviceLang', () => {
  it('מכשיר בעברית נשאר בעברית (גם בקוד הישן iw)', () => {
    expect(deviceLang(['he-IL', 'en-US'])).toBe('he');
    expect(deviceLang(['iw'])).toBe('he');
  });

  it('מכשיר בכל שפה אחרת נפתח באנגלית', () => {
    expect(deviceLang(['en-US'])).toBe('en');
    expect(deviceLang(['ru-RU', 'he'])).toBe('en');
  });

  it('בלי מידע על שפה נשארים בעברית', () => {
    expect(deviceLang([])).toBe('he');
  });
});

it('notifies the presentation layer on actual language changes', () => {
  setLangForTest('he');
  const changes: string[] = [];
  const stop = subscribeLang(() => changes.push(getLang()));
  try {
    changeLang('en');
    changeLang('en');
    changeLang('he');
    expect(changes).toEqual(['en', 'he']);
  } finally {
    stop();
    setLangForTest('he');
  }
});

it('sets both directions, titles and base-path-aware manifests without reloading', () => {
  const manifest = { href: '' };
  const doc = { documentElement: { lang: '', dir: '' }, title: '', querySelector: vi.fn(() => manifest) };
  vi.stubGlobal('document', doc);
  try {
    applyDocumentLang('en');
    expect(doc.documentElement).toEqual({ lang: 'en', dir: 'ltr' });
    expect(doc.title).toBe('Family Finance');
    expect(manifest.href).toBe(import.meta.env.BASE_URL + 'manifest.en.webmanifest');
    applyDocumentLang('he');
    expect(doc.documentElement).toEqual({ lang: 'he', dir: 'rtl' });
    expect(doc.title).toBe('ניהול כספים');
    expect(manifest.href).toBe(import.meta.env.BASE_URL + 'manifest.webmanifest');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('replaces an invalid stored language but preserves a valid manual selection', () => {
  let stored = 'invalid';
  vi.stubGlobal('localStorage', {
    getItem: () => stored,
    setItem: (_key: string, value: string) => { stored = value; },
  });
  vi.stubGlobal('navigator', { languages: ['en-US'] });
  setLangForTest('he');
  try {
    autoDetectLang();
    expect(getLang()).toBe('en');
    expect(stored).toBe('en');
    changeLang('he');
    autoDetectLang();
    expect(getLang()).toBe('he');
    expect(stored).toBe('he');
  } finally {
    vi.unstubAllGlobals();
    setLangForTest('he');
  }
});
