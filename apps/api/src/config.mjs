import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../../..'); // web-product root (or /opt/gift-site/current in a release)

const env = process.env;
const bool = (v, d) => (v == null || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
/** numeric env knob: unset / empty / garbage keeps the default, an explicit number (including 0) is honoured */
const num = (v, d) => { if (v == null || v === '') return d; const n = Number(v); return Number.isFinite(n) ? n : d; };
const isProd = env.NODE_ENV === 'production';

let base = env.BASE_PATH ?? '/gift';
if (base === '/') base = '';
base = base.replace(/\/+$/, '');
if (base && !base.startsWith('/')) base = '/' + base;

export const config = {
  isProd,
  nodeEnv: env.NODE_ENV || 'development',
  port: Number(env.PORT || 8790),
  host: env.HOST || '127.0.0.1',
  basePath: base, // '' or '/gift'
  publicOrigin: env.PUBLIC_ORIGIN || '', // e.g. https://pkusi.com ; used for share links only
  dataDir: path.resolve(env.DATA_DIR || path.join(ROOT, 'data-dev')),
  webDir: path.resolve(env.WEB_DIR || path.join(ROOT, 'apps/web/public')),
  engineDir: path.resolve(env.ENGINE_DIR || path.join(ROOT, 'engine/pixel-letter-studio')),
  bundleRoot: path.resolve(env.BUNDLE_DIR || path.join(ROOT, 'engine/bundle')),
  python: env.PYTHON || 'python3',
  workerDir: path.join(ROOT, 'workers/production'),
  cookieSecure: bool(env.COOKIE_SECURE, isProd),
  // mail: 'dev' writes codes to DATA_DIR/dev-mailbox.log and returns them to the page (never in production);
  // 'smtp' uses SMTP_* env; anything else = disabled (binding returns CAPABILITY_UNAVAILABLE)
  mailer: isProd && env.MAILER === 'dev' ? 'disabled' : (env.MAILER || (isProd ? 'disabled' : 'dev')),
  smtp: { host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465), secure: env.SMTP_SECURE == null || env.SMTP_SECURE === '' ? undefined : bool(env.SMTP_SECURE, true),
    user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.SMTP_FROM, timeoutMs: Number(env.SMTP_TIMEOUT_MS || 20000) },
  // optional: where "a transfer is waiting for review" notices go (ops); empty = no notice mail
  adminNotifyEmail: env.ADMIN_NOTIFY_EMAIL || '',
  // shown to buyers whose transfer needs a human (rejected / expired orders); empty = generic wording
  supportContact: env.SUPPORT_CONTACT || '',
  adminToken: env.ADMIN_TOKEN || (isProd ? '' : 'dev-admin-token'),
  worker: bool(env.WORKER, true),
  // New author flow. Off by default so old drafts and the old capture UI keep their exact behaviour.
  answerToGameEnabled: bool(env.ANSWER_TO_GAME_V1, false),
  workerConcurrency: Math.max(1, Number(env.WORKER_CONCURRENCY || 1)),
  leaseMs: Number(env.LEASE_MS || 60000),
  allowFaultInjection: !isProd && bool(env.ALLOW_FAULT_INJECTION, false),
  freeTrialsPerDay: Number(env.FREE_TRIALS_PER_DAY || 2),
  ipTrialsPerDay: Number(env.IP_TRIALS_PER_DAY || 8),
  // rate-limit knobs that used to be literals in api.mjs; unset = exactly the previous behaviour
  otpIpPerHour: num(env.OTP_IP_PER_HOUR, 10),
  anonSessionsPerIpHour: num(env.ANON_SESSIONS_PER_IP_HOUR, 60),
  unlockIpPer10Min: num(env.UNLOCK_IP_PER_10MIN, 8),
  unlockGiftPerHour: num(env.UNLOCK_GIFT_PER_HOUR, 60),
  eventsPerIpMin: num(env.EVENTS_PER_IP_MIN, 120),
  trustProxy: bool(env.TRUST_PROXY, true),
  internalTest: bool(env.MARK_INTERNAL_TEST, !isProd),
  // ---- paid-gift addresses: <slug>.<subdomainBase> (needs wildcard DNS + TLS, see RUN.md) and always {BASE}/s/<slug>/
  // 显式空串 = 完全关闭子域名寻址（不推断、不回落默认值），避免出现第二个站点入口
  subdomainBase: String(env.GIFT_SUBDOMAIN_BASE ?? 'gift.pkusi.com').toLowerCase().replace(/^\.+|\.+$/g, ''),
  // only advertise https://<slug>.<base>/ links when the wildcard DNS/TLS/nginx side is really live (install.sh GIFT_WILDCARD=1 sets it)
  subdomainsLive: bool(env.GIFT_SUBDOMAINS, false),
  // ---- manual QR-transfer payments ("二维码商户转账"): price in fen; unset/0 = paid checkout closed
  pricePaidGiftFen: Number.parseInt(env.PRICE_PAID_GIFT_FEN || '0', 10) || 0,
  payQrDir: path.resolve(env.PAYQR_DIR || path.join(path.resolve(env.DATA_DIR || path.join(ROOT, 'data-dev')), 'payqr')),
  quoteTtlSec: Number(env.QUOTE_TTL_SEC || 900),
  orderUnpaidTtlSec: Number(env.ORDER_UNPAID_TTL_SEC || 1800),
  orderReviewTtlSec: Number(env.ORDER_REVIEW_TTL_SEC || 72 * 3600),
  paidRetentionDays: Number(env.PAID_RETENTION_DAYS || 365),
  orderSweepMs: Number(env.ORDER_SWEEP_MS || 60000),
};
