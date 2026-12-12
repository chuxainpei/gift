import { api, ApiFail, esc, href, go, catalog, track, toast, dialog, confirmDialog, cp, onLeave, $, $$, uuid, csrfToken } from './core.js';
import { DraftStore } from './draft-store.js';

const CATS = [['library', '图书馆'], ['campus', '教室或校园'], ['park', '公园'], ['home', '家里'], ['street', '路上'], ['cafe', '吃饭或咖啡'], ['online', '网上'], ['other', '其他']];
const catLabel = (c) => CATS.find((x) => x[0] === c)?.[1] ?? '其他';
const srcLabel = (m, d) => m.source?.kind === 'text' ? `来自粘贴文字第 ${(m.source.paragraphIndex ?? 0) + 1} 段` : m.source?.kind === 'question' ? '来自引导问题' : m.source?.kind === 'photo_caption' ? '来自照片说明' : '你手动写下';
const STEPS = [['capture', '采集回忆'], ['memories', '整理记忆卡'], ['style', '布景与人物'], ['review', '确认并生成']];
const memId = () => `mem_${uuid().replace(/-/g, '').slice(0, 16)}`;
/** the route's scene names come from the server catalog, never hardcoded here */
const routePath = (cat, routeId) => {
  const r = (cat?.catalog?.routes ?? []).find((x) => x.routeId === routeId);
  const names = (r?.scenes ?? []).map((s) => s.name).filter(Boolean);
  return names.length ? names.join(' → ') : (r?.title ?? '这条路线');
};
const TRACK_WORDS = ['操场', '跑道', '田径', '一圈', '跑圈', '球场'];
const LIBRARY_WORDS = ['图书馆', '自习室', '阅览室', '书架', '闭馆'];
function draftVariant(d) {
  const mems = [...(d?.memories || [])];
  const first = mems.filter((m) => m.confirmed && m.originalText?.trim()).sort((a, b) => a.order - b.order)[0]
    || mems.filter((m) => m.originalText?.trim()).sort((a, b) => a.order - b.order)[0];
  if (!first) return 'park';
  const hay = [first.placeLabel, first.title, first.originalText].filter(Boolean).join(' ');
  if (TRACK_WORDS.some((k) => hay.includes(k))) return 'track';
  if (first.sceneCategory === 'library' || LIBRARY_WORDS.some((k) => hay.includes(k))) return 'library';
  return 'park';
}
function variantSceneTitle(variant) {
  if (variant === 'library') return '图书馆 · 靠窗的长桌';
  if (variant === 'track') return '操场 · 最后一圈';
  return '家门口的小路与信箱 → 公园长椅';
}
function variantSceneDesc(variant) {
  if (variant === 'library') return '单场景模板布景——在长桌边读到便条与你的原话，最后打开结尾信。';
  if (variant === 'track') return '单场景模板布景——在跑道边相遇、走完最后一小段，再读结尾信。';
  return '两场景模板布景——读过信箱里的便条后走到长椅旁，最后打开结尾信。';
}
function variantSceneCopy(variant) {
  return `布景：${variantSceneTitle(variant)}（${variantSceneDesc(variant).replace('——', '）——')}`;
}
const GENERIC_WISHES = ['生日快乐', '纪念日快乐', '节日快乐', '我爱你', '爱你', '喜欢你', '想你', '永远在一起', '一直在一起', '谢谢你', '新年快乐', '开心', '快乐', '幸福', '情人节快乐', '520', '1314']
  .sort((a, b) => b.length - a.length);
function isGenericDetail(text, names = []) {
  let t = String(text ?? '').trim();
  if (!t) return true;
  for (const n of names.filter(Boolean)) t = t.split(n).join('');
  t = t.replace(/[\s\p{P}\p{S}]/gu, '');
  for (const g of GENERIC_WISHES) t = t.split(g).join('');
  t = t.replace(/[啊呀呢吧哦噢哈嘿的了我你]/g, '');
  return cp(t) < 4;
}
const namesOf = (d) => [d?.names?.recipient?.trim(), d?.names?.sender?.trim()].filter(Boolean);
function photoThumbHtml(a, alt = '回忆照片') {
  if (!a?.previewUrl) return '<div class="thumb"></div>';
  const c = a.crop;
  if (c && (c.w < 0.999 || c.h < 0.999 || c.x > 0.001 || c.y > 0.001)) {
    const w = Math.max(c.w || 1, 0.05), h = Math.max(c.h || 1, 0.05);
    const x = Math.max(c.x || 0, 0), y = Math.max(c.y || 0, 0);
    return `<div class="thumb-crop"><img src="${esc(a.previewUrl)}" alt="${esc(alt)}" style="width:${(100 / w).toFixed(2)}%;height:${(100 / h).toFixed(2)}%;left:${(-x / w * 100).toFixed(2)}%;top:${(-y / h * 100).toFixed(2)}%"></div>`;
  }
  return `<img class="thumb" src="${esc(a.previewUrl)}" alt="${esc(alt)}">`;
}
/** 答案变游戏草稿的编辑入口：多幕（facts.length>1）进多幕编辑器，其余进单幕编辑器；始终沿用同一草稿 ID */
const answerEditPath = (id, factCount) => (factCount > 1 ? `/create/answer-to-game/multi/${id}` : `/create/answer-to-game/${id}`);

// ============================================================ /create
export async function createView(main) {
  const s = await import('./core.js').then((m) => m.ensureSession());
  const cat = await catalog();
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode') || sessionStorage.getItem('gift:mode');
  let drafts = []; try { drafts = (await api('GET', '/drafts')).items.filter((d) => d.status === 'DRAFT'); } catch { /* list optional */ }
  main.innerHTML = `<div class="wrap app" style="max-width:860px">
    <span class="chip">开始</span><h1>先做一小段<em>我们的回忆</em></h1>
    <p class="muted">只需要两个称呼和一件你记得的具体小事。不用登录，草稿保存在你的这个浏览器会话里；以后想跨设备保存或分享，再绑定邮箱。</p>
    ${drafts.length ? `<div class="card" style="margin:20px 0"><h2 style="font-size:var(--fs-l)">继续上次的草稿</h2>${drafts.slice(0, 5).map((d) => `<div class="list-item"><div><b>${esc(d.names?.recipient ? `给${d.names.recipient}的回忆` : '还没写称呼的草稿')}</b><div class="muted">${d.flowVersion === 'answer_to_game_v1' ? `答案变游戏 · 已填 ${d.factCount ?? 0} 幕` : `${d.memoryCount} 张记忆卡 · ${d.plan === 'full' ? '完整礼物草稿' : '免费短篇'}`}</div></div><a class="btn small" href="${href(d.flowVersion === 'answer_to_game_v1' ? answerEditPath(d.id, d.factCount ?? 0) : `/create/${d.id}/capture`)}" data-link data-testid="continue-draft">继续</a></div>`).join('')}<p class="muted" style="margin-top:10px">新建一份不会覆盖这些草稿。</p></div>` : ''}
    <h2 style="font-size:var(--fs-l);margin-top:28px">从哪里开始？</h2>
    <div class="grid3" style="margin-top:12px">
      ${modeBtn('questions', '回答几个问题', '7 个可跳过的小问题', mode)}${modeBtn('photo', '从照片开始', '先选照片用途再上传', mode)}${modeBtn('text', '放入已有文字', '粘贴或上传 TXT / MD', mode)}
    </div>
    <p class="muted" style="margin-top:16px">三个入口是同一份草稿的不同编辑方式，之后可以随时切换。</p>
    ${cat.capabilities?.answerToGameEnabled ? `<div class="card accent-ring" style="margin-top:18px"><span class="badge">新流程</span><h3 style="margin:8px 0">按一幕幕小事定制动作与场景</h3><p class="muted">选好当时的地点、互动动作和那件小物件，先核对每一步怎么演，再生成专属礼物。</p><div class="btn-row" style="margin-top:14px"><a class="btn primary" href="${href('/create/answer-to-game')}" data-link data-testid="new-answer-to-game">从一件真事开始</a><a class="btn" href="${href('/create/answer-to-game/multi')}" data-link data-testid="new-answer-to-game-multi">试做多幕版（最多 3 幕）</a></div></div>` : ''}
    <div id="create-err"></div>

    <section style="padding:48px 0 0">
      <div class="sec-head"><span class="chip">接下来</span><h2>接下来<em>会发生什么</em></h2></div>
      <div class="grid3">
        <div class="card"><h3>写下来</h3><p class="muted">每写下一段回忆，它会变成一张记忆卡。你随时能改、能删、能重新排序。</p></div>
        <div class="card"><h3>确认一次</h3><p class="muted">生成之前你会看到全部要被放进去的原话、人物和布景。确认之前不会生成任何东西。</p></div>
        <div class="card"><h3>送出去</h3><p class="muted">作品默认只有你能看到。绑定邮箱后设一个口令，把链接发给对方就行。</p></div>
      </div>
    </section>

    <section style="padding:32px 0 0">
      <div class="card" style="display:flex;gap:20px;align-items:center;flex-wrap:wrap">
        <img src="img/route-free-short.png" alt="" class="pix" style="width:180px;border:2px solid var(--px-line)" width="640" height="480">
        <div style="flex:1;min-width:240px">
          <span class="badge fict">虚构样例</span>
          <h3 style="margin:8px 0">先看一个完整样例</h3>
          <p class="muted">用和你一样的流程、由真实生产线生成的短篇：图书馆靠窗长桌，把书边留着的那块饼干收好。2–3 分钟。</p>
        </div>
        <a class="btn" href="${href('/sample')}" data-link>玩样例</a>
      </div>
    </section></div>`;
  main.querySelectorAll('[data-new]').forEach((b) => b.addEventListener('click', async () => {
    const modeKey = b.dataset.new;
    b.disabled = true; b.textContent = '正在新建…';
    try {
      const d = await api('POST', '/drafts', { plan: 'free', captureMode: modeKey });
      track('capture_start', { contentKind: 'custom_free' }); track('capture_mode_selected', { contentKind: 'custom_free', source: modeKey });
      sessionStorage.removeItem('gift:mode');
      if (modeKey === 'photo' || modeKey === 'text') sessionStorage.setItem('gift:focus-tab', modeKey);
      go(`/create/${d.id}/capture`);
    } catch (e) { b.disabled = false; b.textContent = '从这里开始'; $('#create-err').innerHTML = `<div class="notice error" role="alert">${esc(e.message)}</div>`; }
  }));
  // clicking the card selects that entry; the button inside starts it
  main.querySelectorAll('[data-entry]').forEach((c) => c.addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) return;
    main.querySelectorAll('[data-entry]').forEach((x) => x.removeAttribute('data-selected'));
    c.setAttribute('data-selected', 'true');
    sessionStorage.setItem('gift:mode', c.dataset.entry);
  }));
  void s; void cat;
}
const modeBtn = (m, t, d, sel) => `<div class="card entry" data-entry="${m}" data-testid="entry-${m}"${sel === m ? ' data-selected="true"' : ''}>
  <h3>${esc(t)}</h3><p class="muted">${esc(d)}</p>
  <button type="button" class="btn small primary" data-new="${m}" data-testid="new-${m}" style="align-self:flex-start">从这里开始</button></div>`;

// ============================================================ shared shell
async function loadDraft(id) { return api('GET', `/drafts/${id}`); }
function shell(main, draft, step, inner) {
  main.innerHTML = `<div class="wrap app"><div class="cap-grid">
    <div class="steps-col"><ol class="steps" aria-label="制作步骤">${STEPS.map(([k, t], i) => `<li><a href="${href(`/create/${draft.id}/${k}`)}" data-step-to="/create/${draft.id}/${k}" data-link ${k === step ? 'aria-current="step"' : ''}><span class="n">${i + 1}</span>${t}</a></li>`).join('')}</ol>
      <p class="muted desk-only" style="margin-top:16px;padding:0 12px">${draft.plan === 'full' ? '完整礼物草稿（准备中，暂不能生成）' : '免费短篇'}</p></div>
    <div class="editor"><div class="savebar"><div class="savebar-status"><span id="save-state" class="save-state" role="status" aria-live="polite"></span><span id="unsaved-detail-note" class="unsaved-note" hidden>还有一段刚写的话未放进记忆卡，点下一步会自动收好</span></div><button class="btn small mobile-only" type="button" id="pv-toggle" aria-expanded="false">预览</button></div>${inner}</div>
    <div class="pv-backdrop" id="pv-backdrop" hidden></div>
    <aside class="preview drawer" id="preview" aria-label="结果预览"></aside>
  </div></div>`;
  const pvEl = $('#preview'), pvBtn = $('#pv-toggle'), pvBack = $('#pv-backdrop');
  const setPvOpen = (open) => {
    if (open) $$('#toast .toast:not([data-has-action])').forEach((x) => x.remove());
    pvEl.classList.toggle('open', open);
    if (pvBack) pvBack.hidden = !open;
    if (pvBtn) { pvBtn.setAttribute('aria-expanded', String(open)); pvBtn.textContent = open ? '收起预览' : '预览'; }
  };
  pvBtn?.addEventListener('click', () => setPvOpen(!pvEl.classList.contains('open')));
  pvBack?.addEventListener('click', () => setPvOpen(false));
  pvEl.addEventListener('click', (e) => { if (e.target.closest('[data-pv-close]')) setPvOpen(false); });
  const onEsc = (e) => { if (e.key === 'Escape' && pvEl.classList.contains('open')) setPvOpen(false); };
  document.addEventListener('keydown', onEsc);
  const store = new DraftStore(draft, $('#save-state'));
  onLeave(async () => { document.removeEventListener('keydown', onEsc); await store.flush(); store.destroy(); });
  const paint = () => { pvEl.innerHTML = previewHtml(store.view, step); };
  store.onChange(paint); paint();
  return store;
}
function readyCount(d) {
  const ns = namesOf(d);
  return (d.memories || []).filter((m) => m.confirmed && m.originalText?.trim() && !isGenericDetail(m.originalText, ns)).length;
}
function previewHtml(d, step) {
  const n = readyCount(d);
  const mem = (d.memories || []).filter((m) => m.originalText?.trim());
  const hasConfirmedGeneric = !n && mem.some((m) => m.confirmed);
  const rawDetail = document.querySelector('#detail')?.value?.trim() || '';
  const unsaved = rawDetail && !mem.some((m) => m.originalText.trim() === rawDetail) ? rawDetail : '';
  const unsavedObj = document.querySelector('#obj')?.value?.trim() || '';
  return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px"><h3 style="margin:0">预览 <span class="muted" style="font-weight:400">只显示你写下的内容</span></h3><button type="button" class="btn small mobile-only" data-pv-close>收起</button></div>
    <p class="progress-note" data-testid="ready-note">${n ? (step === 'review' ? `已收集 ${n} 段回忆，可以生成免费短篇了` : `已收集 ${n} 段回忆，可以去确认并生成`) : hasConfirmedGeneric ? '已勾选的记忆卡还缺一点具体细节（在“整理记忆卡”里补充）' : mem.length ? '记忆卡还没确认（在“整理记忆卡”里确认）' : unsaved ? '刚写下一段回忆，点下一步会自动收进记忆卡' : '再写一句你记得的小事，就能放进这张地图。'}</p>
    <div class="pv-card"><div class="src">称呼</div>${d.names?.recipient ? `给 <b>${esc(d.names.recipient)}</b>` : '<span class="muted">对方的称呼还没填</span>'} · ${d.names?.sender ? `来自 <b>${esc(d.names.sender)}</b>` : '<span class="muted">你的称呼还没填</span>'}</div>
    ${mem.map((m) => `<div class="pv-card"><div class="src">${esc(srcLabel(m))} · ${m.confirmed ? '已确认' : '未确认'}</div>“${esc(m.originalText)}”${m.objectLabel ? `<div class="src">物件：${esc(m.objectLabel)}</div>` : ''}</div>`).join('')}
    ${unsaved ? `<div class="pv-card"><div class="src">刚写下（点下一步自动收进记忆卡）</div>“${esc(unsaved)}”${unsavedObj ? `<div class="src">物件：${esc(unsavedObj)}</div>` : ''}</div>` : ''}
    ${d.letters?.opening ? `<div class="pv-card"><div class="src">开场信</div>${esc(d.letters.opening.slice(0, 120))}${cp(d.letters.opening) > 120 ? '…' : ''}</div>` : ''}
    ${d.letters?.ending ? `<div class="pv-card"><div class="src">结尾信</div>${esc(d.letters.ending.slice(0, 120))}${cp(d.letters.ending) > 120 ? '…' : ''}</div>` : ''}
  </div>`;
}
function bottomCta(main, html) { const b = document.createElement('div'); b.className = 'bottom-cta'; b.innerHTML = html; main.append(b); return b; }

// ============================================================ capture
export async function captureView(main, { draftId }) {
  const [draft, cat] = await Promise.all([loadDraft(draftId), catalog()]);
  const qb = cat.questionBank;
  const store = currentStore = shell(main, draft, 'capture', `
    <h1>采集<em>回忆</em></h1>
    <div class="card" style="margin-bottom:20px">
      <div class="grid2" style="gap:12px">
        <div class="field"><label for="n-recipient">对方的称呼 <span class="count" data-count="n-recipient"></span></label><input id="n-recipient" type="text" maxlength="20" autocomplete="off" placeholder="比如：小满" data-testid="name-recipient"></div>
        <div class="field"><label for="n-sender">你的称呼 <span class="count" data-count="n-sender"></span></label><input id="n-sender" type="text" maxlength="20" autocomplete="off" placeholder="比如：阿禾" data-testid="name-sender"></div>
      </div>
      <div class="field"><label for="detail">一件你记得的具体小事 <span class="hint">我们会保留你的原话</span> <span class="count" data-count="detail"></span></label>
        <textarea id="detail" maxlength="500" placeholder="比如：图书馆快闭馆时，你把最后一块饼干留给了我。" data-testid="detail"></textarea>
        <div class="field-error" id="detail-err" role="alert"></div></div>
      <div class="grid2" style="gap:12px">
        <div class="field"><label for="obj">那件东西 <span class="hint">可选，最多 12 字</span></label><input id="obj" type="text" maxlength="12" placeholder="比如：饼干" data-testid="object"></div>
        <div class="field"><label for="cat">发生在哪类地方</label><select id="cat" data-testid="category">${CATS.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      </div>
      <div class="btn-row"><button class="btn primary" type="button" id="add-mem" data-testid="add-memory">放进记忆卡</button><span class="muted" id="mem-count"></span></div>
    </div>
    <div class="tabs" role="tablist" aria-label="输入方式">
      <button role="tab" data-tab="questions" data-testid="tab-questions">回答问题</button><button role="tab" data-tab="photo" data-testid="tab-photo">照片</button><button role="tab" data-tab="text" data-testid="tab-text">已有文字</button>
    </div>
    <div id="panel"></div>
    <div class="btn-row desk-only" style="margin-top:24px"><a class="btn primary" href="${href(`/create/${draft.id}/memories`)}" data-step-to="/create/${draft.id}/memories" data-link data-testid="next-memories">下一步：整理记忆卡</a></div>`);
  bottomCta(main, `<a class="btn primary" href="${href(`/create/${draft.id}/memories`)}" data-step-to="/create/${draft.id}/memories" data-link>下一步：整理记忆卡</a>`);
  const v = () => store.view;
  const refreshPreview = () => { const pv = $('#preview'); if (pv) pv.innerHTML = previewHtml(v(), 'capture'); };
  // names
  const nr = $('#n-recipient'), ns = $('#n-sender'), detailEl = $('#detail'), objEl = $('#obj'), unsavedNote = $('#unsaved-detail-note');
  nr.value = v().names?.recipient ?? ''; ns.value = v().names?.sender ?? '';
  const updatePendingNote = () => { if (unsavedNote) unsavedNote.hidden = !detailEl.value.trim(); };
  const counters = () => {
    for (const [id, max] of [['n-recipient', 20], ['n-sender', 20], ['detail', 500]]) {
      const el = $(`[data-count=${id}]`); const n = cp($(`#${id}`).value);
      el.textContent = `${n}/${max}`; el.style.color = n > max ? 'var(--error)' : '';
    }
    updatePendingNote();
  };
  const saveNames = () => { counters(); if (cp(nr.value) <= 20 && cp(ns.value) <= 20) store.set({ names: { recipient: nr.value.trim(), sender: ns.value.trim() } }); };
  nr.addEventListener('input', saveNames); ns.addEventListener('input', saveNames);
  // funnel step 2 「写下第一句」: the fact that the first sentence exists, never the sentence itself (events carry no text)
  let firstSentenceTracked = false;
  detailEl.addEventListener('input', () => {
    $('#detail-err').textContent = ''; counters(); refreshPreview();
    if (!firstSentenceTracked && detailEl.value.trim()) { firstSentenceTracked = true; track('first_sentence_written', { contentKind: 'custom_free' }); }
  });
  objEl.addEventListener('input', () => { if (detailEl.value.trim()) refreshPreview(); });
  counters();
  const memCount = () => { const n = (v().memories || []).length; $('#mem-count').textContent = n ? `已有 ${n} 张记忆卡` : ''; };
  memCount(); store.onChange(memCount);
  const autoPhotoAssetId = (mems) => {
    if (mems.some((m) => m.photoAssetId)) return null;
    const ready = (v().assets || []).find((a) => a.purpose === 'memory_photo' && a.state === 'ready');
    return ready ? ready.id : null;
  };
  const tryAddDetailMemory = ({ silentToast = false } = {}) => {
    const t = detailEl.value.trim(); const err = $('#detail-err');
    if (!t) { err.textContent = '再写一句你记得的小事，就能放进这张地图。'; return { ok: false, empty: true }; }
    if (cp(t) > 500) { err.textContent = '一张记忆卡最多 500 字；长一些的内容可以用“已有文字”入口作为信。'; return { ok: false }; }
    if (isGenericDetail(t, [nr.value.trim(), ns.value.trim()].filter(Boolean))) { err.textContent = '这句更像一句祝福，或细节还太短。写一个只有你们知道的细节吧，比如一个地点、一件东西或一件小事。'; return { ok: false }; }
    if (cp(objEl.value) > 12) { err.textContent = '物件名称最多 12 个字'; return { ok: false }; }
    err.textContent = '';
    const mems = [...(v().memories || [])];
    if (!mems.some((m) => m.originalText.trim() === t)) {
      const photoAssetId = autoPhotoAssetId(mems);
      mems.push({ id: memId(), title: '', originalText: t, source: { kind: 'manual', referenceId: null, paragraphIndex: null }, sceneCategory: $('#cat').value, confirmed: false, order: mems.length, objectLabel: objEl.value.trim(), timeText: '', placeLabel: '', interaction: 'find_object', photoAssetId });
      detailEl.value = ''; objEl.value = ''; counters();
      store.set({ memories: mems });
      if (!silentToast) toast(photoAssetId ? '已放进记忆卡，并自动关联你上传的回忆照片' : '已放进记忆卡，下一步里确认它');
    } else {
      detailEl.value = ''; objEl.value = ''; counters(); refreshPreview();
      if (!silentToast) toast('这句已经在记忆卡里了');
    }
    return { ok: true };
  };
  $('#add-mem').addEventListener('click', () => { tryAddDetailMemory(); });
  for (const link of $$('[data-step-to]', main)) {
    link.addEventListener('click', async (e) => {
      if (!detailEl.value.trim()) return;
      const target = link.dataset.stepTo;
      if (target.endsWith('/capture')) return;
      e.preventDefault(); e.stopPropagation();
      const r = tryAddDetailMemory({ silentToast: true });
      if (!r.ok) { detailEl.focus(); detailEl.scrollIntoView({ block: 'center' }); return; }
      await store.flush();
      toast(target.endsWith('/memories') ? '已自动把刚写的话收进记忆卡，请在下面确认它' : '已自动把刚写的话收进记忆卡（生成前记得在“整理记忆卡”里确认）');
      go(target);
    });
  }
  // tabs
  const tabs = $$('[data-tab]');
  const show = (t) => {
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    if (v().captureMode !== t) { store.set({ captureMode: t }); track('capture_mode_selected', { contentKind: 'custom_free', source: t }); }
    const p = $('#panel');
    if (t === 'questions') questionsPanel(p, store, qb); else if (t === 'photo') photoPanel(p, store, cat); else textPanel(p, store);
  };
  tabs.forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
  const qTab = new URLSearchParams(location.search).get('tab');
  const focusTab = sessionStorage.getItem('gift:focus-tab');
  if (focusTab) sessionStorage.removeItem('gift:focus-tab');
  const activeTab = ['questions', 'photo', 'text'].includes(qTab)
    ? qTab
    : ['questions', 'photo', 'text'].includes(focusTab)
      ? focusTab
      : ['questions', 'photo', 'text'].includes(v().captureMode)
        ? v().captureMode
        : 'questions';
  show(activeTab);
  if (['photo', 'text'].includes(qTab) || ['photo', 'text'].includes(focusTab)) {
    setTimeout(() => {
      const tabsEl = main.querySelector('.tabs');
      if (tabsEl) tabsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }
}

// ---- questions
const CORE_ORDER = ['Q01', 'Q03', 'Q05', 'Q06', 'Q11', 'Q17', 'Q28'];
function questionsPanel(p, store, qb) {
  let idx = 0, all = false;
  const answerOf = (qid) => (store.view.answers || []).find((a) => a.questionId === qid);
  const setAnswer = (qid, a) => { const list = (store.view.answers || []).filter((x) => x.questionId !== qid); if (a) list.push({ questionId: qid, ...a }); store.set({ answers: list }); };
  const visible = (q) => q.id !== 'Q04' && (!q.condition || (q.condition.requires === 'hasMemory' && (store.view.memories || []).length));
  const coreQs = () => CORE_ORDER.map((id) => qb.questions.filter(visible).find((q) => q.id === id)).filter(Boolean);
  const qHtml = (q) => {
    const a = answerOf(q.id); const vals = a?.state === 'answered' ? [].concat(a.value?.optionId ? 'write_own' : a.value) : [];
    return `<div class="q card" data-q="${q.id}"><div class="muted">${q.core ? '核心问题' : '可选问题'}${q.multi ? (q.id === 'Q29' ? ' · 可多选' : ' · 最多选 3 项') : ''}</div>
      <h3>${esc(q.text)}</h3>
      <div class="opts" role="group" aria-label="${esc(q.text)}">${q.options.map((o) => `<button type="button" class="opt" data-opt="${o.id}" aria-pressed="${vals.includes(o.id)}">${esc(o.label)}</button>`).join('')}</div>
      <div class="opts">${!q.multi ? `<button type="button" class="opt sub" data-own aria-pressed="${vals.includes('write_own')}">自己写</button>` : ''}<button type="button" class="opt sub" data-skip="not_sure" aria-pressed="${a?.state === 'skipped' && a.value === 'not_sure'}">记不清/不适用</button><button type="button" class="opt sub" data-skip="later" aria-pressed="${a?.state === 'skipped' && a.value === 'later'}">稍后再填</button></div>
      ${!q.multi ? `<div class="own" ${vals.includes('write_own') ? '' : 'hidden'}><div class="field"><label>你的说法 <span class="hint">保存为你的原话，不做 AI 理解</span></label><input type="text" maxlength="200" data-own-text value="${esc(a?.value?.text ?? '')}"></div>
        <div class="field"><label>它更接近哪类场景</label><select data-own-cat>${CATS.map(([k, l]) => `<option value="${k}" ${a?.value?.sceneCategory === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div><button type="button" class="btn small" data-own-save>保存</button></div>` : ''}
      ${q.id === 'Q23' && a?.state === 'answered' ? `<div class="notice">选择不等于已经写好一张记忆卡。如果这件事真的发生过，写一句当时的细节吧。<div class="btn-row" style="margin-top:8px"><button type="button" class="btn small" data-q23>把这件事写成记忆卡</button></div></div>` : ''}
      ${q.id === 'Q28' ? `<div class="field" style="margin-top:10px"><label for="ending">写一句你自己的话 <span class="hint">会出现在结尾信里，原样保留</span> <span class="count" id="ending-count"></span></label><textarea id="ending" maxlength="3000" data-testid="ending-letter" placeholder="留空也可以：信纸上会放一句温和的默认寄语。">${esc(store.view.letters?.ending ?? '')}</textarea></div>` : ''}
      ${q.id === 'Q05' && ['q05.about_8', 'q05.about_12'].includes(a?.value) ? '<p class="muted">免费短篇约 2–3 分钟；更长的时长需要完整礼物承载更多内容。这里只记下你的偏好，不会收费，也不会删掉你的选择。</p>' : ''}
    </div>`;
  };
  const paint = () => {
    // 记住哪些章节是展开的：paint 会重建 innerHTML，不记住就会在每次点选项后全部收起
    const openChapters = new Set([...p.querySelectorAll('details[data-ch][open]')].map((d) => d.dataset.ch));
    const qs = qb.questions.filter(visible);
    const core = CORE_ORDER.map((id) => qs.find((q) => q.id === id)).filter(Boolean);
    if (!all) {
      const q = core[Math.min(idx, core.length - 1)];
      p.innerHTML = `<p class="muted">第 ${Math.min(idx, core.length - 1) + 1} / ${core.length} 题 · 都可以跳过</p>${qHtml(q)}
        <div class="btn-row"><button class="btn small" type="button" data-prev ${idx === 0 ? 'disabled' : ''}>上一题</button><button class="btn small" type="button" data-next data-testid="q-next">${idx >= core.length - 1 ? '完成，去整理记忆卡' : '下一题'}</button><button class="btn small ghost" type="button" data-all>浏览全部 30 题</button></div>`;
    } else {
      const ch = qb.chapters;
      const isOpen = (id) => (openChapters.size ? openChapters.has(id) : id === 'A');
      p.innerHTML = `<div class="btn-row" style="margin-bottom:12px"><button class="btn small" type="button" data-core>回到快速问题</button><span class="muted">按章节浏览，不需要答完</span></div>${ch.map((c) => `<details class="card" data-ch="${c.id}" style="margin-bottom:10px" ${isOpen(c.id) ? 'open' : ''}><summary><b>${esc(c.title)}</b></summary>${qs.filter((q) => q.chapter === c.id).map(qHtml).join('')}</details>`).join('')}`;
    }
    bind();
  };
  const bind = () => {
    p.querySelector('[data-prev]')?.addEventListener('click', () => { idx = Math.max(0, idx - 1); paint(); });
    p.querySelector('[data-next]')?.addEventListener('click', async (e) => {
      // 最后一题：真的走出去，而不是弹一句提示又把按钮留在原地
      const core = coreQs();
      if (idx >= core.length - 1) {
        e.currentTarget.disabled = true;
        toast('快速问题完成，去整理记忆卡吧');
        await store.flush().catch(() => { /* 保存失败时 pending 会留在本地，仍然可以往下走 */ });
        go(`/create/${store.draft.id}/memories`);
        return;
      }
      idx = Math.min(core.length - 1, idx + 1);
      paint();
    });
    p.querySelector('[data-all]')?.addEventListener('click', () => { all = true; paint(); });
    p.querySelector('[data-core]')?.addEventListener('click', () => { all = false; paint(); });
    for (const box of $$('[data-q]', p)) {
      const q = qb.questions.find((x) => x.id === box.dataset.q);
      box.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => {
        const a = answerOf(q.id); let cur = a?.state === 'answered' && Array.isArray(a.value) ? [...a.value] : [];
        if (q.multi) { cur = cur.includes(b.dataset.opt) ? cur.filter((x) => x !== b.dataset.opt) : [...cur, b.dataset.opt]; if (q.id !== 'Q29' && cur.length > 3) { toast('最多选 3 项'); return; } setAnswer(q.id, cur.length ? { value: cur, state: 'answered' } : null); }
        else setAnswer(q.id, a?.value === b.dataset.opt ? null : { value: b.dataset.opt, state: 'answered' });
        paint();
      }));
      box.querySelectorAll('[data-skip]').forEach((b) => b.addEventListener('click', () => { setAnswer(q.id, { value: b.dataset.skip, state: 'skipped' }); if (!all && idx < CORE_ORDER.length - 1) idx++; paint(); }));
      box.querySelector('[data-own]')?.addEventListener('click', () => { box.querySelector('.own').hidden = false; box.querySelector('[data-own-text]').focus(); });
      const ownText = box.querySelector('[data-own-text]');
      const ownCat = box.querySelector('[data-own-cat]');
      const syncOwn = () => {
        if (!ownText) return;
        const t = ownText.value.trim();
        const cur = answerOf(q.id);
        if (t) {
          setAnswer(q.id, { value: { optionId: 'write_own', text: t, sceneCategory: ownCat?.value || 'other' }, state: 'answered' });
          box.querySelector('[data-own]')?.setAttribute('aria-pressed', 'true');
        } else if (cur?.value?.optionId === 'write_own') {
          setAnswer(q.id, null);
          box.querySelector('[data-own]')?.setAttribute('aria-pressed', 'false');
        }
      };
      ownText?.addEventListener('input', syncOwn);
      ownCat?.addEventListener('change', syncOwn);
      box.querySelector('[data-own-save]')?.addEventListener('click', () => { const t = ownText?.value.trim(); if (!t) { ownText?.focus(); return; } syncOwn(); toast('已保存这题的回答'); paint(); });
      box.querySelector('[data-q23]')?.addEventListener('click', () => { $('#detail').focus(); $('#detail').scrollIntoView({ block: 'center' }); toast('在上面写下那件事，再点“放进记忆卡”'); });
      const ending = box.querySelector('#ending');
      if (ending) { const c = () => { $('#ending-count').textContent = `${cp(ending.value)}/3000`; }; c(); ending.addEventListener('input', () => { c(); if (cp(ending.value) <= 3000) store.set({ letters: { ...(store.view.letters || {}), ending: ending.value } }); }); }
    }
  };
  paint();
}

function needsCoreCaptureGuide(store) {
  const v = store.view;
  const hasNames = !!(v.names?.recipient?.trim() && v.names?.sender?.trim());
  const hasMem = (v.memories || []).some((m) => m.originalText?.trim());
  return !(hasNames && hasMem);
}
function coreCaptureGuideHtml(store) {
  return `<p class="muted" data-core-guide style="margin-bottom:10px"${needsCoreCaptureGuide(store) ? '' : ' hidden'}>别忘了也在上方填好双方称呼和那件小事的原话。<a href="#n-recipient" data-goto-top-fields style="text-decoration:underline;margin-left:4px">去填写 ↑</a></p>`;
}
function bindCoreCaptureGuide(p, store) {
  p.querySelector('[data-goto-top-fields]')?.addEventListener('click', (e) => {
    e.preventDefault();
    const target = !$('#n-recipient')?.value.trim() ? $('#n-recipient') : !$('#n-sender')?.value.trim() ? $('#n-sender') : $('#detail');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => target.focus({ preventScroll: true }), 300);
    }
  });
  store.onChange(() => {
    const g = p.querySelector('[data-core-guide]');
    if (g) g.hidden = !needsCoreCaptureGuide(store);
  });
}

// ---- photos
function photoPanel(p, store, cat) {
  currentStore = store;
  const paint = async () => {
    let d; try { d = await api('GET', `/drafts/${store.draft.id}`); } catch (e) { p.innerHTML = `<div class="notice error">${esc(e.message)}</div>`; return; }
    store.draft.assets = d.assets;
    const assets = d.assets;
    const memories = store.view.memories || [];
    p.innerHTML = `${coreCaptureGuideHtml(store)}<div class="card"><h3>先选这张照片的用途</h3>
      <div class="opts" role="radiogroup">${[['memory_photo', '回忆照片'], ['character_reference', '角色参考'], ['place_reference', '地点/物件参考']].map(([k, l], i) => `<label class="check" style="min-height:44px"><input type="radio" name="purpose" value="${k}" ${i === 0 ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <p class="muted" id="purpose-note"></p>
      <div class="field"><label>上传图片 <span class="hint">JPEG / PNG / WebP，小于 10 MB</span></label><div class="btn-row" style="margin:6px 0 0;gap:12px"><label class="btn small file-btn">选择图片<input id="file" type="file" accept="image/jpeg,image/png,image/webp" data-testid="photo-input"></label><span class="muted" id="file-picked-note">可从手机相册或电脑选取</span></div></div>
      <div id="up-err" role="alert"></div>
      <p class="muted">没法打开相册或不想放照片？也完全可以只用文字：没有上传照片时，相册会使用一张对应的像素插画，并保留你的原话说明。</p></div>
      <div class="uploads${assets.length ? ' card' : ''}" id="uploads" style="margin-top:16px">${assets.map((a) => assetRow(a, memories)).join('') || '<p class="muted" style="padding:4px 0">还没有照片。</p>'}</div>`;
    bindCoreCaptureGuide(p, store);
    const note = () => { const v = p.querySelector('[name=purpose]:checked').value; $('#purpose-note').textContent = v === 'memory_photo' ? '免费短篇最多 1 张回忆照片，会放进游戏相册；需要你补一句说明并调整裁切。' : v === 'character_reference' ? '角色参考会先保存在草稿里，完整礼物制作时才使用；免费短篇不会调用照片 AI，人物仍是你手选的模板人物。' : '地点/物件参考只帮你回忆和整理，首版不会照着照片还原地图。'; };
    p.querySelectorAll('[name=purpose]').forEach((r) => r.addEventListener('change', note)); note();
    $('#file').addEventListener('change', (e) => {
      const f = e.target.files[0];
      const picked = $('#file-picked-note');
      if (picked && f) picked.textContent = `已选择：${f.name}`;
      upload(f, p.querySelector('[name=purpose]:checked').value);
    });
    for (const row of $$('[data-asset]', p)) bindAsset(row, assets.find((a) => a.id === row.dataset.asset));
  };
  const syncUseSelects = () => {
    const uploadsEl = $('#uploads', p);
    if (!uploadsEl) return;
    const memories = store.view.memories || [];
    for (const row of $$('[data-asset]', uploadsEl)) {
      const sel = row.querySelector('[data-use]');
      if (!sel) continue;
      const aid = row.dataset.asset;
      const used = memories.find((m) => m.photoAssetId === aid);
      sel.innerHTML = `<option value="">${memories.length ? '暂不使用' : '写下第一张记忆卡后自动放入'}</option>${memories.map((m, i) => `<option value="${m.id}" ${used?.id === m.id ? 'selected' : ''}>第 ${i + 1} 张：${esc(m.originalText.slice(0, 18))}</option>`).join('')}`;
      const hint = row.querySelector('[data-no-mem-hint]');
      if (hint) hint.hidden = memories.length > 0;
    }
  };
  store.onChange(syncUseSelects);
  const resetEmptyUploads = () => {
    const uploadsEl = $('#uploads');
    if (uploadsEl && !uploadsEl.querySelector('.up')) {
      uploadsEl.classList.remove('card');
      uploadsEl.innerHTML = '<p class="muted" style="padding:4px 0">还没有照片。</p>';
    }
  };
  const upload = async (file, purpose) => {
    const err = $('#up-err'); err.innerHTML = '';
    if (!file) return;
    if (/heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name)) { err.innerHTML = '<div class="notice error">暂不支持 HEIC/HEIF 照片（服务器转换还没有经过手机实测）。请在相册里选择“兼容格式”或截图后上传 JPEG/PNG。其他内容都还在。</div>'; return; }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { err.innerHTML = '<div class="notice error">只支持 JPEG、PNG、WebP 图片。</div>'; return; }
    if (file.size > 10 * 1024 * 1024) { err.innerHTML = `<div class="notice error">这张图片有 ${(file.size / 1048576).toFixed(1)} MB，需要小于 10 MB。</div>`; return; }
    const uploadsEl = $('#uploads');
    uploadsEl.querySelector(':scope > p.muted')?.remove();
    uploadsEl.classList.add('card');
    const up = document.createElement('div'); up.className = 'up'; up.innerHTML = `<div class="thumb"></div><div><b>${esc(file.name)}</b><div class="muted" data-st>上传中…</div></div>`; uploadsEl.prepend(up);
    try {
      await store.flush();
      const start = await api('POST', '/assets/uploads', { draftId: store.draft.id, purpose, mime: file.type, bytes: file.size });
      const buf = await file.arrayBuffer();
      const r = await fetch(start.uploadTarget.url, { method: 'PUT', body: buf, headers: { ...start.uploadTarget.headers, 'x-csrf-token': csrfToken() }, credentials: 'same-origin' }).catch(() => null);
      if (!r) throw new ApiFail(0, { message: '网络中断，图片没有传完，可以重新选择这张图片' });
      if (!r.ok) { const j = await r.json().catch(() => null); throw new ApiFail(r.status, j?.error); }
      up.querySelector('[data-st]').textContent = '处理中…';
      const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
      await api('POST', `/assets/${start.assetId}/complete`, { checksum: sum, crop: { x: 0, y: 0, w: 1, h: 1 }, caption: '' });
      const mems = [...(store.view.memories || [])];
      let autoBound = false;
      if (purpose === 'memory_photo' && mems.length > 0 && !mems.some((m) => m.photoAssetId)) {
        const firstId = [...mems].sort((a, b) => a.order - b.order)[0].id;
        store.set({ memories: mems.map((m) => (m.id === firstId ? { ...m, photoAssetId: start.assetId } : m)) });
        await store.flush();
        autoBound = true;
      }
      toast(autoBound ? '照片已处理好并放进第 1 张记忆卡，调整一下裁切和说明吧' : '照片已处理好，调整一下裁切和说明吧');
      paint();
    } catch (e) { up.querySelector('[data-st]').innerHTML = `<span style="color:var(--error)">${esc(e.message)}</span> <button class="btn small" type="button">移除</button>`; up.querySelector('button').addEventListener('click', () => { up.remove(); resetEmptyUploads(); }); }
  };
  paint();
}
function assetRow(a, memories) {
  const purpose = { memory_photo: '回忆照片', character_reference: '角色参考', place_reference: '地点/物件参考' }[a.purpose];
  const st = { uploading: '上传未完成', processing: '处理中', ready: '已就绪', rejected: '未通过' }[a.state];
  const used = memories.find((m) => m.photoAssetId === a.id);
  const hasCropBox = a.state === 'ready' && a.purpose === 'memory_photo';
  return `<div class="up${hasCropBox ? ' has-cropbox' : ''}" data-asset="${a.id}"><div class="up-thumb">${photoThumbHtml(a, '已上传的照片')}</div><div>
    <div><span class="badge">${purpose}</span> <span class="badge ${a.state === 'ready' ? 'ok' : a.state === 'rejected' ? 'warn' : ''}">${st}</span></div>
    ${a.state === 'rejected' ? `<p class="field-error">${esc(a.rejectReason === 'heic' ? '这张是 HEIC 格式，暂不支持' : '这张图片没有通过检查')}</p>` : ''}
    ${a.state === 'ready' && a.purpose === 'memory_photo' ? `<div class="cropbox" data-crop style="margin:10px 0"><img src="${esc(a.previewUrl)}" alt="裁切预览"></div>
      <div class="grid3" style="gap:8px"><label>缩放<input type="range" min="1" max="3" step="0.05" data-z></label><label>左右<input type="range" min="0" max="1" step="0.01" data-x></label><label>上下<input type="range" min="0" max="1" step="0.01" data-y></label></div>
      <div class="field"><label>一句说明 <span class="hint">当时在哪里、想留下什么</span></label><input type="text" maxlength="200" data-caption value="${esc(a.caption)}"></div>
      <div class="field"><label>放进哪张记忆卡</label><select data-use><option value="">${memories.length ? '暂不使用' : '写下第一张记忆卡后自动放入'}</option>${memories.map((m, i) => `<option value="${m.id}" ${used?.id === m.id ? 'selected' : ''}>第 ${i + 1} 张：${esc(m.originalText.slice(0, 18))}</option>`).join('')}</select><p class="muted" data-no-mem-hint style="margin-top:6px"${memories.length ? ' hidden' : ''}>现在还没有记忆卡；在上方写下回忆后，这张照片会自动放进第 1 张记忆卡。</p></div>` : ''}
    <div class="btn-row"><button class="btn small danger" type="button" data-del>移除</button></div></div></div>`;
}
function bindAsset(row, a) {
  const store = currentStore;
  row.querySelector('[data-del]')?.addEventListener('click', async () => {
    const mems = store?.view.memories || [];
    if (mems.some((m) => m.photoAssetId === a.id)) { store.set({ memories: mems.map((m) => (m.photoAssetId === a.id ? { ...m, photoAssetId: null } : m)) }); await store.flush(); }
    try {
      await api('DELETE', `/assets/${a.id}`);
      if (store?.draft?.assets) store.draft.assets = store.draft.assets.filter((x) => x.id !== a.id);
      row.remove();
      const uploadsEl = $('#uploads');
      if (uploadsEl && !uploadsEl.querySelector('.up')) {
        uploadsEl.classList.remove('card');
        uploadsEl.innerHTML = '<p class="muted" style="padding:4px 0">还没有照片。</p>';
      }
      toast('照片已移除');
    } catch (e) { toast(e.message); }
  });
  const box = row.querySelector('[data-crop]'); if (!box) return;
  const img = box.querySelector('img');
  const c = a.crop || { x: 0, y: 0, w: 1, h: 1 };
  const ar = (a.width || 4) / (a.height || 3);
  // crop window is 4:3 inside the photo; zoom = how much smaller than the largest 4:3 window
  const maxW = ar >= 4 / 3 ? (4 / 3) / ar : 1; const maxH = ar >= 4 / 3 ? 1 : ar / (4 / 3);
  let z = Math.max(1, Math.min(3, maxW / Math.max(c.w, 0.01))), cx = c.w < 1 ? (c.x + c.w / 2) : 0.5, cy = c.h < 1 ? (c.y + c.h / 2) : 0.5;
  const zi = row.querySelector('[data-z]'), xi = row.querySelector('[data-x]'), yi = row.querySelector('[data-y]');
  zi.value = z; xi.value = cx; yi.value = cy;
  const rect = () => { const w = maxW / z, h = maxH / z; const x = Math.min(1 - w, Math.max(0, cx - w / 2)), y = Math.min(1 - h, Math.max(0, cy - h / 2)); return { x, y, w, h }; };
  const draw = () => {
    const r = rect();
    const bw = box.clientWidth || 320;
    const scale = bw / (r.w * (a.width || 1));
    img.style.width = `${(a.width || 1) * scale}px`;
    img.style.left = `${-r.x * (a.width || 1) * scale}px`;
    img.style.top = `${-r.y * (a.height || 1) * scale}px`;
    const thWrap = row.querySelector('.up-thumb');
    if (thWrap) thWrap.innerHTML = photoThumbHtml({ ...a, crop: r }, '已上传的照片');
  };
  img.complete ? draw() : img.addEventListener('load', draw);
  const syncAssetPatch = async (patch) => {
    try {
      if (store) await store.flush();
      const updated = await api('PATCH', `/assets/${a.id}`, patch);
      Object.assign(a, updated);
      if (store?.draft) {
        const fresh = await api('GET', `/drafts/${store.draft.id}`);
        store.draft.revision = fresh.revision;
        store.draft.assets = fresh.assets;
      }
    } catch (e) { toast(e.message); }
  };
  let t;
  const saveCrop = () => { clearTimeout(t); t = setTimeout(() => syncAssetPatch({ crop: rect() }), 500); };
  for (const [el, fn] of [[zi, (v) => { z = v; }], [xi, (v) => { cx = v; }], [yi, (v) => { cy = v; }]]) el.addEventListener('input', () => { fn(+el.value); draw(); saveCrop(); });
  let ct; row.querySelector('[data-caption]')?.addEventListener('input', (e) => { clearTimeout(ct); ct = setTimeout(() => syncAssetPatch({ caption: e.target.value }), 600); });
  row.querySelector('[data-use]')?.addEventListener('change', (e) => {
    const mems = (store.view.memories || []).map((m) => ({ ...m, photoAssetId: m.photoAssetId === a.id ? null : m.photoAssetId }));
    const m = mems.find((x) => x.id === e.target.value); if (m) m.photoAssetId = a.id;
    store.set({ memories: mems }); toast(m ? '照片已放进这张记忆卡' : '照片暂不使用');
  });
}
let currentStore = null;

// ---- text import (blank-line split, user assigns each paragraph; nothing is dropped)
function textPanel(p, store) {
  currentStore = store;
  const src = () => (store.view.sourceTexts || [])[0];
  const paint = () => {
    const s = src();
    p.innerHTML = `${coreCaptureGuideHtml(store)}<div class="card"><h3>粘贴或上传已经写好的文字</h3>
      <div class="field"><label for="srctext">原文 <span class="hint">按空行分段，原文会完整保留</span> <span class="count" id="src-count"></span></label><textarea id="srctext" style="min-height:180px" data-testid="source-text">${esc(s?.text ?? '')}</textarea></div>
      <div class="btn-row"><label class="btn small" style="margin:0">上传 TXT / MD<input type="file" accept=".txt,.md,text/plain,text/markdown" hidden id="srcfile"></label><button class="btn small primary" type="button" id="split" data-testid="split">按空行分段</button></div>
      <div id="src-err" role="alert"></div><p class="muted" style="margin-top:8px">只按空行和明确的日期格式分段，不会“读懂”或改写你的文字。Markdown 当作普通文字显示，不加载其中的图片或链接。</p></div>
      <div id="paras" style="margin-top:16px">${s ? s.paragraphs.map((pp) => paraHtml(pp, store.view)).join('') : ''}</div>`;
    bindCoreCaptureGuide(p, store);
    const ta = $('#srctext'); const cnt = () => { const n = cp(ta.value); $('#src-count').textContent = `${n}/8000`; $('#src-count').style.color = n > 8000 ? 'var(--error)' : ''; }; cnt(); ta.addEventListener('input', cnt);
    $('#srcfile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 64 * 1024) { $('#src-err').innerHTML = '<div class="notice error">文件太大了，最多约 8000 字。</div>'; return; }
      const t = await f.text();
      if (t.includes('\uFFFD')) { $('#src-err').innerHTML = '<div class="notice error">这个文件不是 UTF-8 编码，文字会变成乱码。请另存为 UTF-8 再上传，或直接复制粘贴。</div>'; return; }
      ta.value = t; cnt(); $('#src-err').innerHTML = `<div class="notice ok">已读入 ${esc(f.name)}，点“按空行分段”。</div>`;
    });
    $('#split').addEventListener('click', async () => {
      if (cp(ta.value) > 8000) { $('#src-err').innerHTML = '<div class="notice error">最多 8000 字，超出的部分需要先删减。</div>'; return; }
      const old = src();
      store.set({ sourceTexts: [{ id: old?.id, name: '粘贴的文字', text: ta.value, uses: old ? old.paragraphs.map((x) => x.use) : [] }] });
      await store.flush(); paint();
    });
    for (const el of $$('[data-para]', p)) {
      const idx = +el.dataset.para; const s2 = src(); const para = s2.paragraphs[idx];
      el.querySelector('select').addEventListener('change', async (e) => {
        const use = e.target.value; const v = store.view; const uses = s2.paragraphs.map((x) => x.use); uses[idx] = use;
        const patch = { sourceTexts: [{ id: s2.id, name: s2.name, text: s2.text, uses }] };
        if (use === 'memory') {
          if (cp(para.text) > 500) { toast('这段超过 500 字，放不进一张记忆卡；可以作为开场信或结尾信'); e.target.value = para.use; return; }
          const mems = [...(v.memories || [])];
          const readyPhoto = !mems.some((m) => m.photoAssetId) ? (v.assets || []).find((a) => a.purpose === 'memory_photo' && a.state === 'ready') : null;
          if (!mems.some((m) => m.source?.kind === 'text' && m.source.paragraphIndex === idx)) mems.push({ id: memId(), title: '', originalText: para.text, source: { kind: 'text', referenceId: s2.id, paragraphIndex: idx }, sceneCategory: 'other', confirmed: false, order: mems.length, objectLabel: '', timeText: para.dateText || '', placeLabel: '', interaction: 'find_object', photoAssetId: readyPhoto ? readyPhoto.id : null });
          patch.memories = mems;
        }
        if (use === 'opening' || use === 'ending') {
          const cur = v.letters?.[use];
          if (cur && cur !== para.text && !(await confirmDialog('替换信的内容？', `已经有一段${use === 'opening' ? '开场' : '结尾'}信了，用这一段替换它吗？`, '替换', '保留原来的'))) { e.target.value = para.use; return; }
          patch.letters = { ...(v.letters || {}), [use]: para.text };
        }
        store.set(patch); await store.flush(); paint();
      });
      el.querySelector('[data-sync]')?.addEventListener('click', () => {
        const mems = (store.view.memories || []).map((m) => (m.source?.kind === 'text' && m.source.paragraphIndex === idx ? { ...m, originalText: para.text, confirmed: false } : m));
        store.set({ memories: mems }); paint(); toast('已同步，记得重新确认这张卡');
      });
    }
  };
  paint();
}
function paraHtml(pp, v) {
  const card = (v.memories || []).find((m) => m.source?.kind === 'text' && m.source.paragraphIndex === pp.index);
  const drift = card && card.originalText !== pp.text;
  return `<div class="para ${pp.use !== 'unused' ? 'used' : ''}" data-para="${pp.index}"><div class="muted">第 ${pp.index + 1} 段${pp.dateText ? ` · 识别到日期：${esc(pp.dateText)}` : ''}</div><p>${esc(pp.text)}</p>
    <label class="muted" style="font-weight:400">这一段放在哪里
    <select data-testid="para-use-${pp.index}"><option value="unused" ${pp.use === 'unused' ? 'selected' : ''}>暂不使用（一直保留在这里）</option><option value="memory" ${pp.use === 'memory' ? 'selected' : ''}>放到回忆卡</option><option value="opening" ${pp.use === 'opening' ? 'selected' : ''}>作为开场信</option><option value="ending" ${pp.use === 'ending' ? 'selected' : ''}>作为结尾信</option></select></label>
    ${drift ? `<div class="notice">原文改过了，引用它的记忆卡里还是旧的说法。<button class="btn small" type="button" data-sync>同步到记忆卡</button></div>` : ''}</div>`;
}

// ============================================================ memories
export async function memoriesView(main, { draftId }) {
  const draft = await loadDraft(draftId);
  const store = shell(main, draft, 'memories', `<h1>整理<em>记忆卡</em></h1>
    <p class="muted">确认这件事真的发生过，它才会被放进作品。可以修改、排序或删除；原话会原样出现在游戏里。</p>
    <div id="mems"></div>
    <div class="btn-row"><button class="btn" type="button" id="add">再加一张</button></div>
    <div class="btn-row desk-only" style="margin-top:24px"><a class="btn" href="${href(`/create/${draft.id}/capture`)}" data-link>上一步</a><a class="btn primary" href="${href(`/create/${draft.id}/style`)}" data-link data-testid="next-style">下一步：布景与人物</a></div>`);
  bottomCta(main, `<a class="btn" href="${href(`/create/${draft.id}/capture`)}" data-link>上一步</a><a class="btn primary" href="${href(`/create/${draft.id}/style`)}" data-link>下一步</a>`);
  currentStore = store;
  const paint = () => {
    const mems = [...(store.view.memories || [])].sort((a, b) => a.order - b.order);
    const srcPara = (m) => m.source?.kind === 'text' ? (store.view.sourceTexts || []).find((s) => s.id === m.source.referenceId)?.paragraphs?.[m.source.paragraphIndex] : null;
    $('#mems').innerHTML = mems.length ? mems.map((m, i) => {
      const sp = srcPara(m); const cf = computeConflicts(store.view).find((c) => c.field === `memories.${m.id}.timeText`); const dateConflict = cf && !cf.resolved;
      const genericErr = m.originalText.trim() && isGenericDetail(m.originalText, namesOf(store.view));
      return `<div class="card mem" data-mem="${m.id}" style="margin-bottom:14px"><div class="row"><span class="badge">${i + 1}</span><span class="muted">${esc(srcLabel(m))}</span>${m.photoAssetId ? '<span class="badge ok">有照片</span>' : ''}</div>
      <div class="field" style="margin-top:10px"><label>原话 <span class="count">${cp(m.originalText)}/500</span></label><textarea data-f="originalText" maxlength="500">${esc(m.originalText)}</textarea><div class="field-error" data-generic-err>${genericErr ? '这句更像祝福或还缺少具体细节。写一个只有你们知道的地点、东西或小事吧。' : ''}</div></div>
      <div class="grid2" style="gap:10px"><div class="field"><label>标题 <span class="hint">可选，用作章节名</span></label><input type="text" data-f="title" maxlength="40" value="${esc(m.title)}"></div><div class="field"><label>那件东西 <span class="hint">可选</span></label><input type="text" data-f="objectLabel" maxlength="12" value="${esc(m.objectLabel)}"></div>
      <div class="field"><label>时间 <span class="hint">可以模糊，比如“大二秋天”</span></label><input type="text" data-f="timeText" maxlength="40" value="${esc(m.timeText)}"></div><div class="field"><label>地点 <span class="hint">可选</span></label><input type="text" data-f="placeLabel" maxlength="40" value="${esc(m.placeLabel)}"></div></div>
      ${dateConflict ? `<div class="notice" data-conflict><b>两个日期不一致</b>：原文第 ${m.source.paragraphIndex + 1} 段写的是“${esc(sp.dateText)}”，这里填的是“${esc(m.timeText)}”。请选一个：<div class="btn-row" style="margin-top:8px"><button class="btn small" type="button" data-pick="${esc(sp.dateText)}">用原文的</button><button class="btn small" type="button" data-pick="${esc(m.timeText)}" data-keep>保留这里的</button></div></div>` : ''}
      <div class="field"><label>发生在哪类地方</label><select data-f="sceneCategory">${CATS.map(([k, l]) => `<option value="${k}" ${m.sceneCategory === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" data-f="confirmed" ${m.confirmed ? 'checked' : ''} data-testid="confirm-memory-${i}"> 这件事真的发生过，可以放进作品</label>
      <div class="mem-actions"><button class="btn small" type="button" data-up ${i === 0 ? 'disabled' : ''} aria-label="上移">↑ 上移</button><button class="btn small" type="button" data-down ${i === mems.length - 1 ? 'disabled' : ''} aria-label="下移">↓ 下移</button><button class="btn small danger" type="button" data-del>删除</button></div></div>`;
    }).join('') : `<div class="card empty"><p>还没有记忆卡。</p><a class="btn primary" href="${href(`/create/${draftId}/capture`)}" data-link>去写一句</a></div>`;
    for (const card of $$('[data-mem]')) {
      const id = card.dataset.mem;
      const update = (f, resolve) => { const list = (store.view.memories || []).map((m) => (m.id === id ? { ...m, ...f } : m)); const nv = { ...store.view, memories: list }; if (resolve) nv.conflicts = [...(nv.conflicts || []).filter((c) => c.field !== resolve.field), resolve]; store.set({ memories: list, conflicts: computeConflicts(nv) }); };
      card.querySelectorAll('[data-f]').forEach((el) => el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
        const f = el.dataset.f; const val = el.type === 'checkbox' ? el.checked : el.value;
        if (f === 'originalText') {
          update({ originalText: val, confirmed: false });
          const gErr = card.querySelector('[data-generic-err]');
          if (gErr) gErr.textContent = val.trim() && isGenericDetail(val, namesOf(store.view)) ? '这句更像祝福或还缺少具体细节。写一个只有你们知道的地点、东西或小事吧。' : '';
          const cnt = card.querySelector('.count');
          if (cnt) cnt.textContent = `${cp(val)}/500`;
        } else update({ [f]: val });
        if (f === 'confirmed' && val) track('memory_card_confirmed', { contentKind: 'custom_free' });
        if (f === 'confirmed' || f === 'sceneCategory') setTimeout(paint, 0);
      }));
      card.querySelector('[data-f=timeText]').addEventListener('change', () => setTimeout(paint, 0));
      // 改了原话会把“已确认”置回未确认：失焦后重绘一次，别让勾选框继续显示旧状态
      card.querySelector('[data-f=originalText]').addEventListener('change', () => setTimeout(paint, 0));
      card.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { update({ timeText: b.dataset.pick }, { field: `memories.${id}.timeText`, options: [], resolved: true, chosen: b.dataset.pick }); paint(); }));
      const move = (d) => { const list = [...(store.view.memories || [])].sort((a, b) => a.order - b.order); const i = list.findIndex((m) => m.id === id); const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; store.set({ memories: list.map((m, k) => ({ ...m, order: k })) }); paint(); };
      card.querySelector('[data-up]').addEventListener('click', () => move(-1)); card.querySelector('[data-down]').addEventListener('click', () => move(1));
      card.querySelector('[data-del]').addEventListener('click', () => {
        const before = store.view.memories; const list = before.filter((m) => m.id !== id).map((m, k) => ({ ...m, order: k }));
        store.set({ memories: list }); paint();
        toast('已删除这张记忆卡', { action: '撤销', ms: 7000, onAction: () => { store.set({ memories: before }); paint(); } });
      });
    }
  };
  $('#add').addEventListener('click', () => { const list = [...(store.view.memories || [])]; list.push({ id: memId(), title: '', originalText: '', source: { kind: 'manual', referenceId: null, paragraphIndex: null }, sceneCategory: 'other', confirmed: false, order: list.length, objectLabel: '', timeText: '', placeLabel: '', interaction: 'find_object', photoAssetId: null }); store.set({ memories: list }); paint(); });
  store.onChange((v, info) => { if (info?.replaced) paint(); });
  paint();
}
/** date conflicts between a text paragraph and the card's time field; a resolution only holds for the value the user chose */
function computeConflicts(v) {
  const out = [];
  for (const m of v.memories || []) {
    if (m.source?.kind !== 'text') continue;
    const sp = (v.sourceTexts || []).find((s) => s.id === m.source.referenceId)?.paragraphs?.[m.source.paragraphIndex];
    if (!sp?.dateText || !m.timeText || sp.dateText === m.timeText) continue;
    const field = `memories.${m.id}.timeText`; const prev = (v.conflicts || []).find((c) => c.field === field);
    const resolved = !!(prev?.resolved && prev.chosen === m.timeText);
    out.push({ field, options: [{ value: sp.dateText, source: `原文第 ${m.source.paragraphIndex + 1} 段` }, { value: m.timeText, source: '记忆卡时间' }], resolved, chosen: resolved ? m.timeText : null });
  }
  return out;
}

// ============================================================ style (route + characters)
export async function styleView(main, { draftId }) {
  const [draft, cat] = await Promise.all([loadDraft(draftId), catalog()]);
  const store = shell(main, draft, 'style', `<h1>布景<em>与人物</em></h1><div id="routes"></div><div id="people"></div>
    <div class="btn-row desk-only" style="margin-top:24px"><a class="btn" href="${href(`/create/${draft.id}/memories`)}" data-link>上一步</a><a class="btn primary" href="${href(`/create/${draft.id}/review`)}" data-link data-testid="next-review">下一步：确认并生成</a></div>`);
  bottomCta(main, `<a class="btn" href="${href(`/create/${draft.id}/memories`)}" data-link>上一步</a><a class="btn primary" href="${href(`/create/${draft.id}/review`)}" data-link>下一步</a>`);
  let sugg = [];
  try { sugg = (await api('POST', `/drafts/${draft.id}/validate`, { target: 'trial' })).routeSuggestions; } catch { /* optional */ }
  const REASON = { FREE_FIXED_ROUTE: '按你写下的地点匹配对应模板布景', PLAN_MATCH: '适合你当前的方案', MEMORY_CATEGORY_FIT: '和你记忆卡里的地点类型相符', CONTEXT_FIT: '和你选的相处状态相符' };
  const paint = () => {
    const v = store.view;
    const routes = cat.catalog.routes.filter((r) => r.status === 'available' && r.plans.includes(v.plan));
    const selected = routes.find((r) => r.routeId === v.route?.routeId);
    const variant = draftVariant(v);
    $('#routes').innerHTML = `<div class="card" style="margin-bottom:20px"><h3>路线与布景</h3>${routes.map((r) => {
      const reasons = (sugg.find((x) => x.routeId === r.routeId)?.reasonCodes ?? []).map((code) => REASON[code]).filter(Boolean);
      const routeTitle = r.routeId === 'free_short' ? variantSceneTitle(variant) : r.title;
      const desc = r.routeId === 'free_short' ? variantSceneDesc(variant) : r.description;
      return `<div class="list-item"><div style="flex:1;min-width:220px"><b>${esc(routeTitle)}</b><div class="muted" style="margin-top:4px">${esc(desc)}</div>${routes.length > 1 && reasons.length ? `<div class="muted">${esc(reasons.join('，'))}</div>` : ''}</div>
        <label class="check"><input type="radio" name="route" value="${r.routeId}" ${r === (selected ?? routes[0]) ? 'checked' : ''}> 选这条</label></div>`;
    }).join('')}
    ${routes.length ? '' : '<p class="muted">这份草稿暂时没有可选路线。</p>'}
    ${v.plan === 'free' ? '<p class="muted" style="margin-top:10px">系统会根据你第一张确认记忆卡里的地点（如图书馆、操场或日常户外）自动选用上面对应的像素布景，并原样保留你写下的原话。</p>' : ''}
    ${routes.length ? `<label class="check"><input type="checkbox" id="route-ok" ${selected && v.route?.confirmed ? 'checked' : ''} data-testid="route-confirm"> 我知道这是系统模板布景，不是我们真实去过的地方的还原</label>` : ''}</div>`;
    const chars = v.characters || [];
    const pick = (role) => chars.find((c) => c.role === role)?.templateId;
    $('#people').innerHTML = ['recipient', 'sender'].map((role) => `<div class="card" style="margin-bottom:20px"><h3>${role === 'recipient' ? `对方（${esc(v.names?.recipient || '收礼人')}）` : `你（${esc(v.names?.sender || '送礼人')}）`}</h3>
      <p class="muted">从模板人物里选一个最像的。选定后，角色在游戏里会有对应的头像和四向行走动画。</p>
      <div class="chars" role="group">${cat.catalog.characterTemplates.map((t) => `<button type="button" class="char" data-role="${role}" data-tpl="${t.id}" aria-pressed="${pick(role) === t.id}" data-testid="char-${role}-${t.id}"><img src="img/chars/${t.id}-portrait.png" alt=""><img class="strip" src="img/chars/${t.id}-walk.png" alt=""><small>${esc(t.label)}</small></button>`).join('')}</div></div>`).join('');
    $$('[name=route]').forEach((r) => r.addEventListener('change', () => { store.set({ route: { routeId: r.value, confirmed: $('#route-ok').checked } }); }));
    $('#route-ok')?.addEventListener('change', (e) => store.set({ route: { routeId: $('input[name=route]:checked').value, confirmed: e.target.checked } }));
    $$('.char').forEach((b) => b.addEventListener('click', () => {
      const list = (store.view.characters || []).filter((c) => c.role !== b.dataset.role);
      list.push({ role: b.dataset.role, mode: 'template', templateId: b.dataset.tpl });
      store.set({ characters: list.sort((a, c) => (a.role > c.role ? -1 : 1)) }); paint();
    }));
  };
  paint();
}

// ============================================================ review + generate
export async function reviewView(main, { draftId }) {
  // 额度来自服务端（GET /quota），不在前端写死「每天 2 次」；取不到时退回中性说法
  const [draft, cat, quota] = await Promise.all([
    loadDraft(draftId),
    catalog(),
    api('GET', '/quota').catch(() => null),
  ]);
  const store = shell(main, draft, 'review', `<h1>确认<em>并生成</em></h1><div id="rv"><p class="muted">正在检查…</p></div>`);
  await store.flush();
  const d = store.view;
  const quotaLeft = quota ? Math.max(0, Number(quota.perDay) - Number(quota.usedToday)) : null;
  // 额度单独成行，放在勾选框之前：勾选框是这次生成的授权动作，它和按钮要挨在一起；
  // 用尽时换成「已经用完」的口径，不能继续陈述每人每天几次这种中性说法
  const quotaLine = quota
    ? (quotaLeft > 0
        ? `今天还能生成 ${quotaLeft} 次（每人每天 ${quota.perDay} 次）· 编辑草稿和生成失败都不扣次数`
        : `今天的 ${quota.perDay} 次免费生成已经用完 · 明天 0 点（北京时间）恢复 · 已保存的草稿和做好的作品都会留着`)
    : '每人每天有免费生成次数 · 编辑草稿和生成失败都不扣次数';
  const worksExit = `<div class="btn-row" style="justify-content:flex-start;margin-top:10px"><a class="btn" href="${href('/works')}" data-link>去看看已经做好的作品</a></div>`;
  let chk; try { chk = await api('POST', `/drafts/${draft.id}/validate`, { target: 'trial' }); } catch (e) { $('#rv').innerHTML = `<div class="notice error">${esc(e.message)}</div>`; return; }
  const tpl = (role) => cat.catalog.characterTemplates.find((t) => t.id === d.characters?.find((c) => c.role === role)?.templateId);
  const mems = (d.memories || []).filter((m) => m.confirmed).sort((a, b) => a.order - b.order);
  const first = mems[0];
  const photo = first?.photoAssetId ? d.assets?.find((a) => a.id === first.photoAssetId) : null;
  const readyMemPhotos = (d.assets || []).filter((a) => a.purpose === 'memory_photo' && a.state === 'ready');
  const formatEndingPreview = (rawText) => {
    const to = d.names?.recipient?.trim() || '对方';
    const from = d.names?.sender?.trim() || '你';
    const body = (rawText || '').trim() || d.endingFrame || '你说的这件小事，我一直记着。';
    const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
    const normH = (s) => s.replace(/[\s:：,，]+$/u, '').replace(/^亲爱的\s*/u, '').trim();
    const normT = (s) => s.replace(/^[\s—\-–]+/u, '').trim();
    const hasHead = lines.length > 0 && (normH(lines[0]) === to || /^(亲爱的|致)\s*\S+[:：,，]$/.test(lines[0]));
    const hasTail = lines.length > 1 && normT(lines[lines.length - 1]) === from;
    return `${hasHead ? '' : `${to}：\n\n`}${body}${hasTail ? '' : `\n\n${from}`}`;
  };
  const FIELD_LINK = { 'names.recipient': 'capture', 'names.sender': 'capture', memories: 'memories', 'route.routeId': 'style', 'route.confirmed': 'style', 'characters.recipient': 'style', 'characters.sender': 'style' };
  const fieldLink = (f) => FIELD_LINK[f] || FIELD_LINK[f.split('.').slice(0, 2).join('.')] || 'capture';
  if (d.plan === 'full') { $('#rv').innerHTML = `<div class="notice">这是完整礼物草稿。照片角色、四场景路线和支付都还在准备中，所以现在不能确认生成或下单；草稿会一直保留。</div><a class="btn" href="${href('/works')}" data-link>回到我的作品</a>`; return; }
  $('#rv').innerHTML = `
    ${chk.missingFields.length ? `<div class="notice error" role="alert" data-testid="missing"><b>还差一点：</b><ul style="margin:6px 0 0 18px">${chk.missingFields.map((m) => `<li><a href="${href(`/create/${draft.id}/${fieldLink(m.field)}`)}" data-link>${esc(m.message)} →</a></li>`).join('')}</ul></div>` : ''}
    ${chk.warnings.map((w) => `<div class="notice">${esc(w.message)}</div>`).join('')}
    ${chk.conflicts.length ? `<div class="notice error" role="alert">有 ${chk.conflicts.length} 处日期前后不一致，请先在<a href="${href(`/create/${draft.id}/memories`)}" data-link>整理记忆卡 →</a>里选定。</div>` : ''}
    <div class="card review-sec"><h3>称呼 <span class="badge tag-user">你写的</span></h3><p>给 <b>${esc(d.names?.recipient || '—')}</b> · 来自 <b>${esc(d.names?.sender || '—')}</b></p></div>
    <div class="card review-sec"><h3>会放进作品的原话 <span class="badge tag-user">你写的</span></h3>${first ? `<p class="quote" style="font-size:var(--fs-m)">“${esc(first.originalText)}”</p><p class="muted">${first.objectLabel ? `物件：${esc(first.objectLabel)} · ` : ''}${esc(srcLabel(first))}${first.timeText ? ` · ${esc(first.timeText)}` : ''}</p>${mems.length > 1 ? `<p class="muted">免费短篇放入第 1 张确认的卡；另外 ${mems.length - 1} 张会保留在草稿里，完整礼物可以用上。</p>` : ''}` : '<p class="muted">还没有确认的记忆卡</p>'}</div>
    <div class="card review-sec"><h3>照片</h3>${photo ? `<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">${photoThumbHtml(photo, '回忆照片')}<span class="muted" style="flex:1;min-width:180px">按你调整的裁切放进相册${photo.caption ? `，说明：“${esc(photo.caption)}”` : ''}</span></div>` : first && readyMemPhotos.length ? `<div class="notice" style="margin:0">你已上传 ${readyMemPhotos.length} 张回忆照片，但尚未放入当前记忆卡；返回<a href="${href(`/create/${draft.id}/capture?tab=photo`)}" data-link>「采集回忆 → 照片」 →</a>选择放进第 1 张记忆卡即可生效。</div>` : '<p class="muted">没有上传照片。相册里会使用一张对应的像素插画，并保留你的原话说明。</p>'}</div>
    <div class="card review-sec"><h3>布景与连接句 <span class="badge tag-sys">系统提供</span></h3><p>${esc(d.route?.routeId === 'free_short' ? variantSceneCopy(draftVariant(d)) : `路线：${routePath(cat, d.route?.routeId)}（模板布景）。`)}</p><p class="muted">系统会补上温和的引导语，不会添加任何你没写过的经历。</p></div>
    <div class="card review-sec"><h3>人物 <span class="badge tag-sys">模板人物</span></h3><p>${esc(d.names?.recipient || '对方')}：${esc(tpl('recipient')?.label || '未选')} · ${esc(d.names?.sender || '你')}：${esc(tpl('sender')?.label || '未选')}</p></div>
    <div class="card review-sec"><h3>结尾信 <span id="rv-ending-badge" class="badge ${d.letters?.ending?.trim() ? 'tag-user' : 'tag-sys'}">${d.letters?.ending?.trim() ? '你写的' : '默认寄语'}</span></h3>
      <p id="rv-ending-preview" style="white-space:pre-wrap">${esc(formatEndingPreview(d.letters?.ending))}</p>
      <div class="field" style="margin:12px 0 0">
        <label for="rv-ending">结尾信正文 <span class="hint">首行称呼与末尾署名会自动附在信纸上；留空则使用上方默认寄语</span> <span class="count" id="rv-ending-count">${cp(d.letters?.ending ?? '')}/3000</span></label>
        <textarea id="rv-ending" maxlength="3000" data-testid="review-ending-letter" placeholder="留空也可以：信纸上会放一句温和的默认寄语。">${esc(d.letters?.ending ?? '')}</textarea>
      </div>
    </div>
    <div class="card review-sec"><h3>访问与保存</h3><p>生成后只有你能看到；绑定邮箱后才能用口令分享给对方。保存 30 天。</p></div>
    <p class="muted" data-testid="quota-line" style="margin:12px 0 0">${esc(quotaLine)}</p>
    <label class="check"><input type="checkbox" id="ack" data-testid="ack"> 我确认以上原话真实、可以放进作品，其中没有我不希望出现的内容（例如真实姓名、尴尬的照片或难过的往事）</label>
    <div id="gen-err" role="alert"></div>
    <div class="btn-row" style="margin-top:12px"><button class="btn primary" id="gen" data-testid="generate" ${chk.ok ? '' : 'disabled'}>生成免费短篇</button><a class="btn" href="${href(`/create/${draft.id}/style`)}" data-link>返回修改</a></div>`;
  const rvEnding = $('#rv-ending');
  if (rvEnding) {
    rvEnding.addEventListener('input', () => {
      const val = rvEnding.value;
      const n = cp(val);
      const cnt = $('#rv-ending-count');
      if (cnt) { cnt.textContent = `${n}/3000`; cnt.style.color = n > 3000 ? 'var(--error)' : ''; }
      const trimmed = val.trim();
      const badge = $('#rv-ending-badge');
      if (badge) { badge.className = `badge ${trimmed ? 'tag-user' : 'tag-sys'}`; badge.textContent = trimmed ? '你写的' : '默认寄语'; }
      const prev = $('#rv-ending-preview');
      if (prev) prev.textContent = formatEndingPreview(val);
      if (n <= 3000) store.set({ letters: { ...(store.view.letters || {}), ending: val } });
    });
  }
  const btn = $('#gen');
  // 额度用完时不要等用户点下去才报 429：先禁用并说明恢复时间
  if (quotaLeft === 0) {
    btn.disabled = true;
    $('#gen-err').innerHTML = `<div class="notice error" data-testid="quota-exhausted">今天的免费次数（${quota.perDay} 次）已经用完，明天 0 点（北京时间）恢复；草稿和已经做好的作品都会留着。</div>${worksExit}`;
  }
  btn.addEventListener('click', async () => {
    if (!$('#ack').checked) { $('#gen-err').innerHTML = '<div class="notice error">请先勾选上面的确认。</div>'; $('#ack').focus(); return; }
    btn.disabled = true; btn.textContent = '正在提交…';
    try {
      await store.flush();
      const cur = store.draft;
      const conf = await api('POST', `/drafts/${draft.id}/confirm`, { revision: cur.revision, confirmedMemoryIds: cur.memories.filter((m) => m.confirmed).map((m) => m.id), confirmedCharacterIds: cur.characters.map((c) => c.id), exclusionAcknowledged: true });
      const keyName = `gift:idem:trial:${conf.snapshotId}`;
      const key = sessionStorage.getItem(keyName) || uuid(); sessionStorage.setItem(keyName, key);
      let res;
      try { res = await api('POST', '/trials', { snapshotId: conf.snapshotId }, { headers: { 'idempotency-key': key } }); }
      catch (e) {
        if (e.code === 'CONFIRMATION_REQUIRED' && e.details?.needsReplaceConfirmation) {
          const ok = await confirmDialog('替换现在的免费作品？', '每位用户同时保留一份免费作品。新作品生成成功时，旧作品会停用，已经分享出去的链接也会打不开。生成失败的话旧作品不受影响。', '继续生成新作品', '先不了');
          if (!ok) { btn.disabled = false; btn.textContent = '生成免费短篇'; return; }
          const k2 = uuid(); sessionStorage.setItem(keyName, k2);
          res = await api('POST', '/trials', { snapshotId: conf.snapshotId, confirmReplace: true }, { headers: { 'idempotency-key': k2 } });
        } else throw e;
      }
      track('trial_generation_started', { contentKind: 'custom_free', giftId: res.giftId });
      go(`/jobs/${res.jobId}`);
    } catch (e) {
      btn.disabled = false; btn.textContent = '生成免费短篇';
      const extra = e.code === 'CONFIRMATION_REQUIRED' && e.details?.activeJobId ? ` <a href="${href(`/jobs/${e.details.activeJobId}`)}" data-link>查看正在制作的作品</a>` : '';
      const quotaOut = e.code === 'RATE_LIMITED' ? worksExit : '';
      $('#gen-err').innerHTML = `<div class="notice error">${esc(e.message)}${extra}</div>${quotaOut}`;
    }
  });
}

// ============================================================ upgrade (full gift draft; no purchase)
export async function upgradeView(main, { draftId }) {
  const draft = await loadDraft(draftId);
  track('upgrade_viewed', { contentKind: 'custom_free' });
  main.innerHTML = `<div class="wrap app" style="max-width:760px"><span class="chip">完整礼物 · 准备中</span><h1 style="font-size:var(--fs-l);margin-top:16px">完善成<em>完整礼物</em></h1>
    <div class="notice"><b>完整礼物还在准备中，现在不能下单。</b>照片角色生成、四场景路线（校园 / 日常）和网页收款都还没有完成验证。我们不会给出报价，也不会收款。</div>
    <p class="muted">四场景完整礼物尚在制作中；若想将已生成的免费短篇延长保存至 365 天并设置好记的专属地址，可在作品管理页查看「付费保存版」。</p>
    <p>你可以先把这份草稿复制成一份完整礼物草稿：已经写下的称呼、记忆卡和信都会带过去，原来的免费作品不受影响、继续可以玩。</p>
    <div class="card" style="margin-bottom:20px"><ul><li>完整礼物需要至少 3 张确认的记忆卡（你现在有 ${(draft.memories || []).filter((m) => m.confirmed).length} 张）</li><li>照片需要在完整草稿里重新上传（照片额度与用途和免费短篇分开）</li></ul></div>
    <div class="btn-row"><button class="btn primary" id="up" data-testid="upgrade-copy">复制为完整礼物草稿</button><a class="btn" href="${href('/works')}" data-link>返回我的作品</a></div><div id="up-res"></div></div>`;
  $('#up').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { const n = await api('POST', `/drafts/${draftId}/upgrade`, {}); $('#up-res').innerHTML = `<div class="notice ok" style="margin-top:16px">已保存完整礼物草稿。<a href="${href(`/create/${n.id}/capture`)}" data-link>继续编辑</a></div>`; }
    catch (er) { e.target.disabled = false; $('#up-res').innerHTML = `<div class="notice error">${esc(er.message)}</div>`; }
  });
}
export { currentStore };
