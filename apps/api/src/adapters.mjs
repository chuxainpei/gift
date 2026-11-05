// External-provider adapters. Only providers that are actually configured are enabled; nothing here fakes success.
import fs from 'node:fs';
import path from 'node:path';
import { smtpSend } from './smtp.mjs';

// ------------------------------------------------------------------ mail (one-time codes, order notices)
export function createMailer(config) {
  if (config.mailer === 'dev' && !config.isProd) {
    // DEV MODE ONLY: no mail is sent. Codes go to DATA_DIR/dev-mailbox.log and are returned to the page in a
    // clearly labelled box. Disabled whenever NODE_ENV=production (config.mjs forces MAILER=disabled there).
    return {
      kind: 'dev', enabled: true, devMode: true,
      async send(to, subject, text) {
        fs.mkdirSync(config.dataDir, { recursive: true });
        fs.appendFileSync(path.join(config.dataDir, 'dev-mailbox.log'), `${new Date().toISOString()} to=${to} subject=${subject}\n${text}\n\n`);
        return { delivered: false, devMode: true };
      },
    };
  }
  if (config.mailer === 'smtp' && smtpConfigured(config.smtp)) {
    return { kind: 'smtp', enabled: true, devMode: false, send: (to, subject, text, html) => smtpSend(config.smtp, { to, subject, text, html }) };
  }
  return { kind: 'disabled', enabled: false, devMode: false, async send() { throw Object.assign(new Error('mail provider not configured'), { code: 'CAPABILITY_UNAVAILABLE' }); } };
}
export const smtpConfigured = (s) => !!(s && s.host && s.user && s.pass && s.from);

// ------------------------------------------------------------------ payments (H4)
// Channel-API payments (WeChat Pay / Alipay merchant APIs with signed callbacks) are NOT configured, so
// POST /payments/{channel}/notify keeps answering CAPABILITY_UNAVAILABLE. The only payment path is the manual
// "二维码商户转账" flow in payments.mjs (static collection QR + reference code + human confirmation by ADMIN_TOKEN).
export const channelPayments = { enabled: false, reason: '没有接入微信支付/支付宝商户 API 回调；只支持人工核对的二维码转账' };

// ------------------------------------------------------------------ photo characters (H2) — interface only
// A provider must implement generateCharacter({referenceAssetIds, features}) → {sheet48x96, portrait64x72, costId, vendorVersion}.
// Not configured: free trials never call it and photoCharactersEnabled=false.
export const photoCharacters = { enabled: false, provider: null, reason: '照片角色供应商未配置，未完成 20 组授权素材验证' };

