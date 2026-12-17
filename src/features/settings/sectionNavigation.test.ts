import { createMemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { sectionBackAction, sectionNavigation, sectionParams } from './sectionNavigation';

it.each([true, false])('two Back actions leave backup settings, direct link = %s', async direct => {
  const origin = direct ? '/notifications' : '/household';
  const router = createMemoryRouter([{ path: '*' }], { initialEntries: [origin] });
  const list = '/settings?synthetic=value';
  try {
    if (!direct) await router.navigate(list);
    const initial = new URLSearchParams('synthetic=value');
    const opened = sectionParams(initial, 'manage');
    await router.navigate('/settings?' + opened, direct ? {} : sectionNavigation('manage'));
    expect(router.state.location.search).toBe('?synthetic=value&s=manage');
    expect(initial.toString()).toBe('synthetic=value');
    if (sectionBackAction(router.state.location.state) === 'previous-entry') await router.navigate(-1);
    else await router.navigate('/settings?' + sectionParams(opened, null), sectionNavigation(null));
    expect(router.state.location).toMatchObject({ pathname: '/settings', search: '?synthetic=value' });
    expect(opened.get('s')).toBe('manage');
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe(origin);
  } finally {
    router.dispose();
  }
});

it('keeps generic navigation state on the direct-link path', () => {
  expect(sectionBackAction(undefined)).toBe('replace-with-list');
  expect(sectionBackAction({ fromList: false })).toBe('replace-with-list');
  expect(sectionParams(new URLSearchParams('s=backup'), null).toString()).toBe('');
});
