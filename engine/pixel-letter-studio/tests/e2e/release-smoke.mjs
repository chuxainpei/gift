#!/usr/bin/env node
// Release check: unzip the game ZIP into a fresh temp dir, serve it at "/" and under a sub-path, open it in Chromium,
// start a new journey with a real click, walk a few steps with real keys, and verify no errors / failed requests.
//   node tests/e2e/release-smoke.mjs out/xiaoman/letter-for-xiaoman-game.zip
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const zip = path.resolve(process.argv[2]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'release-'));
execFileSync('python3', ['-c', 'import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', zip, tmp]);
const top = fs.readdirSync(tmp)[0];
const root = path.join(tmp, top);
console.log(`unzipped ${path.basename(zip)} → ${root} (${fs.readdirSync(root).join(', ')})`);
let fails = 0;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
for (const prefix of ['/', '/static/releases/letter/']) {
  const srv = await serve(root, { prefix });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [], bad = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  await page.goto(`http://127.0.0.1:${srv.port}${prefix}`);
  await page.waitForFunction(() => window.__PIXELLETTER__?.modal() === 'title', null, { timeout: 20000 });
  await page.click('[data-testid=btn-new]');
  await page.waitForFunction(() => window.__PIXELLETTER__.player() !== null, null, { timeout: 15000 });
  await page.waitForTimeout(800);
  for (let i = 0; i < 3 && await page.evaluate(() => window.__PIXELLETTER__.modal()); i++) { await page.keyboard.press('e'); await page.waitForTimeout(500); }
  const a = await page.evaluate(() => window.__PIXELLETTER__.player());
  await page.keyboard.down('ArrowDown'); await page.waitForTimeout(500); await page.keyboard.up('ArrowDown');
  const b = await page.evaluate(() => window.__PIXELLETTER__.player());
  const ok = errs.length === 0 && bad.length === 0 && b.y > a.y;
  console.log(`${ok ? 'PASS' : 'FAIL'}  unzipped release served at "${prefix}": title → new journey → walked ${Math.round(b.y - a.y)}px; errors=${errs.length} bad=${bad.length} ${[...errs, ...bad].slice(0, 3).join(' | ')}`);
  if (!ok) fails++;
  await page.close(); await srv.close();
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
