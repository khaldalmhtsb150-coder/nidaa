// JSON API for the dashboard.
import { config } from './config.js';
import { one, all, run, usageToday, addUsage } from './db.js';
import { encrypt, decrypt, randomId } from './crypto.js';
import { PLANS, PAID_PLANS, effectivePlan } from './plans.js';
import { requireUser, isAdmin } from './auth.js';
import { discord, DiscordError, explainDiscordError, avatarUrl, guildIconUrl, inviteUrl } from './discord.js';
import { cleanPayload, buildMessage, sendDM } from './broadcast.js';
import { createOrder, publicOrder, paymentsEnabled, activatePlan, ORDER_MINUTES } from './payments/index.js';
import { json, readBody, HttpError, rateLimit } from './http.js';

const SNOWFLAKE = /^\d{15,22}$/;

function userBot(user, botId) {
  const bot = one('SELECT * FROM bots WHERE id = ? AND user_id = ?', Number(botId), user.id);
  if (!bot) throw new HttpError(404, 'البوت مش موجود.');
  return bot;
}

async function asDiscord(fn) {
  try { return await fn(); }
  catch (e) { if (e instanceof DiscordError) throw new HttpError(400, explainDiscordError(e)); throw e; }
}

const publicBot = (b) => ({
  id: b.id, botUserId: b.bot_user_id, name: b.name,
  avatar: avatarUrl(b.bot_user_id, b.avatar), invite: inviteUrl(b.bot_user_id), createdAt: b.created_at,
});

const publicList = (l) => ({
  id: l.id, botId: l.bot_id, guildId: l.guild_id, guildName: l.guild_name,
  guildIcon: guildIconUrl(l.guild_id, l.guild_icon), title: l.title, description: l.description,
  hasRole: !!l.role_id, subscribers: l.subscribers ?? 0,
  link: `${config.baseUrl}/s/${l.id}`, createdAt: l.created_at,
});

function meResponse(user) {
  const plan = effectivePlan(user);
  const counts = one(`SELECT
      (SELECT COUNT(*) FROM bots WHERE user_id = ?) AS bots,
      (SELECT COUNT(*) FROM lists WHERE user_id = ?) AS lists,
      (SELECT COUNT(*) FROM subscribers s JOIN lists l ON l.id = s.list_id WHERE l.user_id = ? AND s.status = 'active') AS subscribers,
      (SELECT COALESCE(SUM(sent), 0) FROM broadcasts WHERE user_id = ? AND created_at > ?) AS sent30`,
  user.id, user.id, user.id, user.id, Date.now() - 30 * 864e5);
  return {
    user: { id: user.id, discordId: user.discord_id, name: user.username, avatar: avatarUrl(user.discord_id, user.avatar), admin: isAdmin(user) },
    plan: { ...plan, expiresAt: plan.id === 'free' ? null : user.plan_expires_at },
    usage: { today: usageToday(user.id), limit: plan.dailyLimit },
    counts,
    payments: paymentsEnabled(),
    devPayments: config.devLogin,
  };
}

export function registerApiRoutes(router) {
  router.get('/api/plans', (req, res) => json(res, 200, { plans: PLANS, currency: 'CREDITS' }));

  router.get('/api/me', (req, res) => json(res, 200, meResponse(requireUser(req))));

  // ---- Bots ----
  router.get('/api/bots', (req, res) => {
    const u = requireUser(req);
    json(res, 200, { bots: all('SELECT * FROM bots WHERE user_id = ? ORDER BY id DESC', u.id).map(publicBot) });
  });

  router.post('/api/bots', async (req, res) => {
    const u = requireUser(req);
    rateLimit('addbot:' + u.id, 10, 600_000);
    const { token } = await readBody(req);
    const t = String(token || '').trim().replace(/^Bot\s+/i, '');
    if (!/^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(t)) throw new HttpError(400, 'شكل التوكن مش صحيح. انسخه من Developer Portal → Bot → Reset Token.');
    const plan = effectivePlan(u);
    const count = one('SELECT COUNT(*) AS n FROM bots WHERE user_id = ?', u.id).n;
    let me;
    try { me = await discord('GET', '/users/@me', { token: t }); }
    catch { throw new HttpError(400, 'التوكن غير صالح — تأكد إنك نسخته كامل.'); }
    if (!me.bot) throw new HttpError(400, 'هاد مش توكن بوت.');
    const existing = one('SELECT id FROM bots WHERE user_id = ? AND bot_user_id = ?', u.id, me.id);
    if (existing) {
      run('UPDATE bots SET token_enc = ?, name = ?, avatar = ? WHERE id = ?', encrypt(t), me.username, me.avatar, existing.id);
    } else {
      if (count >= plan.bots) throw new HttpError(402, `باقتك بتسمح بـ ${plan.bots} بوت. رقّي باقتك لتضيف أكثر.`);
      run('INSERT INTO bots (user_id, bot_user_id, name, avatar, token_enc, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        u.id, me.id, me.username, me.avatar, encrypt(t), Date.now());
    }
    json(res, 200, { bot: publicBot(one('SELECT * FROM bots WHERE user_id = ? AND bot_user_id = ?', u.id, me.id)), updated: !!existing });
  });

  router.delete('/api/bots/:id', (req, res, { params }) => {
    const u = requireUser(req);
    const bot = userBot(u, params.id);
    run('DELETE FROM bots WHERE id = ?', bot.id);
    json(res, 200, { ok: true });
  });

  router.get('/api/bots/:id/guilds', async (req, res, { params }) => {
    const u = requireUser(req);
    const bot = userBot(u, params.id);
    const guilds = await asDiscord(() => discord('GET', '/users/@me/guilds', { token: decrypt(bot.token_enc) }));
    json(res, 200, { guilds: guilds.map((g) => ({ id: g.id, name: g.name, icon: guildIconUrl(g.id, g.icon) })) });
  });

  router.get('/api/bots/:id/guilds/:gid/channels', async (req, res, { params }) => {
    const u = requireUser(req);
    const bot = userBot(u, params.id);
    if (!SNOWFLAKE.test(params.gid)) throw new HttpError(400, 'سيرفر غير صالح');
    const channels = await asDiscord(() => discord('GET', `/guilds/${params.gid}/channels`, { token: decrypt(bot.token_enc) }));
    json(res, 200, {
      channels: channels.filter((c) => c.type === 0 || c.type === 5)
        .sort((a, b) => a.position - b.position).map((c) => ({ id: c.id, name: c.name })),
    });
  });

  // ---- Subscription lists (opt-in audiences) ----
  router.get('/api/lists', (req, res) => {
    const u = requireUser(req);
    const rows = all(`SELECT l.*, (SELECT COUNT(*) FROM subscribers s WHERE s.list_id = l.id AND s.status = 'active') AS subscribers
                      FROM lists l WHERE l.user_id = ? ORDER BY l.created_at DESC`, u.id);
    json(res, 200, { lists: rows.map(publicList) });
  });

  router.post('/api/lists', async (req, res) => {
    const u = requireUser(req);
    rateLimit('addlist:' + u.id, 20, 600_000);
    const body = await readBody(req);
    const plan = effectivePlan(u);
    if (one('SELECT COUNT(*) AS n FROM lists WHERE user_id = ?', u.id).n >= plan.lists) {
      throw new HttpError(402, `باقتك بتسمح بـ ${plan.lists} قائمة. رقّي باقتك لتضيف أكثر.`);
    }
    const bot = userBot(u, body.botId);
    const token = decrypt(bot.token_enc);
    const title = String(body.title || '').trim().slice(0, 80);
    const description = String(body.description || '').trim().slice(0, 600);
    if (!title) throw new HttpError(400, 'اكتب اسم للقائمة.');
    if (!SNOWFLAKE.test(body.guildId || '') || !SNOWFLAKE.test(body.channelId || '')) throw new HttpError(400, 'اختار السيرفر والروم.');

    const guild = await asDiscord(() => discord('GET', `/guilds/${body.guildId}`, { token }));
    const id = randomId(9);
    let roleId = null;
    let warning = null;
    if (body.createRole) {
      try {
        const role = await discord('POST', `/guilds/${guild.id}/roles`, { token, body: { name: `🔔 ${title}`.slice(0, 100), mentionable: false } });
        roleId = role.id;
      } catch (e) { warning = 'ما قدرنا ننشئ رتبة المشتركين: ' + explainDiscordError(e); }
    }
    const panel = await asDiscord(() => discord('POST', `/channels/${body.channelId}/messages`, {
      token,
      body: {
        embeds: [{
          title: `🔔 ${title}`,
          description: description || 'اشترك عشان توصلك إعلانات السيرفر على الخاص.\nتقدر تلغي اشتراكك بأي وقت بضغطة زر.',
          color: 0x5865f2,
          footer: { text: `${guild.name} • اشتراك اختياري` },
        }],
        components: [{ type: 1, components: [{ type: 2, style: 5, label: 'اشترك بالإشعارات', emoji: { name: '🔔' }, url: `${config.baseUrl}/s/${id}` }] }],
      },
    }));
    run(`INSERT INTO lists (id, user_id, bot_id, guild_id, guild_name, guild_icon, channel_id, message_id, role_id, title, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, u.id, bot.id, guild.id, guild.name, guild.icon || null, body.channelId, panel.id, roleId, title, description, Date.now());
    json(res, 200, { list: publicList({ ...one('SELECT * FROM lists WHERE id = ?', id), subscribers: 0 }), warning });
  });

  router.delete('/api/lists/:id', async (req, res, { params }) => {
    const u = requireUser(req);
    const list = one('SELECT * FROM lists WHERE id = ? AND user_id = ?', params.id, u.id);
    if (!list) throw new HttpError(404, 'القائمة مش موجودة.');
    const bot = one('SELECT * FROM bots WHERE id = ?', list.bot_id);
    if (bot && list.message_id) {
      discord('DELETE', `/channels/${list.channel_id}/messages/${list.message_id}`, { token: decrypt(bot.token_enc) }).catch(() => {});
    }
    run('DELETE FROM lists WHERE id = ?', list.id);
    json(res, 200, { ok: true });
  });

  // ---- Broadcasts ----
  router.get('/api/broadcasts', (req, res) => {
    const u = requireUser(req);
    const rows = all(`SELECT b.id, b.status, b.total, b.sent, b.failed, b.error, b.scheduled_at, b.started_at, b.finished_at,
                             b.created_at, b.payload, l.title AS list_title, l.guild_name, bo.name AS bot_name
                      FROM broadcasts b LEFT JOIN lists l ON l.id = b.list_id LEFT JOIN bots bo ON bo.id = b.bot_id
                      WHERE b.user_id = ? ORDER BY b.id DESC LIMIT 100`, u.id);
    json(res, 200, {
      broadcasts: rows.map((r) => {
        const p = JSON.parse(r.payload);
        return {
          id: r.id, status: r.status, total: r.total, sent: r.sent, failed: r.failed, error: r.error,
          scheduledAt: r.scheduled_at, startedAt: r.started_at, finishedAt: r.finished_at, createdAt: r.created_at,
          list: r.list_title, guild: r.guild_name, bot: r.bot_name,
          preview: (p.content || p.embed?.title || p.embed?.description || '').slice(0, 120),
        };
      }),
    });
  });

  router.post('/api/broadcasts', async (req, res) => {
    const u = requireUser(req);
    rateLimit('bc:' + u.id, 30, 3600_000);
    const body = await readBody(req);
    const plan = effectivePlan(u);
    const list = one('SELECT * FROM lists WHERE id = ? AND user_id = ?', String(body.listId || ''), u.id);
    if (!list) throw new HttpError(400, 'اختار قائمة المشتركين.');
    const payload = cleanPayload(body, plan);
    let scheduledAt = Date.now();
    if (body.scheduledAt) {
      if (!plan.features.schedule) throw new HttpError(402, 'الجدولة متاحة بباقة احترافي وأعمال.');
      const t = new Date(body.scheduledAt).getTime();
      if (!Number.isFinite(t) || t < Date.now() - 60_000 || t > Date.now() + 60 * 864e5) throw new HttpError(400, 'وقت الجدولة غير صالح.');
      scheduledAt = t;
    }
    const audience = one(`SELECT COUNT(*) AS n FROM subscribers WHERE list_id = ? AND status = 'active'`, list.id).n;
    if (!audience) throw new HttpError(400, 'القائمة ما فيها مشتركين لسا. شارك رابط الاشتراك أول.');
    const used = usageToday(u.id);
    if (used + audience > plan.dailyLimit) {
      throw new HttpError(402, `هالإرسال بيوصل لـ ${audience} مشترك، وباقي من حدّك اليومي ${Math.max(0, plan.dailyLimit - used)}. رقّي باقتك أو استنى لبكرا.`);
    }
    addUsage(u.id, audience);
    const r = run(`INSERT INTO broadcasts (user_id, bot_id, list_id, payload, status, scheduled_at, created_at)
                   VALUES (?, ?, ?, ?, 'queued', ?, ?)`, u.id, list.bot_id, list.id, JSON.stringify(payload), scheduledAt, Date.now());
    json(res, 200, { id: Number(r.lastInsertRowid), audience });
  });

  router.post('/api/broadcasts/test', async (req, res) => {
    const u = requireUser(req);
    rateLimit('test:' + u.id, 10, 600_000);
    const body = await readBody(req);
    const list = one('SELECT * FROM lists WHERE id = ? AND user_id = ?', String(body.listId || ''), u.id);
    if (!list) throw new HttpError(400, 'اختار قائمة أول.');
    const bot = one('SELECT * FROM bots WHERE id = ?', list.bot_id);
    const payload = cleanPayload(body, effectivePlan(u));
    await asDiscord(() => sendDM(decrypt(bot.token_enc), u.discord_id, buildMessage(payload, { userId: u.discord_id, list })));
    json(res, 200, { ok: true });
  });

  router.post('/api/broadcasts/:id/cancel', (req, res, { params }) => {
    const u = requireUser(req);
    const b = one('SELECT * FROM broadcasts WHERE id = ? AND user_id = ?', Number(params.id), u.id);
    if (!b) throw new HttpError(404, 'الإرسال مش موجود.');
    if (!['queued', 'running'].includes(b.status)) throw new HttpError(400, 'الإرسال خلص أصلاً.');
    run(`UPDATE broadcasts SET status = 'cancelled', finished_at = ? WHERE id = ?`, Date.now(), b.id);
    // Give back unused quota.
    const pending = b.status === 'queued' ? null : one(`SELECT COUNT(*) AS n FROM recipients WHERE broadcast_id = ? AND status = 'pending'`, b.id).n;
    const refund = b.status === 'queued' ? one(`SELECT COUNT(*) AS n FROM subscribers WHERE list_id = ? AND status = 'active'`, b.list_id).n : pending;
    if (refund) addUsage(u.id, -refund);
    json(res, 200, { ok: true });
  });

  // ---- Billing ----
  router.get('/api/payments', (req, res) => {
    const u = requireUser(req);
    json(res, 200, { payments: all('SELECT id, provider, plan, amount_cents AS credits, created_at FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 50', u.id) });
  });

  // Creates a 15-minute order; the payer transfers ProBot credits and the payment bot confirms it.
  router.post('/api/checkout', async (req, res) => {
    const u = requireUser(req);
    rateLimit('checkout:' + u.id, 15, 600_000);
    const { plan } = await readBody(req);
    if (!PAID_PLANS.includes(plan)) throw new HttpError(400, 'باقة غير معروفة.');
    if (!paymentsEnabled() && !config.devLogin) throw new HttpError(503, 'الدفع مش مفعّل لسا، تواصل مع الدعم.');
    json(res, 200, { order: createOrder(u, plan), minutes: ORDER_MINUTES });
  });

  router.get('/api/orders/:id', (req, res, { params }) => {
    const u = requireUser(req);
    const o = one('SELECT * FROM orders WHERE id = ? AND user_id = ?', params.id, u.id);
    if (!o) throw new HttpError(404, 'الطلب مش موجود.');
    json(res, 200, { order: publicOrder(o) });
  });

  // Local development only: pretend ProBot confirmed the transfer.
  if (config.devLogin) {
    router.post('/api/orders/:id/simulate', (req, res, { params }) => {
      const u = requireUser(req);
      const o = one(`SELECT * FROM orders WHERE id = ? AND user_id = ? AND status = 'pending'`, params.id, u.id);
      if (!o) throw new HttpError(404, 'الطلب مش موجود.');
      activatePlan({ userId: u.id, planId: o.plan, provider: 'dev', ref: 'dev_' + o.id, amount: o.gross });
      run(`UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ?`, Date.now(), o.id);
      json(res, 200, { ok: true });
    });
  }

  // ---- Admin ----
  router.get('/api/admin/stats', (req, res) => {
    const u = requireUser(req);
    if (!isAdmin(u)) throw new HttpError(403, 'ممنوع.');
    const now = Date.now();
    json(res, 200, {
      users: one('SELECT COUNT(*) AS n FROM users').n,
      paying: one(`SELECT COUNT(*) AS n FROM users WHERE plan != 'free' AND plan_expires_at > ?`, now).n,
      byPlan: all(`SELECT plan, COUNT(*) AS n FROM users WHERE plan != 'free' AND plan_expires_at > ? GROUP BY plan`, now),
      revenue30: one(`SELECT COALESCE(SUM(amount_cents), 0) AS credits, COUNT(*) AS n FROM payments WHERE created_at > ?`, now - 30 * 864e5),
      revenueAll: one('SELECT COALESCE(SUM(amount_cents), 0) AS credits, COUNT(*) AS n FROM payments'),
      prices: { basic: PLANS.basic.credits, pro: PLANS.pro.credits, business: PLANS.business.credits },
      dmsToday: one(`SELECT COALESCE(SUM(count), 0) AS n FROM usage WHERE day = ?`, new Date().toISOString().slice(0, 10)).n,
      broadcasts: one('SELECT COUNT(*) AS n FROM broadcasts').n,
      recentPayments: all(`SELECT p.plan, p.amount_cents AS credits, p.provider, p.created_at, u.username, u.handle FROM payments p
                           JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT 20`),
    });
  });
}
