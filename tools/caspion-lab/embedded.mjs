// Opt-in offline experiment. Use only a detached, synthetic document: never import the
// factory (Puppeteer, Node processes) or accept external HTML/credentials here.
import { BaseScraperWithBrowser } from 'israeli-bank-scrapers-core/lib/scrapers/base-scraper-with-browser.js';
import { pageEvalAll } from 'israeli-bank-scrapers-core/lib/helpers/elements-interactions.js';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { parseCaspionExport } from '../../src/domain/caspionImport.ts';

const examples = {
  bank: ['leumi', '<table><tr><td>דיירקט לדוגמה</td><td>-42.75</td></tr><tr><td>משכורת לדוגמה</td><td>8500</td></tr></table>'],
  card: ['max', '<table><tr><td>חנות לדוגמה</td><td>-85.90</td></tr></table>'],
};

// A minimal offline page adapter for the upstream browser lifecycle. No WebView
// debugging, navigation, arbitrary JS, credentials or remote browser connection.
function fixtureContext(source) {
  return { async newPage() {
    let doc = new DOMParser().parseFromString(examples[source][1], 'text/html');
    return {
      async setCacheEnabled(enabled) { if (enabled) throw Error('cache-disabled'); },
      async setViewport() {}, // Detached document has no layout.
      on(event) { if (event !== 'requestfailed') throw Error('no-events'); },
      async waitForFunction() { if (!doc) throw Error('closed'); },
      async $$eval(selector, read) {
        if (!doc || selector !== 'tr') throw Error('not-a-fixture');
        return read([...doc.querySelectorAll(selector)]);
      },
      async close() { doc = null; },
    };
  }};
}

class FixtureScraper extends BaseScraperWithBrowser {
  async login() { return { success: true }; } // No authorization is simulated or collected.
  async fetchData() {
    const txns = await pageEvalAll(this.page, 'tr', [], rows => rows.map(row => ({
      date: this.options.day, type:'normal', status:'completed', chargedCurrency:'ILS',
      description: row.cells[0].textContent, chargedAmount: Number(row.cells[1].textContent),
    })));
    return { success:true, accounts:[{ accountNumber:'DEMO', txns }] };
  }
}

const native = registerPlugin('BankLab');
export const notificationProbe = Capacitor.getPlatform()==='android' && Capacitor.isPluginAvailable('BankLab')
  ? { async read(day) {
      const result=await native.test({confirmed:true});
      if (result.amountAgorot!==8590) throw Error('unexpected-fixture');
      // Reuse the card identity: a notification and a pull must not count twice.
      const rows=await readExample('card',day);
      if(rows.length!==1 || rows[0].signedAgorot!==-result.amountAgorot) throw Error('fixture-mismatch');
      return rows;
    }, cancel() { void native.cancel().catch(()=>{}); } }
  : undefined;

// Only fixed synthetic data ever crosses the lab boundary. The local account ID
// and user data are never passed to the third-party package.
export async function readExample(source, day) {
  if (source!=='bank' && source!=='card') throw Error('invalid-fixture');
  const scraper = new FixtureScraper({companyId:source, day, browserContext:fixtureContext(source)});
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
