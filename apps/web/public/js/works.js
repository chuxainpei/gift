import { api, esc, href, go, track, toast, dialog, confirmDialog, copyText, onLeave, $, $$, uuid, fmtDate, fmtDay, session, ensureSession, catalog, BASE } from './core.js';
import { openPlayer } from './home.js';

const JOB_FINISHED = ['READY', 'FAILED', 'NEEDS_INPUT'];
const JOB_TITLES = { READY: '作品做好了', FAILED: '制作没有成功', NEEDS_INPUT: '还需要补充资料' };
const STAGE_LABELS = {
  compile: '整理回忆内容',
  validate: '核对路线与场景',
  assets: '生成像素场景',
  font: '准备文字与专属字库',
  assemble: '组装作品与画面',
  verify: '生成后最终检查',
};
// 首屏还没拿到服务端 stages 时，按同一张标签表展开 6 步，避免「先 3 行后 6 行、同一行改名」
const DEFAULT_STAGES = Object.entries(STAGE_LABELS).map(([name, label]) => ({ name, label }));

// ============================================================ /jobs/:id
export async function jobView(main, { jobId }) {
  await ensureSession();
  main.innerHTML = `<div class="wrap app" style="max-width:720px">
    <div style="display:flex;flex-wrap:wrap;gap:12px 16px;align-items:center;margin-bottom:12px">
      <h1 id="job-title" style="margin:0">正在<em>制作</em></h1><span id="job-eta" class="badge" hidden>预计几十秒完成</span>
    </div><div id="job"><p class="muted">正在读取…</p></div></div>`;
  const title = $('#job-title', main);
  const eta = $('#job-eta', main);
  const job = $('#job', main);
  let delay = 3000, timer = null, alive = true;
  onLeave(() => { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', vis); });
  const vis = () => { if (document.visibilityState === 'visible') { clearTimeout(timer); poll(); } };
  document.addEventListener('visibilitychange', vis);
  async function poll() {
    if (!alive) return;
    let j;
    try { j = await api('GET', `/jobs/${jobId}`); delay = 3000; }
    catch (e) {
      if (!alive) return;
      eta.hidden = true;
      job.innerHTML = `<div class="notice error" role="alert">${esc(e.message)}</div><button class="btn" id="jr">重新查询</button>`;
      $('#jr').addEventListener('click', () => { delay = 3000; poll(); });
      if (e.status === 404) return;
      delay = Math.min(30000, delay * 2); timer = setTimeout(poll, delay); return;
    }
    if (!alive) return;
    const finished = JOB_FINISHED.includes(j.state);
    const isBuilding = ['GENERATING', 'ASSEMBLING', 'VERIFYING', 'RUNNING'].includes(j.state);
    eta.hidden = finished;
    title.innerHTML = JOB_TITLES[j.state] ?? '正在<em>制作</em>';
    let readyNote = '这份作品目前仅你可见。';
    if (j.state === 'READY') {
      if (j.giftId) {
        try {
          const gInfo = await api('GET', `/gifts/${j.giftId}`);
          if (!gInfo.currentVersionId && gInfo.candidateVersionId) {
            readyNote = '候选作品已准备好，去作品页试玩确认后即可发布。';
          } else if (gInfo.candidateVersionId && gInfo.candidateVersionId !== gInfo.currentVersionId) {
            readyNote = '新版本候选已准备好，去作品页试玩并确认发布后才会生效。';
          } else if (j.kind === 'revision') {
            readyNote = gInfo.shareState === 'enabled' ? '新版本已准备好并已生效（当前已开启口令分享）。' : '新版本已准备好，目前仅你可见。';
          } else if (gInfo.shareState === 'enabled') {
            readyNote = '作品已准备好，当前已开启口令分享。';
          }
        } catch {
          if (j.kind === 'revision') readyNote = '新版本已准备好，去作品页试玩查看吧。';
        }
      } else if (j.kind === 'revision') {
        readyNote = '新版本候选已准备好，去作品页试玩并确认发布后才会生效。';
      }
    }
    const note = j.state === 'READY'
      ? readyNote
      : j.state === 'QUEUED'
        ? '正在排队，马上开始整理回忆与场景…'
        : j.state === 'VERIFYING'
          ? '正在做生成后的最终检查，马上就好…'
          : isBuilding
            ? '正在把你的原话放进场景、准备专属字库与画面，马上就好…'
            : '';
    const stageRows = (j.stages && j.stages.length)
      ? j.stages.map((s) => {
          const isFailedStage = j.state === 'FAILED' && (s.state === 'failed' || s.state === 'running' || s.name === j.stage);
          const cls = s.state === 'done' ? 'done' : (isFailedStage || s.state === 'running' || s.state === 'failed') ? 'running' : 'pending';
          const lbl = STAGE_LABELS[s.name] || s.name;
          const tail = isFailedStage || s.state === 'failed' ? ' · 未完成' : s.state === 'running' ? ' · 进行中…' : '';
          return `<li class="${cls}"><span class="dot">${s.state === 'done' ? '' : '·'}</span><span>${esc(lbl)}${tail}</span></li>`;
        }).join('')
      : !finished
        ? DEFAULT_STAGES.map((s, idx) => `<li class="${idx === 0 && isBuilding ? 'running' : 'pending'}"><span class="dot">·</span><span>${esc(s.label)}${idx === 0 && isBuilding ? ' · 进行中…' : ''}</span></li>`).join('')
        : '';
    const failedStep = j.stage ? (STAGE_LABELS[j.stage] || j.stage) : '';
    const errHead = (j.errorMessage || '制作没有成功，可以重试').replace(/[。！？.!?]+$/u, '');
    job.innerHTML = `<p class="progress-note" data-testid="job-state" data-state="${esc(j.state)}" role="status"${note ? '' : ' hidden'}>${esc(note)}</p>
      ${stageRows && (!finished || j.state === 'FAILED') ? `<div class="card" style="margin:4px 0 18px"><ul class="stages" style="margin:0">${stageRows}</ul></div>` : ''}
      ${finished ? '' : `<p class="muted">可以先离开本页，做好后在<a href="${href('/works')}" data-link style="text-decoration:underline">我的作品</a>里随时查看。</p>`}
      ${j.state === 'READY' ? `<div class="btn-row"><a class="btn primary" href="${href(`/works/${j.giftId}`)}" data-link data-testid="job-open">去看看作品</a></div>` : ''}
      ${j.state === 'FAILED' ? `<div class="notice error"><b>${esc(errHead)}${failedStep ? `（步骤：${esc(failedStep)}）。` : '。'}</b><br>这次不会扣掉你的免费次数。</div><div class="btn-row">${j.retryable ? '<button class="btn primary" id="retry" data-testid="job-retry">重试</button>' : ''}<a class="btn" href="${href('/works')}" data-link>回到我的作品</a></div>` : ''}
      ${j.state === 'NEEDS_INPUT' ? `<div class="card" style="margin-bottom:18px"><p>请回到草稿检查回忆和照片，然后再试一次。</p></div><div class="btn-row"><a class="btn primary" href="${href('/works')}" data-link>去补充</a></div>` : ''}`;
    $('#retry')?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await api('POST', `/jobs/${jobId}/retry`, { failedStage: j.stage }, { headers: { 'idempotency-key': `retry-${jobId}-${j.attempt}` } }); poll(); }
      catch (er) { e.target.disabled = false; toast(er.message); }
    });
    if (!finished && document.visibilityState === 'visible') timer = setTimeout(poll, delay);
  }
  poll();
}

// ============================================================ account binding (email one-time code)
export async function bindAccount(container, { onDone, onCancel, embedded = false, giftId = null } = {}) {
  const cat = await catalog();
  const caps = cat.capabilities;
  if (!caps.accountBindingEnabled) { container.innerHTML = `<div class="notice">${esc(caps.unavailableReasons.accountBinding || '账户绑定暂不可用')}。作品仍然可以在这个浏览器里试玩，但暂时不能分享或跨设备找回。</div>`; return; }
  const uid = uuid().replace(/-/g, '').slice(0, 6);
  const innerHtml = `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px"><h3 style="margin:0">绑定或找回邮箱</h3>${onCancel ? `<button class="btn small" type="button" id="bind-cancel-${uid}">收起</button>` : ''}</div>${embedded ? '<p class="muted">输入邮箱获取一次性验证码；如果之前绑过邮箱，验证同一邮箱就能一并找回旧作品。</p>' : '<p class="muted">输入邮箱获取一次性验证码，即可跨设备保存作品、开启口令分享；如果之前绑过邮箱，验证同一邮箱就能找回旧作品。</p>'}
    <p class="muted" data-testid="bind-rules">验证码 10 分钟内有效；同一邮箱 1 分钟只能发一次。</p>
    <form id="bind-form-${uid}" novalidate style="margin-top:12px">
      <div class="field"><label for="em-${uid}">邮箱</label><input id="em-${uid}" type="email" autocomplete="email" inputmode="email" placeholder="name@example.com" required data-testid="bind-email"></div>
      <div class="btn-row"><button class="btn" type="button" id="send-${uid}" data-testid="bind-send">发送验证码</button></div>
      <div id="code-box-${uid}" hidden style="margin-top:12px"><div id="devcode-${uid}"></div><div class="field"><label for="code-${uid}">6 位验证码</label><input id="code-${uid}" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" data-testid="bind-code"><p class="muted" style="margin:6px 0 0;font-size:var(--fs-s)">没收到？检查垃圾邮件，或 1 分钟后重发。</p></div><div class="btn-row"><button class="btn primary" type="submit" id="verify-${uid}" data-testid="bind-verify">确认验证</button></div></div>
    </form>
    <div id="bind-err-${uid}" role="alert"></div>`;
  container.innerHTML = embedded
    ? `<div style="margin-top:14px;padding-top:14px;border-top:2px dashed color-mix(in srgb, var(--px-k2) 35%, transparent)">${innerHtml}</div>`
    : `<div class="card">${innerHtml}</div>`;
  const emEl = $(`#em-${uid}`, container), sendBtn = $(`#send-${uid}`, container), codeBox = $(`#code-box-${uid}`, container), codeEl = $(`#code-${uid}`, container), verifyBtn = $(`#verify-${uid}`, container), formEl = $(`#bind-form-${uid}`, container), errEl = $(`#bind-err-${uid}`, container), devEl = $(`#devcode-${uid}`, container);
  let cdTimer = null, sentEmail = '';
  const clearCd = (label = '发送验证码') => { if (cdTimer) { clearInterval(cdTimer); cdTimer = null; } sendBtn.disabled = false; sendBtn.textContent = label; };
  onLeave(() => { if (cdTimer) clearInterval(cdTimer); });
  $(`#bind-cancel-${uid}`, container)?.addEventListener('click', () => {
    if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }
    container.innerHTML = '';
    onCancel?.();
  });
  emEl.addEventListener('input', () => { if (cdTimer && emEl.value.trim() !== sentEmail) clearCd('发送验证码'); });
  // 倒计时独立成函数：发送成功与被限流（RATE_LIMITED）都走它，按钮不会在限流后立刻又能点
  const startCd = (sec = 60) => {
    let left = Math.max(1, Math.floor(sec));
    if (cdTimer) clearInterval(cdTimer);
    sendBtn.disabled = true;
    sendBtn.textContent = `${left} 秒后可重发`;
    cdTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) clearCd('重新发送验证码');
      else sendBtn.textContent = `${left} 秒后可重发`;
    }, 1000);
  };
  const doSend = async () => {
    const email = emEl.value.trim();
    errEl.innerHTML = '';
    if (!email) { emEl.focus(); errEl.innerHTML = '<div class="notice error">请先填写邮箱地址。</div>'; return; }
    sendBtn.disabled = true; sendBtn.textContent = '正在发送…';
    try {
      const r = await api('POST', '/auth/email/start', { email });
      sentEmail = email;
      codeBox.hidden = false;
      devEl.innerHTML = r.devMode
        ? `<div class="notice dev" data-testid="dev-code">开发模式（未发真实邮件），本次验证码：<b style="font-family:var(--font-mono);font-size:20px">${esc(r.devCode)}</b></div>`
        : '<p class="muted">验证码已发送到邮箱，10 分钟内有效。</p>';
      codeEl.focus();
      startCd(60);
    } catch (er) {
      if (er.code === 'RATE_LIMITED') {
        // 一分钟只能发一次：按服务端给的重试间隔重建倒计时，只做一句轻提示，不刷红字
        startCd(Math.min(60, Number(er.details?.retryAfterSec) || 60));
        toast(er.message || '验证码一分钟只能发送一次，稍后再试就好。');
      } else {
        clearCd('发送验证码');
        errEl.innerHTML = `<div class="notice error">${esc(er.message)}</div>`;
      }
    }
  };
  const doVerify = async () => {
    const code = codeEl.value.trim();
    errEl.innerHTML = '';
    if (!/^\d{6}$/.test(code)) {
      errEl.innerHTML = '<div class="notice error">请输入 6 位数字验证码。</div>';
      codeEl.focus();
      return;
    }
    verifyBtn.disabled = true;
    verifyBtn.textContent = '正在验证…';
    try {
      const r = await api('POST', '/auth/email/verify', { email: emEl.value.trim(), code });
      if (cdTimer) clearInterval(cdTimer);
      await ensureSession(true);
      // 绑定邮箱的用处只有「跨设备保存 + 开启口令分享」：成功后直接说清下一步，作品页内联绑定再给一个可点的去处
      const doneMsg = `${r.merged ? '已验证邮箱，之前的作品已经找回' : '邮箱已绑定'}，打开作品就能开启口令分享`;
      const shareHref = giftId ? `/works/${giftId}#work-share-sec` : '';
      const gotoShare = () => {
        const sec = document.getElementById('work-share-sec');
        if (sec) { history.replaceState({}, '', `${location.pathname}${location.search}#work-share-sec`); sec.scrollIntoView({ behavior: 'smooth' }); }
        else go(shareHref);
      };
      toast(doneMsg, shareHref && embedded ? { action: '去开启分享', onAction: gotoShare } : undefined);
      onDone?.();
    } catch (er) {
      verifyBtn.disabled = false;
      verifyBtn.textContent = '确认验证';
      errEl.innerHTML = `<div class="notice error">${esc(er.message)}</div>`;
      codeEl.focus();
      codeEl.select?.();
    }
  };
  sendBtn.addEventListener('click', doSend);
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    if (codeBox.hidden) doSend();
    else doVerify();
  });
}

// ============================================================ /works
/** 答案变游戏草稿的编辑入口：多幕（facts.length>1）进多幕编辑器，其余进单幕编辑器；始终沿用同一草稿 ID */
const answerEditPath = (id, factCount) => (factCount > 1 ? `/create/answer-to-game/multi/${id}` : `/create/answer-to-game/${id}`);
export async function worksView(main) {
  const s = await ensureSession();
  document.querySelector('#topbar nav a.px-nav-works, .nav a[href$="works"]')?.setAttribute('aria-current', 'page');
  const [drafts, gifts] = await Promise.all([api('GET', '/drafts'), api('GET', '/gifts')]);
  const filter = new URLSearchParams(location.search).get('f') || 'all';
  const kindOf = (g) => {
    if (g.accessState !== 'active') return 'off';
    if (g.job && !['READY'].includes(g.job.state) && !g.currentVersionId) return g.job.state === 'FAILED' || g.job.state === 'NEEDS_INPUT' ? 'failed' : 'making';
    if (!g.currentVersionId && g.candidateVersionId) return 'candidate';
    return 'playable';
  };
  const items = [
    ...drafts.items.filter((d) => d.status === 'DRAFT').map((d) => ({ kind: 'draft', html: `<div class="list-item"><div><span class="badge">草稿</span> <b>${esc(d.names?.recipient ? `给${d.names.recipient}的回忆` : '还没写称呼')}</b><div class="muted">${d.flowVersion === 'answer_to_game_v1' ? `答案变游戏 · 已填 ${d.factCount ?? 0} 幕 · 更新于 ${esc(fmtDate(d.updatedAt))}` : `${d.plan === 'full' ? '完整礼物草稿（准备中）' : '免费短篇'} · ${d.memoryCount} 张记忆卡 · 更新于 ${esc(fmtDate(d.updatedAt))}`}</div></div><div class="btn-row"><a class="btn small" href="${href(d.flowVersion === 'answer_to_game_v1' ? answerEditPath(d.id, d.factCount ?? 0) : `/create/${d.id}/capture`)}" data-link>继续编辑</a><button class="btn small danger" type="button" data-del-draft="${esc(d.id)}" data-testid="delete-draft-${esc(d.id)}">删除草稿</button></div></div>` })),
    ...gifts.items.map((g) => { const k = kindOf(g); const candPending = g.candidateVersionId && g.candidateVersionId !== g.currentVersionId; return { kind: k, html: `<div class="list-item" data-gift="${g.id}"><div><span class="badge ${k === 'playable' ? 'ok' : k === 'failed' || k === 'candidate' ? 'warn' : k === 'off' ? 'off' : ''}">${{ playable: '可玩', candidate: '候选待发布', making: '制作中', failed: '需要处理', off: g.accessState === 'expired' ? '已过期' : g.disabledReason === 'replaced' ? '已被新作品替换' : '已停用' }[k]}</span> <b>${esc(g.title)}</b>
      <div class="muted">${g.shareState === 'enabled' ? '口令分享中' : '仅你可见'}${k === 'playable' && candPending ? ' · 有新候选待发布' : ''}${g.expiresAt ? ` · 保存到 ${esc(fmtDay(g.expiresAt))}` : ''}</div></div>
      <div class="btn-row">${k === 'making' || k === 'failed' ? `<a class="btn small" href="${href(`/jobs/${g.job.id}`)}" data-link>${k === 'failed' ? '查看并恢复' : '查看进度'}</a>` : `<a class="btn small" href="${href(`/works/${g.id}`)}" data-link data-testid="open-work">${k === 'candidate' ? '去试玩并发布' : '管理'}</a>`}</div></div>` }; }),
  ];
  const shown = items.filter((i) => filter === 'all' || i.kind === filter || (filter === 'playable' && i.kind === 'playable'));
  main.innerHTML = `<div class="wrap app" style="max-width:860px"><span class="chip">我的</span><h1>我的<em>作品</em></h1>
    <div id="acct"></div>
    <div class="filter" role="group" aria-label="筛选">${[['all', '全部'], ['draft', '草稿'], ['making', '制作中'], ['candidate', '待发布'], ['playable', '可玩'], ['failed', '需要处理'], ['off', '停用或过期']].map(([k, l]) => `<a class="btn small ${filter === k ? 'primary' : ''}" href="${href(`/works${k === 'all' ? '' : `?f=${k}`}`)}" data-link>${l}</a>`).join('')}</div>
    <div class="card">${shown.length ? shown.map((i) => i.html).join('') : `<div class="empty"><p>${filter === 'all' ? '还没有作品。' : '这一类里还没有内容。'}</p><a class="btn primary" href="${href('/create')}" data-link>先做一小段我们的回忆</a></div>`}</div></div>`;
  const acct = $('#acct');
  if (s.kind === 'account') {
    acct.innerHTML = `<div class="card" style="margin-bottom:18px;padding:14px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><span>已绑定邮箱：<b>${esc(s.email || '')}</b></span><button class="btn small" type="button" id="logout">退出</button></div>`;
  } else {
    acct.innerHTML = `<div class="card" id="bind-intro" style="margin-bottom:18px"><p>这些作品目前只保存在当前浏览器里。绑定邮箱后可跨设备保存并开启分享；如果之前绑过邮箱，验证同一邮箱就能找回作品。</p><div class="btn-row" style="margin-top:12px"><button class="btn small" type="button" id="bind-open" data-testid="bind-open">绑定 / 找回邮箱</button></div></div><div id="bind" style="margin-bottom:18px" hidden></div>`;
    $('#bind-open').addEventListener('click', () => {
      $('#bind-intro').hidden = true;
      $('#bind').hidden = false;
      bindAccount($('#bind'), {
        onDone: () => worksView(main),
        onCancel: () => { $('#bind').hidden = true; $('#bind-intro').hidden = false; $('#bind-open')?.focus(); },
      });
    });
  }
  $$('[data-del-draft]', main).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('删除这份草稿？', '草稿里的文字和未生成内容会立即删除，已生成的作品不受影响。', '删除草稿', '取消'))) return;
    b.disabled = true;
    const id = b.dataset.delDraft;
    try {
      await api('DELETE', `/drafts/${id}`);
      try {
        if (sessionStorage.getItem('gift:answer-draft') === id) sessionStorage.removeItem('gift:answer-draft');
        if (sessionStorage.getItem('gift:answer-multi-draft') === id) sessionStorage.removeItem('gift:answer-multi-draft');
        localStorage.removeItem(`gift:pending:${id}`);
      } catch { /* ignore storage errors */ }
      toast('草稿已删除');
      worksView(main);
    } catch (e) {
      b.disabled = false;
      toast(e.message);
    }
  }));
  $('#logout')?.addEventListener('click', async () => {
    if (!(await confirmDialog('退出当前邮箱？', '退出后这台设备不再显示该邮箱下的作品，之后仍可用同一邮箱验证码找回。', '退出', '取消'))) return;
    await api('POST', '/auth/logout', {});
    await ensureSession(true);
    go('/');
  });
}

// ============================================================ /works/:id
export async function workView(main, { giftId }) {
  const s = await ensureSession();
  const g = await api('GET', `/gifts/${giftId}`);
  const v = g.versions.find((x) => x.id === g.currentVersionId);
  const cand = g.versions.find((x) => x.id === g.candidateVersionId && x.state === 'verified') ?? null;
  const making = g.job && !['READY', 'FAILED', 'NEEDS_INPUT'].includes(g.job.state);
  const isAnswer = g.versions.some((x) => String(x.kind).startsWith('answer'));
  // 「去改草稿」按草稿结构路由：facts.length>1 走多幕编辑器，否则单幕；都保留同一草稿 ID
  let editPath = `/create/${g.draftId}/capture`;
  if (isAnswer) {
    let factCount = 0;
    try { factCount = (await api('GET', `/drafts/${g.draftId}`)).facts?.length ?? 0; } catch { /* 草稿暂时读不到时退回单幕编辑器 */ }
    editPath = answerEditPath(g.draftId, factCount);
  }
  const bound = s.kind === 'account';
  const stateText = g.accessState === 'active'
    ? (g.currentVersionId
        ? `${g.shareState === 'enabled' ? '作品已准备好 · 口令分享已开启' : '作品已准备好，仅你可见'}${cand ? ' · 有一个新候选待发布' : ''}`
        : (cand ? '候选已验证，等你确认发布；发布前收礼人看不到' : '还在制作'))
    : g.accessState === 'expired' ? '已过保存期' : g.disabledReason === 'replaced' ? '已被新的免费作品替换，现在停用' : '已停用';
  main.innerHTML = `<div class="wrap app" style="max-width:860px"><p><a href="${href('/works')}" data-link>← 我的作品</a></p>
    <h1 style="font-size:var(--fs-l)">${esc(g.title)}</h1>
    <p class="progress-note" data-testid="work-state">${stateText}</p>
    <div class="grid2"><div><img src="img/route-free-short.png" alt="" style="width:100%;image-rendering:pixelated;aspect-ratio:4/3;object-fit:cover;border:2px solid var(--px-line)"><p class="muted" style="margin-top:8px">封面只是示意画面；实际进入的场景会按你写下的回忆地点匹配，原话只在游戏里出现。</p></div>
    <div class="card"><dl class="kv"><dt>方案</dt><dd>${g.paid ? '免费短篇 · <b>付费保存版</b>' : '免费短篇'}</dd><dt>保存到</dt><dd>${esc(fmtDay(g.expiresAt) || '—')}</dd><dt>访问</dt><dd>${g.shareState === 'enabled' ? '口令分享中' : '仅你可见'}</dd><dt>当前版本</dt><dd>${v ? `第 ${v.seq} 版` : '—'}</dd></dl>
      <div class="btn-row" style="margin-top:16px">${g.can.play || g.currentVersionId ? '<button class="btn primary" id="play" data-testid="play-own">试玩这段回忆</button>' : ''}${g.accessState === 'active' ? `<a class="btn" href="${href(`/works/${g.id}`)}#work-share-sec" data-link data-testid="open-share">${g.shareState === 'enabled' ? '管理分享与链接' : '设置口令并分享'}</a>` : ''}</div>
      ${making ? `<p style="margin-top:10px"><a href="${href(`/jobs/${g.job.id}`)}" data-link style="text-decoration:underline">有一个新版本正在制作</a></p>` : ''}</div></div>
    ${cand && g.accessState === 'active' ? `<section style="padding:32px 0 0"><h2 style="font-size:var(--fs-m)">候选版本</h2>
      <div class="card" data-testid="candidate-card">
        <p data-testid="candidate-state"><b>第 ${cand.seq} 版候选已验证</b>，等你确认发布。${g.currentVersionId ? `现在收礼人看到的仍是第 ${v?.seq} 版。` : '发布前收礼人看不到这一版。'}</p>
        <p class="muted">确认发布后，新打开链接的收礼人会看到这一版；如果对方此刻正在浏览旧版本，也不会被中途打断。${bound ? '' : ' 发布、改口令和分享前需要先绑定邮箱（在下面「口令与分享」里绑定）。'}</p>
        <div class="btn-row"><button class="btn" id="play-cand" data-testid="play-candidate">试玩候选</button><button class="btn primary" id="publish-cand" data-testid="publish-candidate">确认发布这一版</button></div>
        <div id="cand-msg"></div>
      </div></section>` : ''}
    ${g.accessState === 'active' ? `<section id="work-share-sec" style="padding:32px 0 0;scroll-margin-top:76px"><h2 style="font-size:var(--fs-m)">口令与分享</h2>
      <div class="card" id="work-share-panel" data-testid="work-share-panel">
        <p data-testid="work-share-state"><span class="badge ${g.shareState === 'enabled' ? 'ok' : ''}">${g.shareState === 'enabled' ? '口令分享中' : '仅你可见'}</span> · ${g.hasPassword ? '已设置口令' : '还没有口令'}</p>
        ${!bound ? `<div class="notice" style="margin-top:12px">发布、改口令和分享前需要先绑定邮箱，作品才不会因为换设备而丢失。</div><div id="work-bind"></div>`
          : `<div class="field" style="margin-top:12px"><label for="work-pw">${g.shareState === 'enabled' ? '更换口令' : g.hasPassword ? '更换口令（直接开启分享可留空沿用旧口令）' : '设置一个口令'} <span class="hint">4–32 个字，比如你们都知道的一个词</span></label><input id="work-pw" type="text" autocomplete="off" maxlength="32" placeholder="${g.shareState === 'enabled' ? '输入 4–32 个字的新口令' : g.hasPassword ? '不改口令可直接点开启口令分享' : '输入 4–32 个字的口令'}" data-testid="work-password"></div>
        <div class="btn-row">${g.hasPassword || g.shareState === 'enabled' ? `<button class="btn" id="work-pw-save" data-testid="work-save-password" disabled>${g.hasPassword ? '保存新口令（旧口令立即失效）' : '设置口令'}</button>` : ''}
        ${g.shareState === 'enabled' ? '<button class="btn danger" id="work-share-off" data-testid="work-share-stop">停用分享</button>' : `<button class="btn primary" id="work-share-on" data-testid="work-share-enable" ${g.currentVersionId ? '' : 'disabled title="作品发布后才能开启分享"'}>开启口令分享</button>`}</div>
        ${g.shareState === 'enabled' ? `<div style="margin-top:16px;padding-top:14px;border-top:2px dashed color-mix(in srgb, var(--px-k2) 35%, transparent)">
          <p style="margin-bottom:8px"><b>收礼链接</b></p>
          <p class="copybox" id="work-share-link">${esc(`${location.origin}${BASE}/g/${g.id}`)}</p>
          <div class="btn-row" style="margin-top:10px"><button class="btn small" type="button" id="work-copy-link">复制链接</button></div>
          <p class="copybox" id="work-copy-fallback" hidden>${esc(`${location.origin}${BASE}/g/${g.id}`)}</p>
          <p class="muted">链接已开启分享。把上面的链接和口令分开发给对方即可（链接里不含口令）。</p>
        </div>` : ''}`}
        <div id="work-share-msg" role="alert"></div>
      </div></section>` : ''}
    <section style="padding:32px 0 0" id="paid-sec"></section>
    <section style="padding:32px 0 0"><h2 style="font-size:var(--fs-m)">修改作品</h2><p class="muted">可以在草稿里改文字或换人物。新版本发布前，收礼人仍能打开当前版本。</p>
      <div class="btn-row"><a class="btn" href="${href(editPath)}" data-link id="edit-draft">去改草稿</a><button class="btn" id="revise" data-testid="revise">用最新草稿生成新版本</button></div><div id="rev-msg"></div></section>
    <section style="padding:32px 0 0"><h2 style="font-size:var(--fs-m)">版本</h2><div class="card">${g.versions.map((x) => `<div class="list-item"><div><b>第 ${x.seq} 版</b> <span class="badge ${x.state === 'current' ? 'ok' : x.state === 'verified' ? 'warn' : ''}">${{ current: '当前', archived: '旧版本', building: '制作中或未通过', verified: '已验证，待发布' }[x.state]}</span><div class="muted">${x.kind === 'text_revision' || x.kind === 'answer_text_revision' ? '文字修订' : '首次生成'} · ${esc(fmtDate(x.verifiedAt || x.createdAt))}</div></div>
      <div class="btn-row">${x.id === g.candidateVersionId && x.state === 'verified' ? `<button class="btn small" data-try="${x.id}">试玩</button><button class="btn small primary" data-publish="${x.id}">确认发布</button>` : x.state === 'verified' ? `<button class="btn small" data-try="${x.id}">试玩</button>` : ''}${x.state === 'archived' ? `<button class="btn small" data-restore="${x.id}">恢复这一版</button>` : ''}${x.artifactId ? `<a class="btn small" href="${BASE}/api/v1/gifts/${g.id}/download?versionId=${x.id}" download>下载</a>` : ''}</div></div>`).join('')}</div>
      <p class="muted">下载的是静态网页，需要用本地 HTTP 服务打开（包内 README-RUN.txt 有说明），不能双击直接玩；下载到设备上的副本无法远程停用。</p></section>
    <section style="padding:32px 0 0"><h2 style="font-size:var(--fs-m)">更多</h2><div class="btn-row">
      ${g.accessState === 'active' ? '<button class="btn" id="disable">停用作品</button>' : g.accessState === 'disabled' && g.disabledReason !== 'replaced' ? '<button class="btn" id="enable">重新启用</button>' : ''}
      <button class="btn danger" id="delete">删除作品</button></div></section></div>`;
  paidSection($('#paid-sec'), g, s, () => workView(main, { giftId }));
  if (!bound) { const box = $('#work-bind'); if (box) bindAccount(box, { embedded: true, giftId, onDone: () => workView(main, { giftId }) }); }
  const draftId = g.draftId;
  $('#play')?.addEventListener('click', () => openPlayer(`${BASE}/g/${g.id}/play/`, { title: '作者预览 · 仅你可见', backLabel: '返回作品管理', giftId: g.id, versionId: g.currentVersionId, contentKind: 'custom_free' }));
  $('#play-cand')?.addEventListener('click', () => { if (cand) openPlayer(`${BASE}/g/${g.id}/play/v/${cand.id}/`, { title: '作者预览 · 候选未发布', backLabel: '返回作品管理', giftId: g.id, versionId: cand.id, contentKind: 'custom_free' }); });
  $$('[data-try]').forEach((b) => b.addEventListener('click', () => openPlayer(`${BASE}/g/${g.id}/play/v/${b.dataset.try}/`, { title: '作者预览 · 仅你可见', backLabel: '返回作品管理', giftId: g.id, versionId: b.dataset.try, contentKind: 'custom_free' })));
  const publishCandidate = async (versionId) => {
    const cv = g.versions.find((x) => x.id === versionId);
    if (!cv) return;
    if (!bound) {
      toast('请先绑定邮箱，再发布');
      $('#work-share-sec')?.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => document.querySelector('#work-bind [data-testid="bind-email"]')?.focus({ preventScroll: true }), 300);
      return;
    }
    const vals = { pw: '', share: g.shareState === 'enabled' };
    const willReplaceOld = !g.currentVersionId && !!g.replacesGiftId;
    const ok = await dialog(`<h2>确认发布${g.currentVersionId ? `新版本（第 ${cv.seq} 版）` : `候选作品（第 ${cv.seq} 版）`}？</h2>
      <p>确认发布后，<b>新打开链接的收礼人</b>会看到这一版；如果对方此刻正在浏览旧版本，也不会被中途打断。</p>
      ${willReplaceOld ? '<div class="notice" style="margin:10px 0">每位用户同时保留一份免费作品；确认发布后，你之前那份启用中的免费作品会自动停用（已分享的旧链接也会关闭）。</div>' : ''}
      <div class="field"><label for="pub-pw">${g.hasPassword ? '新口令（不改就留空）' : '口令（开启分享需要，4–32 个字）'}</label><input id="pub-pw" type="text" autocomplete="off" maxlength="32" data-testid="publish-password"></div>
      <label class="check"><input type="checkbox" id="pub-share" ${vals.share ? 'checked' : ''} data-testid="publish-enable-share"> 开启口令分享</label>
      <div class="btn-row"><button class="btn primary" data-v="ok" data-testid="publish-confirm">确认发布这一版</button><button class="btn" data-v="no">取消</button></div>`,
      { onOpen: (back) => {
        back.querySelector('#pub-pw').addEventListener('input', (e) => { vals.pw = e.target.value; });
        back.querySelector('#pub-share').addEventListener('change', (e) => { vals.share = e.target.checked; });
        back.querySelector('[data-v=ok]').addEventListener('click', (e) => {
          const pw = back.querySelector('#pub-pw').value.trim();
          const share = back.querySelector('#pub-share').checked;
          if (share && !g.hasPassword && [...pw].length < 4) { e.stopPropagation(); back.querySelector('#pub-pw').focus(); toast('开启分享前请设置 4–32 个字的口令'); return; }
          if (pw && [...pw].length < 4) { e.stopPropagation(); back.querySelector('#pub-pw').focus(); toast('口令需要 4–32 个字'); return; }
          vals.pw = pw; vals.share = share;
        }, true);
      } });
    if (ok !== 'ok') return;
    const msg = $('#cand-msg'); if (msg) msg.innerHTML = '<p class="muted">正在发布…</p>';
    try {
      await api('POST', `/gifts/${g.id}/publish`, {
        versionId, planHash: g.planHash, expectedCurrentVersionId: g.currentVersionId ?? null,
        ...(vals.pw ? { password: vals.pw } : {}), enableShare: vals.share === true,
        ...(willReplaceOld ? { confirmReplace: true } : {}),
      }, { headers: { 'idempotency-key': `pub-${versionId}` } });
      track('publish_confirmed', { giftId: g.id, contentKind: 'custom_free' });
      toast(`第 ${cv.seq} 版已发布`);
      workView(main, { giftId });
    } catch (er) { if (msg) msg.innerHTML = `<div class="notice error">${esc(er.message)}</div>`; }
  };
  $('#publish-cand')?.addEventListener('click', () => publishCandidate(cand.id));
  $$('[data-publish]').forEach((b) => b.addEventListener('click', () => publishCandidate(b.dataset.publish)));
  const workShareLink = `${location.origin}${BASE}/g/${g.id}`;
  $('#work-copy-link')?.addEventListener('click', () => copyText(workShareLink, $('#work-share-link')));
  const shareMsg = (m) => { const el = $('#work-share-msg'); if (el) el.innerHTML = m ? `<div class="notice error">${esc(m)}</div>` : ''; };
  const workPwInput = $('#work-pw');
  const workPwSaveBtn = $('#work-pw-save');
  workPwInput?.addEventListener('input', () => {
    shareMsg('');
    if (workPwSaveBtn) workPwSaveBtn.disabled = !workPwInput.value.trim();
  });
  workPwSaveBtn?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const pw = $('#work-pw').value.trim();
    if ([...pw].length < 4) return shareMsg('口令需要 4–32 个字');
    const prevText = btn.textContent;
    btn.disabled = true; btn.textContent = '正在保存…'; shareMsg('');
    try { await api('POST', `/gifts/${g.id}/password`, { newPassword: pw }); toast('口令已更新，旧口令打开的页面需要重新输入'); workView(main, { giftId }); }
    catch (er) { btn.disabled = !workPwInput?.value.trim(); btn.textContent = prevText; shareMsg(er.message); }
  });
  $('#work-share-on')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const pw = $('#work-pw')?.value.trim() || '';
    if (!g.hasPassword && [...pw].length < 4) return shareMsg('开启分享前请先设置 4–32 个字的口令');
    if (!(await confirmDialog('开启口令分享？', '知道链接和口令的人能打开这份礼物，直到你停用分享或作品到期。'))) return;
    btn.disabled = true; btn.textContent = '正在开启…'; shareMsg('');
    try { await api('POST', `/gifts/${g.id}/share`, { enable: true, ...(pw ? { password: pw } : {}) }, { headers: { 'idempotency-key': uuid() } }); toast('口令分享已开启'); workView(main, { giftId }); }
    catch (er) { btn.disabled = false; btn.textContent = '开启口令分享'; shareMsg(er.message); }
  });
  $('#work-share-off')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog('停用分享？', '旧链接立刻打不开，正在看的收礼页面也会失效。'))) return;
    btn.disabled = true; btn.textContent = '正在停用…'; shareMsg('');
    try { await api('POST', `/gifts/${g.id}/share`, { enable: false }, { headers: { 'idempotency-key': uuid() } }); toast('已停用分享，旧链接现在打不开'); workView(main, { giftId }); }
    catch (er) { btn.disabled = false; btn.textContent = '停用分享'; shareMsg(er.message); }
  });
  $('#revise').addEventListener('click', async (e) => {
    e.target.disabled = true; $('#rev-msg').innerHTML = '';
    try {
      const d = await api('GET', `/drafts/${draftId}`);
      if (isAnswer) {
        const ap = await api('GET', `/drafts/${draftId}/answer-plan`);
        if (!ap.snapshotId) {
          // the author must re-check the changed plan on the plan page before a new candidate is made
          toast('请先在计划页核对新计划，再生成新版本');
          go(`/create/answer-to-game/${draftId}/plan`);
          return;
        }
        const r = await api('POST', `/gifts/${g.id}/revisions`, { draftSnapshotId: ap.snapshotId, kind: 'text' }, { headers: { 'idempotency-key': `rev-${ap.snapshotId}` } });
        track('revision_requested', { giftId: g.id, contentKind: 'custom_free' });
        go(`/jobs/${r.jobId}`);
        return;
      }
      const conf = await api('POST', `/drafts/${draftId}/confirm`, { revision: d.revision, confirmedMemoryIds: d.memories.filter((m) => m.confirmed).map((m) => m.id), exclusionAcknowledged: true });
      const r = await api('POST', `/gifts/${g.id}/revisions`, { draftSnapshotId: conf.snapshotId, kind: 'text' }, { headers: { 'idempotency-key': `rev-${conf.snapshotId}` } });
      track('revision_requested', { giftId: g.id, contentKind: 'custom_free' });
      go(`/jobs/${r.jobId}`);
    } catch (er) { e.target.disabled = false; $('#rev-msg').innerHTML = `<div class="notice error">${esc(er.message)}</div>`; }
  });
  $$('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('恢复这个旧版本？', '确认后，新打开链接的收礼人会看到这一版；正在浏览的收礼人不会被中途打断。', '恢复这一版', '取消'))) return;
    b.disabled = true;
    const prev = b.textContent;
    b.textContent = '正在恢复…';
    try { await api('POST', `/gifts/${g.id}/restore`, { versionId: b.dataset.restore }, { headers: { 'idempotency-key': uuid() } }); toast('已恢复这一版'); workView(main, { giftId }); }
    catch (e) { b.disabled = false; b.textContent = prev; toast(e.message); }
  }));
  $('#disable')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog('停用这份作品？', '停用后分享链接会立刻打不开，你自己仍然可以管理它。', '停用作品', '取消'))) return;
    btn.disabled = true; btn.textContent = '正在停用…';
    try { await api('POST', `/gifts/${g.id}/disable`, { disabled: true }); toast('作品已停用，分享链接已关闭'); workView(main, { giftId }); }
    catch (e) { btn.disabled = false; btn.textContent = '停用作品'; toast(e.message); }
  });
  $('#enable')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = '正在启用…';
    try { await api('POST', `/gifts/${g.id}/disable`, { disabled: false }); toast('作品已重新启用（当前仅你可见，如需分享请在上方开启口令分享）'); workView(main, { giftId }); }
    catch (e) { btn.disabled = false; btn.textContent = '重新启用'; toast(e.message); }
  });
  $('#delete').addEventListener('click', async () => {
    const v2 = await dialog(`<h2>删除这份作品？</h2><p>作品文件和分享访问会立即删除，无法恢复。草稿会保留，需要的话可以在“我的作品”里单独删除。</p><div class="field"><label for="del-confirm">输入“删除”确认</label><input id="del-confirm" type="text" autocomplete="off" placeholder="请输入：删除"><div class="field-error" id="del-err" role="alert"></div></div><div class="btn-row"><button class="btn danger" data-v="go">删除</button><button class="btn" data-v="no">取消</button></div>`, {
      onOpen: (back) => {
        const inp = back.querySelector('#del-confirm');
        const errEl = back.querySelector('#del-err');
        inp.addEventListener('input', () => { errEl.textContent = ''; });
        back.querySelector('[data-v=go]').addEventListener('click', (e) => {
          if (inp.value.trim() !== '删除') { e.stopPropagation(); errEl.textContent = '请先输入“删除”两个字确认。'; inp.focus(); }
        }, true);
      },
    });
    if (v2 !== 'go') return;
    const delBtn = $('#delete');
    if (delBtn) { delBtn.disabled = true; delBtn.textContent = '正在删除…'; }
    try { await api('DELETE', `/gifts/${g.id}`, { confirm: 'DELETE' }, { headers: { 'idempotency-key': uuid() } }); toast('作品已删除'); go('/works'); }
    catch (e) { if (delBtn) { delBtn.disabled = false; delBtn.textContent = '删除作品'; } toast(e.message); }
  });
  void s;
}

// ============================================================ /works/:id/share
export async function shareView(main, { giftId }) {
  const s = await ensureSession();
  const g = await api('GET', `/gifts/${giftId}`);
  const link = `${location.origin}${BASE}/g/${g.id}`;
  main.innerHTML = `<div class="wrap app" style="max-width:720px"><p><a href="${href(`/works/${g.id}`)}" data-link>← 作品管理</a></p><h1>保存<em>与分享</em></h1><div id="sh"></div></div>`;
  const box = $('#sh');
  if (s.kind !== 'account') { box.innerHTML = '<p class="muted">分享前需要先绑定邮箱，这样作品不会因为换设备而丢失。</p><div id="bind"></div>'; return bindAccount($('#bind'), { onDone: () => shareView(main, { giftId }) }); }
  if (g.accessState !== 'active' || !g.currentVersionId) { box.innerHTML = '<div class="notice">这份作品现在不能分享（已停用、过期或还没制作完成）。</div>'; return; }
  box.innerHTML = `<div class="card"><p><b>现在：</b>${g.shareState === 'enabled' ? '<span class="badge ok">口令分享已开启</span>' : '<span class="badge">仅你可见</span>'}</p>
    <p class="muted">开启后，知道链接和口令的人不用注册就能打开这份礼物。收礼人先看到的是一张通用封面，输入口令后才会加载你的原话和照片。我们不会替你给对方发消息；保存到 ${esc(fmtDay(g.expiresAt))}。</p>
    <div class="field"><label for="pw">${g.shareState === 'enabled' ? '更换口令' : g.hasPassword ? '更换口令（直接开启分享可留空沿用旧口令）' : '设置一个口令'} <span class="hint">4–32 个字，比如你们都知道的一个词</span></label><input id="pw" type="text" autocomplete="off" maxlength="32" placeholder="${g.shareState === 'enabled' ? '输入 4–32 个字的新口令' : g.hasPassword ? '不改口令可直接点开启口令分享' : '输入 4–32 个字的口令'}" data-testid="share-password"></div>
    <div class="btn-row">${g.shareState === 'enabled' ? '<button class="btn" id="save-pw" disabled>保存新口令（旧口令立即失效）</button><button class="btn danger" id="stop" data-testid="share-stop">停用分享</button>' : '<button class="btn primary" id="enable" data-testid="share-enable">开启口令分享</button>'}</div><div id="sh-err" role="alert"></div></div>
    ${g.shareState === 'enabled' ? `<div class="card" style="margin-top:16px"><h3>发给对方</h3><p class="copybox" id="link" data-testid="share-link">${esc(link)}</p><div class="btn-row" style="margin-top:10px"><button class="btn" id="copy">复制链接</button></div><p class="muted">把上面的链接和口令分开发给对方即可（链接里不包含口令）。</p></div>` : ''}`;
  const err = (m) => { $('#sh-err').innerHTML = m ? `<div class="notice error">${esc(m)}</div>` : ''; };
  const pwInput = $('#pw');
  const savePwBtn = $('#save-pw');
  pwInput?.addEventListener('input', () => {
    err('');
    if (savePwBtn) savePwBtn.disabled = !pwInput.value.trim();
  });
  $('#enable')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const pw = $('#pw').value.trim(); if (!g.hasPassword && [...pw].length < 4) return err('口令需要 4–32 个字');
    if (!(await confirmDialog('开启口令分享？', '知道链接和口令的人都能打开这份礼物，直到你停用分享或作品到期。'))) return;
    btn.disabled = true; btn.textContent = '正在开启…'; err('');
    try { await api('POST', `/gifts/${g.id}/share`, { enable: true, ...(pw ? { password: pw } : {}) }, { headers: { 'idempotency-key': uuid() } }); track('share_enabled', { giftId: g.id, contentKind: 'custom_free' }); toast('口令分享已开启'); shareView(main, { giftId }); }
    catch (er) { btn.disabled = false; btn.textContent = '开启口令分享'; err(er.message); }
  });
  savePwBtn?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const pw = $('#pw').value.trim(); if ([...pw].length < 4) return err('口令需要 4–32 个字');
    btn.disabled = true; btn.textContent = '正在保存…'; err('');
    try { await api('POST', `/gifts/${g.id}/password`, { newPassword: pw }); toast('口令已更新，旧口令打开的页面需要重新输入'); shareView(main, { giftId }); }
    catch (er) { btn.disabled = !pwInput?.value.trim(); btn.textContent = '保存新口令（旧口令立即失效）'; err(er.message); }
  });
  $('#stop')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog('停用分享？', '旧链接立刻打不开，正在看的收礼页面也会失效。'))) return;
    btn.disabled = true; btn.textContent = '正在停用…'; err('');
    try { await api('POST', `/gifts/${g.id}/share`, { enable: false }, { headers: { 'idempotency-key': uuid() } }); toast('已停用分享，旧链接现在打不开'); shareView(main, { giftId }); }
    catch (er) { btn.disabled = false; btn.textContent = '停用分享'; err(er.message); }
  });
  $('#copy')?.addEventListener('click', () => copyText(link, $('#link')));
}

// ============================================================ /g/:id  (recipient — neutral cover, no names before unlock)
// One recipient session is bound to one version (the current one at unlock). Cover continue, the
// game and direct letter read all reuse that same version — an old session keeps its own version
// even after the author publishes a new one; the two are never mixed.
function verOf(giftId) { try { return localStorage.getItem(`gift:ver:${giftId}`); } catch { return null; } }
function setVer(giftId, vid) { try { if (vid) localStorage.setItem(`gift:ver:${giftId}`, vid); } catch { /* private mode */ } }
function openedBefore(giftId) { try { return localStorage.getItem(`gift:opened:${giftId}`) === '1'; } catch { return false; } }
function markOpened(giftId) { try { localStorage.setItem(`gift:opened:${giftId}`, '1'); } catch { /* */ } }
async function learnVersion(giftId) {
  try { const L = await api('GET', `/gifts/${giftId}/letter`); setVer(giftId, L.versionId); return L.versionId; } catch { return null; }
}

// 链接被截断 / 作品已删除时给收礼人的同一句话：封面卡片、stale 兜底、接口 404 兜底都复用这一句
const NOT_FOUND_TEXT = '链接可能被截断了，请让送礼人把整条链接再发一次。';

const DEFAULT_FRAMES = new Set([
  '你说的这件小事，我一直记着。',
  '这段回忆，我想好好留给你。',
  '谢谢你，让这些小事都变得值得记住。',
  '我喜欢现在的你。',
  '往后的日子，我们慢慢走。',
  '辛苦了，我在。',
  '祝你今天开心。',
  '谢谢你一直在。',
  '愿我们还有好多下次。',
  '谢谢你，让这些小事有了位置。',
  '我喜欢现在的你，也喜欢记得这些事的自己。',
  '祝你今天也开心。',
]);

export async function giftCoverView(main, { giftId, refreshed = false }) {
  document.getElementById('topbar').hidden = true; document.getElementById('foot').hidden = true;
  onLeave(() => { document.getElementById('topbar').hidden = false; document.getElementById('foot').hidden = false; });
  let c;
  if (!giftId) c = { state: 'not_found', isOwner: false };
  else try { c = await api('GET', `/gifts/${giftId}/cover`); } catch (e) {
    // 链接被截断 / 作品已删除时接口直接 404，这是收礼人最常见的断点：同样要给一句可执行的下一步，而不是只有一句结论
    const gone = e?.status === 404 || e?.status === 410;
    const title = gone ? '链接打不开' : '暂时打不开';
    const msg = gone ? NOT_FOUND_TEXT : e.message;
    document.title = `${title} · 我记忆里的可爱的你`;
    main.innerHTML = `<div class="wrap gift-cover"><h1 style="font-size:28px">${esc(title)}</h1><p class="muted">${esc(msg)}</p><div class="btn-row" style="justify-content:center;margin-top:16px"><button class="btn" id="cv-retry">重试</button>${gone ? `<a class="btn" href="${href('/')}" data-link data-testid="cover-home">看看这是什么</a>` : ''}</div></div>`;
    $('#cv-retry').addEventListener('click', () => giftCoverView(main, { giftId }));
    return;
  }
  // 作者自己打开这份礼物时，所有状态都要用第二人称：作者就是设口令、收起分享的那个人，
  // 不能让他读到「输入对方告诉你的口令」「送礼人已收起分享」这类指代自己的第三人称
  const isOwner = !!c.isOwner;
  if (refreshed) {
    if (c.state === 'not_open') toast(isOwner ? '分享还没有开启，设置口令并开启后就能打开' : '送礼人还没有开放分享，可以稍后再试');
    else if (c.state === 'locked') toast('礼物已经开放了，输入口令即可打开');
  }
  // previously opened here but the authorization changed (password updated / sharing stopped / disabled)
  const stale = !!(giftId && c.state !== 'unlocked' && openedBefore(giftId));
  // the author opening their own not-yet-shared gift must not be told to "wait for the sender"
  const ownerNotOpen = !!(isOwner && c.state === 'not_open' && !stale);
  // 作者在 locked 态下把「返回作品管理」放到表单里，底部就不再重复一条同样的链接
  const ownerBackInline = isOwner && c.state === 'locked';
  // 收礼人点进来的过期 / 停用 / 不存在的链接到这里就断了，得给一句可执行的下一步，而不是只有一句结论
  const deadEnd = ['expired', 'disabled', 'not_found'].includes(c.state);
  const recedeHint = '<p class="muted" style="margin:8px 0 0">如果这是刚收到的链接，可以问问送礼人有没有新的链接。</p>';
  const coverTitle = stale && c.state === 'not_open'
    ? '分享已收起'
    : ownerNotOpen
      ? '还没开启分享'
      : ({
        not_found: '链接打不开',
        not_open: '礼物还在准备中',
        disabled: isOwner ? '你把礼物停用了' : '礼物暂时收起了',
        expired: '链接已过保存期',
      }[c.state] || '暂时打不开');
  const neutral = {
    not_found: NOT_FOUND_TEXT,
    not_open: '这份礼物还没有开放，等送礼人开启分享后就能打开。',
    disabled: isOwner
      ? '你已经停用了这份礼物，回到作品管理可以重新启用；已经分享出去的链接也会一起恢复。'
      : '送礼人暂时收起了这份礼物，目前无法打开。',
    expired: isOwner
      ? '这份作品已经过了保存期。可以重新做一份免费短篇，之前的内容还在草稿里。'
      : '这份礼物已经过了保存期，目前无法再打开。',
  };
  // 作者自己打开「已做好但还没开启分享」的作品：换成第二人称「你」，并直接给出下一步
  const ownerNotOpenText = '你还没有开启口令分享。到作品管理里设置口令并开启分享后，对方就能打开这份礼物。';
  // the session-bound version: read from this browser's own record, or discovered while the
  // session still resolves (it is pinned to the version that was current at unlock)
  const vid = c.state === 'unlocked' ? (verOf(giftId) || await learnVersion(giftId)) : verOf(giftId);
  const open = (v = vid) => {
    const url = v ? `${BASE}/g/${giftId}/play/v/${v}/` : `${BASE}/g/${giftId}/play/`;
    openPlayer(url, { title: '有一份礼物等你打开', backLabel: c.isOwner ? '返回作品管理' : '回到封面', giftId, versionId: v, contentKind: 'custom_free',
      onClose: () => { if (c.isOwner) go(`/works/${giftId}`); },
      onFail: () => { const el = $('#u-err'); if (el) el.innerHTML = '<div class="field-error" role="alert">这一版没有加载出来，请回到封面重试。</div>'; } });
  };
  const staleCardText = (isOwner
    ? {
        not_open: '你已经收起了这份礼物的分享。回到作品管理可以重新开启。',
        disabled: '你把这份礼物停用了，回到作品管理可以恢复。',
      }
    : {
        not_open: '送礼人已收起分享，这份礼物目前暂时无法打开。',
        disabled: '送礼人暂时收起了这份礼物，目前无法继续打开。',
      })[c.state] || (c.state === 'not_found' ? NOT_FOUND_TEXT : '这份礼物已经过了保存期，目前无法继续打开。');
  const staleNote = stale && c.state === 'locked'
    ? `<div class="notice" role="alert" data-testid="auth-stale">${isOwner ? '你更新了口令，旧口令打开的页面需要重新输入。' : '送礼人更新了口令，请输入新口令重新打开。'}</div>`
    : '';
  const unlockForm = `<form id="unlock" novalidate class="card" style="text-align:left"><div class="field"><div class="label-row"><label for="pw" style="margin:0">口令</label><button type="button" class="link-btn" id="pw-toggle" aria-pressed="false">显示口令</button></div><input id="pw" type="password" autocomplete="off" maxlength="32" placeholder="${isOwner ? '输入你设置的口令' : '输入对方告诉你的口令'}" required data-testid="unlock-password"></div><button class="btn primary" type="submit" style="width:100%" data-testid="unlock-submit">开始</button><div id="u-err" role="alert"></div></form>`;
  const isAvailable = c.state === 'locked' || c.state === 'unlocked';
  document.title = isAvailable ? '有一份礼物等你打开 · 我记忆里的可爱的你' : `${coverTitle} · 我记忆里的可爱的你`;
  main.innerHTML = `<div class="wrap gift-cover"><img src="img/share-cover.png"${isAvailable ? '' : ' class="cover-dim"'} alt="" width="640" height="480">
    ${isAvailable ? '<h1 style="font-size:var(--fs-l);margin:20px 0 12px">有一份礼物等你打开</h1>' : `<h1 style="font-size:var(--fs-m);margin:16px 0 12px">${esc(coverTitle)}</h1>`}
    ${staleNote}
    ${c.state === 'locked' ? `<p class="muted">${isOwner
        ? '输入你设置的口令就能预览这份礼物；忘了可以在作品管理里改一个新口令。'
        : '输入对方告诉你的口令。游戏里配有轻柔音乐，点「开始」后才会播放。'}</p>${unlockForm}${isOwner
        ? `<div class="btn-row" style="justify-content:center;margin-top:10px"><a class="btn" href="${href(`/works/${giftId}`)}" data-link data-testid="cover-back-works">返回作品管理</a></div>`
        : ''}`
      : c.state === 'unlocked' ? `<p class="muted">游戏里配有轻柔音乐，点下方按钮进入后才会播放；赶时间的话也可以先读结尾信。</p><div class="btn-row" style="justify-content:center;margin-top:14px"><button class="btn primary" id="start" data-testid="gift-start">走进这段回忆</button><button class="btn" id="read-letter" data-testid="gift-read-letter">直接读信</button></div><div id="u-err" role="alert"></div>`
      : `<div class="card" style="margin-top:14px"><p data-testid="cover-state"${stale ? ' data-stale="1"' : ''} style="margin:0">${esc((stale && staleCardText) || (ownerNotOpen ? ownerNotOpenText : neutral[c.state]) || '暂时打不开。')}</p>${c.state === 'not_open' ? (ownerNotOpen
          ? `<div class="btn-row" style="justify-content:center;margin-top:16px"><a class="btn primary" href="${href(`/works/${giftId}`)}#work-share-sec" data-link data-testid="cover-go-share">去开启分享</a><button class="btn" type="button" id="cover-refresh">刷新看看</button></div>`
          : '<div class="btn-row" style="justify-content:center;margin-top:16px"><button class="btn" type="button" id="cover-refresh">刷新看看</button></div>') : deadEnd
          ? (isOwner
              ? `<div class="btn-row" style="justify-content:center;margin-top:16px"><a class="btn" href="${href('/works')}" data-link data-testid="cover-back-works">回到我的作品</a></div>`
              : `${c.state === 'not_found' ? '' : recedeHint}<div class="btn-row" style="justify-content:center;margin-top:16px"><a class="btn" href="${href('/')}" data-link data-testid="cover-home">看看这是什么</a></div>`)
          : ''}</div>`}
    ${isOwner && !ownerBackInline ? `<p style="margin-top:18px"><a href="${href(`/works/${giftId}`)}" data-link style="text-decoration:underline">你是作者：返回作品管理</a></p>` : ''}</div>`;
  $('#pw-toggle')?.addEventListener('click', (e) => {
    const pw = $('#pw');
    if (!pw) return;
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    e.currentTarget.textContent = show ? '隐藏口令' : '显示口令';
    e.currentTarget.setAttribute('aria-pressed', String(show));
    pw.focus();
  });
  $('#cover-refresh')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '正在刷新…';
    await giftCoverView(main, { giftId, refreshed: true });
  });
  $('#start')?.addEventListener('click', () => open());
  $('#read-letter')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '正在打开…';
    const errEl = $('#u-err');
    if (errEl) errEl.innerHTML = '';
    try {
      const q = vid ? `?versionId=${encodeURIComponent(vid)}` : '';
      const L = await api('GET', `/gifts/${giftId}/letter${q}`);
      setVer(giftId, L.versionId);
      track('letter_read_direct', { giftId, versionId: L.versionId, contentKind: 'custom_free' });
      const blocks = String(L.letter || '').trim().split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
      const toClean = (L.to || '').trim();
      const fromClean = (L.from || '').trim();
      const normHead = (s) => s.replace(/[\s:：,，]+$/u, '').replace(/^(亲爱的|致)\s*/u, '').trim();
      const normTail = (s) => s.replace(/^[\s—\-–]+/u, '').trim();
      while (blocks.length >= 2) {
        const h0 = normHead(blocks[0]);
        const firstLine1 = blocks[1].split('\n')[0].trim();
        const h1 = normHead(firstLine1);
        const dupBlock = h0 && (blocks[1] === firstLine1 ? h0 === h1 : (h0 === h1 && /[:：,，]$/.test(firstLine1)));
        if (dupBlock || (toClean && h0 === toClean && /^(亲爱的|致)\s*\S+[:：,，]$/.test(firstLine1))) blocks.shift();
        else break;
      }
      if (blocks.length >= 2) {
        const tLast = normTail(blocks[blocks.length - 1]);
        const prevLines = blocks[blocks.length - 2].split('\n');
        const tPrevLast = normTail(prevLines[prevLines.length - 1]);
        if (tLast && (prevLines.length === 1 ? tLast === tPrevLast : (fromClean && tLast === fromClean && tPrevLast === fromClean))) {
          if (prevLines.length === 1) blocks.pop();
          else blocks[blocks.length - 2] = prevLines.slice(0, -1).join('\n').trim();
        }
      }
      const bodyBlocks = blocks.filter((p, idx) => {
        if (idx === 0 && toClean && normHead(p) === toClean) return false;
        if (idx === blocks.length - 1 && idx > 0 && fromClean && normTail(p) === fromClean) return false;
        return true;
      });
      const isDefaultLetter = bodyBlocks.length === 1 && DEFAULT_FRAMES.has(bodyBlocks[0].trim());
      const letterParas = blocks.map((p, idx) => {
        const isSignOff = idx === blocks.length - 1 && idx > 0 && fromClean && normTail(p) === fromClean;
        return `<p${isSignOff ? ' style="text-align:right;margin-bottom:0"' : ''}>${esc(p).replace(/\n/g, '<br>')}</p>`;
      }).join('');
      main.innerHTML = `<div class="wrap gift-cover" data-testid="direct-letter" data-version-id="${esc(L.versionId)}"><div class="letter-paper">
        <div class="muted" style="letter-spacing:.14em;font-size:12px;margin-bottom:${isDefaultLetter ? '6px' : '14px'}">结尾信</div>
        ${isDefaultLetter ? `<div class="muted" style="font-size:13px;margin-bottom:14px">（默认收尾寄语 · ${isOwner ? '你' : '对方'}亲手写下的回忆原话保存在场景与相册里）</div>` : ''}
        <div class="letter-paper-body">${letterParas}</div>
      </div>
      <p class="muted" style="margin-top:20px;text-align:center">${isOwner ? '你写下的那段具体回忆与相册，都藏在场景里；点下方按钮就能亲自走进去看看。' : '对方为你写下的那段具体回忆与相册，都藏在场景里；点下方按钮就能亲自走进去看看。'}</p>
      <div class="btn-row" style="justify-content:center;margin-top:12px"><button class="btn primary" type="button" id="letter-play" data-testid="letter-play">走进这段回忆</button><button class="btn" type="button" id="back-cover" data-testid="back-to-cover">回到封面</button></div></div>`;
      $('#letter-play').addEventListener('click', () => open(L.versionId || vid));
      $('#back-cover').addEventListener('click', () => giftCoverView(main, { giftId }));
    } catch (er) {
      btn.disabled = false;
      btn.textContent = '直接读信';
      const authLost = er?.status === 401 || er?.status === 403 || er?.status === 404 || er?.status === 410;
      const msg = authLost
        ? (isOwner ? '你更新了口令或收起了分享，刷新页面后会回到封面。' : '口令已更新或分享已收起，请刷新页面重新输入口令。')
        : (er?.message || '信件暂时没有加载出来，请稍后重试。');
      if (errEl) errEl.innerHTML = `<div class="field-error" role="alert"${authLost ? ' data-testid="auth-lost"' : ''}>${esc(msg)}</div>`;
    }
  });
  $('#unlock')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!$('#pw')?.value.trim()) {
      $('#u-err').innerHTML = `<div class="field-error" role="alert" data-testid="unlock-error">${isOwner ? '请先输入口令。' : '请先输入对方告诉你的口令。'}</div>`;
      $('#pw')?.focus();
      return;
    }
    const b = e.submitter || e.target.querySelector('[data-testid="unlock-submit"]');
    if (b) { b.disabled = true; b.textContent = '正在打开…'; }
    $('#u-err').innerHTML = '';
    try {
      await api('POST', `/gifts/${giftId}/unlock`, { password: $('#pw').value });
      markOpened(giftId);
      const nv = await learnVersion(giftId); // this fresh session is pinned to the version current now
      c.state = 'unlocked';
      // 作者自己解锁时仍然自动打开预览；收礼人解锁后必须停在封面上，
      // 「走进这段回忆」和「直接读信」两个入口要能直接点，不能被整屏播放器盖住。
      if (c.isOwner) open(nv);
      giftCoverView(main, { giftId });
    }
    catch (er) {
      if (b) { b.disabled = false; b.textContent = '开始'; }
      $('#u-err').innerHTML = `<div class="field-error" data-testid="unlock-error">${esc(er.message)}</div>`;
      $('#pw')?.focus();
    }
  });
}

// ============================================================ paid version (manual QR transfer; never simulated)
const STATUS_TEXT = { UNPAID: '待付款', PENDING_REVIEW: '已提交，等待人工核对', PAID: '已确认收款', REJECTED: '未核对到转账', EXPIRED: '已超时', CANCELED: '已取消' };
const REFUND_TEXT = { NONE: '', REFUND_PENDING: '退款申请处理中', REFUNDED: '已原路退款', REFUND_REJECTED: '退款申请未通过' };
const supportLine = (cat) => (cat.support?.contact ? `请联系 ${esc(cat.support.contact)} 并附上订单号。` : '请发邮件至 bran@pkusi.com 并附上 6 位订单号，我们会人工核对处理。');

async function paidSection(box, g, s, refresh) {
  if (!box) return;
  const cat = await catalog();
  const caps = cat.capabilities;
  const prod = (cat.catalog.products || []).find((p) => p.productId === 'paid_gift');
  if (g.paid) {
    const aliasFull = g.slug ? (g.addresses.alias.startsWith('/') ? location.origin + g.addresses.alias : g.addresses.alias) : '';
    const subFull = g.slug && g.addresses.subdomain ? g.addresses.subdomain : '';
    box.innerHTML = `<h2 style="font-size:var(--fs-m)">独立地址</h2><div class="card" data-testid="paid-box"><p><span class="badge ok">付费保存版</span> 已确认收款，保存到 ${esc(fmtDay(g.expiresAt))}。${g.paidOrderId ? ` <a href="${href(`/orders/${g.paidOrderId}`)}" data-link data-testid="view-paid-order" style="text-decoration:underline;margin-left:6px">查看订单 / 申请退款</a>` : ''}</p>
      ${g.slug ? `<p>收礼人也可以从这里打开（同样需要口令）：</p>
        <p class="copybox" id="alias-url-box" data-testid="alias-url">${esc(aliasFull)}</p>
        <div class="btn-row" style="margin:10px 0 18px"><button class="btn small" type="button" id="copy-alias">复制独立地址</button></div>
        ${subFull ? `<p class="copybox" id="sub-url-box" data-testid="subdomain-url">${esc(subFull)}</p><div class="btn-row" style="margin:10px 0 18px"><button class="btn small" type="button" id="copy-sub">复制子域名地址</button></div>` : `<p class="muted">${esc(g.slug)}.${esc(caps.subdomainBase)} 这种子域名地址需要服务器开通泛域名证书后才能用；上面的地址现在就能用。</p>`}
        ${g.shareState !== 'enabled' ? '<div class="notice" style="margin-top:10px">提示：当前作品还是「仅你可见」，把独立地址发给对方前，请先在上方「口令与分享」开启分享。</div>' : ''}` : '<p class="muted">还没有设置地址。设置后收礼人可以用一个好记的地址打开这份礼物，口令保护不变。</p>'}
      <div class="field" style="margin-top:12px"><label for="slug">${g.slug ? '修改地址' : '设置地址'} <span class="hint">3–30 个字符：小写字母、数字、连字符</span></label><input id="slug" type="text" maxlength="30" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(g.slug || '')}" data-testid="slug-input"></div>
      <p class="muted" id="slug-hint" aria-live="polite"></p>
      <div class="btn-row"><button class="btn primary" id="slug-save" data-testid="slug-save"${g.slug ? ' disabled' : ''}>保存地址</button>${g.slug ? '<button class="btn" id="slug-del">取消这个地址</button>' : ''}</div><div id="slug-err" role="alert"></div></div>`;
    $('#copy-alias')?.addEventListener('click', () => copyText(aliasFull, $('#alias-url-box')));
    $('#copy-sub')?.addEventListener('click', () => copyText(subFull, $('#sub-url-box')));
    const curSlug = (g.slug || '').trim().toLowerCase();
    const slugEl = $('#slug');
    const saveSlugBtn = $('#slug-save');
    const syncSlugBtn = () => {
      const nv = slugEl.value.trim().toLowerCase();
      saveSlugBtn.disabled = curSlug ? (!nv || nv === curSlug) : false;
    };
    syncSlugBtn();
    let t = null;
    slugEl.addEventListener('input', () => {
      syncSlugBtn();
      clearTimeout(t);
      t = setTimeout(async () => {
        const v = slugEl.value.trim();
        if (!v || v.toLowerCase() === curSlug) { $('#slug-hint').textContent = ''; return; }
        try { const r = await api('GET', `/slugs/check?slug=${encodeURIComponent(v)}&giftId=${g.id}`); $('#slug-hint').textContent = r.valid && r.available ? `可以使用：${BASE}/s/${r.slug}/` : r.message; } catch { /* ignore */ }
      }, 350);
    });
    saveSlugBtn.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = '正在保存…'; $('#slug-err').innerHTML = '';
      try { await api('PUT', `/gifts/${g.id}/slug`, { slug: slugEl.value }); toast('地址已保存'); refresh(); }
      catch (er) { btn.textContent = '保存地址'; syncSlugBtn(); $('#slug-err').innerHTML = `<div class="notice error">${esc(er.message)}</div>`; }
    });
    $('#slug-del')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!(await confirmDialog('取消这个地址？', '取消后旧地址立刻打不开，别人以后可能会用到同样的地址。原来的分享链接不受影响。'))) return;
      btn.disabled = true; btn.textContent = '正在取消…';
      try { await api('DELETE', `/gifts/${g.id}/slug`); toast('独立地址已取消'); refresh(); }
      catch (er) { btn.disabled = false; btn.textContent = '取消这个地址'; toast(er.message); }
    });
    return;
  }
  if (g.openOrder) {
    box.innerHTML = `<h2 style="font-size:var(--fs-m)">付费保存版</h2><div class="notice">有一笔订单 <b>${esc(g.openOrder.reference)}</b>：${esc(STATUS_TEXT[g.openOrder.paymentStatus] || g.openOrder.paymentStatus)}。 <a href="${href(`/orders/${g.openOrder.id}`)}" data-link data-testid="open-order">查看订单</a></div>`;
    return;
  }
  let lastOrderHtml = '';
  try {
    const ol = await api('GET', '/orders');
    const last = (ol.items || []).find((o) => o.giftId === g.id && (o.refundStatus === 'REFUNDED' || ['REJECTED', 'EXPIRED'].includes(o.paymentStatus)));
    if (last) {
      const lastLabel = last.refundStatus === 'REFUNDED' ? REFUND_TEXT.REFUNDED : (STATUS_TEXT[last.paymentStatus] || last.paymentStatus);
      lastOrderHtml = `<div class="notice" style="margin-bottom:14px" data-testid="last-order-note">上次订单 <b>${esc(last.reference)}</b>（${esc(lastLabel)}）· <a href="${href(`/orders/${last.id}`)}" data-link>查看详情 →</a></div>`;
    }
  } catch { /* ignore */ }
  if (!caps.paymentEnabled || !prod?.enabled || !g.can.buyPaid) {
    // 这一段以前在「停用 / 过期 / 还没生成完成」时什么都不写，外层 section 的 padding 就成了一段空白，
    // 读起来像页面少了一块；现在无论状态如何都给出这一页是什么、现在能不能买
    const readyNote = g.accessState === 'expired'
      ? '这份作品的保存期已经结束，付费保存版目前也不能再购买。'
      : g.accessState === 'disabled'
        ? '这份作品现在是停用状态；重新启用之后，这一页才会显示付费保存版。'
        : '作品生成完成后，这一页会显示付费保存版的说明；现在还不能购买。';
    box.innerHTML = `<h2 style="font-size:var(--fs-m)">付费保存版</h2>${lastOrderHtml}${g.accessState === 'active' && g.currentVersionId
      ? `<div class="card" data-testid="paid-closed"><p style="margin:0">付费保存版（独立地址 + 保存一年）还没开放购买：收款方式还在接入中，开放后这一页会直接显示价格和购买按钮。</p><p class="muted" style="margin:8px 0 0">我们不会给出报价，也不会收款。你的免费作品不受影响，30 天保存期照常，仍然可以口令分享。</p></div>`
      : `<div class="card" data-testid="paid-state"><p class="muted" style="margin:0">${readyNote}</p></div>`}`;
    return;
  }
  const hasWorkBind = !!document.getElementById('work-bind');
  box.innerHTML = `<h2 style="font-size:var(--fs-m)">付费保存版</h2>${lastOrderHtml}<div class="card" data-testid="paid-offer"><p><b>${esc(prod.title)}</b> · <b>${esc(`¥${(prod.priceMinor / 100).toFixed(2)}`)}</b></p>
    <p>包含：</p><ul>${prod.includes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p>不包含：</p><ul class="muted">${prod.excludes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <div class="notice">付款方式是扫码转账，由人工核对后确认，可能需要一些时间（通常当天，最长 72 小时）。核对完成之前这份作品保持现在的状态。</div>
    ${s.kind !== 'account'
      ? (hasWorkBind
          ? `<p class="muted">购买前需要先绑定邮箱，这样付费作品不会因为换设备而丢失。</p><div class="btn-row"><a class="btn" href="${href(`/works/${g.id}`)}#work-share-sec" data-link id="paid-goto-bind">先去上方绑定邮箱</a></div>`
          : '<p class="muted">购买前需要先绑定邮箱，这样付费作品不会因为换设备而丢失。</p><div id="paid-bind"></div>')
      : '<div class="btn-row"><button class="btn primary" id="buy" data-testid="buy-paid">去付款确认</button></div>'}<div id="buy-err" role="alert"></div></div>`;
  if (s.kind !== 'account') {
    if (hasWorkBind) {
      $('#paid-goto-bind', box)?.addEventListener('click', (e) => {
        const sec = document.getElementById('work-share-sec');
        if (sec) {
          e.preventDefault();
          history.replaceState({}, '', `${location.pathname}${location.search}#work-share-sec`);
          sec.scrollIntoView({ behavior: 'smooth' });
          setTimeout(() => document.querySelector('#work-bind [data-testid="bind-email"]')?.focus({ preventScroll: true }), 300);
        }
      });
    } else {
      bindAccount($('#paid-bind', box), { embedded: true, onDone: refresh });
    }
    return;
  }
  $('#buy').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { const q = await api('POST', '/quotes', { giftId: g.id, productId: 'paid_gift' }); track('checkout_created', { giftId: g.id, contentKind: 'paid' }); go(`/checkout/${q.id}`); }
    catch (er) { e.target.disabled = false; $('#buy-err').innerHTML = `<div class="notice error">${esc(er.message)}${er.details?.orderId ? ` <a href="${href(`/orders/${er.details.orderId}`)}" data-link>查看那笔订单</a>` : ''}</div>`; }
  });
}

export async function checkoutView(main, { quoteId }) {
  await ensureSession();
  const cat = await catalog();
  const closed = () => { main.innerHTML = `<div class="wrap app" style="max-width:640px"><h1>付款<em>确认</em></h1><div class="notice"><b>支付还没有开通。</b>收款方式还在接入中，所以这一页暂时不会创建订单，也不会显示价格。你的草稿和作品不受影响，免费短篇仍然可以照常生成和分享。</div><a class="btn" href="${href('/works')}" data-link>回到我的作品</a></div>`; };
  if (!cat.capabilities.paymentEnabled) return closed();
  let q;
  try { q = await api('GET', `/quotes/${quoteId}`); } catch (e) { if (e.status === 404) { main.innerHTML = `<div class="wrap app" style="max-width:640px"><h1>付款<em>确认</em></h1><div class="notice">没有找到这个报价。</div><a class="btn" href="${href('/works')}" data-link>回到我的作品</a></div>`; return; } throw e; }
  if (q.orderId) return go(`/orders/${q.orderId}`, { replace: true });
  main.innerHTML = `<div class="wrap app" style="max-width:640px"><p><a href="${href(`/works/${q.giftId}`)}" data-link>← 作品管理</a></p><span class="chip">付款</span><h1>付款<em>确认</em></h1>
    <div class="card"><dl class="kv"><dt>项目</dt><dd>${esc(q.lineItems[0]?.label)}</dd><dt>金额</dt><dd><b data-testid="quote-amount">${esc(q.amountText)}</b></dd><dt>报价有效到</dt><dd>${esc(fmtDate(q.expiresAt))}</dd></dl>
    <p style="margin-top:12px">包含：</p><ul>${q.includes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p>不包含：</p><ul class="muted">${q.excludes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <div class="notice" style="margin-top:16px"><b>怎么付款：</b>下一步会显示收款二维码、准确金额和一个订单号。转账时请在备注里写上订单号。付款由人工核对后确认，可能需要一些时间；确认之前不会改变你的作品。<br>退款：确认收款后如需退款，可以在订单页申请，由运营人员通过原转账渠道手动退回。</div>
    ${q.expired ? '<div class="notice error">这个报价已经过期了。</div><div class="btn-row"><button class="btn primary" id="requote">重新获取报价</button></div>' : '<div class="btn-row"><button class="btn primary" id="place" data-testid="place-order">确认下单，去扫码付款</button><a class="btn" href="' + href(`/works/${q.giftId}`) + '" data-link>先不买了</a></div>'}<div id="co-err" role="alert"></div></div>`;
  $('#place')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { const o = await api('POST', '/orders', { quoteId: q.id }, { headers: { 'idempotency-key': `order-${q.id}` } }); go(`/orders/${o.id}`); }
    catch (er) { e.target.disabled = false; $('#co-err').innerHTML = `<div class="notice error">${esc(er.message)}${er.details?.orderId ? ` <a href="${href(`/orders/${er.details.orderId}`)}" data-link>查看那笔订单</a>` : ''}</div>`; }
  });
  $('#requote')?.addEventListener('click', async () => { try { const n = await api('POST', '/quotes', { giftId: q.giftId, productId: q.productId }); go(`/checkout/${n.id}`, { replace: true }); } catch (er) { $('#co-err').innerHTML = `<div class="notice error">${esc(er.message)}</div>`; } });
}

export async function orderView(main, { orderId }) {
  await ensureSession();
  const cat = await catalog();
  let o;
  try { o = await api('GET', `/orders/${orderId}`); }
  catch (e) { if (e.status === 404) { main.innerHTML = `<div class="wrap app" style="max-width:640px"><h1 style="font-size:var(--fs-l)">订单</h1><div class="notice">没有找到这个订单。</div><a class="btn" href="${href('/works')}" data-link>回到我的作品</a></div>`; return; } throw e; }
  let timer = null; onLeave(() => clearTimeout(timer));
  const st = o.paymentStatus;
  const chNames = o.channels?.length ? o.channels.map((c) => c.shortLabel || c.label).join('/') : '对应支付软件';
  const claimBtnRefs = o.channels?.length ? o.channels.map((c) => `「我已用${c.shortLabel || c.label}付款」`).join('或') : '「我已付款」';
  const rNote = (o.reviewNote || '').trim().replace(/[。！？.!?]+$/u, '');
  const refundNoticeHtml = o.refundStatus === 'REFUND_PENDING'
    ? '<div class="notice" style="margin-top:14px">退款申请处理中。运营人员核对后会通过原转账渠道手动退回，处理结果会更新在本页。</div>'
    : o.refundStatus === 'REFUNDED'
      ? '<div class="notice" style="margin-top:14px">款项已通过原转账渠道手动退回；独立地址已释放，作品已恢复为原免费保存期限。</div>'
      : o.refundStatus === 'REFUND_REJECTED'
        ? `<div class="notice" style="margin-top:14px">这次退款申请未通过。${rNote ? `说明：${esc(rNote)}。` : ''}如有疑问，${supportLine(cat)}</div>`
        : o.can.refundRequest
          ? '<p class="muted" style="margin-top:14px">如需退款，可提交申请由运营人员人工处理（款项通过原转账渠道手动退回）。</p><div class="btn-row" style="margin-top:8px"><button class="btn small" type="button" id="refund" data-testid="order-refund">申请退款</button></div>'
          : '';
  const body = {
    UNPAID: `<div class="card"><p style="font-size:var(--fs-m)">请转账 <b style="font-size:28px" data-testid="order-amount">${esc(o.amountText)}</b></p>
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:10px 0 14px"><span>转账备注写：</span><b class="copybox" style="display:inline-block;font-size:var(--fs-m);letter-spacing:2px;padding:6px 12px" data-testid="order-reference">${esc(o.reference)}</b><button class="btn small" type="button" id="copy-ref">复制订单号</button></div>
      <ol>${o.instructions.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      <div class="grid2" style="margin-top:14px">${o.channels.map((c) => `<figure style="margin:0;text-align:center"><img src="${esc(c.qrUrl)}" alt="${esc(c.label)}收款码" style="width:100%;max-width:260px;border:2px solid var(--px-line);background:#fff" data-testid="qr-${c.channel}"><figcaption style="margin-top:6px">${esc(c.label)}</figcaption></figure>`).join('')}</div>
      <div class="notice" style="margin-top:16px"><b>手机操作提示：</b>请先点上方「复制订单号」，长按或截图保存收款码到相册，打开${esc(chNames)}「扫一扫 → 相册」转账，并在备注粘贴订单号。</div>
      <p class="muted">请在 ${esc(fmtDate(o.payExpiresAt))} 之前付款并点下方按钮；超时订单会自动关闭（已转账的仍可联系我们核对）。</p>
      <div class="btn-row" style="margin-top:14px">${o.channels.map((c) => `<button class="btn primary" data-claim="${c.channel}" data-testid="claim-${c.channel}">我已用${esc(c.shortLabel || c.label)}付款</button>`).join('')}<button class="btn" id="cancel" data-testid="order-cancel">取消订单</button></div></div>`,
    PENDING_REVIEW: `<div class="card"><p data-testid="order-pending"><b>付款信息已收到，正在等待运营人员核对。</b>运营人员会在收款记录里核对金额 <b>${esc(o.amountText)}</b> 和备注 <b>${esc(o.reference)}</b>，确认后这里会自动更新（通常当天，最长 72 小时）。</p><p class="muted">提交时间 ${esc(fmtDate(o.claimedAt))} · 最长核对到 ${esc(fmtDate(o.reviewExpiresAt))}。如果已完成转账，不需要重复付款。</p><div class="btn-row" style="margin-top:12px"><button class="btn small" type="button" id="order-refresh" data-testid="order-refresh">刷新状态</button><button class="btn small" type="button" id="copy-ref">复制订单号</button></div><p class="copybox" id="ref-fallback" hidden>${esc(o.reference)}</p>${o.channels?.length ? `<details style="margin-top:14px;padding-top:12px;border-top:2px dashed var(--border)"><summary class="muted" style="cursor:pointer">还没完成扫码转账？展开查看收款码</summary><p class="muted" style="margin:10px 0">请转账 <b>${esc(o.amountText)}</b> 并在转账备注里写上订单号 <b>${esc(o.reference)}</b>：</p><div class="grid2" style="margin-top:10px">${o.channels.map((c) => `<figure style="margin:0;text-align:center"><img src="${esc(c.qrUrl)}" alt="${esc(c.label)}收款码" style="width:100%;max-width:220px;border:2px solid var(--px-line);background:#fff"><figcaption style="margin-top:6px">${esc(c.label)}</figcaption></figure>`).join('')}</div></details>` : ''}<p class="muted" style="margin-top:10px">如误点提交或需撤回订单，${supportLine(cat)}</p></div>`,
    PAID: `<div class="card"><p data-testid="order-paid">实付金额 <b>${esc(o.amountText)}</b> · 确认于 ${esc(fmtDate(o.paidAt))}</p><div class="btn-row" style="margin-top:12px">${o.refundStatus === 'REFUNDED' ? `<a class="btn" href="${href(`/works/${o.giftId}`)}" data-link>返回作品管理</a>` : `<a class="btn primary" href="${href(`/works/${o.giftId}`)}" data-link>去设置独立地址</a>`}</div>
      ${refundNoticeHtml}</div>`,
    REJECTED: `<div class="notice error" data-testid="order-rejected"><b>没有核对到这笔转账。</b>${rNote ? `${esc(rNote)}。` : ''}如果你确实已经付款，${supportLine(cat)}</div><div class="btn-row"><a class="btn primary" href="${href(`/works/${o.giftId}`)}" data-link>返回作品页（可重新下单）</a><button class="btn" type="button" id="copy-ref">复制订单号</button></div><p class="copybox" id="ref-fallback" hidden>${esc(o.reference)}</p>`,
    EXPIRED: `<div class="notice" data-testid="order-expired">${o.claimedAt ? '核对超过了等待时间。你的付款记录还在，运营人员仍可以核对确认；' : '订单超过付款时间已关闭。如果你已经转账，请不要重复付款；'}${supportLine(cat)}</div><div class="btn-row"><a class="btn primary" href="${href(`/works/${o.giftId}`)}" data-link>返回作品页（可重新下单）</a><button class="btn" type="button" id="copy-ref">复制订单号</button></div><p class="copybox" id="ref-fallback" hidden>${esc(o.reference)}</p>`,
    CANCELED: `<div class="notice" data-testid="order-canceled">这笔订单尚未完成付款，现已关闭。如果还想升级付费保存版，可以返回作品页重新下单。</div><div class="btn-row"><a class="btn primary" href="${href(`/works/${o.giftId}`)}" data-link>返回作品页（可重新下单）</a><button class="btn" type="button" id="copy-ref">复制订单号</button></div><p class="copybox" id="ref-fallback" hidden>${esc(o.reference)}</p>`,
  }[st] || '';
  main.innerHTML = `<div class="wrap app" style="max-width:720px"><p><a href="${href(`/works/${o.giftId}`)}" data-link>← 作品管理</a></p><span class="chip">订单</span><h1>订单 <em>${esc(o.reference)}</em></h1>
    <p class="progress-note" data-testid="order-status" data-status="${esc(st)}">${esc(STATUS_TEXT[st] || st)}${o.refundStatus && o.refundStatus !== 'NONE' ? ` · ${esc(REFUND_TEXT[o.refundStatus])}` : ''}</p>
    ${st === 'UNPAID' ? `<div class="notice"><b>人工核对说明：</b>转账后由运营人员核对金额与备注订单号，确认后自动生效（通常当天，最长 72 小时）。点下方${esc(claimBtnRefs)}仅提交核对，核对完成才算到账。</div>` : ''}${body}<div id="o-err" role="alert"></div></div>`;
  $('#copy-ref')?.addEventListener('click', () => copyText(o.reference, $('[data-testid="order-reference"]') || $('#ref-fallback')));
  $('#order-refresh')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '正在刷新…';
    await orderView(main, { orderId });
    toast('订单状态已刷新');
  });
  const err = (m) => { $('#o-err').innerHTML = `<div class="notice error">${esc(m)}</div>`; };
  $$('[data-claim]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('确认已经付款了吗？', `请确认你已经转账 ${o.amountText}，并在备注里写了 ${o.reference}。提交后由人工核对，核对前不会生效。`, b.textContent || '我已付款', '还没有'))) return;
    b.disabled = true;
    try { await api('POST', `/orders/${o.id}/claim`, { channel: b.dataset.claim }); orderView(main, { orderId }); } catch (e) { b.disabled = false; err(e.message); }
  }));
  $('#cancel')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog('取消这笔订单？', `如果你已经转账，请不要取消，回到页面点${claimBtnRefs}提交核对。`))) return;
    btn.disabled = true;
    try { await api('POST', `/orders/${o.id}/cancel`, {}); orderView(main, { orderId }); } catch (er) { btn.disabled = false; err(er.message); }
  });
  $('#refund')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog('申请退款？', '运营人员会人工处理；退款后独立地址会取消，保存期恢复为免费作品的期限。', '提交退款申请', '取消'))) return;
    btn.disabled = true; btn.textContent = '正在提交…';
    try {
      await api('POST', `/orders/${o.id}/refund-request`, { reasonCode: 'buyer_request' }, { headers: { 'idempotency-key': uuid() } });
      toast('已提交退款申请');
      orderView(main, { orderId });
    } catch (er) {
      btn.disabled = false; btn.textContent = '申请退款';
      err(er.message);
    }
  });
  if (st === 'PENDING_REVIEW') timer = setTimeout(() => { if (document.visibilityState === 'visible' && location.pathname.endsWith(o.id)) orderView(main, { orderId }); }, 15000);
}

// ============================================================ /ops/jobs (admin token, kept in this tab only): orders to review, collection QR, jobs
export async function opsView(main) {
  const tok = sessionStorage.getItem('gift:ops');
  if (!tok) {
    main.innerHTML = `<div class="wrap app" style="max-width:520px"><h1 style="font-size:28px">运营台</h1><form id="f" class="card"><div class="field"><label for="t">运营令牌</label><input id="t" type="password" autocomplete="off" data-testid="ops-token"></div><button class="btn primary">进入</button></form></div>`;
    $('#f').addEventListener('submit', (e) => { e.preventDefault(); sessionStorage.setItem('gift:ops', $('#t').value); opsView(main); }); return;
  }
  const call = (m, p, body, { raw = false } = {}) => fetch(`${BASE}/api/v1${p}`, { method: m, headers: { authorization: `Bearer ${tok}`, ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) })
    .then(async (r) => { const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error?.message), { status: r.status }); return j.data; });
  const filter = sessionStorage.getItem('gift:ops:f') || 'PENDING_REVIEW';
  const th = (hs) => `<thead><tr>${hs.map((h) => `<th>${h}</th>`).join('')}</tr></thead>`;
  try {
    const [orders, qr, jobs, met] = await Promise.all([call('GET', `/ops/orders${filter === 'all' ? '' : `?status=${filter}`}`), call('GET', '/ops/payqr'), call('GET', '/ops/jobs'), call('GET', '/ops/metrics')]);
    main.innerHTML = `<div class="wrap app"><h1 style="font-size:28px">运营台</h1><p class="muted">只显示状态、金额、订单号与失败阶段；不显示用户原话、照片或口令。</p>
      <section><h2 style="font-size:var(--fs-m)">转账订单（人工核对）</h2>
        <div class="notice ${qr.payment.enabled ? 'ok' : ''}">${qr.payment.enabled ? `付费版已开放 · 价格 ${esc(orders.price)} · 收款码：${qr.payment.channels.map((c) => ({ wechat: '微信', alipay: '支付宝' }[c])).join('、')}` : esc(qr.payment.reason)}</div>
        <p class="muted">核对方法：在微信/支付宝收款记录里找到<b>备注里的订单号</b>和<b>完全一致的金额</b>，再点「确认到账」。系统不会自动确认任何订单；退款只记录状态，钱要你在微信/支付宝里手动退回。</p>
        <div class="btn-row">${[['PENDING_REVIEW', '待核对'], ['UNPAID', '待付款'], ['EXPIRED', '已超时'], ['PAID', '已确认'], ['REJECTED', '已拒绝'], ['CANCELED', '已取消'], ['all', '全部']].map(([k, l]) => `<button class="btn small ${filter === k ? 'primary' : ''}" data-f="${k}">${l}</button>`).join('')}
          <form id="refq" style="display:flex;gap:8px"><input id="ref" type="text" placeholder="订单号" maxlength="6" style="width:110px;text-transform:uppercase" data-testid="ops-ref"><button class="btn small">查找</button></form></div>
        <p class="muted mobile-only" style="margin-bottom:8px">左右滑动表格可查看完整列与操作按钮</p>
        <div class="card" style="overflow-x:auto;max-width:100%"><table class="ops-table" data-testid="ops-orders">${th(['订单号', '金额', '状态', '渠道', '下单', '提交付款', '买家', ''])}<tbody>
        ${orders.items.length ? orders.items.map((o) => `<tr><td style="font-family:var(--mono);font-size:16px"><b>${esc(o.reference)}</b></td><td><b>${esc(o.amountText)}</b></td><td>${esc(STATUS_TEXT[o.paymentStatus] || o.paymentStatus)}${o.refundStatus !== 'NONE' ? `<br><span class="muted">${esc(REFUND_TEXT[o.refundStatus])}</span>` : ''}</td><td>${esc({ wechat: '微信', alipay: '支付宝' }[o.claimedChannel] || '')}</td><td>${esc(fmtDate(o.createdAt))}</td><td>${esc(fmtDate(o.claimedAt))}</td><td>${esc(o.ownerEmail || '')}</td>
          <td><div class="btn-row">${o.paymentStatus !== 'PAID' && o.paymentStatus !== 'CANCELED' ? `<button class="btn small primary" data-confirm="${o.id}" data-ref="${esc(o.reference)}" data-amt="${esc(o.amountText)}" data-testid="ops-confirm-${esc(o.reference)}">确认到账</button>` : ''}${['UNPAID', 'PENDING_REVIEW', 'EXPIRED'].includes(o.paymentStatus) ? `<button class="btn small" data-reject="${o.id}">拒绝</button>` : ''}${o.paymentStatus === 'PAID' && o.refundStatus !== 'REFUNDED' ? `<button class="btn small" data-refund="${o.id}" data-ref="${esc(o.reference)}">标记已退款</button>` : ''}${o.refundStatus === 'REFUND_PENDING' ? `<button class="btn small ghost" data-refund-no="${o.id}">驳回退款申请</button>` : ''}</div></td></tr>`).join('') : '<tr><td colspan="8" style="padding:12px" class="muted">没有订单</td></tr>'}</tbody></table></div></section>
      <section style="padding-top:24px"><h2 style="font-size:var(--fs-m)">收款二维码</h2><div class="grid2">${['wechat', 'alipay'].map((c) => `<div class="card"><h3>${{ wechat: '微信支付', alipay: '支付宝' }[c]}</h3>${qr.channels[c].present ? `<img data-qr="${c}" alt="" style="max-width:200px;border:1px solid var(--border)"><p class="muted">${esc(qr.channels[c].file)} · ${Math.round(qr.channels[c].bytes / 1024)} KB · ${esc(fmtDate(qr.channels[c].updatedAt))}</p>` : '<p class="muted">未上传</p>'}
        <div class="btn-row"><label class="btn small">上传 PNG/JPEG<input type="file" accept="image/png,image/jpeg" data-up="${c}" hidden></label>${qr.channels[c].present ? `<button class="btn small ghost" data-rm="${c}">移除</button>` : ''}</div></div>`).join('')}</div>
        <p class="muted">也可以直接把文件放到服务器 ${esc(qr.dir)}/wechat.png 或 alipay.jpg。</p></section>
      <section style="padding-top:24px"><h2 style="font-size:var(--fs-m)">制作任务</h2>
      <p>有效试玩（排除内部测试）：${met.effectivePlaySessions} 次 / ${met.effectivePlayers} 人 · 公共样例 ${met.byContentKind.public_sample} · 自制 ${met.byContentKind.custom_free} · 付费 ${met.byContentKind.paid}</p>
      <p class="muted mobile-only" style="margin-bottom:8px">左右滑动表格可查看完整列与操作按钮</p>
      <div class="card" style="overflow-x:auto;max-width:100%"><table class="ops-table">${th(['任务', '状态', '阶段', '尝试', '错误', 'AI 调用 / 费用', '更新', ''])}<tbody>
      ${jobs.items.map((j) => `<tr><td>${esc(j.id)}</td><td>${esc(j.state)}</td><td>${esc(j.stage || '')}</td><td>${j.attempt}</td><td>${esc(j.errorCode || '')}</td><td>${j.costs.aiCalls ?? 0} / ¥${((j.costs.amountMinor ?? 0) / 100).toFixed(2)}</td><td>${esc(fmtDate(j.updatedAt))}</td><td>${j.state === 'FAILED' && j.retryable ? `<button class="btn small" data-r="${j.id}">重试</button>` : ''}</td></tr>`).join('')}</tbody></table></div></section>
      <button class="btn small ghost" id="out" style="margin-top:16px">退出运营台</button></div>`;
    const again = () => opsView(main);
    $$('[data-f]').forEach((b) => b.addEventListener('click', () => { sessionStorage.setItem('gift:ops:f', b.dataset.f); again(); }));
    $('#refq').addEventListener('submit', async (e) => { e.preventDefault(); const r = $('#ref').value.trim().toUpperCase(); if (!r) return; try { const d = await call('GET', `/ops/orders?reference=${encodeURIComponent(r)}`); toast(d.items.length ? `${r}：${STATUS_TEXT[d.items[0].paymentStatus]} ${d.items[0].amountText}` : `没有订单号 ${r}`); if (d.items.length) { sessionStorage.setItem('gift:ops:f', d.items[0].paymentStatus); again(); } } catch (er) { toast(er.message); } });
    $$('[data-qr]').forEach(async (img) => { try { const r = await fetch(`${BASE}/api/v1/ops/payqr/${img.dataset.qr}`, { headers: { authorization: `Bearer ${tok}` } }); img.src = URL.createObjectURL(await r.blob()); } catch { /* */ } });
    $$('[data-up]').forEach((inp) => inp.addEventListener('change', async () => { const f = inp.files[0]; if (!f) return; try { await call('PUT', `/ops/payqr/${inp.dataset.up}`, f, { raw: true }); toast('已上传'); again(); } catch (er) { toast(er.message); } }));
    $$('[data-rm]').forEach((b) => b.addEventListener('click', async () => { if (!(await confirmDialog('移除这个收款码？', '移除后买家页面不再显示它；两个都移除时付费版会关闭。'))) return; await call('DELETE', `/ops/payqr/${b.dataset.rm}`); again(); }));
    $$('[data-confirm]').forEach((b) => b.addEventListener('click', async () => {
      const v = await dialog(`<h2>确认到账？</h2><p>只有在收款记录里看到 <b>${esc(b.dataset.amt)}</b> 且备注是 <b>${esc(b.dataset.ref)}</b> 时才确认。确认后买家立即获得付费版。</p><div class="field"><label for="cf">输入订单号确认</label><input id="cf" type="text" autocomplete="off" style="text-transform:uppercase"></div><div class="field"><label for="cn">备注（可选，例如收款时间）</label><input id="cn" type="text" maxlength="100"></div><div class="btn-row"><button class="btn primary" data-v="ok">确认到账</button><button class="btn" data-v="no">取消</button></div>`,
        { onOpen: (back) => { back.querySelector('[data-v=ok]').addEventListener('click', (e) => { if (back.querySelector('#cf').value.trim().toUpperCase() !== b.dataset.ref) { e.stopPropagation(); back.querySelector('#cf').focus(); } else b.dataset.note = back.querySelector('#cn').value; }, true); } });
      if (v !== 'ok') return;
      try { const r = await call('POST', `/ops/orders/${b.dataset.confirm}/confirm`, { note: b.dataset.note || '' }); toast(r.alreadyConfirmed ? '这笔订单之前已经确认过了' : '已确认到账'); again(); } catch (er) { toast(er.message); }
    }));
    $$('[data-reject]').forEach((b) => b.addEventListener('click', async () => {
      const v = await dialog(`<h2>拒绝这笔订单？</h2><p>买家会看到“没有核对到这笔转账”。</p><div class="field"><label for="rn">原因（买家可见）</label><input id="rn" type="text" maxlength="100" value="没有查到对应金额和订单号的转账"></div><div class="btn-row"><button class="btn danger" data-v="ok">拒绝</button><button class="btn" data-v="no">取消</button></div>`, { onOpen: (back) => { back.querySelector('[data-v=ok]').addEventListener('click', () => { b.dataset.note = back.querySelector('#rn').value; }, true); } });
      if (v !== 'ok') return; try { await call('POST', `/ops/orders/${b.dataset.reject}/reject`, { note: b.dataset.note }); again(); } catch (er) { toast(er.message); }
    }));
    $$('[data-refund]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog(`标记 ${b.dataset.ref} 已退款？`, '请先在微信/支付宝里把钱退回去；这里只记录状态。标记后独立地址会释放，保存期恢复为免费期限。', '已退回，标记'))) return;
      try { await call('POST', `/ops/orders/${b.dataset.refund}/refund`, { decision: 'refunded' }); again(); } catch (er) { toast(er.message); }
    }));
    $$('[data-refund-no]').forEach((b) => b.addEventListener('click', async () => { try { await call('POST', `/ops/orders/${b.dataset.refundNo}/refund`, { decision: 'reject' }); again(); } catch (er) { toast(er.message); } }));
    $$('[data-r]').forEach((b) => b.addEventListener('click', async () => { try { await call('POST', `/ops/jobs/${b.dataset.r}/retry`); again(); } catch (e) { toast(e.message); } }));
    $('#out').addEventListener('click', () => { sessionStorage.removeItem('gift:ops'); again(); });
  } catch (e) { if (e.status === 403) sessionStorage.removeItem('gift:ops'); main.innerHTML = `<div class="wrap app"><div class="notice error">${esc(e.message)}</div><button class="btn" id="again">${e.status === 403 ? '重新输入令牌' : '重试'}</button></div>`; $('#again').addEventListener('click', () => opsView(main)); }
}
