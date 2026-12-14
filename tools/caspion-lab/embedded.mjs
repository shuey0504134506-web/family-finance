// Only the two vetted replay drivers are bundled. No login or live transport.
// The actual institution fetchData() methods run against a closed set of responses.
import Leumi from 'israeli-bank-scrapers-core/lib/scrapers/leumi/leumi.js';
import Max from 'israeli-bank-scrapers-core/lib/scrapers/max.js';
import { parseCaspionExport } from '../../src/domain/caspionImport.ts';
import { caspionProviders } from '../../src/domain/caspionProviders.ts';
import { isValidIsoDate } from '../../src/domain/dates.ts';

const reply = value => [JSON.stringify(value), 200];
function leumiPage(date) {
  let filtered=false;
  const doc=new DOMParser().parseFromString(
    '<button title="חיפוש מתקדם"></button><bll-radio-button></bll-radio-button>'+
    '<input formcontrolname="txtInputFrom"><button aria-label="סנן"></button>', 'text/html');
  const element = selector => {
    const el=doc.querySelector(selector);
    if(!el) throw Error('unexpected-selector');
    return el;
  };
  return {
    async goto(url) {
      if (!url.includes('BusinessAccountTrx')) throw Error('no-forex-fixture');
      return null;
    },
    async evaluate(_callback,url) {
      if (url===undefined) return ['000/000'];
      if (url.includes('/Deposits?')) return reply({ depositsAndSavingsItems:[] });
      throw Error('unexpected-query');
    },
    async waitForSelector(selector) { element(selector); },
    async $eval(selector,fn) {
      const el=element(selector);
      if (el.getAttribute('aria-label')==='סנן') filtered=true;
      return fn(el);
    },
    async type(selector,text) { element(selector).value=text; },
    async focus(selector) { element(selector); },
    async waitForResponse(matches) {
      const row=(Description,Amount,ReferenceNumberLong)=>({DateUTC:date, Description, Amount, ReferenceNumberLong});
      const result={
        TodayTransactionsItems:[],
        HistoryTransactionsItems:[
          row('דיירקט לדוגמה',-42.75,1), row('משכורת לדוגמה',8500,2),
          row('מקס איט פיננסים',-85.90,3), row('משיכת מזומן לדוגמה',-200,4),
        ],
      };
      const response={
        url:()=> 'https://hb2.bankleumi.co.il/ChannelWCF/Broker.svc/ProcessRequest?moduleName=UC_SO_27_GetBusinessAccountTrx',
        request:()=>({method:()=> 'POST'}),
        json:async()=>({jsonResp:JSON.stringify(result)}),
      };
      if(!filtered || !matches(response)) throw Error('unexpected-filter');
      return response;
    },
  };
}
function maxPage(date) {
  return {
    async evaluate(_callback,url) {
      const {pathname}=new URL(url);
      if(pathname.endsWith('/getCategories')) return reply({result:[]});
      if(pathname.endsWith('/getHomePageData')) return reply({Result:{UserCards:{Cards:[]}}});
      if(!pathname.endsWith('/getTransactionsAndGraphs')) throw Error('unexpected-query');
      const sale={
        shortCardNumber:'0000', purchaseDate:date, paymentDate:date, paymentCurrency:376,
        planName:'רגילה', planTypeId:5, originalCurrency:'ILS', originalAmount:85.90,
        actualPaymentAmount:85.90, merchantName:'חנות לדוגמה', dealData:{arn:'demo-sale'},
      };
      return reply({result:{transactions:[sale,{...sale,paymentDate:null,originalAmount:25,
        actualPaymentAmount:25,merchantName:'עסקה בהמתנה לדוגמה',dealData:{arn:'demo-pending'}}]}});
    },
  };
}
// Import only statically reviewed modules. Do not dispatch by arbitrary module name.
const adapters=new Map([
  ['leumi', [Leumi,leumiPage]],
  ['max', [Max,maxPage]],
]);
export const replayIds=caspionProviders.map(([id])=>id).filter(id=>adapters.has(id));

export async function readExample(id,day) {
  if(!replayIds.includes(id)||!isValidIsoDate(day)) throw Error('unsupported-fixture');
  const [Driver,makePage]=adapters.get(id);
  const date=day+'T10:00:00.000Z';
  const page={
    ...makePage(date),
    async setCacheEnabled(value) { if(value) throw Error('no-cache'); },
    async setViewport() {}, on() {}, async close() {},
  };
  // Call only the post-authentication portion against the fixture; never log in.
  const scraper=new Driver({companyId:id,browserContext:{newPage:async()=>page},
    startDate:new Date(),futureMonthsToScrape:0,outputData:{enableTransactionsFilterByDate:false}});
  let result;
  await scraper.initialize();
  try { result=await scraper.fetchData(); }
  finally { await scraper.terminate(result?.success===true); }
  if(!result?.success || !result.accounts?.length) throw Error('failed-fixture');
  const rows=result.accounts.flatMap(({accountNumber,txns})=>txns.map(tx=>({
    ...tx,accountNumber,hash:[tx.date,tx.chargedAmount,tx.description,String(tx.memo),id,accountNumber].join('_'),
  })));
  const {movements,skipped}=await parseCaspionExport(JSON.stringify(rows),'synthetic-lab');
  if(skipped||!movements.length||movements.some(m=>m.connectionId!==id)) throw Error('invalid-fixture-result');
  return movements.map(item=>({...item,provider:'demo'}));
}
