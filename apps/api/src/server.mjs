#!/usr/bin/env node
// 「我记忆里的可爱的你」 web + API + gift player, one Node process (Node >= 22.5 for node:sqlite).
//   BASE_PATH=/gift PORT=8790 DATA_DIR=./data-dev node apps/api/src/server.mjs
// Routes:  {BASE}/api/v1/*  JSON API · {BASE}/g/:id/play/*  gated gift player · {BASE}/s/:slug/  paid-gift alias · {BASE}/*  web app (SPA) + static
// Host routing: Host `<slug>.<GIFT_SUBDOMAIN_BASE>` (e.g. xiaoman.gift.pkusi.com) serves only that paid gift's cover + player
// (same passphrase rules as {BASE}/g/:id); every other path or gift id on such a host is 404. Cookies are host-only (no Domain=).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.mjs';
import { SqliteRepo } from './repo/sqlite.mjs';
import { createApi } from './api.mjs';
import { createMailer } from './adapters.mjs';
import { ApiError, sendError, sendJson } from './http.mjs';
import { negotiate, compressFile, compressBuffer } from './compress.mjs';
import { slugFromHost, validateSlug } from './slug.mjs';
import { CATALOG, apiOk } from '../../../packages/gift-contract/index.mjs';
import { startWorker } from '../../../workers/production/worker.mjs';

fs.mkdirSync(config.dataDir, { recursive: true });
const repo = new SqliteRepo(path.join(config.dataDir, 'gift.db'));
const mailer = createMailer(config);
let worker = null;
const api = createApi({ repo, config, mailer, workerInfo: () => (worker ? { enabled: true, id: worker.workerId, running: worker.running(), concurrency: config.workerConcurrency } : { enabled: false }) });
const B = config.basePath;
const bundleDirFor = (templateVersion) => path.join(config.bundleRoot, templateVersion || CATALOG.templateVersion);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.zip': 'application/zip', '.mp4': 'video/mp4' };
const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'" };

function clientIp(req) {
  if (config.trustProxy) { const xr = req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); if (xr) return xr; }
  return req.socket.remoteAddress || 'unknown';
}
function sendFile(req, res, file, { cache = 'no-cache', mime, download, privateFile = false } = {}) {
  let st; try { st = fs.statSync(file); } catch { return notFound(res); }
  if (!st.isFile()) return notFound(res);
  const type = mime || MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const base = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  // 压缩体与原体是两份不同的字节，ETag 必须区分，否则 304 会把 gzip 体的缓存判给 identity 请求
  const enc = negotiate(req);
  const { body, encoding } = compressFile(file, st, enc, type);
  const etag = encoding ? `${base.slice(0, -1)}-${encoding}"` : base;
  const headers = { ...SEC, 'Content-Type': type, 'Cache-Control': privateFile ? 'private, no-store' : cache, ETag: etag, Vary: 'Accept-Encoding' };
  if (encoding) headers['Content-Encoding'] = encoding;
  headers['Content-Length'] = body ? body.length : st.size;
  if (download) headers['Content-Disposition'] = `attachment; filename="${download}"`;
  if (!privateFile && req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  if (body) return res.end(body);
  fs.createReadStream(file).pipe(res);
}
function notFound(res, html = false) {
  if (html) { const homeHref = B ? `${B}/` : '/'; return sendHtml(res, 404, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>没有找到这个页面</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#4f86f7;font-family:system-ui,-apple-system,sans-serif;padding:24px"><div style="max-width:440px;background:#fff8db;color:#1a1a1a;padding:28px 24px;border:4px solid #070d1a;box-shadow:8px 8px 0 rgba(7,13,26,.35);text-align:center"><h1 style="margin:0 0 12px;font-size:22px">没有找到这个页面</h1><p style="margin:0;color:#484641;line-height:1.6">链接可能不完整，或者页面已经移走。</p><p style="margin:18px 0 0"><a href="${homeHref}" style="display:inline-block;padding:10px 20px;background:#e40058;color:#fff;text-decoration:none;font-weight:700;border:3px solid #070d1a">回到首页</a></p></div></body></html>`, 'no-store'); }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end('not found');
}
const safeJoin = (root, rel) => { const p = path.resolve(root, '.' + path.posix.normalize('/' + rel)); return p.startsWith(path.resolve(root) + path.sep) || p === path.resolve(root) ? p : null; };
let indexHtml = null;
/** 发送一段 HTML 文本：按 res.__giftEncoding 压缩（首页 shell 约 6.6 KB，压后约 1.5 KB）。 */
function sendHtml(res, status, html, cacheControl) {
  const { body, encoding } = compressBuffer(Buffer.from(html, 'utf8'), res.__giftEncoding, 'text/html; charset=utf-8');
  const headers = { ...SEC, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cacheControl, 'Content-Length': body.length, Vary: 'Accept-Encoding' };
  if (encoding) headers['Content-Encoding'] = encoding;
  res.writeHead(status, headers);
  res.end(body);
}
function spaIndex(res) {
  if (!indexHtml || !config.isProd) indexHtml = fs.readFileSync(path.join(config.webDir, 'index.html'), 'utf8').replace('<!--BASE-->', `<base href="${B}/"><meta name="gift-base" content="${B}">`);
  sendHtml(res, 200, indexHtml, 'no-cache');
}

/** SPA shell that opens straight on one gift's neutral cover (paid alias / subdomain). giftId '' → neutral "not found" cover. */
function aliasIndex(res, giftId, status = 200) {
  if (!indexHtml || !config.isProd) indexHtml = fs.readFileSync(path.join(config.webDir, 'index.html'), 'utf8').replace('<!--BASE-->', `<base href="${B}/"><meta name="gift-base" content="${B}">`);
  const html = indexHtml.replace('<meta name="gift-base"', `<meta name="gift-alias" content="${/^[a-z0-9_]*$/.test(giftId) ? giftId : ''}"><meta name="robots" content="noindex"><meta name="gift-base"`);
  sendHtml(res, status, html, 'no-store');
}
const resolveSlug = (raw) => { const v = validateSlug(raw); return v.ok ? repo.slug(v.slug) : null; };
// the only API calls a recipient page on a slug host makes; gift ids must equal the host's gift (two-way check)
const SLUG_HOST_API = [/^\/health$/, /^\/catalog$/, /^\/session$/, /^\/events\/batch$/, /^\/gifts\/(?<id>[^/]+)\/(?:cover|unlock|manifest|letter|resources\/[^/]+)$/];

async function handleSlugHost(req, res, url, p, slug, requestId) {
  const gid = resolveSlug(slug)?.giftId ?? null;
  if (!['GET', 'HEAD', 'POST'].includes(req.method)) return notFound(res);
  if (p === '/' || p === '/index.html') { if (req.method === 'POST') return notFound(res); return aliasIndex(res, gid ?? '', gid ? 200 : 404); }
  const sub = B ? (p.startsWith(`${B}/`) ? p.slice(B.length) : null) : p;
  if (sub == null) return notFound(res, true);
  if (sub.startsWith('/api/v1/')) {
    const s2 = sub.slice(7);
    const ok = gid && SLUG_HOST_API.some((re) => { const m = re.exec(s2); return m && (!m.groups?.id || m.groups.id === gid); });
    if (!ok) return sendError(res, new ApiError('NOT_FOUND', '没有这个接口'), requestId);
    return handleApi(req, res, url, s2, requestId, { slugHost: true });
  }
  if (req.method === 'POST') return notFound(res);
  const play = sub.match(/^\/g\/([a-z0-9_]+)\/play\/(?:v\/([a-z0-9_]+)\/)?(.*)$/);
  if (play) return play[1] === gid ? handlePlay(req, res, play[1], play[2] || null, play[3], { coverUrl: '/', slugHost: true }) : notFound(res);
  if (/^\/g\/[a-z0-9_]+\/play$/.test(sub)) { res.writeHead(301, { Location: `${p}/` }); return res.end(); }
  if (/\.[a-z0-9]{2,5}$/i.test(sub) && /^\/(css|js|img|fonts|licenses)\//.test(sub)) {
    const f = safeJoin(config.webDir, sub);
    if (f && fs.existsSync(f) && fs.statSync(f).isFile()) return sendFile(req, res, f, { cache: 'public, max-age=300' });
  }
  return notFound(res, true);
}

async function handleApi(req, res, url, sub, requestId, { slugHost = false } = {}) {
  const ctx = { req, res, url, ip: clientIp(req), requestId, auth: slugHost ? null : api.authorSession(req), params: {}, slugHost };
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  const route = api.routes.find((r) => r.method === method && r.re.test(sub));
  if (!route) { const any = api.routes.some((r) => r.re.test(sub)); throw new ApiError(any ? 'VALIDATION_FAILED' : 'NOT_FOUND', any ? '不支持的请求方法' : '没有这个接口', { status: any ? 405 : 404 }); }
  ctx.params = route.re.exec(sub).groups ?? {};
  if (!['GET', 'HEAD'].includes(method) && route.opts.csrf !== false) {
    const origin = req.headers.origin;
    if (origin && config.publicOrigin && origin !== config.publicOrigin && !origin.endsWith(`//${req.headers.host}`)) throw new ApiError('CSRF_FAILED', '请求来源不被允许');
    if (ctx.auth && req.headers['x-csrf-token'] !== ctx.auth.session.csrf) throw new ApiError('CSRF_FAILED', '页面已过期，请刷新后再试');
  }
  const r = await route.handler(ctx);
  if (r.file) return sendFile(req, res, r.file, { mime: r.mime, download: r.download, privateFile: r.private });
  sendJson(res, r.status, apiOk(r.data, requestId), { ...SEC, ...(r.replayed ? { 'Idempotent-Replayed': 'true' } : {}) });
}

function handlePlay(req, res, giftId, versionId, rest, { coverUrl = `${B}/g/${giftId}`, slugHost = false } = {}) {
  const g = repo.gift(giftId);
  const requested = versionId || g?.currentVersionId || null;
  const v = requested ? repo.version(requested) : null;
  // a version only plays under its own gift: giftA/versionB must 404 before any file (engine or site) is read
  if (versionId && (!v || v.giftId !== giftId)) return notFound(res);
  const bundle = bundleDirFor(v?.templateVersion);
  // shared engine code (no story text, no user data) is public and immutable
  if (rest.startsWith('app/')) { const f = safeJoin(bundle, rest); return f ? sendFile(req, res, f, { cache: 'public, max-age=31536000, immutable' }) : notFound(res); }
  if (!g || !api.canPlay(req, slugHost ? null : api.authorSession(req), g, requested)) {
    if (rest === '' || rest === 'index.html') { res.writeHead(302, { Location: coverUrl }); return res.end(); }
    return notFound(res);
  }
  if (!v) return notFound(res);
  if (rest === '' || rest === 'index.html') return sendFile(req, res, path.join(bundle, 'index.html'), { privateFile: true });
  if (!/^(data|assets|licenses)\//.test(rest)) return notFound(res);
  const f = safeJoin(path.join(config.dataDir, v.dir, 'site'), rest);
  return f ? sendFile(req, res, f, { privateFile: true }) : notFound(res);
}

const server = http.createServer(async (req, res) => {
  const requestId = crypto.randomBytes(6).toString('hex');
  const t0 = Date.now();
  res.setHeader('X-Request-Id', requestId);
  res.__giftEncoding = negotiate(req); // sendJson 用它决定是否压 JSON 体
  let url;
  try { url = new URL(req.url, 'http://local'); } catch { res.writeHead(400); return res.end(); }
  const p = decodeURIComponent(url.pathname);
  res.on('finish', () => { if (!p.includes('/app/') && !/\.(png|wav|woff2|css|js)$/.test(p)) console.log(`${new Date().toISOString()} ${requestId} ${req.method} ${url.pathname.replace(/\/(gift|draft|job|ast|snap|ver|ord|quote)_[a-z0-9]+/g, '/$1_…').replace(/\/s\/[^/]+/, '/s/…')} ${res.statusCode} ${Date.now() - t0}ms`); });
  try {
    // 子域名寻址未配置时完全不看 Host，保证只有 BASE_PATH 这一个入口
    const hostSlug = config.subdomainBase ? slugFromHost(req.headers.host, config.subdomainBase) : null;
    if (hostSlug) return await handleSlugHost(req, res, url, p, hostSlug, requestId);
    if (B && (p === B)) { res.writeHead(301, { Location: `${B}/` }); return res.end(); }
    if (B && !p.startsWith(`${B}/`)) return notFound(res);
    const sub = p.slice(B.length); // starts with '/'
    if (sub.startsWith('/api/v1/')) return await handleApi(req, res, url, sub.slice(7), requestId);
    if (sub === '/api/health') return await handleApi(req, res, url, '/health', requestId);
    if (sub.startsWith('/api/')) return sendError(res, new ApiError('NOT_FOUND', '没有这个接口'), requestId);
    if (!['GET', 'HEAD'].includes(req.method)) return notFound(res);
    const alias = sub.match(/^\/s\/([^/]+)(\/?)$/);
    if (alias) { if (!alias[2]) { res.writeHead(301, { Location: `${p}/` }); return res.end(); } const rec = resolveSlug(alias[1]); return aliasIndex(res, rec?.giftId ?? '', rec ? 200 : 404); }
    const play = sub.match(/^\/g\/([a-z0-9_]+)\/play\/(?:v\/([a-z0-9_]+)\/)?(.*)$/);
    if (play) return handlePlay(req, res, play[1], play[2] || null, play[3]);
    if (/^\/g\/[a-z0-9_]+\/play$/.test(sub)) { res.writeHead(301, { Location: `${p}/` }); return res.end(); }
    // static web files
    if (/\.[a-z0-9]{2,5}$/i.test(sub)) {
      const f = safeJoin(config.webDir, sub);
      if (f && fs.existsSync(f) && fs.statSync(f).isFile()) return sendFile(req, res, f, { cache: sub.startsWith('/sample/') && sub.includes('/app/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300' });
      return notFound(res);
    }
    if (/^\/sample\/[a-z-]+\/?$/.test(sub)) { const f = safeJoin(config.webDir, sub.replace(/\/?$/, '/index.html')); if (f && fs.existsSync(f)) { if (!sub.endsWith('/')) { res.writeHead(301, { Location: `${p}/` }); return res.end(); } return sendFile(req, res, f); } }
    return spaIndex(res);
  } catch (e) {
    if (!(e instanceof ApiError)) console.error(`${requestId} error`, e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e);
    if (!res.headersSent) sendError(res, e, requestId); else res.end();
  }
});
server.requestTimeout = 120000;
server.listen(config.port, config.host, () => {
  console.log(`gift-site listening on http://${config.host}:${config.port}${B}/ (env=${config.nodeEnv}, data=${config.dataDir}, mailer=${mailer.kind}, db schema v${repo.schemaVersion()})`);
  if (config.worker) worker = startWorker({ repo, config, catalog: CATALOG });
  // unpaid orders expire after ORDER_UNPAID_TTL_SEC, unreviewed claims after ORDER_REVIEW_TTL_SEC (also checked on every order request)
  setInterval(() => { try { api.sweepOrders(); } catch (e) { console.error('order sweep failed', e.message); } }, config.orderSweepMs).unref();
});
const stop = () => { worker?.stop(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
