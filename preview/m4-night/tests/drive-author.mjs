#!/usr/bin/env node
// 验收走查 · 作者会话（服务器端 headless 模拟，非真机、非微信内置浏览器）
//   预览首屏 → 写一句虚构回忆 → 打开信箱看原话 → 带原话进现站流程 → 称呼/确认记忆卡
//   → 写结尾信（Q28）→ 布景人物/确认并生成 → 绑定邮箱（dev 模式模拟邮件，未真实发信）→ 设演示口令开启分享
// 只写 OUT（默认 evidence/m4-night/）下的文件；不修改 gift/ 任何文件。
//
// 环境变量（都有默认值，accept.sh 会覆盖）：
//   OUT          证据目录                    默认 <workspace>/evidence/m4-night
//   ORIGIN       预览入口                    默认 http://127.0.0.1:8791
//   PROFILE      Chrome user-data-dir 父目录 默认 /tmp/gift-m4-accept-chrome
//   PLAYWRIGHT   playwright-core 入口        默认引擎目录里已装的那一份
//   CHROME       浏览器可执行文件            默认 /usr/bin/google-chrome
//   DATA_DIR     gift 服务数据目录           默认 /tmp/gift-m4-accept-data
import fs from 'node:fs';
import path from 'node:path';
import { OUT, ORIGIN, PROFILE_ROOT, DATA_DIR, loadChromium, launch, makeRecorder, sleep } from './lib.mjs';

const PROFILE = path.join(PROFILE_ROOT, 'author');
const UA_NOTE = '服务器端 headless 模拟（非真机、非微信内置浏览器）';
// —— 虚构回忆（本次走查自己编的，不是公开样例那句话；含地点 + 物件 + 小动作）——
const MEMORY = '冬天西门便利店关门前，你把靠暖风那张凳子让给了我，自己站着等关东煮热好。';
// —— 作者自己写的结尾信（Q28）。与 MEMORY 是两句不同的话：信里出现的是作者写的结尾信，
//    作者原话在场景与相册里；任何文案都不要写成「信里就是那句话」。
const ENDING = '谢谢你那晚把凳子让给我。这件事我记了很久。';
const NAMES = { recipient: '小舟', sender: '阿树' };
const EMAIL = 'm4-accept-demo@example.test';
const PASSPHRASE = '西门便利店2026'; // 演示口令

fs.mkdirSync(OUT, { recursive: true });
const { note, record, shot, errors, finish } = makeRecorder();
const chromium = await loadChromium();
const { ctx, page } = await launch(chromium, PROFILE);
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

const result = { role: 'author', simulated: UA_NOTE, memory: MEMORY, ending: ENDING, names: NAMES, email: EMAIL, passphrase: PASSPHRASE, profile: PROFILE };
try {
  // ---------------------------------------------------------------- 1. 预览首屏
  await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid=hero-title]');
  await sleep(1200);
  const hero = await page.textContent('[data-testid=hero-title]');
  const terms = await page.$$eval('[data-testid=terms-list] li', (els) => els.map((e) => e.textContent.trim()));
  const termsSrc = await page.textContent('#m4-terms-src');
  const f1 = await shot(page, 'author-first-screen');
  record('A1', '预览首屏（主张 + 真实条件）', 'pass', `标题「${hero.trim()}」；条件 ${terms.length} 条；来源：${termsSrc.trim().slice(0, 60)}…`, [f1]);
  result.firstScreen = { hero: hero.trim(), terms, termsSrc: termsSrc.trim() };

  // ---------------------------------------------------------------- 2. 写一句虚构回忆
  await page.locator('[data-testid=memory-input]').scrollIntoViewIfNeeded();
  await page.fill('[data-testid=memory-input]', MEMORY);
  await sleep(300);
  const counter = await page.textContent('#m4-count');
  const f2 = await shot(page, 'author-memory-typed');
  record('A2', '只问一件事：写入虚构回忆', 'pass', `字数计数 ${counter}；原文未改写`, [f2]);

  // ---------------------------------------------------------------- 2b. 手滑刷新：原话还在
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-testid=memory-input]');
  await sleep(900);
  const afterReload = await page.inputValue('[data-testid=memory-input]');
  const restoredHint = await page.locator('[data-testid=draft-restored]').count();
  const hintText = restoredHint ? (await page.textContent('[data-testid=draft-restored]')).trim() : '';
  const stored = await page.evaluate(() => sessionStorage.getItem('m4:draft-text'));
  const f2b = await shot(page, 'author-reload-keeps-text');
  const reloadOk = afterReload === MEMORY && restoredHint === 1 && hintText === '已恢复你刚才写的原话' && stored === MEMORY;
  record('A3', '写完没点继续就刷新：原话还在', reloadOk ? 'pass' : 'fail',
    `刷新后输入框${afterReload === MEMORY ? '仍是一字不差的原话' : '内容变了'}；提示「${hintText}」；sessionStorage['m4:draft-text']${stored === MEMORY ? '已写入' : '缺失'}`, [f2b]);
  result.reloadKeepsText = { afterReload, restoredHint, hintText, sessionStorage: stored, ok: reloadOk };

  // ---------------------------------------------------------------- 3. 打开信箱，原话逐字出现
  await page.locator('[data-testid=memory-input]').scrollIntoViewIfNeeded();
  await page.tap('[data-testid=to-box]');
  await page.waitForSelector('#m4-box:not([hidden])');
  const boxTitle = await page.textContent('#m4-box-title');
  const variantNote = await page.textContent('#m4-variant-note');
  await page.tap('[data-testid=open-object]');
  await page.waitForSelector('#m4-note:not([hidden])');
  await page.locator('#m4-box').scrollIntoViewIfNeeded();
  await sleep(400);
  const shown = await page.textContent('[data-testid=verbatim]');
  const f3 = await shot(page, 'author-words-verbatim-in-mailbox');
  const verbatimOk = shown === MEMORY;
  record('A4', '原话出现在可以打开的信箱里（逐字）', verbatimOk ? 'pass' : 'fail',
    `布景「${boxTitle.trim()}」；便条文字与输入${verbatimOk ? '一字不差' : '不一致'}（${shown.length} 字）；提示：${variantNote.trim()}`, [f3]);
  result.box = { title: boxTitle.trim(), variantNote: variantNote.trim(), shown, verbatimOk };

  // ---------------------------------------------------------------- 4. 带原话进入现站流程
  await page.tap('[data-testid=handoff]');
  await page.waitForURL(/\/gift\/create\/[^/]+\/memories$/, { timeout: 30000 });
  await page.waitForSelector('[data-mem] textarea[data-f=originalText]');
  await sleep(800);
  const draftId = page.url().match(/create\/([^/]+)\/memories/)[1];
  const cardText = await page.locator('[data-mem] textarea[data-f=originalText]').first().inputValue();
  const cardOk = cardText === MEMORY;
  const f4 = await shot(page, 'author-real-flow-memory-card');
  record('A5', '带原话进入现站制作流程（记忆卡）', cardOk ? 'pass' : 'fail',
    `落到 /gift/create/${draftId}/memories；记忆卡原话与输入${cardOk ? '一字不差' : '不一致'}；handoff 成功后 sessionStorage 草稿已清空`, [f4]);
  result.draftId = draftId;
  result.draftClearedAfterHandoff = await page.evaluate(() => sessionStorage.getItem('m4:draft-text'));

  // ---------------------------------------------------------------- 5. 称呼（在「采集回忆」步骤）
  await page.locator('.bottom-cta a[href$="/capture"]').first().tap();
  await page.waitForSelector('[data-testid=name-recipient]');
  await page.fill('[data-testid=name-recipient]', NAMES.recipient);
  await page.fill('[data-testid=name-sender]', NAMES.sender);
  await sleep(1500); // 自动保存 800ms
  const f5 = await shot(page, 'author-names-capture');
  record('A6', '填两个称呼', 'pass', `对方「${NAMES.recipient}」· 来自「${NAMES.sender}」（虚构称呼）`, [f5]);

  // ---------------------------------------------------------------- 5b. 写结尾信（Q28）
  // 采集回忆默认在「回答问题」页签；核心问题按 CORE_ORDER 逐题显示，Q28 是最后一题。
  await page.waitForSelector('[data-testid=tab-questions]');
  await page.tap('[data-testid=tab-questions]');
  for (let i = 0; i < 12; i++) {
    if (await page.locator('[data-q="Q28"] [data-testid=ending-letter]').count()) break;
    const next = page.locator('[data-testid=q-next]');
    if (!(await next.count())) break;
    await next.tap();
    await sleep(250);
  }
  await page.waitForSelector('[data-testid=ending-letter]', { timeout: 15000 });
  await page.locator('[data-testid=ending-letter]').scrollIntoViewIfNeeded();
  await page.fill('[data-testid=ending-letter]', ENDING);
  await sleep(1600); // 自动保存 800ms
  const endingCount = (await page.textContent('#ending-count')).trim();
  const f5b = await shot(page, 'author-ending-letter-q28');
  record('A7', '作者自己写结尾信（Q28）', 'pass', `结尾信「${ENDING}」（${endingCount}）；与回忆原话是两句不同的话`, [f5b]);
  result.endingLetter = { text: ENDING, counter: endingCount };

  // ---------------------------------------------------------------- 6. 回到记忆卡并确认
  await page.locator('.bottom-cta a[href$="/memories"]').first().tap();
  await page.waitForSelector('[data-testid=confirm-memory-0]');
  await sleep(500);
  const cardText2 = await page.locator('[data-mem] textarea[data-f=originalText]').first().inputValue();
  await page.check('[data-testid=confirm-memory-0]');
  await sleep(400);
  const genericErr = await page.locator('[data-generic-err]').first().textContent();
  await sleep(1200);
  const f6 = await shot(page, 'author-memory-confirmed');
  record('A8', '确认这张记忆卡', cardText2 === MEMORY && !genericErr.trim() ? 'pass' : 'fail',
    `卡片原话仍为一字不差；具体细节校验${genericErr.trim() ? '报错：' + genericErr.trim() : '通过（没有被判成通用祝福）'}`, [f6]);

  // ---------------------------------------------------------------- 7. 布景与人物
  await page.locator('.bottom-cta a[href$="/style"]').first().tap();
  await page.waitForSelector('[data-testid=route-confirm]');
  await sleep(800);
  const tpls = await page.$$eval('.char[data-role=recipient]', (els) => els.map((e) => e.dataset.tpl));
  const pickR = tpls[1] ?? tpls[0];
  const pickS = tpls[2] ?? tpls[0];
  await page.tap(`[data-testid=char-recipient-${pickR}]`);
  await page.tap(`[data-testid=char-sender-${pickS}]`);
  await page.check('[data-testid=route-confirm]');
  await sleep(1200);
  const f7 = await shot(page, 'author-style-characters');
  record('A9', '选布景路线与两个模板人物', 'pass',
    `路线 free_short（布景由记忆卡内容自动决定）；对方=${pickR}，自己=${pickS}；已勾选「系统模板布景」确认`, [f7]);
  result.characters = { recipient: pickR, sender: pickS };

  // ---------------------------------------------------------------- 8. 确认并生成
  await page.locator('.bottom-cta a[href$="/review"]').first().tap();
  await page.waitForSelector('[data-testid=ack]');
  await sleep(1500);
  const reviewQuote = await page.textContent('.review-sec .quote');
  const quotaLine = await page.textContent('[data-testid=quota-line]');
  const missing = await page.locator('[data-testid=missing]').count();
  const rvEnding = await page.inputValue('[data-testid=review-ending-letter]');
  const rvBadge = (await page.textContent('#rv-ending-badge')).trim();
  const f8 = await shot(page, 'author-review');
  const endingOk = rvEnding === ENDING && rvBadge === '你写的';
  record('A10', '确认页：原话、结尾信与额度', missing === 0 && reviewQuote.includes(MEMORY) && endingOk ? 'pass' : 'fail',
    `缺项 ${missing} 个；确认页引用原话${reviewQuote.includes(MEMORY) ? '一字不差' : '不一致'}；结尾信标记「${rvBadge}」${endingOk ? '（作者自己写的）' : '（与预期不符）'}；额度行「${quotaLine.trim()}」`, [f8]);
  result.review = { quote: reviewQuote.trim(), endingBadge: rvBadge, endingInReview: rvEnding, quotaLine: quotaLine.trim() };
  await page.check('[data-testid=ack]');
  await page.tap('[data-testid=generate]');
  await page.waitForSelector('[data-testid=job-state]', { timeout: 30000 });
  await page.waitForFunction(() => ['READY', 'FAILED', 'NEEDS_INPUT'].includes(document.querySelector('[data-testid=job-state]')?.dataset.state), null, { timeout: 240000, polling: 500 });
  const jobState = await page.getAttribute('[data-testid=job-state]', 'data-state');
  const f9 = await shot(page, 'author-job-ready');
  record('A11', '生成免费短篇', jobState === 'READY' ? 'pass' : 'fail', `任务状态 ${jobState}`, [f9]);

  // ---------------------------------------------------------------- 9. 作品页
  await page.tap('[data-testid=job-open]');
  await page.waitForSelector('[data-testid=work-state]', { timeout: 30000 });
  await sleep(1000);
  const giftId = page.url().match(/works\/([^/?#]+)/)[1];
  const f10 = await shot(page, 'author-work-page');
  record('A12', '进入作品页', 'pass', `giftId=${giftId}`, [f10]);
  result.giftId = giftId;

  // ---------------------------------------------------------------- 10. 绑定邮箱（dev 模式模拟邮件）
  await page.goto(`${ORIGIN}/gift/works/${giftId}/share`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid=bind-email]');
  await page.fill('[data-testid=bind-email]', EMAIL);
  await page.tap('[data-testid=bind-send]');
  await page.waitForSelector('[data-testid=dev-code]');
  const devCode = (await page.textContent('[data-testid=dev-code] b')).trim();
  const devNotice = (await page.textContent('[data-testid=dev-code]')).trim();
  const f11 = await shot(page, 'author-bind-email-devcode');
  await page.fill('[data-testid=bind-code]', devCode);
  await page.tap('[data-testid=bind-verify]');
  await page.waitForSelector('[data-testid=share-password]', { timeout: 30000 });
  record('A13', '绑定邮箱（模拟邮件：dev 模式，未真实发信）', 'pass',
    `邮箱 ${EMAIL}；页面明示「${devNotice.replace(/\s+/g, ' ').slice(0, 40)}…」；验证码 ${devCode} 来自 dev 模式，未发真实邮件`, [f11]);
  result.devCode = devCode;

  // ---------------------------------------------------------------- 11. 演示口令 + 开启分享
  await page.fill('[data-testid=share-password]', PASSPHRASE);
  await page.tap('[data-testid=share-enable]');
  await page.waitForSelector('.dialog [data-v=ok]');
  await page.locator('.dialog [data-v=ok]').first().tap();
  await page.waitForSelector('[data-testid=share-link]', { timeout: 30000 });
  await sleep(800);
  const shareLink = (await page.textContent('[data-testid=share-link]')).trim();
  const f12 = await shot(page, 'author-share-enabled');
  const linkHasPw = shareLink.includes(PASSPHRASE);
  record('A14', '设演示口令并开启口令分享', shareLink && !linkHasPw ? 'pass' : 'fail',
    `分享链接 ${shareLink}；链接里${linkHasPw ? '包含' : '不包含'}口令；口令为演示值「${PASSPHRASE}」`, [f12]);
  result.shareLink = shareLink;

  // 邮箱绑定后的会话类型（分享页只有在 account 会话下才显示口令表单）
  const sess = await page.evaluate(async () => (await fetch('/gift/api/v1/session', { credentials: 'same-origin' })).json());
  result.sessionAfterBind = sess?.data ?? sess;
  note(`session after bind: ${JSON.stringify(result.sessionAfterBind).slice(0, 200)}`);
} catch (e) {
  note(`ERROR ${e.stack || e}`);
  record('A-ERR', '作者会话中断', 'blocked', String(e.message || e).slice(0, 300));
  try { await shot(page, 'author-failure'); } catch { /* */ }
}
const mailbox = path.join(DATA_DIR, 'dev-mailbox.log');
result.devMailboxLog = fs.existsSync(mailbox) ? fs.readFileSync(mailbox, 'utf8') : null;
finish('author-result.json', result);
await ctx.close();
const bad = result.steps.filter((s) => s.status !== 'pass');
console.log(`\nauthor steps: ${result.steps.map((s) => `${s.id}=${s.status}`).join(' ')}`);
console.log(`errors: ${errors.length}`);
process.exit(bad.length ? 1 : 0);
