// Loads .env (no dependencies) and exposes typed config.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([A-Za-z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadEnv();

const env = process.env;
const port = Number(env.PORT) || 3000;
const production = env.NODE_ENV === 'production';

export const config = {
  port,
  production,
  baseUrl: (env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  brand: env.BRAND_NAME || 'نداء',
  dbPath: env.DB_PATH || path.join(ROOT, 'data', 'nidaa.db'),
  discord: {
    clientId: env.DISCORD_CLIENT_ID || '',
    clientSecret: env.DISCORD_CLIENT_SECRET || '',
  },
  encryptionKey: env.ENCRYPTION_KEY || '',
  admins: (env.ADMIN_DISCORD_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  sendDelayMs: Math.max(800, Number(env.SEND_DELAY_MS) || 1200),
  devLogin: !production && env.DEV_LOGIN === '1',
  // الدفع بكريدت ProBot: بوت الدفع تبعك بيراقب روم الدفع وبيأكد التحويل تلقائياً.
  probot: {
    botToken: env.PAYMENT_BOT_TOKEN || '',
    guildId: env.PAYMENT_GUILD_ID || '',
    channelId: env.PAYMENT_CHANNEL_ID || '',
    receiverId: env.CREDIT_RECEIVER_ID || '',
    probotId: env.PROBOT_ID || '282859044593598464',
    prefix: env.PROBOT_PREFIX || '#',
  },
  prices: {
    basic: Number(env.PRICE_BASIC) || 500000,
    pro: Number(env.PRICE_PRO) || 1000000,
    business: Number(env.PRICE_BUSINESS) || 2000000,
  },
};

// In development, generate and persist an encryption key so the app runs out of the box.
if (!config.encryptionKey) {
  if (production) {
    throw new Error('ENCRYPTION_KEY مطلوب في الإنتاج (64 حرف hex). ولّده بـ: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  }
  const keyFile = path.join(ROOT, 'data', '.dev-key');
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  config.encryptionKey = fs.readFileSync(keyFile, 'utf8').trim();
  console.warn('⚠️  ENCRYPTION_KEY مش محدد — استخدمنا مفتاح تطوير محلي من data/.dev-key');
}

export function checkProductionConfig() {
  if (!production) return;
  const missing = [];
  if (!config.discord.clientId) missing.push('DISCORD_CLIENT_ID');
  if (!config.discord.clientSecret) missing.push('DISCORD_CLIENT_SECRET');
  if (!env.BASE_URL) missing.push('BASE_URL');
  const p = config.probot;
  if (!p.botToken || !p.guildId || !p.channelId || !p.receiverId) console.warn('⚠️  الدفع بالكريدت مش مفعّل: عبّي PAYMENT_BOT_TOKEN و PAYMENT_GUILD_ID و PAYMENT_CHANNEL_ID و CREDIT_RECEIVER_ID');
  if (missing.length) throw new Error('إعدادات ناقصة: ' + missing.join(', '));
}
