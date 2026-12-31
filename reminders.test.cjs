'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {upcoming,calendar,schedule,timeFor} = require('./reminders.js');
const {setup, addDevice, createService, validate, validEndpoint, hash} = require('./reminder-server.cjs');

const task = {id:'t1', title:'Экран для встречи',kind:'task', status:'new',due:'2031-02-01'};
const start = new Date(2031,1,1,8).getTime();
const endpoint = 'https://fcm.googleapis.com/fcm/send/testing_1:abc';
const origin = 'https://app.example';
const contact = 'mailto:push@example.org';

test('Local times, default 09:00, active tasks and independent follow-up date', () => {
  const followup = {...task,status:'wait',waitDate:task.due,waitTime:'08:40'};
  const rows = upcoming([followup,{...task,kind:'plan'},{...task,kind:'project'},
    {...task,status:'cancel'},{...task,status:'done'},{...task,example:true},
    {...task,due:'2031-02-29'},{...task,hour:'24:00'},{...task,hour:'07:59'}],start);
  assert.deepEqual(rows.map(e=>e.followup),[true,false]);
  assert.equal(rows[1].at,start+3600000);
  assert.equal(rows[0].at,start+40*60000);
  assert.equal(upcoming([{...followup,status:'doing'}],start).length,1);
  assert.ok(Number.isNaN(timeFor('2031-01-00','10:00')));
  assert.ok(Number.isNaN(timeFor('2031-02-02','11:60')));
  assert.deepEqual(schedule(upcoming([task,{...task,id:'t2'}],start)),[start+3600000]);
});
test('Calendar has valid UTC time, alarms, UTF-8 byte folding and escaped text', () => {
  const weird = 'Привет, мир; مرحباً 🍌'.repeat(12)+'\r\nBEGIN:VEVENT';
  const events = upcoming([{...task,id:'a\r\nEND:VEVENT',title:weird,meeting:true,status:'wait',
    waitDate:'2031-02-02',waitTime:'12:00',notes:'private note'}],start);
  const ics = calendar(events,true,start);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.split('\r\n').every(l=>Buffer.byteLength(l)<=75));
  const flat = ics.replace(/\r\n /g,'');
  assert.match(flat,/DTSTART:\d{8}T\d{6}Z/);
  assert.match(flat,/TRIGGER:-PT15M/);
  assert.match(flat,/TRIGGER:PT0S/);
  assert.ok(flat.includes('Привет\\, мир\\;'));
  assert.ok(flat.includes('متابعة'));
  assert.equal(flat.split('\r\nBEGIN:VEVENT\r\n').length,3);
  assert.equal(flat.split('\r\nEND:VEVENT\r\n').length,3);
  assert.ok(!flat.includes('private note'));
  assert.ok(!calendar([events[0]],false,start+55*60000).includes('-PT15M'));
});
test('Scheduler accepts only known push service routes and minute schedules',()=>{
  assert.equal(validEndpoint(endpoint),true);
  assert.equal(validEndpoint('https://updates.push.services.mozilla.com/wpush/v2/a1b2'),true);
  assert.equal(validEndpoint('https://web.push.apple.com/foo'),true);
  for (const e of ['https://other.example/send','https://fcm.googleapis.com/',
    'http://fcm.googleapis.com/fcm/send/test',endpoint+'?extra=1',endpoint+'#x']) {
    assert.equal(validEndpoint(e),false);
  }
  for(const body of [{endpoint,times:[1]},{endpoint,times:[start],title:'private'},{endpoint,times:new Array(4097).fill(start)}]) {
    assert.equal(validate(body,start),null);
  }
  assert.deepEqual(validate({endpoint,times:[start,start+60000,start,start-120000]},start).times,[start,start+60000]);
});
async function harness(t) {
  const state=setup(),token=addDevice(state),clock={now:start};
  const calls = [], persisted = [];
  let result=201;
  const {server,tick} = createService({state, origin, contact, save:x=>persisted.push(JSON.stringify(x)),
    send:async (...args)=>{calls.push(args);return {status:result};}, clock:()=>clock.now});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  function request(method,body,extra={}) {
    return fetch('http://127.0.0.1:'+server.address().port+'/reminders/v1', {
      method,headers:{'Content-Type':'application/json',Origin:origin,Authorization:'Bearer '+token,...extra},
      body:body ? JSON.stringify(body):undefined
    });
  }
  return {state,token,clock,calls,persisted,request,tick,respond:n=>{result=n}};
}
test('Pairing requires correct origin and code, updates replace the schedule, DELETE clears it', async t=>{
  const {request,state,token,persisted,clock,calls,tick} = await harness(t);
  assert.equal((await request('OPTIONS')).status,204);
  assert.equal((await request('GET',null,{Origin:'https://other.example'})).status,403);
  assert.equal((await request('GET',null,{Authorization:'Bearer nope'})).status,401);
  assert.equal((await (await request('GET')).json()).key,state.key);
  assert.equal((await request('PUT',{endpoint,times:[start]})).status,200);
  assert.equal((await request('PUT',{endpoint:endpoint+'x',times:[start]})).status,409);
  assert.equal((await request('PUT',{endpoint,times:[start+60000]})).status,200);
  assert.ok(!persisted.join('').includes(token));
  await tick();
  assert.equal(calls.length,0);
  assert.equal((await request('DELETE')).status,200);
  assert.deepEqual(state.devices[hash(token)],{endpoint:'',times:[]});
  clock.now+=60000;
  await tick();
  assert.equal(calls.length,0);
});
test('Due minute produces one empty, signed request and retains future alarms', async t=>{
  const {request,state,token,calls,tick,clock} = await harness(t);
  await request('PUT',{endpoint,times:[start+60000,start,start]});
  await Promise.all([tick(),tick()]);
  await tick();
  assert.equal(calls.length,1);
  const [addr,opts] = calls[0];
  assert.equal(addr,endpoint);
  assert.equal(opts.redirect,'error');
  assert.equal(opts.body.length,0);
  const parts=opts.headers.Authorization.match(/^vapid t=(\S+), k=(\S+)$/);
  assert.equal(parts[2],state.key);
  const [hdr,body,sig] = parts[1].split('.');
  const payload = JSON.parse(Buffer.from(body,'base64url'));
  assert.equal(payload.sub,contact);
  assert.equal(payload.aud,'https://fcm.googleapis.com');
  assert.equal(crypto.verify('sha256',Buffer.from(hdr+'.'+body),{key:crypto.createPublicKey(state.signingKey),dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')),true);
  assert.deepEqual(state.devices[hash(token)].times,[start+60000]);
  clock.now+=60000;
  await tick();
  assert.equal(calls.length,2);
});
test('Transient failures retry later, stale reminders expire, expired subscriptions are removed', async t=>{
  const {request,state,token,calls,tick,clock,respond} = await harness(t);
  await request('PUT',{endpoint,times:[start,start+1800000]});
  respond(503);
  await tick(); await tick();
  assert.equal(calls.length,1);
  clock.now+=960000;
  await tick();
  assert.equal(calls.length,1);
  respond(410);
  clock.now+=840000;
  await tick();
  assert.equal(calls.length,2);
  assert.equal(state.devices[hash(token)].endpoint,'');
});
test('SW push always displays a generic notification and clicks focus only this app',async ()=>{
  const events={},shown=[],focus=[];
  const scope='https://app.example/journal/';
  const self = {navigator:{language:'ar'},registration:{scope,showNotification:(...args)=>shown.push(args)},
    addEventListener:(key,handler)=>{events[key]=handler;},clients:{
      matchAll:async()=>[{url:'https://app.example/other/',focus:()=>focus.push(false)},{url:scope+'#local',focus:()=>focus.push(true)}],
      openWindow:url=>focus.push(url)
    }};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'reminder-sw.js'),'utf8'),{self,URL});
  let done;
  events.push({waitUntil:p=>{done=p},data:{text:()=>task.title}});
  await done;
  assert.equal(shown[0][1].lang,'ar');
  assert.ok(!JSON.stringify(shown).includes(task.title));
  events.notificationclick({notification:{data:{local:true},close(){}},waitUntil:p=>{done=p}});
  await done;
  assert.deepEqual(focus,[true]);
});
test('Client opt-in limits network to generic timestamps and one journal, then disconnects', async ()=>{
  const callbacks={}, storage=new Map(), calls=[], prefs=[];
  const fields={
    'reminder-host':{value:'https://reminders.example'},
    'reminder-code':{value:'X'.repeat(43)}
  };
  const location=new URL('https://app.example/app/#local');
  const document={
    addEventListener:(type,fn)=>{callbacks[type]=fn;},
    getElementById:id=>fields[id]
  };
  const localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const sub = {endpoint,unsubscribe:async()=>true};
  const navigator = {serviceWorker:{getRegistration:async()=>({
    scope:'https://app.example/app/',active:{postMessage:m=>prefs.push(m)},
    pushManager:{subscribe:async()=>sub,getSubscription:async()=>sub}
  })}};
  const Notification = {permission:'granted',requestPermission:async()=>'granted'};
  const window={isSecureContext:true,PushManager:{},Notification,addEventListener:(k,fn)=>{callbacks[k]=fn;}};
  const fetch=async (url,options)=>{
    calls.push({url,...options});
    return {ok:true,json:async()=>({key:'public-key'})};
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'reminders.js'),'utf8'),{
    document,window,location,navigator,Notification,URL,AbortSignal,fetch,localStorage,
    setTimeout,clearTimeout,setInterval:()=>{}
  });
  const api=window.BananaReminders;
  const click=reminder=>callbacks.click({target:{closest:()=>({dataset:{reminder}})}});
  api.init({ar:true,toast(){}});
  const personal = {...task,due:'2091-02-01'};
  api.sync([personal],'local');
  await callbacks.online();
  assert.equal(calls.length,0);
  assert.match(api.panel(),/تنزيل التقويم/);
  assert.match(api.button(personal),/data-reminder="one"/);
  assert.equal(api.button({...personal,status:'done'}),'');
  await click('pair');
  assert.equal(calls.length,2);
  assert.equal(calls[0].method,'GET');
  assert.equal(calls[1].method,'PUT');
  assert.deepEqual(JSON.parse(calls[1].body),{endpoint,times:[timeFor(personal.due,'09:00')]});
  assert.equal(prefs[0].local,true);
  assert.equal(prefs[0].ar,true);
  assert.ok(!JSON.stringify(calls).includes(personal.title));
  api.sync([],'another-account');
  await callbacks.online();
  assert.equal(calls.length,2);
  api.sync([],'local');
  await callbacks.online();
  assert.deepEqual(JSON.parse(calls[2].body),{endpoint,times:[]});
  await api.disconnect();
  assert.equal(calls[3].method,'DELETE');
  assert.equal(storage.size,0);
});
