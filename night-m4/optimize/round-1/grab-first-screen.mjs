#!/usr/bin/env node
// 抓预览首屏的逐字文本（A/B 两版），用来核对「实验准备.md §1.2/§1.3 与预览实现逐字一致」。
//   node /tmp/lead-out/grab-first-screen.mjs
import fs from 'node:fs';
import { chromium } from '/home/ubuntu/night-gift/gift/engine/pixel-letter-studio/node_modules/playwright-core/index.mjs';

const OUT = '/tmp/lead-out';
fs.mkdirSync(OUT, { recursive: true });
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const ctx = await chromium.launchPersistentContext('/tmp/lead-chrome', {
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu'],
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA,
});
const page = ctx.pages()[0] ?? await ctx.newPage();
page.setDefaultTimeout(30000);

const grab = async (variant) => {
  await page.goto(`http://127.0.0.1:8791/?variant=${variant}`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid=terms-list] li');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=terms-list] li').length > 0);
  await page.waitForTimeout(1200);
  const data = await page.evaluate(() => {
    const t = (s) => document.querySelector(s)?.textContent ?? null;
    const hero = document.querySelector('.m4-hero');
    // 首屏逐字文本：按 DOM 顺序取可读文本
    const lines = [];
    const walk = (n) => {
      if (n.nodeType === 3) { const s = n.textContent.replace(/\s+/g, ' ').trim(); if (s) lines.push(s); return; }
      if (n.nodeType !== 1) return;
      if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE') return;
      for (const c of n.childNodes) walk(c);
    };
    walk(hero);
    return {
      h1: t('#m4-h1'),
      chip: t('.m4-hero .px-chip'),
      termsTitle: t('.m4-terms-title'),
      terms: [...document.querySelectorAll('[data-testid=terms-list] li')].map((li) => li.textContent),
      termsSrc: t('#m4-terms-src'),
      ctaWrite: t('#m4-cta-write'),
      ctaSample: t('#m4-cta-sample'),
      subnote: t('.m4-subnote'),
      heroLines: lines,
    };
  });
  return data;
};

const A = await grab('A');
const B = await grab('B');
// A/B 全文比对：把 H1 出现的地方都换成占位符后比全文（heroLines 里也含 H1）
const norm = (d) => JSON.stringify({ ...d, h1: '<H1>', heroLines: d.heroLines.map((l) => (l === d.h1 ? '<H1>' : l)) });
const identicalExceptH1 = norm(A) === norm(B);
const out = { ranAt: new Date().toISOString(), A, B, fullTextIdenticalExceptH1: identicalExceptH1, h1A: A.h1, h1B: B.h1 };
fs.writeFileSync(`${OUT}/first-screen.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await ctx.close();
