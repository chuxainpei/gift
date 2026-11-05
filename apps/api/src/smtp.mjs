// Minimal, dependency-free SMTP submission client (node:net + node:tls).
//   implicit TLS (port 465, default) or STARTTLS (587) · EHLO · AUTH PLAIN / AUTH LOGIN · UTF-8 subject (RFC 2047)
//   · text/plain + text/html (multipart/alternative, base64) · dot-stuffing · overall timeout · secrets never in errors.
// Target: Google Workspace (smtp.gmail.com:465, user bran@pkusi.com, app password).
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';

const CRLF = '\r\n';
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
const wrap76 = (s) => s.replace(/.{76}(?=.)/g, `$&${CRLF}`);
const EMAIL_RE = /^[^\s@<>"(),;:\\\[\]]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;
export const isEmail = (s) => EMAIL_RE.test(String(s ?? ''));

/** RFC 2047 encoded-word(s) for a header value; ASCII-safe values are returned unchanged. */
export function encodeHeaderWord(value) {
  const s = String(value ?? '').replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(s) && !s.includes('=?')) return s;
  // ≤ 45 UTF-8 bytes per word → 60 base64 chars → 72-char encoded-word (limit 75); never split a character
  const words = []; let cur = [];
  let curLen = 0;
  for (const ch of s) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (curLen + n > 45) { words.push(cur.join('')); cur = []; curLen = 0; }
    cur.push(ch); curLen += n;
  }
  if (cur.length) words.push(cur.join(''));
  return words.map((w) => `=?UTF-8?B?${b64(w)}?=`).join(`${CRLF} `);
}

/** "Name <addr@x>" | "addr@x" → {name, address} */
export function parseAddress(s) {
  const str = String(s ?? '').trim();
  const m = str.match(/^(.*?)\s*<([^<>]+)>$/);
  if (m) return { name: m[1].trim().replace(/^"(.*)"$/, '$1'), address: m[2].trim() };
  return { name: '', address: str };
}
export function formatAddress({ name, address }) {
  if (!name) return `<${address}>`;
  const enc = encodeHeaderWord(name);
  const shown = enc === name && /[()<>\[\]:;@\\,."]/.test(name) ? `"${name.replace(/(["\\])/g, '\\$1')}"` : enc;
  return `${shown} <${address}>`;
}

/** full RFC 5322 message (CRLF line endings, not yet dot-stuffed) */
export function buildMessage({ from, to, subject, text, html, date = new Date(), messageId }) {
  const f = parseAddress(from);
  const domain = (f.address.split('@')[1] || 'localhost').replace(/[^A-Za-z0-9.-]/g, '');
  const mid = messageId || `<${crypto.randomBytes(12).toString('hex')}@${domain}>`;
  const headers = [
    `From: ${formatAddress(f)}`, `To: <${to}>`, `Subject: ${encodeHeaderWord(subject)}`, `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: ${mid}`, 'MIME-Version: 1.0', 'Auto-Submitted: auto-generated',
  ];
  const part = (type, body) => [`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', wrap76(b64(body))].join(CRLF);
  let body;
  if (html) {
    const boundary = `=_gift_${crypto.randomBytes(10).toString('hex')}`;
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    body = [`--${boundary}`, part('text/plain', text ?? ''), `--${boundary}`, part('text/html', html), `--${boundary}--`, ''].join(CRLF);
  } else {
    headers.push('Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
    body = wrap76(b64(text ?? '')) + CRLF;
  }
  return { raw: headers.join(CRLF) + CRLF + CRLF + body, messageId: mid };
}
export const dotStuff = (raw) => raw.split(CRLF).map((l) => (l.startsWith('.') ? `.${l}` : l)).join(CRLF);

class SmtpError extends Error { constructor(stage, message, code = null) { super(message); this.name = 'SmtpError'; this.stage = stage; this.smtpCode = code; } }

/**
 * Send one message. Resolves {delivered:true, messageId, response}; rejects SmtpError (message never contains the password).
 * @param {{host:string, port?:number, secure?:boolean, user?:string, pass?:string, from:string, timeoutMs?:number, tls?:object, clientName?:string, requireTls?:boolean}} o
 * @param {{to:string, subject:string, text:string, html?:string}} m
 */
export function smtpSend(o, m) {
  const port = Number(o.port || 465);
  const secure = o.secure ?? port === 465;
  const timeoutMs = o.timeoutMs ?? 20000;
  const from = parseAddress(o.from);
  if (!o.host) return Promise.reject(new SmtpError('config', 'SMTP_HOST missing'));
  if (!isEmail(from.address)) return Promise.reject(new SmtpError('config', 'SMTP_FROM address invalid'));
  if (!isEmail(m.to)) return Promise.reject(new SmtpError('config', 'recipient address invalid'));
  const scrub = (s) => { let t = String(s ?? ''); for (const sec of [o.pass, o.pass && b64(o.pass), o.pass && b64(`\0${o.user}\0${o.pass}`)]) if (sec) t = t.split(sec).join('***'); return t.slice(0, 300); };
  const clientName = o.clientName || from.address.split('@')[1] || 'localhost';
  const { raw, messageId } = buildMessage({ from: o.from, to: m.to, subject: m.subject, text: m.text, html: m.html });

  return new Promise((resolve, reject) => {
    let sock; let buf = ''; let waiter = null; let done = false; const queue = [];
    const finish = (err, val) => {
      if (done) return; done = true; clearTimeout(timer);
      try { sock?.destroy(); } catch { /* ignore */ }
      if (err) reject(err instanceof SmtpError ? Object.assign(err, { message: scrub(err.message) }) : new SmtpError('network', scrub(err.message || String(err)))); else resolve(val);
    };
    const timer = setTimeout(() => finish(new SmtpError('timeout', `SMTP timeout after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
    const onData = (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        queue.push(line);
        if (/^\d{3}(?: |$)/.test(line)) { const lines = queue.splice(0); const res = { code: Number(line.slice(0, 3)), lines: lines.map((l) => l.slice(4)) }; const w = waiter; waiter = null; if (w) w(res); else pending.push(res); }
      }
    };
    const pending = [];
    const read = () => new Promise((res) => { if (pending.length) res(pending.shift()); else waiter = res; });
    const attach = (s) => { s.on('data', onData); s.on('error', (e) => finish(e)); s.on('close', () => finish(new SmtpError('network', 'connection closed by server'))); };
    const cmd = async (stage, line, ok) => {
      if (line != null) sock.write(line + CRLF);
      const r = await read();
      if (!ok.includes(r.code)) throw new SmtpError(stage, `SMTP ${stage} rejected: ${r.code} ${r.lines.join(' ').trim()}`, r.code);
      return r;
    };
    const ehlo = async () => { const r = await cmd('ehlo', `EHLO ${clientName}`, [250]); return r.lines.map((l) => l.toUpperCase()); };

    (async () => {
      sock = secure ? tls.connect({ host: o.host, port, servername: net.isIP(o.host) ? undefined : o.host, ...(o.tls || {}) }) : net.connect({ host: o.host, port });
      attach(sock);
      await cmd('greeting', null, [220]);
      let caps = await ehlo();
      if (!secure) {
        if (caps.some((c) => c.startsWith('STARTTLS'))) {
          await cmd('starttls', 'STARTTLS', [220]);
          sock.removeAllListeners('data'); sock.removeAllListeners('close'); sock.removeAllListeners('error');
          const raw0 = sock;
          sock = await new Promise((res, rej) => { const t = tls.connect({ socket: raw0, servername: net.isIP(o.host) ? undefined : o.host, ...(o.tls || {}) }, () => res(t)); t.once('error', rej); });
          attach(sock);
          caps = await ehlo();
        } else if (o.requireTls !== false) throw new SmtpError('starttls', 'server does not offer STARTTLS; refusing to send credentials in clear text');
      }
      if (o.user) {
        const auth = (caps.find((c) => c.startsWith('AUTH')) || '').split(/[\s=]+/).slice(1);
        if (auth.includes('PLAIN')) await cmd('auth', `AUTH PLAIN ${b64(`\0${o.user}\0${o.pass ?? ''}`)}`, [235]);
        else if (auth.includes('LOGIN')) { await cmd('auth', 'AUTH LOGIN', [334]); await cmd('auth', b64(o.user), [334]); await cmd('auth', b64(o.pass ?? ''), [235]); }
        else throw new SmtpError('auth', 'server offers neither AUTH PLAIN nor AUTH LOGIN');
      }
      await cmd('mail-from', `MAIL FROM:<${from.address}>`, [250]);
      await cmd('rcpt-to', `RCPT TO:<${m.to}>`, [250, 251]);
      await cmd('data', 'DATA', [354]);
      const r = await cmd('data-end', dotStuff(raw) + CRLF + '.', [250]);
      try { sock.write(`QUIT${CRLF}`); } catch { /* ignore */ }
      finish(null, { delivered: true, messageId, response: scrub(`${r.code} ${r.lines.join(' ')}`.trim()) });
    })().catch((e) => finish(e));
  });
}
