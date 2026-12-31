/* The journal keeps ownership of storage and editing. This module only offers
   a view of active tasks or a single draft to review in the normal editor. */
(function (root) {
  'use strict';
  const compact = s => String(s ?? '').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g,' ').trim();
  const digits = s => s.replace(/[٠-٩۰-۹]/g,c => String(c.charCodeAt(0)%16));
  const orderNumber = v => {
    const s = digits(compact(v)).replace(/^(?:(?:systema\s*)?(?:заказ|заявка|order|طلب)\s*)?[№#]?\s*/iu,'');
    return /^(?=.*\d)[\p{L}\d][\p{L}\d._\/-]{0,48}$/u.test(s) ? s : '';
  };
  function parseDate(value) {
    const s = digits(compact(value));
    const m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    const iso = m ? m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0') : s;
    if (!/^[12]\d{3}-\d\d-\d\d$/.test(iso)) return '';
    const d = new Date(iso+'T00:00:00Z');
    return Number.isFinite(+d) && d.toISOString().slice(0,10)===iso ? iso : '';
  }

  // Pasted cells may include quoted delimiters or newlines from a spreadsheet.
  function table(raw) {
    if (!raw.trim() || raw.length>50000) throw Error('size');
    const data = raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    const first = data.split('\n')[0];
    const separator = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
    const rows = [];
    let field='',row=[],quoted=false;
    for (let i=0;i<data.length;i++) {
      const c=data[i];
      if(c==='"' && quoted && data[i+1]==='"'){ field+='"'; i++; }
      else if(c==='"' && (quoted || !field)){ quoted=!quoted; }
      else if(!quoted && (c===separator || c==='\n')){
        row.push(compact(field)); field='';
        if(c==='\n'){ if(row.some(Boolean)) rows.push(row); row=[]; }
      } else field+=c;
    }
    if (quoted) throw Error('quotes');
    row.push(compact(field));
    if(row.some(Boolean)) rows.push(row);
    if(!rows.length || rows.length>101) throw Error('size');
    return rows;
  }
  function parseOrders(raw){
    const rows = table(raw);
    const header = rows[0].map(cell=>cell.toLowerCase().replace(/ё/g,'е').replace(/[\s_.-]/g,''));
    let number = header.findIndex(h=>/^(?:(?:№|номер|id)?(?:заказа?|заявк[аи])|(?:заказ|заявка)(?:№|id)|order(?:id|no|number|#)?|رقمالطلب|الطلب)$/.test(h));
    if(number<0)number=header.findIndex(h=>/^(?:#|№|номер)$/.test(h));
    const status = header.findIndex(h=>/^(?:статус(?:заказа|заявки)?|этап|status|orderstatus|الحالة|حالةالطلب)$/.test(h));
    const date = header.findIndex(h=>/^(?:срок|срокотгрузки|датаотгрузки|дедлайн|due|duedate|shipdate|الموعد|تاريخالشحن)$/.test(h));
    if (number<0 && rows.some(r=>r.length>3)) throw Error('columns');
    const source=number<0 ? rows : rows.slice(1);
    if(source.length>100) throw Error('size');
    const orders=[],seen=new Set();
    let skipped=0;
    for (const cells of source) {
      const ref=orderNumber(cells[number<0 ? 0 : number]);
      if(!ref || seen.has(ref)) { skipped++; continue; }
      seen.add(ref);
      const state=compact(cells[number<0 ? 1 : status]).slice(0,64);
      const deadline=compact(cells[number<0 ? 2 : date]);
      const due=parseDate(deadline);
      orders.push({ref,state,due,invalidDate:!!deadline&&!due});
    }
    if(!orders.length) throw Error('columns');
    return {orders,skipped};
  }
  const action=(state,ar)=>{
    const s=state.toLowerCase().replace(/ё/g,'е');
    const choices=[
      [/отмен|cancel|ملغ/, 'Проверить отмену', 'مراجعة الإلغاء'],
      [/частич|partial|جزئي/, 'Уточнить остаток', 'متابعة الكمية المتبقية'],
      [/^отгруж|^shipped|تم الشحن/, 'Уточнить получение', 'تأكيد الاستلام'],
      [/разреш|permission|إذن/, 'Уточнить разрешение на отгрузку', 'متابعة إذن الشحن'],
      [/склад|сборк|warehouse|مستودع/, 'Проверить сборку на складе', 'متابعة التجهيز في المستودع'],
      [/подтвержд|confirmed|مؤكد/, 'Согласовать отгрузку', 'تنسيق الشحن'],
      [/черновик|draft|مسودة/, 'Проверить черновик', 'مراجعة المسودة'],
      [/заявк|request|طلب/, 'Проверить передачу на склад', 'التأكد من التحويل للمستودع']
    ];
    return (choices.find(c=>c[0].test(s))||[null,'Проверить заказ','مراجعة الطلب'])[ar ? 2 : 1];
  };
  function draft(order,ar,custom=''){
    const prefix='Systema №'+order.ref;
    return {
      kind:'task', title:prefix+' · '+(compact(custom)||action(order.state,ar)),
      date:order.due, hour:'', raw:prefix
    };
  }
  const reference = task => orderNumber((task.notes+' '+task.title).match(/Systema\s*№([^\s·]+)/i)?.[1]);
  function toTSV(task){
    const safeCell = v => compact(v).replace(/^[=+@-]/,c=>"'"+c);
    return [reference(task),task.title,task.due,task.hour,task.status].map(safeCell).join('\t');
  }

  // The model sees short-lived sequence numbers and constrained scheduling
  // attributes only. Titles, notes, real IDs and CRM data stay outside prompts.
  function scheduleData(tasks,today){
    const start=Date.parse(today+'T00:00:00Z');
    return tasks.map((t,i)=>{
      const date=parseDate(t.due);
      const due=date ? Math.round((Date.parse(date+'T00:00:00Z')-start)/86400000) : null;
      const hour=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(t.hour)) ? t.hour : '';
      const state=['new','doing','wait','later'].includes(t.status) ? t.status : 'new';
      return {id:i,daysUntilDue:due,time:hour,urgent:!!t.urgent,meeting:!!t.meeting,state};
    });
  }
  function defaultOrder(data) {
    const rank=x=>x.daysUntilDue===0&&x.meeting ? 0 : x.daysUntilDue!==null&&x.daysUntilDue<0 ? 1 :
      x.urgent ? 2 : x.daysUntilDue===0 ? 3 : x.state==='later' ? 6 : x.state==='wait' ? 5 : 4;
    return data.slice().sort((a,b)=>rank(a)-rank(b)||(a.daysUntilDue??Infinity)-(b.daysUntilDue??Infinity)
      || (a.time||'99').localeCompare(b.time||'99') || a.id-b.id).slice(0,12);
  }
  async function prioritize(model,rows,signal,progress){
    const options={expectedInputs:[{type:'text',languages:['en']}],expectedOutputs:[{type:'text',languages:['en']}]};
    if(!model || await model.availability(options)==='unavailable') throw Error('unavailable');
    const session=await model.create({...options,signal,monitor(m){
      m.addEventListener('downloadprogress',e=>progress(Math.round(e.loaded*100)));
    }});
    try{
      const data=rows.map(({id,...fields},i)=>({id:i,...fields}));
      const count=Math.min(3,data.length);
      const prompt='Choose exactly '+count+' top priorities for today. Keep fixed appointments today, then urgent and overdue work. Defer waiting and future items when possible. Return only a JSON array of unique numeric ids, highest priority first. Schedule: '+JSON.stringify(data);
      const result=await session.prompt(prompt,{signal,responseConstraint:{
        type:'array',items:{type:'integer',minimum:0,maximum:data.length-1},minItems:count,maxItems:count
      }});
      const ids=JSON.parse(result);
      if(!Array.isArray(ids)||ids.length!==count||new Set(ids).size!==count||!ids.every(i=>Number.isInteger(i)&&i>=0&&i<data.length))throw Error('output');
      return ids.map(i=>rows[i]);
    }finally{session.destroy();}
  }

  // Optional deep link from a spreadsheet or an order page. No remote fetch or implicit write.
  function readOrderLink(hash) {
    if(typeof hash!=='string'||hash.length>512)return null;
    const params=new URLSearchParams(hash.replace(/^#/,''));
    const ref=orderNumber(params.get('systema'));
    if(!ref)return null;
    const stages={draft:'draft',request:'request',warehouse:'warehouse',permission:'permission',
                  partial:'partial',shipped:'shipped',cancel:'cancel'};
    const stage=params.get('stage');
    const due=parseDate(params.get('due'));
    return {ref,state:Object.hasOwn(stages,stage)?stages[stage]:'',due,invalidDate:!!params.get('due')&&!due};
  }
  function reviewOrder(order,{ar,tasks,modal,pop,editor,openSheet}){
    if(!order)return;
    const L=(ru,arabic)=>ar?arabic:ru;
    const existing=tasks.find(t=>reference(t)===order.ref);
    const item=draft(order,ar);
    const message=existing?L('Уже есть активная задача','توجد مهمة نشطة بالفعل'):
      L('Проверьте номер и действие перед сохранением.','راجع رقم الطلب والإجراء قبل الحفظ.');
    modal('Systema','<p id="order-name" dir="auto"></p><p>'+message+'</p>'+
      (order.invalidDate?'<p class="red">'+L('Уточните срок','تحقق من التاريخ')+'</p>':'')+
      '<button class="x hot" id="order-review">'+(existing?L('Открыть задачу','فتح المهمة'):L('Проверить задачу','مراجعة المهمة'))+'</button>');
    pop.querySelector('#order-name').textContent=item.title+(item.date?' · '+item.date:'');
    pop.querySelector('#order-review').onclick=()=>{
      if(existing){pop.close();openSheet(existing.id)}
      else editor(item)
    }
  }
  function open({modal,pop,editor,interpret,openSheet,ar,today,tasks=[],initial=''}) {
    const L=(ru,arabic)=>ar?arabic:ru;
    modal(L('Помощник','المساعد'),'<div id="assistant-panel"></div>');
    const panel=pop.querySelector('#assistant-panel');
    const add=(parent,tag,text='',cls='')=>{
      const el=document.createElement(tag);
      el.className=cls; el.textContent=text; parent.append(el);
      return el;
    };
    const btn=(parent,text,fn,cls='')=>{
      const el=add(parent,'button',text,'x '+cls);
      el.type='button'; el.onclick=fn;
      return el;
    };
    const hint=(parent,text)=>{
      const el=add(parent,'small',text);
      el.style.cssText='display:block;line-height:1.55;color:var(--muted)';
      return el;
    };
    const stack=(parent,tag='div')=>{
      const el=add(parent,tag);
      el.style.cssText='display:grid;grid-template-columns:minmax(0,1fr);gap:10px;overflow-wrap:anywhere';
      return el;
    };
    const input=(parent,label,placeholder,tag='input')=>{
      const el=add(add(parent,'label',label),tag,'','inp');
      el.placeholder=placeholder;el.dir='auto';el.autocomplete='off';el.spellcheck=false;
      return el;
    };
    const status=parent=>{
      const el=hint(parent,'');
      el.setAttribute('role','status');
      return el;
    };
    const tabs=add(panel,'div');
    tabs.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0';
    const day=stack(panel),sys=stack(panel);
    const setTab=on=>{
      day.hidden=on;sys.hidden=!on;
      [planTab,sysTab].forEach((el,i)=>{
        const selected=Boolean(i)===on;
        el.classList.toggle('on',selected);
        el.setAttribute('aria-pressed',String(selected));
      });
    };
    const planTab=btn(tabs,L('Фокус дня','أولويات اليوم'),()=>setTab(false));
    const sysTab=btn(tabs,L('Заказы Systema','طلبات Systema'),()=>setTab(true));
    setTab(false);

    const shortlist=defaultOrder(scheduleData(tasks,today));
    const heading=add(day,'strong');
    const cards=stack(day);
    function draw(rows,ai=false){
      cards.replaceChildren();
      heading.textContent=ai ? L('Предложение ИИ','اقتراح الذكاء الاصطناعي') : rows.length ?
        L('По срокам и важности','حسب الموعد والأهمية') : L('Нет активных задач','لا توجد مهام نشطة');
      for(const row of rows.slice(0,3)){
        const task=tasks[row.id];
        const card=btn(cards,'',()=>{
          if(openSheet){pop.close();openSheet(task.id);}
        });
        card.style.cssText='display:grid;text-align:start;gap:4px;overflow-wrap:anywhere';
        const title=add(card,'span',task.title);
        title.dir='auto';
        const dayText=row.daysUntilDue===null ? L('Без срока','بلا موعد') : row.daysUntilDue===0 ? L('Сегодня','اليوم') :
          row.daysUntilDue<0 ? L('Просрочено','متأخرة')+' · '+task.due : task.due;
        hint(card,[dayText,row.time,row.meeting?L('Встреча','اجتماع'):'',row.urgent?L('Срочно','عاجل'):'',row.state==='wait'?L('Жду','قيد الانتظار'):''].filter(Boolean).join(' · '));
      }
    }
    draw(shortlist);
    if(shortlist.length>1){
      if(root.LanguageModel){
        const explanation=hint(day,L('По запросу ИИ браузера выберет приоритеты по срокам, времени и статусам. Названия и заметки исключены. Может потребоваться загрузка модели.','يمكن لنموذج المتصفح ترتيب الأولويات حسب المواعيد والحالة دون عناوين أو ملاحظات. قد يلزم تنزيل النموذج.'));
        const suggest=L('Предложить порядок с ИИ','اقتراح ترتيب بالذكاء الاصطناعي');
        const aiBtn=btn(day,suggest,async()=>{
          if(explanation.hidden){
            draw(shortlist);aiBtn.textContent=suggest;explanation.hidden=false;info.textContent='';
            return;
          }
          const controller=new AbortController();
          const abort=()=>controller.abort();
          const live=()=>panel.isConnected&&pop.open&&!controller.signal.aborted;
          pop.addEventListener('close',abort,{once:true});
          aiBtn.disabled=true;
          info.textContent=L('Подбираю порядок…','جارٍ ترتيب الأولويات…');
          try{
            const ordered=await prioritize(root.LanguageModel,shortlist,controller.signal,n=>{
              if(live()) info.textContent=L('Загрузка модели','تنزيل النموذج')+' · '+n+'%';
            });
            if(live()){
              draw(ordered,true); info.textContent=L('Задачи остались без изменений.','لم تتغير المهام.');
              explanation.hidden=true;
              aiBtn.textContent=L('Вернуть порядок по срокам','العودة لترتيب المواعيد');
            }
          } catch {
            if(live()) info.textContent=L('Локальный ИИ недоступен. Сохранён порядок по срокам.','النموذج المحلي غير متاح. بقي الترتيب حسب المواعيد.');
          } finally {
            pop.removeEventListener('close',abort);aiBtn.disabled=false;
          }
        });
        const info=status(day);
      }else hint(day,L('Встроенный ИИ недоступен в этом браузере. Работает сортировка по правилам.','لا يتوفر النموذج في هذا المتصفح. الترتيب حسب القواعد.'));
    }
    const note=input(day,L('Новая запись','سجل جديد'),L('Завтра в 10:00 позвонить','اتصل غداً الساعة ١٠:٠٠'),'textarea');
    note.maxLength=1000;note.value=initial;
    const reviewLabel=L('Проверить запись','مراجعة السجل');
    const review=btn(day,reviewLabel,()=>{
      const text=note.value.trim();
      if(!text)return;
      const item=interpret(text);
      editor({...item,fromQuick:!!initial && text===initial.trim()});
    },'hot');
    note.oninput=()=>{
      review.disabled=!note.value.trim();
      review.textContent=!review.disabled && interpret(note.value.trim()).command ? L('Показать результаты','عرض النتائج') : reviewLabel;
    };
    note.oninput();

    const guide=hint(sys,L('Вставьте номер заказа или строки из таблицы. Порядок без заголовков — номер, статус, срок. Можно указать только номер. До 100 строк.','ألصق رقم الطلب أو صفوفاً من الجدول. الترتيب بلا عناوين هو الرقم، الحالة، الموعد. يكفي الرقم وحده. حتى ١٠٠ صف.'));
    const source=input(sys,L('Заказы','الطلبات'),L('№ заказа;Статус;Срок\n1042;На складе;25.01.2027','رقم الطلب;الحالة;الموعد\n1042;في المستودع;25.01.2027'),'textarea');
    source.maxLength=50000;
    const upload=add(add(sys,'label',L('Или выбрать CSV / TSV','أو اختر ملف CSV / TSV')),'input','','inp');
    upload.type='file';upload.accept='.csv,.tsv,text/csv,text/tab-separated-values';
    upload.onchange=async()=>{
      const f=upload.files?.[0];if(!f)return;
      try{
        if(f.size>200000)throw Error();
        const text=await f.text();
        if(text.length>50000||text.includes('\uFFFD'))throw Error();
        if(upload.files?.[0]!==f||!panel.isConnected)return;
        source.value=text;source.oninput();parse.click();
      }catch{message.textContent=L('Выберите файл UTF-8 до 50 000 знаков.','اختر ملف UTF-8 لا يزيد عن ٥٠ ألف حرف.')}
    };
    const parse=btn(sys,L('Показать заказы','عرض الطلبات'),()=>{
      result.replaceChildren(); message.textContent='';
      let parsed;
      try{parsed=parseOrders(source.value);}
      catch(e){
        message.textContent=e.message==='size'?L('Вставьте от 1 до 100 строк, не более 50 000 знаков.','ألصق من ١ إلى ١٠٠ صف بحد أقصى ٥٠ ألف حرف.') :
          L('Проверьте номер и разделители. Для полной таблицы нужна колонка «№ заказа».','تحقق من الرقم والفواصل. أضف عمود «رقم الطلب» للجدول الكامل.');
        return;
      }
      const {orders,skipped}=parsed;
      guide.hidden=true;
      if(skipped) message.textContent=L('Пропущено строк без номера или с повтором','صفوف بلا رقم أو مكررة')+' · '+skipped;
      const choice=add(add(result,'label',L('Выберите заказ','اختر الطلب')),'select','','inp');
      orders.forEach((o,i)=>{
        add(choice,'option','№'+o.ref+(o.state?' · '+o.state:'')).value=String(i);
      });
      const preview=stack(result);
      choice.onchange=()=>{
        preview.replaceChildren();
        const order=orders[Number(choice.value)];
        if(order.invalidDate) hint(preview,L('Срок не распознан. Укажите его при проверке.','تعذرت قراءة الموعد. حدده عند المراجعة.'));
        else hint(preview,order.due ? L('Срок · ','الموعد · ')+new Intl.DateTimeFormat(ar?'ar-EG':'ru-RU',{dateStyle:'long'}).format(new Date(order.due+'T12:00:00')) : L('Срок не задан','الموعد غير محدد'));
        const existing=tasks.find(t=>reference(t)===order.ref);
        if(existing) btn(preview,L('Уже есть задача · Открыть','المهمة موجودة · فتح'),()=>{pop.close();openSheet(existing.id);});
        const title=input(preview,L('Что сделать','الإجراء المطلوب'),'','textarea');
        title.style.minHeight='66px';title.rows=2;
        title.value=action(order.state,ar);title.maxLength=200;
        btn(preview,L('Проверить задачу','مراجعة المهمة'),()=>editor(draft(order,ar,title.value)),'hot');
      };
      choice.onchange();
      choice.focus?.({preventScroll:true});
      result.scrollIntoView?.({block:'nearest'});
    },'hot');
    const message=status(sys),result=stack(sys);
    source.oninput=()=>{guide.hidden=false;parse.disabled=!source.value.trim();result.replaceChildren();message.textContent='';};
    source.oninput();
    hint(sys,L('После проверки в журнал попадут номер, действие и срок. Сохранение не меняет заказ в Systema.','بعد المراجعة يُحفظ الرقم والإجراء والموعد في الدفتر. يبقى الطلب في Systema كما هو.'));
    const linked=tasks.filter(reference);
    if(linked.length){
      const exportBox=add(sys,'details');
      add(exportBox,'summary',L('Скопировать задачу в таблицу','نسخ مهمة للجدول'));
      const select=add(add(exportBox,'label',L('Связанная задача','المهمة المرتبطة')),'select','','inp');
      linked.forEach((t,i)=>{add(select,'option',t.title).value=String(i);});
      hint(exportBox,L('Номер заказа · Задача · Срок · Время · Код статуса','رقم الطلب · المهمة · الموعد · الوقت · رمز الحالة'));
      const out=input(exportBox,L('Строка для вставки','صف للصق'),'','textarea');
      out.readOnly=true;
      select.onchange=()=>out.value=toTSV(linked[Number(select.value)]);select.onchange();
      btn(exportBox,L('Копировать строку','نسخ الصف'),async()=>{
        try{await navigator.clipboard.writeText(out.value);feedback.textContent=L('Строка скопирована','تم نسخ الصف');}
        catch{out.select();feedback.textContent=L('Скопируйте выделенную строку вручную.','انسخ الصف المحدد يدوياً.');}
      });
      const feedback=status(exportBox);
    }
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={open,readOrderLink,parseOrders,draft,reference,toTSV,prioritize,defaultOrder,scheduleData};
  else root.BananaAssistant=Object.freeze({open,readOrderLink,reviewOrder});
})(globalThis);
