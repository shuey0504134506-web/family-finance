// Offline compatibility check only. Never instantiate a real institution or handle credentials.
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
const require = createRequire(import.meta.url);
const core = require.resolve('israeli-bank-scrapers-core');
const entry = require.resolve('israeli-bank-scrapers-core/lib/scrapers/base-scraper');
for (const [name, platform, source] of [['desktop','node',core],['webview','browser',core],['shared','browser',entry]]) {
  try {
    const { outputFiles } = await build({
      entryPoints:[source], bundle:true, platform, target:platform==='node'?'node22':'es2020',
      write:false, logLevel:'silent', format:platform==='node'?'cjs':'esm',
      alias:platform==='browser'?{events:require.resolve('events/')}:{},
    });
    console.log(name, 'bundled bytes', outputFiles[0].contents.length);
  } catch(e) {
    console.log(name, [...new Set(e.errors.map(x=>x.text))].slice(0,10));
    if(name!=='webview') throw e;
  }
}
// Even the browser-native Puppeteer target only connects to a separate browser;
// it cannot launch Chromium in a WebView. Never open a debugging endpoint.
const webPuppeteer = resolve(dirname(require.resolve('puppeteer-core/package.json')), 'lib/esm/puppeteer/puppeteer-core-browser.js');
const browserEntry = await import('node:url').then(({pathToFileURL})=>import(pathToFileURL(webPuppeteer).href));
console.log('browser Puppeteer: connect =',typeof browserEntry.connect,'launch =',typeof browserEntry.default.launch);
if (process.env.LAB_CHROME) {
  const {BaseScraperWithBrowser} = require('israeli-bank-scrapers-core/lib/scrapers/base-scraper-with-browser');
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({executablePath:process.env.LAB_CHROME, headless:true, args:['--disable-background-networking']});
  try {
    class OfflineFixture extends BaseScraperWithBrowser {
      async login() {
        await this.page.setOfflineMode(true);
        await this.page.setContent('<main><span id="fixture">-45.25</span></main>');
        return { success:true };
      }
      async fetchData() {
        const chargedAmount = await this.page.$eval('#fixture', el => Number(el.textContent));
        return { success:true, accounts:[{accountNumber:'example',txns:[{chargedAmount}]}] };
      }
    }
    const result = await new OfflineFixture({companyId:'fixture',browser,skipCloseBrowser:true}).scrape({});
    assert.equal(result.accounts?.[0].txns[0].chargedAmount,-45.25);
    console.log('Offline Chromium fixture passed (no institution, no credentials)');
  } finally { await browser.close(); }
}
