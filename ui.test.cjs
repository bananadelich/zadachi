/* Run this suite with Node and Playwright installed. Uses a loopback server and throwaway browser profiles. */
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {chromium}=require('playwright');
const types={js:'application/javascript',css:'text/css',html:'text/html',png:'image/png',svg:'image/svg+xml',jpg:'image/jpeg',webmanifest:'application/manifest+json'};
let browser,server,url;
test.before(async()=>{
 server=http.createServer(async(req,res)=>{
  try{
   const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
   const type=types[path.extname(name).slice(1)];
   if(!type||path.basename(name)!==name)throw Error();
   const bytes=await fs.readFile(path.join(__dirname,name));
   res.writeHead(200,{'Content-Type':type});res.end(bytes)
  }catch{res.writeHead(404);res.end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 url='http://127.0.0.1:'+server.address().port+'/#local';
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true})
});
test.after(async()=>{await browser?.close();server.close()});
for(const [width,lang] of [[1366,'ru'],[390,'ru'],[320,'ru'],[360,'ar'],[1366,'ar']]){
 test('Journal flows '+width+' '+lang,async t=>{
  const ar=lang==='ar',height=width>800?900:830;
  const page=await browser.newPage({viewport:{width,height},locale:ar?'ar-SY':'ru-RU',timezoneId:'Europe/Moscow'});
  t.after(()=>page.context().close());
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  await page.addInitScript(lang=>localStorage.setItem('journal.lang',lang),lang);
  await page.clock.setFixedTime(new Date('2026-12-31T07:00:00Z'));
  page.setDefaultTimeout(4500);
  const c=s=>page.locator(s).click(),input=(s,v)=>page.locator(s).fill(v);
  const val=s=>page.locator(s).inputValue();
  const shot=async n=>{if(process.env.UI_SHOTS)await page.screenshot({path:path.join(process.env.UI_SHOTS,lang+width+'-'+n+'.png')})};
  const fit=async()=>{
   const clipped=await page.evaluate(()=>[...document.querySelectorAll('body,.app,main,#dyn,.daily,.figures button,#pop[open],.sheet-body,.grid,.cashBar,nav')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className||el.tagName,el.clientWidth,el.scrollWidth]));
   assert.deepEqual(clipped,[])
  };
  await page.goto(url);await page.waitForSelector('#q-input');
  await shot('welcome');await fit();
  assert.equal(await page.locator('.board.tb>.kcol').count(),width<760?0:4);
  const save=()=>c('#record button:not([type="button"])');
  const quick=async text=>{await input('#q-input',text);await c('#q-action')};
  await quick(ar?'بكرا الساعة ١٠:٠٠ اتصل بالمورد':'Завтра в 10:00 позвонить поставщику');
  assert.equal(await val('#when'),'2027-01-01');assert.equal(await val('#hour'),'10:00');
  assert.equal(await val('#kind'),'task');await shot('preview');await fit();await save();
  assert.equal(await val('#q-input'),'');
  await c('[data-day=kind][data-v=meet]');
  await quick(ar?'الساعة ١٦:٠٠ مراجعة الألوان':'В 16:00 согласование образцов ткани');
  assert.equal(await val('#kind'),'meeting');assert.equal(await val('#hour'),'16:00');
  await save();
  assert.equal(await page.locator('[data-day=kind][data-v=meet]').getAttribute('aria-pressed'),'true');
  assert.match(await page.locator('#toast').textContent(),ar?/الاجتماع/:/Встреча/);
  assert.equal(await page.locator('#dyn [data-act=open]').count(),1);
  await c('[data-day=kind][data-v=all]');
  await quick(ar?'أمس مراجعة الفاتورة مع العميل':'Вчера проверить счёт с клиентом');
  assert.equal(await val('#kind'),'task');
  await save();
  await c('[data-day=slice][data-v=late]');
  assert.equal(await page.locator('#dyn [data-act=open]').count(),1);
  await c('#dyn [data-act=open]');await c('[data-act=status][data-st=wait]');
  await input('#waitWho',ar?'المخزن':'Склад');await input('#waitFor',ar?'تأكيد':'Подтверждение');
  await c('[data-day=follow][data-v="3"]');assert.equal(await val('#waitDate'),'2027-01-03');
  await shot('wait');await fit();
  const [file]=await Promise.all([page.waitForEvent('download'),c('[data-reminder=one]')]);
  const ics=await fs.readFile(await file.path(),'utf8');assert.match(ics,/BEGIN:VALARM/);assert.match(ics,/20270103T060000Z/);
  await c('#sheet [data-act=close]');
  await c('[data-day=slice][data-v=all]');
  await quick(ar?'إرسال الكتالوج':'Отправить каталог тканей');await save();
  await shot('board');await fit();
  await c('.capture form>button[data-day=find]:first-child');await input('#q-input',ar?'المخزن':'склад');
  assert.equal(await page.locator('#dyn [data-act=open]').count(),1);
  await c('#q-action');await quick(ar?'اعرض المهام المتأخرة':'Покажи просроченные задачи');
  assert.equal(await page.locator('#dyn [data-act=open]').count(),1);
  await c('[data-day=slice][data-v=all]');
  await c('[data-day=view]');await shot('switch');await fit();
  await c('[data-tab=calendar]');await fit();await shot('calendar');
  await c('[data-x=month][data-v="1"]');await c('[data-x=day][data-v="2027-01-03"]');
  assert.equal(await page.locator('#dyn [data-act=open]').count(),1);
  await c('[data-tab=tasks]');await c('#prefs [data-x=theme]');await shot('dark');
  await c('#prefs [data-x=settings]');await shot('settings');await fit();await c('#pop [data-x=close]');
  await c('#dyn [data-act=toggle] >> nth=0');
  await c('[data-day=slice][data-v=done]');
  assert.equal(await page.locator('#dyn [data-act=open]').count(),1);
  await c('[data-day=slice][data-v=all]');
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.reload();await page.waitForSelector('#q-input');
  assert.equal(await page.locator('.board.tb>.kcol').count(),width<760?4:0);
  await page.context().setOffline(true);await page.reload();await page.waitForSelector('#q-input');
  await c('[data-day=slice][data-v=wait]');
  if(await page.locator('#dyn [data-act=open]').count()){
   await c('#dyn [data-act=open]');assert.equal(await val('#waitWho'),ar?'المخزن':'Склад')
  }
  assert.deepEqual(errors,[])
 })
}
test('Order handoff, duplicate, local file import and user confirmation',async t=>{
 const p=await browser.newPage();t.after(()=>p.context().close());
 p.setDefaultTimeout(4500);
 const link=url+'&systema=0012&stage=partial&due=2027-02-01';
 await p.goto(link);await p.waitForSelector('#order-review');
 assert.equal(p.url(),url);assert.equal(await p.locator('.kcard').count(),0);
 await p.click('#order-review');
 assert.match(await p.inputValue('#description'),/0012 · Уточнить остаток/);
 assert.equal(await p.inputValue('#when'),'2027-02-01');
 await p.click('#record .hot');await p.waitForSelector('.kcard');
 await p.goto('about:blank');await p.goto(link);await p.click('#order-review');
 assert.equal(await p.inputValue('#f-notes'),'Systema №0012');await p.click('#sheet [data-act=close]');
 await p.click('[data-x=more]');await p.click('[data-x=assistant]');
 await p.getByText('Заказы Systema',{exact:true}).click();
 await p.setInputFiles('#assistant-panel input[type=file]',{name:'example.csv',mimeType:'text/csv',buffer:Buffer.from('№ заказа;Статус;Срок\n345;На складе;25.01.2027')});
 await p.getByText('Проверить задачу',{exact:true}).click();assert.match(await p.inputValue('#description'),/345 · Проверить сборку/);
 await p.click('#record [data-x=close]');assert.equal(await p.locator('.kcard').count(),1)
});
test('Monthly task, undo and month end, including a non-leap February',async t=>{
 const p=await browser.newPage();t.after(()=>p.context().close());p.setDefaultTimeout(4000);
 await p.clock.setFixedTime(new Date('2027-01-31T12:00:00Z'));await p.goto(url);
 await p.fill('#q-input','Ежемесячно проверить договор');await p.press('#q-input','Enter');
 assert.equal(await p.inputValue('#repeat'),'month');
 await p.click('#record .hot');
 const done=()=>p.click('.board.tb .kmark');
 await done();await p.click('#toast-act');assert.equal(await p.locator('.board.tb .kmark').count(),1);
 await done();await p.click('.board.tb .kbody');assert.equal(await p.inputValue('#f-due'),'2027-02-28');
 await p.click('#sheet [data-act=close]');await done();await p.click('.board.tb .kbody');
 assert.equal(await p.inputValue('#f-due'),'2027-03-31')
});
test('Quick financial phrase is never stored in the task journal',async t=>{
 const p=await browser.newPage();t.after(()=>p.context().close());p.setDefaultTimeout(4500);
 await p.goto(url);await p.fill('#q-input','Потратил 830 рублей на продукты');await p.press('#q-input','Enter');
 await p.click('[data-x=acceptFinance]');await p.click('[data-v=personal]');
 await p.fill('#pass','abc-test123');await p.fill('#again','abc-test123');await p.click('#authcash button');
 assert.equal(await p.inputValue('#amount'),'830');assert.equal(await p.inputValue('#kind'),'expense');
 assert.equal(await p.inputValue('#currency :checked'),'RUB');
 await p.click('#record .hot');await p.waitForSelector('.simpleRows');
 await p.click('[data-tab=tasks]');assert.equal(await p.locator('.kcard').count(),0);assert.equal(await p.inputValue('#q-input'),'');
 assert.ok(await p.evaluate(()=>!JSON.stringify(localStorage).includes('продукты')))
});
