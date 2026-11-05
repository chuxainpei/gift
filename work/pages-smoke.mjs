import { chromium } from '../engine/pixel-letter-studio/node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage(); const errs = [];
p.on('pageerror', (e) => errs.push('pageerror ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
for (const u of ['/', '/sample', '/create', '/works']) { await p.goto('http://127.0.0.1:8790/gift' + u); await p.waitForTimeout(1200); await p.screenshot({ path: `/tmp/pg${u.replace(/\//g, '_') || '_home'}.png`, fullPage: u === '/' }); console.log(u, (await p.textContent('main')).slice(0, 80).replace(/\s+/g, ' ')); }
console.log(errs.join('\n')); await b.close();
