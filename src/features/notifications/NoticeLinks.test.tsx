import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { NoticeLinks } from './NoticeLinks';

vi.mock('../spaces/SpacesContext', () => ({
  useSpaces: () => ({ spaces: [{ key: 'household' }, { key: 'business-demo' }], defaultSpace: { key: 'household' } }),
}));

const links = [{ label: 'Budget', target: 'budget' }, { label: 'Help', target: 'https://example.test/support' }];

it.each([['/business-demo', 'business-demo'], ['/notifications', 'household']])(
  'renders the correct app link from %s and shows the external host',
  (page, key) => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={[page]}><NoticeLinks links={links} /></MemoryRouter>,
    );
    expect(html).toContain('href="/' + key + '/budget"');
    expect(html).toContain('href="https://example.test/support" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain('<small dir="ltr">example.test ↗</small>');
    expect(html.match(/<a /g)).toHaveLength(2);
  },
);
