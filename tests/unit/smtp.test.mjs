// SMTP client against a local fake SMTP server (implicit TLS, STARTTLS, AUTH PLAIN/LOGIN, failures, timeout) + mail-test CLI.
//   node --test tests/unit/smtp.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import * as cp from 'node:child_process'; const { spawnSync } = cp; import { fileURLToPath } from 'node:url';
import { smtpSend, encodeHeaderWord, buildMessage, parseAddress } from '../../apps/api/src/smtp.mjs';
import { parseEnvFile } from '../../apps/api/src/mail-test.mjs';
import { makeCert, startFakeSmtp, decodeWords, header } from '../lib/fake-smtp.mjs';

const WP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const USER = 'bran@pkusi.com', PASS = 'abcdwxyzefghijkl';
const FROM = '我记忆里的可爱的你 <bran@pkusi.com>';
let cert;
before(() => { cert = makeCert(); });
after(() => fs.rmSync(cert.dir, { recursive: true, force: true }));
const cfg = (port, extra = {}) => ({ host: 'localhost', port, secure: true, user: USER, pass: PASS, from: FROM, timeoutMs: 5000, tls: { ca: cert.cert }, ...extra });
const decodeB64Part = (raw, type) => { const i = raw.indexOf(`Content-Type: ${type}`); const body = raw.slice(raw.indexOf('\r\n\r\n', i) + 4).split(/\r\n--|\r\n\r\n/)[0]; return Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8'); };

test('implicit TLS (465 style) + AUTH PLAIN: delivered, UTF-8 subject, From name, text + html, dot-stuffing', async () => {
  const srv = await startFakeSmtp({ mode: 'implicit', cert, user: USER, pass: PASS });
  try {
    const text = '你好！\n.这一行以点开头\n第三行';
    const r = await smtpSend(cfg(srv.port), { to: 'friend@example.test', subject: '「我记忆里的可爱的你」验证码 123456', text, html: '<p>你好 <b>朋友</b></p>' });
    assert.equal(r.delivered, true); assert.match(r.messageId, /^<[0-9a-f]+@pkusi\.com>$/);
    assert.equal(srv.messages.length, 1);
    const m = srv.messages[0];
    assert.equal(m.authMech, 'PLAIN'); assert.equal(m.from, '<bran@pkusi.com>'); assert.equal(m.to, '<friend@example.test>');
    assert.equal(decodeWords(header(m.data, 'Subject')), '「我记忆里的可爱的你」验证码 123456');
    assert.equal(decodeWords(header(m.data, 'From')), '我记忆里的可爱的你 <bran@pkusi.com>');
    assert.match(header(m.data, 'Content-Type'), /multipart\/alternative/);
    assert.equal(decodeB64Part(m.data, 'text/plain'), text);
    assert.equal(decodeB64Part(m.data, 'text/html'), '<p>你好 <b>朋友</b></p>');
    assert.ok(!m.data.includes(PASS));
  } finally { await srv.close(); }
});

test('AUTH LOGIN when the server only offers LOGIN; plain text only body', async () => {
  const srv = await startFakeSmtp({ mode: 'implicit', cert, user: USER, pass: PASS, mechs: ['LOGIN'] });
  try {
    await smtpSend(cfg(srv.port), { to: 'a@example.test', subject: 'ascii subject', text: 'hello' });
    assert.equal(srv.messages[0].authMech, 'LOGIN');
    assert.equal(header(srv.messages[0].data, 'Subject'), 'ascii subject');
    assert.match(header(srv.messages[0].data, 'Content-Type'), /text\/plain; charset=UTF-8/);
  } finally { await srv.close(); }
});

test('STARTTLS on a plain port (587 style); refuses to send credentials when STARTTLS is missing', async () => {
  const srv = await startFakeSmtp({ mode: 'starttls', cert, user: USER, pass: PASS });
  try { const r = await smtpSend(cfg(srv.port, { secure: false }), { to: 'a@example.test', subject: 's', text: 't' }); assert.equal(r.delivered, true); assert.equal(srv.messages.length, 1); }
  finally { await srv.close(); }
  const bare = await startFakeSmtp({ mode: 'plain-no-tls', cert, user: USER, pass: PASS });
  try { await assert.rejects(smtpSend(cfg(bare.port, { secure: false }), { to: 'a@example.test', subject: 's', text: 't' }), (e) => e.stage === 'starttls'); assert.equal(bare.messages.length, 0); }
  finally { await bare.close(); }
});

test('wrong password → SmtpError stage auth 535; error text never contains the password or its base64', async () => {
  const srv = await startFakeSmtp({ mode: 'implicit', cert, user: USER, pass: 'the-real-one' });
  try {
    const err = await smtpSend(cfg(srv.port), { to: 'a@example.test', subject: 's', text: 't' }).then(() => null, (e) => e);
    assert.ok(err); assert.equal(err.stage, 'auth'); assert.equal(err.smtpCode, 535);
    const all = `${err.message} ${err.stack}`;
    assert.ok(!all.includes(PASS) && !all.includes(Buffer.from(PASS).toString('base64')) && !all.includes(Buffer.from(`\0${USER}\0${PASS}`).toString('base64')));
    assert.equal(srv.messages.length, 0);
  } finally { await srv.close(); }
});

test('timeout: server accepts but never greets → rejects within the timeout', async () => {
  const srv = await startFakeSmtp({ mode: 'implicit', cert, user: USER, pass: PASS, silent: true });
  try {
    const t0 = Date.now();
    await assert.rejects(smtpSend(cfg(srv.port, { timeoutMs: 800 }), { to: 'a@example.test', subject: 's', text: 't' }), (e) => e.stage === 'timeout');
    assert.ok(Date.now() - t0 < 3000);
  } finally { await srv.close(); }
});

test('untrusted certificate is refused (no silent TLS downgrade)', async () => {
  const srv = await startFakeSmtp({ mode: 'implicit', cert, user: USER, pass: PASS });
  try { await assert.rejects(smtpSend(cfg(srv.port, { tls: {} }), { to: 'a@example.test', subject: 's', text: 't' })); assert.equal(srv.messages.length, 0); }
  finally { await srv.close(); }
});

test('header injection is impossible: CR/LF in subject is flattened, bad recipient rejected before connecting', async () => {
  const { raw } = buildMessage({ from: FROM, to: 'a@example.test', subject: 'hi\r\nBcc: evil@x.test', text: 't' });
  assert.ok(!/^Bcc:/mi.test(raw.split('\r\n\r\n')[0]));
  await assert.rejects(smtpSend(cfg(1), { to: 'a@x.test>\r\nRCPT TO:<b@x.test', subject: 's', text: 't' }), (e) => e.stage === 'config');
});

test('RFC 2047: long Chinese subject → encoded words ≤ 75 chars, never splitting a character', () => {
  const s = '「我记忆里的可爱的你」'.repeat(8);
  const enc = encodeHeaderWord(s);
  for (const w of enc.split('\r\n ')) assert.ok(w.length <= 75, `${w.length}`);
  assert.equal(decodeWords(enc), s);
  assert.equal(encodeHeaderWord('plain ascii'), 'plain ascii');
  assert.deepEqual(parseAddress(FROM), { name: '我记忆里的可爱的你', address: 'bran@pkusi.com' });
});

test('env-file parser: quotes, comments, export', () => {
  const e = parseEnvFile('# c\nexport MAILER=smtp\nSMTP_FROM="我记忆里的可爱的你 <bran@pkusi.com>"\nSMTP_PASS=abc # trailing\nX=\'q\'\n');
  assert.equal(e.MAILER, 'smtp'); assert.equal(e.SMTP_FROM, '我记忆里的可爱的你 <bran@pkusi.com>'); assert.equal(e.SMTP_PASS, 'abc'); assert.equal(e.X, 'q');
});

test('mail-test CLI: uses the env file, prints only OK / FAILED, never the password', async () => {
  const srv = await startFakeSmtp({ mode: 'implicit', cert, user: USER, pass: PASS });
  const envFile = path.join(cert.dir, 'gift-site.env');
  const run = (pass) => {
    fs.writeFileSync(envFile, `MAILER=smtp\nSMTP_HOST=127.0.0.1\nSMTP_PORT=${srv.port}\nSMTP_SECURE=1\nSMTP_USER=${USER}\nSMTP_PASS=${pass}\nSMTP_FROM="${FROM}"\nSMTP_TIMEOUT_MS=5000\n`);
    return new Promise((res) => { const p = cp.spawn(process.execPath, [path.join(WP, 'apps/api/src/mail-test.mjs'), 'me@example.test', '--env', envFile], { env: { ...process.env, NODE_EXTRA_CA_CERTS: cert.certFile } }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => res({ code, out })); });
  };
  try {
    const ok = await run(PASS);
    assert.equal(ok.code, 0, ok.out); assert.match(ok.out, /^OK: /m); assert.ok(!ok.out.includes(PASS));
    assert.equal(srv.messages.length, 1); assert.equal(decodeWords(header(srv.messages[0].data, 'Subject')), '「我记忆里的可爱的你」邮件测试');
    const bad = await run('wrong-password-xyz');
    assert.equal(bad.code, 1); assert.match(bad.out, /^FAILED: \[auth\]/m); assert.ok(!bad.out.includes('wrong-password-xyz'));
  } finally { await srv.close(); }
  void spawnSync;
});


