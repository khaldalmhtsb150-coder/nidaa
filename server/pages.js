// Public server-rendered pages: subscribe (/s/:id) and unsubscribe (/u/:token).
import { config } from './config.js';
import { one, run } from './db.js';
import { decrypt, verifySigned } from './crypto.js';
import { currentUser, csrfToken, checkCsrf } from './auth.js';
import { discord, DiscordError, guildIconUrl } from './discord.js';
import { html, esc, readBody, HttpError, rateLimit } from './http.js';

function layout(title, inner) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0b0b10"><title>${esc(title)} · ${esc(config.brand)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/style.css"></head>
<body class="center-page"><main class="glass-card subscribe-card">${inner}
<p class="fine">مدعوم من <a href="/">${esc(config.brand)}</a> · الاشتراك اختياري وتقدر تلغيه بأي وقت</p></main></body></html>`;
}

function guildHeader(list) {
  const icon = guildIconUrl(list.guild_id, list.guild_icon, 128);
  return `<div class="guild-head">${icon ? `<img src="${esc(icon)}" alt="" width="64" height="64">` : `<div class="guild-fallback">${esc(list.guild_name.slice(0, 1))}</div>`}
  <div><div class="eyebrow">${esc(list.guild_name)}</div><h1>${esc(list.title)}</h1></div></div>
  ${list.description ? `<p class="lead">${esc(list.description)}</p>` : ''}`;
}

const count = (listId) => one(`SELECT COUNT(*) AS n FROM subscribers WHERE list_id = ? AND status = 'active'`, listId).n;

function getList(id) {
  const list = one('SELECT * FROM lists WHERE id = ?', id);
  if (!list) throw new HttpError(404, 'رابط الاشتراك غير موجود أو انحذف.');
  return list;
}

export function registerPageRoutes(router) {
  router.get('/s/:id', (req, res, { params }) => {
    const list = getList(params.id);
    const user = currentUser(req);
    const sub = user && one('SELECT status FROM subscribers WHERE list_id = ? AND user_id = ?', list.id, user.discord_id);
    let action;
    if (!user) {
      action = `<a class="btn btn-primary btn-lg" href="/auth/login?next=${encodeURIComponent('/s/' + list.id)}">
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.4 18.4 0 0 0-5.5 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.7.1 18.2a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.9-9.7-3.6-13.8ZM8 15.4c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.6 8 10.6s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>
        سجّل دخول بديسكورد واشترك</a>`;
    } else if (sub?.status === 'active') {
      action = `<div class="state ok">✓ أنت مشترك يا ${esc(user.username)} — رح توصلك الإعلانات على الخاص.</div>
      <form method="post" action="/s/${esc(list.id)}/leave"><input type="hidden" name="csrf" value="${csrfToken(req)}">
      <button class="btn btn-ghost">إلغاء الاشتراك</button></form>`;
    } else {
      action = `<form method="post" action="/s/${esc(list.id)}"><input type="hidden" name="csrf" value="${csrfToken(req)}">
      <button class="btn btn-primary btn-lg">🔔 اشترك بالإشعارات</button></form>
      <p class="fine">داخل باسم ${esc(user.username)}. بضغطك على اشترك بتوافق إنه ${esc(list.guild_name)} يبعتلك رسائل على الخاص.</p>`;
    }
    html(res, 200, layout(list.title, `${guildHeader(list)}<div class="sub-count"><b>${count(list.id).toLocaleString('ar')}</b> مشترك</div>${action}`));
  });

  router.post('/s/:id', async (req, res, { params }) => {
    const list = getList(params.id);
    const user = currentUser(req);
    if (!user) throw new HttpError(401, 'سجّل دخولك أول.');
    rateLimit('sub:' + user.id, 20, 600_000);
    checkCsrf(req, (await readBody(req)).csrf);
    const bot = one('SELECT * FROM bots WHERE id = ?', list.bot_id);
    const token = decrypt(bot.token_enc);
    try {
      await discord('GET', `/guilds/${list.guild_id}/members/${user.discord_id}`, { token });
    } catch (e) {
      if (e instanceof DiscordError && (e.code === 10007 || e.code === 10013)) {
        return html(res, 403, layout(list.title, `${guildHeader(list)}<div class="state warn">لازم تكون عضو في سيرفر ${esc(list.guild_name)} عشان تشترك.</div>`));
      }
      throw e;
    }
    run(`INSERT INTO subscribers (list_id, user_id, status, subscribed_at) VALUES (?, ?, 'active', ?)
         ON CONFLICT(list_id, user_id) DO UPDATE SET status = 'active', subscribed_at = excluded.subscribed_at, unsubscribed_at = NULL`,
    list.id, user.discord_id, Date.now());
    if (list.role_id) discord('PUT', `/guilds/${list.guild_id}/members/${user.discord_id}/roles/${list.role_id}`, { token }).catch(() => {});
    html(res, 200, layout(list.title, `${guildHeader(list)}<div class="state ok big">🎉 تم! صرت مشترك وراح توصلك الإعلانات على الخاص.</div>
      <p class="fine">تأكد إن خيار "Allow direct messages from server members" مفعّل عندك بإعدادات الخصوصية للسيرفر.</p>`));
  });

  const unsubscribe = (list, userId) => {
    run(`UPDATE subscribers SET status = 'unsubscribed', unsubscribed_at = ? WHERE list_id = ? AND user_id = ?`, Date.now(), list.id, userId);
    const bot = one('SELECT * FROM bots WHERE id = ?', list.bot_id);
    if (bot && list.role_id) {
      discord('DELETE', `/guilds/${list.guild_id}/members/${userId}/roles/${list.role_id}`, { token: decrypt(bot.token_enc) }).catch(() => {});
    }
  };

  router.post('/s/:id/leave', async (req, res, { params }) => {
    const list = getList(params.id);
    const user = currentUser(req);
    if (!user) throw new HttpError(401, 'سجّل دخولك أول.');
    checkCsrf(req, (await readBody(req)).csrf);
    unsubscribe(list, user.discord_id);
    html(res, 200, layout(list.title, `${guildHeader(list)}<div class="state">تم إلغاء اشتراكك. ما رح توصلك رسائل من هالقائمة.</div>`));
  });

  // One-click unsubscribe link included in every DM (signed, no login needed).
  const parseToken = (t) => {
    const [listId, userId, sig] = String(t).split('.');
    if (!listId || !/^\d{15,22}$/.test(userId || '') || !verifySigned(`unsub:${listId}.${userId}`, sig)) throw new HttpError(400, 'رابط إلغاء الاشتراك غير صالح.');
    return { list: getList(listId), userId };
  };

  router.get('/u/:token', (req, res, { params }) => {
    const { list } = parseToken(params.token);
    html(res, 200, layout('إلغاء الاشتراك', `${guildHeader(list)}
      <p class="lead">بدك توقف رسائل "${esc(list.title)}" على الخاص؟</p>
      <form method="post"><button class="btn btn-primary btn-lg">نعم، ألغِ اشتراكي</button></form>`));
  });

  router.post('/u/:token', (req, res, { params }) => {
    const { list, userId } = parseToken(params.token);
    unsubscribe(list, userId);
    html(res, 200, layout('إلغاء الاشتراك', `${guildHeader(list)}<div class="state ok">✓ تم إلغاء اشتراكك. ما رح توصلك رسائل من هالقائمة.</div>
      <a class="btn btn-ghost" href="/s/${esc(list.id)}">غيّرت رأيك؟ اشترك مرة ثانية</a>`));
  });
}

export function errorPage(status, message) {
  return layout('خطأ', `<div class="eyebrow">خطأ ${status}</div><h1>${esc(message)}</h1><a class="btn btn-ghost" href="/">الرئيسية</a>`);
}
