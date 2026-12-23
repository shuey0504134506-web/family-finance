from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse
import mimetypes
import json
import argparse
parser=argparse.ArgumentParser(description="Offline synthetic Chromium smoke test (desktop renderer, not native Electron).")
parser.add_argument("--chromium", help="Optional path; otherwise use Playwright's installed Chromium")
parser.add_argument("--home-screenshot", type=Path)
parser.add_argument('--upgrade-from', type=Path, help='Start with a previously built desktop renderer, then switch builds with storage intact')
parser.add_argument('--upgrade-after-backup', action='store_true', help='Create encrypted backups on the installed renderer before switching')
args=parser.parse_args()
if args.upgrade_after_backup and not args.upgrade_from:
 parser.error('--upgrade-after-backup requires --upgrade-from')
candidate=Path(__file__).resolve().parents[2] / 'desktop/dist'
root=args.upgrade_from or candidate
if args.upgrade_from:
 assert (root/'index.html').is_file() and root.resolve()!=candidate.resolve()
 assert (root/'index.html').read_bytes()!=(candidate/'index.html').read_bytes()
def finish_intro(page):
 dialog=page.locator('dialog.first-run')
 dialog.get_by_role('button',name='דילוג על הכול').click()
 dialog.get_by_role('button',name='אישור',exact=True).click()
 dialog.wait_for(state='hidden')

def select_food(row):
 picker=row.get_by_role('group',name='קטגוריה')
 picker.locator('button[aria-expanded]').click()
 food=picker.get_by_role('button',name='מזון',exact=True)
 if food.get_attribute('aria-pressed')!='true': food.click()
 else: picker.locator('button[aria-expanded]').click()

with sync_playwright() as p:
 b=p.chromium.launch(**({'executable_path': args.chromium} if args.chromium else {}),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':1200,'height':850},locale='he-IL')
 page.set_default_timeout(8000)
 page.add_init_script("""(() => {
   const setInterval = window.setInterval;
   const clearInterval = window.clearInterval;
   const scheduled = new Map();
   window.setInterval = function(fn, delay, ...args) {
     const id = setInterval(fn, delay, ...args);
     if (delay === 15 * 60 * 1000) scheduled.set(id, () => fn(...args));
     return id;
   };
   window.clearInterval = function(id) {
     scheduled.delete(id);
     return clearInterval(id);
   };
   window.testScheduledBackup = () => {
     if (!scheduled.size) throw new Error('Weekly backup timer is missing');
     for (const callback of scheduled.values()) callback();
   };
 })()""")
 def serve(r):
  u=urlparse(r.request.url)
  if u.hostname!='localhost': return r.abort()
  file=root / (u.path.lstrip('/') or 'index.html')
  if not file.is_file(): return r.fulfill(status=404,body='missing')
  return r.fulfill(status=200,body=file.read_bytes(),content_type=mimetypes.guess_type(file)[0] or 'application/octet-stream')
 page.route('**/*',serve)
 page.on('pageerror',lambda e: print('PAGE ERROR',e,flush=True))
 page.goto('http://localhost/');page.wait_for_timeout(800);print(page.locator('body').inner_text()[:1600],flush=True)
 page.get_by_role('button',name='יצירת חשבון מנותק (ללא סנכרון)').click();print(page.locator('body').inner_text()[:2000],flush=True)
 page.get_by_label('שם פרטי').fill('Test')
 page.get_by_label('שם משפחה').fill('Synthetic')
 page.get_by_label('כתובת מייל (לא חובה)').fill('test@example.invalid')
 page.get_by_role('button',name='English').click()
 print('English form',page.locator('body').inner_text()[:1200],flush=True)
 assert page.locator('input[type=email]').input_value()=='test@example.invalid'
 page.get_by_role('button',name='עברית').click()
 page.locator('input[type=password]').nth(0).fill('test-password-123')
 page.locator('input[type=password]').nth(1).fill('test-password-123')
 page.get_by_role('button',name='המשך לשאלות שחזור').click()
 page.wait_for_timeout(1200)
 print('AFTER SIGNUP',page.locator('body').inner_text()[:2300],flush=True)
 print(page.locator('input').evaluate_all('(els)=>els.map(e=>e.outerHTML.slice(0,160))'),flush=True)
 for i in range(3): page.get_by_label('התשובה').nth(i).fill('test-answer-'+str(i))
 page.get_by_role('button',name='יצירת החשבון').click()
 finish_intro(page)
 page.wait_for_timeout(1400)
 print('HOME',page.locator('body').inner_text()[:2400],flush=True)
 home_url=page.url
 if args.home_screenshot: page.screenshot(path=args.home_screenshot)
 print('LINKS',page.get_by_role('link').all_text_contents(),flush=True)
 page.get_by_role('link',name='ייבוא נתונים').click()
 page.locator('input[type=file]').set_input_files({'name':'synthetic.csv','mimeType':'text/csv','buffer': 'תאריך,חובה,הערות\n05/12/2026,20,פעולה; שם בית העסק: חנות בדיקה; אסמכתא 123\n06/12/2026,25,הערה לא ודאית\n31/02/2026,30,שורה שגויה'.encode()})
 page.wait_for_timeout(800)
 print('IMPORT',page.locator('body').inner_text()[:3000],flush=True)
 print('INPUTS',page.locator('.imp-row').first.locator('input,select').evaluate_all('(els)=>els.map(e=>e.outerHTML.slice(0,300))'),flush=True)
 assert page.locator('.imp-row').count()==2
 assert 'תאריך לא תקין' in page.locator('body').inner_text()
 first=page.locator('.imp-row').first
 first.locator('input[type=checkbox]').check()
 second=page.locator('.imp-row').nth(1)
 second.locator('input[type=checkbox]').check()
 second.locator('input[type=checkbox]').uncheck()
 first.get_by_label('שם העסק').fill('Synthetic Merchant')
 first.locator('input[type=date]').fill('2026-12-04')
 select_food(first)
 second.get_by_label('שם העסק').fill('Unchecked merchant')
 assert first.locator('input[type=checkbox]').is_checked()
 assert not second.locator('input[type=checkbox]').is_checked()
 page.get_by_role('button',name='ייבוא 1 פעולות').click()
 page.wait_for_timeout(500)
 print('IMPORT DONE',page.locator('body').inner_text()[-600:],flush=True)
 page.get_by_role('button',name='ייבוא קובץ נוסף').click()
 page.locator('input[type=file]').set_input_files({'name':'suspect.csv','mimeType':'text/csv','buffer':'תאריך,חובה,הערות\n20/12/2026,20,Synthetic Merchant'.encode()})
 suspect=page.locator('.imp-row').first
 suspect.get_by_label('שם העסק').fill('Synthetic Merchant')
 select_food(suspect)
 suspect.locator('input[type=checkbox]').check()
 page.get_by_role('tab',name='חדשות',exact=True).click()
 assert page.locator('.imp-row').count()==1, page.locator('body').inner_text()
 suspect.locator('input[type=date]').fill('2026-12-04')
 page.get_by_text('יש לבדוק חשד לכפילות לאחר עריכה').wait_for()
 assert page.locator('.imp-row').count()==0
 assert not page.get_by_role('button',name='ייבוא 0 פעולות').is_enabled()
 page.get_by_role('button',name='הוצאה מהייבוא').click()
 assert not page.get_by_text('יש לבדוק חשד לכפילות לאחר עריכה').is_visible()
 print('PASS hidden suspect blocked until explicit decision',flush=True)
 def measure_home(page, target_url, expected_rows, currency, widths):
  page.goto(target_url)
  page.locator('.recent-card').wait_for()
  for width in widths:
   page.set_viewport_size({'width':width,'height':850})
   page.wait_for_timeout(300)
   details=page.evaluate('''() => {
     const main=document.querySelector('.home-clean .content');
     const rect=e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,height:r.height}};
     const recent=document.querySelector('.recent-card');
     const spend=document.querySelector('.spend-card');
     const cards=[...main.children].filter(e=>e.matches('.card, .home-comparison')).map(e=>({name:e.className,index:[...main.children].indexOf(e),...rect(e)}));
     const gaps=[];
     for(let i=1;i<cards.length;i++){
       const a=cards[i-1],b=cards[i];
       if(b.index!==a.index+1) continue;
       if(Math.abs(a.top-b.top)<1) gaps.push(Math.max(a.left-b.right,b.left-a.right));
       else if(b.top>=a.bottom) gaps.push(b.top-a.bottom);
     }
     return {gap:parseFloat(getComputedStyle(main).rowGap),gaps,recent:rect(recent),spend:rect(spend),rows:recent.querySelectorAll('.recent-row').length,visibleRows:[...recent.querySelectorAll('.recent-row')].filter(row=>row.getClientRects().length).length,clipped:recent.scrollHeight>recent.clientHeight+1,currency:!!document.querySelector('.multi-currency')};
   }''')
   print('HOME GEOMETRY',width,details,flush=True)
   assert details['currency']==currency
   assert min(details['recent']['left'],details['spend']['left'])>=-1
   assert max(details['recent']['right'],details['spend']['right'])<=width+1
   assert details['rows']==min(expected_rows,12 if width==1366 else 3)
   assert details['visibleRows']==details['rows']
   assert not details['clipped']
   assert all(abs(g-details['gap'])<=1 for g in details['gaps']),details
   if width==1366:
    assert abs(details['recent']['top']-details['spend']['top'])<=1
    assert abs(details['recent']['bottom']-details['spend']['bottom'])<=1
 measure_home(page,home_url,1,False,[1366])
 page.get_by_role('link',name='ייבוא נתונים').click()
 rows=['תאריך,סכום חיוב,שם בית העסק,מטבע חיוב']+[f'05/12/2026,{100+i*11},Layout sample {i},{"USD" if i==0 else "ILS"}' for i in range(12)]
 page.locator('input[type=file]').set_input_files({'name':'layout.csv','mimeType':'text/csv','buffer':'\n'.join(rows).encode()})
 page.locator('.imp-row').nth(11).wait_for()
 for i,r in enumerate(page.locator('.imp-row').all()):
  r.get_by_label('שם העסק').fill(f'Layout sample {i}')
  select_food(r)
  r.locator('input[type=checkbox]').check()
 page.get_by_role('button',name='ייבוא 12 פעולות').click()
 page.get_by_text('נשמרו 12 פעולות',exact=True).wait_for()
 measure_home(page,home_url,13,True,[1366])
 page.set_viewport_size({'width':1200,'height':850})
 page.get_by_role('link',name='חיפוש',exact=True).click()
 page.locator('#search-text').fill('Synthetic Merchant')
 page.get_by_role('group',name='סוג פעולה').get_by_role('button',name='הוצאות').click()
 page.wait_for_timeout(500)
 print('SEARCH',page.locator('body').inner_text()[-1400:],flush=True)
 page.locator('ul[aria-label="תוצאות חיפוש"] button').first.click()
 page.wait_for_timeout(100)
 assert page.locator('.txc.is-highlight').count()==1
 print('RESULT',page.url,flush=True)
 page.go_back()
 page.wait_for_timeout(200)
 assert page.locator('#search-text').input_value()=='Synthetic Merchant'
 assert page.get_by_role('group',name='סוג פעולה').get_by_role('button',name='הוצאות').get_attribute('aria-pressed')=='true'
 page.go_back()
 page.wait_for_timeout(200)
 print('BACK',page.url,flush=True)
 assert not page.url.endswith('/search')
 page.get_by_role('link',name='חיפוש',exact=True).click()
 page.locator('#search-text').fill('Synthetic Merchant')
 page.locator('ul[aria-label="תוצאות חיפוש"] button').first.click()
 page.locator(".txc.is-highlight").wait_for(state="visible")
 page.locator('.txc.is-highlight').wait_for(state="hidden", timeout=6500)
 print('HIGHLIGHT AFTER',page.locator('.txc.is-highlight').count(),flush=True)
 assert page.locator('.txc.is-highlight').count()==0
 list_url=page.url
 page.get_by_role('button',name='עריכה: Synthetic Merchant',exact=False).click()
 page.get_by_role('button',name='חזרה',exact=True).click()
 assert page.url==list_url
 page.get_by_role('button',name='חזרה',exact=True).click()
 assert page.locator('#search-text').input_value()=='Synthetic Merchant'
 page.get_by_role('link',name='חובות',exact=True).click()
 for name in ['Synthetic debt A','Synthetic debt B']:
  page.get_by_role('button',name='הוספת חוב').click()
  page.get_by_role('button',name='מצרכים / חפצים').click()
  page.get_by_label('למי אני חייב').fill(name)
  page.locator('#debt-note').fill('Synthetic borrowed item')
  page.get_by_role('button',name='שמירה',exact=True).click()
 first_debt=page.get_by_role('button',name='מחיקת חוב: Synthetic debt A',exact=False)
 second_debt=page.get_by_role('button',name='מחיקת חוב: Synthetic debt B',exact=False)
 assert first_debt.count()==1 and second_debt.count()==1
 first_debt.click()
 assert 'Synthetic debt A' in page.locator('.delete-confirm').inner_text()
 page.locator('.delete-confirm').get_by_role('button',name='ביטול').click()
 assert first_debt.count()==1 and second_debt.count()==1
 first_debt.click()
 page.locator('.delete-confirm').get_by_role('button',name='כן, למחוק').click()
 assert first_debt.count()==0 and second_debt.count()==1
 page.get_by_role('link',name='עזרה',exact=True).click()
 page.locator('#help-search').fill('budget')
 page.wait_for_timeout(200)
 assert 'תקציב' in page.locator('main').inner_text()
 page.evaluate("""() => {
   const key = Object.keys(localStorage).find(k => k.startsWith('ff.system-notices.'));
   if (!key) throw Error('Missing account');
   localStorage.setItem('ff.autoBackup.v1.' + key.slice('ff.system-notices.'.length), JSON.stringify({enabled:true}));
 }""")
 if args.upgrade_from and not args.upgrade_after_backup:
  root=candidate
  print('Switch renderer on same origin with existing offline profile',flush=True)
 page.reload()
 page.get_by_role('button',name='Test Synthetic',exact=False).click()
 page.locator('input[type=password]').fill('test-password-123')
 page.locator('button[type=submit]').click()
 popup=page.get_by_role('dialog',name='גיבוי אוטומטי שבועי')
 popup.get_by_role('button',name='הזכירו לי בעוד חודש').click()
 assert not page.locator('.sync-failure,.offline-banner').count()
 page.reload()
 page.get_by_role('button',name='Test Synthetic',exact=False).click()
 page.locator('input[type=password]').fill('test-password-123')
 page.locator('button[type=submit]').click()
 page.get_by_role('link',name='חיפוש',exact=True).wait_for()
 assert not popup.is_visible()
 page.goto('http://localhost/#/notifications')
 setup=page.locator('article').filter(has_text='להמשך הגיבוי השבועי')
 setup.get_by_role('link',name='פתיחה').click()
 page.get_by_role('button',name='שמירת הסיסמה והפעלת גיבוי שבועי').wait_for()
 print('PASS legacy setup notice survives dismissal and links to password setup',flush=True)
 page.get_by_role('link',name='חיפוש',exact=True).click()
 page.locator('#search-text').fill('Synthetic Merchant')
 result=page.locator('ul[aria-label="תוצאות חיפוש"] button').first
 assert 'Synthetic Merchant' in result.inner_text()
 assert '04/12' in result.inner_text()
 assert 'אסמכתא 123' in result.inner_text()
 page.get_by_role('link',name='הגדרות',exact=True).click()
 page.get_by_role('button',name='ניהול האפליקציה').click()
 page.get_by_text('גיבוי ושחזור',exact=True).click()
 page.get_by_text('הורדת קובץ גיבוי עם סיסמה',exact=True).click()
 recovery='test-backup-password-123'
 page.get_by_label('סיסמת שחזור לגיבוי',exact=True).fill(recovery)
 page.get_by_label('אימות סיסמת שחזור',exact=True).first.fill(recovery)
 with page.expect_download() as pending_download:
  page.get_by_role('button',name='הורדת גיבוי מוצפן (JSON)').click()
 encrypted=Path(pending_download.value.path()).read_text()
 assert json.loads(encrypted)['format']=='family-finance-encrypted-backup'
 assert 'Synthetic Merchant' not in encrypted
 picker=page.locator('input[type=file][accept*="json"]')
 picker.set_input_files({'name':'encrypted-backup.json','mimeType':'application/json','buffer':encrypted.encode()})
 page.get_by_label('סיסמת שחזור לפתיחת הגיבוי').fill('wrong-password')
 page.get_by_role('button',name='פתיחת גיבוי מוצפן').click()
 page.get_by_text('לא ניתן לפתוח את הגיבוי. סיסמת השחזור שגויה או שהקובץ פגום.').wait_for()
 page.get_by_label('סיסמת שחזור לפתיחת הגיבוי').fill(recovery)
 page.get_by_role('button',name='פתיחת גיבוי מוצפן').click()
 page.get_by_text('פריטים כבר קיימים בחשבון ולא ישונו.',exact=False).wait_for()
 assert not page.get_by_role('button',name='שחזור',exact=True).is_enabled()
 original={'id':'synthetic-restore-new','type':'expense','amountAgorot':2000,'date':'2026-12-04',
   'categoryId':'household-expense-food','categoryName':'מזון','counterparty':'Restored Synthetic',
   'paymentMethod':'cash','note':'Demo','yearMonth':'2026-12','year':2026,'month':12,
   'titheStatus':'liable','isTithePayment':False,'createdAt':1796340000000,'updatedAt':1796340000000}
 backup={'format':'family-finance-backup','version':1,'exportedAt':'2026-12-08T00:00:00.000Z','data':{'householdTransactions':[original]}}
 legacy=json.dumps(backup).encode()
 picker.set_input_files({'name':'legacy-backup.json','mimeType':'application/json','buffer':legacy})
 page.get_by_role('button',name='שחזור',exact=True).click()
 page.get_by_text('השחזור הושלם',exact=False).wait_for()
 picker.set_input_files({'name':'legacy-backup.json','mimeType':'application/json','buffer':legacy})
 page.get_by_text('1 פריטים כבר קיימים בחשבון ולא ישונו.',exact=False).wait_for()
 assert not page.get_by_role('button',name='שחזור',exact=True).is_enabled()
 page.get_by_label('סיסמת שחזור לגיבוי אוטומטי').fill('short')
 assert page.get_by_text('יש לבחור לפחות 12 תווים',exact=True).is_visible()
 page.get_by_label('סיסמת שחזור לגיבוי אוטומטי').fill(recovery)
 page.get_by_label('אימות סיסמת הגיבוי השבועי',exact=True).fill('different')
 assert page.get_by_text('הסיסמאות אינן זהות',exact=True).is_visible()
 page.get_by_label('אימות סיסמת הגיבוי השבועי',exact=True).fill(recovery)
 page.get_by_role('button',name='שמירת הסיסמה והפעלת גיבוי שבועי').click()
 latest=page.get_by_role('button',name='הורדת הגיבוי האחרון')
 latest.wait_for(timeout=12000)
 def download_latest():
  with page.expect_download() as download:
   latest.click()
  return Path(download.value.path()).read_bytes()
 previous=download_latest()
 page.get_by_text('סיסמת השחזור נשמרה מוצפנת.',exact=True).wait_for()
 assert recovery.encode() not in previous
 page.get_by_role('button',name='הצגת סיסמת השחזור').click()
 page.get_by_label('סיסמת החשבון',exact=True).fill('test-password-123')
 page.get_by_role('button',name='אימות סיסמת החשבון').click()
 page.get_by_text(recovery,exact=True).wait_for()
 page.get_by_role('button',name='הסתרת סיסמת השחזור').click()
 with page.expect_download() as fresh:
  page.get_by_role('button',name='הורדת גיבוי מוצפן עכשיו').click()
 previous=Path(fresh.value.path()).read_bytes()
 picker.set_input_files({'name':'automatic.json','mimeType':'application/json','buffer':previous})
 page.get_by_text('פריטים כבר קיימים בחשבון ולא ישונו.',exact=False).wait_for()
 assert not page.get_by_label('סיסמת שחזור לפתיחת הגיבוי').is_visible()
 print('PASS encrypted save, reveal, one-click download and automatic unlock',flush=True)
 page.get_by_role('button',name='הפסקת גיבוי אוטומטי').click()
 # Abort the first managed write only. Settings and prior ciphertext must survive.
 page.evaluate('''() => {
   const add = IDBObjectStore.prototype.add;
   IDBObjectStore.prototype.add = function(...args) {
     if (this.name !== 'backups') return add.apply(this, args);
     IDBObjectStore.prototype.add = add;
     this.transaction.abort();
   };
 }''')
 replacement='replacement-test-password'
 page.get_by_label('סיסמת שחזור לגיבוי אוטומטי').fill(replacement)
 page.get_by_label('אימות סיסמת הגיבוי השבועי',exact=True).fill(replacement)
 page.get_by_role('button',name='שמירת הסיסמה והפעלת גיבוי שבועי').click()
 warning=page.get_by_text('הגיבוי האחרון נפתח בסיסמת השחזור הקודמת',exact=False)
 warning.wait_for(timeout=12000)
 page.get_by_text('לא הצלחנו להשלים את הגיבוי',exact=False).wait_for()
 assert download_latest()==previous
 print("PASS failed rotation kept prior ciphertext byte-for-byte and displayed prior password warning",flush=True)
 # Test the still-open application's scheduled retry, not a reconnect or reload.
 page.evaluate("window.testScheduledBackup()")
 warning.wait_for(state='hidden',timeout=12000)
 replacement_file=download_latest()
 assert replacement_file!=previous
 # Move only the test clock forward one week, leaving the mounted app in place.
 page.evaluate("""() => {
   const now = Date.now;
   Date.now = () => now() + 7 * 24 * 60 * 60 * 1000 + 1000;
   window.testScheduledBackup();
 }""")
 page.wait_for_function("""async () => {
   const db = await new Promise((resolve, reject) => {
     const r = indexedDB.open('ff.encrypted-backups', 1);
     r.onsuccess = () => resolve(r.result);
     r.onerror = () => reject(r.error);
   });
   try {
     const count = await new Promise((resolve, reject) => {
       const r = db.transaction('backups').objectStore('backups').count();
       r.onsuccess = () => resolve(r.result);
       r.onerror = () => reject(r.error);
     });
     return count === 3;
   } finally { db.close(); }
 }""", timeout=15000)
 before_upgrade=download_latest()
 assert before_upgrade!=replacement_file
 print("PASS scheduled retry and seven-day backup without reload",flush=True)
 assert not page.get_by_text('לא הצלחנו להשלים את הגיבוי',exact=False).is_visible()
 if args.upgrade_after_backup:
  root=candidate
  print('Switch renderer after encrypted backup rotation',flush=True)
 page.reload()
 page.get_by_role('button',name='Test Synthetic',exact=False).click()
 page.locator('input[type=password]').fill('test-password-123')
 page.locator('button[type=submit]').click()
 page.get_by_role('link',name='הגדרות',exact=True).click()
 page.get_by_role('button',name='ניהול האפליקציה').click()
 page.goto('http://localhost/#/notifications')
 alert=page.locator('article').filter(has_text='לא הצלחנו להשלים את הגיבוי')
 alert.get_by_role('button',name='סימון כנקראה').click()
 alert.get_by_role('link',name='פתיחה').click()
 print('PASS backup failure in notifications after reopening, mark read and open settings',flush=True)
 with page.expect_download() as managed_download:
  page.get_by_role('button',name='הורדת הגיבוי האחרון').click()
 reopened_backup=Path(managed_download.value.path()).read_bytes()
 assert json.loads(reopened_backup)['mode']=='recipient'
 assert before_upgrade==reopened_backup, 'Unexpected change to the managed backup on reopen'
 page.get_by_role('link',name='חיפוש',exact=True).click()
 page.locator('#search-text').fill('Synthetic Merchant')
 page.locator('ul[aria-label="תוצאות חיפוש"] button').first.wait_for()
 assert page.locator('ul[aria-label="תוצאות חיפוש"] button').count()==1
 page.locator('#search-text').fill('Restored Synthetic')
 page.locator('ul[aria-label="תוצאות חיפוש"] button').first.wait_for()
 assert page.locator('ul[aria-label="תוצאות חיפוש"] button').count()==1
 page.get_by_role('link',name='הגדרות',exact=True).click()
 page.get_by_role('button',name='שפה ומטבע').click()
 page.get_by_role('group',name='שפה',exact=True).get_by_role('button',name='English').click()
 page.get_by_role('link',name='Help',exact=True).click()
 assert page.locator('html').get_attribute('dir')=='ltr'
 page.locator('#help-search').fill('budget')
 assert 'budget' in page.locator('main').inner_text().lower()
 print('PASS IMPORT, SEARCH BACK, FILTER, EDIT BACK, HIGHLIGHT, DEBT CANCEL/DELETE, BACKUP/RESTORE, HELP, REOPEN, ENGLISH HELP',flush=True)
 # Restore each managed envelope into a separate clean profile, then repeat it.
 for label, data, password in [('old', previous, recovery), ('new', replacement_file, replacement)]:
  clean=b.new_page(viewport={'width':1200,'height':850},locale='he-IL')
  clean.set_default_timeout(8000)
  clean.route('**/*',serve)
  clean.goto('http://localhost/')
  clean.get_by_role('button',name='יצירת חשבון מנותק (ללא סנכרון)').click()
  clean.get_by_label('שם פרטי').fill('Restore')
  clean.get_by_label('שם משפחה').fill(label)
  clean.locator('input[type=password]').nth(0).fill('restore-test-password')
  clean.locator('input[type=password]').nth(1).fill('restore-test-password')
  clean.get_by_role('button',name='המשך לשאלות שחזור').click()
  for i in range(3): clean.get_by_label('התשובה').nth(i).fill('restore-answer-'+str(i))
  clean.get_by_role('button',name='יצירת החשבון').click()
  finish_intro(clean)
  clean.get_by_role('link',name='הגדרות',exact=True).click()
  clean.get_by_role('button',name='ניהול האפליקציה').click()
  clean.get_by_text('גיבוי ושחזור',exact=True).click()
  restore_picker=clean.locator('input[type=file][accept*="json"]')
  for attempt in range(2):
   restore_picker.set_input_files({'name':label+'.json','mimeType':'application/json','buffer':data})
   clean.get_by_label('סיסמת שחזור לפתיחת הגיבוי').fill(password)
   clean.get_by_role('button',name='פתיחת גיבוי מוצפן').click()
   restore=clean.get_by_role('button',name='שחזור',exact=True)
   restore.wait_for()
   if attempt==0:
    restore.click()
    clean.get_by_text('השחזור הושלם',exact=False).wait_for()
   else:
    assert not restore.is_enabled()
  clean.get_by_role('link',name='חיפוש',exact=True).click()
  clean.locator('#search-text').fill('Synthetic Merchant')
  results=clean.locator('ul[aria-label="תוצאות חיפוש"] button')
  results.filter(has_text='Synthetic Merchant').first.wait_for()
  assert results.count()==1
  clean.close()
  print('PASS clean profile and repeat restore:',label,flush=True)
 # Android's offline renderer has a dedicated phone shell and IndexedDB vault.
 # Use a fresh synthetic browser context; this is still not a native Android test.
 phone_root=root.parent/'dist-phone'
 def serve_phone(r):
  u=urlparse(r.request.url)
  if u.hostname!='localhost': return r.abort()
  file=phone_root/(u.path.lstrip('/') or 'index.html')
  if not file.is_file(): return r.fulfill(status=404,body='missing')
  return r.fulfill(status=200,body=file.read_bytes(),content_type=mimetypes.guess_type(file)[0] or 'application/octet-stream')
 phone=b.new_page(viewport={'width':390,'height':850},locale='he-IL',is_mobile=True,has_touch=True)
 phone.set_default_timeout(8000)
 phone.route('**/*',serve_phone)
 phone.goto('http://localhost/')
 phone.get_by_role('button',name='יצירת חשבון לא מקוון').click()
 phone.get_by_label('שם פרטי').fill('Phone')
 phone.get_by_label('שם משפחה').fill('Synthetic')
 phone.locator('input[type=password]').nth(0).fill('phone-test-password')
 phone.locator('input[type=password]').nth(1).fill('phone-test-password')
 phone.get_by_role('button',name='המשך לשאלות שחזור').click()
 for i in range(3): phone.get_by_label('התשובה').nth(i).fill('phone-answer-'+str(i))
 phone.get_by_role('button',name='יצירת החשבון').click()
 finish_intro(phone)
 phone.locator('.home-clean').wait_for()
 phone_home=phone.url
 phone.goto('http://localhost/#/household/import')
 phone.locator('input[type=file]').set_input_files({'name':'one.csv','mimeType':'text/csv','buffer':'תאריך,חובה,שם בית העסק\n04/12/2026,20,Phone sample'.encode()})
 select_food(phone.locator('.imp-row').first)
 phone.locator('.imp-row').first.locator('input[type=checkbox]').check()
 phone.get_by_role('button',name='ייבוא 1 פעולות').click()
 phone.get_by_text('נשמרו 1 פעולות',exact=True).wait_for()
 measure_home(phone,phone_home,1,False,[240,390])
 phone.goto('http://localhost/#/household/import')
 phone.locator('input[type=file]').set_input_files({'name':'layout.csv','mimeType':'text/csv','buffer':'\n'.join(rows).encode()})
 phone.locator('.imp-row').nth(11).wait_for()
 for i,r in enumerate(phone.locator('.imp-row').all()):
  r.get_by_label('שם העסק').fill(f'Layout sample {i}')
  select_food(r)
  r.locator('input[type=checkbox]').check()
 phone.get_by_role('button',name='ייבוא 12 פעולות').click()
 phone.get_by_text('נשמרו 12 פעולות',exact=True).wait_for()
 measure_home(phone,phone_home,13,True,[240,390])
 print('PASS dedicated Android offline renderer geometry',flush=True)
 phone.close()
 b.close()
