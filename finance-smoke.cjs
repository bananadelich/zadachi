const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try {
 for(const lang of ['ru','ar']){
 const page=await browser.newPage({viewport:{width:Number(process.env.WIDTH||360),height:800}});
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
 page.setDefaultTimeout(3000);
 await page.addInitScript(lang=>localStorage.setItem('journal.lang',lang),lang);
 await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href+'#local');
 const click=s=>page.locator(s).click(),input=(s,v)=>page.locator(s).fill(v);
 try {
 const finance=async()=>{await click('[data-v="money"],[data-tab="money"]'); await click('[data-v="personal"]');};
 await finance();
 await input('#pass','mock-passphrase');
 await input('#again','mock-passphrase');
 await click('#authcash button');
 await click('[data-v="forecast"]');
 await click('[data-budget=settings]');
 await input('[name=cash]','4500');await input('[name=daily]','100');await click('[name=show]');
 await click('#bp-form button.hot');
 await page.waitForSelector('#bp-form',{state:'hidden'});
 await click('[data-budget=add]');await input('[name=title]','synthetic xxx'); await input('[name=amount]','١٥٠٠');
 await click('#bp-form button.hot');
 await page.waitForSelector('.bp-item');
 assert(!await page.evaluate(()=>JSON.stringify(localStorage).includes('synthetic xxx')));

 const flow=await page.evaluate(()=>[document.documentElement.scrollWidth,document.querySelector('#main').clientWidth,document.querySelector('#main').scrollWidth]);
 assert.equal(flow[1],flow[2]);

 await click('[data-v="full"]');
 const getBackup=async()=>{
  const [download]=await Promise.all([page.waitForEvent('download'),click('[data-x=backup]')]);
  const buffer=await require('node:fs/promises').readFile(await download.path());
  assert(!buffer.toString().includes('synthetic xxx'));
  return {name:'synthetic.json',mimeType:'application/json',buffer};
 };
 const restore=async file=>{
  await click('[data-x=lock]');
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('[data-x=restore]')]);
  await chooser.setFiles(file);
  await input('#pass','mock-passphrase');
  page.once('dialog',d=>d.accept());await click('#authcash button');
  await page.waitForSelector('#authcash',{state:'hidden'});
 };
 const backup=await getBackup();
 await click('[data-x=clearBook]');await click('#clearConfirm');await click('#clearNow');
 await page.waitForSelector('#clearNow',{state:'hidden'});
 await click('[data-v="forecast"]');
 assert.equal(await page.locator('.bp-item').count(),0);
 await restore(backup);
 await click('[data-v="forecast"]');
 await page.waitForSelector('.bp-item');
 await page.reload();await finance();await input('#pass','mock-passphrase');await click('#authcash button');
 await click('[data-v="full"]');
 await click('[data-x=pinSetup]');
 const pin=String(Math.floor(100000+Math.random()*800000));
 await input('#verifyPass','mock-passphrase');
 await input('#newPin',pin);await input('#repeatPin',pin);
 await click('#pinSetup button');await page.waitForSelector('#pinSetup',{state:'hidden'});
 await click('[data-x=lock]');await click('[data-x=unlock]');
 await input('#pinCode',pin);
 await click('#pinLogin button');await page.waitForSelector('#pinLogin',{state:'hidden'});
 await click('[data-v="forecast"]');await page.waitForSelector('.bp-item');
 await click('[data-v="full"]');await click('[data-x=password]');
 await input('#newpw','mock-phrase-two');await input('#confirmnew','mock-phrase-two');await click('#pwchange button');
 await page.waitForSelector('#pwchange',{state:'hidden'});
 await click('[data-x=lock]');await click('[data-x=unlock]');
 await input('#pass','mock-phrase-two');await click('#authcash button');
 await click('[data-v="forecast"]');await click('[data-budget=edit]');
 page.once('dialog',d=>d.accept());await click('[data-budget=settle]');
 await page.waitForSelector('#bp-form',{state:'hidden'});
 assert.equal(await page.locator('.bp-item').count(),0);
 await click('[data-v="simple"]');
 assert((await page.locator('.simpleRows').innerText()).includes('synthetic xxx'));
 await click('[data-v="tasks"],[data-tab="tasks"]');await page.waitForSelector('.bp-summary');
 await click('.bp-summary [data-x=lock]');await page.waitForSelector('.bp-summary',{state:'hidden'});
 await click('[data-tab=money]');
 await click('[data-v=work]');
 await input('#pass','mock-passphrase');
 await input('#again','mock-passphrase');
 await click('#authcash button');await click('[data-v="forecast"]');
 assert.equal(await page.locator('.bp-item').count(),0);
 await click('[data-v="full"]');
 const legacy=await getBackup();
 await restore(legacy);
 await click('[data-v="forecast"]');
 assert.equal(await page.locator('.bp-item').count(),0);
 assert.deepEqual(errors,[]);
 console.log(lang,'Forecast, backup, PIN, password and work vault passed');
 } finally {await page.close()}
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
