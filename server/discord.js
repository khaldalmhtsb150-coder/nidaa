// Minimal Discord REST client with rate-limit handling. Uses global fetch.
const API = 'https://discord.com/api/v10';

export class DiscordError extends Error {
  constructor(status, body) {
    super(body?.message || `Discord HTTP ${status}`);
    this.status = status;
    this.code = body?.code;
    this.body = body;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function discord(method, route, { token, bearer = false, body, form } = {}) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const headers = { 'User-Agent': 'DiscordBot (https://github.com/nidaa, 1.0)' };
    if (token) headers.Authorization = `${bearer ? 'Bearer' : 'Bot'} ${token}`;
    let payload;
    if (form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      payload = new URLSearchParams(form).toString();
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(API + route, { method, headers, body: payload });

    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      const wait = Math.ceil((data.retry_after ?? Number(res.headers.get('retry-after')) ?? 1) * 1000) + 250;
      await sleep(Math.min(wait, 60_000));
      continue;
    }
    // Respect the bucket proactively when it is about to run out.
    if (res.headers.get('x-ratelimit-remaining') === '0') {
      const resetAfter = Number(res.headers.get('x-ratelimit-reset-after')) || 0;
      if (resetAfter > 0) await sleep(Math.min(resetAfter * 1000, 10_000));
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new DiscordError(res.status, data);
    return data;
  }
  throw new DiscordError(429, { message: 'Rate limited too many times' });
}

export const avatarUrl = (id, hash, size = 128) =>
  hash ? `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=${size}` : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(id) >> 22n) % 6}.png`;

export const guildIconUrl = (id, hash, size = 128) =>
  hash ? `https://cdn.discordapp.com/icons/${id}/${hash}.png?size=${size}` : null;

// Permission needed for the bot: Manage Roles (to give the subscriber role) + Send Messages + Embed Links + View Channel.
export const BOT_PERMISSIONS = String(0x10000000 | 0x800 | 0x4000 | 0x400);
export const inviteUrl = (clientId) =>
  `https://discord.com/oauth2/authorize?client_id=${clientId}&scope=bot&permissions=${BOT_PERMISSIONS}`;

// Human friendly Arabic errors for the most common Discord failures.
export function explainDiscordError(e) {
  if (!(e instanceof DiscordError)) return 'صار خطأ بالاتصال مع ديسكورد، جرّب كمان شوي.';
  if (e.status === 401) return 'توكن البوت غير صالح أو انعمل له Reset.';
  if (e.code === 50013) return 'البوت ما عنده صلاحية كافية (تأكد من صلاحيات Manage Roles و Send Messages وإن رتبة البوت فوق رتبة المشتركين).';
  if (e.code === 50001) return 'البوت ما بيقدر يوصل لهاد الروم أو السيرفر.';
  if (e.code === 10004) return 'البوت مش موجود بهاد السيرفر.';
  if (e.code === 10007) return 'العضو مش موجود بالسيرفر.';
  if (e.code === 50007) return 'العضو مسكّر الخاص.';
  return e.message || 'خطأ من ديسكورد.';
}
