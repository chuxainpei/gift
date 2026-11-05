import { esc, href, catalog, track, $, onLeave } from './core.js';

export async function homeView(main) {
  let cat = null; try { cat = await catalog(); } catch { /* landing still renders without catalog */ }
  const routes = cat?.catalog.routes ?? [];
  track('landing_view', { contentKind: 'public_sample' });
  main.innerHTML = `
  <section class="hero"><div class="wrap hero-grid">
    <div>
      <span class="kicker">A PIXEL MEMORY GIFT</span>
      <h1>我记忆里的可爱的你</h1>
      <p class="lead">把那些只有你记得的小事，做成一份可以走进去的礼物。</p>
      <div class="btn-row">
        <a class="btn primary" href="${href('/create')}" data-link data-testid="cta-create">先做一小段我们的回忆</a>
        <a class="btn" href="${href('/sample')}" data-link data-testid="cta-sample">玩一个虚构样例</a>
      </div>
      <p class="muted" style="margin-top:14px">免费短篇可以完整玩到结尾 · 不需要安装 · 不需要手机号</p>
    </div>
    <div class="hero-art">
      <img class="shot" src="img/hero-park.png" alt="游戏画面：公园长椅旁放着一件纪念物，两位像素人物在小路上" width="960" height="720">
      <div class="memo"><span class="badge fict">虚构示例</span><p>“你把最后一块饼干留给了我。”</p></div>
    </div>
  </div></section>

  <section id="how" style="background:var(--surface)"><div class="wrap">
    <div class="sec-head"><span class="kicker">HOW IT WORKS</span><h2>一句原话，怎样变成游戏里的一件东西</h2><p class="muted">你写下的话会被原样保留，系统只负责把它放进已经做好的场景里，并补上中性的引导语。</p></div>
    <div class="ba">
      <div class="card"><span class="badge tag-user">你写下的一句原话</span><p class="quote">“图书馆快闭馆时，你把最后一块饼干留给了我。”</p><p class="muted">物件：饼干 · 地点：图书馆（虚构示例）</p></div>
      <div class="arrow" aria-hidden="true">→</div>
      <div class="card"><span class="badge tag-sys">游戏中的物件与对白</span>
        <figure style="margin-top:10px"><img src="img/ba-dialogue.png" alt="游戏画面：靠近长椅旁的纪念物，对白框里显示那句原话" width="960" height="540"></figure>
        <p class="muted" style="margin-top:8px">在公园长椅旁找到“饼干”，按 E 读到这句原话；结尾信里是你写给对方的话。</p></div>
    </div>
  </div></section>

  <section id="start"><div class="wrap">
    <div class="sec-head"><span class="kicker">THREE WAYS IN</span><h2>从哪里开始都可以</h2><p class="muted">三个入口进入的是同一份草稿，随时可以切换，已经写下的内容不会丢。</p></div>
    <div class="grid3">
      ${entry('questions', 'img/icon-questions.png', '回答几个问题', '7 个可跳过的小问题，再写一句只有你们知道的细节。')}
      ${entry('photo', 'img/icon-photo.png', '从照片开始', '先选照片用途：回忆照片、角色参考或地点参考。免费短篇可放 1 张回忆照片。')}
      ${entry('text', 'img/icon-text.png', '放入已有文字', '粘贴或上传 TXT / Markdown，按空行分段，由你决定每段放在哪里。')}
    </div>
  </div></section>

  <section id="routes" style="background:var(--surface)"><div class="wrap">
    <div class="sec-head"><span class="kicker">ROUTES</span><h2>已验证的路线</h2><p class="muted">只有通过完整通关检查的路线才能生成；准备中的路线不提供生成按钮。</p></div>
    <div class="grid3">${routes.map(routeCard).join('') || '<p class="muted">路线信息暂时无法加载。</p>'}</div>
  </div></section>

  <section id="scope"><div class="wrap">
    <div class="sec-head"><span class="kicker">SCOPE</span><h2>免费完整短篇与完整礼物</h2></div>
    <div class="grid2">
      <div class="card plan"><span class="badge ok">现在可以做</span><h3 style="margin-top:10px">免费完整短篇</h3><ul>
        <li>两称呼 + 一段你确认过的真实细节就能生成</li><li>两个场景：家门口的信箱 → 公园长椅；一次找物互动，完整开场与结尾信</li>
        <li>两位手选模板人物，不调用照片 AI</li><li>最多 1 张回忆照片；没有照片时使用明确标注的布景插图</li>
        <li>默认只有你能看到；绑定邮箱后可用口令分享</li><li>生成后保存 30 天；每天 2 次免费生成，同时保留 1 份作品</li></ul>
        <a class="btn primary" href="${href('/create')}" data-link>先做一小段我们的回忆</a></div>
      <div class="card plan"><span class="badge off">准备中 · 暂不开放购买</span><h3 style="margin-top:10px">完整礼物</h3><ul>
        <li>至少三段确认的回忆，开场与结尾信</li><li>四个场景、最多五个回忆互动</li><li>照片主角与最多两名照片 NPC</li>
        <li>最多 6 张照片，独立地址与服务端密码，保存一年</li></ul>
        <p class="muted">照片角色、四场景路线与网页收款都还没有完成验证，所以现在不提供购买和报价。你可以把免费草稿复制为完整礼物草稿先保存。</p></div>
    </div>
  </div></section>

  <section id="faq" style="background:var(--surface)"><div class="wrap faq">
    <div class="sec-head"><span class="kicker">FAQ</span><h2>常见问题</h2></div>
    ${faq('需要会写故事吗？', '不需要。写下一句你记得的小事就够了，比如一件东西、一个地点、一句对方说过的话。系统用固定的场景和中性的引导语把它串起来，不会替你编造经历，也不使用文字 AI。')}
    ${faq('没有照片怎么办？', '可以不放照片。没有照片时相册里是一张明确标注为“布景插图，不是真实照片”的像素画，人物用你手选的模板人物。')}
    ${faq('免费能完整玩吗？', '能。免费短篇有完整的开场、互动和结尾信，结尾不会弹出付费，也不要求转发。')}
    ${faq('能改哪些内容？', '生成前草稿可以随意改。生成后可以改文字再生成新版本，旧版本在新版本检查通过前一直可用，也可以恢复旧版本。人物换造型需要重新生成。')}
    ${faq('如何送给对方？', '作品默认只有你能看到。绑定邮箱后在“分享设置”里设一个口令并主动开启，把链接和口令告诉对方；对方打开链接、输入口令就能玩，不需要注册。我们不会替你给对方发消息。')}
    ${faq('保存多久？', '免费作品从生成完成起保存 30 天，到期后链接只显示中性的“已过期”。你可以随时停用或删除。已经下载到设备上的副本无法远程收回。')}
    ${faq('需要安装吗？', '不需要，手机浏览器和微信里直接打开就能玩。普通网页在微信内打开不等于小程序。')}
    ${faq('下载的副本需要 HTTP 启动吗？', '需要。下载包是静态网页，浏览器不允许在 file:// 下读取游戏数据，所以要用本地 HTTP 服务打开（包里的 README-RUN.txt 写了命令），不能双击 index.html 直接玩。')}
  </div></section>

  <section class="cta-final"><div class="wrap">
    <h2>那件只有你记得的小事，是什么？</h2>
    <p class="muted">从一句话开始，几分钟就能试玩。</p>
    <a class="btn primary" href="${href('/create')}" data-link>先做一小段我们的回忆</a>
  </div></section>`;
  main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { sessionStorage.setItem('gift:mode', b.dataset.mode); }));
}
const entry = (mode, ico, t, d) => `<a class="card entry" href="${href(`/create?mode=${mode}`)}" data-link data-mode="${mode}" data-testid="entry-${mode}"><img class="ico pix" src="${ico}" alt="" width="48" height="48"><h3>${esc(t)}</h3><p class="muted">${esc(d)}</p><span class="btn small" style="align-self:flex-start">从这里开始</span></a>`;
const faq = (q, a) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`;
function routeCard(r) {
  const ok = r.status === 'available';
  return `<div class="card route-card">${r.thumbnail ? `<img src="${esc(r.thumbnail)}" alt="路线画面：${esc(r.title)}" width="640" height="480">` : `<div class="ph">还没有通过验证的画面</div>`}
    <div style="margin-top:12px"><span class="badge ${ok ? 'ok' : 'off'}">${ok ? '可生成 · 免费短篇' : '准备中'}</span></div>
    <h3 style="margin-top:8px">${esc(r.title)}</h3><p class="muted">${esc(r.description)}</p>
    ${ok ? `<a class="btn small" href="${href('/create')}" data-link>用这条路线制作</a>` : ''}</div>`;
}

export async function sampleView(main) {
  main.innerHTML = `<div class="wrap app">
    <h1 style="font-size:36px">玩一个虚构样例</h1>
    <p class="muted">样例里的人物、地点和回忆都是虚构的，不是任何人的真实经历。点“开始”后才会加载游戏；声音只在游戏里点击按钮后才播放，可以在游戏菜单里关闭。</p>
    <div class="grid2" style="margin-top:20px">
      ${sampleCard('free-short', '虚构免费短篇样例', '用和你一样的免费流程、由真实生产线生成：家门口的信箱 → 公园长椅，2–3 分钟。', 'img/hero-park.png')}
      ${sampleCard('history', '历史生日样品（旧版）', '更早制作的 6 场景生日样品，用来展示引擎的完整能力；它不是现在的免费短篇。', 'img/sample-history.png')}
    </div>
    <div id="sample-stage"></div>
    <p style="margin-top:24px"><a href="${href('/')}" data-link>← 返回首页</a></p></div>`;
  main.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => openSample(b.dataset.start)));
}
const sampleCard = (id, t, d, img) => `<div class="card"><span class="badge fict">虚构样例</span> <span class="badge">点开始后才有声音</span>
  <img src="${img}" alt="" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px;margin:12px 0;image-rendering:pixelated" width="640" height="480">
  <h3>${esc(t)}</h3><p class="muted">${esc(d)}</p><button class="btn primary" data-start="${id}" data-testid="sample-start-${id}">开始</button></div>`;
export function openSample(id) {
  track('play_started', { contentKind: 'public_sample' });
  openPlayer(href(`/sample/${id}/`), { title: id === 'history' ? '历史生日样品 · 虚构' : '虚构免费短篇样例', contentKind: 'public_sample', onFail: () => {
    $('#sample-stage').innerHTML = `<div class="notice error" role="alert">样例没有加载出来。</div><div class="btn-row"><button class="btn primary" id="sample-retry">重试</button><a class="btn" href="${href('/create')}" data-link>开始制作</a></div>`;
    $('#sample-retry').addEventListener('click', () => openSample(id));
  } });
}

/** full-screen player overlay (same-origin iframe). Reads the engine's read-only probe for play events. */
export function openPlayer(url, { title, backLabel = '关闭', onClose, onFail, giftId = null, versionId = null, contentKind = 'custom_free' } = {}) {
  const wrap = document.createElement('div'); wrap.className = 'player'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', title);
  wrap.innerHTML = `<div class="player-bar"><button class="btn small" data-close>← ${esc(backLabel)}</button><span class="muted">${esc(title)}</span><span style="width:64px"></span></div><iframe title="${esc(title)}" src="${esc(url)}" allow="autoplay; fullscreen"></iframe>`;
  document.body.append(wrap); document.body.style.overflow = 'hidden';
  const frame = wrap.querySelector('iframe');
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
  function close() { clearInterval(tick); clearTimeout(loadTimer); wrap.remove(); document.body.style.overflow = ''; onClose?.(); }
  wrap.querySelector('[data-close]').addEventListener('click', close);
  onLeave(close);
  return { close, frame };
}
