// Manual-payment helpers (no server).   node --test tests/unit/payments.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { paymentState, products, newReference, qrChannels, yuan } from '../../apps/api/src/payments.mjs';

const mk = (o = {}) => ({ pricePaidGiftFen: 0, payQrDir: fs.mkdtempSync(path.join(os.tmpdir(), 'qr-')), adminToken: 'x', subdomainsLive: false, subdomainBase: 'gift.pkusi.com', publicOrigin: 'https://pkusi.com', basePath: '/gift', paidRetentionDays: 365, ...o });

test('payment stays closed (CAPABILITY_UNAVAILABLE path) until price, QR and admin token all exist', () => {
  const c = mk();
  let st = paymentState(c); assert.equal(st.enabled, false); assert.match(st.reason, /价格未设置/); assert.match(st.reason, /收款二维码未上传/);
  fs.writeFileSync(path.join(c.payQrDir, 'wechat.png'), 'x');
  st = paymentState(c); assert.equal(st.enabled, false); assert.deepEqual(st.channels, ['wechat']);
  c.pricePaidGiftFen = 3900; assert.equal(paymentState(c).enabled, true);
  c.adminToken = ''; assert.equal(paymentState(c).enabled, false); assert.match(paymentState(c).reason, /运营令牌/);
});
test('QR files: {wechat,alipay}.{png,jpg,jpeg}; anything else ignored', () => {
  const c = mk();
  for (const f of ['alipay.jpeg', 'paypal.png', 'wechat.gif']) fs.writeFileSync(path.join(c.payQrDir, f), 'x');
  assert.deepEqual(qrChannels(c), ['alipay']);
});
test('products: paid_gift lists only built entitlements; full_gift always closed', () => {
  const c = mk({ pricePaidGiftFen: 1990 }); fs.writeFileSync(path.join(c.payQrDir, 'wechat.jpg'), 'x');
  const [paid, full] = products(c);
  assert.equal(paid.enabled, true); assert.equal(paid.priceMinor, 1990);
  assert.ok(paid.includes.some((x) => x.includes('/gift/s/'))); assert.ok(!paid.includes.some((x) => x.includes('gift.pkusi.com/')), 'no subdomain promise while wildcard is off');
  assert.ok(paid.excludes.some((x) => x.includes('照片角色')) && paid.excludes.some((x) => x.includes('四场景')));
  assert.equal(full.enabled, false);
  assert.ok(products({ ...c, subdomainsLive: true })[0].includes.some((x) => x.includes('.gift.pkusi.com/')));
  assert.equal(products(mk())[0].priceMinor, null);
});
test('reference codes: 6 chars, unambiguous alphabet, retries on collision', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) { const r = newReference(() => false); assert.match(r, /^[A-HJ-NP-Z2-9]{6}$/); seen.add(r); }
  assert.ok(seen.size > 1990);
  let n = 0; const r = newReference(() => ++n < 4); assert.equal(n, 4); assert.equal(r.length, 6);
  assert.throws(() => newReference(() => true));
  assert.equal(yuan(3900), '¥39.00'); assert.equal(yuan(1), '¥0.01');
});
