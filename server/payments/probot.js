// Watches the payment channel through the Discord Gateway and confirms ProBot credit transfers.
// ProBot posts something like:  **:moneybag: | ahmad, has transferred `$950000` to <@123456789>**
// Only messages written by ProBot itself (PROBOT_ID) in PAYMENT_CHANNEL_ID are trusted.
import { config } from '../config.js';
import { all, run } from '../db.js';
import { discord } from '../discord.js';
import { PLANS } from '../plans.js';
import { fulfilOrder, paymentsEnabled } from './index.js';

const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
// GUILDS | GUILD_MESSAGES | MESSAGE_CONTENT (privileged: enable it in the Developer Portal)
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15);
const seen = new Set();

const norm = (s) => String(s || '').toLowerCase().replace(/[\\*`~\s]/g, '').replace(/^@/, '');

/** Parses a ProBot transfer message. Works with the English and Arabic wording. */
export function parseTransfer(content) {
  const text = String(content || '');
  const amount = text.match(/`\$?\s*([\d,]+)\s*`/);
  const to = text.match(/<@!?(\d{15,22})>/);
  const name = text.match(/\|\s*([^,،|]+?)\s*[,،]/);
  if (!amount || !to || !name) return null;
  return { name: name[1].replace(/[\\*`]/g, '').trim(), amount: Number(amount[1].replace(/,/g, '')), to: to[1] };
}

/** Finds the pending order that matches a parsed transfer and activates it. Exported for tests. */
export function handleTransfer(t, messageId) {
  if (!t || t.to !== config.probot.receiverId || seen.has(messageId)) return null;
  const candidates = all(`SELECT o.*, u.handle, u.username, u.discord_id FROM orders o JOIN users u ON u.id = o.user_id
                          WHERE o.status = 'pending' AND o.expires_at > ? ORDER BY o.created_at DESC`, Date.now());
  // The payer sends `gross` (price + ProBot's 5% tax). ProBot's message shows either the sent or the received
  // amount, and both are >= the plan price (small rounding tolerance).
  const match = candidates.find((o) => (norm(o.handle) === norm(t.name) || norm(o.username) === norm(t.name))
    && t.amount >= o.amount - 2);
  if (!match) return null;
  seen.add(messageId);
  return fulfilOrder(match, messageId, t.amount) ? match : null;
}

async function onMessage(m) {
  const p = config.probot;
  if (m.channel_id !== p.channelId || m.author?.id !== p.probotId || !m.content) return;
  const order = handleTransfer(parseTransfer(m.content), m.id);
  if (!order) return;
  console.log(`💰 دفعة كريدت: ${order.username} → باقة ${order.plan}`);
  discord('POST', `/channels/${p.channelId}/messages`, {
    token: p.botToken,
    body: {
      content: `✅ <@${order.discord_id}> تم تفعيل باقة **${PLANS[order.plan].name}** لمدة 30 يوم. شكراً إلك!`,
      allowed_mentions: { users: [order.discord_id] },
      message_reference: { message_id: m.id, fail_if_not_exists: false },
    },
  }).catch(() => {});
}

export function startPaymentListener() {
  if (!paymentsEnabled()) return;
  const token = config.probot.botToken;
  let ws; let heartbeat; let seq = null; let sessionId = null; let resumeUrl = null; let acked = true;

  const send = (op, d) => ws?.readyState === 1 && ws.send(JSON.stringify({ op, d }));

  function connect() {
    const resume = !!sessionId;
    ws = new WebSocket(resume && resumeUrl ? `${resumeUrl}/?v=10&encoding=json` : GATEWAY);
    ws.onmessage = (ev) => {
      const pkt = JSON.parse(ev.data);
      if (pkt.s) seq = pkt.s;
      switch (pkt.op) {
        case 10: // HELLO
          clearInterval(heartbeat);
          acked = true;
          heartbeat = setInterval(() => {
            if (!acked) return ws.close(4000); // zombie connection → reconnect
            acked = false;
            send(1, seq);
          }, pkt.d.heartbeat_interval);
          if (resume) send(6, { token, session_id: sessionId, seq });
          else send(2, { token, intents: INTENTS, properties: { os: 'linux', browser: 'nidaa', device: 'nidaa' } });
          break;
        case 11: acked = true; break;
        case 1: send(1, seq); break;
        case 7: ws.close(4000); break; // RECONNECT
        case 9: sessionId = null; setTimeout(() => ws.close(4000), 1500); break; // INVALID_SESSION
        case 0:
          if (pkt.t === 'READY') {
            sessionId = pkt.d.session_id;
            resumeUrl = pkt.d.resume_gateway_url;
            console.log(`💳 بوت الدفع متصل: ${pkt.d.user.username}`);
          } else if (pkt.t === 'MESSAGE_CREATE' || pkt.t === 'MESSAGE_UPDATE') {
            onMessage(pkt.d).catch((e) => console.error('payment', e));
          }
          break;
        default:
      }
    };
    ws.onclose = (ev) => {
      clearInterval(heartbeat);
      if ([4004, 4010, 4011, 4012, 4013, 4014].includes(ev.code)) {
        console.error(`❌ بوت الدفع انفصل نهائياً (${ev.code}). ${ev.code === 4014 ? 'فعّل MESSAGE CONTENT INTENT من Developer Portal.' : 'تأكد من PAYMENT_BOT_TOKEN.'}`);
        return;
      }
      setTimeout(connect, 3000 + Math.random() * 2000);
    };
    ws.onerror = () => {};
  }
  connect();
}

// Expire old pending orders.
setInterval(() => run(`UPDATE orders SET status = 'expired' WHERE status = 'pending' AND expires_at < ?`, Date.now()), 60_000).unref();
