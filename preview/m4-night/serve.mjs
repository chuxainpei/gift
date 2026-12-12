#!/usr/bin/env node
// 手机主路径预览的本地服务：静态文件（本目录）+ 把 /gift/* 反向代理到本机 gift 服务。
// 同源代理让会话 Cookie（Path=/gift/）与 CSRF 在预览页里原样可用，无需改动 gift 任何文件。
//   PREVIEW_PORT=8791 PREVIEW_HOST=127.0.0.1 GIFT_HOST=127.0.0.1 GIFT_PORT=8790 node serve.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PREVIEW_PORT || 8791);
const HOST = process.env.PREVIEW_HOST || '127.0.0.1';
const GIFT_HOST = process.env.GIFT_HOST || '127.0.0.1';
const GIFT_PORT = Number(process.env.GIFT_PORT || 8790);
const GIFT_PREFIX = '/gift';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.ico': 'image/x-icon',
};
// 不属于本目录的路径一律不落盘；只服务白名单里的静态资源
const safeJoin = (root, rel) => {
  const p = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  return p === path.resolve(root) || p.startsWith(path.resolve(root) + path.sep) ? p : null;
};

function sendStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = safeJoin(HERE, decodeURIComponent(rel));
  if (!file) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('forbidden'); }
  let st;
  try { st = fs.statSync(file); } catch { st = null; }
  if (!st || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('not found'); }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

function proxy(req, res, url) {
  const headers = { ...req.headers, host: req.headers.host || `${GIFT_HOST}:${GIFT_PORT}` };
  // 预览是 gift 服务前面的唯一一跳：把真实客户端地址带过去，限流按真实来源计
  const ip = req.socket.remoteAddress || '';
  if (ip) { headers['x-forwarded-for'] = ip; headers['x-real-ip'] = ip; }
  const up = http.request({ host: GIFT_HOST, port: GIFT_PORT, method: req.method, path: url.pathname + url.search, headers }, (upRes) => {
    const out = { ...upRes.headers };
    // 逐跳头由本服务自己重建；Set-Cookie 是数组，原样透传（同源，Cookie 的 Path=/gift/ 不变）
    delete out.connection; delete out['keep-alive'];
    res.writeHead(upRes.statusCode || 502, out);
    if (req.method === 'HEAD') { upRes.resume(); return res.end(); }
    upRes.pipe(res);
  });
  up.on('error', (e) => {
    if (res.headersSent) return res.end();
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`gift 服务没有响应（${GIFT_HOST}:${GIFT_PORT}）：${e.code || e.message}`);
  });
  req.pipe(up);
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
  const p = url.pathname;
  if (p === GIFT_PREFIX || p.startsWith(`${GIFT_PREFIX}/`)) return proxy(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('method not allowed'); }
  return sendStatic(req, res, p);
});
server.requestTimeout = 120000;
server.listen(PORT, HOST, () => {
  console.log(`m4-night preview on http://${HOST}:${PORT}/  (static: ${HERE} · proxy ${GIFT_PREFIX}/* → http://${GIFT_HOST}:${GIFT_PORT}${GIFT_PREFIX}/)`);
});
const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
