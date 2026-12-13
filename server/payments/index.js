// Orders + plan activation (idempotent). Payment = ProBot credits.
import { config } from '../config.js';
import { one, run, tx } from '../db.js';
import { PLANS, PLAN_DAYS } from '../plans.js';
import { randomId } from '../crypto.js';

export const ORDER_MINUTES = 15;

// ProBot takes 5% from every transfer, so the payer must send a bit more for us to receive `amount`.
export const withTax = (amount) => Math.ceil(amount / 0.95);

export const paymentsEnabled = () => {
  const p = config.probot;
  return !!(p.botToken && p.guildId && p.channelId && p.receiverId);
};

export function createOrder(user, planId) {
  const plan = PLANS[planId];
  const id = randomId(8);
  const now = Date.now();
  run(`UPDATE orders SET status = 'expired' WHERE user_id = ? AND status = 'pending'`, user.id);
  run(`INSERT INTO orders (id, user_id, plan, amount, gross, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id, user.id, planId, plan.credits, withTax(plan.credits), now, now + ORDER_MINUTES * 60_000);
  return publicOrder(one('SELECT * FROM orders WHERE id = ?', id));
}

export function publicOrder(o) {
  const p = config.probot;
  const status = o.status === 'pending' && o.expires_at < Date.now() ? 'expired' : o.status;
  return {
    id: o.id, plan: o.plan, status, amount: o.amount, gross: o.gross, expiresAt: o.expires_at,
    command: `${p.prefix}credit ${p.receiverId} ${o.gross}`,
    channelUrl: `https://discord.com/channels/${p.guildId}/${p.channelId}`,
  };
}

/** Records a payment and extends the user's plan by 30 days. Returns false if already processed. */
export function activatePlan({ userId, planId, provider, ref, amount }) {
  if (!PLANS[planId] || planId === 'free') throw new Error('plan غير صالح');
  return tx(() => {
    if (one('SELECT id FROM payments WHERE provider = ? AND provider_ref = ?', provider, String(ref))) return false;
    const user = one('SELECT * FROM users WHERE id = ?', userId);
    if (!user) throw new Error('user not found');
    run(`INSERT INTO payments (user_id, provider, provider_ref, plan, amount_cents, currency, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'CREDITS', 'paid', ?)`, userId, provider, String(ref), planId, amount, Date.now());
    const now = Date.now();
    const base = user.plan === planId && user.plan_expires_at > now ? user.plan_expires_at : now;
    run('UPDATE users SET plan = ?, plan_expires_at = ? WHERE id = ?', planId, base + PLAN_DAYS * 864e5, userId);
    return true;
  });
}

/** Marks an order paid and activates its plan. */
export function fulfilOrder(order, messageId, received) {
  return tx(() => {
    const fresh = one(`SELECT * FROM orders WHERE id = ? AND status = 'pending'`, order.id);
    if (!fresh) return false;
    const ok = activatePlan({ userId: fresh.user_id, planId: fresh.plan, provider: 'probot', ref: messageId, amount: received });
    if (ok) run(`UPDATE orders SET status = 'paid', message_id = ?, paid_at = ? WHERE id = ?`, messageId, Date.now(), fresh.id);
    return ok;
  });
}
