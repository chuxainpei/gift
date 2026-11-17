#!/usr/bin/env node
// Frame-rate probe on a BUILT dist in headless Chromium (software rendering, no GPU):
//   node tests/e2e/fps-probe.mjs --dist out/xiaoman/dist [--out fps.json]
// Starts a new journey, then counts requestAnimationFrame callbacks for 6 s while the player walks (held arrow keys on
// desktop, held on-screen D-pad via CDP touch on the iPhone-emulated viewport). This measures the sandbox's headless
// Chromium only; it says nothing about real phones.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DIST = path.resolve(opt('--dist'));
const OUTF = opt('--out');
const srv = await serve(DIST);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu'] });
const results = [];
for (const mode of ['desktop', 'mobile']) {
  const touch = mode === 'mobile';
  const ctx = await browser.newContext(touch
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${srv.port}/`);
  await page.waitForFunction(() => window.__PIXELLETTER__, null, { timeout: 20000 });
  await page.getByText('开始新旅程').click();
  await page.waitForFunction(() => { const p = window.__PIXELLETTER__.player(); return p && !window.__PIXELLETTER__.busy() && !window.__PIXELLETTER__.modal(); }, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const measure = () => page.evaluate(() => new Promise((res) => {
    let n = 0; const ts = []; const t0 = performance.now();
    const f = (t) => { n++; ts.push(t); if (t - t0 < 6000) requestAnimationFrame(f); else {
      const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b);
      res({ frames: n, seconds: (t - t0) / 1000, fps: +(n / ((t - t0) / 1000)).toFixed(1), p95FrameMs: +d[Math.floor(d.length * 0.95)].toFixed(1), maxFrameMs: +d[d.length - 1].toFixed(1) });
    } };
    requestAnimationFrame(f);
  }));
  const start = await page.evaluate(() => window.__PIXELLETTER__.player());
  let r;
  if (!touch) {
    const walk = (async () => { for (let i = 0; i < 3; i++) { await page.keyboard.down('ArrowDown'); await page.waitForTimeout(1000); await page.keyboard.up('ArrowDown'); await page.keyboard.down('ArrowUp'); await page.waitForTimeout(1000); await page.keyboard.up('ArrowUp'); } })();
    r = await measure(); await walk;
  } else {
    const box = await page.locator('[data-testid=pad-down]').first().boundingBox().catch(() => null);
    const cdp = await ctx.newCDPSession(page);
    if (box) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }] });
    r = await measure();
    if (box) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    r.dpadFound = !!box;
  }
  const end = await page.evaluate(() => window.__PIXELLETTER__.player());
  r.moved = !!(start && end && (Math.abs(end.x - start.x) + Math.abs(end.y - start.y) > 4));
  r.playerStart = start && { x: start.x, y: start.y }; r.playerEnd = end && { x: end.x, y: end.y };
  results.push({ mode, viewport: touch ? '390x844 iPhone emulation' : '1280x720', ...r });
  console.log(JSON.stringify(results[results.length - 1]));
  await ctx.close();
}
await browser.close(); await srv.close();
const out = { browser: 'headless Chromium (software rendering, --disable-gpu) in the build sandbox', renderer: 'Phaser CANVAS (shipped default)', measuredAt: new Date().toISOString(), results };
if (OUTF) fs.writeFileSync(OUTF, JSON.stringify(out, null, 2) + '\n');
