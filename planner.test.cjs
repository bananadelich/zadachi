const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fresh,project,settle,cents,pack,unpack}=require('./planner.js');
const today='2026-12-31', date='2027-01-02';
const ledger=[{id:'one',date:today,title:'',kind:'income',amount:120,currency:'RUB'}];
const row=(kind,amount,extra={})=>({id:'i',kind,title:'Plan',date,amount,currency:'RUB',repeat:'',...extra});
const budget=(...rows)=>({...fresh(today),until:date,rows});
test('existing backups and unedited ledgers stay arrays',()=>{
 assert.deepEqual(unpack(ledger),{data:ledger,forecast:null});
 assert.equal(pack(ledger,null),ledger);
 const b=budget(row('income',50));
 assert.deepEqual(unpack(JSON.parse(JSON.stringify(pack(ledger,b)))),{data:ledger,forecast:b});
 assert.throws(()=>pack(ledger,budget(row('goal',30,{repeat:'month'}))));
 assert.throws(()=>pack(ledger,budget(row('debt',0))));
 assert.throws(()=>pack(ledger,budget(row('income',1),row('debt',2))));
 assert.throws(()=>unpack({format:'future',data:ledger,forecast:{}}));
});
test('income on last day cannot fund earlier days',()=>{
 const p=project(ledger,budget(row('income',48000)),today);
 assert.equal(p.limit,6000);
 assert.equal(p.scenario,60000);
 assert.equal(p.low,'2027-01-01');
});
test('debts, goals, future entries and daily spend all affect end-of-day balances',()=>{
 const b=budget(row('goal',3000),row('debt',1500,{id:'j',date:today}));
 b.daily.RUB=2200;
 const p=project([...ledger,row('expense',10)],b,today);
 assert.equal(p.outgoing,5500);
 assert.equal(p.limit,2166);
 assert.equal(p.firstGap,date);
 assert.equal(p.scenario,-100);
 assert.deepEqual(p.days.map(d=>d.end),[8300,6100,-100]);
});
test('separate work debt, foreign currency and undated records do not enter balance',()=>{
 const p=project([...ledger,row('plan',30,{separate:true}),row('expense',1,{date:''}),
   row('income',800,{currency:'USD'})],budget(row('bill',40,{currency:'SYP'})),today,x=>x.separate);
 assert.equal(p.limit,4000);assert.equal(p.undated,1);assert.equal(p.base,12000);
});
test('overdue outflow reserved, overdue income skipped, month end capped and leap year honored',()=>{
 const b=budget(row('bill',100,{repeat:'month',date:'2023-12-31'}),
   row('income',50,{id:'j',date:'2024-01-29',repeat:'day'}));
 b.until='2024-03-31';
 const p=project([],b,'2024-01-31');
 assert.equal(p.overdue,1);assert.equal(p.missed,2);
 assert.equal(p.outgoing,400);assert.equal(p.incoming,p.days.length*50);
 assert.equal(p.days.find(d=>d.date==='2024-02-29').change,-50);
 assert.equal(p.days.at(-1).change,-50);
 assert.equal(p.limit,0);
});
test('settling a recurring debt advances it and creates one real expense',()=>{
 const b=budget(row('debt',1234,{repeat:'week'}));
 const [rows,next]=settle(ledger,b,'i',today,'payment',()=> 'other');
 assert.equal(rows[1].amount,12.34);assert.equal(rows[1].kind,'expense');
 assert.equal(next.rows[0].date,'2027-01-09');
 assert.equal(project(rows,next,today).base,project(ledger,b,today).base);
 assert.equal(ledger.length,1);assert.equal(b.rows[0].date,date);
});
test('parse exact ru/ar amounts, reject invalid dates and oversize totals',()=>{
 assert.equal(cents('1 210,13'),121013);
 assert.equal(cents('١٬٢٣٤٫٠٥'),123405);assert.equal(cents('-0,02'),-2);
 for(const v of ['','1e4','1.002','4,5,0']) assert.ok(Number.isNaN(cents(v)));
 assert.throws(()=>pack([],budget(row('bill',2,{date:'2027-02-29'}))));
 assert.throws(()=>project([],{...budget(),until:'2028-01-01'},today));
 const b=budget();b.daily.RUB=1e14;b.until='2027-12-31';
 assert.throws(()=>project([],b,today));
});
test('monthly plans keep the intended day when the next month is shorter',()=>{
 const b=budget(row('bill',2500,{date:'2027-01-31',repeat:'month'}));
 b.until='2027-04-30';
 const [,feb]=settle([],b,'i','2027-01-31','paid',()=> 'other');
 assert.equal(feb.rows[0].date,'2027-02-28');
 const p=project([],feb,'2027-02-01');
 assert.deepEqual(p.days.filter(d=>d.events.length).map(d=>d.date),['2027-02-28','2027-03-31','2027-04-30']);
 const [,mar]=settle([],feb,'i','2027-02-28','paid',()=> 'other');
 assert.equal(mar.rows[0].date,'2027-03-31');
});
