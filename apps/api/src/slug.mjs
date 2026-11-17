// Paid-gift address slugs: <slug>.gift.pkusi.com  and the always-available alias  https://pkusi.com/gift/s/<slug>/
// Pure functions (no I/O) so they can be unit-tested and shared with the web client's live hint.

export const SLUG_MIN = 3;
export const SLUG_MAX = 30;

/** labels that belong to infrastructure or that users could mistake for the service itself */
export const RESERVED = new Set([
  'www', 'api', 'apis', 'admin', 'administrator', 'root', 'gift', 'gifts', 'mail', 'email', 'smtp', 'imap', 'pop', 'pop3', 'mx', 'ns', 'ns1', 'ns2', 'dns',
  'static', 'assets', 'cdn', 'img', 'images', 'media', 'files', 'download', 'downloads', 'upload', 'uploads', 'app', 'apps', 'web', 'site', 'blog', 'docs', 'doc',
  'dev', 'test', 'testing', 'stage', 'staging', 'prod', 'production', 'beta', 'alpha', 'demo', 'sample', 'samples', 'preview', 'localhost', 'local',
  'ops', 'op', 'console', 'dashboard', 'panel', 'manage', 'manager', 'system', 'sys', 'status', 'health', 'metrics', 'monitor', 'log', 'logs',
  'auth', 'login', 'logout', 'signin', 'signup', 'register', 'account', 'accounts', 'user', 'users', 'me', 'my', 'profile', 'session', 'sessions', 'oauth', 'sso', 'id',
  'pay', 'payment', 'payments', 'checkout', 'order', 'orders', 'billing', 'invoice', 'refund', 'refunds', 'wallet', 'cashier', 'shop', 'store',
  'help', 'support', 'kefu', 'service', 'contact', 'about', 'legal', 'terms', 'privacy', 'security', 'secure', 'abuse', 'report', 'feedback',
  'pkusi', 'hark', 'workbuddy', 'official', 'guanfang', 'verify', 'verified', 'notice', 'notify', 'news', 'g', 's', 'play', 'player', 'share',
  'wechat', 'weixin', 'wx', 'qq', 'alipay', 'zhifubao', 'taobao', 'tmall', 'jd', 'douyin', 'tiktok', 'bilibili', 'weibo', 'apple', 'icloud', 'google', 'gmail',
  'microsoft', 'cloudflare', 'aliyun', 'tencent', 'baidu', 'bank', 'icbc', 'paypal',
]);

/** minimal profanity / impersonation blocklist: substring match after removing hyphens (keep it short and obvious) */
export const BLOCKED_SUBSTRINGS = [
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'porn', 'sex', 'nigger', 'nigga', 'rape', 'nazi',
  'caonima', 'cnm', 'nmsl', 'shabi', 'jiba',
  'official', 'kefu', 'customerservice', 'support', 'admin', 'pkusi', 'wechatpay', 'weixinpay', 'alipay', 'zhifubao', 'refund', 'tuikuan', 'verify', 'login', 'password',
];

/** lower-case + trim; does not "fix" other characters (the user sees exactly what is wrong) */
export const normalizeSlug = (s) => String(s ?? '').trim().toLowerCase();

/**
 * @returns {{ok:true, slug:string} | {ok:false, slug:string, reason:'length'|'charset'|'hyphen'|'reserved'|'blocked', message:string}}
 */
export function validateSlug(input) {
  const slug = normalizeSlug(input);
  const bad = (reason, message) => ({ ok: false, slug, reason, message });
  if (slug.length < SLUG_MIN || slug.length > SLUG_MAX) return bad('length', `地址需要 ${SLUG_MIN}–${SLUG_MAX} 个字符`);
  if (!/^[a-z0-9-]+$/.test(slug)) return bad('charset', '只能使用小写英文字母、数字和连字符 -');
  if (slug.startsWith('-') || slug.endsWith('-') || slug.includes('--')) return bad('hyphen', '连字符不能在开头、结尾，也不能连续出现');
  if (/^xn-/.test(slug) || /^\d+$/.test(slug)) return bad('reserved', '这个地址保留不用，请换一个');
  if (RESERVED.has(slug)) return bad('reserved', '这个地址保留给网站自己使用，请换一个');
  const flat = slug.replace(/-/g, '');
  if (RESERVED.has(flat) && flat.length > 3) return bad('reserved', '这个地址保留给网站自己使用，请换一个');
  if (BLOCKED_SUBSTRINGS.some((w) => flat.includes(w))) return bad('blocked', '这个地址包含不能使用的词，请换一个');
  return { ok: true, slug };
}

/**
 * Host header → slug when the host is exactly one label under the gift subdomain base.
 *   slugFromHost('xiaoman.gift.pkusi.com', 'gift.pkusi.com') === 'xiaoman'
 *   slugFromHost('a.b.gift.pkusi.com', …) === null ; slugFromHost('gift.pkusi.com', …) === null ; port is ignored
 */
export function slugFromHost(host, base) {
  if (!host || !base) return null;
  let h = String(host).trim().toLowerCase();
  if (h.startsWith('[')) return null; // IPv6 literal
  h = h.replace(/:\d+$/, '').replace(/\.$/, '');
  const b = String(base).toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!h.endsWith(`.${b}`)) return null;
  const label = h.slice(0, -(b.length + 1));
  if (!label || label.includes('.')) return null;
  return label;
}
