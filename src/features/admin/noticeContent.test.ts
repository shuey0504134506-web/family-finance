import { it, expect } from 'vitest';
import { parseContent, parseTemplate, destinations } from '../../../functions/notice-content.mjs';
import instructions from './Family-Finance-Messages.txt?raw';

it('keeps the AI instructions aligned with the editor', () => {
  const examples = instructions.split('\n').filter(line => line.startsWith('{'));
  expect(examples).toHaveLength(3);
  for (const example of examples) expect(parseTemplate(example).text).toBeTruthy();
  for (const target of Object.keys(destinations)) {
    expect(instructions.split('\n').some(line => line.startsWith(target+' - '))).toBe(true);
    expect(parseContent({buttons:[{label:'Go',target}]}).buttons[0].target).toBe(target);
  }
});
it('rejects unsafe links, arbitrary routes, unknown fields and invalid surveys', () => {
  for (const target of ['javascript:alert(1)','http://example.org','//example.org','https://x@y.com','/admin','__proto__'])
    expect(() => parseContent({buttons:[{label:'Go',target}]})).toThrow();
  for (const options of [['a'],['a',' a '],['a',''],Array(7).fill('x')])
    expect(() => parseContent({poll:{question:'?',options}})).toThrow();
  expect(()=>parseTemplate('{"text":"Hi","uid":"all"}')).toThrow();
  expect(()=>parseTemplate(JSON.stringify({text:'a'.repeat(1001)}))).toThrow();
  expect(parseTemplate('{"text":"Hi"}').text).toBe('Hi');
});
