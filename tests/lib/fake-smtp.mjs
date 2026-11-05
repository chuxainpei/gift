// Local fake SMTP server for tests: implicit TLS or plain+STARTTLS, AUTH PLAIN/LOGIN, captures DATA. Self-signed cert made with openssl.
import tls from 'node:tls';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function makeCert() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-smtp-'));
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' });
  return { dir, keyFile: key, certFile: cert, key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

/**
 * @param {{mode:'implicit'|'starttls'|'plain-no-tls', cert, user, pass, mechs?:string[], silent?:boolean}} o
 * @returns {Promise<{port:number, messages:Array<{from,to,data,authUser,authMech}>, close:()=>Promise<void>, sessions:number}>}
 */
export function startFakeSmtp(o) {
  const messages = []; const state = { sessions: 0 };
  const mechs = o.mechs ?? ['PLAIN', 'LOGIN'];
  const handle = (sock0, secureFromStart) => {
    state.sessions++;
    if (o.silent) return; // accept and never greet (timeout test)
    let sock = sock0; let secure = secureFromStart; let buf = ''; let mode = 'cmd'; let data = ''; let cur = {}; let loginStep = 0; let loginUser = '';
    const w = (l) => sock.write(l + '\r\n');
    const ehlo = () => { const caps = ['250-fake.local hello', '250-8BITMIME', '250-SIZE 35882577']; if (!secure && o.mode === 'starttls') caps.push('250-STARTTLS'); if (secure || o.mode === 'plain-no-tls') caps.push(`250-AUTH ${mechs.join(' ')}`); caps.push('250 SMTPUTF8'); sock.write(caps.join('\r\n') + '\r\n'); };
    const authOk = (u, p, mech) => { if (u === o.user && p === o.pass) { cur.authUser = u; cur.authMech = mech; w('235 2.7.0 Accepted'); } else w('535 5.7.8 Username and Password not accepted'); };
    const onLine = (line) => {
      if (mode === 'login-user') { loginUser = Buffer.from(line, 'base64').toString(); mode = 'login-pass'; w('334 UGFzc3dvcmQ6'); return; }
      if (mode === 'login-pass') { mode = 'cmd'; authOk(loginUser, Buffer.from(line, 'base64').toString(), 'LOGIN'); return; }
      const up = line.toUpperCase();
      if (up.startsWith('EHLO') || up.startsWith('HELO')) return ehlo();
      if (up === 'STARTTLS') {
        w('220 2.0.0 Ready to start TLS');
        sock.removeAllListeners('data');
        const t = new tls.TLSSocket(sock, { isServer: true, key: o.cert.key, cert: o.cert.cert });
        sock = t; secure = true; t.on('data', onData); t.on('error', () => {});
        return;
      }
      if (up.startsWith('AUTH PLAIN')) { const parts = Buffer.from(line.slice(11).trim(), 'base64').toString().split('\0'); return authOk(parts[1], parts[2], 'PLAIN'); }
      if (up === 'AUTH LOGIN') { mode = 'login-user'; return w('334 VXNlcm5hbWU6'); }
      if (up.startsWith('MAIL FROM:')) { if (!cur.authUser) return w('530 5.7.0 Authentication Required'); cur.from = line.slice(10).trim(); return w('250 2.1.0 OK'); }
      if (up.startsWith('RCPT TO:')) { cur.to = line.slice(8).trim(); return w('250 2.1.5 OK'); }
      if (up === 'DATA') { mode = 'data'; data = ''; return w('354 Go ahead'); }
      if (up === 'QUIT') { w('221 2.0.0 closing'); return sock.end(); }
      return w('502 5.5.1 Unrecognized command');
    };
    const onData = (d) => {
      buf += d.toString('utf8');
      while (true) {
        if (mode === 'data') {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          data += buf.slice(0, end); buf = buf.slice(end + 5);
          messages.push({ ...cur, data: data.split('\r\n').map((l) => (l.startsWith('..') ? l.slice(1) : l)).join('\r\n') });
          mode = 'cmd'; w('250 2.0.0 OK queued as fake'); continue;
        }
        const i = buf.indexOf('\r\n'); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2); onLine(line);
      }
    };
    sock.on('data', onData); sock.on('error', () => {});
    w('220 fake.local ESMTP ready');
  };
  const server = o.mode === 'implicit' ? tls.createServer({ key: o.cert.key, cert: o.cert.cert }, (s) => handle(s, true)) : net.createServer((s) => handle(s, false));
  const sockets = new Set(); server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  return new Promise((res) => server.listen(0, '127.0.0.1', () => res({ port: server.address().port, messages, get sessions() { return state.sessions; },
    close: () => new Promise((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); }) })));
}

/** decode RFC 2047 B-encoded words in a header value */
export const decodeWords = (v) => String(v).replace(/\?=\s+=\?/g, '?==?').replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
/** header lookup in a raw message (unfolds continuation lines) */
export function header(raw, name) { const head = raw.split('\r\n\r\n')[0].replace(/\r\n[ \t]/g, ' '); const m = head.match(new RegExp(`^${name}:\\s*(.*)$`, 'mi')); return m ? m[1] : null; }
