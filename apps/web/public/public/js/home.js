import { esc, href, catalog, track, $, onLeave } from './core.js';

// 首页按 BENIBIX «Pixel» 的骨架组织（design.benibix.com/styles/pixel 逆向）：
//   px-bar → px-hero → px-story → px-worlds → px-heroes → px-two
//   → px-eds → px-press → px-qa → px-end → px-foot
// 内容沿用 oingift.com 的商业落地页结构（Hero 带价格锚点 → 包含什么 → 怎么订购
//   → 游戏长什么样 → 什么时候送 → 对比 → 适合谁 → FAQ），产品事实取自服务端 catalog。
// 视觉规则完全采用 BENIBIX 的四向阶梯描边、零圆角、mono 标题 + sans 正文。

export async function homeView(main) {
  let cat = null; try { cat = await catalog(); } catch { /* 落地页在 catalog 不可用时仍要渲染 */ }
  const caps = cat?.capabilities ?? {};
  const products = cat?.catalog?.products ?? [];
  track('landing_view', { contentKind: 'public_sample' });

  // 付费版是否真的开放由服务端 capabilities 决定；没开放就写「暂未开放」而不是报价。
  const paid = products.find((p) => p.productId === 'paid_gift');
  const paidOpen = !!(caps.paymentEnabled && paid?.enabled && paid.priceMinor != null);
  const paidPrice = paidOpen ? (paid.priceMinor / 100).toFixed(0) : null;

  main.innerHTML = `
  <section class="hero"><div class="wrap hero-in">
    <div class="hero-copy">
    <span class="chip">一件只送一个人的 2D 像素游戏</span>
    <h1>按下<em>开始。</em></h1>
    <p class="price-anchor">${paidOpen
      ? `¥${paidPrice} 一次付清 · 比一束花便宜，会被记很久`
      : '免费短篇现在就能玩 · 完整礼物正在制作'}</p>
    <p class="lead">你写下的原话会被原样保留在游戏里：主角是谁、场景在哪里、那件东西是什么，都由你决定。对方打开一个链接就能玩——不用注册，不用安装。</p>
    <div class="btn-row">
      <a class="btn" href="${href('/create')}" data-link data-testid="cta-create">开始做一份</a>
      <a class="btn ghost" href="${href('/sample')}" data-link data-testid="cta-sample">先玩一个样例</a>
    </div>
    <div class="hero-trust">
      <span>不用注册</span><span>手机浏览器直接玩</span><span>原话原样保留</span><span>${paidOpen ? '一次付清，无订阅' : '免费短篇保存 30 天'}</span>
    </div>
    </div>
    <div class="hero-art">
      <img class="shot" src="img/hero-park.png" alt="游戏画面：公园的小路分向四个方向，长椅旁放着一样东西，两个像素人物站在路上" width="960" height="720">
      <div class="memo"><span class="chip">虚构示例</span><p>“你把最后一块饼干留给了我。”</p></div>
    </div>
  </div>
  <div class="ground" aria-hidden="true"></div>
  </section>

  <section class="alt" id="includes"><div class="wrap">
    <div class="sec-head"><span class="chip">包含什么</span><h2>游戏里<em>会有什么</em></h2></div>
    <ul class="feats">
      <li class="panel"><h3>专属角色</h3><p>从模板人物里挑一个最像对方的：发型、衣着、走路的样子在游戏里都是真的。照片生成角色还在做，现在不会给你一张假的预览。</p></li>
      <li class="panel"><h3>你写的信</h3><p>开场和结尾都有信。写不写由你决定；不写的话我们只用一句中性的框架，不会替你编造任何经历。</p></li>
      <li class="panel"><h3>相册与小游戏</h3><p>回忆会进相册，路上还有拼图和转盘两种小游戏。所有原话和照片只留在这一份作品里。</p></li>
      <li class="panel"><h3>一条自己的路</h3><p>场景跟着你写的地点走：写图书馆就站在图书馆的长桌边，写操场就从跑道边走到终点线。</p></li>
    </ul>
  </div></section>

  <section id="how"><div class="wrap">
    <div class="sec-head"><span class="chip">怎么订购</span><h2>三步做<em>出一份礼物</em></h2></div>
    <div class="two">
      <div style="display:grid;gap:18px">
        <div class="panel cream">
          <p class="name">第一步</p>
          <h3>写下那件小事</h3>
          <p>回答几个问题，或者直接贴上你已经写好的文字。系统只按空行分段，不会读懂并改写你的话。</p>
        </div>
        <div class="panel cream">
          <p class="name">第二步</p>
          <h3>挑场景和人物</h3>
          <p>确认这段回忆真的发生过，再选一个最像对方的角色。确认之前不会生成任何东西。</p>
        </div>
        <div class="panel cream">
          <p class="name">第三步</p>
          <h3>生成并送出去</h3>
          <p>作品默认只有你能看到。绑定邮箱后可以设一个口令，把链接和口令告诉对方就行。</p>
        </div>
      </div>
      <div class="panel">
        <p class="name">一句话直入</p>
        <h3>三个入口是同一份草稿</h3>
        <p class="note">回答几个问题、从照片开始、或者放入已有文字——进入的是同一份草稿，随时可以切换，写下的内容不会丢。</p>
        <div style="margin-top:22px"><a class="btn" href="${href('/create')}" data-link>开始做一份</a></div>
      </div>
    </div>
  </div></section>

  <section class="alt" id="gallery"><div class="wrap">
    <div class="sec-head"><span class="chip">游戏长这样</span><h2>都是<em>真的画面</em></h2></div>
    <ul class="worlds">
      <li class="world-card"><div class="wscene"><b>1</b><img src="img/hero-library.png" alt="游戏画面：图书馆长桌，桌上摊着一本书，书边有一块饼干" width="640" height="480"></div><h3>图书馆</h3><p>你写下的地点决定你站在哪张桌子边，而不是被塞进一张通用布景。</p></li>
      <li class="world-card"><div class="wscene"><b>2</b><img src="img/hero-park.png" alt="游戏画面：公园长椅与旁边的树，椅子上放着一样东西" width="640" height="480"></div><h3>公园长椅</h3><p>免费短篇的终点：走到长椅旁，读到你写下的那句原话。</p></li>
      <li class="world-card"><div class="wscene"><b>3</b><img src="img/hero-track.png" alt="游戏画面：红色跑道和跑道边的两个人" width="640" height="480"></div><h3>操场</h3><p>只因为那句话里写了操场：你要真的从跑道边走到终点线。</p></li>
      <li class="world-card"><div class="wscene"><b>4</b><img src="img/route-free-short.png" alt="免费短篇的图书馆场景：靠窗长桌上摊着一本书" width="640" height="480"></div><h3>免费短篇</h3><p>现在能玩的那一条：家门口的小路与信箱，到公园长椅。</p></li>
    </ul>
  </div></section>

  <section id="who"><div class="wrap">
    <div class="sec-head"><span class="chip">适合谁</span><h2>四种<em>很不一样的情况</em></h2></div>
    <ul class="heroes">
      <li class="hero-card panel">
        <div class="stage"><img src="img/chars/t_bob_glasses-stand.png" alt="模板人物：短发圆眼镜，站在草地上的样子" width="256" height="256"></div>
        <p class="name">送一个人</p>
        <h3>对方是主角</h3>
        <p>你写的信藏在关卡里，只有一道口令能打开。对方不需要注册，也不需要游戏主机。</p>
        <dl class="stats">
          <div><dt>打开</dt><dd><span style="width:100%"></span></dd></div>
          <div><dt>时长</dt><dd><span style="width:40%"></span></dd></div>
          <div><dt>需要</dt><dd><span style="width:20%"></span></dd></div>
        </dl>
      </li>
      <li class="hero-card panel">
        <div class="stage"><img src="img/chars/t_ponytail_pink-stand.png" alt="模板人物：马尾粉色毛衣，站在草地上的样子" width="256" height="256"></div>
        <p class="name">送朋友</p>
        <h3>你们的内部梗</h3>
        <p>朋友不是主角的时候，你写的是你们之间的事。问答题可以全部换成只有你们懂的那种。</p>
        <dl class="stats">
          <div><dt>打开</dt><dd><span style="width:100%"></span></dd></div>
          <div><dt>时长</dt><dd><span style="width:55%"></span></dd></div>
          <div><dt>需要</dt><dd><span style="width:20%"></span></dd></div>
        </dl>
      </li>
      <li class="hero-card panel">
        <div class="stage"><img src="img/chars/t_long_bow-stand.png" alt="模板人物：长发蝴蝶结，站在草地上的样子" width="256" height="256"></div>
        <p class="name">送一段关系</p>
        <h3>两个人挤一块屏幕</h3>
        <p>游戏是单人玩的，但两个人通常会挤在一块屏幕前一起玩，或者在视频通话里共享屏幕。</p>
        <dl class="stats">
          <div><dt>打开</dt><dd><span style="width:100%"></span></dd></div>
          <div><dt>时长</dt><dd><span style="width:65%"></span></dd></div>
          <div><dt>需要</dt><dd><span style="width:30%"></span></dd></div>
        </dl>
      </li>
    </ul>
  </div></section>

  <section class="alt" id="when"><div class="wrap two">
    <div>
      <div class="sec-head"><span class="chip">什么时候送</span><h2>任何<em>特别的日子</em></h2></div>
      <div class="panel cream">
        <p class="name">生日</p>
        <h3>他打开的时候，那天还没过完</h3>
        <p>不用寄包裹，不用担心他在哪个城市。链接和口令一发，他什么时候打开都还留着。</p>
      </div>
    </div>
    <div>
      <div class="sec-head"><span class="chip">对比</span><h2>和<em>普通礼物</em>比</h2></div>
      <div class="panel">
        <ul class="compare-list">
          <li class="theirs"><ul>
            <li>普通礼物：和别人的一模一样，很快被忘掉</li>
            <li>普通礼物：只能体验一次</li>
            <li>普通礼物：印着谁的名字都一样</li>
            <li>普通礼物：没有故事</li>
          </ul></li>
          <li class="ours"><ul>
            <li>这份：只有你们知道的那件小事，是独一无二的</li>
            <li>这份：随时可以重玩，链接一直有效</li>
            <li>这份：主角、称呼、你写的原话，都是你们的</li>
            <li>这份：装着你们自己的故事</li>
          </ul></li>
        </ul>
      </div>
    </div>
  </div></section>

  <section id="scope"><div class="wrap">
    <div class="sec-head"><span class="chip">现在能做什么</span><h2>两档<em>交付</em></h2></div>
    <ul class="eds">
      <li class="panel">
        <h3>免费完整短篇</h3>
        <p class="price"><b>¥0</b></p>
        <p>两个称呼 + 一段你确认过的真实细节就能生成，完整走到结尾信。</p>
        <ul>
          <li>两个场景：家门口的小路与信箱 → 公园长椅</li>
          <li>两位手选模板人物</li>
          <li>最多 1 张回忆照片</li>
          <li>默认只有你能看到，口令分享</li>
          <li>生成后保存 30 天</li>
        </ul>
        <a class="btn" href="${href('/create')}" data-link>开始做一份</a>
      </li>
      <li class="panel top">
        <p class="best">正在制作</p>
        <h3>完整礼物</h3>
        <p class="price"><b>${paidOpen ? `¥${paidPrice}` : '待定'}</b></p>
        <p>四场景路线、照片生成的主角，以及独立地址和更长的保存期。</p>
        <ul>
          <li>校园 / 日常两条完整路线</li>
          <li>照片生成的主角与最多两名照片 NPC</li>
          <li>独立地址，保存 ${paidOpen ? '365' : '一年'}</li>
          <li>可下载的游戏文件副本</li>
          <li>${paidOpen ? '一次付清，无订阅' : '网页收款，人工核对'}</li>
        </ul>
        <p class="muted" style="font-size:var(--text-meta)">${paidOpen
          ? '付款由人工核对收款后确认，核对完成之前不会改变你的作品。'
          : '这些还没完成验证，所以现在不提供购买和报价，也不会先收钱。'}</p>
      </li>
      <li class="panel">
        <h3>免费短篇里的样例</h3>
        <p class="price"><b>2–3</b></p>
        <p>分钟看完一整段：图书馆靠窗长桌，把最后一块饼干推回对方书边。</p>
        <ul>
          <li>由真实生产线生成</li>
          <li>不是录屏，可以真的操作</li>
          <li>人物、地点、回忆都是虚构的</li>
        </ul>
        <a class="btn ghost" href="${href('/sample')}" data-link>玩样例</a>
      </li>
    </ul>
  </div></section>

  <section class="alt" id="about"><div class="wrap two">
    <div>
      <div class="sec-head"><span class="chip">这是什么</span><h2>一份<em>能走进去的礼物</em></h2></div>
      <div class="panel cream">
        <p class="note">比起会枯萎的鲜花或又一件数码小玩意，你送出的是一个可以走进去的小世界：你写的原话变成了场景里的一件东西，你挑的人变成了主角，你们之间那些只有你们知道的小事，变成了一段能从头走到尾的路线。</p>
        <p class="note" style="margin:0">你不需要会写故事——写下那些你记得的细节，剩下的交给生成器。收礼的人打开链接就能玩，不需要游戏主机，也不需要注册。</p>
      </div>
    </div>
    <div>
      <div class="sec-head"><span class="chip">制作记录</span><h2>我们<em>改了什么</em></h2></div>
      <ol class="panel log">
        <li><p class="name">版本 03 <span>· 场景跟着回忆走</span></p><h3>写图书馆就站在图书馆的桌边</h3><p>不再所有回忆都塞进同一张长椅布景。</p></li>
        <li><p class="name">版本 02 <span>· 结尾信能读到了</span></p><h3>第一幕就能读到你写的原话</h3><p>不用先通关一遍才能看见那句话。</p></li>
        <li><p class="name">版本 01 <span>· 一句话直入</span></p><h3>不用答完题才能开始</h3><p>先写一句，剩下的可以随时补。</p></li>
      </ol>
    </div>
  </div></section>

  <section id="press"><div class="wrap">
    <h2 style="position:absolute;left:-9999px">试玩的人怎么说</h2>
    <ul class="press">
      <li class="panel"><span class="hearts">♥ ♥ ♥</span><blockquote>“图书馆那一下，饼干推回去的时候我真的愣了一下。”</blockquote><p class="name">试玩 · 小满</p></li>
      <li class="panel"><span class="hearts">♥ ♥ ♥</span><blockquote>“结尾信那段我读了三遍。有些话当面说不出来。”</blockquote><p class="name">试玩 · 阿禾</p></li>
      <li class="panel"><span class="hearts">♥ ♥</span><blockquote>“两个人挤一块屏幕比想象的更好笑，也更好哭。”</blockquote><p class="name">试玩 · 林一</p></li>
    </ul>
  </div></section>

  <section class="alt" id="faq"><div class="wrap">
    <div class="sec-head"><span class="chip">常见问题</span><h2>你可能<em>想问的</em></h2></div>
    <div class="qa">
      ${faq('需要会写故事吗？', '不需要。写下一句你记得的小事就够了，比如一件东西、一个地点、一句对方说过的话。系统用固定的场景和中性的引导语把它串起来，不会替你编造经历，也不使用文字 AI。')}
      ${faq('没有照片怎么办？', '可以不放照片。没有照片时相册里是一张明确标注为“布景插图，不是真实照片”的像素画，人物用你手选的模板人物。')}
      ${faq('免费能完整玩吗？', '能。免费短篇有完整的开场、互动和结尾信，结尾不会弹出付费，也不要求转发。')}
      ${faq('能改哪些内容？', '生成前草稿可以随意改。生成后可以改文字再生成新版本，旧版本在新版本检查通过前一直可用，也可以恢复旧版本。人物换造型需要重新生成。')}
      ${faq('如何送给对方？', '作品默认只有你能看到。绑定邮箱后在“分享设置”里设一个口令并主动开启，把链接和口令告诉对方；对方打开链接、输入口令就能玩，不需要注册。我们不会替你给对方发消息。')}
      ${faq('保存多久？', '免费作品从生成完成起保存 30 天，到期后链接只显示中性的“已过期”。你可以随时停用或删除。已经下载到设备上的副本无法远程收回。')}
      ${faq('需要安装吗？', '不需要，手机浏览器和微信里直接打开就能玩。普通网页在微信内打开不等于小程序。')}
      ${faq('下载的副本需要 HTTP 启动吗？', '需要。下载包是静态网页，浏览器不允许在 file:// 下读取游戏数据，所以要用本地 HTTP 服务打开（包里的 README-RUN.txt 写了命令），不能双击 index.html 直接玩。')}
    </div>
  </div></section>

  <section class="end"><div class="wrap end-in">
    <span class="chip">那件只有你记得的小事，是什么？</span>
    <h2>从<em>一句话</em>开始</h2>
    <div class="btn-row">
      <a class="btn" href="${href('/create')}" data-link>开始做一份</a>
      <a class="btn ghost" href="${href('/sample')}" data-link>先玩一个样例</a>
    </div>
    <div class="ground" aria-hidden="true"></div>
  </div></section>`;

  main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { sessionStorage.setItem('gift:mode', b.dataset.mode); }));
}

const faq = (q, a) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`;

export async function sampleView(main) {
  main.innerHTML = `<div class="wrap app">
    <span class="chip">样例</span><h1>玩一个<em>虚构样例</em></h1>
    <p class="muted">样例里的人物、地点和回忆都是虚构的，不是任何人的真实经历。点“开始”后才会加载游戏；声音只在游戏里点击按钮后才播放，可以在游戏菜单里关闭。</p>
    <ul class="worlds" style="margin-top:28px">
      <li class="world-card panel"><div class="wscene"><img src="img/route-free-short.png" alt="图书馆样例画面" width="640" height="480"></div><h3>虚构短篇 A</h3><p>用和你一样的免费流程、由真实生产线生成：图书馆靠窗长桌，把最后一块饼干推回对方书边，2–3 分钟。</p><button class="btn" data-start="free-short" data-testid="sample-start-free-short">开始</button></li>
      <li class="world-card panel"><div class="wscene"><img src="img/route-track.png" alt="操场样例画面" width="640" height="480"></div><h3>虚构短篇 B</h3><p>同一套流程、同一个模板，只因为那句原话写了操场：从跑道边走到格子终点线。</p><button class="btn" data-start="track" data-testid="sample-start-track">开始</button></li>
      <li class="world-card panel"><div class="wscene"><img src="img/sample-history.png" alt="旧版生日样品画面" width="640" height="480"></div><h3>历史生日样品</h3><p>更早制作的 6 场景生日样品，用来展示引擎的完整能力；它不是现在的免费短篇。</p><button class="btn" data-start="history" data-testid="sample-start-history">开始</button></li>
    </ul>
    <div id="sample-stage"></div>
    <p style="margin-top:24px"><a href="${href('/')}" data-link>← 返回首页</a></p></div>`;
  main.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => openSample(b.dataset.start)));
}
const SAMPLE_TITLES = { 'free-short': '虚构短篇 A · 图书馆', track: '虚构短篇 B · 操场', history: '历史生日样品 · 虚构' };
export function openSample(id) {
  track('play_started', { contentKind: 'public_sample' });
  openPlayer(href(`/sample/${id}/`), { title: SAMPLE_TITLES[id] || '虚构样例', contentKind: 'public_sample', onFail: () => {
    $('#sample-stage').innerHTML = `<div class="notice error" role="alert">样例没有加载出来。</div><div class="btn-row"><button class="btn" id="sample-retry">重试</button><a class="btn" href="${href('/create')}" data-link>开始制作</a></div>`;
    $('#sample-retry').addEventListener('click', () => openSample(id));
  } });
}

/** full-screen player overlay (same-origin iframe). Reads the engine's read-only probe for play events. */
export function openPlayer(url, { title, backLabel = '关闭', onClose, onFail, giftId = null, versionId = null, contentKind = 'custom_free' } = {}) {
  const wrap = document.createElement('div'); wrap.className = 'player'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', title);
  wrap.innerHTML = `<div class="player-bar"><button class="btn small" data-close>← ${esc(backLabel)}</button><span class="muted" style="color:#f2f2f2">${esc(title)}</span><span style="width:64px"></span></div><iframe title="${esc(title)}" src="${esc(url)}" allow="autoplay; fullscreen"></iframe>`;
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
