// 法律页：服务条款 / 隐私政策 / 退款政策
// 内容取自 i18n 词典（zh/en 同结构），文案按本站真实做法写，不照抄他人条款。
import { esc, href } from './core.js';
import { t, isEn } from './i18n.js';

const PLAIN = (s) => String(s).replace(/<[^>]+>/g, '');

export function legalView(kind) {
  return function renderLegal(main) {
    const L = t('legal');
    const page = L?.[kind];
    if (!page) {
      main.innerHTML = '<section class="px-sec px-w"><p class="px-chip">404</p><h1>没有找到这个页面</h1><p class="px-acts"><a class="px-btn" href="' + href('/') + '" data-link>← ' + esc(t('nav.home')) + '</a></p></section>';
      return;
    }
    document.title = `${PLAIN(page.title)} · ${t('brand')}`;
    document.querySelector(`#foot nav a[data-i18n="nav.${kind}"]`)?.setAttribute('aria-current', 'page');
    main.innerHTML = `
  <section class="px-sec px-w px-legal" aria-labelledby="legal-h">
    <div class="px-head">
      <p class="px-chip">${esc(L.chip)}</p>
      <h1 id="legal-h">${page.title}</h1>
      <p class="px-note-text">${esc(L.updated)}</p>
    </div>
    <div class="px-panel px-prose">
      <p>${esc(page.intro)}</p>
      ${page.blocks.map((b) => `<h3>${esc(b.h)}</h3>${b.p.map((x) => `<p>${esc(x)}</p>`).join('')}`).join('')}
      <p class="px-note-text">${esc(L.footerNote)}</p>
    </div>
    <nav class="px-acts px-legal-nav" aria-label="${isEn() ? 'Legal pages' : '条款导航'}">
      <a class="px-btn px-btn-2" href="${href('/terms')}" data-link${kind === 'terms' ? ' aria-current="page"' : ''}>${esc(t('nav.terms'))}</a>
      <a class="px-btn px-btn-2" href="${href('/privacy')}" data-link${kind === 'privacy' ? ' aria-current="page"' : ''}>${esc(t('nav.privacy'))}</a>
      <a class="px-btn px-btn-2" href="${href('/refund')}" data-link${kind === 'refund' ? ' aria-current="page"' : ''}>${esc(t('nav.refund'))}</a>
      <a class="px-btn" href="${href('/')}" data-link>← ${esc(t('nav.home'))}</a>
    </nav>
  </section>`;
  };
}
