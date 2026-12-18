import {expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {SavingsBar} from './SavingsBar';

it.each([[-1000,0],[0,0],[25000,50],[50000,100],[65000,100]])(
  'shows the monthly balance %i against its goal without overflowing', (balance,percent)=>{
    const html=renderToStaticMarkup(<SavingsBar goal={50000} balance={balance}/>);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain(`aria-valuenow="${percent}"`);
    expect(html).toContain(`width:${percent}%`);
    expect(html).toContain(balance>50000?'עברנו את יעד':balance===50000?'הגענו ליעד':'ליעד החיסכון');
  });
