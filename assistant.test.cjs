const test=require('node:test');
const assert=require('node:assert/strict');
const {parseOrders,draft,reference,toTSV,prioritize,defaultOrder,scheduleData}=require('./assistant.js');
test('Pasted Google Sheets rows preserve leading zeroes, ignore unrelated columns and flag duplicates',()=>{
  const text='\ufeffКлиент\t№ заказа\tСтатус\tДата отгрузки\r\n"client\nprivate"\t0012\tНа складе\t01.02.2027\r\nprivate\t0012\tНа складе\t01.02.2027';
  const {orders,skipped}=parseOrders(text);
  assert.equal(skipped,1);
  assert.deepEqual(orders,[{ref:'0012',state:'На складе',due:'2027-02-01',invalidDate:false}]);
  const d=draft(orders[0],false);
  assert.equal(d.title,'Systema №0012 · Проверить сборку на складе');
  assert.equal(d.kind,'task');
  assert.doesNotMatch(JSON.stringify(d),/private/);
  assert.equal(reference({title:'Изменено',notes:d.raw}),'0012');
});
test('Arabic digits, no header, unknown deadlines, errors and row count',()=>{
  const order=parseOrders('رقم الطلب;الحالة;الموعد\n١٠٢;تم الشحن;٣١.٠٢.٢٠٢٧').orders[0];
  assert.equal(order.invalidDate,true);
  assert.equal(draft(order,true).title,'Systema №102 · تأكيد الاستلام');
  assert.equal(order.due,'');
  assert.equal(parseOrders('Заказ №А-05/21').orders[0].ref,'А-05/21');
  assert.equal(parseOrders('A-91,"1, 2",2028-02-29').orders[0].due,'2028-02-29');
  for(const s of ['=ROW(1)','"unterminated','<img src=x>', '123\n'.repeat(101), '123,4,5,6'])assert.throws(()=>parseOrders(s));
});
test('An order reference does not copy other notes, split cells or create a formula',()=>{
  const row=toTSV({notes:'Systema №098\nprivate',title:' =9+9\n\tTest',due:'',hour:'',status:'wait'});
  assert.equal(row,"098\t'=9+9 Test\t\t\twait");
});
const tasks=[
  {id:'private1',title:'secret title',notes:'secret notes',due:'2027-01-03',status:'later'},
  {id:'private2',title:'classified',meeting:true,due:'2026-12-31',hour:'14:30',status:'new'},
  {id:'private3',title:'hidden',due:'2026-12-29',status:'wait'},
  {id:'private4',title:'hidden',urgent:true,hour:'secret',status:'secret'}
];
const data=defaultOrder(scheduleData(tasks,'2026-12-31'));
test('Local order prioritizes today appointments, overdue and urgent before deferrals',()=>{
  assert.deepEqual(data.map(x=>x.id),[1,2,3,0]);
  assert.equal(data[3].daysUntilDue,3);
  assert.equal(data[1].daysUntilDue,-2);
  assert.equal(data[2].time,'');
});
test('Browser model receives metadata only, ranking does not mutate tasks, and session always closes',async()=>{
  let destroyed=0,reply='[1,3,0]';
  const model={
    availability:async()=> 'available',
    create:async()=>({
      async prompt(text){
        assert.doesNotMatch(text,/private|secret|hidden|classified|title|notes|2027/);
        return reply;
      },
      destroy(){destroyed++;}
    })
  };
  const top=await prioritize(model,data,new AbortController().signal,()=>{});
  assert.deepEqual(top.map(t=>t.id),[2,0,1]);
  assert.equal(destroyed,1);
  for(const bad of ['[0,0,0]','[1,2,5]','[0]','null','[1,2,"0"]','no']) {
    reply=bad;
    await assert.rejects(prioritize(model,data));
  }
  assert.equal(destroyed,7);
  assert.equal(tasks[0].title,'secret title');
  await assert.rejects(prioritize(null,data));
});
test('RU and AR controls forward search, creation and duplicate handling through explicit review',()=>{
  const {open}=require('./assistant.js');
  const {parse}=require('./capture.js');
  const original=globalThis.document;
  class Field {
    constructor(tag){this.tag=tag;this.children=[];this.style={};this.classList={toggle(){}};this.value='';}
    append(e){this.children.push(e);if(this.tag==='select'&&this.children.length===1)this.value='0';}
    replaceChildren(){this.children=[];}
    setAttribute(k,v){this[k]=v;}
    list(){return [this,...this.children.flatMap(c=>c.list())];}
    click(text){const match=this.list().find(e=>e.tag==='button'&&e.textContent===text);assert.ok(match&&!match.disabled,text);match.onclick();}
  }
  globalThis.document={createElement:tag=>new Field(tag)};
  try{
    for(const ar of [false,true]){
      const L=(a,b)=>ar?b:a;
      const panel=new Field('div');
      const pop={querySelector:()=>panel,close:()=>pop.closed=true};
      const review=[],commands=[],opened=[];
      const existing={id:'old',title:'Systema №100 · job',notes:'private',due:'2026-12-30',status:'wait'};
      open({modal(){},pop,editor:t=>t.command ? commands.push(t) : review.push(t),openSheet:id=>opened.push(id),
        interpret:parse,ar,today:'2026-12-31',tasks:[existing],initial:L('Покажи задачи','اعرض المهام')});
      panel.click(L('Показать результаты','عرض النتائج'));
      assert.equal(commands.length,1);
      panel.click(L('Заказы Systema','طلبات Systema'));
      const source=panel.list().find(el=>el.placeholder?.includes(';'));
      source.value='№\t№ заказа\tСтатус\tСрок\n1\t100\tЧастично отгружен\t01.05.2027';
      source.oninput();
      panel.click(L('Показать заказы','عرض الطلبات'));
      assert.equal(review.length,0);
      panel.click(L('Проверить задачу','مراجعة المهمة'));
      assert.equal(review[0].raw,'Systema №100');
      assert.equal(review[0].date,'2027-05-01');
      assert.equal(review[0].title,L('Systema №100 · Уточнить остаток','Systema №100 · متابعة الكمية المتبقية'));
      panel.click(L('Уже есть задача · Открыть','المهمة موجودة · فتح'));
      assert.deepEqual(opened,['old']);
      assert.equal(pop.closed,true);
    }
  }finally{if(original===undefined)delete globalThis.document;else globalThis.document=original;}
});
