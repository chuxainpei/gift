import { esc, href, catalog, track, $, onLeave } from './core.js';
import { t, fill, isEn } from './i18n.js';
import { cloud, coin, heart, featIcon } from './sprites.js';

// 首页按 BENIBIX «Pixel» 的真实骨架组织（work/pixel-spec.md 是唯一事实源）：
//   px-bar → px-hero → px-sec(包含什么) → px-two(怎么订购) → px-sec(游戏长这样)
//   → px-sec(适合谁) → px-two(什么时候送 / 对比) → px-sec(两档交付)
//   → px-two(这是什么 / 制作记录) → px-sec(试玩说) → px-faq → px-end → px-foot
// 业务内容与数据逻辑沿用 oingift.com 的商业落地页：Hero 带价格锚点 → 包含什么 → 怎么订购
//   → 游戏长什么样 → 什么时候送 → 对比 → 适合谁 → FAQ，产品事实取自服务端 catalog。
//
// 结构纪律（与 2025 版的关键差异）：
//   · 任何区块都不带自己的背景色，整页只有 body 一层底色（旧版 .alt 交替色带已删除）。
//   · 面板/按钮/标题的视觉全部由 .px-panel / .px-btn / .px-head 承担，JS 里不写内联布局。
//   · 像素装饰只出现在 .px-hero / .px-end 的 .px-scene 里，地面只出现在这两处底部。

// 真实局内画面；alt 按语言给，供屏幕阅读器与搜索引擎区分
const GALLERY = [
  { src: 'img/hero-library.png', alt: { zh: '游戏画面：图书馆长桌，桌上摊着一本书，书边有一块饼干', en: 'Game screenshot: a library table with an open book and a biscuit beside it' } },
  { src: 'img/hero-park.png', alt: { zh: '游戏画面：公园长椅与旁边的树，椅子上放着一样东西', en: 'Game screenshot: a park bench beside a tree with something left on it' } },
  { src: 'img/hero-track.png', alt: { zh: '游戏画面：红色跑道和跑道边的两个人', en: 'Game screenshot: a red running track with two people beside it' } },
  { src: 'img/ba-dialogue.png', alt: { zh: '游戏画面：在图书馆长桌边弹出送礼人写下的原话对话框', en: 'Game screenshot: dialogue box showing the sender’s exact words beside the library table' } },
];

export async function homeView(main) {
  let cat = null; try { cat = await catalog(); } catch { /* 落地页在 catalog 不可用时仍要渲染 */ }
  const caps = cat?.capabilities ?? {};
  const products = cat?.catalog?.products ?? [];
  // 免费额度以服务端 capabilities 为准，前端只负责显示，避免和 FREE_TRIALS_PER_DAY 分叉
  const freeN = Number(caps.freeTrialsPerDay) > 0 ? Number(caps.freeTrialsPerDay) : 2;
  const P = cat?.catalog?.pricing ?? { baseMinor: 13900, npcIncluded: 2, npcExtraMinor: 3900, regions: [] };
  track('landing_view', { contentKind: 'public_sample' });

  // 价格展示规则（对齐 oingift）：语言决定主展示币种，其余地区在价格表里列全。
  // 数值仍以服务端 catalog 为准；前端只做「基础价 + 额外 NPC」这一步加法。
  const regions = Array.isArray(P.regions) ? P.regions : [];
  const primary = regions.find((r) => r.code === (isEn() ? 'US' : 'CN')) ?? regions[0] ?? { game: '¥139', npc: '¥39' };
  const money = (() => {
    const sym = String(primary.game).replace(/[\d.,\s]/g, '');
    const val = Number(String(primary.game).replace(/[^\d.]/g, '')) || 0;
    const step = Number(String(primary.npc).replace(/[^\d.]/g, '')) || 0;
    const dec = String(primary.game).includes('.') ? 2 : 0;
    return { sym, val, step, dec, fmt: (n) => `${sym}${n.toFixed(dec)}` };
  })();
  const npcIncluded = P.npcIncluded ?? 2;
  const totalFor = (extra) => money.val + Math.max(0, extra) * money.step;

  // 付费版是否真的开放由服务端 capabilities 决定；完整礼物未开放时主推免费短篇，收起未开放计价器
  const paid = products.find((p) => p.productId === 'paid_gift');
  const fullProd = products.find((p) => p.productId === 'full_gift');
  const paidOpen = !!(caps.paymentEnabled && paid?.enabled && paid.priceMinor != null);
  const fullOpen = !!(caps.paymentEnabled && fullProd?.enabled && fullProd.priceMinor != null);

  const faqItems = t('faq.items').map((x) => ({ q: fill(x.q, { n: freeN }), a: fill(x.a, { n: freeN }) }));
  const regionRows = regions.map((r) => `<tr><td>${esc(isEn() ? r.labelEn : r.label)}</td><td>${esc(r.game)}</td><td>${esc(r.npc)}</td></tr>`).join('');

  main.innerHTML = `
  <section class="px-hero" aria-labelledby="px-h1">
    <div class="px-scene" aria-hidden="true">
      <span class="px-cloud px-cl1">${cloud(7)}</span>
      <span class="px-cloud px-cl2">${cloud(5)}</span>
      <span class="px-cloud px-cl3">${cloud(6)}</span>
      <span class="px-hill px-hill1"></span>
      <span class="px-hill px-hill2"></span>
      <span class="px-qb px-qb1"></span>
      <span class="px-qb px-qb2"></span>
      <span class="px-coin px-co1">${coin(5)}</span>
      <span class="px-coin px-co2">${coin(5)}</span>
      <span class="px-coin px-co3">${coin(5)}</span>
      <span class="px-hero-k px-char" style="background-image:url(img/chars/t_short_cap-walk.png)"></span>
      <span class="px-hero-s px-char" style="background-image:url(img/chars/t_long_purple-walk.png)"></span>
    </div>
    <div class="px-w px-hero-in">
      <p class="px-chip">${t('hero.chip')}</p>
      <h1 id="px-h1">${t('hero.title')}</h1>
      <div class="px-panel px-dialog">
        <p>${t('hero.lead')}</p>
        <p class="px-price-line">${esc(fill(t('hero.priceLine'), { price: money.fmt(money.val), n: freeN }))}</p>
      </div>
      <div class="px-acts">
        <a class="px-btn" href="${href('/create')}" data-link data-testid="cta-create">${t('hero.cta1')}</a>
        <a class="px-btn px-btn-2" href="${href('/sample')}" data-link data-testid="cta-sample">${t('hero.cta2')}</a>
      </div>
      <p class="px-hero-works"><a href="${href('/works')}" data-link>${esc(t('hero.worksLink'))}</a></p>
    </div>
    <span class="px-ground" aria-hidden="true"></span>
  </section>

  <section class="px-sec px-w" id="includes" aria-labelledby="px-inc">
    <div class="px-head"><p class="px-chip">${t('inc.chip')}</p><h2 id="px-inc">${t('inc.title')}</h2></div>
    <ul class="px-feats">
      ${t('inc.items').map((it, i) => `<li class="px-panel">${featIcon(['user', 'letter', 'album', 'route'][i])}<h3>${esc(it.h)}</h3><p>${esc(it.p)}</p></li>`).join('')}
    </ul>
  </section>

  <section class="px-sec px-w px-two" id="how" aria-labelledby="px-how">
    <div>
      <div class="px-head"><p class="px-chip">${t('how.chip')}</p><h2 id="px-how">${t('how.title')}</h2></div>
      ${t('how.steps').map((s) => `<div class="px-panel px-note"><p class="px-name">${esc(s.name)}</p><h3>${esc(s.h)}</h3><p>${esc(s.p)}</p></div>`).join('')}
    </div>
    <div class="px-panel">
      <p class="px-name">${esc(t('how.side').name)}</p>
      <h3>${esc(t('how.side').h)}</h3>
      <p>${esc(t('how.side').p)}</p>
      <div class="px-acts"><a class="px-btn" href="${href('/create')}" data-link>${t('how.cta')}</a></div>
    </div>
  </section>

  <section class="px-sec px-w" id="gallery" aria-labelledby="px-gal">
    <div class="px-head"><p class="px-chip">${t('gal.chip')}</p><h2 id="px-gal">${t('gal.title')}</h2></div>
    <ul class="px-worlds">
      ${t('gal.items').map((it, i) => `<li class="px-panel"><span class="px-wscene"><b>${i + 1}</b><img src="${GALLERY[i].src}" alt="${esc(GALLERY[i].alt[isEn() ? 'en' : 'zh'])}" width="640" height="480"></span><h3>${esc(it.h)}</h3><p>${esc(it.p)}</p></li>`).join('')}
    </ul>
  </section>

  <section class="px-sec px-w px-two" id="when">
    <div>
      <div class="px-head"><p class="px-chip">${t('when.chip')}</p><h2>${t('when.title')}</h2></div>
      <div class="px-panel px-note">
        <p class="px-name">${esc(t('when.card').name)}</p>
        <h3>${esc(t('when.card').h)}</h3>
        <p>${esc(t('when.card').p)}</p>
      </div>
    </div>
    <div>
      <div class="px-head px-head-sub"><p class="px-chip">${esc(t('cmp.name'))}</p><h3>${esc(t('cmp.title'))}</h3></div>
      <div class="px-panel px-note px-cmp-card">
        <p class="px-name px-cmp-head">${esc(t('cmp.themTitle'))}</p>
        <ul class="px-log px-cmp">
          ${t('cmp.them').map((x) => `<li class="them">${esc(x)}</li>`).join('')}
        </ul>
        <p class="px-name px-cmp-head px-cmp-head-ours">${esc(t('cmp.oursTitle'))}</p>
        <ul class="px-log px-cmp">
          ${t('cmp.ours').map((x) => `<li class="ours">${esc(x)}</li>`).join('')}
        </ul>
      </div>
    </div>
  </section>

  <section class="px-sec px-w" id="pricing" aria-labelledby="px-price">
    <div class="px-head"><p class="px-chip">${t('price.chip')}</p><h2 id="px-price">${t('price.title')}</h2></div>
    <ul class="px-eds">
      <li class="px-panel px-top">
        <p class="px-best">${esc(t('price.free').badge || '现在可用')}</p>
        <h3>${esc(t('price.free').h)}</h3>
        <p class="px-price"><b>${esc(t('price.free').amount)}</b></p>
        <p style="font-size:13px;margin:6px 0 0" data-testid="free-quota-note">${esc(fill(t('price.free').note, { n: freeN }))}</p>
        <p>${esc(t('price.free').p)}</p>
        <ul>${t('price.free').list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <a class="px-btn" href="${href('/create')}" data-link>${esc(t('price.free').cta)}</a>
      </li>
      <li class="px-panel">
        <h3>${esc(t('price.sample').h)}</h3>
        <p class="px-price"><b>${esc(t('price.sample').amount)}</b><span class="px-unit">${esc(t('price.sample').unit)}</span></p>
        <p>${esc(t('price.sample').p)}</p>
        <ul>${t('price.sample').list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <a class="px-btn px-btn-2" href="${href('/sample')}" data-link>${esc(t('price.sample').cta)}</a>
      </li>
      <li class="px-panel">
        <p class="px-best px-best-muted">${esc(t('price.paid').badge)}</p>
        <h3>${esc(t('price.paid').h)}</h3>
        <p class="px-price"><b>${esc(money.fmt(money.val))}</b><span class="px-unit">${esc(t('price.paid').unit)}</span></p>
        <p>${esc(t('price.paid').p)}</p>
        <ul>${t('price.paid').list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <a class="px-btn px-btn-2" href="${href('/create')}" data-link data-testid="cta-paid">${esc(t('price.paid').cta)}</a>
      </li>
    </ul>

    ${fullOpen ? `<div class="px-panel px-npc" data-npc>
      <div class="px-npc-copy">
        <p class="px-name">${esc(t('price.npc').h)}</p>
        <h3>${esc(t('price.npc').h2)}</h3>
        <p>${esc(fill(t('price.npc').p, { unit: primary.npc }))}</p>
      </div>
      <div class="px-npc-calc">
        <span class="px-npc-label">${esc(t('price.npc').label)}</span>
        <div class="px-npc-step" role="group" aria-label="${esc(t('price.npc').label)}">
          <button type="button" data-npc-step="-1" aria-label="−">−</button>
          <output data-npc-extra aria-live="polite">0</output>
          <button type="button" data-npc-step="1" aria-label="+">+</button>
        </div>
        <p class="px-npc-total"><span>${esc(t('price.npc').total)}</span><b data-npc-total>${esc(money.fmt(totalFor(0)))}</b></p>
      </div>
      <div class="px-region-table">
        <p class="px-name">${esc(t('price.regions').h)}</p>
        <p class="px-note-text">${esc(t('price.regions').p)}</p>
        <table>
          <thead><tr>${t('price.regions').cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${regionRows}</tbody>
        </table>
        <p class="px-note-text">${esc(t('price.note'))}</p>
        ${paidOpen ? '' : `<p class="px-note-text px-note-open">${esc(t('price.openNote'))}</p>`}
      </div>
    </div>` : `<div class="px-qa" style="margin-top:28px"><details class="px-panel"><summary>${isEn() ? 'Planned pricing details for the Full Gift (not open for payment yet)' : '查看规划中的「完整礼物」定价明细（准备中 · 暂不收款）'}</summary>
      <div class="px-npc" data-npc style="margin-top:0;padding:4px 24px 24px">
        <div class="px-npc-copy">
          <p class="px-name">${esc(t('price.npc').h)}</p>
          <h3>${esc(t('price.npc').h2)}</h3>
          <p>${esc(fill(t('price.npc').p, { unit: primary.npc }))}</p>
        </div>
        <div class="px-npc-calc">
          <span class="px-npc-label">${esc(t('price.npc').label)}</span>
          <div class="px-npc-step" role="group" aria-label="${esc(t('price.npc').label)}">
            <button type="button" data-npc-step="-1" aria-label="−">−</button>
            <output data-npc-extra aria-live="polite">0</output>
            <button type="button" data-npc-step="1" aria-label="+">+</button>
          </div>
          <p class="px-npc-total"><span>${esc(t('price.npc').total)}</span><b data-npc-total>${esc(money.fmt(totalFor(0)))}</b></p>
        </div>
        <div class="px-region-table">
          <p class="px-name">${esc(t('price.regions').h)}</p>
          <p class="px-note-text">${esc(t('price.regions').p)}</p>
          <table>
            <thead><tr>${t('price.regions').cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
            <tbody>${regionRows}</tbody>
          </table>
          <p class="px-note-text">${esc(t('price.note'))}</p>
          <p class="px-note-text px-note-open">${esc(t('price.openNote'))}</p>
        </div>
      </div>
    </details></div>`}
  </section>

  <section class="px-sec px-w px-two" id="about">
    <div>
      <div class="px-head"><p class="px-chip">${t('about.chip')}</p><h2>${t('about.title')}</h2></div>
      <div class="px-panel px-note">
        <p>${esc(t('about.p'))}</p>
        <p>${esc(t('about.p2'))}</p>
      </div>
    </div>
    <div>
      <div class="px-head px-head-sub"><p class="px-chip">${esc(t('log.name'))}</p><h3>${esc(t('log.title'))}</h3></div>
      <ol class="px-panel px-log">
        ${t('log.items').map((x) => `<li><p class="px-name">${esc(x.name)} <span>· ${esc(x.tag)}</span></p><h3>${esc(x.h)}</h3><p>${esc(x.p)}</p></li>`).join('')}
      </ol>
    </div>
  </section>

  <section class="px-sec px-w" id="press" aria-labelledby="px-press-h">
    <div class="px-head"><p class="px-chip">${t('press.chip')}</p><h2 id="px-press-h">${t('press.title')}</h2></div>
    <ul class="px-press">
      ${t('press.items').map((x) => `<li class="px-panel"><span class="px-hearts" role="img" aria-label="3">${heart(4)}${heart(4)}${heart(4)}</span><blockquote>${esc(x.quote)}</blockquote><p class="px-name">${esc(x.name)}</p></li>`).join('')}
    </ul>
  </section>

  <section class="px-sec px-w px-faq" id="faq" aria-labelledby="px-faq-h">
    <div class="px-head"><p class="px-chip">${t('faq.chip')}</p><h2 id="px-faq-h">${t('faq.title')}</h2><p class="px-note-text">${esc(t('faq.intro'))}</p></div>
    <div class="px-qa">
      ${faqItems.map((x) => `<details class="px-panel"><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join('')}
    </div>
  </section>

  <section class="px-end" aria-labelledby="px-end-h">
    <div class="px-scene" aria-hidden="true">
      <span class="px-cloud px-cl1">${cloud(7)}</span>
      <span class="px-cloud px-cl3">${cloud(6)}</span>
      <span class="px-qb px-qb3"></span>
      <span class="px-end-f px-char" style="background-image:url(img/chars/t_bun_green-walk.png)"></span>
      <span class="px-end-c px-char" style="background-image:url(img/chars/t_short_cap-walk.png)"></span>
    </div>
    <div class="px-w px-end-in">
      <p class="px-chip">${t('end.chip')}</p>
      <h2 id="px-end-h">${t('end.title')}</h2>
      <div class="px-acts">
        <a class="px-btn" href="${href('/create')}" data-link>${t('end.cta1')}</a>
        <a class="px-btn px-btn-2" href="${href('/sample')}" data-link>${t('end.cta2')}</a>
      </div>
    </div>
    <span class="px-ground" aria-hidden="true"></span>
  </section>`;

  // NPC 加购：基础价 + 额外数量 × 单价，实时更新总价（对齐 oingift 的「最终价格当场可见」）
  const box = main.querySelector('[data-npc]');
  if (box) {
    const out = box.querySelector('[data-npc-extra]');
    const total = box.querySelector('[data-npc-total]');
    let extra = 0;
    const paint = () => {
      out.textContent = String(extra);
      total.textContent = money.fmt(totalFor(extra));
    };
    box.querySelectorAll('[data-npc-step]').forEach((b) => b.addEventListener('click', () => {
      extra = Math.min(10, Math.max(0, extra + Number(b.dataset.npcStep)));
      paint();
      track('pricing_npc_changed', { extra, total: totalFor(extra) });
    }));
    paint();
  }

}
export async function sampleView(main) {
  const items = t('sample.items');
  document.title = `${t('sample.chip')} · ${t('brand')}`;
  main.innerHTML = `<section class="px-sec px-sample px-w">
    <p class="px-chip">${t('sample.chip')}</p>
    <h1>${t('sample.title')}</h1>
    <p class="px-panel px-note">${esc(t('sample.intro'))}</p>
    <ul class="px-heroes">
      ${items.map((it, i) => `<li class="px-panel"><span class="px-wscene"><img src="${SAMPLES[i].src}" alt="${esc(it.h)}" width="640" height="480"></span><h3>${esc(it.h)}</h3><p>${esc(it.p)}</p><button class="px-btn${i === 0 ? '' : ' px-btn-2'}" data-start="${SAMPLES[i].id}" data-testid="sample-start-${SAMPLES[i].id}">${esc(it.cta)}</button></li>`).join('')}
    </ul>
    <div id="sample-stage"></div>
    <p class="px-acts"><a class="px-btn px-btn-2" href="${href('/')}" data-link>${esc(t('sample.back'))}</a></p>
  </section>`;
  main.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => openSample(b.dataset.start)));
}
const SAMPLES = [
  { id: 'free-short', src: 'img/route-free-short.png' },
  { id: 'track', src: 'img/route-track.png' },
  { id: 'history', src: 'img/sample-history.png' },
];
const sampleTitle = (id) => {
  const i = SAMPLES.findIndex((x) => x.id === id);
  return i >= 0 ? t('sample.items')[i].h : t('sample.chip');
};
const SAMPLE_TITLES_FALLBACK = 'sample';
export function openSample(id) {
  track('play_started', { contentKind: 'public_sample' });
  openPlayer(href(`/sample/${id}/`), { title: sampleTitle(id), contentKind: 'public_sample', onFail: () => {
    $('#sample-stage').innerHTML = isEn()
      ? `<div class="notice error" role="alert">Could not load the sample.</div><div class="px-acts"><button class="px-btn px-btn-2" id="sample-retry">Retry</button><a class="px-btn" href="${href('/create')}" data-link>Make one</a></div>`
      : `<div class="notice error" role="alert">样例没有加载出来。</div><div class="px-acts"><button class="px-btn px-btn-2" id="sample-retry">重试</button><a class="px-btn" href="${href('/create')}" data-link>开始制作</a></div>`;
    $('#sample-retry').addEventListener('click', () => openSample(id));
  } });
}

/** full-screen player overlay (same-origin iframe). Reads the engine's read-only probe for play events. */
export function openPlayer(url, { title, backLabel = isEn() ? 'Close' : '关闭', onClose, onFail, giftId = null, versionId = null, contentKind = 'custom_free' } = {}) {
  const wrap = document.createElement('div'); wrap.className = 'player'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', title);
  wrap.innerHTML = `<div class="player-bar"><button class="btn small" data-close>← ${esc(backLabel)}</button><span class="muted" style="color:#f2f2f2">${esc(title)}</span><span style="width:64px"></span></div><iframe title="${esc(title)}" src="${esc(url)}" allow="autoplay; fullscreen"></iframe>`;
  document.body.append(wrap); document.body.style.overflow = 'hidden';
  const frame = wrap.querySelector('iframe');
  // 整屏浮层是模态的：打开时把焦点移进「关闭」按钮（键盘用户第一下 Tab 就在浮层里），
  // 关闭后把焦点还给打开它的那个人，焦点不会掉回 body。
  const returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const closeBtn = wrap.querySelector('[data-close]');
  try { closeBtn?.focus({ preventScroll: true }); } catch { /* ignore */ }
  let fg = 0, last = Date.now(), core = false, done = false, ok = false, paused = false;
  const base = { giftId, versionId, contentKind };
  const probe = () => { try { return frame.contentWindow.__PIXELLETTER__; } catch { return null; } };
  const loadTimer = setTimeout(() => { if (!probe()) { close(); onFail?.(); } }, 20000);
  frame.addEventListener('load', () => { setTimeout(() => { if (!probe()) { try { const t = frame.contentDocument?.body?.innerText || ''; if (/失败|not found/i.test(t)) { clearTimeout(loadTimer); close(); onFail?.(); } } catch { /* */ } } }, 4000); });
  const tick = setInterval(() => {
    const p = probe(); if (!p) return;
    if (!ok) { ok = true; clearTimeout(loadTimer); track('play_started', base); }
    const now = Date.now(); const vis = document.visibilityState === 'visible';
    if (vis) fg += now - last; last = now;
    if (!vis && !paused) { paused = true; track('play_paused', base); } else if (vis && paused) { paused = false; track('play_resumed', base); }
    try {
      const s = p.snapshot();
      if (!core && s.album > 0) { core = true; track('meaningful_interaction', base); }
      if (!done && s.ended) { done = true; track('play_completed', base); }
    } catch { /* ignore */ }
    if (fg >= 15000) { track('play_foreground_tick', { ...base, foregroundMs: fg }); fg = 0; }
  }, 1000);
  function close() {
    clearInterval(tick); clearTimeout(loadTimer); wrap.remove(); document.body.style.overflow = '';
    if (returnFocusTo && returnFocusTo.isConnected) { try { returnFocusTo.focus({ preventScroll: true }); } catch { /* ignore */ } }
    onClose?.();
  }
  // 播放器内的「回到封面」（如加载失败卡上的退路）通过一条固定消息请求关闭，只在同源 iframe 里生效
  function closeAll() { window.removeEventListener('message', onMsg); close(); }
  function onMsg(e) {
    if (e.source !== frame.contentWindow) return;
    if (e.origin !== location.origin) return;
    if (e.data?.type === '__PIXELLETTER__' && e.data?.event === 'close') closeAll();
  }
  wrap.querySelector('[data-close]').addEventListener('click', closeAll);
  window.addEventListener('message', onMsg);
  onLeave(closeAll);
  return { close: closeAll, frame };
}
