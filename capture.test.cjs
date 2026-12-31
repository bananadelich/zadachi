const test=require('node:test');
const assert=require('node:assert/strict');
const {parse}=require('./capture.js');
const {readOrderLink}=require('./assistant.js');
const read=text=>parse(text,'2026-12-31');
test('Deadline uses local calendar and rolls into the next year',()=>{
 for(const phrase of ['Завтра в 10 позвонить','завтра в 10:00. Позвонить','позвонить в 10:00 завтра.','بكرا الساعة ١٠:٠٠ اتصل']){
  const x=read(phrase);assert.equal(x.date,'2027-01-01');assert.equal(x.hour,'10:00');assert.equal(x.invalid,false)
 }
 assert.equal(parse('послезавтра в 11:00 звонок','2028-02-27').date,'2028-02-29')
});
test('Meeting times including Syrian Arabic and punctuation',()=>{
 const x=read('В пятницу встреча с клиентом в 15:00');
 assert.equal(x.date,'2027-01-01');assert.equal(x.hour,'15:00');assert.equal(x.kind,'meeting');
 assert.equal(read('عندي اجتماع يوم الخميس الساعة الثالثة مساء').hour,'15:00');
 assert.equal(read('Завтра в 99:30 позвонить').invalidTime,true);
 assert.equal(read('31.02.2027 позвонить').invalid,true)
});
test('Date and amount of a monthly payment remain independent',()=>{
 for(const text of ['Каждого 15 числа оплатить 3500 рублей','Каждое 15 число оплатить 3 500 рублей','каждого 15-го оплатить 3500 рублей']){
  const plan=read(text);
  assert.equal(plan.date,'2027-01-15');assert.equal(plan.repeat,'month');assert.equal(plan.amount,'3500');assert.equal(plan.currency,'RUB')
 }
 assert.equal(read('Оплатить 15.01 аренду').amount,'');
 assert.equal(read('Оплатить 15.01 аренду').date,'2027-01-15');
 assert.equal(read('Оплатить 15.01 рубля').amount,'15.01');
 assert.equal(read('Оплатить 15.01.2027 аренду 1200 ₽').amount,'1200')
});
test('Cash drafts have no assumed currency or multi-amount guess',()=>{
 assert.equal(read('Получил зарплату 50 тысяч').amount,'50000');
 assert.equal(read('Получил зарплату 50 тысяч').currency,'');
 assert.equal(read('صرفت اليوم ٥٠٠٠ روبل على البنزين').amount,'5000');
 assert.equal(read('Потратил 830 рублей на продукты').title,'продукты');
 assert.equal(read('Потратил 30 и 80 рублей').amount,'');
 assert.equal(read('получить образцы от поставщика').kind,'task')
});
test('Read-only command is distinct from task creation',()=>{
 for(const text of ['Покажи незавершённые задачи за неделю','اعرض مهام هذا الأسبوع']){
  const x=read(text);assert.ok(x.command);assert.equal(x.range,'week');assert.equal(x.query,'')
 }
 assert.equal(read('Найди каталог').query,'каталог')
});
test('Deep links accept only a reference, a known stage and a valid date',()=>{
 assert.deepEqual(readOrderLink('#systema=0012&due=2027-01-06&stage=partial'),{ref:'0012',state:'partial',due:'2027-01-06',invalidDate:false});
 assert.equal(readOrderLink('#local'),null);
 assert.equal(readOrderLink('#systema=3%20words'),null);
 assert.equal(readOrderLink('#systema=abc3&stage=invalid').state,'');
 assert.equal(readOrderLink('#systema=abc3&due=2027-02-29').invalidDate,true)
})
