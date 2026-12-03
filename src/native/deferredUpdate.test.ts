import { expect, it } from 'vitest';
import { installerUrl } from '../domain/releases';
import { parseDeferredUpdate } from './deferredUpdate';

const current = { kind: 'windows', version: '1.0.83' } as const;
const saved = { kind: 'windows', version: '1.0.84', date: 1000 };

it('restores a deferred notice with its changes and the direct installer URL', () => {
  expect(parseDeferredUpdate(JSON.stringify({ ...saved, changes: ['תחזית חדשה'], url: 'https://example.invalid/f.exe' }), current)).toEqual({
    info: { ...current, current: current.version, version: saved.version, changes: ['תחזית חדשה'], url: installerUrl('windows', saved.version) },
    date: saved.date,
    legacy: false,
  });
});

it('supports old notices and hides them once the update has been installed', () => {
  expect(parseDeferredUpdate(JSON.stringify(saved), current)).toMatchObject({
    info: { url: installerUrl('windows', saved.version), changes: [] },
    legacy: true,
  });
  expect(parseDeferredUpdate(JSON.stringify(saved), { ...current, version: saved.version })).toBeNull();
  expect(parseDeferredUpdate(JSON.stringify({ ...saved, kind: 'android' }), current)).toBeNull();
  expect(parseDeferredUpdate(JSON.stringify({ ...saved, version: 'other/installer.exe' }), current)).toBeNull();
});

it('retains both languages in the deferred notification across a language change', () => {
  const result = parseDeferredUpdate(JSON.stringify({ ...saved, changes: ['תחזית חדשה'], changesEn: ['New forecast', null] }), current);
  expect(result?.info.changes).toEqual(['תחזית חדשה']);
  expect(result?.info.changesEn).toEqual(['New forecast']);
});
