// Entry point: HTTP server, security headers, static files, routes, worker.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT, checkProductionConfig } from './config.js';
import './db.js';
import { Router, HttpError, json, html } from './http.js';
import { registerAuthRoutes } from './auth.js';
import { registerApiRoutes } from './api.js';
import { registerPageRoutes, errorPage } from './pages.js';
import { startWorker } from './broadcast.js';
import { startPaymentListener } from './payments/probot.js';

checkProductionConfig();

const router = new Router();
registerAuthRoutes(router);
registerApiRoutes(router);
registerPageRoutes(router);
router.get('/healthz', (req, res) => json(res, 200, { ok: true }));

const PUBLIC = path.join(ROOT, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};
const PRETTY = { '/': 'index.html', '/dashboard': 'dashboard.html', '/terms': 'terms.html' };

function serveStatic(req, res, pathname) {
  const rel = PRETTY[pathname] || pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  const ext = path.extname(file);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(file).pipe(res);
  return true;
}

const CSP = [
  "default-src 'self'",
  "img-src 'self' https: data:",
  "style-src 'self' https://fonts.googleapis.com 'unsafe-inline'",
  "font-src https://fonts.gstatic.com",
  "script-src 'self'",
  "connect-src 'self'",
  "form-action 'self' https://discord.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
].join('; ');

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (config.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

  const url = new URL(req.url, 'http://x');
  const isApi = url.pathname.startsWith('/api/');
  try {
    // CSRF guard for the JSON API: custom header can't be sent cross-site without CORS.
    if (isApi && req.method !== 'GET' && req.headers['x-requested-with'] !== 'nidaa') throw new HttpError(403, 'طلب مرفوض.');
    const m = router.match(req.method, url.pathname);
    if (m) return await m.handler(req, res, { params: m.params, query: url.searchParams });
    if (req.method === 'GET' && serveStatic(req, res, url.pathname)) return;
    throw new HttpError(404, 'الصفحة مش موجودة.');
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(req.method, url.pathname, e);
    const message = status === 500 ? 'صار خطأ غير متوقع، جرّب كمان شوي.' : e.message;
    if (res.headersSent) return res.end();
    if (isApi || url.pathname.startsWith('/webhooks/')) json(res, status, { error: message });
    else html(res, status, errorPage(status, message));
  }
});

server.listen(config.port, () => {
  console.log(`✅ ${config.brand} شغّال على ${config.baseUrl}  (الدفع: كريدت ProBot)`);
  startWorker();
  startPaymentListener();
});
