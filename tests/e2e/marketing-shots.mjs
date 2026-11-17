#!/usr/bin/env node
// Product imagery for the website, captured from the REAL fictional sample game (dev/CI step; needs Chromium).
// Uses the engine's own save format to start at a scene, hides the HUD, and screenshots the canvas.
import { chromium } from '../../engine/pixel-letter-studio/node_modules/playwright-core/index.mjs';
import path from 'node:path'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const IMG = path.resolve(HERE, '../../apps/web/public/img');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8790/gift';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu'] });
async function shot(sample, save, file, vp, after) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const url = `${BASE}/sample/${sample}/`;
  const build = await (await ctx.request.get(url + 'data/build.json')).json();
  await page.goto(url);
  if (save) await page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [`pixelletter:${build.storyId}:${build.artifactId}`, { v: 1, startedAt: Date.now(), savedAt: Date.now(), partial: {}, wheel: [], ended: false, ...save }]);
  await page.reload(); await page.waitForFunction(() => window.__PIXELLETTER__?.modal() === 'title', null, { timeout: 20000 });
  if (!save) { await page.waitForTimeout(800); await page.screenshot({ path: path.join(IMG, file) }); await ctx.close(); return; }
  await page.click('[data-testid=btn-continue]');
  await page.waitForFunction(() => window.__PIXELLETTER__.player() !== null, null, { timeout: 15000 });
  await page.waitForTimeout(2600);
  await page.addStyleTag({ content: '.hud-tl,.hud-tr,.pad,.hud .btn-e,[data-testid=btn-e],.toasts,.toast,.hint-bar,.keys{display:none!important}' });
  if (after) await after(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(IMG, file) }); await ctx.close();
}
const parkSave = { scene: 's04_park', x: 11 * 16 + 8, y: 9 * 16 + 12, facing: 'up', done: ['s01', 's02'], items: ['note'], chapterShown: 'c2' };
await shot('free-short', { ...parkSave, x: 13 * 16 + 8, y: 9 * 16 + 12, facing: 'left' }, 'hero-park.png', { width: 960, height: 720 });
await shot('free-short', { ...parkSave, x: 13 * 16 + 8, y: 9 * 16 + 12, facing: 'left' }, 'route-free-short.png', { width: 640, height: 480 });
await shot('free-short', parkSave, 'ba-dialogue.png', { width: 960, height: 540 }, async (page) => { await page.keyboard.press('e'); await page.waitForTimeout(900); await page.keyboard.press('e'); await page.waitForTimeout(1500); });
await shot('free-short', { scene: 's01_home', x: 9 * 16 + 8, y: 12 * 16 + 12, facing: 'down', done: [], items: [], chapterShown: 'c1' }, 'share-cover.png', { width: 640, height: 480 });
await shot('history', null, 'sample-history.png', { width: 640, height: 480 });
await browser.close();
console.log('shots written to', IMG, fs.readdirSync(IMG).filter((f) => f.endsWith('.png')).join(', '));
