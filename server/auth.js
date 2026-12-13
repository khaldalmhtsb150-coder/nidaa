// Discord OAuth2 login + cookie sessions.
import { config } from './config.js';
import { one, run } from './db.js';
import { randomId, sign, safeEqual } from './crypto.js';
import { discord } from './discord.js';
import { parseCookies, setCookie, redirect, HttpError, rateLimit } from './http.js';

const SESSION_DAYS = 30;

export function currentUser(req) {
  if (req._user !== undefined) return req._user;
  const sid = parseCookies(req).sid;
  req._user = null;
  if (sid) {
    const row = one(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.id = ? AND s.expires_at > ?`, sid, Date.now());
    if (row) { req._user = row; req._sid = sid; }
  }
  return req._user;
}

export function requireUser(req) {
  const u = currentUser(req);
  if (!u) throw new HttpError(401, 'سجّل دخولك أول.');
  return u;
}

export const isAdmin = (u) => !!u && config.admins.includes(u.discord_id);

// CSRF token for server-rendered forms (bound to the session).
export const csrfToken = (req) => sign('csrf:' + (req._sid || ''));
export function checkCsrf(req, token) {
  if (!req._sid || !safeEqual(csrfToken(req), token || '')) throw new HttpError(403, 'انتهت صلاحية الصفحة، حدّثها وجرّب.');
}

function safeNext(next) {
  return typeof next === 'string' && /^\/(?!\/)[\w\-/#?=&.%]*$/.test(next) ? next : '/dashboard';
}

function createSession(res, userId) {
  const sid = randomId(32);
  run('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)', sid, userId, Date.now() + SESSION_DAYS * 864e5);
  setCookie(res, 'sid', sid, { maxAge: SESSION_DAYS * 86400, secure: config.production });
}

function upsertUser({ id, username, global_name, avatar, email }) {
  run(`INSERT INTO users (discord_id, username, handle, avatar, email, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(discord_id) DO UPDATE SET username = excluded.username, handle = excluded.handle, avatar = excluded.avatar,
       email = COALESCE(excluded.email, users.email)`,
  id, global_name || username, username, avatar || null, email || null, Date.now());
  return one('SELECT * FROM users WHERE discord_id = ?', id);
}

export function registerAuthRoutes(router) {
  router.get('/auth/login', (req, res, { query }) => {
    if (!config.discord.clientId) {
      if (config.devLogin) return redirect(res, '/auth/dev?next=' + encodeURIComponent(safeNext(query.get('next'))));
      throw new HttpError(500, 'DISCORD_CLIENT_ID مش محدد بالإعدادات.');
    }
    const state = randomId(16);
    setCookie(res, 'oauth_state', `${state}|${safeNext(query.get('next'))}`, { maxAge: 600, secure: config.production });
    const params = new URLSearchParams({
      client_id: config.discord.clientId,
      redirect_uri: `${config.baseUrl}/auth/callback`,
      response_type: 'code',
      scope: 'identify email',
      state,
      prompt: 'none',
    });
    redirect(res, `https://discord.com/oauth2/authorize?${params}`);
  });

  router.get('/auth/callback', async (req, res, { query }) => {
    rateLimit('cb:' + req.socket.remoteAddress, 30, 60_000);
    const [state, next] = (parseCookies(req).oauth_state || '').split('|');
    setCookie(res, 'oauth_state', '', { maxAge: 0 });
    if (!state || !safeEqual(state, query.get('state') || '')) throw new HttpError(400, 'جلسة الدخول انتهت، جرّب مرة ثانية.');
    const code = query.get('code');
    if (!code) return redirect(res, '/');
    const tok = await discord('POST', '/oauth2/token', {
      form: {
        client_id: config.discord.clientId,
        client_secret: config.discord.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${config.baseUrl}/auth/callback`,
      },
    });
    const me = await discord('GET', '/users/@me', { token: tok.access_token, bearer: true });
    const user = upsertUser(me);
    createSession(res, user.id);
    redirect(res, safeNext(next));
  });

  router.post('/auth/logout', (req, res) => {
    currentUser(req);
    if (req._sid) run('DELETE FROM sessions WHERE id = ?', req._sid);
    setCookie(res, 'sid', '', { maxAge: 0 });
    redirect(res, '/');
  });

  // Local development only: log in without Discord credentials.
  if (config.devLogin) {
    router.get('/auth/dev', (req, res, { query }) => {
      const user = upsertUser({ id: '100000000000000001', username: 'dev_user', global_name: 'مطوّر تجريبي', email: 'dev@example.com' });
      createSession(res, user.id);
      redirect(res, safeNext(query.get('next')));
    });
  }
}
