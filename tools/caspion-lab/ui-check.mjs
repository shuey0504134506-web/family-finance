// Requires the two lab renderers, a clean disposable browser profile and a loopback server.
import { strict as assert } from 'node:assert';
import puppeteer from 'puppeteer-core';
const base = 'http://127.0.0.1:8137';
const browser = await puppeteer.launch({executablePath:process.env.LAB_CHROME,headless:true,args:['--disable-background-networking']});
try {
  for(const [folder,width,height] of [['dist-phone',240,560],['dist',1280,860]]) {
    const context=await browser.createBrowserContext();
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request',r=>new URL(r.url()).origin===base||r.url().startsWith('data:')?r.continue():r.abort());
    await page.evaluateOnNewDocument(()=>localStorage.setItem('ff.lang.v1','he'));
    // Separate test double for the native return value, not an Android OS test.
    if (folder==='dist-phone') await page.evaluateOnNewDocument(()=>{
      window.androidBridge = {};
      window.fixtureRequests = 0;
      window.Capacitor = {
        PluginHeaders:[{name:'App',methods:[{name:'addListener',rtype:'callback'}, {name:'removeListener',rtype:'promise'}, {name:'getLaunchUrl',rtype:'promise'}, {name:'getInfo',rtype:'promise'}]},{name:'BankLab', methods:[{name:'test',rtype:'promise'},{name:'cancel',rtype:'promise'}]}],
        nativeCallback(plugin,method) {
          if(plugin==='App'&&method==='addListener')return 'fixture-app-handler';
          throw Error('unexpected callback');
        },
        async nativePromise(plugin,method,options) {
          if(plugin==='App'&&['removeListener','getLaunchUrl','getInfo'].includes(method))return {};
          if(plugin!=='BankLab')throw Error('out-of-scope');
          if(method==='cancel')return;
          if(method!=='test'||options?.confirmed!==true)throw Error('missing-consent');
          window.fixtureRequests++;
          if (window.fixtureRequests===1) return {amountAgorot:1};
          return {amountAgorot:8590};
        },
      };
    });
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
      await page.goto(base+'/'+folder+'/');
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
      const bank='בדיקת חשבון בנק לדוגמה', card='בדיקת כרטיס אשראי לדוגמה';
      assert.equal(await page.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===t).disabled,bank),true);
      await fits();
      await page.click('main .check-row input');
      await click(bank);
      await click('פתיחה');
      await count(2);
      await fits();
      await click('אחר כך');
      await page.waitForSelector('article a[href="#/bank-review"]');
      await click('פתיחה');
      await count(2);
      await openLab();
      await page.click('main .check-row input');
      if(folder==='dist-phone'){
        const alertButton='בדיקת התראת עסקה באנדרואיד';
        assert.equal(await page.evaluate(()=>window.fixtureRequests),0);
        await click(alertButton);
        await page.waitForFunction(()=>document.body.innerText.includes('לא ניתן לקרוא את נתוני הדוגמה.'));
        await page.click('main .check-row input');
        await click(alertButton);
        assert.equal(await page.evaluate(()=>window.fixtureRequests),2);
      }else await click(card);
      await click('פתיחה');
      await count(3);
      await openLab();
      await page.click('main .check-row input');
      await click(card);
      await page.waitForFunction(()=>document.body.innerText.includes('פעולות חדשות: 0'));
      await page.evaluate(()=>{location.hash='/bank-review';});
      await count(3);
      // Review one transaction, leave the other two waiting. No real ledger is touched.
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
      await count(2);
      await openLab();
      await page.click('main .check-row input');
      await click(bank);
      await page.waitForFunction(()=>document.body.innerText.includes('פעולות חדשות: 0'));
      await page.evaluate(()=>{location.hash='/bank-review';});
      await count(2);
      assert.deepEqual(errors,[]);
      console.log(folder,width,'PASS: opt-in, bank + card, notification, defer, reopen, edit, approve one, dedupe, width');
    } catch(e) {
      console.log(folder,errors,await page.evaluate(()=>[location.hash,document.body.innerText.slice(-800),innerWidth,document.documentElement.scrollWidth]));
      throw e;
    } finally { await context.close(); }
  }
} finally {await browser.close();}
