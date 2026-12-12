// 手机主路径预览：首屏主张（A/B 两版只换标题）→ 只问一件事 → 原话出现在可以打开的东西里 → 带原话进入现站制作流程。
// 纪律：
//   · 作者的原话只走 textContent / JSON，永远不经过 innerHTML，也不改写、翻译、润色。
//   · 不替作者编称呼、时间、地点、物件；第一屏只问一件事，其余留给现站流程。
//   · 页面上的条件以 /gift/api/v1/catalog 为准，取不到时才回落到 2026-12-08 核对过的数值。
import { memoryVariant } from './variant.js';

const API = '/gift/api/v1';
const RECHECK_DATE = '2026-12-08';
const SAMPLE_URL = '/gift/sample/free-short/';
// 首屏文案：实验组只换这一句，其余内容两版完全一致
const COPY = {
  A: '做一份可以玩的生日礼物',
  B: '把你一直记得的那件小事，送给过生日的那个人',
};
// 口令长度来自 apps/api/src/api.mjs 的服务端校验（“口令需要 4–32 个字”），目录接口不下发这一项
const PASSPHRASE = { min: 4, max: 32 };
// 2026-12-08 核对过的线上数值，仅在目录接口取不到时使用
const FALLBACK = {
  freeTrialsPerDay: 2, freeActiveGifts: 1, freeRetentionDays: 30, memoryTextChars: 500, catalogVersion: 'catalog-2026.11.05-2', templateVersion: 'pls-gift-1.2.0',
  capabilities: { trialEnabled: true, sharingEnabled: true, accountBindingEnabled: true, paymentEnabled: false, freeTrialsPerDay: 2 },
};

// 三种布景对应的「可以打开的东西」，与编译器实际渲染的物件一致
const BOX = {
  park: {
    src: 'assets/mailbox.png', w: 96, h: 192,
    open: '打开信箱', close: '合上信箱', kicker: '信箱里有一张折好的便条：',
    title: '你的原话会出现在家门口的信箱里',
    hint: '点一下信箱打开，再点一下合上。里面的字就是你刚写的原话。',
    note: '按你写的内容，这份礼物会从家门口的信箱开始，再走到公园长椅旁。',
  },
  library: {
    src: 'assets/open_book.png', w: 144, h: 96,
    open: '翻开书', close: '合上书', kicker: '书页里夹着一张便条：',
    title: '你的原话会夹在摊开的书页里',
    hint: '点一下书翻开，再点一下合上。里面的字就是你刚写的原话。',
    note: '你写到了图书馆：这份礼物会从图书馆靠窗的长桌开始。',
  },
  track: {
    src: 'assets/note.png', w: 96, h: 96,
    open: '打开便条', close: '合上便条', kicker: '便条上写着：',
    title: '你的原话会出现在跑道边递来的便条上',
    hint: '点一下便条打开，再点一下合上。里面的字就是你刚写的原话。',
    note: '你写到了操场：这份礼物会从跑道边开始。',
  },
};

const $ = (sel) => document.querySelector(sel);
const cp = (s) => [...String(s ?? '')].length; // 服务端按 Unicode 码点计数，这里一致
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

const el = {
  h1: $('#m4-h1'), termsList: $('#m4-terms-list'), termsSrc: $('#m4-terms-src'),
  ctaWrite: $('#m4-cta-write'), ctaSample: $('#m4-cta-sample'),
  text: $('#m4-text'), count: $('#m4-count'), err: $('#m4-err'), toBox: $('#m4-to-box'),
  box: $('#m4-box'), boxTitle: $('#m4-box-title'), boxHint: $('#m4-box-hint'),
  obj: $('#m4-obj'), sprite: $('#m4-sprite'), objLabel: $('#m4-obj-label'),
  note: $('#m4-note'), kicker: $('#m4-note-kicker'), noteText: $('#m4-note-text'),
  variantNote: $('#m4-variant-note'), handoff: $('#m4-handoff'), edit: $('#m4-edit'), status: $('#m4-status'),
};

let maxChars = FALLBACK.memoryTextChars;
let csrf = null;

// ---------------------------------------------------------------- 首屏文案（A/B）
const variant = new URLSearchParams(location.search).get('variant') === 'A' ? 'A' : 'B';
document.documentElement.dataset.variant = variant;
el.h1.textContent = COPY[variant];

// ---------------------------------------------------------------- 目录 → 首屏条件
async function loadCatalog() {
  try {
    const r = await fetch(`${API}/catalog`, { credentials: 'same-origin' });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.data ?? null;
  } catch { return null; }
}

function renderTerms(cat) {
  const caps = cat?.caps ?? {};
  const cap = cat?.capabilities ?? FALLBACK.capabilities;
  const products = cat?.catalog?.products ?? [];
  const free = products.find((p) => p.productId === 'free_trial');
  const paid = products.find((p) => p.productId === 'paid_gift');
  const full = products.find((p) => p.productId === 'full_gift');

  // 目录里的 products() 只下发付费商品；免费短篇没有商品条目时，
  // 「¥0」来自「试用开放 + 收款关闭」这两项能力，保存期取 caps.freeRetentionDays
  const freePrice = free?.priceMinor != null
    ? (free.priceMinor === 0 ? '¥0' : `¥${Math.round(free.priceMinor / 100)}`)
    : (cap.trialEnabled && !cap.paymentEnabled ? '¥0' : null);
  const days = num(free?.retentionDays, num(caps.freeRetentionDays, FALLBACK.freeRetentionDays));
  const trials = num(cap.freeTrialsPerDay, num(caps.freeTrialsPerDay, FALLBACK.freeTrialsPerDay));
  const kept = num(caps.freeActiveGifts, FALLBACK.freeActiveGifts);
  const paidOpen = !!(cap.paymentEnabled && paid?.enabled);
  const fullOpen = !!(cap.paymentEnabled && full?.enabled);

  const items = [freePrice ? `免费短篇 ${freePrice}，当场生成` : '免费短篇当场生成（金额以页面为准）', `生成后保存 ${days} 天`];
  if (cap.sharingEnabled === false) items.push('分享功能当前没有开放');
  else if (cap.accountBindingEnabled === false) items.push('分享需要先绑定邮箱；邮件服务当前没有配置，暂时无法开启分享');
  else items.push(`分享前要先绑定邮箱，并设置 ${PASSPHRASE.min}–${PASSPHRASE.max} 个字的口令`);
  items.push('对方凭链接和口令打开，可以玩，也可以直接读信');
  items.push(`每人每天 ${trials} 次免费生成，同时只保留 ${kept} 份免费作品`);
  if (paidOpen || fullOpen) items.push(`付费版${paidOpen ? '已开放' : '未开放'}，四场景完整礼物${fullOpen ? '已开放' : '尚未开放'}；金额以结账页为准`);
  else items.push('付费版与四场景完整礼物尚未开放，不收款');

  el.termsList.replaceChildren(...items.map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
  el.termsSrc.textContent = cat
    ? `以上取自商品目录（catalogVersion ${cat.catalog?.catalogVersion ?? FALLBACK.catalogVersion}，templateVersion ${cat.catalog?.templateVersion ?? FALLBACK.templateVersion}）；口令长度来自服务端校验规则。复核日期 ${RECHECK_DATE}。`
    : `商品目录暂时没有取到，显示的是 ${RECHECK_DATE} 核对过的数值。`;
  maxChars = num(caps.memoryTextChars, FALLBACK.memoryTextChars);
  paintCount();
}

function paintCount() {
  const n = cp(el.text.value);
  el.count.textContent = `${n}/${maxChars}`;
  el.count.style.color = n > maxChars ? 'var(--error)' : '';
  if (n > maxChars) el.err.textContent = `最多 ${maxChars} 个字（现在 ${n}）。我们不会替你删字，请自己改短一点。`;
  else if (el.err.textContent) el.err.textContent = '';
  el.toBox.disabled = n > maxChars;
}

// ---------------------------------------------------------------- 草稿持久化（防手滑刷新丢原话）
// 作者写了原话还没点「带这句原话继续做」就刷新 / 误关标签页时，原话必须还在。
// 只存本标签页的 sessionStorage：关掉标签页即消失，不会跨会话留下别人的原话。
const DRAFT_KEY = 'm4:draft-text';
const saveDraft = () => { try { sessionStorage.setItem(DRAFT_KEY, el.text.value); } catch { /* 隐私模式下写不进去就算了 */ } };
const clearDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } };
function restoreDraft() {
  let saved = null;
  try { saved = sessionStorage.getItem(DRAFT_KEY); } catch { /* ignore */ }
  if (!saved) return;
  el.text.value = saved; // 原样回填，不 trim、不改写
  const hint = document.createElement('p');
  hint.className = 'm4-restored';
  hint.id = 'm4-restored';
  hint.setAttribute('role', 'status');
  hint.setAttribute('data-testid', 'draft-restored');
  hint.textContent = '已恢复你刚才写的原话';
  el.err.insertAdjacentElement('afterend', hint);
}

// ---------------------------------------------------------------- 第一步：只问一件事
el.text.addEventListener('input', () => { saveDraft(); paintCount(); });
el.ctaWrite.addEventListener('click', () => { setTimeout(() => el.text.focus({ preventScroll: true }), 150); });

let currentVariant = 'park';
el.toBox.addEventListener('click', () => {
  const words = el.text.value; // 原样，不 trim、不改写
  if (!words.trim()) { el.err.textContent = '先写一句你记得的小事。'; el.text.focus(); return; }
  if (cp(words) > maxChars) { paintCount(); return; }
  currentVariant = memoryVariant({ originalText: words, placeLabel: '', title: '', sceneCategory: 'other' });
  const box = BOX[currentVariant];
  el.boxTitle.textContent = box.title;
  el.boxHint.textContent = box.hint;
  el.kicker.textContent = box.kicker;
  el.variantNote.textContent = box.note;
  el.sprite.src = box.src; el.sprite.width = box.w; el.sprite.height = box.h; el.sprite.style.width = `${box.w}px`;
  el.noteText.textContent = words; // 原话逐字进入便条
  setOpen(false);
  el.box.hidden = false;
  el.box.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

el.edit.addEventListener('click', () => {
  el.box.hidden = true;
  el.status.textContent = '';
  el.text.focus();
  document.getElementById('m4-ask')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ---------------------------------------------------------------- 第二步：真的可以打开 / 合上
function setOpen(open) {
  el.obj.setAttribute('aria-expanded', String(open));
  el.objLabel.textContent = open ? BOX[currentVariant].close : BOX[currentVariant].open;
  el.note.hidden = !open;
}
el.obj.addEventListener('click', () => setOpen(el.obj.getAttribute('aria-expanded') !== 'true'));

// ---------------------------------------------------------------- 带原话进入现站制作流程
async function api(method, path, body, headers = {}) {
  const h = { ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (csrf && method !== 'GET') h['x-csrf-token'] = csrf;
  const r = await fetch(API + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
  let j = null; try { j = await r.json(); } catch { /* 非 JSON */ }
  if (!r.ok) throw new Error(j?.error?.message || `服务暂时不可用（${r.status}）`);
  return j.data;
}

async function ensureSession() {
  const s = await api('GET', '/session');
  if (s.authenticated) { csrf = s.csrfToken; return s; }
  const n = await api('POST', '/sessions/anonymous', {}); // 这条路由不要求 CSRF
  csrf = n.csrfToken;
  return n;
}

const memId = () => `mem_${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;

el.handoff.addEventListener('click', async () => {
  const words = el.text.value;
  if (!words.trim() || cp(words) > maxChars) { el.status.className = 'm4-status err'; el.status.textContent = '先写一句你记得的小事。'; return; }
  el.handoff.disabled = true;
  el.status.className = 'm4-status';
  el.status.textContent = '正在把这句原话存进你的草稿……';
  try {
    await ensureSession();
    const draft = await api('POST', '/drafts', { plan: 'free', captureMode: 'questions' });
    await api('PATCH', `/drafts/${draft.id}`, {
      memories: [{
        id: memId(), title: '', originalText: words,
        source: { kind: 'manual', referenceId: null, paragraphIndex: null },
        sceneCategory: 'other', confirmed: false, order: 0,
        objectLabel: '', timeText: '', placeLabel: '', interaction: 'find_object', photoAssetId: null,
      }],
    }, { 'If-Match': String(draft.revision) });
    // 读回来核对：存进去的必须和刚写的一字不差，不一致就停在这里，不往流程里送
    const saved = await api('GET', `/drafts/${draft.id}`);
    if (saved?.memories?.[0]?.originalText !== words) throw new Error('草稿里的原话和刚写的不一致，已经停下来，没有继续。');
    clearDraft(); // 原话已经存进草稿并核对过，这里可以放心清掉本标签页的暂存
    el.status.textContent = '原话已存好，正在进入制作流程……';
    location.href = `/gift/create/${draft.id}/memories`;
  } catch (e) {
    el.status.className = 'm4-status err';
    el.status.textContent = `${e.message || '出了点问题'} 你的原话还在输入框里，没有丢，可以再试一次。`;
    el.handoff.disabled = false;
  }
});

// ---------------------------------------------------------------- 先拆一份样例（公开虚构样例）
el.ctaSample.addEventListener('click', () => {
  const wrap = document.createElement('div');
  wrap.className = 'player';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', '虚构样例');
  // 这里只有常量，没有用户输入
  wrap.innerHTML = '<div class="player-bar"><button class="btn small" type="button" data-close>← 关闭样例</button>'
    + '<span style="color:#f2f2f2;font-size:13px">虚构样例 · 人物地点回忆都是编的</span><span style="width:56px"></span></div>'
    + `<iframe title="虚构样例" src="${SAMPLE_URL}" allow="autoplay; fullscreen"></iframe>`;
  document.body.append(wrap);
  document.body.style.overflow = 'hidden';
  const frame = wrap.querySelector('iframe');
  const close = () => { clearTimeout(timer); wrap.remove(); document.body.style.overflow = ''; };
  const fail = () => {
    if (!wrap.isConnected) return;
    frame.remove();
    const box = document.createElement('div');
    box.className = 'px-w';
    box.style.padding = '32px 0';
    const p = document.createElement('p');
    p.className = 'notice error';
    p.textContent = '样例没有加载出来。';
    const a = document.createElement('a');
    a.className = 'btn';
    a.href = SAMPLE_URL;
    a.textContent = '直接打开样例';
    box.append(p, a);
    wrap.append(box);
  };
  const timer = setTimeout(() => { try { if (!frame.contentWindow?.__PIXELLETTER__) fail(); } catch { fail(); } }, 20000);
  wrap.querySelector('[data-close]').addEventListener('click', close);
});

// ---------------------------------------------------------------- 启动
restoreDraft();
renderTerms(await loadCatalog());
