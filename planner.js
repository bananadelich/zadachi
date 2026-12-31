/* Bananasist · local-only forecast. Monetary values below are integer hundredths. */
(function (root) {
  'use strict';
  const DAY = 86400000, MAX = 1e14, UNITS = ['RUB','USD','SYP'];
  const dateOK = s => typeof s === 'string' && /^[1-9]\d{3}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && iso(Date.parse(s)) === s;
  const iso = ms => new Date(ms).toISOString().slice(0,10);
  const day = (s,n) => iso(Date.parse(s)+n*DAY);
  const diff = (a,b) => (Date.parse(a)-Date.parse(b))/DAY;
  function advance(s, repeat, n=1, anchor) {
    if (!n) return s;
    if (repeat !== 'month') return day(s,n*(repeat==='week'?7:1));
    const d = new Date(s), month = d.getUTCMonth()+n;
    const end = new Date(Date.UTC(d.getUTCFullYear(),month+1,0)).getUTCDate();
    return iso(Date.UTC(d.getUTCFullYear(),month,Math.min(end,anchor||d.getUTCDate())));
  }
  function cents(input) {
    const raw = String(input).trim().replace(/[٠-٩۰-۹]/g,c=>c.charCodeAt(0)%16)
      .replace(/[\s٬]/g,'').replace(/[,٫]/g,'.');
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(raw)) return NaN;
    const [whole,fraction=''] = raw.replace('-','').split('.');
    const value = Number(whole)*100+Number(fraction.padEnd(2,'0'));
    return value<=MAX ? (raw.startsWith('-')?-value:value) : NaN;
  }
  function safe(n) {
    if (!Number.isSafeInteger(n)) throw RangeError('Amount outside exact range');
    return n;
  }
  function validate(b) {
    if (!b || !UNITS.includes(b.unit) || !dateOK(b.until) || typeof b.show!=='boolean' ||
        !Array.isArray(b.rows) || new Set(b.rows.map(x=>x.id)).size!==b.rows.length ||
        !UNITS.every(c=>Number.isSafeInteger(b.adjust?.[c]) && Number.isSafeInteger(b.daily?.[c]) &&
          b.daily[c]>=0 && b.daily[c]<=MAX)) throw Error('Invalid forecast');
    for (const x of b.rows) {
      if (!x || typeof x.id!=='string' || !/^[\w-]{1,100}$/.test(x.id) ||
          !['income','debt','goal','bill'].includes(x.kind) ||
          typeof x.title!=='string' || !x.title.trim() || x.title.length>140 ||
          !dateOK(x.date) || !UNITS.includes(x.currency) ||
          !Number.isSafeInteger(x.amount) || x.amount<=0 || x.amount>MAX ||
          !['','day','week','month'].includes(x.repeat) || (x.kind==='goal' && x.repeat) ||
          (x.anchor!=null && (!Number.isInteger(x.anchor) || x.anchor<1 || x.anchor>31))) {
        throw Error('Invalid forecast item');
      }
    }
    return b;
  }
  // Existing vaults and backups stay byte-format compatible until a forecast is saved.
  const pack = (data,b) => b ? {format:'bananasist-plans-1',data,forecast:validate(b)} : data;
  function unpack(raw) {
    if (Array.isArray(raw)) return {data:raw,forecast:null};
    if (raw?.format!=='bananasist-plans-1' || !Array.isArray(raw.data)) throw Error('Invalid vault');
    return {data:raw.data,forecast:validate(raw.forecast)};
  }
  const fresh = (date,unit='RUB') => ({
    unit,until:day(date,29),show:false,rows:[],
    adjust:{RUB:0,USD:0,SYP:0},daily:{RUB:0,USD:0,SYP:0}
  });
  const isActual = x => x.kind==='income' || x.kind==='expense';
  function balance(entries,unit,today) {
    let n=0;
    for (const x of entries) if (x.currency===unit && isActual(x) && x.date && x.date<=today)
      n=safe(n+Math.round(x.amount*100)*(x.kind==='income'?1:-1));
    return n;
  }

  // Aggregate overdue instalments without traversing each day of an ancient series.
  function occurrences(x,start,end,callback) {
    if (x.date>end) return;
    if (!['day','week','month'].includes(x.repeat)) return callback(x.date,1);
    let i=0;
    if (x.date<start) {
      if (x.repeat==='month') {
        i=(Number(start.slice(0,4))-Number(x.date.slice(0,4)))*12 +
          Number(start.slice(5,7))-Number(x.date.slice(5,7));
        if (advance(x.date,'month',i,x.anchor)<start) i++;
      } else i=Math.ceil(diff(start,x.date)/(x.repeat==='week'?7:1));
      callback(x.date,i);
    }
    for (let d=advance(x.date,x.repeat,i,x.anchor); d<=end && dateOK(d); d=advance(x.date,x.repeat,++i,x.anchor))
      callback(d,1);
  }

  function project(entries,b,today,separate=()=>false) {
    const c=b.unit,until=b.until,span=diff(until,today)+1;
    if (!dateOK(today)||!dateOK(until)||span<1||span>366) throw RangeError('Invalid period');
    const initial=safe(balance(entries,c,today)+b.adjust[c]);
    const days=Array.from({length:span},(_,i)=>({date:day(today,i),events:[],change:0}));
    let overdue=0,missed=0,undated=0,incoming=0,outgoing=0;
    function put(date,title,n,count=1) {
      if (date>until) return;
      if (date<today) {
        if (n>0) {missed+=count;return}
        overdue+=count;
      }
      const d=days[Math.max(0,diff(date,today))];
      d.change=safe(d.change+n);
      if (n>0) incoming=safe(incoming+n); else outgoing=safe(outgoing-n);
      d.events.push({title,n,count});
    }
    for (const x of entries) {
      if (x.currency!==c || separate(x)) continue;
      if (!x.date) {undated++;continue}
      const n=safe(Math.round(x.amount*100));
      if (x.kind==='plan') occurrences(x,today,until,(d,k)=>put(d,x.title,-n*k,k));
      else if (isActual(x) && x.date>today) put(x.date,x.title,x.kind==='income'?n:-n);
    }
    for (const x of b.rows) {
      if (x.currency!==c) continue;
      occurrences(x,today,until,(d,k)=>put(d,x.title,(x.kind==='income'?1:-1)*x.amount*k,k));
    }
    let base=initial,limit=Infinity,low,firstGap,scenario=initial;
    const daily=b.daily[c];
    for (const [i,d] of days.entries()) {
      base=safe(base+d.change);
      const maximum=Math.floor(base/(i+1));
      if (maximum<limit) {limit=maximum;low=d.date}
      scenario=safe(safe(scenario+d.change)-daily);
      d.end=scenario;
      if (scenario<0 && !firstGap) firstGap=d.date;
    }
    return {initial,base,limit:Math.max(0,limit),low,scenario,firstGap,days,incoming,outgoing,
      missed,overdue,undated};
  }
  function settle(entries,b,id,today,newID,category) {
    const x=b.rows.find(y=>y.id===id);
    if (!x || x.kind==='goal') throw Error('Invalid settlement');
    const payment={id:newID,title:x.title,amount:x.amount/100,currency:x.currency,
      date:today,kind:x.kind==='income'?'income':'expense',cat:category(x.title),repeat:'',hour:''};
    const rows=b.rows.filter(y=>y!==x);
    if (x.repeat) {
      // Keep e.g. the 31st after an instalment falls on February's last day.
      const anchor=x.repeat==='month' ? x.anchor||Number(x.date.slice(-2)) : undefined;
      rows.push({...x,date:advance(x.date,x.repeat,1,anchor),anchor});
    }
    return [[...entries,payment],{...b,rows}];
  }

  function create({L,cash,dateText,todayKey,esc,freq,modal,pop,error,toast,rid,category,
    separate,bookName,state,save}) {
    const labels={income:L('Поступление','دخل متوقع'),bill:L('Платёж','دفعة'),
      debt:L('Долг к возврату','سداد دين'),goal:L('Цель','هدف')};
    const plan=()=>state().budget||fresh(todayKey(),L('RUB','SYP'));
    const calc=b=>project(state().entries,b,todayKey(),separate);
    const fmt=(n,c)=>'<bdi>'+cash(n,c)+'</bdi>';
    const action=(act,label,value='',cls='')=>'<button type="button" class="x '+cls+
      '" data-budget="'+act+'" data-value="'+esc(value)+'">'+label+'</button>';
    const pair=(a,b)=>'<div class="bp-pair"><span>'+a+'</span><strong>'+b+'</strong></div>';
    const adapt=(obj,k,v)=>({...obj,[k]:v});
    const message=L('Проверь сумму и дату. Прогноз охватывает от 1 до 366 дней.',
      'تحقق من المبلغ والتاريخ. مدة التوقع بين يوم و٣٦٦ يومًا.');
    const failed=L('Не удалось сохранить. Открой раздел заново.','تعذر الحفظ. أعد فتح القسم.');
    const revised=ctx=>{
      const cur=state();
      return !cur.active || ctx.entries!==cur.entries || ctx.budget!==cur.budget;
    };
    function summary() {
      const {unlocked,budget:b}=state();
      if (!unlocked || !b?.show || b.until<todayKey()) return '';
      try {
        return '<div class="bp-summary">'+pair(esc(bookName())+' · '+
          L('лимит на день до ','الحد اليومي حتى ')+dateText(b.until),fmt(calc(b).limit,b.unit))+
          '<button class="x" data-x="lock">'+L('Скрыть и закрыть','إخفاء وقفل')+'</button></div>';
      } catch {return ''}
    }
    function metrics(b) {
      const c=b.unit,f=n=>fmt(n,c),p=calc(b);
      const note=[
        p.overdue&&L('Просроченные платежи и резервы отнесены на сегодня.','أُضيفت الدفعات والاحتياطيات المتأخرة إلى اليوم.'),
        p.missed&&L('Просроченные поступления исключены до подтверждения.','استُبعد الدخل المتأخر لحين تأكيده.'),
        p.undated&&L('Записи без даты исключены.','استُبعدت السجلات بلا تاريخ.')
      ].filter(Boolean).join(' ');
      const gap=p.firstGap?'<p class="red" role="status">'+
        L('При таком расходе денег не хватит с ','سيظهر عجز بدءًا من ')+dateText(p.firstGap)+'</p>':'';
      const schedule=p.days.map((d,i)=>{
        if (!d.events.length && i!==p.days.length-1) return '';
        const events=d.events.map(e=>pair('<bdi>'+esc(e.title)+'</bdi>'+(e.count>1?' × '+e.count:''),
          f(e.n))).join('');
        return '<li>'+pair(dateText(d.date),'<span class="'+(d.end<0?'red':'')+'">'+f(d.end)+'</span>')+
          '<div class="bp-events">'+events+'</div></li>';
      }).join('');
      return '<section class="box bp-results"><div class="bp-pair"><h3>'+
        L('До ','حتى ')+dateText(b.until)+'</h3>'+action('settings',L('Условия','الإعدادات'))+
        '</div><div class="bp-cards"><div>'+L('Лимит на день','الحد اليومي')+
        '<strong>'+f(p.limit)+'</strong></div><div>'+L('Останется по сценарию','الرصيد المتوقع')+
        '<strong>'+f(p.scenario)+'</strong></div></div>'+
        pair(L('На руках сегодня','الرصيد الحالي'),f(p.initial))+
        pair(L('Ожидается','الدخل المتوقع'),f(p.incoming))+
        pair(L('Обязательства и цели','الالتزامات والأهداف'),f(p.outgoing))+
        pair(L('Расход в день','المصروف اليومي'),f(b.daily[c]))+gap+
        (note?'<p>'+note+'</p>':'')+
        '<details class="bp-dates"><summary>'+L('Остатки по датам','الأرصدة حسب التاريخ')+'</summary>'+
        '<p>'+L('На конец дня с учётом ежедневных расходов. Показаны дни с движениями и итоговая дата.',
          'الأرصدة في نهاية اليوم بعد المصروف اليومي. تظهر أيام الحركات وآخر يوم.')+'</p><ol>'+schedule+'</ol></details>'+
        '</section>';
    }
    function view() {
      if (!state().active) return '';
      const b=plan(),c=b.unit;
      const units=UNITS.map(x=>action('unit',x,x,c===x?'hot':'')).join('');
      const rows=b.rows.filter(x=>x.currency===c).sort((a,z)=>a.date.localeCompare(z.date));
      const list=rows.map(x=>action('edit','<span><bdi>'+esc(x.title)+'</bdi><small>'+labels[x.kind]+
        ' · '+dateText(x.date)+(x.repeat?' · '+freq[x.repeat]:'')+'</small></span><strong>'+
        fmt(x.amount,c)+'</strong>',x.id,'bp-item')).join('');
      let sum='';
      try {sum=metrics(b)}
      catch {
        sum='<section class="box"><p>'+(b.until<todayKey()?L('Срок прогноза истёк.','انتهت مدة التوقع.'):
          L('Проверь период и суммы. Значения слишком велики для точного расчёта.','راجع الفترة والمبالغ. تجاوزت القيم حدود الحساب الدقيق.'))+
          '</p>'+action('settings',L('Изменить условия','تعديل الإعدادات'))+'</section>';
      }
      return '<div class="bp"><div class="bp-units">'+units+'</div>'+sum+
        '<section class="box"><div class="bp-pair"><h3>'+L('Мои планы','خططي')+'</h3>'+
        action('add',L('+ План','+ خطة'),'','hot')+'</div>'+
        (list||'<p>'+L('Добавь будущий доход, долг, регулярный платёж или цель.','أضف دخلاً متوقعًا أو دينًا أو دفعة دورية أو هدفًا.')+'</p>')+
        '<small>'+L('Подтверждай доходы и платежи здесь, чтобы не записать их дважды.',
          'أكّد الدخل والدفعات هنا لتجنب تسجيلها مرتين.')+'</small></section>'+
        '<details class="box"><summary>'+L('Как считаем','طريقة الحساب')+'</summary>'+
        '<p>'+L('Лимит — наибольшая одинаковая сумма на день без отрицательного остатка в конце каждого дня. При дефиците лимит равен нулю. Ожидаемые доходы условно доступны в начале дня.',
          'الحد هو أعلى مبلغ يومي ثابت يبقي الرصيد غير سالب في نهاية كل يوم. عند العجز يصبح الحد صفراً. نفترض وصول الدخل المتوقع أول اليوم.')+'</p>'+
        '<p>'+L('Сценарий вычитает заданный расход каждый день, включая сегодня и последнюю дату. Учтены будущие операции, платежи из журнала и планы этой валюты. Цель резервирует сумму в указанный день. Отдельные рабочие долги и штрафы не учитываются.',
          'يُخصم المصروف اليومي من اليوم حتى آخر يوم ضمنًا. تشمل التوقعات الحركات المستقبلية ودفعات السجل وخطط هذه العملة. يُحجز مبلغ الهدف في موعده. تُستبعد ديون العمل وغراماته المنفصلة.')+'</p></details></div>';
    }
    const input=(key,label,value,type='text',extra='')=>'<label>'+label+
      '<input class="inp" name="'+key+'" type="'+type+'" value="'+esc(value)+'" required '+extra+'></label>';
    const select=(key,label,values,current)=>'<label>'+label+'<select class="inp" name="'+key+'">'+
      Object.entries(values).map(([v,t])=>'<option value="'+esc(v)+'" '+(v===current?'selected':'')+'>'+esc(t)+'</option>').join('')+
      '</select></label>';
    const amount=(key,label,n)=>input(key,label,n==null?'':n/100,'text','dir="ltr" inputmode="decimal"');
    function dialog(title,content,onSave,extra='') {
      const ctx=state();
      modal(title,'<form id="bp-form" autocomplete="off">'+content+'<div class="bp-buttons"><button class="x hot">'+
        L('Сохранить','حفظ')+'</button><button type="button" class="x" data-x="close">'+
        L('Отмена','إلغاء')+'</button></div>'+extra+'</form>');
      const form=pop.querySelector('#bp-form');
      form.onsubmit=async e=>{
        e.preventDefault();
        if (form.pending||!pop.open||!form.isConnected||revised(ctx)) return;
        let result;
        try {result=onSave(Object.fromEntries(new FormData(form)));validate(result)}
        catch {return error(message)}
        form.pending=true;
        try {
          await save(ctx.entries,result);
          if (pop.open&&form.isConnected) pop.close();
        } catch {if (pop.open&&form.isConnected) error(failed)}
        finally {form.pending=false}
      };
      return form;
    }
    function settings(b) {
      const c=b.unit,today=todayKey(),current=balance(state().entries,c,today);
      const date=b.until<today||diff(b.until,today)>365?day(today,29):b.until;
      const html=input('until',L('По дату включительно','حتى تاريخ شامل'),date,'date',
        'min="'+today+'" max="'+day(today,365)+'"')+
        amount('cash',L('На руках сегодня','الرصيد الحالي')+' · '+c,current+b.adjust[c])+
        '<small>'+L('Изначально это разница доходов и расходов за всё время по сегодня. Изменение создаёт поправку только в прогнозе. Новые операции обновят остаток.',
          'القيمة الأولية هي صافي الدخل والمصروفات حتى اليوم. التعديل يخص التوقع فقط. تتغير القيمة مع الحركات الجديدة.')+'</small>'+
        amount('daily',L('Дополнительные расходы в день','مصروف يومي إضافي')+' · '+c,b.daily[c])+
        '<label class="bp-check"><input type="checkbox" name="show" '+(b.show?'checked':'')+'>'+
        L('Показывать лимит выбранной валюты на главной, пока раздел открыт',
          'إظهار حد العملة المحددة في الرئيسية حتى قفل القسم')+'</label>';
      dialog(L('Сценарий','السيناريو')+' · '+c,html,v=>{
        const target=cents(v.cash),daily=cents(v.daily);
        if (!dateOK(v.until)||v.until<today||diff(v.until,today)>365||!Number.isFinite(target)||daily<0)
          throw Error();
        const next={...b,until:v.until,show:v.show==='on',daily:adapt(b.daily,c,daily),adjust:adapt(b.adjust,c,target-current)};
        calc(next);
        return next;
      });
    }
    function edit(b,x) {
      const c=b.unit;
      const actions=x?'<div class="bp-buttons">'+(x.kind==='goal'?'':action('settle',x.kind==='income'?
        L('Получено','تم الاستلام'):L('Оплачено','تم الدفع'),x.id))+
        action('remove',L('Удалить','حذف'),x.id,'red')+'</div>':'';
      const form=dialog((x?L('Изменить план','تعديل الخطة'):L('Новый план','خطة جديدة'))+' · '+c,
        select('kind',L('Тип','النوع'),labels,x?.kind||'income')+
        input('title',L('Название','الاسم'),x?.title||'','text','dir="auto" maxlength="140"')+
        amount('amount',L('Сумма','المبلغ')+' · '+c,x?.amount)+
        input('date',L('Дата','التاريخ'),x?.date||todayKey(),'date','max="9998-12-31"')+
        select('repeat',L('Повтор','التكرار'),freq,x?.repeat||''),v=>{
          const row={...v,id:x?.id||rid(),title:v.title.trim(),currency:c,amount:cents(v.amount),
            repeat:v.kind==='goal'?'':v.repeat};
          if (row.repeat==='month' && x?.date===row.date) row.anchor=x.anchor;
          return {...b,rows:[...b.rows.filter(y=>y!==x),row]};
        },actions);
      const update=()=>{
        form.elements.repeat.parentElement.hidden=form.elements.kind.value==='goal';
      };
      form.elements.kind.onchange=update;
      form.oninput=()=>{for(const button of form.querySelectorAll('[data-budget]')) button.disabled=true};
      update();
    }
    document.addEventListener('click',async e=>{
      const button=e.target.closest('[data-budget]');
      const ctx=state();
      if (!button||!ctx.active||button.disabled) return;
      const v=button.dataset.value,act=button.dataset.budget,b=plan();
      const x=b.rows.find(y=>y.id===v&&y.currency===b.unit);
      try {
        if (act==='unit') {
          if (v===b.unit||!UNITS.includes(v)) return;
          return await save(ctx.entries,{...b,unit:v});
        }
        if (act==='settings') return settings(b);
        if (act==='add'||(act==='edit'&&x)) return edit(b,x);
        if (!x || !['settle','remove'].includes(act) || !pop.open || !button.closest('#bp-form')) return;
        const q=act==='remove'?L('Удалить план вместе с будущими повторами?','حذف الخطة وكل التكرارات القادمة؟'):
          x.kind==='income'?L('Записать поступление сегодняшним числом?','تسجيل الدخل بتاريخ اليوم؟'):
          L('Записать расход сегодняшним числом?','تسجيل المصروف بتاريخ اليوم؟');
        if (!confirm(q+' '+x.title+' · '+cash(x.amount,b.unit))||revised(ctx)) return;
        button.disabled=true;
        if (act==='remove') await save(ctx.entries,{...b,rows:b.rows.filter(y=>y!==x)});
        else await save(...settle(ctx.entries,b,v,todayKey(),rid(),category));
        if (pop.open&&button.isConnected) pop.close();
      } catch {button.disabled=false;if(state().active) error(failed)}
    });
    return {view,summary};
  }
  const api={create,pack,unpack,fresh,project,settle,cents};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else root.BananaPlan=api;
})(globalThis);
