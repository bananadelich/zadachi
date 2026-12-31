/* One workspace for both languages. Account and finance data remain in the host app. */
window.createBananaDay=function(context){
'use strict';
const {ar,L,$,state,esc,btn,glyph,ICON,ST,all,activeTasks,daySummary,advance,todayKey,
 dayKeyISO,daysBetween,parseKey,F_HEAD,F_SHORT,Fclock,cmpActive,cap,field,grid,
 rowHTML,cardHTML,examplesNote,emptyHTML,editor,interpret,renderMain,moveTo,
 lsGet,lsSet,patchTask,openSheet,toast,kinds,freq,pop}=context;
const num=n=>ar?String(n).replace(/\d/g,d=>'٠١٢٣٤٥٦٧٨٩'[d]):String(n);
let kind='all',slice='all',query='',find=false;
const labels={due:L('На сегодня','اليوم'),late:L('Просрочено','متأخرة'),wait:L('Жду','قيد الانتظار'),done:L('Выполнено','مكتملة'),week:L('Срок за последние 7 дней','آخر سبعة أيام'),call:L('Пора связаться','حان وقت التواصل')};
const iconSearch=glyph('M17 10a7 7 0 11-14 0 7 7 0 0114 0M15 15l6 6');
const callDue=t=>t.status==='wait'&&t.waitDate&&(t.waitDate<todayKey()||t.waitDate===todayKey()&&(t.waitTime||'09:00')<=Fclock());
const byTime=(a,b)=>((a.due||'z')+(a.hour||'99')).localeCompare((b.due||'z')+(b.hour||'99'))||cmpActive(a,b);
function overview(){
 const {a,done,due,late,d}=daySummary(),time=Fclock();
 const next=a.filter(t=>t.meeting&&t.due&&(t.due>d||t.due===d&&(!t.hour||t.hour>=time))).sort(byTime)[0];
 const waiting=a.filter(t=>t.status==='wait'),follow=waiting.filter(callDue);
 const count=(k,n)=>'<button data-day="slice" data-v="'+k+'" aria-pressed="'+(slice===k)+'"><b>'+num(n)+'</b><span>'+labels[k]+'</span></button>';
 const greeting=time<'06:00'?L('Доброй ночи','مساء الخير'):time<'12:00'?L('Доброе утро','صباح الخير'):time<'18:00'?L('Добрый день','نهارك سعيد'):L('Добрый вечер','مساء الخير');
 const name=String(state.user?.name||'').trim().split(/\s+/)[0];
 const title=name?greeting+L(', ','، ')+esc(name.slice(0,32)):L('Мой день','يومي');
 const meetingCount=due.filter(t=>t.meeting).length;
 return '<div class="daily"><div class="dailyHead"><div><small>'+cap(F_HEAD.format(new Date()))+'</small><h2>'+title+'</h2>'+
 '<span class="tallyDay">'+L('Задачи','المهام')+' '+num(due.length-meetingCount)+' · '+L('Встречи','الاجتماعات')+' '+num(meetingCount)+'</span></div>'+
 btn('newmeeting',glyph('M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M9 15h6m-3-3v6')+L('Встреча','اجتماع'))+'</div>'+
 '<div class="figures">'+count('due',due.length)+count('late',late.length)+count('wait',waiting.length)+count('done',done.length)+'</div></div>'+
 (next?'<button class="nextMeeting" data-act="open" data-id="'+esc(next.id)+'">'+glyph('M12 3a9 9 0 100 18 9 9 0 100-18M12 7v5l3 2')+'<span><small>'+L('Ближайшая встреча','الاجتماع القادم')+' · '+(next.due===d?L('Сегодня','اليوم'):F_SHORT.format(parseKey(next.due)))+' '+esc(num(next.hour))+'</small><b dir="auto">'+esc(next.title)+'</b></span></button>':'')+
 (follow.length?'<button class="callDue" data-day="slice" data-v="call">'+labels.call+' · '+num(follow.length)+' — '+esc(follow[0].waitWho||follow[0].title)+'</button>':'')
}
function waitMeta(t){
 if(t.status!=='wait')return '';
 const name=t.waitWho||t.waitFor;
 return (name?'<span dir="auto">'+esc(name)+'</span>':'')+(t.waitDate?'<span class="'+(callDue(t)?'over':'')+'">'+L('Связаться','تواصل')+' · '+F_SHORT.format(parseKey(t.waitDate))+' '+esc(num(t.waitTime||'09:00'))+'</span>':'')
}
function waitForm(t){
 if(t.kind!=='task'||t.status!=='wait')return '';
 return '<div class="waitForm"><strong>'+L('Ожидание ответа','متابعة الرد')+'</strong>'+
 field(L('От кого ждём','من الشخص المعني؟'),'waitWho',t.waitWho,'text','maxlength="160" dir="auto"')+
 field(L('Что нужно получить','ماذا تنتظر؟'),'waitFor',t.waitFor,'text','maxlength="400" dir="auto"')+
 grid(field(L('Связаться','موعد التواصل'),'waitDate',t.waitDate,'date'),field(L('Время','الوقت'),'waitTime',t.waitTime,'time'))+
 field(L('Последний контакт','آخر تواصل'),'waitLast',t.waitLast,'date','max="'+todayKey()+'"')+
 '<div class="waitOptions">'+[1,3,7].map(n=>'<button type="button" class="chip" data-day="follow" data-v="'+n+'">+'+num(n)+' '+L('дн.','أيام')+'</button>').join('')+
 '<button type="button" class="chip" data-day="contact">'+L('Связался сегодня','تواصلت اليوم')+'</button></div><small>'+L('Без времени напомним в 09:00. Срок задачи не изменится.','الوقت الافتراضي ٠٩:٠٠، ولن يتغير موعد المهمة.')+'</small></div>'
}
function waitEdit(el,t){
 if(!t||t.status!=='wait'||!['waitDate','waitTime','waitWho','waitFor','waitLast'].includes(el.id))return;
 if(el.validity.valid)patchTask(t.id,{[el.id]:el.value},el.type==='text'?350:0)
}
const normalize=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[ً-ْ]/g,'').replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15));
const searchMatch=(t,terms)=>{if(!terms.length)return true;
 const text=normalize([t.title,t.notes,t.source,t.waitWho,t.waitFor,t.due,t.hour,state.tasks.get(t.projectId)?.title,...t.checklist.map(x=>x.text)].join(' '));
 return terms.every(p=>text.includes(p))
};
function archive(tasks){
 return '<div class="folds">'+['done','cancel'].map(s=>{
 const items=tasks.filter(t=>t.status===s&&t.closedAt&&daysBetween(dayKeyISO(t.closedAt),todayKey())<7).sort((a,b)=>b.closedAt.localeCompare(a.closedAt));
 return '<details data-st="'+s+'" class="fold kcol" '+(document.querySelector('.fold[data-st="'+s+'"][open]')?'open':'')+'><summary>'+ST[s].label+' · '+num(items.length)+' <small>'+L('за 7 дней','آخر ٧ أيام')+'</small></summary>'+
 items.slice(0,15).map(t=>rowHTML(t,{time:true})).join('')+'<button type="button" class="copy" data-act="tab" data-tab="archive">'+L('Весь архив →','الأرشيف الكامل ←')+'</button></details>'
 }).join('')+'</div>'
}
function board(tasks){
 return '<div class="board tb">'+['new','doing','wait','later'].map(s=>{
 const g=tasks.filter(t=>t.status===s).sort(cmpActive);
 const add=s==='new'?btn(kind==='meet'?'newmeeting':'newtask',kind==='meet'?L('+ Встреча','+ اجتماع'):L('+ Задача','+ مهمة')):'';
 return '<section class="kcol" data-st="'+s+'"><header class="khead"><b><i class="kdot" style="background:var(--'+s+')"></i>'+ST[s].label+'</b><span class="kcount" style="background:var(--'+s+'-soft);color:var(--'+s+')">'+num(g.length)+'</span></header>'+
 '<div class="kcards">'+(g.map(t=>cardHTML(t,'board')).join('')||add||'<p class="kempty">'+L('Пусто','لا توجد عناصر')+'</p>')+'</div></section>'
 }).join('')+'</div>'
}
function list(active){
 let h='<div class="filters" role="group" aria-label="'+L('Статус','الحالة')+'">';
 const ids=['all','new','doing','wait','later'];
 for(const id of ids){
 const n=id==='all'?active.length:active.filter(t=>t.status===id).length;
 h+='<button type="button" class="chip" data-act="filter" data-f="'+id+'" aria-pressed="'+(state.filter===id)+'">'+(id==='all'?L('Все','الكل'):ST[id].label)+' <span class="n">'+num(n)+'</span></button>'
 }
 const visible=active.filter(t=>state.filter==='all'||state.filter===t.status).sort(cmpActive);
 return h+'</div>'+results(visible)
}
function results(tasks){
 if(!tasks.length)return emptyHTML(L('Нет записей','لا توجد سجلات'),find||slice!=='all'||kind!=='all'||state.filter!=='all'?L('Измени условия поиска или фильтры.','غيّر البحث أو الفلاتر.'):L('Напиши задачу выше или нажми на микрофон.','اكتب مهمة أعلاه أو اضغط على الميكروفون.'));
 return '<div class="list">'+tasks.map(t=>rowHTML(t,{pill:true})).join('')+'</div>'
}
function home(){
 const {a,done,due,late,d}=daySummary();
 const groups={due,done,late,week:a.filter(t=>t.due&&t.due>=advance(d,'day',-6)&&t.due<=d),wait:a.filter(t=>t.status==='wait'),call:a.filter(callDue)};
 const match=t=>kind==='all'||(kind==='meet')===t.meeting;
 const pick=(k,label)=>'<button class="x '+(kind===k?'on':'')+'" data-day="kind" data-v="'+k+'" aria-pressed="'+(kind===k)+'">'+label+'</button>';
 const alt=state.taskView==='board'?L('Список','قائمة'):L('Канбан','لوحة');
 const viewing=!!groups[slice]||find;
 let h=examplesNote()+'<div class="boardTools"><div>'+pick('all',L('Все','الكل'))+pick('task',L('Задачи','المهام'))+pick('meet',L('Встречи','الاجتماعات'))+'</div>'+
 (viewing?'':'<button class="x viewMode" data-day="view" aria-label="'+alt+'">'+(state.taskView==='board'?ICON.tasks:glyph('M3 4h7v16H3zM14 4h7v16h-7z'))+'<span>'+alt+'</span></button>')+'</div>';
 if(groups[slice])h+='<button class="chip sliceTag" data-day="slice" data-v="all">'+labels[slice]+' ×</button>';
 if(viewing){
  const words=normalize(query.trim()).split(/\s+/).filter(Boolean);
  const items=(groups[slice]||a).filter(t=>match(t)&&searchMatch(t,words)).sort(byTime);
  return h+(find?'<div role="status" class="resultCount">'+L('Найдено','النتائج')+' · '+num(items.length)+'</div>':'')+results(items)
 }
 const tasks=all().filter(t=>t.kind==='task'&&match(t));
 return h+(state.taskView==='board'?board(tasks):list(a.filter(match)))+archive(tasks)
}
function top(){
 return '<div id="overviewDay"></div><div class="capture"><div class="quick"><form data-form="quick" autocomplete="off">'+
 '<button type="button" data-day="find" aria-label="'+L('Поиск по активным записям','بحث في السجلات النشطة')+'" aria-pressed="'+find+'">'+iconSearch+'</button>'+
 '<label class="sr" id="q-label" for="q-input">'+L('Новая запись','سجل جديد')+'</label><input id="q-input" class="field-big" maxlength="1600" dir="auto" enterkeyhint="done" value="'+esc(query)+'">'+
 '<button class="btn-add" type="submit" id="q-action"></button></form></div><div id="q-hint" aria-live="polite"></div></div>'
}
function updateInput(){
 const inp=$('#q-input');if(!inp)return;
 const normal=kind==='meet'?L('Встреча завтра в 15:00…','اجتماع بكرا الساعة ٣ مساء…'):(matchMedia('(max-width:365px)').matches?L('Новая запись…','سجل جديد…'):L('Задача, встреча или расход…','مهمة أو اجتماع أو مصروف…'));
 inp.placeholder=find?L('Поиск по активным записям…','ابحث في السجلات النشطة…'):normal;
 inp.type=find?'search':'text';inp.enterKeyHint=find?'search':'done';
 $('#q-label').textContent=find?L('Поиск','بحث'):L('Новая запись','سجل جديد');
 $('[data-day="find"]').setAttribute('aria-pressed',String(find));
 const b=$('#q-action');
 b.innerHTML=find?ICON.close:ICON.plus;
 b.setAttribute('aria-label',find?L('Закрыть поиск','إغلاق البحث'):L('Проверить запись','مراجعة السجل'));
 b.type=find?'button':'submit';
 if(find)b.dataset.day='find';else delete b.dataset.day;
 preview()
}
function draft(text){
 const x=interpret(text);
 if(kind==='meet'&&x.kind==='task')x.kind='meeting';
 return x
}
function preview(){
 const hint=$('#q-hint'),inp=$('#q-input');
 if(!hint)return;
 hint.replaceChildren();
 if(find||!inp.value.trim())return;
 const x=draft(inp.value.trim());
 const label=x.command?L('Показать результаты','عرض النتائج'):[kinds[x.kind],x.date?(x.date===todayKey()?L('Сегодня','اليوم'):F_SHORT.format(parseKey(x.date))):L('Без даты','بدون تاريخ'),x.hour,x.repeat&&freq[x.repeat],x.amount&&x.amount+' '+(x.currency||''),x.invalid&&L('Уточни дату или время','تحقق من التاريخ والوقت')].filter(Boolean).join(' · ');
 hint.innerHTML='<button data-day="review" type="button">'+esc(num(label))+'</button>'
}
let savedInput='';
function toggleFind(on,term=''){
 const inp=$('#q-input');if(!inp)return;
 if(on&&!find)savedInput=inp.value;
 find=on;query=on?term:'';inp.value=on?query:savedInput;
 savedInput=on?savedInput:'';updateInput();renderMain();inp.focus()
}
function reset(){
 if(find)toggleFind(false);
 kind=slice=state.filter='all';query='';savedInput=''
}
function runCommand(x){
 if(pop.open)pop.close();
 if(state.tab!=='tasks')moveTo('tasks');
 if(!find)$('#q-input').value='';
 slice=x.range;kind=x.filter;state.filter='all';
 if(x.query||slice==='all')toggleFind(true,x.query);
 else{if(find)toggleFind(false);renderMain()}
}
function submit(){
 if(find)return;
 const inp=$('#q-input'),text=inp.value.trim();
 if(!text)return editor({kind:kind==='meet'?'meeting':'task',date:todayKey()});
 const x=draft(text);
 if(x.command)return runCommand(x);
 editor({...x,fromQuick:true})
}
function saved(x,id,meeting){
 if(x.fromQuick&&$('#q-input')){$('#q-input').value='';preview()}
 toast(meeting?L('Встреча добавлена','تمت إضافة الاجتماع'):L('Задача добавлена','تمت إضافة المهمة'),L('Открыть','فتح'),()=>openSheet(id))
}
function event(e){
 const b=e.target.closest('[data-day]');if(!b)return;
 const v=b.dataset.v,action=b.dataset.day;
 if(action==='find'){e.preventDefault();return toggleFind(!find)}
 if(action==='review')return submit();
 if(action==='view'){
  state.taskView=state.taskView==='board'?'list':'board';
  lsSet('taskView',state.taskView)
 }else if(action==='kind'){
  kind=v;state.filter='all'
 }else if(action==='slice'){
  slice=slice===v?'all':v;kind=state.filter='all'
 }else if(action==='follow'||action==='contact'){
  const t=state.tasks.get(state.openId);
  if(!t||t.status!=='wait')return;
  const patch=action==='contact'?{waitLast:todayKey(),waitDate:'',waitTime:''}:{waitDate:advance(todayKey(),'day',Number(v)),waitTime:t.waitTime||'09:00'};
  patchTask(t.id,patch,0);context.renderSheet(true);return
 }else return;
 const old=$('.board.tb');if(old)old.scrollLeft=0;
 renderMain()
}
document.addEventListener('click',event);
document.addEventListener('input',e=>{
 if(e.target.id!=='q-input')return;
 if(!find)return preview();
 query=e.target.value;$('#dyn').innerHTML=home()
});
document.addEventListener('keydown',e=>{
 if(pop.open||state.gate||state.openId||state.tab!=='tasks')return;
 if(e.key==='Escape'&&find){e.preventDefault();toggleFind(false)}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();toggleFind(true,query)}
});
function resetAccount(){find=false;query=savedInput='';kind=slice=state.filter='all';if($('#q-input'))$('#q-input').value=''}
return {overview,home,top,waitMeta,waitForm,waitEdit,submit,updateInput,runCommand,reset,resetAccount,saved,byTime}
};
