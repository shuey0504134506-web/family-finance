import {it,expect,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {PhoneAccess} from './PhoneExpense';

vi.mock('../auth/AuthContext',()=>({useReadyAuth:()=>({user:{uid:'sample'}})}));
vi.mock('../../firebase/config',()=>({app:{},auth:{}}));
vi.mock('../../services/localAccount',()=>({isLocalAccount:()=>false}));
vi.mock('../../hooks/useCategories',()=>({useCategories:()=>[]}));
vi.mock('../../services/phoneDefaults',()=>({phoneDefaults:()=>({})}));

it('shows phone pairing and status before the server responds without requiring a local AI key',()=>{
  const html=renderToStaticMarkup(<PhoneAccess/>);
  expect(html).toContain('בודקים אילו מספרים מחוברים');
  expect(html).toContain('בדיקת השיוך');
  expect(html).toMatch(/disabled=""[^>]*>הפקת קוד חד־פעמי/);
  expect(html).not.toContain('עדיין אין מספר מחובר');
});
