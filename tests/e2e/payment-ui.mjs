#!/usr/bin/env node
// Real-browser (Chromium) run of the manual QR-transfer flow and paid addresses. Starts its own dev server on :8793 with a price and a
// clearly labelled TEST collection image (not a real merchant code).
//   . engine/env.sh && node tests/e2e/payment-ui.mjs [--out evidence/h4/payment-ui]
// author: work page offer → checkout → order (amount, reference, QR) → 「我已付款」 → PENDING_REVIEW
// operator: /ops/jobs with ADMIN_TOKEN → type the reference → 确认到账     author: PAID → set slug
// recipient: https://pkusi.com/gift/s/<slug>/ and http://<slug>.gift.pkusi.com/ (Chromium host-resolver maps it to the local server) → passphrase → plays
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { chromium } from '../../engine/pixel-letter-studio/node_modules/playwright-core/index.mjs';
import { Client, waitJob, sleep } from '../lib/client.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const WP = path.resolve(HERE, '../..');
const argv = process.argv.slice(2); const OUT = path.resolve(argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : path.join(WP, 'evidence/h4/payment-ui'));
fs.mkdirSync(OUT, { recursive: true });
const PORT = 8793, ADMIN = 'ui-admin-token-xyz', BASE = `http://127.0.0.1:${PORT}/gift`;
const checks = []; const check = (n, ok, d = '') => { checks.push({ name: n, ok: !!ok, detail: String(d).slice(0, 200) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`); };
const shot = (page, name, full = false) => page.screenshot({ path: path.join(OUT, name), fullPage: full });

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-payui-')); fs.mkdirSync(path.join(data, 'payqr'));
execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw
im = Image.new('RGB', (300, 340), 'white'); d = ImageDraw.Draw(im)
import random; random.seed(7)
for y in range(25):
  for x in range(25):
    if random.random() < .5 or (x < 7 and y < 7) or (x > 17 and y < 7) or (x < 7 and y > 17): d.rectangle([25+x*10, 25+y*10, 34+x*10, 34+y*10], fill='black')
d.rectangle([0, 290, 300, 340], fill='#c00'); d.text((60, 305), 'TEST ONLY - NOT A REAL PAYMENT CODE', fill='white')
im.save('${path.join(data, 'payqr/wechat.png')}')`]);
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'apps/api/src/server.mjs'], { cwd: WP, env: { ...process.env, NODE_ENV: 'development', PORT: String(PORT), DATA_DIR: data, ADMIN_TOKEN: ADMIN, PRICE_PAID_GIFT_FEN: '3900', MAILER: 'dev', IP_TRIALS_PER_DAY: '50', COOKIE_SECURE: '0', PUBLIC_ORIGIN: '', GIFT_SUBDOMAINS: '1' } });
let logs = ''; srv.stdout.on('data', (d) => { logs += d; }); srv.stderr.on('data', (d) => { logs += d; });
for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* starting */ } await sleep(250); }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k))), args: ['--no-sandbox', '--no-proxy-server', `--host-resolver-rules=MAP *.gift.pkusi.com 127.0.0.1:${PORT}`] });
try {
  // author with a READY free gift and a bound account (API, then hand the cookie to the browser)
  const c = new Client(BASE); await c.session();
  const d = (await c.call('POST', '/api/v1/drafts', { body: { plan: 'free' } })).data;
  const p = await c.call('PATCH', `/api/v1/drafts/${d.id}`, { headers: { 'if-match': '1' }, body: { names: { sender: '阿禾', recipient: '小满' }, memories: [{ originalText: '图书馆快闭馆时，你把最后一块饼干留给了我。', confirmed: true, objectLabel: '饼干', sceneCategory: 'park' }], characters: [{ role: 'recipient', mode: 'template', templateId: 't_long_bow' }, { role: 'sender', mode: 'template', templateId: 't_short_cap' }], route: { routeId: 'free_short', confirmed: true } } });
  const conf = await c.call('POST', `/api/v1/drafts/${d.id}/confirm`, { body: { revision: p.data.revision, confirmedMemoryIds: p.data.memories.map((m) => m.id), exclusionAcknowledged: true } });
  const t = await c.call('POST', '/api/v1/trials', { body: { snapshotId: conf.data.snapshotId }, headers: c.idem() });
  await waitJob(c, t.data.jobId); const giftId = t.data.giftId;
  const st = await c.call('POST', '/api/v1/auth/email/start', { body: { email: 'ui-buyer@example.test' } }); await c.call('POST', '/api/v1/auth/email/verify', { body: { email: 'ui-buyer@example.test', code: st.data.devCode } });
  const author = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await author.addCookies([...c.jar].map(([name, value]) => ({ name, value, url: `http://127.0.0.1:${PORT}/gift/` })));
  const a = await author.newPage();
  await a.goto(`${BASE}/works/${giftId}`); await a.waitForSelector('[data-testid=paid-offer]');
  const offer = await a.textContent('[data-testid=paid-offer]');
  check('work page shows the paid offer with price, includes/excludes and the manual-confirmation note', offer.includes('¥39.00') && offer.includes('照片角色') && offer.includes('人工核对'));
  await a.locator('#paid-sec').scrollIntoViewIfNeeded(); await shot(a, '01-work-offer.png');
  await a.click('[data-testid=buy-paid]'); await a.waitForSelector('[data-testid=place-order]');
  check('checkout page: server amount + manual review + refund explanation', (await a.textContent('[data-testid=quote-amount]')) === '¥39.00' && (await a.textContent('main')).includes('人工核对'));
  await shot(a, '02-checkout.png', true);
  await a.click('[data-testid=place-order]'); await a.waitForSelector('[data-testid=order-reference]');
  const ref = (await a.textContent('[data-testid=order-reference]')).trim();
  const qrOk = await a.$eval('[data-testid=qr-wechat]', (img) => img.complete && img.naturalWidth > 0);
  check('order page: exact amount, 6-char reference, QR image actually loads, note to write the reference', /^[A-HJ-NP-Z2-9]{6}$/.test(ref) && (await a.textContent('[data-testid=order-amount]')) === '¥39.00' && qrOk && (await a.textContent('main')).includes(`写上订单号 ${ref}`), ref);
  await shot(a, '03-order-unpaid.png', true);
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mob.addCookies([...c.jar].map(([name, value]) => ({ name, value, url: `http://127.0.0.1:${PORT}/gift/` })));
  const m = await mob.newPage(); await m.goto(a.url()); await m.waitForSelector('[data-testid=order-reference]'); await m.waitForTimeout(300);
  const ov = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('order page at 390 px (WeChat-size): no horizontal overflow', ov <= 1, `overflow ${ov}px`); await shot(m, '04-order-unpaid-390.png', true); await mob.close();
  await a.click('[data-testid=claim-wechat]'); await a.waitForSelector('.dialog'); await shot(a, '05-claim-confirm.png');
  await a.click('.dialog [data-v=ok]'); await a.waitForSelector('[data-testid=order-pending]');
  check('「我已付款」 → page says waiting for manual review (not paid)', (await a.getAttribute('[data-testid=order-status]', 'data-status')) === 'PENDING_REVIEW');
  await shot(a, '06-order-pending.png', true);

  // operator
  const ops = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const o = await ops.newPage();
  await o.goto(`${BASE}/ops/jobs`); await o.fill('[data-testid=ops-token]', 'wrong-token'); await o.press('[data-testid=ops-token]', 'Enter'); await o.waitForSelector('.notice.error');
  check('ops page refuses a wrong token', (await o.textContent('main')).includes('需要运营权限'));
  await o.click('#again'); await o.fill('[data-testid=ops-token]', ADMIN); await o.press('[data-testid=ops-token]', 'Enter'); await o.waitForSelector('[data-testid=ops-orders]');
  check('ops page lists the pending order with reference + amount', (await o.textContent('[data-testid=ops-orders]')).includes(ref) && (await o.textContent('[data-testid=ops-orders]')).includes('¥39.00'));
  await shot(o, '07-ops-pending.png', true);
  await o.click(`[data-testid=ops-confirm-${ref}]`); await o.waitForSelector('.dialog #cf');
  await o.fill('.dialog #cf', 'WRONG1'); await o.click('.dialog [data-v=ok]'); await o.waitForTimeout(200);
  check('confirm dialog stays open until the operator types the matching reference', !!(await o.$('.dialog #cf')));
  await o.fill('.dialog #cf', ref.toLowerCase()); await o.fill('.dialog #cn', '微信收款记录已核对'); await shot(o, '08-ops-confirm-dialog.png'); await o.click('.dialog [data-v=ok]');
  await o.waitForFunction((r) => !document.querySelector(`[data-testid=ops-confirm-${r}]`), ref);
  const ord = (await c.call('GET', `/api/v1/gifts/${giftId}`)).data;
  check('after the operator confirms, the gift is paid', ord.paid === true);
  await o.click('[data-f=PAID]'); await o.waitForSelector('[data-testid=ops-orders]'); await shot(o, '09-ops-paid.png', true);

  // author: paid → slug
  await a.waitForSelector('[data-testid=order-paid]', { timeout: 25000 }).catch(() => {}); if (!(await a.$('[data-testid=order-paid]'))) await a.reload();
  await a.waitForSelector('[data-testid=order-paid]'); check('order page updates to 已确认收款 by itself (polling) or on reload', true); await shot(a, '10-order-paid.png');
  await a.goto(`${BASE}/works/${giftId}`); await a.waitForSelector('[data-testid=slug-input]');
  await a.fill('[data-testid=slug-input]', 'admin'); await a.waitForTimeout(700);
  check('slug live hint rejects a reserved word', (await a.textContent('#slug-hint')).includes('保留'));
  await a.fill('[data-testid=slug-input]', 'xiaoman-ui'); await a.waitForTimeout(700); await a.click('[data-testid=slug-save]'); await a.waitForSelector('[data-testid=alias-url]');
  const alias = (await a.textContent('[data-testid=alias-url]')).trim(); const sub = (await a.textContent('[data-testid=subdomain-url]')).trim();
  check('paid box shows the alias and the subdomain address', alias.endsWith('/gift/s/xiaoman-ui/') && alias.startsWith('http') && sub === 'https://xiaoman-ui.gift.pkusi.com/', `${alias} ${sub}`);
  await a.locator('#paid-sec').scrollIntoViewIfNeeded(); await shot(a, '11-work-paid-slug.png');
  await c.call('POST', `/api/v1/gifts/${giftId}/share`, { body: { enable: true, password: 'doujiang' }, headers: c.idem() });

  // recipients
  for (const [label, url, file] of [['alias /gift/s/<slug>/', `${BASE}/s/xiaoman-ui/`, '12'], ['subdomain <slug>.gift.pkusi.com', `http://xiaoman-ui.gift.pkusi.com:${PORT}/`, '13']]) {
    const rc = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50' });
    const r = await rc.newPage(); await r.goto(url); await r.waitForSelector('[data-testid=unlock-password]');
    check(`${label}: neutral locked cover, no names before unlock`, !(await r.textContent('main')).includes('小满'));
    await shot(r, `${file}a-recipient-cover.png`);
    await r.fill('[data-testid=unlock-password]', 'nope'); await r.click('[data-testid=unlock-submit]'); await r.waitForSelector('[data-testid=unlock-error]');
    await r.fill('[data-testid=unlock-password]', 'doujiang'); await r.click('[data-testid=unlock-submit]');
    // 解锁后收礼人停在封面上（不再自动弹出播放器），必须自己点「走进这段回忆」才会进游戏
    await r.waitForSelector('[data-testid=gift-start]', { timeout: 20000 });
    check(`${label}: no auto-opened player overlay after unlock`, (await r.locator('.player iframe').count()) === 0);
    await r.click('[data-testid=gift-start]');
    await r.waitForSelector('.player iframe'); const frame = await (await r.$('.player iframe')).contentFrame();
    await frame.waitForFunction(() => !!window.__PIXELLETTER__, null, { timeout: 30000 }).catch(() => {});
    const ok = await frame.evaluate(() => !!window.__PIXELLETTER__).catch(() => false);
    const cookies = await rc.cookies();
    check(`${label}: passphrase unlocks and the private game loads (engine probe present)`, ok);
    check(`${label}: recipient cookie is host-only`, cookies.length >= 1 && cookies.every((k) => !k.domain.startsWith('.')), cookies.map((k) => `${k.name}@${k.domain}`).join(','));
    await r.waitForTimeout(1500); await shot(r, `${file}b-recipient-playing.png`); await rc.close();
  }
  const nf = await browser.newContext(); const n = await nf.newPage(); await n.goto(`http://nobody-here.gift.pkusi.com:${PORT}/`);
  check('unknown subdomain → 404 page', (await n.textContent('body')).includes('没有找到')); await nf.close();
} catch (e) { check('suite crashed', false, e.stack); }
finally { await browser.close(); srv.kill('SIGTERM'); }
const out = { suite: 'payment-ui', at: new Date().toISOString(), passed: checks.filter((x) => x.ok).length, failed: checks.filter((x) => !x.ok).length, checks, note: 'TEST collection image only; no real money moved' };
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(out, null, 2));
console.log(`${out.passed}/${checks.length} passed`); process.exit(out.failed ? 1 : 0);
