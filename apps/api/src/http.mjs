import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { CONTRACT_VERSION, ERRORS, apiErr } from '../../../packages/gift-contract/index.mjs';

export class ApiError extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; this.status = extra.status ?? ERRORS[code] ?? 500; this.extra = extra; }
}
export const fail = (code, message, extra) => { throw new ApiError(code, message, extra); };

export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    const k = part.slice(0, i).trim(); if (!k) continue;
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore */ }
  }
  return out;
}
export function setCookie(res, name, value, { path = '/', maxAge, httpOnly = true, secure = false, sameSite = 'Lax' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (maxAge != null) parts.push(`Max-Age=${maxAge}`);
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  const prev = res.getHeader('Set-Cookie'); res.setHeader('Set-Cookie', [...(prev ? [].concat(prev) : []), parts.join('; ')]);
}
export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(new ApiError('PAYLOAD_TOO_LARGE', '内容太大了', { status: 413 })); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
export async function readJson(req, limit = 256 * 1024) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  try { const v = JSON.parse(buf.toString('utf8')); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(); return v; }
  catch { throw new ApiError('VALIDATION_FAILED', '请求格式不正确', { status: 422 }); }
}
export function sendJson(res, status, obj, headers = {}) {
  const raw = Buffer.from(JSON.stringify(obj), 'utf8');
  // 协商结果由 server 在 res 上预置（见 server.mjs 的 X-Gift-Encoding）；没有就不压
  const enc = res.__giftEncoding;
  let body = raw;
  if (enc && raw.length >= 1024) {
    try { body = enc === 'br' ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : zlib.gzipSync(raw, { level: 6 }); } catch { body = raw; }
    if (body.length >= raw.length) body = raw; else headers = { ...headers, 'Content-Encoding': enc };
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': body.length, Vary: 'Accept-Encoding', ...headers });
  res.end(body);
}
export function sendError(res, err, requestId) {
  const e = err instanceof ApiError ? err : new ApiError('INTERNAL_ERROR', '服务暂时出了点问题，请稍后再试');
  const headers = e.extra.retryAfterSec ? { 'Retry-After': String(e.extra.retryAfterSec) } : {};
  sendJson(res, e.status, apiErr(e.code, e.message, requestId, e.extra), headers);
}
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, 'x').toLowerCase()}`;
export const token = () => crypto.randomBytes(32).toString('base64url');
export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
export function verifyPassword(pw, stored) {
  if (!stored) return false;
  const [, s, h] = stored.split('$');
  const got = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), 32, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(h, 'base64');
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
export const shanghaiDay = (d = new Date()) => new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 10);
export function secondsToShanghaiMidnight(d = new Date()) {
  const sh = new Date(d.getTime() + 8 * 3600000);
  const next = Date.UTC(sh.getUTCFullYear(), sh.getUTCMonth(), sh.getUTCDate() + 1) - 8 * 3600000;
  return Math.max(1, Math.round((next - d.getTime()) / 1000));
}
export { CONTRACT_VERSION };
