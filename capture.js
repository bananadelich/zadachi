/* Shared text / speech parser. Calendar dates are local, never UTC conversions. */
(function(root){
'use strict';
const pad=n=>String(n).padStart(2,'0');
const key=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
const local=k=>new Date(k+'T12:00:00');
function add(k,n){const d=local(k);d.setDate(d.getDate()+n);return key(d)}
const words=['','الواحدة','الثانية','الثالثة','الرابعة','الخامسة','السادسة','السابعة','الثامنة','التاسعة','العاشرة','الحادية عشرة','الثانية عشرة'];
const weekdays=[/воскресень|الأحد|الاحد/,/понедельник|الاثنين|الإثنين/,/вторник|الثلاثاء/,/сред[ау]|الأربعاء|الاربعاء/,/четверг|الخميس/,/пятниц|الجمعة/,/суббот|السبت/];
const months=['январ','феврал','март','апрел','мая','июн','июл','август','сентябр','октябр','ноябр','декабр'];
function valid(y,m,n){const k=y+'-'+pad(m)+'-'+pad(n);return key(local(k))===k?k:''}
function upcoming(today,n){
 const d=local(today);d.setDate(1);
 for(let i=0;i<14;i++){
  const k=valid(d.getFullYear(),d.getMonth()+1,n);
  if(k>=today)return k;
  d.setMonth(d.getMonth()+1)
 }
 return ''
}
function parse(raw,today=key(new Date()),defaultKind='task'){
 raw=raw.trim();
 let text=raw.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/[ً-ْ]/g,'').replace(/٫/g,'.').replace(/٬/g,'');
 const s=text.toLowerCase();
 const command=/^(?:покажи(?:те)?|выведи|показать|найди|اعرض|ورجيني|أظهر|اظهر|ابحث)(?:\s|$)/.test(s);
 if(command){
  const range=/недел|أسبوع|اسبوع/.test(s)?'week':/просроч|متأخر/.test(s)?'late':/сегодня|اليوم/.test(s)?'due':/ожидани|жду|انتظار/.test(s)?'wait':'all';
  const query=s.replace(/^\S+\s*/, '').replace(/[.!?،؟]+$/,'');
  const generic=/^(?:(?:все|мои|на|за|последн[юие]+|эту|текущую|недел[юи]|сегодня|просроченн[ыа-яё]*|незаверш[её]нн[ыа-яё]*|невыполненн[ыа-яё]*|активны[ех]|задач[иа]?|встреч[иу]?|в|ожидании|жду|записи|المهام|مهام|المواعيد|الاجتماعات|غير|المكتملة|هذا|الأسبوع|الاسبوع|اليوم|المتأخرة|قيد|الانتظار)(?:\s+|$))+$/i.test(query);
  return {command:true,range,filter:/встреч|الاجتماعات|المواعيد/.test(s)?'meet':'all',query:generic?'':query,raw}
 }
 const currency=/доллар|usd|\$|دولار/.test(s)?'USD':/لير[ةها]|ليرات|ل\.\s*س|syp|сирийск[а-я]*\s+лир/.test(s)?'SYP':/руб|₽|rub|روبل/.test(s)?'RUB':'';
 const money=currency||/\d|тысяч|ألف|آلاف/.test(s);
 const kind=/предстоит оплат|заплатить|оплатить|плат[её]ж|надо платить|سأدفع|دفع الفاتورة|دفع فاتورة|علي دفع|لازم (?:ادفع|أدفع)/.test(s)?'plan':
 /получил[аи]? |зачислен|заработал|доход|استلمت|قبضت|وصلني/.test(s)&&money?'income':
 /потрат|расход|купил|заплатил|оплатил|صرف|دفعت|اشتريت/.test(s)&&money?'expense':
 /встреч[ауиеой]?(\s|$|,)|совещани|اجتماع|موعد/.test(s)?'meeting':defaultKind;
 const financial=['plan','income','expense'].includes(kind);
 let date=today,hour='',repeat='',amount='',invalid=false,invalidTime=false;
 const recurrence=/(?:кажд(?:ого|ую|ый|ое)|ежедневно|ежемесячно|еженедельно|كل\s|يوميا|أسبوعيا|شهريا)/i.test(s);
 if(recurrence)repeat=/месяц|ежемесячно|числ[ао]|кажд(?:ое|ого)\s+\d{1,2}-(?:е|го)|شهر/.test(s)?'month':/недел|еженедельно|أسبوع|اسبوع/.test(s)||weekdays.some(r=>r.test(s))?'week':/ежедневно|каждый день|كل يوم|يوميا/.test(s)?'day':'';
 if(financial&&kind!=='plan')repeat='';
 const absolute=s.match(/(?:^|\s)(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?(?=$|\s|[,!؟،?]|\.(?!\d))/);
 const named=s.match(/(?:^|\s)(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+(\d{4}))?/);
 const day=s.match(/(?:^|\s)(?:кажд(?:ого|ое)\s+)?(\d{1,2})(?:-(?:е|го))?\s*числ[ао]|(?:^|\s)(?:числа|يوم|кажд(?:ого|ое)\s+)\s*(\d{1,2})(?!\d)(?:-(?:е|го))?/);
 const iso=s.match(/(?:^|\s)(\d{4})-(\d\d)-(\d\d)(?=$|\s|[,!؟،?]|\.(?!\d))/);
 const rel=s.match(/(?:^|\s)(послезавтра|завтра|вчера|сегодня|بعد غد[ا]?|بعد بكر[اة]|غد[ا]?|بكر[هةا]|أمس|امبارح|اليوم)(?=$|\s|[,!؟،?]|\.(?!\d))/);
 const weekday=weekdays.findIndex(r=>r.test(s));
 const cut=m=>{text=text.slice(0,m.index)+' '+text.slice(m.index+m[0].length)};
 if(iso){date=valid(+iso[1],+iso[2],+iso[3]);cut(iso)}
 else if(named||absolute && (!financial||absolute[3]||absolute[0].includes('/')||
  kind==='plan'&&+absolute[1]<=31&&+absolute[2]<=12&&!/^\s*(?:р(?:уб[а-я]*)?\.?|₽|usd|доллар|\$|روبل|دولار|ليرة)(?:\s|$|[.,])/i.test(s.slice(absolute.index+absolute[0].length)))){
  const m=named||absolute,month=named?months.findIndex(p=>m[2].startsWith(p))+1:+m[2];
  const year=+m[3]||local(today).getFullYear();
  date=valid(year,month,+m[1]);
  if(!m[3]&&date&&date<today&&(!financial||kind==='plan'))date=valid(year+1,month,+m[1]);
  cut(m)
 }else if(rel){
  date=add(today,/послезавтра|بعد/.test(rel[1])?2:/завтра|غد|بكر/.test(rel[1])?1:/вчера|أمس|امبارح/.test(rel[1])?-1:0);cut(rel)
 }else if(day){
  date=upcoming(today,+(day[1]||day[2]));cut(day)
 }else if(weekday>=0){
  date=add(today,(weekday-local(today).getDay()+7)%7||7);
  text=text.replace(/(?:^|\s)(?:(?:в|во|каждую|каждый|каждое|يوم|كل)\s+)?(?:понедельник|вторник|среду|среда|четверг|пятницу|пятница|субботу|суббота|воскресенье|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة|السبت)(?=\s|$|,)/i,' ')
 }else if(/без срока|без даты|بدون تاريخ/.test(s))date='';
 if(!date&&!/без срока|без даты|بدون تاريخ/.test(s))invalid=true;
 for(let i=12;i>0;i--)text=text.replace('الساعة '+words[i],'الساعة '+i);
 const time=text.match(/(?:^|\s)(?:(?:الساعة|الساعه|в|к)\s+(\d{1,2})(?::(\d\d))?|(\d{1,2}):(\d\d))(?:\s+(вечера|утра|дня|ночи|صباحا?|مساء|بعد الظهر))?(?=$|\s|[,!،؟?]|\.(?!\d))/i);
 if(time){
  let h=+(time[1]||time[3]),m=+(time[2]||time[4]||0);
  if(h<12&&/вечер|дня|مساء|بعد الظهر/i.test(time[5]))h+=12;
  if(h===12&&/ночи|صباح/i.test(time[5]))h=0;
  if(h>23||m>59)invalid=invalidTime=true;
  else{hour=pad(h)+':'+pad(m);cut(time)}
 }
 if(financial){
  const moneyText=text.toLowerCase().replace(/(\d)\s+(?=\d{3}(?!\d))/g,'$1').replace(/خمسة آلاف|خمسة الاف|пять тысяч/g,'5000').replace(/ألفين|الفين|две тысячи/g,'2000').replace(/(\d+(?:[.,]\d+)?)\s*(?:тыс[а-я]*\.?|آلاف|الاف|ألف)/g,(_,n)=>String(Number(n.replace(',','.'))*1000));
  const nums=moneyText.match(/\d+(?:[.,]\d+)?/g);
  if(nums?.length===1&&!/\d[.,]\d{3}|[-−]\s*\d/.test(moneyText))amount=nums[0].replace(',','.')
 }
 let title=financial?text.replace(/^.*?(?:على|\sна)\s+(?=[а-яёА-ЯЁء-ي])/u,''):text.replace(/^\s*(?:напомни(?: мне)?|добавь задачу|ذكرني)\s+/i,'');
 title=title.replace(/(?:^|\s)(?:каждый день|каждую неделю|каждый месяц|ежедневно|ежемесячно|еженедельно|без срока|без даты|كل يوم|كل أسبوع|كل شهر|بدون تاريخ)(?=\s|$)/gi,' ').trim().replace(/^[,،.\s]+|[\s,،.]+$/g,'').replace(/\s+/g,' ');
 return {kind,title:title||raw,date,hour,repeat,amount,currency,raw,invalid,invalidTime}
}
const api={parse};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.BananaCapture=api;
})(globalThis);
