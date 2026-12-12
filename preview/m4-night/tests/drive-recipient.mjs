#!/usr/bin/env node
// 验收走查 · 收礼人会话（服务器端 headless 模拟，非真机、非微信内置浏览器）
//   A = 「走进这段回忆」：封面无姓名 → 错口令被拒 → 正确口令 → 封面两个入口立即可点 → 开始玩 → 游戏里逐字出现作者原话
//   B = 「直接读信」：解锁 → 直接读信 → 信纸渲染 + 与 GET /gifts/:id/letter 交叉核对（作者写了结尾信，所以是作者自己的话）
// 两个会话各用一个独立的 Chrome user-data-dir（无作者 Cookie）。只写 OUT（默认 evidence/m4-night/）。
//
// 环境变量见 lib.mjs（OUT / ORIGIN / PROFILE / PLAYWRIGHT / CHROME / DATA_DIR）。
import fs from 'node:fs';
import path from 'node:path';
import { OUT, PROFILE_ROOT, loadChromium, launch, makeRecorder, sleep } from './lib.mjs';

const MODE = process.argv[2] === 'B' ? 'B' : 'A';
const author = JSON.parse(fs.readFileSync(path.join(OUT, 'author-result.json'), 'utf8'));
const MEMORY = author.memory;
const ENDING = author.ending ?? null;
const NAMES = [author.names.recipient, author.names.sender];
const SHARE_LINK = author.shareLink;
const PASSPHRASE = author.passphrase;
const GIFT_ID = author.giftId;
const WRONG = '这个口令是错的2026';
const PROFILE = path.join(PROFILE_ROOT, `recipient${MODE}`);
const SHOT_BASE = MODE === 'A' ? 20 : 50;

fs.mkdirSync(OUT, { recursive: true });
const { note, record, shot, setShotBase, errors, finish } = makeRecorder();
setShotBase(SHOT_BASE, `recipient${MODE}-`);
const chromium = await loadChromium();
const { ctx, page } = await launch(chromium, PROFILE);
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

const result = { role: `recipient-${MODE}`, simulated: '服务器端 headless 模拟（非真机、非微信内置浏览器）', profile: PROFILE, shareLink: SHARE_LINK, passphrase: PASSPHRASE, giftId: GIFT_ID };

/** 锁定态零泄露：对三个接口的完整 JSON 逐字段扫全部称呼 + 完整原话（不是只扫前 8 个字）。 */
async function lockedLeakScan() {
  const out = {};
  for (const ep of ['cover', 'letter', 'manifest']) {
    const r = await page.evaluate(async ({ id, e }) => {
      const res = await fetch(`/gift/api/v1/gifts/${id}/${e}`, { credentials: 'same-origin' });
      const text = await res.text();
      return { status: res.status, text };
    }, { id: GIFT_ID, e: ep });
    const hits = [...NAMES, MEMORY].filter((needle) => needle && r.text.includes(needle));
    out[ep] = { status: r.status, bytes: r.text.length, hits };
  }
  return out;
}

try {
  // ---------------------------------------------------------------- 封面（锁定态）
  await page.goto(SHARE_LINK, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid=unlock-password]');
  await sleep(1200);
  const coverText = await page.textContent('body');
  const domLeaks = [...NAMES, MEMORY].filter((s) => coverText.includes(s));
  const scan = await lockedLeakScan();
  const apiLeaks = Object.entries(scan).filter(([, v]) => v.hits.length).map(([k, v]) => `${k}:${v.hits.join('/')}`);
  const coverApi = await page.evaluate(async (id) => (await fetch(`/gift/api/v1/gifts/${id}/cover`, { credentials: 'same-origin' })).json(), GIFT_ID);
  const f1 = await shot(page, 'cover-locked');
  const leakFree = domLeaks.length === 0 && apiLeaks.length === 0
    && scan.letter.status === 404 && scan.manifest.status === 404;
  record('R1', '收礼人封面（解锁前）：页面与三个接口都零泄露', leakFree ? 'pass' : 'fail',
    `封面状态 ${coverApi?.data?.state}；页面正文${domLeaks.length ? '出现 ' + domLeaks.join('/') : '没有称呼与原话'}；`
    + `接口全 JSON 扫描（${NAMES.length} 个称呼 + ${MEMORY.length} 字完整原话）：`
    + `cover ${scan.cover.status}/${scan.cover.bytes}B、letter ${scan.letter.status}、manifest ${scan.manifest.status}`
    + `${apiLeaks.length ? '；命中 ' + apiLeaks.join('，') : '；全部未命中'}`, [f1]);
  result.coverBeforeUnlock = { state: coverApi?.data?.state, isOwner: coverApi?.data?.isOwner, domLeaks, apiScan: scan };

  // ---------------------------------------------------------------- 错口令
  await page.fill('[data-testid=unlock-password]', WRONG);
  await page.tap('[data-testid=unlock-submit]');
  await page.waitForSelector('[data-testid=unlock-error]');
  const errText = (await page.textContent('[data-testid=unlock-error]')).trim();
  const stillLocked = (await page.locator('[data-testid=unlock-password]').count()) === 1;
  const noEntriesYet = (await page.locator('[data-testid=gift-start]').count()) === 0 && (await page.locator('.player iframe').count()) === 0;
  const f2 = await shot(page, 'wrong-passphrase-rejected');
  record('R2', '错误口令被拒绝', stillLocked && noEntriesYet ? 'pass' : 'fail',
    `提示「${errText}」；仍停在口令输入，${noEntriesYet ? '没有出现任何入口或播放器' : '竟然出现了入口或播放器'}`, [f2]);
  result.wrongPassphrase = { errText, stillLocked, noEntriesYet };

  // ---------------------------------------------------------------- 正确口令 → 封面两个入口立即可点
  await page.fill('[data-testid=unlock-password]', PASSPHRASE);
  await page.tap('[data-testid=unlock-submit]');
  await page.waitForSelector('[data-testid=gift-start]', { timeout: 30000 });
  await sleep(900);
  const unlockedText = await page.textContent('body');
  // 评审的判据：解锁后不能自动弹出播放器，更不能挡住入口按钮
  const autoOpenedPlayer = (await page.locator('.player iframe').count()) > 0;
  const hit = async (testid) => page.evaluate((t) => {
    const el = document.querySelector(`[data-testid=${t}]`);
    if (!el) return { testid: t, missing: true };
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const top = document.elementFromPoint(cx, cy);
    return {
      testid: t, inViewport: r.top >= 0 && r.bottom <= innerHeight, top: Math.round(r.top), bottom: Math.round(r.bottom),
      centre: [Math.round(cx), Math.round(cy)],
      hitSelf: !!top && (top === el || el.contains(top)),
      hitTag: top ? `${top.tagName.toLowerCase()}${top.className ? '.' + String(top.className).split(' ')[0] : ''}` : null,
    };
  }, testid);
  const startHit = await hit('gift-start');
  const letterHit = await hit('gift-read-letter');
  const autoOpenBlocksChoice = autoOpenedPlayer || !startHit.hitSelf || !letterHit.hitSelf;
  const f3 = await shot(page, 'unlocked-cover-two-entries');
  const bothVisible = unlockedText.includes('走进这段回忆') && unlockedText.includes('直接读信');
  record('R3', '正确口令解锁：封面两个入口立即可点（没有自动弹出的播放器）',
    bothVisible && !autoOpenedPlayer && !autoOpenBlocksChoice ? 'pass' : 'fail',
    `autoOpenedPlayer=${autoOpenedPlayer}；autoOpenBlocksChoice=${autoOpenBlocksChoice}；`
    + `elementFromPoint(走进这段回忆 中心 ${startHit.centre}) 命中${startHit.hitSelf ? '按钮本身' : '「' + startHit.hitTag + '」'}；`
    + `elementFromPoint(直接读信 中心 ${letterHit.centre}) 命中${letterHit.hitSelf ? '按钮本身' : '「' + letterHit.hitTag + '」'}；`
    + `两个按钮都在首屏内=${startHit.inViewport && letterHit.inViewport}`, [f3]);
  result.autoOpen = { autoOpenedPlayer, autoOpenBlocksChoice, elementFromPoint: { start: startHit, letter: letterHit } };

  if (MODE === 'B') {
    // ------------------------------------------------------------ 直接读信
    await page.tap('[data-testid=gift-read-letter]');
    await page.waitForSelector('[data-testid=direct-letter]', { timeout: 30000 });
    await sleep(900);
    const letterDom = (await page.textContent('[data-testid=direct-letter] .letter-paper-body')).trim();
    const defaultNotice = await page.locator('[data-testid=direct-letter]').innerText();
    const f4 = await shot(page, 'direct-letter');
    const api = await page.evaluate(async (id) => { const r = await fetch(`/gift/api/v1/gifts/${id}/letter`, { credentials: 'same-origin' }); return { status: r.status, body: await r.json() }; }, GIFT_ID);
    const apiLetter = String(api.body?.data?.letter ?? '');
    const apiTo = api.body?.data?.to ?? ''; const apiFrom = api.body?.data?.from ?? '';
    const norm = (s) => s.replace(/\s+/g, '');
    const same = norm(letterDom).includes(norm(apiLetter).replace(/^[^\n]*：/, '')) || norm(letterDom) === norm(apiLetter);
    const letterFile = path.join(OUT, `recipient${MODE}-letter-api.json`);
    fs.writeFileSync(letterFile, JSON.stringify({ note: '收礼人会话 B 里 GET /gift/api/v1/gifts/:id/letter 的原始响应（模拟环境）', status: api.status, body: api.body }, null, 1) + '\n');
    record('R4', '「直接读信」：信纸渲染', letterDom.length > 0 ? 'pass' : 'fail', `信纸正文：${JSON.stringify(letterDom).slice(0, 160)}；称呼 ${apiTo} / 署名 ${apiFrom}`, [f4]);
    record('R5', '与 GET /gifts/:id/letter 交叉核对', same ? 'pass' : 'fail', `接口 HTTP ${api.status}，letter=${JSON.stringify(apiLetter)}；与页面正文${same ? '一致' : '不一致'}`, [path.basename(letterFile)]);
    result.letter = { dom: letterDom, apiStatus: api.status, apiLetter, apiTo, apiFrom, same };

    // 作者写了结尾信 → 信里是作者自己的话，默认寄语提示消失
    const hasEnding = ENDING ? letterDom.includes(ENDING) : false;
    const noDefaultNotice = !/默认收尾寄语/.test(defaultNotice);
    record('R6', '直接读信读到的是作者自己写的结尾信', hasEnding && noDefaultNotice ? 'pass' : 'fail',
      `信纸${hasEnding ? '逐字包含' : '没有'}作者写的结尾信「${ENDING ?? '(本次没有写)'}」；`
      + `默认寄语提示${noDefaultNotice ? '已消失' : '仍然出现'}`, [f4]);
    result.letterContainsAuthorEnding = hasEnding;
    result.defaultGreetingNoticeGone = noDefaultNotice;
    result.letterContainsMemoryText = letterDom.includes(MEMORY);
    note(`letter contains the memory sentence itself: ${result.letterContainsMemoryText}（原话在场景与相册里，不在信里；不要写成「信里就是那句话」）`);
  } else {
    // ------------------------------------------------------------ 开始玩
    // 先把 manifest 读出来：原话应该出现在哪几步、哪一句，是编译产物写死的，断言按它来，不靠盲点画布碰运气
    const man = await page.evaluate(async (id) => { const r = await fetch(`/gift/api/v1/gifts/${id}/manifest`, { credentials: 'same-origin' }); return { status: r.status, body: await r.json() }; }, GIFT_ID);
    const story = man.body?.data?.story ?? {};
    const expectedLines = [];
    for (const st of story.steps ?? []) for (const ln of st.lines ?? []) if (typeof ln.text === 'string') expectedLines.push({ step: st.id, text: ln.text });
    const quoteLines = expectedLines.filter((l) => l.text.includes(MEMORY));
    const albumCaption = story.album?.images?.[0]?.caption ?? null;
    const manFile = path.join(OUT, `recipient${MODE}-manifest-check.json`);
    fs.writeFileSync(manFile, JSON.stringify({
      note: '收礼人会话 A 里 GET /gift/api/v1/gifts/:id/manifest（带收礼人 Cookie）的核对结果（模拟环境）',
      status: man.status, versionId: man.body?.data?.versionId,
      quoteStepIds: quoteLines.map((l) => l.step), quoteLineCount: quoteLines.length,
      albumCaption, albumCaptionIsMemory: albumCaption === MEMORY,
      endingLetterContainsAuthorEnding: ENDING ? String(story.ending?.letter ?? '').includes(ENDING) : null,
    }, null, 1) + '\n');
    record('R4', 'manifest 交叉核对：编译产物里原话在哪几步是写死的', man.status === 200 && quoteLines.length > 0 && albumCaption === MEMORY ? 'pass' : 'fail',
      `HTTP ${man.status}；versionId=${man.body?.data?.versionId}；原话出现在 ${[...new Set(quoteLines.map((l) => l.step))].join('/')} 共 ${quoteLines.length} 句；`
      + `相册说明与原话${albumCaption === MEMORY ? '一字不差' : '不一致'}`, [path.basename(manFile)]);
    result.manifest = { status: man.status, quoteSteps: [...new Set(quoteLines.map((l) => l.step))], albumCaptionIsMemory: albumCaption === MEMORY };

    await page.tap('[data-testid=gift-start]');
    await page.waitForSelector('.player iframe', { timeout: 20000 });
    // 模态浮层：键盘 / 读屏用户要能知道自己被挡住，焦点要进浮层、关闭后要还回去
    const a11y = await page.evaluate(() => {
      const wrap = document.querySelector('.player');
      const closeBtn = wrap?.querySelector('[data-close]');
      return {
        role: wrap?.getAttribute('role') ?? null,
        ariaModal: wrap?.getAttribute('aria-modal') ?? null,
        ariaLabel: wrap?.getAttribute('aria-label') ?? null,
        focusIsCloseButton: !!closeBtn && document.activeElement === closeBtn,
      };
    });
    record('R5', '播放器浮层是模态的（role=dialog + aria-modal，焦点已移入「关闭」）',
      a11y.role === 'dialog' && a11y.ariaModal === 'true' && a11y.focusIsCloseButton ? 'pass' : 'fail',
      `role=${a11y.role}；aria-modal=${a11y.ariaModal}；aria-label=「${a11y.ariaLabel}」；打开后焦点${a11y.focusIsCloseButton ? '在「关闭」按钮上' : '不在「关闭」按钮上'}`, []);
    result.playerA11y = a11y;
    const fr = await (async () => { for (let i = 0; i < 60; i++) { const f = page.frames().find((x) => /\/play\//.test(x.url())); if (f) return f; await sleep(250); } return null; })();
    if (!fr) throw new Error('player iframe not found');
    const P = (expr) => fr.evaluate((e) => { try { const p = window.__PIXELLETTER__; return p ? new Function('p', `return ${e}`)(p) : null; } catch { return null; } }, expr);
    const waitP = async (expr, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await P(expr)) return true; await sleep(200); } return false; };
    const modal = () => P('p.modal()');
    const pos = () => P('p.player()');
    const f6 = await shot(page, 'game-title');
    const titleOk = await waitP("p.modal() === 'title'", 40000);
    const titleText = await fr.locator('[data-testid=title-text]').textContent().catch(() => '');
    record('R6', '游戏加载到标题卡', titleOk ? 'pass' : 'fail', `标题「${(titleText || '').trim()}」`, [f6]);

    // 真实输入：先让 iframe 拿到键盘焦点（点画布左上角空白处）
    await fr.locator('#game canvas').first().click({ position: { x: 4, y: 4 } }).catch(() => {});
    await fr.locator('[data-testid=btn-new]').first().click();
    const worldOk = await waitP('p.player() !== null', 25000);
    if (!worldOk) throw new Error('world did not start');
    await sleep(900);

    const actionKey = async () => { await page.keyboard.press('e'); await sleep(160); };
    async function settle(maxMs = 40000) {
      const end = Date.now() + maxMs;
      for (;;) {
        const m = await modal();
        if (m === 'dialog') { await fr.locator('[data-testid=dialog]').first().click({ timeout: 1500 }).catch(async () => { await actionKey(); }); await sleep(260); continue; }
        if (m === 'chapter') { await sleep(500); if (await modal() !== 'chapter') continue; await fr.locator('[data-testid=chapter-continue]').first().click({ timeout: 1500 }).catch(async () => { await actionKey(); }); await sleep(450); continue; }
        const busy = await P('p.busy()');
        if (!m && !busy) return;
        if (m && m !== 'dialog' && m !== 'chapter') return;
        if (Date.now() > end) throw new Error(`settle timeout (modal=${m})`);
        await sleep(120);
      }
    }
    await settle();
    const f7 = await shot(page, 'game-scene-home');
    const scene1 = (await pos())?.scene;
    record('R7', '进入家门口的小路（第一场景）', scene1 ? 'pass' : 'fail', `scene=${scene1}`, [f7]);

    // ---- 走位：与引擎自带 e2e 相同的只读探针 + 真实按键
    let lag = 3;
    class SceneChanged extends Error {}
    async function moveAxis(axis, target) {
      const scene = (await pos()).scene;
      for (let attempt = 0; attempt < 8; attempt++) {
        const p = await pos(); if (!p || p.scene !== scene) throw new SceneChanged(`${scene} → ${p?.scene ?? '(transition)'}`);
        const err = target - p[axis];
        if (Math.abs(err) <= 3) return;
        const dir = axis === 'x' ? (err > 0 ? 'right' : 'left') : (err > 0 ? 'down' : 'up');
        const sign = Math.sign(err); const early = Math.max(0, Math.min(lag, Math.abs(err) - 1));
        const key = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[dir];
        await page.keyboard.down(key);
        const r = await fr.waitForFunction(({ axis, target, sign, early, scene }) => {
          const q = window.__PIXELLETTER__.player(); if (!q) return false;
          if (q.scene !== scene) { window.__mv = null; return 'scene'; }
          const w = (window.__mv ||= { v: q[axis], t: performance.now() });
          if (Math.abs(q[axis] - w.v) > 0.2) { w.v = q[axis]; w.t = performance.now(); }
          if ((target - q[axis]) * sign <= early) { window.__mv = null; return 'ok'; }
          if (performance.now() - w.t > 700) { window.__mv = null; return 'stuck'; }
          if (window.__PIXELLETTER__.modal()) { window.__mv = null; return 'modal'; }
          return false;
        }, { axis, target, sign, early, scene }, { polling: 'raf', timeout: 12000 }).then((h) => h.jsonValue()).catch(() => 'timeout');
        await page.keyboard.up(key); await sleep(70);
        if (r === 'ok') { const res = (target - (await pos())[axis]) * sign; lag = Math.max(0, Math.min(14, lag - res * 0.6)); continue; }
        if (r === 'modal') { await settle(); continue; }
        if (r === 'scene') throw new SceneChanged(`${scene} → ${(await pos())?.scene ?? '(transition)'}`);
        throw new Error(`stuck moving ${dir} (${r}) at ${JSON.stringify(await pos())} → ${axis}=${target}`);
      }
    }
    async function bfs(goals) {
      const { solid, me } = await P('({ solid: p.solid(), me: p.player() })');
      const H = solid.length, W = solid[0].length, key = (x, y) => y * W + x;
      const g = new Set(goals.filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H && !solid[y][x]).map(([x, y]) => key(x, y)));
      const prev = new Map([[key(me.tx, me.ty), null]]); const q = [[me.tx, me.ty]];
      while (q.length) {
        const [x, y] = q.shift();
        if (g.has(key(x, y))) { const out = []; let k = key(x, y); while (k !== null) { out.unshift([k % W, Math.floor(k / W)]); k = prev.get(k); } return out; }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || solid[ny][nx] || prev.has(key(nx, ny))) continue;
          prev.set(key(nx, ny), key(x, y)); q.push([nx, ny]);
        }
      }
      throw new Error(`no path from ${me.tx},${me.ty} to ${JSON.stringify(goals.slice(0, 4))}`);
    }
    async function walkPath(pathTiles) {
      for (let i = 1; i < pathTiles.length; i++) {
        const [px, py] = pathTiles[i - 1], [x, y] = pathTiles[i];
        let j = i; while (j + 1 < pathTiles.length && (pathTiles[j + 1][0] - pathTiles[j][0]) === (x - px) && (pathTiles[j + 1][1] - pathTiles[j][1]) === (y - py)) j++;
        const [tx, ty] = pathTiles[j];
        if (x !== px) await moveAxis('x', tx * 16 + 8); else await moveAxis('y', ty * 16 + 12);
        i = j;
      }
    }
    async function walkToInteractable(id) {
      for (let tries = 0; tries < 4; tries++) {
        const it = (await P('p.interactables()')).find((i) => i.id === id);
        if (!it) throw new Error(`interactable ${id} not in scene`);
        const r = it.rect, x0 = r.x / 16, y0 = r.y / 16, w = r.w / 16, h = r.h / 16;
        const goals = [];
        for (let x = x0; x < x0 + w; x++) { goals.push([x, y0 + h], [x, y0 - 1]); }
        for (let y = y0; y < y0 + h; y++) { goals.push([x0 - 1, y], [x0 + w, y]); }
        await walkPath(await bfs(goals));
        await sleep(150);
        if (await P('p.focus()') === id) return;
        note(`focus not on ${id} (focus=${await P('p.focus()')}), re-walking`);
      }
      throw new Error(`could not focus ${id}`);
    }
    async function walkThroughExit(exitId) {
      const ex = (await P('p.exits()')).find((e) => e.id === exitId);
      const [x, y, w, h] = ex.rect;
      const from = (await pos()).scene;
      const goals = []; for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) goals.push([xx, yy]);
      const pth = await bfs(goals);
      let early = false;
      try { await walkPath(pth.slice(0, -1)); } catch (e) { if (!(e instanceof SceneChanged)) throw e; early = true; note(`entered exit ${exitId} early (${e.message})`); }
      if (!early) {
        const last = pth[pth.length - 1], prev = pth[pth.length - 2] ?? last;
        const dir = last[0] > prev[0] ? 'right' : last[0] < prev[0] ? 'left' : last[1] > prev[1] ? 'down' : 'up';
        const key = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[dir];
        await page.keyboard.down(key);
        await fr.waitForFunction((s) => { const p = window.__PIXELLETTER__.player(); return !p || p.scene !== s; }, from, { timeout: 8000, polling: 50 }).catch(() => {});
        await page.keyboard.up(key);
      }
      // 场景 id 是状态断言：不是「点够了次数」，而是探针真的报告换了场景
      await fr.waitForFunction((s) => { const p = window.__PIXELLETTER__.player(); return p && p.scene !== s && !window.__PIXELLETTER__.busy(); }, from, { timeout: 15000, polling: 50 });
      await sleep(400);
    }

    // ---- s01 信箱
    await walkToInteractable('mailbox');
    await actionKey();
    await sleep(500);
    const d1 = await fr.locator('[data-testid=dialog-text]').textContent().catch(() => '');
    const f8 = await shot(page, 'game-mailbox-dialog');
    await settle();
    const done1 = (await P('p.snapshot()')).done.includes('s01');
    record('R8', '走到信箱并读完便条（s01）', done1 ? 'pass' : 'fail', `对白「${(d1 || '').trim()}」；s01 已完成=${done1}`, [f8]);

    // ---- s02 走进公园
    await walkThroughExit('home_to_park');
    await settle();
    const scene2 = (await pos()).scene;
    const done2 = (await P('p.snapshot()')).done.includes('s02');
    const f9 = await shot(page, 'game-scene-park');
    record('R9', '沿东边小路走进公园（s02）：探针报告的场景 id 变了', scene2 === 's04_park' && done2 ? 'pass' : 'fail', `scene=${scene2}；s02 已完成=${done2}`, [f9]);

    // ---- s03 长椅旁的纪念物 → 作者原话逐字出现
    await walkToInteractable('keepsake');
    await actionKey();
    await sleep(600);
    const pages = [];
    let quoteShot = null;
    for (let k = 0; k < 12; k++) {
      if (await modal() !== 'dialog') break;
      const txt = (await fr.locator('[data-testid=dialog-text]').textContent().catch(() => '')).trim();
      pages.push(txt);
      if (txt === MEMORY && !quoteShot) { quoteShot = await shot(page, 'game-quote-verbatim'); }
      await fr.locator('[data-testid=dialog]').first().click({ timeout: 1500 }).catch(async () => { await actionKey(); });
      await sleep(320);
    }
    await settle();
    const done3 = (await P('p.snapshot()')).done.includes('s03');
    const verbatim = pages.some((t) => t === MEMORY);
    // 断言按 manifest 来：manifest 说原话在 s03，游戏里读到的对白页必须与那一句逐字相同
    const manifestQuoteTexts = quoteLines.map((l) => l.text.replace(/\{(recipient|sender)\}/g, (m) => (m === '{recipient}' ? NAMES[0] : NAMES[1])));
    const matchesManifest = manifestQuoteTexts.length === 0 ? verbatim : manifestQuoteTexts.some((t) => pages.includes(t));
    record('R10', '游戏里逐字出现作者原话（s03 卡片）：与 manifest 写死的那一句比对', verbatim && done3 && matchesManifest ? 'pass' : 'fail',
      `对白页 ${pages.length} 条；其中一页与作者原话${verbatim ? '一字不差' : '不一致'}；`
      + `与 manifest 写死的原话句${matchesManifest ? '逐字相同' : '不一致'}（manifest 原话句 ${manifestQuoteTexts.length} 条）；s03 已完成=${done3}`, quoteShot ? [quoteShot] : []);
    result.gameDialogPages = pages;

    // ---- s04 读结尾信（游戏内）
    try {
      await walkToInteractable('final_letter');
      await actionKey();
      await sleep(600);
      await settle();
      const ended = await waitP("p.modal() === 'ending'", 15000);
      await sleep(2600);
      const letterText = (await fr.locator('[data-testid=end-letter]').textContent().catch(() => '')).trim();
      const f10 = await shot(page, 'game-ending-letter');
      record('R11', '游戏内读到结尾信（s04）', ended ? 'pass' : 'fail', `结尾信：${JSON.stringify(letterText).slice(0, 160)}`, [f10]);
      result.inGameLetter = letterText;
      result.inGameLetterContainsAuthorEnding = ENDING ? letterText.includes(ENDING) : null;
    } catch (e) {
      record('R11', '游戏内读到结尾信（s04）', 'blocked', String(e.message || e).slice(0, 200));
    }

    // ---- 关闭浮层后焦点要还给打开它的那个按钮
    await page.locator('.player [data-close]').first().click();
    await sleep(700);
    const restored = await page.evaluate(() => {
      const start = document.querySelector('[data-testid=gift-start]');
      return { playerGone: !document.querySelector('.player'), focusBackOnStart: !!start && document.activeElement === start, activeTag: document.activeElement?.tagName?.toLowerCase() ?? null };
    });
    record('R12', '关闭播放器后焦点回到「走进这段回忆」按钮',
      restored.playerGone && restored.focusBackOnStart ? 'pass' : 'fail',
      `浮层${restored.playerGone ? '已移除' : '仍在'}；焦点${restored.focusBackOnStart ? '回到「走进这段回忆」' : '落在 <' + restored.activeTag + '> 上'}`, []);
    result.focusRestore = restored;
  }
} catch (e) {
  note(`ERROR ${e.stack || e}`);
  record('R-ERR', `收礼人 ${MODE} 会话中断`, 'blocked', String(e.message || e).slice(0, 300));
  try { await shot(page, 'failure'); } catch { /* */ }
}
finish(`recipient${MODE}-result.json`, result);
await ctx.close();
const bad = result.steps.filter((s) => s.status !== 'pass');
console.log(`\nrecipient ${MODE} steps: ${result.steps.map((s) => `${s.id}=${s.status}`).join(' ')}`);
console.log(`errors: ${errors.length}`);
process.exit(bad.length ? 1 : 0);
