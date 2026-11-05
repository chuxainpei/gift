// Tiny API client with a cookie jar, used by the API tests (no browser).
import crypto from 'node:crypto';
export class Client {
  constructor(base) { this.base = base.replace(/\/$/, ''); this.jar = new Map(); this.csrf = null; this.log = []; }
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  async raw(method, path, { body, headers = {}, rawBody } = {}) {
    const h = { ...headers };
    if (this.jar.size) h.cookie = this.cookieHeader();
    if (this.csrf && method !== 'GET' && !h['x-csrf-token']) h['x-csrf-token'] = this.csrf;
    if (body !== undefined) h['content-type'] = 'application/json';
    const r = await fetch(this.base + path, { method, headers: h, body: rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined), redirect: 'manual' });
    for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i); const v = kv.slice(i + 1); if (/Max-Age=0/.test(c)) this.jar.delete(k); else this.jar.set(k, v); }
    return r;
  }
  async call(method, path, opts = {}) {
    const r = await this.raw(method, path, opts);
    const ct = r.headers.get('content-type') || '';
    const j = ct.includes('json') ? await r.json() : null;
    this.log.push({ method, path: path.replace(/(gift|draft|job|ast|snap|ver)_[a-z0-9]+/g, '$1_…'), status: r.status, code: j?.error?.code ?? null });
    return { status: r.status, body: j, data: j?.data, error: j?.error, headers: r.headers };
  }
  async session() { const r = await this.call('POST', '/api/v1/sessions/anonymous'); this.csrf = r.data.csrfToken; return r; }
  idem() { return { 'idempotency-key': crypto.randomUUID() }; }
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function waitJob(c, jobId, { timeoutMs = 120000, until = ['READY', 'FAILED', 'NEEDS_INPUT'] } = {}) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < timeoutMs) { last = await c.call('GET', `/api/v1/jobs/${jobId}`); if (until.includes(last.data?.state)) return last.data; await sleep(700); }
  throw new Error(`job ${jobId} timeout, last ${JSON.stringify(last?.data)}`);
}
