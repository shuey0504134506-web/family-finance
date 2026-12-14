// Requires the two lab renderers, a clean disposable browser profile and a loopback server.
import { strict as assert } from 'node:assert';
import puppeteer from 'puppeteer-core';
const filePilot=process.argv.includes('--phone-file');
const base = filePilot?'http://127.0.0.1:8138':'http://127.0.0.1:8137';
const browser = await puppeteer.launch({executablePath:process.env.LAB_CHROME,headless:true,args:['--disable-background-networking']});
try {
  for(const [folder,width,height] of filePilot?[['dist-phone',240,560]]:[['dist-phone',240,560],['dist',1280,860]]) {
    const context=await browser.createBrowserContext();
    const page=await context.newPage();
    page.setDefaultTimeout(22000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request',r=>new URL(r.url()).origin===base||r.url().startsWith('data:')?r.continue():r.abort());
    await page.evaluateOnNewDocument(()=>localStorage.setItem('ff.lang.v1','he'));
    await page.setViewport({width,height});
    const click=async text=>{
      await page.waitForFunction(t=>[...document.querySelectorAll('button,a')].some(e=>e.innerText.trim()===t&&!e.disabled),{},text);
      await page.evaluate(t=>[...document.querySelectorAll('button,a')].find(e=>e.innerText.trim()===t&&!e.disabled).click(),text);
    };
    const openLab=async ()=>{
      await page.evaluate(()=>{location.hash='/settings?s=bank-review';});
      await page.waitForSelector('main .check-row input');
    };
    const count=async n=>page.waitForFunction(num=>document.querySelectorAll('.ai-action-review-row').length===num,{},n);
    const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    try {
      await page.goto(filePilot?base:base+'/'+folder+'/');
      await click(folder==='dist-phone'?'יצירת חשבון לא מקוון':'יצירת חשבון מנותק (ללא סנכרון)');
      await page.type('[autocomplete=given-name]','Demo');
      await page.type('[autocomplete=family-name]','Example');
      for(const input of await page.$$('input[type=password]'))await input.type('Example-only-2026!');
      await click('המשך לשאלות שחזור');
      await page.waitForSelector('.recovery-slot');
      const answers=await page.$$('.recovery-slot input:not([list])');
      for(const [i,input] of answers.entries()) await input.type('example answer '+i);
      await click('יצירת החשבון');
      await page.waitForFunction(()=>location.hash.includes('household')||location.hash.includes('business'));
      await openLab();
      if (filePilot) {
        const selector='main input[type=file][accept*="json"]';
        await page.waitForSelector(selector);
        assert.ok(await page.$eval(selector,e=>e.disabled));
        assert.equal(await page.evaluate(()=>document.body.innerText.includes('עדכונים אוטומטיים כל דקה')),false);
        const importSample=async()=>{
          await page.click('main .check-row input');
          await page.$eval(selector,el=>{
            const date='2026-12-14',accountNumber='TEST';
            const rows=['leumi','max'].map((id,i)=>({
              date,accountNumber,chargedAmount:i?-23.10:-12.34,chargedCurrency:'ILS',description:i?'חנות לדוגמה':'דיירקט לדוגמה',
              hash:'example_'+id+'_'+accountNumber,status:'completed',type:'normal',
            }));
            const files=new DataTransfer();
            files.items.add(new File([JSON.stringify(rows)],'synthetic.json',{type:'application/json'}));
            el.files=files.files;
            el.dispatchEvent(new Event('change',{bubbles:true}));
          });
          await page.waitForFunction(s=>document.querySelector(s).disabled,{},selector);
        };
        await importSample();
        await click('פתיחה');
        await count(2); await fits();
        await click('אחר כך');
        await page.waitForSelector('article a[href="#/bank-review"]');
        await openLab();
        await importSample();
        await page.waitForFunction(()=>document.body.innerText.includes('פעולות חדשות: 0'));
        await page.evaluate(()=>{location.hash='/bank-review';});
        await count(2);
        assert.deepEqual(errors,[]);
        console.log('phone file PASS: consent, local mixed-provider JSON, defer, duplicate suppression');
        continue;
      }
      const bank='בדיקת תנועות לדוגמה: בנק לאומי', card='בדיקת תנועות לדוגמה: MAX';
      assert.equal(await page.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===t).disabled,bank),true);
      await fits();
      await page.click('main .check-row input');
      await click(bank);
      await click('פתיחה');
      await count(4);
      await fits();
      await click('אחר כך');
      await page.waitForSelector('article a[href="#/bank-review"]');
      await click('פתיחה');
      await count(4);
      await openLab();
      await page.click('main .check-row input');
      await click(card);
      await click('פתיחה');
      await count(6);
      await openLab();
      await page.click('main .check-row input');
      await click(card);
      await page.waitForFunction(()=>document.body.innerText.includes('פעולות חדשות: 0'));
      await page.evaluate(()=>{location.hash='/bank-review';});
      await count(6);
      const checks=await page.evaluate(()=>[...document.querySelectorAll('.ai-action-review-row')].map(row=>({
        text:row.innerText, disabled:row.querySelector('input[type=checkbox]').disabled,
      })));
      assert.equal(checks.filter(r=>r.text.includes('בנק לאומי')).length,4);
      assert.equal(checks.filter(r=>r.text.includes('MAX')).length,2);
      assert.equal(checks.filter(r=>r.disabled).length,3);
      for(const term of ['בהמתנה','חיוב כרטיס מרוכז','משיכת מזומן']) assert.ok(checks.some(r=>r.disabled&&r.text.includes(term)));
      // Review one transaction, leave the other five waiting. No real ledger is touched.
      await page.evaluate(()=>[...document.querySelectorAll('.ai-action-review-row input[type=checkbox]')].slice(1).forEach(i=>i.click()));
      await click('עריכת פעולה');
      await page.waitForSelector('.ai-action-fields');
      await page.evaluate(()=>{
        const scope=document.querySelector('.ai-action-fields select');
        scope.value='household'; scope.dispatchEvent(new Event('change',{bubbles:true}));
      });
      await page.waitForFunction(()=>document.querySelectorAll('.ai-action-fields select')[3].options.length>1);
      await page.evaluate(()=>{
        const category=document.querySelectorAll('.ai-action-fields select')[3];
        category.selectedIndex=1; category.dispatchEvent(new Event('change',{bubbles:true}));
      });
      await fits();
      await click('אישור הפעולות שנבחרו (1)');
      await count(5);
      await openLab();
      await page.click('main .check-row input');
      await click(bank);
      await page.waitForFunction(()=>document.body.innerText.includes('פעולות חדשות: 0'));
      await page.evaluate(()=>{location.hash='/bank-review';});
      await count(5);
      await openLab();
      await page.click('main .check-row input');
      await page.evaluate(()=>document.querySelectorAll('main .check-row input')[1].click());
      assert.ok(await page.$eval('main .check-row input',el=>!el.checked));
      await page.click('main .check-row input');
      await click('התחלת בדיקה חוזרת');
      await page.waitForFunction(()=>document.body.innerText.includes('בדיקה חוזרת פעילה'));
      await page.waitForFunction(()=>document.body.innerText.includes('פעולות חדשות: 0'));
      await click('הפסקת הבדיקה');
      assert.ok(!await page.evaluate(()=>document.body.innerText.includes('בדיקה חוזרת פעילה')));
      await page.evaluate(()=>{location.hash='/bank-review';});
      await count(5);
      assert.deepEqual(errors,[]);
      console.log(folder,width,'PASS: opt-in, bank + card, notification, defer, reopen, edit, approve one, dedupe, repeat, stop, width');
    } catch(e) {
      console.log(folder,errors,await page.evaluate(()=>[location.hash,document.body.innerText.slice(-800),innerWidth,document.documentElement.scrollWidth]));
      throw e;
    } finally { await context.close(); }
  }
} finally {await browser.close();}
