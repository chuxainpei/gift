#!/usr/bin/env node
// 对比度实测：在 390×844 视口里把页面上每一个可见文字元素的「实际前景色 / 实际背景色」算出来，
// 逐条给出 WCAG 2.x 对比度，并标出低于 4.5:1 的元素。
// 背景色不是取元素自己的 background-color（多数是 transparent），而是向上找到第一个不透明的背景，
// 与浏览器真正画出来的结果一致。
//
// 环境变量：ORIGIN（默认 http://127.0.0.1:8791）、OUT（默认 evidence/m4-night）、
//           CONTRAST_PAGES（逗号分隔的额外页面路径，可选）
import fs from 'node:fs';
import path from 'node:path';
import { OUT, ORIGIN, loadChromium, launch, sleep } from './lib.mjs';

const PROFILE = path.join(process.env.PROFILE || '/tmp/gift-m4-accept-chrome', 'contrast');

// 在页面里跑：收集每个可见文字元素的实际前景/背景
function collectInPage() {
  const parse = (css) => {
    const m = String(css).match(/rgba?\(([^)]+)\)/); if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (fg, bg) => ({ // 前景以 alpha 叠在背景上
    r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1,
  });
  const effectiveBg = (el) => {
    const stack = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; }
    }
    // 从最外层往里叠
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = stack.length - 1; i >= 0; i--) bg = over(stack[i], bg);
    return bg;
  };
  const lum = (c) => {
    const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const visible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    if (el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    return true;
  };
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const el = n.parentElement; if (!el || seen.has(el) || !visible(el)) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    const bg = effectiveBg(el);
    const fgRaw = parse(cs.color); if (!fgRaw) continue;
    const fg = fgRaw.a >= 1 ? fgRaw : over(fgRaw, bg);
    const r = ratio(fg, bg);
    const px = parseFloat(cs.fontSize), weight = Number(cs.fontWeight) || 400;
    const large = px >= 24 || (px >= 18.66 && weight >= 700);
    out.push({
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      cls: el.className && typeof el.className === 'string' ? el.className.split(' ').filter(Boolean).slice(0, 3).join('.') : null,
      text: text.slice(0, 40),
      fontSize: px, fontWeight: weight, large,
      fg: `rgb(${Math.round(fg.r)},${Math.round(fg.g)},${Math.round(fg.b)})`,
      bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
      ratio: Math.round(r * 100) / 100,
      threshold: large ? 3 : 4.5,
      passes: r >= (large ? 3 : 4.5),
      strictPass45: r >= 4.5,
    });
  }
  return out;
}

const chromium = await loadChromium();
const { ctx, page } = await launch(chromium, PROFILE);

async function measure(label, url, prep) {
  await page.goto(url, { waitUntil: 'load' });
  await sleep(1200);
  if (prep) await prep();
  const rows = await page.evaluate(collectInPage);
  const offenders = rows.filter((r) => !r.passes);
  const below45 = rows.filter((r) => !r.strictPass45);
  console.log(`\n== ${label} — ${rows.length} 个可见文字元素，低于各自门槛 ${offenders.length} 个，低于 4.5:1 ${below45.length} 个`);
  for (const r of rows) console.log(`  ${r.passes ? 'ok  ' : 'FAIL'} ${String(r.ratio).padStart(6)}:1  ${r.fg} on ${r.bg}  ${r.fontSize}px/${r.fontWeight}  <${r.tag}${r.id ? '#' + r.id : ''}${r.cls ? '.' + r.cls : ''}>  ${r.text}`);
  return { label, url, rows, offenders: offenders.length, below45: below45.length };
}

const report = { measuredAt: new Date().toISOString(), viewport: '390×844', tool: 'preview/m4-night/tests/measure-contrast.mjs（浏览器内计算实际前景/背景，非人工推算）', pages: [] };
try {
  report.pages.push(await measure('预览首屏 + 第一步（写原话）', `${ORIGIN}/`));
  report.pages.push(await measure('预览第二步（打开信箱，原话在便条里）', `${ORIGIN}/`, async () => {
    await page.locator('[data-testid=memory-input]').scrollIntoViewIfNeeded();
    await page.fill('[data-testid=memory-input]', '冬天西门便利店关门前，你把靠暖风那张凳子让给了我，自己站着等关东煮热好。');
    await page.tap('[data-testid=to-box]');
    await page.waitForSelector('#m4-box:not([hidden])');
    await page.tap('[data-testid=open-object]');
    await page.waitForSelector('#m4-note:not([hidden])');
    await sleep(500);
  }));
  report.pages.push(await measure('预览首屏 A 版文案', `${ORIGIN}/?variant=A`));
  report.pages.push(await measure('预览：刷新后回填原话的提示', `${ORIGIN}/`, async () => {
    await page.locator('[data-testid=memory-input]').scrollIntoViewIfNeeded();
    await page.fill('[data-testid=memory-input]', '冬天西门便利店关门前，你把靠暖风那张凳子让给了我。');
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-testid=draft-restored]');
    await sleep(600);
  }));
} catch (e) {
  console.error(`measure failed: ${e.stack || e}`);
  report.error = String(e.message || e);
}

const allRows = report.pages.flatMap((p) => p.rows);
report.summary = {
  totalElements: allRows.length,
  belowThreshold: allRows.filter((r) => !r.passes).length,
  below45: allRows.filter((r) => !r.strictPass45).length,
  minRatio: allRows.length ? Math.min(...allRows.map((r) => r.ratio)) : null,
  h1: allRows.filter((r) => r.tag === 'h1').map((r) => ({ page: report.pages.find((p) => p.rows.includes(r))?.label, ratio: r.ratio, fg: r.fg, bg: r.bg, text: r.text })),
  h2: allRows.filter((r) => r.tag === 'h2').map((r) => ({ page: report.pages.find((p) => p.rows.includes(r))?.label, ratio: r.ratio, fg: r.fg, bg: r.bg, text: r.text })),
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'contrast-report.json'), JSON.stringify(report, null, 1) + '\n');
const txt = report.pages.map((p) => [
  `== ${p.label}  (${p.url})`,
  `   ${p.rows.length} 个可见文字元素；低于各自门槛 ${p.offenders} 个；低于 4.5:1 ${p.below45} 个`,
  ...p.rows.map((r) => `   ${r.passes ? 'ok  ' : 'FAIL'} ${String(r.ratio).padStart(6)}:1  ${r.fg} on ${r.bg}  ${r.fontSize}px/${r.fontWeight}  <${r.tag}${r.id ? '#' + r.id : ''}${r.cls ? '.' + r.cls : ''}>  ${r.text}`),
].join('\n')).join('\n\n');
fs.writeFileSync(path.join(OUT, 'contrast-report.txt'), `${report.measuredAt}  视口 ${report.viewport}\n\n${txt}\n\n汇总：共 ${report.summary.totalElements} 个元素，低于门槛 ${report.summary.belowThreshold} 个，低于 4.5:1 ${report.summary.below45} 个，最低 ${report.summary.minRatio}:1\n`);

await ctx.close();
console.log(`\n汇总：共 ${report.summary.totalElements} 个元素，低于门槛 ${report.summary.belowThreshold} 个，低于 4.5:1 ${report.summary.below45} 个，最低 ${report.summary.minRatio}:1`);
process.exit(report.summary.belowThreshold === 0 && !report.error ? 0 : 1);
