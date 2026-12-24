import { createMemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { sectionBack, sectionNavigation, sectionParams } from './sectionNavigation';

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
    if (sectionBack(direct ? 0 : 1, router.state.location.state?.fromList)) await router.navigate(-1);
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
  expect(sectionBack(undefined)).toBe(false);
  expect(sectionBack(0, false)).toBe(false);
  expect(sectionParams(new URLSearchParams('s=backup'), null).toString()).toBe('');
});
it('keeps a direct external link within the app',()=>expect(sectionBack(0,false)).toBe(false));

it('removes a backup panel when switching settings and returns to the referring page', () => {
  expect(sectionParams(new URLSearchParams('s=manage&panel=backup&lang=en'), 'engines').toString())
    .toBe('s=engines&lang=en');
  expect(sectionBack(2, false)).toBe(true);
});
