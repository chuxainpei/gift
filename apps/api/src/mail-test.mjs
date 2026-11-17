#!/usr/bin/env node
// Send ONE test mail with the SMTP settings from the env file and print only success / failure (never the password).
//   cd /opt/gift-site/current && /opt/gift-site/runtime/node/bin/node apps/api/src/mail-test.mjs you@example.com
//   options: --env <file>   (default: $GIFT_ENV_FILE, else /opt/gift-site/gift-site.env, else ./gift-site.env)
// Exit code 0 = the server accepted the message (250), 1 = failed, 2 = usage / config error.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { smtpSend, isEmail } from './smtp.mjs';

/** KEY=VALUE env-file parser (systemd EnvironmentFile subset: comments, blank lines, optional "..." or '...' quoting) */
export function parseEnvFile(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^"(.*)"$/.test(v)) v = v.slice(1, -1).replace(/\\(["\\$`])/g, '$1');
    else if (/^'(.*)'$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const ei = argv.indexOf('--env');
  const envPath = ei >= 0 ? argv[ei + 1] : process.env.GIFT_ENV_FILE || ['/opt/gift-site/gift-site.env', './gift-site.env'].find((f) => fs.existsSync(f));
  const to = argv.filter((a, i) => !(ei >= 0 && (i === ei || i === ei + 1)))[0];
  if (!to || !isEmail(to)) { console.log('FAILED: usage: node apps/api/src/mail-test.mjs <to-address> [--env /opt/gift-site/gift-site.env]'); return 2; }
  let env = {};
  if (envPath) {
    try { env = parseEnvFile(fs.readFileSync(envPath, 'utf8')); }
    catch (e) { console.log(`FAILED: cannot read env file ${envPath} (${e.code || 'error'}) — run as root or as the giftsite user`); return 2; }
  }
  const pick = (k) => env[k] ?? process.env[k] ?? '';
  const cfg = { host: pick('SMTP_HOST'), port: Number(pick('SMTP_PORT') || 465), user: pick('SMTP_USER'), pass: pick('SMTP_PASS'), from: pick('SMTP_FROM'),
    secure: pick('SMTP_SECURE') === '' ? undefined : ['1', 'true', 'yes', 'on'].includes(pick('SMTP_SECURE').toLowerCase()), timeoutMs: Number(pick('SMTP_TIMEOUT_MS') || 20000) };
  const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'].filter((k) => !pick(k));
  if (missing.length) { console.log(`FAILED: missing ${missing.join(', ')} in ${envPath || 'environment'} (use deploy/set-smtp.sh)`); return 2; }
  if (pick('MAILER') !== 'smtp') console.log(`note: MAILER=${pick('MAILER') || '(unset)'} — the site will not send mail until MAILER=smtp`);
  const t0 = Date.now();
  try {
    const r = await smtpSend(cfg, { to, subject: '「我记忆里的可爱的你」邮件测试', text: `这是一封测试邮件，说明网站可以通过 ${cfg.host} 发信。\n发送时间 ${new Date().toISOString()}\n如果不是你本人操作，请忽略。`,
      html: `<p>这是一封<b>测试邮件</b>，说明网站可以通过 ${cfg.host} 发信。</p><p style="color:#888">发送时间 ${new Date().toISOString()}</p>` });
    console.log(`OK: ${cfg.host}:${cfg.port} accepted the test mail for ${to} as ${cfg.user} in ${Date.now() - t0} ms (${r.response.slice(0, 80)})`);
    return 0;
  } catch (e) {
    console.log(`FAILED: ${e.stage ? `[${e.stage}] ` : ''}${e.message}`);
    if (e.smtpCode === 535) console.log('hint: 535 = username/app password not accepted. Use a Google app password for bran@pkusi.com (2-Step Verification must be on).');
    if (e.smtpCode === 534) console.log('hint: 534 = Google wants an app password (normal account password refused). Create one at myaccount.google.com/apppasswords for bran@pkusi.com; the Workspace admin must allow it.');
    return 1;
  }
}
const isMain = (() => { try { return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]); } catch { return false; } })();
if (isMain) main().then((c) => process.exit(c));
