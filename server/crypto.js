// Token encryption (AES-256-GCM), random ids and HMAC signing.
import crypto from 'node:crypto';
import { config } from './config.js';

const masterKey = Buffer.from(config.encryptionKey, 'hex');
if (masterKey.length !== 32) throw new Error('ENCRYPTION_KEY لازم يكون 64 حرف hex (32 بايت)');

// Separate sub-keys so the encryption key is never reused for signing.
const encKey = crypto.createHmac('sha256', masterKey).update('nidaa:enc').digest();
const sigKey = crypto.createHmac('sha256', masterKey).update('nidaa:sig').digest();

export function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decrypt(payload) {
  const [v, iv, tag, data] = String(payload).split('.');
  if (v !== 'v1') throw new Error('unknown cipher version');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encKey, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

export const randomId = (bytes = 18) => crypto.randomBytes(bytes).toString('base64url');

export function sign(data) {
  return crypto.createHmac('sha256', sigKey).update(String(data)).digest('base64url').slice(0, 27);
}

export function safeEqual(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

export function verifySigned(data, sig) {
  return safeEqual(sign(data), sig || '');
}
