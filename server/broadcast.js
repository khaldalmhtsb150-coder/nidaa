// Broadcast engine: builds messages and sends DMs to opted-in subscribers,
// one bot at a time, with pacing, retries and resume-after-restart.
import { config } from './config.js';
import { one, all, run, tx } from './db.js';
import { decrypt, sign } from './crypto.js';
import { discord, DiscordError, explainDiscordError } from './discord.js';
import { HttpError } from './http.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HTTPS = /^https:\/\/[^\s]+$/i;

export const unsubscribeUrl = (listId, userId) =>
  `${config.baseUrl}/u/${listId}.${userId}.${sign(`unsub:${listId}.${userId}`)}`;

// Validate and normalise a payload coming from the dashboard.
export function cleanPayload(input, plan) {
  const p = {
    content: String(input?.content || '').trim().slice(0, 1800),
    embed: null,
    button: null,
  };
  if (input?.embed && plan.features.embeds) {
    const e = input.embed;
    const embed = {
      title: String(e.title || '').trim().slice(0, 256),
      description: String(e.description || '').trim().slice(0, 4000),
      color: /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : '#5865F2',
      image: HTTPS.test(e.image || '') ? e.image : '',
      url: HTTPS.test(e.url || '') ? e.url : '',
    };
    if (embed.title || embed.description || embed.image) p.embed = embed;
  }
  if (input?.button && plan.features.buttons) {
    const label = String(input.button.label || '').trim().slice(0, 60);
    const url = String(input.button.url || '').trim();
    if (label && HTTPS.test(url)) p.button = { label, url };
  }
  if (!p.content && !p.embed) throw new HttpError(400, 'اكتب نص الرسالة أو عبّي الإمبد.');
  return p;
}

export function buildMessage(p, { userId, list }) {
  const fill = (s) => (s || '').replaceAll('{user}', `<@${userId}>`).replaceAll('{server}', list.guild_name);
  const msg = { allowed_mentions: { parse: [] }, embeds: [], components: [] };
  if (p.content) msg.content = fill(p.content);
  if (p.embed) {
    const e = {
      color: parseInt(p.embed.color.slice(1), 16),
      footer: { text: `${list.guild_name} • ${list.title}` },
    };
    if (p.embed.title) e.title = fill(p.embed.title);
    if (p.embed.description) e.description = fill(p.embed.description);
    if (p.embed.url) e.url = p.embed.url;
    if (p.embed.image) e.image = { url: p.embed.image };
    msg.embeds.push(e);
  }
  const buttons = [];
  if (p.button) buttons.push({ type: 2, style: 5, label: p.button.label, url: p.button.url });
  buttons.push({ type: 2, style: 5, label: 'إلغاء الاشتراك', url: unsubscribeUrl(list.id, userId) });
  msg.components.push({ type: 1, components: buttons });
  return msg;
}

export async function sendDM(token, userId, message) {
  const ch = await discord('POST', '/users/@me/channels', { token, body: { recipient_id: userId } });
  return discord('POST', `/channels/${ch.id}/messages`, { token, body: message });
}

// ---- Worker ----------------------------------------------------------------
const activeBroadcasts = new Set();
const activeBots = new Set();

function prepare(b) {
  tx(() => {
    const subs = all(`SELECT user_id FROM subscribers WHERE list_id = ? AND status = 'active'`, b.list_id);
    const ins = 'INSERT OR IGNORE INTO recipients (broadcast_id, user_id) VALUES (?, ?)';
    for (const s of subs) run(ins, b.id, s.user_id);
    run(`UPDATE broadcasts SET status = 'running', total = ?, started_at = ? WHERE id = ?`, subs.length, Date.now(), b.id);
  });
}

function finish(id, status, error = null) {
  run('UPDATE broadcasts SET status = ?, error = ?, finished_at = ? WHERE id = ?', status, error, Date.now(), id);
}

async function runBroadcast(id) {
  let b = one('SELECT * FROM broadcasts WHERE id = ?', id);
  const bot = one('SELECT * FROM bots WHERE id = ?', b.bot_id);
  const list = one('SELECT * FROM lists WHERE id = ?', b.list_id);
  if (!bot || !list) return finish(id, 'failed', 'البوت أو القائمة انحذفت.');
  if (b.status === 'queued') { prepare(b); b = one('SELECT * FROM broadcasts WHERE id = ?', id); }

  const token = decrypt(bot.token_enc);
  const payload = JSON.parse(b.payload);
  let netFailures = 0;

  while (true) {
    const state = one('SELECT status FROM broadcasts WHERE id = ?', id)?.status;
    if (state !== 'running') return; // cancelled or deleted
    const r = one(`SELECT user_id FROM recipients WHERE broadcast_id = ? AND status = 'pending' LIMIT 1`, id);
    if (!r) return finish(id, 'done');

    try {
      await sendDM(token, r.user_id, buildMessage(payload, { userId: r.user_id, list }));
      run(`UPDATE recipients SET status = 'sent' WHERE broadcast_id = ? AND user_id = ?`, id, r.user_id);
      run('UPDATE broadcasts SET sent = sent + 1 WHERE id = ?', id);
      netFailures = 0;
    } catch (e) {
      if (e instanceof DiscordError && e.status === 401) return finish(id, 'failed', 'توكن البوت غير صالح — حدّثه من صفحة البوتات.');
      if (e instanceof DiscordError && e.code === 40003) { await sleep(60_000); continue; } // opening DMs too fast
      if (!(e instanceof DiscordError)) { // network hiccup → retry same user a few times, then pause
        if (++netFailures >= 5) return finish(id, 'failed', 'ما قدرنا نتصل بديسكورد. جرّب الإرسال مرة ثانية بعد شوي.');
        await sleep(5_000);
        continue;
      }
      netFailures = 0;
      run(`UPDATE recipients SET status = 'failed', error = ? WHERE broadcast_id = ? AND user_id = ?`,
        explainDiscordError(e), id, r.user_id);
      run('UPDATE broadcasts SET failed = failed + 1 WHERE id = ?', id);
    }
    await sleep(config.sendDelayMs + Math.random() * 500);
  }
}

function tick() {
  const rows = all(`SELECT id, bot_id FROM broadcasts
                    WHERE status = 'running' OR (status = 'queued' AND scheduled_at <= ?)
                    ORDER BY (status = 'running') DESC, scheduled_at ASC`, Date.now());
  for (const r of rows) {
    if (activeBroadcasts.has(r.id) || activeBots.has(r.bot_id)) continue;
    activeBroadcasts.add(r.id);
    activeBots.add(r.bot_id);
    runBroadcast(r.id)
      .catch((e) => { console.error('broadcast', r.id, e); finish(r.id, 'failed', 'خطأ داخلي أثناء الإرسال.'); })
      .finally(() => { activeBroadcasts.delete(r.id); activeBots.delete(r.bot_id); });
  }
}

export function startWorker() {
  setInterval(tick, 2000).unref?.();
  tick();
}
