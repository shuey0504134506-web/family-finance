// Opt-in offline experiment. Only this base class is portable: never import the
// factory (Puppeteer, Node processes) or accept external HTML/credentials here.
import { BaseScraper } from 'israeli-bank-scrapers-core/lib/scrapers/base-scraper.js';
import { parseCaspionExport } from '../../src/domain/caspionImport.ts';

const examples = {
  bank: ['leumi', '<table><tr><td>דיירקט לדוגמה</td><td>-42.75</td></tr><tr><td>משכורת לדוגמה</td><td>8500</td></tr></table>'],
  card: ['max', '<table><tr><td>חנות לדוגמה</td><td>-85.90</td></tr></table>'],
};

class FixtureScraper extends BaseScraper {
  async login() { return { success: true }; } // No authorization is simulated or collected.
  async fetchData() {
    const html = examples[this.options.companyId][1];
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const txns = [...doc.querySelectorAll('tr')].map(row => ({
      date: this.options.day, type:'normal', status:'completed', chargedCurrency:'ILS',
      description: row.cells[0].textContent, chargedAmount: Number(row.cells[1].textContent),
    }));
    return { success:true, accounts:[{ accountNumber:'DEMO', txns }] };
  }
}

// Only fixed synthetic data ever crosses the lab boundary. The local account ID
// and user data are never passed to the third-party package.
export async function readExample(source, day) {
  if (source!=='bank' && source!=='card') throw Error('invalid-fixture');
  const scraper = new FixtureScraper({companyId:source, day});
  const result = await scraper.scrape({});
  if (!result.success || !result.accounts?.length) throw Error('failed-fixture');
  const rows = result.accounts.flatMap(({accountNumber, txns}) => txns.map(tx => ({
    ...tx, accountNumber,
    hash: [tx.date,tx.chargedAmount,tx.description,'undefined',examples[source][0],accountNumber].join('_'),
  })));
  const { movements, skipped } = await parseCaspionExport(JSON.stringify(rows), 'synthetic-lab');
  if (skipped || movements.length !== rows.length) throw Error('invalid-fixture-result');
  return movements.map(item => ({...item, provider:'demo', connectionId:'lab-'+source}));
}
