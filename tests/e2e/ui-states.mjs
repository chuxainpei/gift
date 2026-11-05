#!/usr/bin/env node
// Visual states + breakpoints (Chromium): empty, failed job with retry, neutral covers, 404, sample load failure,
// offline save, 320/375/390/768/1024/1440 widths, horizontal overflow check on every page.
//   node tests/e2e/ui-states.mjs [--base …] [--out evidence/h1/ui-states]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { chromium } from '../../engine/pixel-letter-studio/node_modules/playwright-core/index.mjs';
import { Client, waitJob } from '../lib/client.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const WP = path.resolve(HERE, '../..');
const argv = process.argv.slice(2); const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const BASE = opt('--base', 'http://127.0.0.1:8790/gift'); const OUT = path.resolve(opt('--out', path.join(WP, 'evidence/h1/ui-states')));
fs.mkdirSync(OUT, { recursive: true });
const checks = []; const check = (n, ok, d = '') => { checks.push({ name: n, ok: !!ok, detail: String(d).slice(0, 200) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} ${d}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
async function ctxFor(w, h, mobile = false) { return browser.newContext({ viewport: { width: w, height: h }, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) }); }
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// breakpoints on home + create + works
for (const [w, h, m] of [[320, 640, true], [375, 812, true], [390, 844, true], [768, 1024, false], [1024, 768, false], [1440, 900, false]]) {
  const ctx = await ctxFor(w, h, m); const page = await ctx.newPage();
  for (const p of ['/', '/create', '/works', '/sample']) {
    await page.goto(BASE + p); await page.waitForSelector('main h1'); await page.waitForTimeout(300);
    const ov = await overflow(page); check(`${w}px ${p}: no horizontal overflow`, ov <= 1, `overflow ${ov}px`);
    if (p === '/' || (p === '/create' && w <= 390)) await page.screenshot({ path: path.join(OUT, `bp-${w}${p.replace(/\//g, '_') || '_home'}.png`), fullPage: p === '/' && (w === 320 || w === 1024) });
  }
  // targets ≥44px on mobile for primary controls
  if (m) { await page.goto(`${BASE}/`); const small = await page.$$eval('main .btn, .nav a', (els) => els.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44).length); check(`${w}px: buttons/links ≥ 44px tall`, small === 0, `${small} too small`); }
  await ctx.close();
}

const ctx = await ctxFor(1280, 860); const page = await ctx.newPage();
// empty works
await page.goto(`${BASE}/works`); await page.waitForSelector('.empty'); await page.screenshot({ path: path.join(OUT, 'state-works-empty.png') });
check('works empty state offers the first action', (await page.textContent('.empty')).includes('先做一小段我们的回忆'));
// failed job + retry (fault injection is a dev-only header)
const c = new Client(BASE); await c.session();
const d = (await c.call('POST', '/api/v1/drafts', { body: { plan: 'free' } })).data;
const p1 = await c.call('PATCH', `/api/v1/drafts/${d.id}`, { headers: { 'if-match': '1' }, body: { names: { sender: '阿禾', recipient: '小满' }, memories: [{ originalText: '你在雨里把伞往我这边歪了一点。', confirmed: true, objectLabel: '伞', sceneCategory: 'street' }], characters: [{ role: 'recipient', mode: 'template', templateId: 't_long_bow' }, { role: 'sender', mode: 'template', templateId: 't_short_cap' }], route: { routeId: 'free_short', confirmed: true } } });
const conf = await c.call('POST', `/api/v1/drafts/${d.id}/confirm`, { body: { revision: p1.data.revision, confirmedMemoryIds: p1.data.memories.map((m) => m.id), exclusionAcknowledged: true } });
const t = await c.call('POST', '/api/v1/trials', { body: { snapshotId: conf.data.snapshotId }, headers: { 'idempotency-key': `ui-${Date.now()}`, 'x-dev-fault': 'font' } });
await waitJob(c, t.data.jobId);
await ctx.addCookies([...c.jar].map(([name, value]) => ({ name, value, url: BASE + '/' })));
await page.goto(`${BASE}/jobs/${t.data.jobId}`); await page.waitForSelector('[data-testid=job-retry]');
await page.screenshot({ path: path.join(OUT, 'state-job-failed.png') });
check('failed job page names the failed step and offers retry', (await page.textContent('#job')).includes('准备文字') && (await page.textContent('#job')).includes('不会扣掉'));
await page.click('[data-testid=job-retry]');
await page.waitForFunction(() => document.querySelector('[data-testid=job-state]')?.dataset.state === 'READY', null, { timeout: 90000 });
await page.screenshot({ path: path.join(OUT, 'state-job-recovered.png') });
check('retry from the UI recovers the job to READY', true);
await page.goto(`${BASE}/works`); await page.waitForSelector('[data-gift]'); await page.screenshot({ path: path.join(OUT, 'state-works-list.png') });
await page.goto(`${BASE}/works/${t.data.giftId}`); await page.waitForSelector('[data-testid=work-state]'); await page.screenshot({ path: path.join(OUT, 'state-work-detail.png'), fullPage: true });
await page.goto(`${BASE}/create/${d.id}/upgrade`); await page.waitForSelector('[data-testid=upgrade-copy]'); await page.screenshot({ path: path.join(OUT, 'state-upgrade-closed.png') });
check('upgrade page states payment / photo characters are not available', (await page.textContent('main')).includes('现在不能下单'));
await page.goto(`${BASE}/checkout/q_none`); await page.screenshot({ path: path.join(OUT, 'state-checkout-closed.png') });
check('checkout page: payment not enabled, no price shown', (await page.textContent('main')).includes('支付还没有开通') && !/¥\s*\d/.test(await page.textContent('main')));
// neutral covers
const anon = await ctxFor(390, 844, true); const ap = await anon.newPage();
await ap.goto(`${BASE}/g/gift_doesnotexist`); await ap.waitForSelector('[data-testid=cover-state]'); await ap.screenshot({ path: path.join(OUT, 'state-cover-not-found.png') });
check('unknown gift: neutral not-found cover', (await ap.textContent('[data-testid=cover-state]')).includes('没有找到'));
await ap.goto(`${BASE}/g/${t.data.giftId}`); await ap.waitForSelector('[data-testid=cover-state]'); await ap.screenshot({ path: path.join(OUT, 'state-cover-not-open.png') });
check('private gift: neutral "not open" cover without names', (await ap.textContent('body')).includes('还没有开放') && !(await ap.textContent('body')).includes('小满'));
await ap.goto(`${BASE}/no/such/page`); await ap.waitForSelector('main h1'); await ap.screenshot({ path: path.join(OUT, 'state-404.png') });
// sample load failure → retry + 开始制作
const sp = await (await ctxFor(1280, 800)).newPage();
await sp.route('**/sample/free-short/**', (r) => r.abort());
await sp.goto(`${BASE}/sample`); await sp.click('[data-testid=sample-start-free-short]');
await sp.waitForSelector('#sample-retry', { timeout: 30000 }); await sp.screenshot({ path: path.join(OUT, 'state-sample-failed.png') });
check('sample load failure shows retry and 开始制作', (await sp.textContent('#sample-stage')).includes('开始制作'));
// offline while editing → local pending, then sync
const oc = await ctxFor(390, 844, true); const op = await oc.newPage();
await op.goto(`${BASE}/create`); await op.click('[data-testid=new-questions]'); await op.waitForURL(/capture/);
await op.fill('[data-testid=name-recipient]', '小满'); await op.waitForFunction(() => document.querySelector('#save-state').textContent.includes('已保存'));
await oc.setOffline(true);
await op.fill('[data-testid=name-sender]', '阿禾（离线时写的）');
await op.waitForFunction(() => document.querySelector('#save-state').textContent.includes('本地待同步'), null, { timeout: 15000 });
await op.screenshot({ path: path.join(OUT, 'state-offline-pending.png') });
check('offline edit shows "本地待同步" with a retry button, not "已保存"', (await op.textContent('#save-state')).includes('重试保存'));
await oc.setOffline(false); await op.locator('[data-save-retry]').click({ timeout: 2000 }).catch(() => {}); // the online event may already have synced
await op.waitForFunction(() => document.querySelector('#save-state').textContent.includes('已保存'), null, { timeout: 15000 });
await op.reload(); await op.waitForSelector('[data-testid=name-sender]');
check('after reconnect the offline edit is saved on the server', (await op.inputValue('[data-testid=name-sender]')) === '阿禾（离线时写的）');
// conflict dialog: same draft edited in two tabs
const tab2 = await oc.newPage(); await tab2.goto(op.url()); await tab2.waitForSelector('[data-testid=name-sender]');
await tab2.fill('[data-testid=name-sender]', '第二个窗口'); await tab2.waitForFunction(() => document.querySelector('#save-state').textContent.includes('已保存'));
await op.fill('[data-testid=name-recipient]', '第一个窗口');
await op.waitForSelector('.dialog [data-testid=conflict-keep-mine]', { timeout: 15000 });
await op.screenshot({ path: path.join(OUT, 'state-conflict-dialog.png') });
check('stale tab gets a side-by-side conflict dialog instead of overwriting (C05)', (await op.textContent('.dialog')).includes('第二个窗口'));
await op.click('[data-testid=conflict-use-theirs]');
const out = { ranAt: new Date().toISOString(), ok: checks.every((x) => x.ok), passed: checks.filter((x) => x.ok).length, total: checks.length, checks };
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(out, null, 2));
console.log(out.ok ? 'UI STATES PASSED' : 'UI STATES FAILED', `${out.passed}/${out.total}`);
await browser.close(); process.exit(out.ok ? 0 : 1);
