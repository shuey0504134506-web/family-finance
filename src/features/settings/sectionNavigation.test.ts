import {createMemoryRouter} from 'react-router-dom';
import {expect,it} from 'vitest';
import {sectionNavigation} from './sectionNavigation';

it.each([true,false])('two Back actions leave backup settings, direct link = %s',async direct=>{
  const origin=direct?'/notifications':'/household';
  const router=createMemoryRouter([{path:'*'}],{initialEntries:[origin]});
  if(!direct)await router.navigate('/settings');
  await router.navigate('/settings?s=manage',direct?{}:sectionNavigation('manage'));
  if(router.state.location.state?.fromList)await router.navigate(-1);
  else await router.navigate('/settings',sectionNavigation(null));
  expect(router.state.location).toMatchObject({pathname:'/settings',search:''});
  await router.navigate(-1);
  expect(router.state.location.pathname).toBe(origin);
  router.dispose();
});
