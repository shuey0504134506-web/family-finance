import { Children, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { installerUrl } from '../domain/releases';
import { ReleaseChanges, UpdateAction } from './updateControls';

it('displays release notes and an in-place action without an About link', () => {
  const version = '1.0.84';
  const changes = ['שיפור בתחזית', '<img src=signal>'];
  const html = renderToStaticMarkup(<>
    <ReleaseChanges changes={changes} />
    <UpdateAction info={{ kind: 'windows', current: '1.0.83', version, url: installerUrl('windows', version), changes }}
      runner={{ state: 'idle', percent: null, run: async () => {} }} />
  </>);
  expect(html).toContain('שיפור בתחזית');
  expect(html).toContain('&lt;img');
  expect(html).toMatch(/<button[^>]*>עדכון עכשיו<\/button>/);
  expect(html).not.toContain('/settings');
});

it('starts the updater from the notification action and marks the notice read', () => {
  const run = vi.fn(async () => {});
  const onStart = vi.fn();
  const version = '1.0.90';
  const action = UpdateAction({
    info: { kind: 'android', version, current: '1.0.89', url: installerUrl('android', version), changes: [] },
    runner: { state: 'idle', percent: null, run },
    onStart,
  });
  const button = Children.toArray(action.props.children).find(el => isValidElement(el) && el.type === 'button');
  if (!isValidElement<{ onClick: () => void }>(button)) throw new Error('Missing update button');
  button.props.onClick();
  expect(onStart).toHaveBeenCalledOnce();
  expect(run).toHaveBeenCalledOnce();
});
