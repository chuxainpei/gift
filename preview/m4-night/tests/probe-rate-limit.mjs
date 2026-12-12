#!/usr/bin/env node
// 429 限流实测探针：同一来源连续请求邮箱验证码，记录每一次的 HTTP 状态与错误码。
// 评审在复现完整流程时真实撞上过 429，但验收证据里此前没有实测记录；这个脚本把它测出来并存证。
//
// 口径说明（写进证据，避免误读）：
//   · 限流键是 `otp-ip:<来源 IP>`（apps/api/src/api.mjs 的 POST /auth/email/start），窗口 1 小时，
//     上限来自 config.otpIpPerHour（默认 10，可用 OTP_IP_PER_HOUR 覆盖）。
//   · 另有 `otp-email:<邮箱>` 每分钟 1 次的上限；为了只测 IP 这一条，探针每次换一个邮箱。
//   · 探针用自己的 X-Forwarded-For（TEST-NET-3 文档地址 203.0.113.7）走 gift 服务直连，
//     这样不会消耗作者会话所在来源的额度，也不需要另起一台服务。
//   · 探针只发请求、不读验证码、不绑定任何账户。
//
// 环境变量：GIFT_ORIGIN（默认 http://127.0.0.1:8790）、OUT（默认 evidence/m4-night）、
//           OTP_PROBE_N（默认 14）、OTP_PROBE_IP（默认 203.0.113.7）
import fs from 'node:fs';
import path from 'node:path';
import { OUT, GIFT_ORIGIN, sleep } from './lib.mjs';

const N = Number(process.env.OTP_PROBE_N || 14);
const PROBE_IP = process.env.OTP_PROBE_IP || '203.0.113.7';
const BASE = `${GIFT_ORIGIN}/gift/api/v1`;

const jar = new Map();
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
function absorb(res) {
  for (const raw of res.headers.getSetCookie?.() ?? []) {
    const [pair] = raw.split(';'); const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}
async function call(method, p, body, csrf) {
  const headers = { 'x-forwarded-for': PROBE_IP, 'x-real-ip': PROBE_IP };
  if (jar.size) headers.cookie = cookieHeader();
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (csrf) headers['x-csrf-token'] = csrf;
  const res = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  absorb(res);
  let json = null; try { json = await res.json(); } catch { /* 非 JSON */ }
  return { status: res.status, retryAfter: res.headers.get('retry-after'), code: json?.error?.code ?? null, message: json?.error?.message ?? null, devMode: json?.data?.devMode ?? null };
}

const attempts = [];
const sess = await call('POST', '/sessions/anonymous', {});
if (sess.status !== 201 && sess.status !== 200) { console.error(`anonymous session failed: ${sess.status} ${sess.code}`); process.exit(2); }
const sessBody = await (async () => {
  const r = await fetch(`${BASE}/session`, { headers: { 'x-forwarded-for': PROBE_IP, cookie: cookieHeader() } });
  return r.json();
})();
const csrf = sessBody?.data?.csrfToken ?? null;
if (!csrf) { console.error('no csrf token'); process.exit(2); }

for (let i = 1; i <= N; i++) {
  const email = `m4-rate-probe-${i}@example.test`;
  const r = await call('POST', '/auth/email/start', { email }, csrf);
  attempts.push({ n: i, email, status: r.status, code: r.code, retryAfterSec: r.retryAfter ? Number(r.retryAfter) : null, message: r.message });
  console.log(`#${i} ${email} → ${r.status} ${r.code ?? ''} ${r.retryAfter ? `Retry-After=${r.retryAfter}` : ''}`);
  await sleep(60);
}

const ok = attempts.filter((a) => a.status === 202);
const limited = attempts.filter((a) => a.status === 429 && a.code === 'RATE_LIMITED');
const firstLimited = limited[0]?.n ?? null;
const evidence = {
  note: '同一来源连续请求邮箱验证码的实测记录（模拟环境，dev 模式邮件未真实发出）',
  measuredAt: new Date().toISOString(),
  endpoint: 'POST /gift/api/v1/auth/email/start',
  rateKey: 'otp-ip:<来源 IP>（apps/api/src/api.mjs）',
  windowSec: 3600,
  sourceIp: `${PROBE_IP}（探针自带的 X-Forwarded-For，与作者会话所在来源隔离）`,
  perEmailLimitNote: '另有 otp-email:<邮箱> 每分钟 1 次的上限；探针每次换一个邮箱，只测 IP 这一条',
  attempts,
  summary: {
    requests: attempts.length,
    accepted202: ok.length,
    rateLimited429: limited.length,
    firstRateLimitedAtRequest: firstLimited,
    consistent: ok.length > 0 && limited.length > 0 && firstLimited === ok.length + 1
      && attempts.slice(0, ok.length).every((a) => a.status === 202)
      && attempts.slice(ok.length).every((a) => a.status === 429),
    conclusion: firstLimited
      ? `第 1–${ok.length} 次返回 202，第 ${firstLimited} 次起返回 429 RATE_LIMITED（Retry-After ${limited[0].retryAfterSec} 秒）`
      : `发了 ${attempts.length} 次都没有触发 429（本次上限可能被人为调高）`,
  },
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'rate-limit-429.json'), JSON.stringify(evidence, null, 1) + '\n');
console.log(`\n${evidence.summary.conclusion}`);
console.log(`consistent=${evidence.summary.consistent}`);
process.exit(evidence.summary.consistent ? 0 : 1);
