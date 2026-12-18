import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {ActionMethod} from './ActionMethod';

it('places one relevant tip below the selector and only suggests enabled voice input',()=>{
  const view=(phone:boolean,voice:boolean)=>renderToStaticMarkup(
    <ActionMethod phone={phone} voice={voice} disabled={false} onChange={()=>{}}/>
  );
  const typed=view(false,false);
  expect(typed.indexOf('setup-tip')).toBeGreaterThan(typed.lastIndexOf('</button>'));
  expect(typed).toContain('זיהוי פעולות');
  expect(typed).not.toContain('הכתיבו');
  expect(view(false,true)).toContain('הכתיבו');
  const phone=view(true,true);
  expect(phone).toContain('חייגו מהמספר המחובר');
  expect(phone).not.toContain('זיהוי פעולות');
});
