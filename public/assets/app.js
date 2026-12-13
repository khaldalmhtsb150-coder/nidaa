// نداء — dashboard SPA (vanilla JS, hash routing).
(() => {
  'use strict';
  const DEMO = !!window.NIDAA_DEMO;
  const view = document.getElementById('view');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
  const fmtDate = (t) => (t ? new Intl.DateTimeFormat('ar-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(t)) : '—');
  const fmtCredits = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : fmtNum(n));

  // ---------- Icons ----------
  const svg = (d, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    home: svg('<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2Z"/>'),
    bot: svg('<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M8 4h8M9 14h.01M15 14h.01"/>'),
    list: svg('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>'),
    send: svg('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>'),
    history: svg('<path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><path d="M12 7v5l4 2"/>'),
    card: svg('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>'),
    shield: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>', 18),
    copy: svg('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', 16),
    trash: svg('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>', 16),
    ext: svg('<path d="M7 17 17 7M8 7h9v9"/>', 14),
    check: svg('<path d="M20 6 9 17l-5-5"/>', 16),
    eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>', 18),
    lock: svg('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>', 14),
    key: svg('<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3"/>', 16),
    users: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>'),
    chart: svg('<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>'),
  };

  const NAV = [
    { id: 'home', label: 'الرئيسية', icon: I.home, tab: true },
    { id: 'bots', label: 'البوتات', icon: I.bot, tab: true },
    { id: 'lists', label: 'قوائم الاشتراك', short: 'القوائم', icon: I.list, tab: true },
    { id: 'compose', label: 'برودكاست جديد', short: 'إرسال', icon: I.send, tab: true },
    { id: 'history', label: 'سجل الإرسال', short: 'السجل', icon: I.history, tab: true },
    { id: 'billing', label: 'الاشتراك والدفع', icon: I.card },
    { id: 'admin', label: 'لوحة الإدارة', icon: I.shield, admin: true },
  ];

  const state = { me: null, plans: null, currency: 'USD' };

  // ---------- API ----------
  async function api(path, { method = 'GET', body } = {}) {
    if (DEMO) return demoApi(path, method, body);
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'nidaa', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) {
      location.href = '/auth/login?next=' + encodeURIComponent('/dashboard' + location.hash);
      throw new Error('سجّل دخولك أول.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'صار خطأ، جرّب كمان مرة.');
    return data;
  }

  // ---------- UI helpers ----------
  function toast(msg, kind = '') {
    const box = document.querySelector('.toasts');
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => { t.classList.add('out'); t.addEventListener('animationend', () => t.remove(), { once: true }); }, 3600);
  }

  function sheet(html, onMount) {
    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    const el = document.createElement('div');
    el.className = 'sheet';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.innerHTML = `<div class="grabber"></div>${html}`;
    document.body.append(scrim, el);
    const prevFocus = document.activeElement;
    requestAnimationFrame(() => { scrim.classList.add('open'); el.classList.add('open'); });
    const close = () => {
      scrim.classList.remove('open');
      el.classList.remove('open');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => { scrim.remove(); el.remove(); prevFocus?.focus?.(); }, 420);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    scrim.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    setTimeout(() => el.querySelector('input, select, textarea, button:not([data-close])')?.focus({ preventScroll: true }), 120);
    onMount?.(el, close);
    return close;
  }

  async function busy(btn, fn) {
    const label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="muted">لحظة…</span>';
    try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = label; }
  }

  function copy(text) {
    navigator.clipboard?.writeText(text).then(() => toast('انسخ ✓', 'ok'), () => toast(text));
  }

  const statusChip = (b) => {
    if (b.status === 'queued' && b.scheduledAt > Date.now() + 30_000) return '<span class="chip accent">مجدول</span>';
    return {
      queued: '<span class="chip">بالانتظار</span>',
      running: '<span class="chip warn">جاري الإرسال</span>',
      done: '<span class="chip ok">اكتمل</span>',
      failed: '<span class="chip bad">فشل</span>',
      cancelled: '<span class="chip">ملغي</span>',
    }[b.status] || `<span class="chip">${esc(b.status)}</span>`;
  };

  // ---------- Shell ----------
  function renderShell() {
    const { me } = state;
    const items = NAV.filter((n) => !n.admin || me.user.admin);
    document.querySelector('[data-nav]').innerHTML = items.map((n) => `<a href="#${n.id}" data-route="${n.id}">${n.icon}<span>${n.label}</span></a>`).join('');
    document.querySelector('[data-tabs]').innerHTML = items.filter((n) => n.tab).map((n) => `<a href="#${n.id}" data-route="${n.id}">${n.icon}<span>${n.short || n.label}</span></a>`).join('');
    document.querySelector('[data-me]').innerHTML = `<img src="${esc(me.user.avatar)}" alt=""><div><b>${esc(me.user.name)}</b><span>باقة ${esc(me.plan.name)}</span></div>`;
    document.querySelector('[data-plan-chip]').textContent = me.plan.name;
    document.querySelector('[data-avatar]').innerHTML = `<img src="${esc(me.user.avatar)}" alt="">`;
  }

  function markActive(route) {
    document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
  }

  async function refreshMe() {
    state.me = await api('/api/me');
    renderShell();
  }

  let pollTimer = null;
  async function router() {
    clearTimeout(pollTimer);
    const [route, qs] = (location.hash.slice(1) || 'home').split('?');
    const params = new URLSearchParams(qs || '');
    const fn = VIEWS[route] || VIEWS.home;
    markActive(VIEWS[route] ? route : 'home');
    try {
      const html = await fn(params);
      if (typeof html === 'string') {
        view.innerHTML = `<div class="view">${html}</div>`;
        bind[route]?.(params);
      }
    } catch (e) {
      view.innerHTML = `<div class="card empty"><h2>ما قدرنا نحمّل الصفحة</h2><p class="muted">${esc(e.message)}</p><button class="btn btn-ghost" data-retry>جرّب مرة ثانية</button></div>`;
      view.querySelector('[data-retry]').onclick = router;
    }
    window.scrollTo({ top: 0 });
  }

  // ---------- Views ----------
  const VIEWS = {};
  const bind = {};

  VIEWS.home = async () => {
    await refreshMe();
    const { me } = state;
    const c = me.counts;
    const pct = Math.min(100, (me.usage.today / me.usage.limit) * 100);
    const steps = [
      { done: c.bots > 0, label: 'ضيف توكن بوتك', href: '#bots' },
      { done: c.lists > 0, label: 'انشر زر الاشتراك بسيرفرك', href: '#lists' },
      { done: c.sent30 > 0, label: 'ابعت أول برودكاست', href: '#compose' },
    ];
    return `
    <div class="page-head"><div><h1>أهلاً ${esc(me.user.name)} 👋</h1><p>هاي نظرة سريعة على حسابك.</p></div>
      <a class="btn btn-primary" href="#compose">${I.send} برودكاست جديد</a></div>
    <div class="grid grid-4">
      <div class="card stat"><span>المشتركين</span><b class="num">${fmtNum(c.subscribers)}</b></div>
      <div class="card stat"><span>رسائل آخر 30 يوم</span><b class="num">${fmtNum(c.sent30)}</b></div>
      <div class="card stat"><span>البوتات</span><b><span class="num">${c.bots}</span> <small class="fine">من ${me.plan.bots}</small></b></div>
      <div class="card stat"><span>القوائم</span><b><span class="num">${c.lists}</span> <small class="fine">من ${me.plan.lists}</small></b></div>
    </div>
    <div class="grid grid-2" style="margin-top:14px">
      <div class="card plan-card">
        <div class="row between"><div><div class="fine">باقتك الحالية</div><h2 style="font-size:1.5rem">${esc(me.plan.name)}</h2></div>
          <a class="btn ${me.plan.id === 'free' ? 'btn-primary' : 'btn-ghost'} btn-sm" href="#billing">${me.plan.id === 'free' ? 'رقّي باقتك' : 'إدارة الاشتراك'}</a></div>
        <div class="stack-sm">
          <div class="row between fine"><span>استخدام اليوم</span><span class="num">${fmtNum(me.usage.today)} / ${fmtNum(me.usage.limit)}</span></div>
          <div class="meter"><i style="width:${pct}%"></i></div>
        </div>
        <div class="fine">${me.plan.expiresAt ? `بتتجدد/بتنتهي ${fmtDate(me.plan.expiresAt)}` : 'تجربة مجانية — 50 رسالة باليوم'}</div>
      </div>
      <div class="card stack">
        <h3 style="font-size:1.1rem">خطوات البداية</h3>
        <div class="checklist">${steps.map((s) => `<a class="check ${s.done ? 'done' : ''}" href="${s.href}"><span class="tick">${s.done ? I.check : ''}</span><b>${s.label}</b><span class="fine">←</span></a>`).join('')}</div>
      </div>
    </div>`;
  };

  // ---- Bots ----
  VIEWS.bots = async () => {
    const { bots } = await api('/api/bots');
    state.bots = bots;
    const list = bots.length
      ? `<div class="stack-sm">${bots.map((b) => `
        <div class="card item">
          <img src="${esc(b.avatar)}" alt="">
          <div class="item-body"><b>${esc(b.name)}</b><span class="num">${esc(b.botUserId)}</span></div>
          <div class="item-actions">
            <a class="btn btn-primary btn-sm" href="${esc(b.invite)}" target="_blank" rel="noopener">ادعيه لسيرفر ${I.ext}</a>
            <button class="btn btn-ghost btn-sm" data-retoken>${I.key} تحديث التوكن</button>
            <button class="icon-btn" data-del-bot="${b.id}" aria-label="حذف">${I.trash}</button>
          </div>
        </div>`).join('')}</div>`
      : `<div class="card empty"><div class="ico">${I.bot}</div><h2>ما في بوتات لسا</h2><p class="muted">ضيف توكن بوتك وخلال ثواني بيصير جاهز.</p><button class="btn btn-primary" data-add-bot>${I.plus} إضافة بوت</button></div>`;
    return `<div class="page-head"><div><h1>البوتات</h1><p>كل بوت بيبعت الرسائل باسمه وصورته.</p></div>
      ${bots.length ? `<button class="btn btn-primary" data-add-bot>${I.plus} إضافة بوت</button>` : ''}</div>
      ${list}
      <div class="banner info" style="margin-top:14px">${I.lock}<div>التوكنات بتتشفّر AES-256-GCM وما بتنعرض بعد الحفظ. ما بتحتاج تفعّل أي Privileged Intents.</div></div>`;
  };

  function addBotSheet() {
    sheet(`
      <h2>إضافة بوت</h2>
      <p class="muted" style="margin-bottom:1rem">بتاخد دقيقة وحدة:</p>
      <ol class="howto">
        <li>افتح <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">Discord Developer Portal</a> واعمل New Application.</li>
        <li>من قائمة <b>Bot</b> غيّر الاسم والصورة متل ما بدك.</li>
        <li>اضغط <b>Reset Token</b> وانسخ التوكن والصقه هون.</li>
      </ol>
      <form class="stack" style="margin-top:1.25rem" data-form>
        <label class="field"><span>توكن البوت</span>
          <div class="row"><input class="input ltr" name="token" type="password" autocomplete="off" spellcheck="false" placeholder="MTIzNDU2Nzg5MDEyMzQ1Njc4.Gx…" required>
          <button type="button" class="icon-btn" data-peek aria-label="إظهار التوكن">${I.eye}</button></div>
          <span class="hint">${I.lock} بيتشفّر فوراً وما حدا بيقدر يشوفه.</span>
        </label>
        <div class="row"><button class="btn btn-primary btn-lg" style="flex:1">حفظ البوت</button><button type="button" class="btn btn-ghost btn-lg" data-close>إلغاء</button></div>
      </form>`, (el, close) => {
      const input = el.querySelector('input');
      el.querySelector('[data-peek]').onclick = () => { input.type = input.type === 'password' ? 'text' : 'password'; };
      el.querySelector('[data-form]').onsubmit = async (e) => {
        e.preventDefault();
        const btn = e.submitter || el.querySelector('.btn-primary');
        await busy(btn, async () => {
          try {
            const r = await api('/api/bots', { method: 'POST', body: { token: input.value } });
            close();
            toast(r.updated ? 'تم تحديث التوكن ✓' : `تمت إضافة ${r.bot.name} ✓ — هلأ ادعيه لسيرفرك`, 'ok');
            router();
          } catch (err) { toast(err.message, 'bad'); }
        });
      };
    });
  }

  bind.bots = () => {
    view.querySelectorAll('[data-add-bot], [data-retoken]').forEach((b) => (b.onclick = addBotSheet));
    view.querySelectorAll('[data-del-bot]').forEach((b) => (b.onclick = () => confirmSheet('حذف البوت؟', 'رح تنحذف كل القوائم والإرسالات المرتبطة فيه. التوكن رح ينمسح من عنا.', 'حذف', async () => {
      await api(`/api/bots/${b.dataset.delBot}`, { method: 'DELETE' });
      toast('انحذف البوت', 'ok');
      router();
    })));
  };

  function confirmSheet(title, body, cta, action, danger = true) {
    sheet(`<h2>${esc(title)}</h2><p class="muted" style="margin:.5rem 0 1.25rem">${body}</p>
      <div class="row"><button class="btn ${danger ? 'btn-danger' : 'btn-primary'} btn-lg" style="flex:1" data-ok>${esc(cta)}</button><button class="btn btn-ghost btn-lg" data-close>إلغاء</button></div>`,
    (el, close) => {
      el.querySelector('[data-ok]').onclick = (e) => busy(e.currentTarget, async () => {
        try { await action(); close(); } catch (err) { toast(err.message, 'bad'); }
      });
    });
  }

  // ---- Lists ----
  VIEWS.lists = async () => {
    const [{ lists }, { bots }] = await Promise.all([api('/api/lists'), api('/api/bots')]);
    state.lists = lists; state.bots = bots;
    const body = lists.length
      ? `<div class="stack-sm">${lists.map((l) => `
        <div class="card item">
          ${l.guildIcon ? `<img src="${esc(l.guildIcon)}" alt="">` : `<div class="ph">${esc(l.guildName.slice(0, 1))}</div>`}
          <div class="item-body"><b>${esc(l.title)}</b><span>${esc(l.guildName)} · <span class="num">${fmtNum(l.subscribers)}</span> مشترك</span></div>
          <div class="item-actions">
            <button class="btn btn-ghost btn-sm" data-copy="${esc(l.link)}">${I.copy} نسخ رابط الاشتراك</button>
            <button class="icon-btn" data-del-list="${esc(l.id)}" aria-label="حذف">${I.trash}</button>
          </div>
        </div>`).join('')}</div>`
      : `<div class="card empty"><div class="ico">${I.list}</div><h2>انشر أول زر اشتراك</h2>
          <p class="muted">البوت بينزّل رسالة فيها زر "🔔 اشترك بالإشعارات" بالروم اللي بتختاره. كل حد بيضغط بيصير بالقائمة.</p>
          ${bots.length ? `<button class="btn btn-primary" data-add-list>${I.plus} قائمة جديدة</button>` : `<a class="btn btn-primary" href="#bots">ضيف بوت أول</a>`}</div>`;
    return `<div class="page-head"><div><h1>قوائم الاشتراك</h1><p>جمهورك اللي وافق يستقبل رسائل على الخاص.</p></div>
      ${lists.length && bots.length ? `<button class="btn btn-primary" data-add-list>${I.plus} قائمة جديدة</button>` : ''}</div>${body}
      ${lists.length ? `<div class="banner info" style="margin-top:14px">${I.users}<div>شارك رابط الاشتراك بأي مكان: بالترحيب، بالقوانين، أو بإعلان بالسيرفر. كل ما زاد المشتركين، زاد وصولك.</div></div>` : ''}`;
  };

  function addListSheet() {
    const bots = state.bots || [];
    sheet(`
      <h2>قائمة اشتراك جديدة</h2>
      <p class="muted" style="margin-bottom:1rem">البوت رح ينشر زر الاشتراك بالروم اللي بتختاره.</p>
      <form class="stack" data-form>
        <label class="field"><span>البوت</span><select class="select" name="botId">${bots.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></label>
        <label class="field"><span>السيرفر</span><select class="select" name="guildId" disabled><option>جاري التحميل…</option></select>
          <span class="hint" data-guild-hint></span></label>
        <label class="field"><span>روم زر الاشتراك</span><select class="select" name="channelId" disabled><option>اختار السيرفر أول</option></select></label>
        <label class="field"><span>اسم القائمة</span><input class="input" name="title" maxlength="80" placeholder="مثلاً: إعلانات البطولات" required></label>
        <label class="field"><span>وصف (اختياري)</span><textarea class="textarea" name="description" maxlength="600" style="min-height:80px" placeholder="اشترك عشان يوصلك كل جديد عن البطولات والجوائز."></textarea></label>
        <label class="switch"><span><b>اعطي المشتركين رتبة</b><br><span class="hint">بتحتاج صلاحية Manage Roles للبوت</span></span><input type="checkbox" name="createRole" checked></label>
        <div class="row"><button class="btn btn-primary btn-lg" style="flex:1">نشر زر الاشتراك</button><button type="button" class="btn btn-ghost btn-lg" data-close>إلغاء</button></div>
      </form>`, (el, close) => {
      const f = el.querySelector('[data-form]');
      const loadGuilds = async () => {
        f.guildId.disabled = true; f.channelId.disabled = true;
        f.guildId.innerHTML = '<option>جاري التحميل…</option>';
        try {
          const { guilds } = await api(`/api/bots/${f.botId.value}/guilds`);
          const hint = el.querySelector('[data-guild-hint]');
          const bot = bots.find((b) => String(b.id) === f.botId.value);
          if (!guilds.length) {
            f.guildId.innerHTML = '<option>البوت مش بأي سيرفر</option>';
            hint.innerHTML = `<a href="${esc(bot?.invite)}" target="_blank" rel="noopener" style="color:#a9adff">ادعي البوت لسيرفرك ${I.ext}</a> وبعدين ارجع.`;
            return;
          }
          hint.textContent = '';
          f.guildId.innerHTML = guilds.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
          f.guildId.disabled = false;
          loadChannels();
        } catch (e) { toast(e.message, 'bad'); }
      };
      const loadChannels = async () => {
        f.channelId.disabled = true;
        f.channelId.innerHTML = '<option>جاري التحميل…</option>';
        try {
          const { channels } = await api(`/api/bots/${f.botId.value}/guilds/${f.guildId.value}/channels`);
          f.channelId.innerHTML = channels.map((c) => `<option value="${c.id}"># ${esc(c.name)}</option>`).join('') || '<option>ما في رومات نصية</option>';
          f.channelId.disabled = !channels.length;
        } catch (e) { toast(e.message, 'bad'); }
      };
      f.botId.onchange = loadGuilds;
      f.guildId.onchange = loadChannels;
      loadGuilds();
      f.onsubmit = async (e) => {
        e.preventDefault();
        await busy(e.submitter || f.querySelector('.btn-primary'), async () => {
          try {
            const r = await api('/api/lists', {
              method: 'POST',
              body: { botId: f.botId.value, guildId: f.guildId.value, channelId: f.channelId.value, title: f.title.value, description: f.description.value, createRole: f.createRole.checked },
            });
            close();
            toast('انتشر زر الاشتراك بالسيرفر ✓', 'ok');
            if (r.warning) setTimeout(() => toast(r.warning), 600);
            router();
          } catch (err) { toast(err.message, 'bad'); }
        });
      };
    });
  }

  bind.lists = () => {
    view.querySelectorAll('[data-add-list]').forEach((b) => (b.onclick = addListSheet));
    view.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => copy(b.dataset.copy)));
    view.querySelectorAll('[data-del-list]').forEach((b) => (b.onclick = () => confirmSheet('حذف القائمة؟', 'رح تنحذف رسالة زر الاشتراك من السيرفر وقائمة المشتركين.', 'حذف', async () => {
      await api(`/api/lists/${b.dataset.delList}`, { method: 'DELETE' });
      toast('انحذفت القائمة', 'ok');
      router();
    })));
  };

  // ---- Compose ----
  const draft = { listId: '', content: 'هلا {user} 👋\nعندنا إعلان جديد بـ {server}!', embedOn: true, embed: { title: '🏆 بطولة الويكند انفتحت!', description: 'جوائز بقيمة 500$ للمراكز الأولى.\nالتسجيل لغاية الخميس.', color: '#6d74ff', image: '', url: '' }, buttonOn: false, button: { label: 'سجّل هلأ', url: 'https://' }, scheduleOn: false, scheduledAt: '' };

  function fillPreview(text, list) {
    return esc(text).replaceAll('{user}', '<span style="background:rgba(88,101,242,.3);color:#c9cdfb;border-radius:3px;padding:0 2px">@أنت</span>')
      .replaceAll('{server}', esc(list?.guildName || 'سيرفرك')).replace(/\n/g, '<br>');
  }

  function previewHTML() {
    const list = (state.lists || []).find((l) => l.id === draft.listId);
    const f = state.me.plan.features;
    const showEmbed = draft.embedOn && f.embeds && (draft.embed.title || draft.embed.description || draft.embed.image);
    const showBtn = draft.buttonOn && f.buttons && draft.button.label;
    const bot = (state.bots || []).find((b) => b.id === list?.botId);
    return `<div class="dm"><div class="dm-bar"><span class="dot"></span>معاينة · رسالة خاصة</div><div class="dm-body"><div class="msg" style="animation:none;opacity:1;transform:none">
      ${bot ? `<img class="avatar" src="${esc(bot.avatar)}" alt="">` : '<div class="avatar">B</div>'}
      <div style="min-width:0"><div class="msg-head">${esc(bot?.name || 'بوتك')} <span class="bot-tag">BOT</span><span class="msg-time">هلأ</span></div>
      ${draft.content ? `<div class="msg-text">${fillPreview(draft.content, list)}</div>` : ''}
      ${showEmbed ? `<div class="embed" style="border-inline-start-color:${esc(draft.embed.color)}">
        ${draft.embed.title ? `<div class="embed-title">${fillPreview(draft.embed.title, list)}</div>` : ''}
        ${draft.embed.description ? `<div class="embed-desc">${fillPreview(draft.embed.description, list)}</div>` : ''}
        ${draft.embed.image ? `<div class="embed-img"><img src="${esc(draft.embed.image)}" alt=""></div>` : ''}
        <div class="embed-foot">${esc(list?.guildName || 'سيرفرك')} • ${esc(list?.title || 'القائمة')}</div></div>` : ''}
      <div class="dc-buttons">${showBtn ? `<span class="dc-btn">${esc(draft.button.label)} ${I.ext}</span>` : ''}<span class="dc-btn">إلغاء الاشتراك ${I.ext}</span></div>
      </div></div></div></div>
      <p class="fine" style="margin-top:.6rem;text-align:center">زر "إلغاء الاشتراك" بيضاف تلقائياً لكل رسالة — هو اللي بيحمي بوتك من الـ Reports.</p>`;
  }

  VIEWS.compose = async () => {
    const [{ lists }, { bots }] = await Promise.all([api('/api/lists'), api('/api/bots'), refreshMe()]);
    state.lists = lists; state.bots = bots;
    if (!lists.length) {
      return `<div class="page-head"><div><h1>برودكاست جديد</h1></div></div>
        <div class="card empty"><div class="ico">${I.send}</div><h2>بتحتاج قائمة اشتراك أول</h2><p class="muted">انشر زر الاشتراك بسيرفرك، وأول ما يشترك الأعضاء بتقدر تبعتلهم.</p><a class="btn btn-primary" href="#lists">إنشاء قائمة</a></div>`;
    }
    if (!lists.find((l) => l.id === draft.listId)) draft.listId = lists[0].id;
    const f = state.me.plan.features;
    const lock = (on) => (on ? '' : `<span class="chip accent">${I.lock} مدفوع</span>`);
    return `<div class="page-head"><div><h1>برودكاست جديد</h1><p>اكتب، شوف المعاينة، وابعت.</p></div></div>
    <div class="composer">
      <form class="card stack" data-form>
        <label class="field"><span>ابعت لـ</span><select class="select" name="listId">${lists.map((l) => `<option value="${esc(l.id)}" ${l.id === draft.listId ? 'selected' : ''}>${esc(l.title)} — ${esc(l.guildName)} (${fmtNum(l.subscribers)} مشترك)</option>`).join('')}</select></label>
        <label class="field"><span>نص الرسالة</span><textarea class="textarea" name="content" maxlength="1800" placeholder="اكتب إعلانك هون…">${esc(draft.content)}</textarea>
          <div class="row between wrap"><div class="tokens"><button type="button" data-token="{user}">{user}</button><button type="button" data-token="{server}">{server}</button></div><span class="hint num" data-count></span></div></label>

        <label class="switch"><b>إمبد ${lock(f.embeds)}</b><input type="checkbox" name="embedOn" ${draft.embedOn && f.embeds ? 'checked' : ''} ${f.embeds ? '' : 'disabled'}></label>
        <div class="collapsible" data-embed ${draft.embedOn && f.embeds ? '' : 'hidden'}>
          <label class="field"><span>العنوان</span><input class="input" name="eTitle" maxlength="256" value="${esc(draft.embed.title)}"></label>
          <label class="field"><span>الوصف</span><textarea class="textarea" name="eDesc" maxlength="4000" style="min-height:90px">${esc(draft.embed.description)}</textarea></label>
          <div class="grid grid-2">
            <label class="field"><span>اللون</span><input class="input" type="color" name="eColor" value="${esc(draft.embed.color)}" style="padding:4px;height:46px"></label>
            <label class="field"><span>رابط العنوان</span><input class="input ltr" name="eUrl" placeholder="https://" value="${esc(draft.embed.url)}"></label>
          </div>
          <label class="field"><span>رابط صورة (اختياري)</span><input class="input ltr" name="eImage" placeholder="https://…/banner.png" value="${esc(draft.embed.image)}"></label>
        </div>

        <label class="switch"><b>زر رابط ${lock(f.buttons)}</b><input type="checkbox" name="buttonOn" ${draft.buttonOn && f.buttons ? 'checked' : ''} ${f.buttons ? '' : 'disabled'}></label>
        <div class="collapsible grid grid-2" data-button ${draft.buttonOn && f.buttons ? '' : 'hidden'}>
          <label class="field"><span>نص الزر</span><input class="input" name="bLabel" maxlength="60" value="${esc(draft.button.label)}"></label>
          <label class="field"><span>الرابط</span><input class="input ltr" name="bUrl" value="${esc(draft.button.url)}"></label>
        </div>

        <label class="switch"><b>جدولة ${f.schedule ? '' : '<span class="chip accent">' + I.lock + ' احترافي</span>'}</b><input type="checkbox" name="scheduleOn" ${draft.scheduleOn && f.schedule ? 'checked' : ''} ${f.schedule ? '' : 'disabled'}></label>
        <div class="collapsible" data-schedule ${draft.scheduleOn && f.schedule ? '' : 'hidden'}>
          <label class="field"><span>وقت الإرسال</span><input class="input" type="datetime-local" name="scheduledAt" value="${esc(draft.scheduledAt)}"></label>
        </div>

        <div class="fine">حدّك اليومي: <span class="num">${fmtNum(state.me.usage.today)} / ${fmtNum(state.me.usage.limit)}</span>${!f.embeds ? ' · <a href="#billing" style="color:#a9adff">رقّي لتفتح الإمبد والأزرار والجدولة</a>' : ''}</div>
        <div class="row wrap">
          <button class="btn btn-primary btn-lg" style="flex:1" data-send>${I.send} <span data-send-label></span></button>
          <button type="button" class="btn btn-ghost btn-lg" data-test>إرسال تجريبي لي</button>
        </div>
      </form>
      <div class="preview-pane" data-preview>${previewHTML()}</div>
    </div>`;
  };

  bind.compose = () => {
    const f = view.querySelector('[data-form]');
    if (!f) return;
    const pv = view.querySelector('[data-preview]');
    const sync = () => {
      draft.listId = f.listId.value;
      draft.content = f.content.value;
      draft.embedOn = f.embedOn.checked;
      draft.embed = { title: f.eTitle.value, description: f.eDesc.value, color: f.eColor.value, image: f.eImage.value.trim(), url: f.eUrl.value.trim() };
      draft.buttonOn = f.buttonOn.checked;
      draft.button = { label: f.bLabel.value, url: f.bUrl.value.trim() };
      draft.scheduleOn = f.scheduleOn.checked;
      draft.scheduledAt = f.scheduledAt.value;
      view.querySelector('[data-embed]').hidden = !draft.embedOn;
      view.querySelector('[data-button]').hidden = !draft.buttonOn;
      view.querySelector('[data-schedule]').hidden = !draft.scheduleOn;
      view.querySelector('[data-count]').textContent = `${draft.content.length}/1800`;
      const list = state.lists.find((l) => l.id === draft.listId);
      view.querySelector('[data-send-label]').textContent = draft.scheduleOn ? 'جدولة الإرسال' : `إرسال لـ ${fmtNum(list?.subscribers)} مشترك`;
      pv.innerHTML = previewHTML();
    };
    f.addEventListener('input', sync);
    f.addEventListener('change', sync);
    view.querySelectorAll('[data-token]').forEach((b) => (b.onclick = () => {
      const t = f.content;
      const pos = t.selectionStart ?? t.value.length;
      t.value = t.value.slice(0, pos) + b.dataset.token + t.value.slice(t.selectionEnd ?? pos);
      t.focus();
      t.selectionStart = t.selectionEnd = pos + b.dataset.token.length;
      sync();
    }));
    sync();

    const payload = () => ({
      listId: draft.listId,
      content: draft.content,
      embed: draft.embedOn ? draft.embed : null,
      button: draft.buttonOn ? draft.button : null,
      scheduledAt: draft.scheduleOn && draft.scheduledAt ? new Date(draft.scheduledAt).toISOString() : null,
    });

    view.querySelector('[data-test]').onclick = (e) => busy(e.currentTarget, async () => {
      try { await api('/api/broadcasts/test', { method: 'POST', body: payload() }); toast('وصلتك رسالة تجريبية على الخاص ✓', 'ok'); }
      catch (err) { toast(err.message, 'bad'); }
    });

    f.onsubmit = (e) => {
      e.preventDefault();
      const list = state.lists.find((l) => l.id === draft.listId);
      const when = draft.scheduleOn && draft.scheduledAt ? `بتاريخ ${fmtDate(new Date(draft.scheduledAt))}` : 'هلأ';
      confirmSheet('تأكيد الإرسال', `رح توصل الرسالة لـ <b class="num">${fmtNum(list?.subscribers)}</b> مشترك بقائمة "${esc(list?.title)}" ${when}.`, draft.scheduleOn ? 'جدولة' : 'إرسال', async () => {
        await api('/api/broadcasts', { method: 'POST', body: payload() });
        toast(draft.scheduleOn ? 'انجدول الإرسال ✓' : 'بلّش الإرسال 🚀', 'ok');
        location.hash = '#history';
      }, false);
    };
  };

  // ---- History ----
  VIEWS.history = async () => {
    const { broadcasts } = await api('/api/broadcasts');
    const active = broadcasts.some((b) => b.status === 'running' || b.status === 'queued');
    if (active) pollTimer = setTimeout(() => { if (location.hash.startsWith('#history')) router(); }, 3000);
    const body = broadcasts.length
      ? `<div class="stack-sm">${broadcasts.map((b) => {
        const pct = b.total ? Math.round(((b.sent + b.failed) / b.total) * 100) : 0;
        return `<div class="card bc">
          <div class="row between wrap"><div class="row wrap">${statusChip(b)}<b>${esc(b.list || '—')}</b><span class="fine">${esc(b.guild || '')}</span></div>
            <span class="fine">${b.status === 'queued' ? 'موعد: ' + fmtDate(b.scheduledAt) : fmtDate(b.createdAt)}</span></div>
          <div class="bc-preview">${esc(b.preview)}</div>
          ${b.total > 0 ? `<div class="meter"><i style="width:${pct}%"></i></div>
          <div class="row between fine"><span>وصلت <b class="num" style="color:var(--text)">${fmtNum(b.sent)}</b> · فشلت <span class="num">${fmtNum(b.failed)}</span> · من <span class="num">${fmtNum(b.total)}</span></span><span class="num">${pct}%</span></div>` : ''}
          ${b.error ? `<div class="banner warn">${esc(b.error)}</div>` : ''}
          ${b.status === 'running' || b.status === 'queued' ? `<div><button class="btn btn-danger btn-sm" data-cancel="${b.id}">إيقاف</button></div>` : ''}
        </div>`;
      }).join('')}</div>`
      : `<div class="card empty"><div class="ico">${I.history}</div><h2>ما بعتت إشي لسا</h2><a class="btn btn-primary" href="#compose">أول برودكاست</a></div>`;
    return `<div class="page-head"><div><h1>سجل الإرسال</h1><p>${active ? 'بيتحدث تلقائياً…' : 'آخر 100 إرسال.'}</p></div></div>${body}`;
  };

  bind.history = () => {
    view.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = () => busy(b, async () => {
      try { await api(`/api/broadcasts/${b.dataset.cancel}/cancel`, { method: 'POST' }); toast('انوقف الإرسال', 'ok'); router(); }
      catch (err) { toast(err.message, 'bad'); }
    })));
  };

  // ---- Billing (ProBot credits) ----
  VIEWS.billing = async (params) => {
    const [plansRes, { payments }] = await Promise.all([api('/api/plans'), api('/api/payments'), refreshMe()]);
    state.plans = plansRes.plans;
    const cur = state.me.plan;
    const status = params.get('status');
    const banner = status === 'success'
      ? `<div class="banner ok" style="margin-bottom:14px">${I.check}<div><b>وصل التحويل 🎉</b><br>باقتك صارت فعّالة.</div></div>` : '';
    const feat = (ok, t) => `<li class="${ok ? '' : 'off'}">${ok ? I.check : svg('<path d="M18 6 6 18M6 6l12 12"/>', 16)}${t}</li>`;
    const cards = ['basic', 'pro', 'business'].map((id) => {
      const p = state.plans[id];
      return `<div class="card plan ${p.popular ? 'popular' : ''}">${p.popular ? '<span class="badge">الأكثر طلباً</span>' : ''}
        <h3>${esc(p.name)}</h3><div class="price"><b class="num">${fmtCredits(p.credits)}</b><span>كريدت / 30 يوم</span></div>
        <ul>${feat(true, `${p.bots} ${p.bots > 1 ? 'بوتات' : 'بوت'}`)}${feat(true, `${p.lists} قوائم اشتراك`)}${feat(true, `<span class="num">${fmtNum(p.dailyLimit)}</span>&nbsp;رسالة باليوم`)}${feat(p.features.embeds, 'إمبد وأزرار')}${feat(p.features.schedule, 'جدولة')}</ul>
        <button class="btn ${p.popular ? 'btn-primary' : 'btn-ghost'} btn-block" data-buy="${id}">${cur.id === id ? 'جدّد 30 يوم' : 'اشترك'}</button></div>`;
    }).join('');
    return `<div class="page-head"><div><h1>الاشتراك والدفع</h1><p>الدفع بكريدت ProBot، والتفعيل تلقائي خلال ثواني.</p></div></div>${banner}
      <div class="card plan-card" style="margin-bottom:14px"><div class="row between wrap"><div><div class="fine">باقتك الحالية</div><h2 style="font-size:1.4rem">${esc(cur.name)}</h2></div>
      <div class="fine">${cur.expiresAt ? 'فعّالة لغاية ' + fmtDate(cur.expiresAt) : '50 رسالة باليوم مجاناً'}</div></div></div>
      <div class="pricing">${cards}</div>
      <div class="pay-methods"><span class="pm">💰 ProBot Credits</span><span>تحويل من حسابك على ديسكورد ← تفعيل فوري</span></div>
      <h3 style="margin:2rem 0 .75rem">سجل المدفوعات</h3>
      ${payments.length ? `<div class="card" style="padding:.25rem .5rem;overflow:auto"><table class="table"><thead><tr><th>التاريخ</th><th>الباقة</th><th>المبلغ</th></tr></thead><tbody>
        ${payments.map((p) => `<tr><td>${fmtDate(p.created_at)}</td><td>${esc(state.plans[p.plan]?.name || p.plan)}</td><td class="num">${fmtNum(p.credits)} كريدت</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted">ما في مدفوعات لسا.</p>'}`;
  };

  function paySheet(order, minutes) {
    const plan = state.plans[order.plan];
    let timer = null;
    const close = sheet(`
      <h2>ادفع بكريدت ProBot</h2>
      <p class="muted" style="margin-bottom:1rem">باقة <b>${esc(plan.name)}</b> — <span class="num">${fmtNum(order.amount)}</span> كريدت (+ ضريبة بروبوت 5%)</p>
      <ol class="howto">
        <li>افتح روم الدفع: <a href="${esc(order.channelUrl)}" target="_blank" rel="noopener">اضغط هون ${I.ext}</a></li>
        <li>انسخ الأمر والصقه بالروم:
          <div class="cmd"><code class="num">${esc(order.command)}</code><button type="button" class="btn btn-ghost btn-sm" data-copy-cmd>${I.copy} نسخ</button></div></li>
        <li>كمّل تأكيد بروبوت. لازم تحوّل من <b>نفس حساب الديسكورد</b> اللي داخل فيه هون.</li>
      </ol>
      <div class="state" style="margin-top:1rem" data-wait>⏳ بانتظار التحويل… الطلب صالح <span class="num" data-left>${minutes}:00</span></div>
      <div class="row" style="margin-top:1rem">${state.me.devPayments ? '<button class="btn btn-primary" data-sim>محاكاة الدفع (تطوير)</button>' : ''}<button class="btn btn-ghost btn-lg" style="flex:1" data-close>إغلاق</button></div>`,
    (el) => {
      el.querySelector('[data-copy-cmd]').onclick = () => copy(order.command);
      const sim = el.querySelector('[data-sim]');
      if (sim) sim.onclick = () => api(`/api/orders/${order.id}/simulate`, { method: 'POST' }).catch((e) => toast(e.message, 'bad'));
      const left = el.querySelector('[data-left]');
      const tick = async () => {
        if (!document.body.contains(el)) return;
        const ms = order.expiresAt - Date.now();
        left.textContent = ms > 0 ? `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}` : '0:00';
        try {
          const { order: o } = await api(`/api/orders/${order.id}`);
          if (o.status === 'paid') { close(); toast('وصل التحويل ✓ باقتك فعّالة', 'ok'); location.hash = '#billing?status=success'; router(); return; }
          if (o.status === 'expired') { el.querySelector('[data-wait]').innerHTML = 'انتهت صلاحية الطلب. سكّر واضغط اشترك مرة ثانية.'; return; }
        } catch { /* keep polling */ }
        timer = setTimeout(tick, 3000);
      };
      timer = setTimeout(tick, 3000);
    });
    return () => { clearTimeout(timer); close(); };
  }

  bind.billing = () => {
    view.querySelectorAll('[data-buy]').forEach((b) => (b.onclick = () => busy(b, async () => {
      try {
        const { order, minutes } = await api('/api/checkout', { method: 'POST', body: { plan: b.dataset.buy } });
        paySheet(order, minutes);
      } catch (err) { toast(err.message, 'bad'); }
    })));
  };

  // ---- Admin ----
  VIEWS.admin = async () => {
    const s = await api('/api/admin/stats');
    const mrr = s.byPlan.reduce((sum, r) => sum + (s.prices[r.plan] || 0) * r.n, 0);
    return `<div class="page-head"><div><h1>لوحة الإدارة</h1><p>أرقام مشروعك بالكريدت.</p></div></div>
      <div class="grid grid-4">
        <div class="card stat"><span>الدخل الشهري المتكرر</span><b class="num">${fmtCredits(mrr)}</b></div>
        <div class="card stat"><span>دخل آخر 30 يوم</span><b class="num">${fmtCredits(s.revenue30.credits)}</b></div>
        <div class="card stat"><span>المشتركين الدافعين</span><b class="num">${fmtNum(s.paying)}</b></div>
        <div class="card stat"><span>كل المستخدمين</span><b class="num">${fmtNum(s.users)}</b></div>
      </div>
      <div class="grid grid-3" style="margin-top:14px">
        <div class="card stat"><span>إجمالي الدخل</span><b class="num">${fmtCredits(s.revenueAll.credits)}</b></div>
        <div class="card stat"><span>رسائل اليوم</span><b class="num">${fmtNum(s.dmsToday)}</b></div>
        <div class="card stat"><span>عدد الإرسالات</span><b class="num">${fmtNum(s.broadcasts)}</b></div>
      </div>
      <h3 style="margin:2rem 0 .75rem">آخر المدفوعات</h3>
      <div class="card" style="padding:.25rem .5rem;overflow:auto"><table class="table"><thead><tr><th>العميل</th><th>الباقة</th><th>الكريدت</th><th>التاريخ</th></tr></thead><tbody>
      ${s.recentPayments.map((p) => `<tr><td>${esc(p.username)}${p.handle ? ` <span class="fine num">@${esc(p.handle)}</span>` : ''}</td><td>${esc(p.plan)}</td><td class="num">${fmtNum(p.credits)}</td><td>${fmtDate(p.created_at)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">لسا ما في</td></tr>'}
      </tbody></table></div>`;
  };

  // ---------- Demo data (used only in the static preview) ----------
  const av = (ch, c1, c2) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><text x="32" y="42" font-family="sans-serif" font-size="28" font-weight="700" fill="#fff" text-anchor="middle">${ch}</text></svg>`);
  const demo = (() => {
    const now = Date.now();
    const d = {
      plan: 'pro',
      bots: [{ id: 1, botUserId: '1187465512345678901', name: 'Gaming Hub', avatar: av('G', '#6d74ff', '#8b5cf6'), invite: '#', createdAt: now - 864e6 }],
      lists: [
        { id: 'a1', botId: 1, guildId: '1', guildName: 'Gaming Hub', guildIcon: null, title: 'إعلانات البطولات', subscribers: 1840, link: 'https://nidaa.app/s/a1', createdAt: now - 6e8 },
        { id: 'b2', botId: 1, guildId: '1', guildName: 'Gaming Hub', guildIcon: null, title: 'عروض المتجر', subscribers: 612, link: 'https://nidaa.app/s/b2', createdAt: now - 3e8 },
      ],
      broadcasts: [
        { id: 3, status: 'running', total: 1840, sent: 1107, failed: 23, list: 'إعلانات البطولات', guild: 'Gaming Hub', createdAt: now - 9e5, scheduledAt: now - 9e5, preview: 'هلا {user} 👋 بطولة الويكند انفتحت! جوائز بقيمة 500$…' },
        { id: 2, status: 'queued', total: 0, sent: 0, failed: 0, list: 'عروض المتجر', guild: 'Gaming Hub', createdAt: now - 3e6, scheduledAt: now + 864e5, preview: 'خصم 30% على كل الرتب لمدة 48 ساعة 🔥' },
        { id: 1, status: 'done', total: 590, sent: 571, failed: 19, list: 'عروض المتجر', guild: 'Gaming Hub', createdAt: now - 3e8, scheduledAt: now - 3e8, preview: 'رتبة VIP الجديدة صارت متاحة بالمتجر ✨' },
      ],
    };
    return d;
  })();

  async function demoApi(path, method, body) {
    await new Promise((r) => setTimeout(r, 180));
    const plans = {
      free: { id: 'free', name: 'تجربة مجانية', credits: 0, bots: 1, lists: 1, dailyLimit: 50, features: { embeds: false, buttons: false, schedule: false } },
      basic: { id: 'basic', name: 'أساسي', credits: 500000, bots: 1, lists: 3, dailyLimit: 2000, features: { embeds: true, buttons: true, schedule: false } },
      pro: { id: 'pro', name: 'احترافي', credits: 1000000, popular: true, bots: 3, lists: 10, dailyLimit: 10000, features: { embeds: true, buttons: true, schedule: true } },
      business: { id: 'business', name: 'أعمال', credits: 2000000, bots: 10, lists: 50, dailyLimit: 50000, features: { embeds: true, buttons: true, schedule: true } },
    };
    if (path === '/api/me') {
      return {
        user: { name: 'أحمد', avatar: av('أ', '#f97316', '#ec4899'), admin: true },
        plan: { ...plans[demo.plan], expiresAt: Date.now() + 22 * 864e5 },
        usage: { today: 1130, limit: plans[demo.plan].dailyLimit },
        counts: { bots: demo.bots.length, lists: demo.lists.length, subscribers: demo.lists.reduce((s, l) => s + l.subscribers, 0), sent30: 4210 },
      };
    }
    if (path === '/api/plans') return { plans, currency: 'CREDITS' };
    if (path === '/api/bots' && method === 'GET') return { bots: demo.bots };
    if (path === '/api/bots' && method === 'POST') {
      if (!/\./.test(body.token || '')) throw new Error('شكل التوكن مش صحيح. انسخه من Developer Portal → Bot → Reset Token.');
      const bot = { id: demo.bots.length + 1, botUserId: '1199' + Math.floor(Math.random() * 1e14), name: 'بوت جديد', avatar: av('B', '#0ea5e9', '#6366f1'), invite: '#' };
      demo.bots.unshift(bot);
      return { bot };
    }
    if (/\/guilds$/.test(path)) return { guilds: [{ id: '1', name: 'Gaming Hub' }, { id: '2', name: 'متجر الرتب' }] };
    if (/\/channels$/.test(path)) return { channels: [{ id: '10', name: 'الإعلانات' }, { id: '11', name: 'الترحيب' }, { id: '12', name: 'عام' }] };
    if (path === '/api/lists' && method === 'GET') return { lists: demo.lists };
    if (path === '/api/lists' && method === 'POST') {
      demo.lists.unshift({ id: 'n' + Date.now(), botId: Number(body.botId), guildName: 'Gaming Hub', title: body.title || 'قائمة', subscribers: 0, link: 'https://nidaa.app/s/new' });
      return {};
    }
    if (path === '/api/broadcasts' && method === 'GET') {
      const r = demo.broadcasts[0];
      if (r.status === 'running') { r.sent = Math.min(r.total - r.failed, r.sent + 3); if (r.sent + r.failed >= r.total) r.status = 'done'; }
      return { broadcasts: demo.broadcasts };
    }
    if (path === '/api/broadcasts' && method === 'POST') {
      const l = demo.lists.find((x) => x.id === body.listId);
      demo.broadcasts.unshift({ id: Date.now(), status: body.scheduledAt ? 'queued' : 'running', total: l.subscribers, sent: 0, failed: 0, list: l.title, guild: l.guildName, createdAt: Date.now(), scheduledAt: body.scheduledAt ? new Date(body.scheduledAt).getTime() : Date.now(), preview: body.content || body.embed?.title || '' });
      return {};
    }
    if (path === '/api/broadcasts/test') return {};
    if (/cancel$/.test(path)) { const b = demo.broadcasts.find((x) => String(x.id) === path.split('/')[3]); if (b) b.status = 'cancelled'; return {}; }
    if (path === '/api/payments') return { payments: [{ id: 2, plan: 'pro', credits: 1052632, created_at: Date.now() - 8 * 864e5 }, { id: 1, plan: 'basic', credits: 526316, created_at: Date.now() - 38 * 864e5 }] };
    if (path === '/api/checkout') {
      const p = plans[body.plan];
      demo.order = { id: 'demo', plan: body.plan, status: 'pending', amount: p.credits, gross: Math.ceil(p.credits / 0.95), expiresAt: Date.now() + 9e5, polls: 0,
        command: `#credit 123456789012345678 ${Math.ceil(p.credits / 0.95)}`, channelUrl: '#' };
      return { order: demo.order, minutes: 15 };
    }
    if (path.startsWith('/api/orders/')) { demo.order.polls++; if (demo.order.polls > 2) { demo.order.status = 'paid'; demo.plan = demo.order.plan; } return { order: demo.order }; }
    if (path === '/api/admin/stats') {
      return { users: 1284, paying: 173, byPlan: [{ plan: 'basic', n: 82 }, { plan: 'pro', n: 71 }, { plan: 'business', n: 20 }], prices: { basic: 500000, pro: 1000000, business: 2000000 },
        revenue30: { credits: 152400000 }, revenueAll: { credits: 618300000 }, dmsToday: 48210, broadcasts: 3921,
        recentPayments: [{ username: 'Sultan', handle: 'sultan.x', plan: 'pro', credits: 1052632, created_at: Date.now() - 36e5 }, { username: 'Layan', handle: 'layan', plan: 'business', credits: 2105264, created_at: Date.now() - 2e7 }, { username: 'Omar', handle: 'omar_07', plan: 'basic', credits: 526316, created_at: Date.now() - 9e7 }] };
    }
    if (method === 'DELETE') return {};
    throw new Error('غير متاح بوضع العرض');
  }

  // ---------- Boot ----------
  if (DEMO) {
    const r = document.createElement('div');
    r.className = 'demo-ribbon';
    r.textContent = 'وضع العرض — بيانات تجريبية';
    document.body.appendChild(r);
  }
  window.addEventListener('hashchange', router);
  refreshMe().then(router).catch((e) => {
    view.innerHTML = `<div class="card empty"><h2>ما قدرنا نحمّل حسابك</h2><p class="muted">${esc(e.message)}</p><a class="btn btn-primary" href="/auth/login?next=/dashboard">تسجيل الدخول</a></div>`;
  });
})();
