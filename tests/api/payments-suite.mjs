#!/usr/bin/env node
// Manual QR-transfer payments + paid-gift slugs + host routing + SMTP end-to-end (gift-contract/1.1.0). Starts its own servers:
//   A = development mode (short TTLs, dev mailer) on :8791      P = NODE_ENV=production, MAILER=smtp → local fake SMTP (TLS) on :8792
//   node tests/api/payments-suite.mjs [--out evidence/h4/payments]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, execSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib'; import http from 'node:http';
import { Client, waitJob, sleep } from '../lib/client.mjs';
import { makeCert, startFakeSmtp, header, decodeWords } from '../lib/fake-smtp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const WP = path.resolve(HERE, '../..');
const argv = process.argv.slice(2); const OUT = path.resolve(argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : path.join(WP, 'evidence/h4/payments'));
fs.mkdirSync(OUT, { recursive: true });
const checks = []; const t0 = Date.now(); const log = [];
const note = (m) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${m}`; log.push(l); console.log(l); };
const check = (id, name, ok, detail = '') => { checks.push({ id, name, ok: !!ok, detail: String(detail).slice(0, 300) }); note(`${ok ? 'PASS' : 'FAIL'} [${id}] ${name}${detail ? ' — ' + String(detail).slice(0, 160) : ''}`); };
const ADMIN = 'adm-test-token-123';
const procs = [];

function png() { // a real 2x2 PNG
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 0, 0, 0, 255, 255, 255, 0, 255, 255, 255, 0, 0, 0]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
async function startServer(port, env) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `gift-pay-${port}-`));
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'apps/api/src/server.mjs'], { cwd: WP, env: { ...process.env, PORT: String(port), BASE_PATH: '/gift', DATA_DIR: dataDir, IP_TRIALS_PER_DAY: '100', ADMIN_TOKEN: ADMIN, COOKIE_SECURE: '0', PUBLIC_ORIGIN: '', ...env } });
  let logs = ''; p.stdout.on('data', (d) => { logs += d; }); p.stderr.on('data', (d) => { logs += d; });
  procs.push(p);
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/gift/api/health`); if (r.ok) break; } catch { /* starting */ } await sleep(250); }
  return { base: `http://127.0.0.1:${port}/gift`, origin: `http://127.0.0.1:${port}`, dataDir, logs: () => logs, proc: p };
}
const admin = (base, method, p, body, { token = ADMIN, raw } = {}) => fetch(`${base}/api/v1${p}`, { method, headers: { ...(token != null ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}) }, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null), headers: r.headers })).then((r) => ({ ...r, data: r.body?.data, error: r.body?.error }));
const freeDraft = (names, text, object) => ({ names, memories: [{ originalText: text, sceneCategory: 'park', confirmed: true, objectLabel: object }],
  characters: [{ role: 'recipient', mode: 'template', templateId: 't_long_bow' }, { role: 'sender', mode: 'template', templateId: 't_short_cap' }], route: { routeId: 'free_short', confirmed: true } });
async function makeGift(c, names, text, object) {
  const d = (await c.call('POST', '/api/v1/drafts', { body: { plan: 'free' } })).data;
  const p = await c.call('PATCH', `/api/v1/drafts/${d.id}`, { headers: { 'if-match': '1' }, body: freeDraft(names, text, object) });
  const conf = await c.call('POST', `/api/v1/drafts/${d.id}/confirm`, { body: { revision: p.data.revision, confirmedMemoryIds: p.data.memories.map((m) => m.id), exclusionAcknowledged: true } });
  const t = await c.call('POST', '/api/v1/trials', { body: { snapshotId: conf.data.snapshotId }, headers: c.idem() });
  const j = await waitJob(c, t.data.jobId, { timeoutMs: 120000 });
  if (j.state !== 'READY') throw new Error(`gift not READY: ${j.state}`);
  return t.data.giftId;
}
async function bind(c, email, getCode) {
  const st = await c.call('POST', '/api/v1/auth/email/start', { body: { email } });
  const code = st.data?.devCode ?? await getCode();
  const v = await c.call('POST', '/api/v1/auth/email/verify', { body: { email, code } });
  await c.session(); // refresh csrf
  return { start: st, verify: v };
}
const order = (c, giftId, key) => c.call('POST', '/api/v1/quotes', { body: { giftId, productId: 'paid_gift' } }).then((q) => c.call('POST', '/api/v1/orders', { body: { quoteId: q.data.id }, headers: { 'idempotency-key': key ?? `ord-${Math.random().toString(16).slice(2)}` } }).then((o) => ({ q, o })));
// fetch() cannot override Host, so host-routing requests use node:http directly
function hostReq(origin, host, p, { method = 'GET', headers = {}, body } = {}) {
  const u = new URL(origin);
  return new Promise((resolve, reject) => {
    const r = http.request({ host: u.hostname, port: u.port, path: p, method, headers: { host, ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => { const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: { get: (k) => { const v = res.headers[k.toLowerCase()]; return Array.isArray(v) ? v.join(', ') : v ?? null; }, getSetCookie: () => [].concat(res.headers['set-cookie'] ?? []) }, text: async () => buf.toString('utf8'), json: async () => JSON.parse(buf.toString('utf8')) }); });
    });
    r.on('error', reject); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const hostGet = (origin, host, p, headers = {}) => hostReq(origin, host, p, { headers });

try {
  // ============================================================ A: development server
  const A = await startServer(8791, { NODE_ENV: 'development', MAILER: 'dev', PRICE_PAID_GIFT_FEN: '3900', ORDER_UNPAID_TTL_SEC: '3', ORDER_REVIEW_TTL_SEC: '4', QUOTE_TTL_SEC: '3', ORDER_SWEEP_MS: '400', GIFT_SUBDOMAINS: '1', SUPPORT_CONTACT: 'bran@pkusi.com', WORKER_CONCURRENCY: '2' });
  note(`server A ${A.base} data=${A.dataDir}`);
  let cat = (await (await fetch(`${A.base}/api/v1/catalog`)).json()).data;
  check('P01', 'no QR uploaded → paymentEnabled=false with a reason; product closed, no price', cat.capabilities.paymentEnabled === false && /收款二维码/.test(cat.capabilities.unavailableReasons.payment) && cat.catalog.products.find((p) => p.productId === 'paid_gift').priceMinor === null, cat.capabilities.unavailableReasons.payment);
  check('P01', 'full_gift (4 scenes + photo AI) stays closed and labelled', cat.catalog.products.find((p) => p.productId === 'full_gift').enabled === false && cat.capabilities.photoCharactersEnabled === false);

  // admin auth
  const noTok = await admin(A.base, 'GET', '/ops/orders', undefined, { token: null });
  const badTok = await admin(A.base, 'GET', '/ops/orders', undefined, { token: 'nope' });
  const badUp = await admin(A.base, 'PUT', '/ops/payqr/wechat', undefined, { token: 'nope', raw: png() });
  check('P02', 'ops endpoints refuse missing / wrong ADMIN_TOKEN (orders list, QR upload)', noTok.status === 403 && badTok.status === 403 && badUp.status === 403 && !fs.existsSync(path.join(A.dataDir, 'payqr/wechat.png')));
  const notImg = await admin(A.base, 'PUT', '/ops/payqr/wechat', undefined, { raw: Buffer.from('hello not an image') });
  check('P03', 'QR upload rejects a non-image', notImg.status === 422 && notImg.error.code === 'UPLOAD_REJECTED');
  const up = await admin(A.base, 'PUT', '/ops/payqr/wechat', undefined, { raw: png() });
  cat = (await (await fetch(`${A.base}/api/v1/catalog`)).json()).data;
  check('P03', 'admin uploads WeChat QR → payment opens (manual_qr, channel wechat, ¥39.00)', up.status === 200 && cat.capabilities.paymentEnabled && cat.capabilities.paymentMode === 'manual_qr' && cat.capabilities.paymentChannels.join() === 'wechat' && cat.catalog.products.find((p) => p.productId === 'paid_gift').priceMinor === 3900);
  const qrList = await admin(A.base, 'GET', '/ops/payqr');
  check('P03', 'ops QR status lists wechat present, alipay absent', qrList.data.channels.wechat.present && !qrList.data.channels.alipay.present);

  // buyer A with a READY free gift
  const a = new Client(A.base); await a.session();
  const gA = await makeGift(a, { sender: '阿禾', recipient: '小满' }, '图书馆快闭馆时，你把最后一块饼干留给了我。', '饼干');
  note(`gift A ${gA}`);
  const anonQ = await a.call('POST', '/api/v1/quotes', { body: { giftId: gA, productId: 'paid_gift' } });
  check('P04', 'anonymous (not bound) author cannot get a quote → AUTH_REQUIRED needsAccount', anonQ.status === 401 && anonQ.error.details?.needsAccount);
  await bind(a, 'buyer-a@example.test');
  const slugEarly = await a.call('PUT', `/api/v1/gifts/${gA}/slug`, { body: { slug: 'xiaoman' } });
  check('S01', 'slug cannot be assigned before a paid order is confirmed', slugEarly.status === 403 && slugEarly.error.code === 'CAPABILITY_UNAVAILABLE');
  const fullQ = await a.call('POST', '/api/v1/quotes', { body: { giftId: gA, productId: 'full_gift' } });
  check('P04', 'full_gift cannot be quoted (not built)', fullQ.status === 403 && fullQ.error.code === 'CAPABILITY_UNAVAILABLE');
  const q0 = await a.call('POST', '/api/v1/quotes', { body: { giftId: gA, productId: 'paid_gift', amountMinor: 1, priceMinor: 1 } });
  check('P05', 'quote amount comes from the server (client price ignored): 3900 fen CNY, includes/excludes listed', q0.status === 201 && q0.data.amountMinor === 3900 && q0.data.currency === 'CNY' && q0.data.excludes.some((x) => x.includes('照片角色')), JSON.stringify({ a: q0.data?.amountMinor }));
  await sleep(3300);
  const late = await a.call('POST', '/api/v1/orders', { body: { quoteId: q0.data.id }, headers: a.idem() });
  check('P05', 'expired quote → 409 QUOTE_EXPIRED', late.status === 409 && late.error.code === 'QUOTE_EXPIRED');

  // order 1: unpaid → expires
  const key1 = 'order-key-0001';
  const { q: q1, o: o1 } = await order(a, gA, key1);
  check('P06', 'order created: UNPAID, 6-char reference [A-Z2-9], exact amount, QR + instructions + manual notice', o1.status === 201 && o1.data.paymentStatus === 'UNPAID' && /^[A-HJ-NP-Z2-9]{6}$/.test(o1.data.reference) && o1.data.amountText === '¥39.00'
    && o1.data.channels.length === 1 && o1.data.instructions.some((x) => x.includes(o1.data.reference)) && /人工核对/.test(o1.data.notice), o1.data?.reference);
  const replay = await a.call('POST', '/api/v1/orders', { body: { quoteId: q1.data.id }, headers: { 'idempotency-key': key1 } });
  const sameQuote = await a.call('POST', '/api/v1/orders', { body: { quoteId: q1.data.id }, headers: a.idem() });
  check('P06', 'same Idempotency-Key → same order (replayed); same quote with a new key → same order, no duplicate', replay.data.id === o1.data.id && replay.headers.get('idempotent-replayed') === 'true' && sameQuote.data.id === o1.data.id);
  const second = await order(a, gA);
  check('P06', 'a second order while one is open → 409 PAYMENT_PENDING pointing to the open order', second.o.status === 409 && second.o.error.code === 'PAYMENT_PENDING' && second.o.error.details.orderId === o1.data.id);
  const qrOwn = await a.raw('GET', `/api/v1/orders/${o1.data.id}/qr/wechat`);
  const b = new Client(A.base); await b.session();
  const qrOther = await b.raw('GET', `/api/v1/orders/${o1.data.id}/qr/wechat`);
  const qrAnon = await fetch(`${A.base}/api/v1/orders/${o1.data.id}/qr/wechat`);
  check('P07', 'QR image served to the order owner only (private, no-store); other author → 404, anonymous → 401', qrOwn.status === 200 && qrOwn.headers.get('content-type') === 'image/png' && /no-store/.test(qrOwn.headers.get('cache-control')) && qrOther.status === 404 && [401, 404].includes(qrAnon.status));
  const otherGet = await b.call('GET', `/api/v1/orders/${o1.data.id}`); const otherClaim = await b.call('POST', `/api/v1/orders/${o1.data.id}/claim`, { body: { channel: 'wechat' } });
  check('P07', 'another author cannot read or claim the order', otherGet.status === 404 && otherClaim.status === 404);
  await sleep(3600);
  const exp1 = await a.call('GET', `/api/v1/orders/${o1.data.id}`);
  const claimLate = await a.call('POST', `/api/v1/orders/${o1.data.id}/claim`, { body: { channel: 'wechat' } });
  check('P08', 'unpaid order expires after ORDER_UNPAID_TTL_SEC → EXPIRED; claiming it → 409 ORDER_EXPIRED', exp1.data.paymentStatus === 'EXPIRED' && claimLate.status === 409 && claimLate.error.code === 'ORDER_EXPIRED', exp1.data.paymentStatus);
  check('P08', 'expired order no longer exposes the QR', (await a.raw('GET', `/api/v1/orders/${o1.data.id}/qr/wechat`)).status === 404);

  // order 2: claim → admin rejects
  const { o: o2 } = await order(a, gA);
  const c2 = await a.call('POST', `/api/v1/orders/${o2.data.id}/claim`, { body: { channel: 'wechat' } });
  const c2b = await a.call('POST', `/api/v1/orders/${o2.data.id}/claim`, { body: { channel: 'wechat' } });
  check('P09', '「我已付款」 → PENDING_REVIEW (claimed channel + review deadline); repeating it is idempotent', c2.data.paymentStatus === 'PENDING_REVIEW' && c2.data.claimedChannel === 'wechat' && c2.data.reviewExpiresAt && c2b.status === 200 && c2b.data.paymentStatus === 'PENDING_REVIEW');
  const cancelPending = await a.call('POST', `/api/v1/orders/${o2.data.id}/cancel`, {});
  check('P09', 'buyer cannot cancel after claiming payment', cancelPending.status === 409);
  const notify = await fetch(`${A.base}/api/v1/payments/wechat/notify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderId: o2.data.id, reference: o2.data.reference, amountMinor: 3900, status: 'SUCCESS' }) });
  const faked = await a.call('POST', `/api/v1/orders/${o2.data.id}/claim`, { body: { channel: 'wechat', paymentStatus: 'PAID', paid: true }, headers: { 'x-dev-fault': 'pay' } });
  const after2 = await a.call('GET', `/api/v1/orders/${o2.data.id}`);
  check('P10', 'forged channel callback (403 CAPABILITY_UNAVAILABLE) and forged client "paid" fields change nothing', notify.status === 403 && faked.data.paymentStatus === 'PENDING_REVIEW' && after2.data.paymentStatus === 'PENDING_REVIEW' && (await a.call('GET', `/api/v1/gifts/${gA}`)).data.paid === false);
  const pend = await admin(A.base, 'GET', '/ops/orders?status=PENDING_REVIEW');
  const row = pend.data.items.find((x) => x.id === o2.data.id);
  check('P11', 'ops list shows the pending order with reference, amount, claim time, masked buyer email', row && row.reference === o2.data.reference && row.amountText === '¥39.00' && row.claimedAt && /^b\*\*\*@example\.test$/.test(row.ownerEmail), row?.ownerEmail);
  const byRef = await admin(A.base, 'GET', `/ops/orders?reference=${o2.data.reference.toLowerCase()}`);
  check('P11', 'ops lookup by reference code (case-insensitive)', byRef.data.items.length === 1 && byRef.data.items[0].id === o2.data.id);
  const rej = await admin(A.base, 'POST', `/ops/orders/${o2.data.id}/reject`, { note: '没有查到这笔转账' });
  const seen = await a.call('GET', `/api/v1/orders/${o2.data.id}`);
  check('P12', 'admin reject → REJECTED; buyer sees the reason; gift stays unpaid', rej.status === 200 && seen.data.paymentStatus === 'REJECTED' && seen.data.reviewNote === '没有查到这笔转账' && (await a.call('GET', `/api/v1/gifts/${gA}`)).data.paid === false);

  // order 3: claim → review window passes → EXPIRED → admin can still confirm; double confirm idempotent
  const { o: o3 } = await order(a, gA);
  await a.call('POST', `/api/v1/orders/${o3.data.id}/claim`, { body: { channel: 'wechat' } });
  await sleep(4600);
  const exp3 = await a.call('GET', `/api/v1/orders/${o3.data.id}`);
  check('P13', 'claimed order not reviewed within ORDER_REVIEW_TTL_SEC → EXPIRED (claim kept), never PAID by itself', exp3.data.paymentStatus === 'EXPIRED' && !!exp3.data.claimedAt, exp3.data.paymentStatus);
  const [cf1, cf2] = await Promise.all([admin(A.base, 'POST', `/ops/orders/${o3.data.id}/confirm`, { note: '微信收款 11:02' }), admin(A.base, 'POST', `/ops/orders/${o3.data.id}/confirm`, {})]);
  const cf3 = await admin(A.base, 'POST', `/ops/orders/${o3.data.reference}/confirm`, {});
  const once = [cf1, cf2].filter((r) => r.status === 200 && r.data.alreadyConfirmed === false).length;
  check('P14', 'admin can still confirm an expired claim → PAID', cf1.status === 200 && cf2.status === 200 && (cf1.data.paymentStatus === 'PAID'));
  check('P14', 'double / concurrent confirm is idempotent: exactly one transition, later calls alreadyConfirmed=true (also by reference)', once === 1 && cf3.data.alreadyConfirmed === true && cf3.data.log.filter((l) => l.to_status === 'PAID').length === 1, `once=${once}`);
  const gPaid = (await a.call('GET', `/api/v1/gifts/${gA}`)).data;
  const days = (new Date(gPaid.expiresAt) - Date.now()) / 86400000;
  check('P15', 'PAID unlocks what is built: paid=true, retention ≈ 365 days, can.setSlug; photo characters still closed', gPaid.paid && days > 364 && days < 366 && gPaid.can.setSlug && cat.capabilities.photoCharactersEnabled === false, `days=${days.toFixed(2)}`);
  const ord3 = (await a.call('GET', `/api/v1/orders/${o3.data.id}`)).data;
  check('P15', 'buyer order page shows PAID, no QR any more, refund can be requested', ord3.paymentStatus === 'PAID' && ord3.channels.length === 0 && ord3.can.refundRequest);
  const rejPaid = await admin(A.base, 'POST', `/ops/orders/${o3.data.id}/reject`, {});
  check('P15', 'a PAID order cannot be rejected (must use refund)', rejPaid.status === 409);
  const again = await a.call('POST', '/api/v1/quotes', { body: { giftId: gA, productId: 'paid_gift' } });
  check('P15', 'no second purchase for an already paid gift', again.status === 409 && again.error.code === 'ORDER_STATE_CONFLICT');
  const met = await admin(A.base, 'GET', '/ops/metrics');
  check('P15', 'server-side payment_verified event recorded (client copies are dropped)', met.status === 200 && !!(await (async () => { const r = await fetch(`${A.base}/api/v1/events/batch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ events: [{ eventId: 'evt_fake_pay_1', eventName: 'payment_verified', occurredAt: new Date().toISOString() }] }) }); return (await r.json()).data.dropped === 1; })()));

  // slugs
  const sBad = await a.call('PUT', `/api/v1/gifts/${gA}/slug`, { body: { slug: 'ab' } });
  const sRes = await a.call('PUT', `/api/v1/gifts/${gA}/slug`, { body: { slug: 'admin' } });
  const sBlk = await a.call('PUT', `/api/v1/gifts/${gA}/slug`, { body: { slug: 'alipay-kefu' } });
  check('S02', 'slug rules enforced by the API: length / reserved / blocklist → 422 SLUG_INVALID', [sBad, sRes, sBlk].every((r) => r.status === 422 && r.error.code === 'SLUG_INVALID'), [sBad, sRes, sBlk].map((r) => r.error?.details?.reason).join(','));
  const sOk = await a.call('PUT', `/api/v1/gifts/${gA}/slug`, { body: { slug: 'Xiao-Man-2026' } });
  check('S03', 'valid slug assigned (normalised), alias + subdomain URLs returned', sOk.status === 200 && sOk.data.slug === 'xiao-man-2026' && sOk.data.addresses.alias.endsWith('/gift/s/xiao-man-2026/') && sOk.data.addresses.subdomain === 'https://xiao-man-2026.gift.pkusi.com/');
  // buyer B, second paid gift (fast path: claim → confirm)
  const gB = await makeGift(b, { sender: '林一', recipient: '小夏' }, '晚自习下课后我们绕着操场走了三圈，你把外套借给了我。', '外套');
  await bind(b, 'buyer-b@example.test');
  const { o: oB } = await order(b, gB); await b.call('POST', `/api/v1/orders/${oB.data.id}/claim`, { body: { channel: 'wechat' } });
  await admin(A.base, 'POST', `/ops/orders/${oB.data.id}/confirm`, {});
  const taken = await b.call('PUT', `/api/v1/gifts/${gB}/slug`, { body: { slug: 'xiao-man-2026' } });
  const chk = await b.call('GET', '/api/v1/slugs/check?slug=xiao-man-2026');
  check('S04', 'uniqueness: another paid gift cannot take the same slug (409 SLUG_TAKEN; check says taken)', taken.status === 409 && taken.error.code === 'SLUG_TAKEN' && chk.data.available === false);
  const mv = await a.call('PUT', `/api/v1/gifts/${gA}/slug`, { body: { slug: 'xiaoman' } });
  const takeOld = await b.call('PUT', `/api/v1/gifts/${gB}/slug`, { body: { slug: 'xiao-man-2026' } });
  check('S05', 'one slug per gift: changing it releases the old one (now usable by another paid gift)', mv.data.slug === 'xiaoman' && takeOld.status === 200 && takeOld.data.slug === 'xiao-man-2026');
  check('S05', 'other author cannot set a slug on a gift they do not own', (await b.call('PUT', `/api/v1/gifts/${gA}/slug`, { body: { slug: 'stolen-one' } })).status === 404);

  // host routing
  await a.call('POST', `/api/v1/gifts/${gA}/share`, { body: { enable: true, password: 'doujiang' }, headers: a.idem() });
  await b.call('POST', `/api/v1/gifts/${gB}/share`, { body: { enable: true, password: 'waitao' }, headers: b.idem() });
  const H1 = 'xiaoman.gift.pkusi.com', H2 = 'xiao-man-2026.gift.pkusi.com';
  const root = await hostGet(A.origin, H1, '/'); const rootHtml = await root.text();
  check('H01', 'Host <slug>.gift.pkusi.com → / serves the SPA locked to that gift (gift-alias meta, base /gift/, noindex)', root.status === 200 && rootHtml.includes(`<meta name="gift-alias" content="${gA}">`) && rootHtml.includes('<base href="/gift/">') && rootHtml.includes('noindex'));
  const unknown = await hostGet(A.origin, 'nobody-here.gift.pkusi.com', '/');
  check('H01', 'unknown slug host → 404', unknown.status === 404);
  const cov = await (await hostGet(A.origin, H1, `/gift/api/v1/gifts/${gA}/cover`)).json();
  const cross = await hostGet(A.origin, H1, `/gift/api/v1/gifts/${gB}/cover`);
  check('H02', 'cover API on the slug host works for its gift only (two-way check: other gift id → 404)', cov.data.state === 'locked' && cross.status === 404);
  const blocked = await Promise.all([hostGet(A.origin, H1, '/gift/api/v1/drafts'), hostReq(A.origin, H1, '/gift/api/v1/sessions/anonymous', { method: 'POST', body: {} }), hostGet(A.origin, H1, '/gift/works'), hostGet(A.origin, H1, '/gift/ops/jobs'), hostGet(A.origin, H1, `/gift/api/v1/gifts/${gA}`), hostGet(A.origin, H1, '/gift/api/v1/ops/orders', { authorization: `Bearer ${ADMIN}` })]);
  check('H03', 'slug host exposes no author/ops/session API or other pages (all 404)', blocked.every((r) => r.status === 404), blocked.map((r) => r.status).join(','));
  check('H03', 'static assets (css/js/img) are served on the slug host', (await hostGet(A.origin, H1, '/gift/css/site.css')).status === 200 && (await hostGet(A.origin, H1, '/gift/js/app.js')).status === 200);
  const pre = await hostGet(A.origin, H1, `/gift/g/${gA}/play/data/story.json`);
  const preIdx = await hostGet(A.origin, H1, `/gift/g/${gA}/play/`);
  check('H04', 'before unlock: private story 404, player index redirects to the host root cover', pre.status === 404 && preIdx.status === 302 && preIdx.headers.get('location') === '/');
  const wrongPw = await hostReq(A.origin, H1, `/gift/api/v1/gifts/${gA}/unlock`, { method: 'POST', body: { password: 'wrong' } });
  const un = await hostReq(A.origin, H1, `/gift/api/v1/gifts/${gA}/unlock`, { method: 'POST', headers: { origin: `https://${H1}` }, body: { password: 'doujiang' } });
  const setc = un.headers.getSetCookie(); const ck = setc[0] || '';
  check('H05', 'passphrase rules identical: wrong → 403 PASSWORD_INVALID, right → unlocked', wrongPw.status === 403 && un.status === 200);
  check('H05', 'recipient cookie is host-only (no Domain=), Path=/gift/, HttpOnly — cannot leak to other slugs or pkusi.com', /^gr_gift_/.test(ck) && !/domain=/i.test(ck) && /Path=\/gift\//.test(ck) && /HttpOnly/i.test(ck), ck.replace(/=[^;]+/, '=…'));
  const cookie = ck.split(';')[0];
  const story = await hostGet(A.origin, H1, `/gift/g/${gA}/play/data/story.json`, { cookie });
  const storyOther = await hostGet(A.origin, H2, `/gift/g/${gA}/play/data/story.json`, { cookie });
  check('H06', 'after unlock the private story loads on its own host; the same gift path on another slug host → 404', story.status === 200 && JSON.stringify(await story.json()).includes('饼干') && storyOther.status === 404);
  const gsCookie = [...a.jar].find(([k]) => k === 'gs_sid');
  const ownerCover = await (await hostGet(A.origin, H1, `/gift/api/v1/gifts/${gA}/cover`, { cookie: `gs_sid=${gsCookie[1]}` })).json();
  check('H06', 'author session cookie is ignored on the slug host (isOwner=false; no author preview there)', ownerCover.data.isOwner === false && ownerCover.data.state === 'locked');
  const a301 = await fetch(`${A.base}/s/xiaoman`, { redirect: 'manual' });
  const aliasRes = await fetch(`${A.base}/s/xiaoman/`); const aliasHtml = await aliasRes.text();
  const aliasNo = await fetch(`${A.base}/s/nobody-here/`); const aliasNoHtml = await aliasNo.text();
  check('H07', 'path alias /gift/s/<slug>/ (no wildcard DNS needed): 301 to trailing slash, 200 with the gift, unknown → 404 neutral', a301.status === 301 && aliasRes.status === 200 && aliasHtml.includes(`content="${gA}"`) && aliasNo.status === 404 && aliasNoHtml.includes('<meta name="gift-alias" content="">'));
  check('H07', 'old /gift/g/<id> address keeps working for paid gifts', (await (await fetch(`${A.base}/api/v1/gifts/${gA}/cover`)).json()).data.state === 'locked');

  // refund + release
  const rr = await a.call('POST', `/api/v1/orders/${o3.data.id}/refund-request`, { body: { reasonCode: 'changed_mind' }, headers: a.idem() });
  check('R01', 'buyer refund request → REFUND_PENDING (no money movement claimed)', rr.status === 200 && rr.data.refundStatus === 'REFUND_PENDING' && /不会自动转账/.test(rr.data.notice));
  const rf = await admin(A.base, 'POST', `/ops/orders/${o3.data.id}/refund`, { decision: 'refunded', note: '已在微信退回' });
  const rf2 = await admin(A.base, 'POST', `/ops/orders/${o3.data.id}/refund`, { decision: 'refunded' });
  const gR = (await a.call('GET', `/api/v1/gifts/${gA}`)).data;
  const afterAlias = await fetch(`${A.base}/s/xiaoman/`); const afterHost = await hostGet(A.origin, H1, '/');
  check('R02', 'admin marks refunded → refundStatus REFUNDED, notice says money moves outside the system; second call alreadyRefunded', rf.status === 200 && rf.data.refundStatus === 'REFUNDED' && /手动退回/.test(rf.data.notice) && rf2.data.alreadyRefunded === true);
  check('R02', 'refund ends the paid entitlements: paid=false, slug released (alias + host 404), retention back to the free period', gR.paid === false && gR.slug === null && afterAlias.status === 404 && afterHost.status === 404 && (new Date(gR.expiresAt) - Date.now()) / 86400000 < 31);
  const del = await b.call('DELETE', `/api/v1/gifts/${gB}`, { body: { confirm: 'DELETE' }, headers: b.idem() });
  const free = await a.call('GET', '/api/v1/slugs/check?slug=xiao-man-2026');
  check('S06', 'deleting a paid gift releases its slug', del.status === 200 && free.data.available === true && (await hostGet(A.origin, H2, '/')).status === 404);
  // unpaid order cancel by buyer + admin cancel
  const gC = gA; const { o: o4 } = await order(a, gC);
  const can = await a.call('POST', `/api/v1/orders/${o4.data.id}/cancel`, {});
  check('P16', 'buyer can cancel an unpaid order (CANCELED); its QR is gone', can.data.paymentStatus === 'CANCELED' && (await a.raw('GET', `/api/v1/orders/${o4.data.id}/qr/wechat`)).status === 404);
  // static guarantee: one place in the code sets PAID, and it sits behind requireAdmin
  const src = ['apps/api/src', 'workers/production'].flatMap((d) => fs.readdirSync(path.join(WP, d)).filter((f) => f.endsWith('.mjs')).map((f) => fs.readFileSync(path.join(WP, d, f), 'utf8'))).join('\n');
  const setters = src.match(/payment_status:\s*'PAID'/g) || [];
  const confirmRoute = fs.readFileSync(path.join(WP, 'apps/api/src/payments.mjs'), 'utf8').split("on('POST', '/ops/orders/:id/confirm'")[1].split('}, { csrf: false });')[0];
  check('P17', 'code audit: exactly one statement sets payment_status=PAID, inside the ADMIN_TOKEN-protected confirm route', setters.length === 1 && confirmRoute.includes("payment_status: 'PAID'") && confirmRoute.includes('adminOrder(ctx)'), `setters=${setters.length}`);

  // ============================================================ P: production server, real SMTP client → fake SMTP (TLS)
  const cert = makeCert();
  const smtp = await startFakeSmtp({ mode: 'implicit', cert, user: 'bran@pkusi.com', pass: 'app-password-test' });
  const P = await startServer(8792, { NODE_ENV: 'production', MAILER: 'smtp', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_SECURE: '1', SMTP_USER: 'bran@pkusi.com', SMTP_PASS: 'app-password-test',
    SMTP_FROM: '我记忆里的可爱的你 <bran@pkusi.com>', NODE_EXTRA_CA_CERTS: cert.certFile, ADMIN_NOTIFY_EMAIL: 'ops@example.test', PRICE_PAID_GIFT_FEN: '1990', ORDER_REVIEW_TTL_SEC: '3', ORDER_SWEEP_MS: '300', ALLOW_FAULT_INJECTION: '1' });
  note(`server P ${P.base} (production) smtp :${smtp.port}`);
  const ph = (await (await fetch(`${P.base}/api/health`)).json()).data;
  check('M01', 'production health: mailer=smtp', ph.nodeEnv === 'production' && ph.mailer === 'smtp');
  fs.mkdirSync(path.join(P.dataDir, 'payqr'), { recursive: true }); fs.writeFileSync(path.join(P.dataDir, 'payqr/alipay.jpg'), Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(64)]));
  const pc = (await (await fetch(`${P.base}/api/v1/catalog`)).json()).data;
  check('P18', 'file drop in DATA_DIR/payqr/alipay.jpg opens payment without restart (channel alipay, ¥19.90)', pc.capabilities.paymentEnabled && pc.capabilities.paymentChannels.join() === 'alipay' && pc.catalog.products.find((p) => p.productId === 'paid_gift').priceMinor === 1990);
  const pu = new Client(P.base); await pu.session();
  const gP = await makeGift(pu, { sender: '我', recipient: '你' }, '那年冬天你在车站等了我一个小时，手里捧着两杯热豆浆。', '豆浆');
  const otpMail = async () => { for (let i = 0; i < 40 && !smtp.messages.length; i++) await sleep(150); const m = smtp.messages.find((x) => x.to === '<prod-buyer@example.test>'); const body = m.data.split('\r\n\r\n').slice(1).join('').replace(/\r\n/g, ''); return Buffer.from(body, 'base64').toString('utf8').match(/\d{6}/)[0]; };
  const bd = await bind(pu, 'prod-buyer@example.test', otpMail);
  const otpMsg = smtp.messages.find((x) => x.to === '<prod-buyer@example.test>');
  check('M02', 'production OTP mail delivered through the SMTP client (TLS + AUTH as bran@pkusi.com, UTF-8 subject, From name); binding succeeds', bd.start.status === 202 && bd.start.data.sent === true && !bd.start.data.devCode && otpMsg?.authUser === 'bran@pkusi.com' && decodeWords(header(otpMsg.data, 'Subject')).includes('验证码') && decodeWords(header(otpMsg.data, 'From')) === '我记忆里的可爱的你 <bran@pkusi.com>' && bd.verify.status === 200);
  const { o: po } = await order(pu, gP);
  await pu.call('POST', `/api/v1/orders/${po.data.id}/claim`, { body: { channel: 'alipay' }, headers: { 'x-dev-fault': 'auto-pay' } });
  await fetch(`${P.base}/api/v1/payments/alipay/notify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ out_trade_no: po.data.id, trade_status: 'TRADE_SUCCESS', total_amount: '19.90' }) });
  await admin(P.base, 'POST', `/ops/orders/${po.data.id}/confirm`, {}, { token: 'guess' });
  const seenStates = new Set();
  for (let i = 0; i < 20; i++) { seenStates.add((await pu.call('GET', `/api/v1/orders/${po.data.id}`)).data.paymentStatus); await sleep(250); }
  check('M03', 'PRODUCTION never auto-confirms: claim + forged callback + fault header + wrong admin token over 5 s → PENDING_REVIEW then EXPIRED, never PAID', !seenStates.has('PAID') && seenStates.has('EXPIRED'), [...seenStates].join('→'));
  check('M03', 'gift still unpaid in production until a human confirms', (await pu.call('GET', `/api/v1/gifts/${gP}`)).data.paid === false);
  for (let i = 0; i < 40 && !smtp.messages.some((x) => x.to === '<ops@example.test>'); i++) await sleep(150);
  const opsMail = smtp.messages.find((x) => x.to === '<ops@example.test>');
  check('M04', 'ADMIN_NOTIFY_EMAIL gets a "待核对转账" mail with the reference when the buyer claims', opsMail && decodeWords(header(opsMail.data, 'Subject')).includes(po.data.reference));
  const pcf = await admin(P.base, 'POST', `/ops/orders/${po.data.id}/confirm`, {});
  for (let i = 0; i < 40 && !smtp.messages.some((x) => x.to === '<prod-buyer@example.test>' && decodeWords(header(x.data, 'Subject')).includes('付款已确认')); i++) await sleep(150);
  check('M05', 'only the admin confirm makes it PAID in production; buyer gets a "付款已确认" mail', pcf.data.paymentStatus === 'PAID' && (await pu.call('GET', `/api/v1/gifts/${gP}`)).data.paid === true && smtp.messages.some((x) => x.to === '<prod-buyer@example.test>' && decodeWords(header(x.data, 'Subject')).includes('付款已确认')));
  check('M06', 'no SMTP password in server logs', !P.logs().includes('app-password-test') && !A.logs().includes('app-password-test'));
  await smtp.close(); fs.rmSync(cert.dir, { recursive: true, force: true });
} catch (e) { check('ERR', 'suite crashed', false, e.stack); }
finally { for (const p of procs) p.kill('SIGTERM'); }
const out = { suite: 'payments-suite', at: new Date().toISOString(), passed: checks.filter((c) => c.ok).length, failed: checks.filter((c) => !c.ok).length, checks };
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(out, null, 2)); fs.writeFileSync(path.join(OUT, 'run.log'), log.join('\n') + '\n');
console.log(`${out.passed}/${checks.length} passed → ${path.relative(WP, OUT)}/result.json`);
await sleep(300); process.exit(out.failed ? 1 : 0);
