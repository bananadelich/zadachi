/* Private calendar export and explicitly paired, time-only Web Push reminders. */
(function () {
  'use strict';
  function timeFor(date, hour) {
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hour)) return NaN;
    const [y, m, d] = date.split('-').map(Number);
    const [h, i] = hour.split(':').map(Number);
    const at = new Date(y, m - 1, d, h, i);
    if (at.getFullYear() !== y || at.getMonth() !== m - 1 || at.getDate() !== d) return NaN;
    return at.getTime();
  }

  function upcoming(tasks, now = Date.now()) {
    const list = [];
    for (const t of tasks) {
      if (t.kind !== 'task' || !['new', 'doing', 'wait', 'later'].includes(t.status) || t.example) continue;
      function event(date, hour, followup) {
        const at = timeFor(date, hour || '09:00');
        if (at > now) list.push({id:t.id, title:t.title, at, followup, meeting:t.meeting && !followup});
      }
      event(t.due, t.hour, false);
      if (t.status === 'wait') event(t.waitDate, t.waitTime, true);
    }
    return list.sort((a,b) => a.at - b.at);
  }

  // RFC 5545 counts UTF-8 bytes, not characters, and counts the continuation space.
  function fold(line) {
    let count = 0, out = '';
    for (const ch of line) {
      const cp = ch.codePointAt(0), size = cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
      if (count + size > 75) { out += '\r\n '; count = 1; }
      count += size;
      out += ch;
    }
    return out;
  }
  const stamp = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const escapeCalendar = text => String(text).replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n').replace(/[\x00-\x1f\x7f]/g, '');
  const uid = value => {
    const s = String(value);
    return encodeURIComponent(s.toWellFormed ? s.toWellFormed() : s.replace(/[\ud800-\udfff]/g,'-'));
  };
  function calendar(events, ar = false, now = Date.now()) {
    const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//bananasist//Calendar 1.0//EN','CALSCALE:GREGORIAN'];
    for (const e of events) {
      const title = escapeCalendar((e.followup ? (ar ? 'متابعة · ' : 'Уточнить · ') : '') + (e.title || 'bananasist'));
      lines.push('BEGIN:VEVENT','UID:' + uid(e.id) + (e.followup ? '-follow' : '-due') + '@bananasist',
        'DTSTAMP:' + stamp(now), 'DTSTART:' + stamp(e.at),
        'DURATION:' + (e.meeting ? 'PT30M' : 'PT5M'), 'SUMMARY:' + title, 'CLASS:PRIVATE',
        'TRANSP:' + (e.meeting ? 'OPAQUE' : 'TRANSPARENT'),
        'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:' + title,
        'TRIGGER:' + (e.meeting && e.at - now > 900000 ? '-PT15M' : 'PT0S'),
        'END:VALARM','END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
  }
  const schedule = events => [...new Set(events.map(e => e.at))];
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {upcoming, calendar, schedule, timeFor};
    return;
  }

  let ar = false, toast, account = '', tasks = [], timer, status = '', busy = false, last = '', resync = false;
  const L = (ru, arabic) => ar ? arabic : ru;
  const storage = 'journal.push.v1.' + location.pathname.replace(/index\.html$/, '');
  const fail = () => L('Нет связи с сервером напоминаний. Проверь адрес, код и доступ к уведомлениям.',
    'تعذّر الاتصال بخادم التذكير. تحقق من العنوان والرمز وإذن الإشعارات.');
  function paired() {
    try {
      const p = JSON.parse(localStorage.getItem(storage));
      if (p && p.origin === originFor(p.origin) && /^[\w-]{43}$/.test(p.token)) return p;
    } catch {}
    return null;
  }
  function originFor(url) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.pathname !== '/') throw Error();
    return u.origin;
  }

  const btn = (kind,text,id='') => '<button class="x" type="button" data-reminder="'+kind+'" data-record="'+uid(id)+'">'+text+'</button>';
  function button(t) {
    return upcoming([t]).length ? btn('one',L('В календарь (.ics)','إلى التقويم (.ics)'),t.id) : '';
  }
  const canPush = () => window.isSecureContext && location.protocol === 'https:' && 'serviceWorker' in navigator &&
      'PushManager' in window && 'Notification' in window;
  function panel() {
    const p = paired(), count = upcoming(tasks).length;
    const details = p ?
      '<p class="dim">'+(account === p.account ?
        L('Подключено на этом устройстве. Сервер получает только сроки и адрес доставки.',
          'متصل على هذا الجهاز. يتلقى الخادم المواعيد وعنوان الإشعارات فقط.') :
        L('На этом устройстве подключён другой журнал. Отключи его перед сменой.',
          'هذا الجهاز مرتبط بدفتر آخر. افصله قبل التبديل.'))+'</p>' +
        (account === p.account ? btn('retry',L('Обновить','تحديث'))+' ' : '')+
        btn('off',L('Отключить на устройстве','إيقاف على الجهاز')) :
      canPush() ?
        '<p class="dim">'+L('Требуется свой сервер. При подключении он получит адрес доставки и время будущих напоминаний. Тексты задач и финансы остаются в приложении.',
          'يتطلب خادماً خاصاً. سيستلم عنوان الإشعارات ومواعيدها المستقبلية فقط، دون نصوص المهام أو البيانات المالية.')+'</p>'+
        '<label>'+L('Адрес сервера','عنوان الخادم')+'<input type="url" id="reminder-host" autocomplete="off" class="inp" dir="ltr" placeholder="https://…"></label>'+
        '<label>'+L('Код устройства','رمز الجهاز')+'<input id="reminder-code" class="inp" type="password" maxlength="43" autocomplete="off" dir="ltr"></label>'+
        btn('pair',L('Подключить уведомления','ربط الإشعارات')) :
        '<p class="dim">'+L('Для push нужен браузер с поддержкой уведомлений и HTTPS. Можно использовать календарь.',
          'تحتاج الإشعارات إلى متصفح يدعمها واتصال HTTPS. يمكنك استخدام التقويم.')+'</p>';
    return '<section class="box" id="reminder-panel"><h3>'+L('Когда приложение закрыто','عند إغلاق التطبيق')+'</h3>'+
      (count ? btn('all',L('Скачать календарь','تنزيل التقويم')+' (.ics) · '+count) :
         '<small>'+L('Нет будущих сроков для календаря.','لا توجد مواعيد قادمة للتقويم.')+'</small>')+
      '<p class="dim">'+L('Открой файл в календаре и проверь уведомления. В файле есть названия и сроки. Изменения не синхронизируются.',
        'افتح الملف في التقويم وتحقق من التنبيهات. يحتوي على العناوين والمواعيد ولا يتزامن تلقائياً.')+'</p>'+
      '<details'+(p?' open':'')+'><summary style="cursor:pointer">'+L('Уведомления Web Push','إشعارات الويب')+'</summary>'+details+'</details>'+
      '<small id="reminder-status" role="status">'+status+'</small></section>';
  }
  function say(message) {
    status = message;
    const s = document.getElementById('reminder-status');
    if (s) s.textContent = message;
  }
  function download(rows) {
    const events = upcoming(rows);
    if (!events.length) {
      const msg = L('Нет будущих сроков.','لا توجد مواعيد قادمة.');
      say(msg); toast(msg); return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([calendar(events,ar)],{type:'text/calendar;charset=utf-8'}));
    a.download = 'bananasist.ics';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    say(L('Открой .ics в своём календаре.','افتح ملف .ics في التقويم.'));
  }
  async function send(p,method,body) {
    const r = await fetch(originFor(p.origin)+'/reminders/v1', {
      method, headers:{Authorization:'Bearer '+p.token,'Content-Type':'application/json'},
      credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', cache:'no-store',
      signal:AbortSignal.timeout(8000), keepalive:!!body && body.times.length < 3900,
      body:body ? JSON.stringify(body) : undefined
    });
    if (!r.ok) throw Error();
    return r.json();
  }
  async function registration() {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.active || reg.scope !== new URL('./',location.href).href) throw Error();
    return reg;
  }
  function savePrefs(reg) {
    reg.active.postMessage({type:'bananasist-prefs',ar,local:account==='local'});
  }
  async function update(p,sub) {
    const times = schedule(upcoming(tasks));
    if (times.length > 4096) throw Error();
    const snapshot = JSON.stringify(times);
    await send(p, 'PUT', {endpoint:sub.endpoint,times});
    last = snapshot;
    say(L('Расписание передано. Сроков — ','تم إرسال الجدول. عدد المواعيد ') + times.length);
  }
  async function pair() {
    if (!canPush() || !account || paired()) throw Error();
    const p = {account, origin:originFor(document.getElementById('reminder-host').value.trim()),
      token:document.getElementById('reminder-code').value.trim()};
    if (!/^[\w-]{43}$/.test(p.token)) throw Error();
    if (await Notification.requestPermission() !== 'granted') throw Error();
    const {key} = await send(p,'GET');
    const reg = await registration();
    const sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:key});
    try {
      if (p.account !== account) throw Error();
      localStorage.setItem(storage, JSON.stringify(p));
      savePrefs(reg);
      await update(p,sub);
    } catch (e) {
      localStorage.removeItem(storage);
      await sub.unsubscribe().catch(()=>{});
      throw e;
    }
  }
  async function disconnect() {
    clearTimeout(timer);
    const p = paired();
    if (!p) return;
    try { localStorage.removeItem(storage); } catch {}
    last = '';
    const results = await Promise.allSettled([
      (async()=>{const reg = await registration(); const s = await reg.pushManager.getSubscription(); if(s) await s.unsubscribe()})(),
      send(p,'DELETE')
    ]);
    if (results.some(r=>r.status==='rejected')) {
      say(L('Проверь отключение в настройках браузера и на сервере.','تحقق من الإيقاف في المتصفح وعلى الخادم.'));
    } else say(L('Уведомления отключены.','تم إيقاف الإشعارات.'));
  }
  async function refresh(forced = false) {
    const p = paired();
    if (!p || p.account !== account) return;
    if (busy) { resync = true; return; }
    if (!forced && last === JSON.stringify(schedule(upcoming(tasks)))) return;
    busy = true;
    try {
      const reg = await registration(), sub = await reg.pushManager.getSubscription();
      if (!sub || Notification.permission !== 'granted') throw Error();
      if (p.account !== account || !paired()) return;
      if (!last) savePrefs(reg);
      await update(p, sub);
    } catch { last = ''; say(fail()); }
    finally { busy = false; if (resync) {resync = false; queue();} }
  }
  function queue() {
    clearTimeout(timer);
    if (paired()?.account === account) timer = setTimeout(()=>refresh(),500);
  }
  function sync(active, owner) {
    tasks = active;
    if (owner !== account) { last = status = ''; account = owner; }
    queue();
  }
  async function action(e) {
    const el = e.target.closest('[data-reminder]');
    if (!el) return;
    const kind = el.dataset.reminder;
    if (kind === 'all') return download(tasks);
    if (kind === 'one') return download(tasks.filter(t => String(t.id) === decodeURIComponent(el.dataset.record)));
    if (busy) return;
    if (kind === 'retry') return refresh(true);
    busy = true;
    el.disabled = true;
    say(L('Подождите…','يرجى الانتظار…'));
    try {
      if (kind === 'off') await disconnect();
      if (kind === 'pair') await pair();
      const pane = document.getElementById('reminder-panel');
      if (pane) pane.outerHTML = panel();
    } catch {say(fail());}
    finally {el.disabled = busy = false; if (resync) {resync = false; queue();}}
  }
  function init(opts) {
    ar=opts.ar; toast=opts.toast;
    document.addEventListener('click',action);
    window.addEventListener('online',()=>refresh(true));
    document.addEventListener('visibilitychange',()=>{if (document.hidden) refresh(); else queue()});
    window.addEventListener('pagehide',()=>refresh());
    // A previous offline edit is retried even when no further UI update occurs.
    setInterval(queue,60000);
  }
  window.BananaReminders = {init,sync,panel,button,disconnect};
})();
