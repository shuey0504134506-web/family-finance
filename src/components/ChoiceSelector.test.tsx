import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {ChoiceSelector} from './ChoiceSelector';

it.each([false,true])('labels all choices, marks just the active one and never submits a settings form (stacked %s)',stacked=>{
  const html=renderToStaticMarkup(<ChoiceSelector label="Currency" options={['ILS','USD','EUR']}
    value="USD" stacked={stacked} render={code=>code} onChange={()=>{}}/>);
  expect(html).toContain('aria-label="Currency"');
  expect(html).toContain(stacked?'segmented-stack':'choice-grid');
  expect(html.match(/type="button"/g)).toHaveLength(3);
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  expect(html).toContain('aria-pressed="true">USD');
});
