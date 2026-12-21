import {createMemoryRouter} from 'react-router-dom';
import {expect,it} from 'vitest';
import {sectionNavigation,sectionBack} from './sectionNavigation';

it.each(['/notifications','/tithes','/household/budget','/business/future?checks=1','/settings'])('one Back returns to %s',async origin=>{
  const router=createMemoryRouter([{path:'*'}],{initialEntries:[origin]});
  await router.navigate('/settings?s=manage',origin==='/settings'?sectionNavigation('manage'):{});
  expect(sectionBack(1,router.state.location.state?.fromList)).toBe(true);
  await router.navigate(-1);
  expect(router.state.location.pathname+router.state.location.search).toBe(origin);
  router.dispose();
});
it('keeps a direct external link within the app',()=>expect(sectionBack(0,false)).toBe(false));
