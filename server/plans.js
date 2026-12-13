// Plans and limits. Prices are ProBot credits per 30 days (set in .env).
import { config } from './config.js';

export const PLANS = {
  free: {
    id: 'free', name: 'تجربة مجانية', credits: 0,
    bots: 1, lists: 1, dailyLimit: 50,
    features: { embeds: false, buttons: false, schedule: false },
  },
  basic: {
    id: 'basic', name: 'أساسي', credits: config.prices.basic,
    bots: 1, lists: 3, dailyLimit: 2000,
    features: { embeds: true, buttons: true, schedule: false },
  },
  pro: {
    id: 'pro', name: 'احترافي', credits: config.prices.pro, popular: true,
    bots: 3, lists: 10, dailyLimit: 10000,
    features: { embeds: true, buttons: true, schedule: true },
  },
  business: {
    id: 'business', name: 'أعمال', credits: config.prices.business,
    bots: 10, lists: 50, dailyLimit: 50000,
    features: { embeds: true, buttons: true, schedule: true },
  },
};

export const PAID_PLANS = ['basic', 'pro', 'business'];
export const PLAN_DAYS = 30;

export function effectivePlan(user) {
  if (!user || !user.plan || user.plan === 'free') return PLANS.free;
  if (!user.plan_expires_at || user.plan_expires_at < Date.now()) return PLANS.free;
  return PLANS[user.plan] || PLANS.free;
}
