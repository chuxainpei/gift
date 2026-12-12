#!/usr/bin/env node
// Website acceptance through the REAL UI (Chromium, real clicks/taps/typing, no state injection) — R04 author flow:
//   写一句 → 确认动作 → 看成品 → 留一句话 → 准备送出
//  A  desktop 1440×900 · two names + one sentence (+ optional question answered in the folded panel) → reload keeps the draft
//     → plan (cookie, recipient→sender, library) → review (same plan hash) → generate → author-private play in the site player
//     → refresh mid-play → 继续 restores progress → finish → letter → v2 → unauthorized access blocked
//     → bind account (dev OTP) → passcode share → recipient (390×844, WeChat UA): wrong passcode refused → plays to the keepsake
//     → author stops sharing → old recipient session blocked, neutral cover
//  B  mobile 390×844 · starts from "放入已有文字": paste + paragraph assignment (ending letter) + HEIC refusal + JPEG photo
//     + one sentence → plan → generate → play to the end; compiled story keeps the sentence and the ending paragraph verbatim
//   node tests/e2e/web-flow.mjs [--base http://127.0.0.1:8790/gift] [--out evidence/r04/web-flow] [--only A|B]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { chromium } from '../../engine/pixel-letter-studio/node_modules/playwright-core/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const WP = path.resolve(HERE, '../..');
const argv = process.argv.slice(2); const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const BASE = opt('--base', 'http://127.0.0.1:8790/gift'); const OUT = path.resolve(opt('--out', path.join(WP, 'evidence/r04/web-flow'))); const ONLY = opt('--only', '');
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now(); const log = []; const checks = []; const errors = [];
const note = (m) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${m}`; log.push(l); console.log(l); };
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 300) }); note(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + String(detail).slice(0, 160) : ''}`); return ok; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const WECHAT_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.47(0x18002f2c) NetType/WIFI Language/zh_CN';
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function newPage(opts, label) {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage(); page.__touch = !!opts.hasTouch;
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[134]|409|422|429/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
  return { ctx, page };
}
let shotN = 0;
async function shot(page, name, full = false) { const f = `${String(++shotN).padStart(2, '0')}-${name}.png`; await page.screenshot({ path: path.join(OUT, f), fullPage: full }); note(`screenshot ${f}`); return f; }
const press = (page, loc) => (page.__touch ? loc.tap() : loc.click());
const pressSel = (page, sel) => press(page, page.locator(sel).first());
const frame = (page) => page.frameLocator('.player iframe');
const probe = (page, expr) => page.evaluate((e) => { try { const P = document.querySelector('.player iframe').contentWindow.__PIXELLETTER__; return P ? new Function('P', `return ${e}`)(P) : null; } catch { return null; } }, expr);
async function waitProbe(page, expr, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { if (await probe(page, expr)) return true; await sleep(200); } return false; }
async function advanceDialogs(page) { await waitProbe(page, "P.modal() === 'dialog'", 8000); let k = 0; while ((await probe(page, 'P.modal()')) === 'dialog' && k++ < 40) { try { await press(page, frame(page).locator('[data-testid=dialog]')); } catch { /* closed meanwhile */ } await sleep(280); } await sleep(600); }
async function waitJob(page) {
  await page.waitForSelector('[data-testid=job-state]', { timeout: 20000 });
  await page.waitForFunction(() => ['READY', 'FAILED', 'NEEDS_INPUT'].includes(document.querySelector('[data-testid=job-state]')?.dataset.state), null, { timeout: 120000 });
  return page.getAttribute('[data-testid=job-state]', 'data-state');
}
async function apiGet(ctx, p) { const r = await ctx.request.get(`${BASE}/api/v1${p}`); let j = null; try { j = await r.json(); } catch { /* */ } return { status: r.status(), body: j }; }
async function closePlayer(page) { await page.locator('.player [data-close], .player .player-close, .player button').first().click().catch(() => {}); await sleep(400); }
/** finish a give story from "first action done" (or from the start when fromStart) to the keepsake */
async function finishGive(page, label) {
  const f = frame(page);
  await press(page, f.locator('[data-testid=gh-action]')); await advanceDialogs(page);
  await waitProbe(page, "P.modal() === 'ending'", 8000); await sleep(800);
  check(`${label}: letter shown and not auto-advanced`, await f.locator('[data-testid=end-letter]').isVisible()); await shot(page, `${label}-letter`);
  const letterText = await f.locator('[data-testid=end-letter]').innerText();
  await press(page, f.locator('[data-testid=end-next]')); await sleep(700);
  check(`${label}: keepsake card carries the original quote`, (await f.locator('[data-testid=keep-quote]').innerText()).includes('饼干')); await shot(page, `${label}-keepsake`);
  const s = await probe(page, 'P.snapshot()'); check(`${label}: finished state stored`, s?.ended === true);
  return letterText;
}
/** open the cover and do the first (give) action; returns positions */
async function firstGive(page, label) {
  await waitProbe(page, "P.modal() === 'title'", 25000);
  const f = frame(page);
  check(`${label}: envelope cover, no keyboard hint`, (await f.locator('[data-testid=gift-cover]').count()) === 1 && !(await f.locator('body').innerText()).includes('按 E'));
  await press(page, f.locator('[data-testid=btn-open]')); await waitProbe(page, 'P.action() !== null', 10000); await sleep(900);
  const before = await probe(page, 'P.action()'); await shot(page, `${label}-scene`);
  await press(page, f.locator('[data-testid=gh-action]')); await sleep(800);
  const mid = await probe(page, 'P.action()');
  await waitProbe(page, "P.modal() === 'dialog'", 8000);
  const after = await probe(page, 'P.action()');
  check(`${label}: the cookie travels to the other person (start → middle → end)`, before?.item && before.item.x < mid.item.x && mid.item.x < after.item.x && Math.abs(after.item.x - after.mate.x) < 24, `${before?.item?.x} → ${mid?.item?.x} → ${after?.item?.x} (mate ${after?.mate?.x})`);
  check(`${label}: quote shown after the action`, (await f.locator('[data-testid=dialog-text]').innerText()).length > 0);
  await advanceDialogs(page);
  const snap = await probe(page, 'P.snapshot()'); check(`${label}: first step saved`, snap?.done?.includes('s1'), JSON.stringify(snap?.done));
}
async function waitPlayer(page) { await page.waitForSelector('.player iframe', { timeout: 20000 }); }
const results = { base: BASE, browser: browser.version(), startedAt: new Date().toISOString(), gifts: {} };

// ====================================================================== A (desktop author, give)
if (!ONLY || ONLY === 'A') {
  const { ctx, page } = await newPage({ viewport: { width: 1440, height: 900 } }, 'A');
  await page.goto(`${BASE}/`); await page.waitForSelector('[data-testid=cta-create]'); await sleep(1200);
  check('A: desktop home has the make CTA and no horizontal overflow', await page.isVisible('[data-testid=cta-create]') && !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  await shot(page, 'A-home-1440', true);
  await page.click('[data-testid=cta-create]'); await page.waitForSelector('[data-testid=new-start]');
  check('A: /create has one primary start; other entries are folded', !(await page.locator('details.r4-more').evaluate((e) => e.open)));
  await shot(page, 'A-create');
  await page.click('[data-testid=new-start]'); await page.waitForSelector('[data-testid=detail]');
  const draftId = page.url().match(/create\/([^/]+)\//)[1];
  check('A: step 1 = 写一句 (stepper shows the 3 making steps)', (await page.textContent('.steps')).includes('写一句') && (await page.textContent('.steps')).includes('确认动作') && (await page.textContent('.steps')).includes('看成品'));
  await page.fill('[data-testid=name-recipient]', '小满'); await page.fill('[data-testid=name-sender]', '阿禾');
  await page.fill('[data-testid=detail]', '图书馆快闭馆时，你把最后一块饼干留给了我。'); await page.fill('[data-testid=place]', '图书馆'); await page.fill('[data-testid=object]', '饼干');
  // without the "really happened" box the flow refuses to move on
  await page.click('[data-testid=next-plan]'); await sleep(300);
  check('A: cannot continue before confirming the event really happened', (await page.textContent('#detail-err')).includes('真的发生过') && page.url().includes('/capture'));
  await page.check('[data-testid=confirm-real]');
  check('A: optional photos / text / questions folded by default', !(await page.locator('#more').evaluate((e) => e.open)));
  // optional question inside the folded panel, then switch tabs on the same draft (C04)
  await page.click('#more summary'); await page.click('[data-testid=tab-questions]'); await page.waitForSelector('[data-opt="q01.birthday"]');
  await page.click('[data-opt="q01.birthday"]');
  await page.click('[data-testid=tab-photo]'); await page.waitForSelector('[data-testid=photo-input]');
  await page.click('[data-testid=tab-text]'); await page.waitForSelector('[data-testid=source-text]');
  await page.waitForFunction(() => document.querySelector('#save-state')?.textContent.includes('已保存'), null, { timeout: 15000 });
  await shot(page, 'A-step1-write', true);
  await page.reload(); await page.waitForSelector('[data-testid=name-recipient]'); await sleep(500);
  check('A: after reload the same draft keeps names, sentence and confirmation (C04)', (await page.inputValue('[data-testid=name-recipient]')) === '小满' && (await page.inputValue('[data-testid=detail]')).includes('最后一块饼干') && (await page.isChecked('[data-testid=confirm-real]')) && page.url().includes(draftId));
  check('A: preview shows only user content', (await page.textContent('#preview')).includes('图书馆快闭馆时'));
  // step 2
  await page.click('[data-testid=next-plan]'); await page.waitForSelector('[data-testid=plan-summary]', { timeout: 15000 }); await sleep(800);
  const summary = await page.textContent('[data-testid=plan-summary]');
  check('A step 2: suggested action = give the cookie, 小满 → 阿禾, library', /饼干/.test(summary) && /小满把/.test(summary) && /图书馆/.test(summary), summary);
  check('A step 2: original sentence shown unchanged', (await page.textContent('[data-testid=plan-quote]')).includes('图书馆快闭馆时，你把最后一块饼干留给了我。'));
  const planHash = summary.match(/#([a-f0-9]{8})/)?.[1];
  await shot(page, 'A-step2-plan', true);
  await page.click('[data-testid=plan-confirm]'); await page.waitForSelector('[data-testid=review-plan]', { timeout: 15000 });
  check('A step 3: review shows the same plan hash', (await page.textContent('[data-testid=review-plan]')).includes(planHash), planHash);
  await page.check('[data-testid=ack]'); await shot(page, 'A-step3-review', true);
  await page.click('[data-testid=generate]'); const st = await waitJob(page); check('A: generation READY through the real pipeline', st === 'READY', st);
  await page.click('[data-testid=job-open]'); await page.waitForSelector('[data-testid=work-state]');
  const giftId = page.url().match(/works\/([^/?#]+)/)[1];
  check('A: work page says private by default', (await page.textContent('[data-testid=work-state]')).includes('仅你可见'));
  check('A: version 1 carries the confirmed plan hash', (await page.textContent('[data-testid=version-plan]')).includes(planHash));
  await shot(page, 'A-work-v1');
  results.gifts.A = { draftId, giftId, planHash };
  // 看成品: author play in the site player, refresh in the middle, continue
  await page.click('[data-testid=play-own]'); await waitPlayer(page);
  await firstGive(page, 'A-author');
  await page.reload(); await page.waitForSelector('[data-testid=play-own]'); await page.click('[data-testid=play-own]'); await waitPlayer(page);
  await waitProbe(page, "P.modal() === 'title'", 25000);
  const resumeLabel = await frame(page).locator('[data-testid=btn-open]').innerText();
  check('A: after a page refresh the cover offers 继续', resumeLabel.includes('继续'), resumeLabel);
  await press(page, frame(page).locator('[data-testid=btn-open]')); await waitProbe(page, 'P.action() !== null', 10000); await sleep(800);
  const snapR = await probe(page, 'P.snapshot()');
  check('A: 继续 restores progress (step 1 still done)', snapR?.done?.includes('s1'), JSON.stringify(snapR?.done));
  await finishGive(page, 'A-author');
  await closePlayer(page);
  // 留一句话 → v2
  await page.goto(`${BASE}/works/${giftId}`); await page.waitForSelector('[data-testid=letter-input]');
  await page.fill('[data-testid=letter-input]', '那块饼干的甜，我一直记得。谢谢你，{小满}，这是只有我们懂的花括号。');
  await page.click('[data-testid=letter-update]'); check('A step 4: letter update READY', (await waitJob(page)) === 'READY');
  await page.goto(`${BASE}/works/${giftId}`); await page.waitForSelector('[data-testid=version-plan]');
  const vp2 = await page.textContent('[data-testid=version-plan]');
  check('A step 4: version 2 current, new plan hash', /第 2 版/.test(vp2) && !vp2.includes(planHash), vp2);
  const man = await apiGet(ctx, `/gifts/${giftId}/manifest`);
  check('A step 4: letter stored verbatim with braces escaped as {lb}/{rb} (C07)', JSON.stringify(man.body?.data?.story?.ending ?? {}).includes('{lb}小满{rb}'));
  // unauthorized access (no cookies, another author)
  const url = `${BASE.replace(/\/$/, '')}/g/${giftId}/play/`;
  const { ctx: anon } = await newPage({}, 'anon');
  for (const p of ['data/story.json', 'data/world.json']) { const x = await anon.request.get(url + p, { maxRedirects: 0 }); check(`unauthorized: ${p} → ${x.status()}`, x.status() === 404); }
  const idx = await anon.request.get(url, { maxRedirects: 0 }); check('unauthorized: play page redirects to neutral cover', idx.status() === 302, idx.status());
  let m = await apiGet(anon, `/gifts/${giftId}/manifest`); check('unauthorized: manifest → 404', m.status === 404, m.status);
  m = await apiGet(anon, `/gifts/${giftId}/download`); check('unauthorized: download → 401/404', [401, 404].includes(m.status), m.status);
  m = await apiGet(anon, `/gifts/${giftId}/cover`); check('cover before sharing is neutral (not_open, no names)', m.body?.data?.state === 'not_open' && !JSON.stringify(m.body).includes('小满'));
  const other = await newPage({}, 'other'); await other.page.goto(`${BASE}/create`); await other.page.waitForSelector('[data-testid=new-start]');
  m = await apiGet(other.ctx, `/gifts/${giftId}`); check('another author session cannot read gift A (404)', m.status === 404, m.status);
  m = await apiGet(other.ctx, `/drafts/${draftId}`); check('another author session cannot read draft A (404)', m.status === 404, m.status);
  // 准备送出: bind (dev OTP) + passcode share
  await page.click('[data-testid=open-share]'); await page.waitForSelector('[data-testid=bind-email]');
  await shot(page, 'A-step5-needs-account');
  await page.fill('[data-testid=bind-email]', 'author-a@example.test'); await page.click('[data-testid=bind-send]');
  await page.waitForSelector('[data-testid=dev-code]');
  check('dev-mode mailer clearly labelled', (await page.textContent('[data-testid=dev-code]')).includes('开发模式'));
  const code = (await page.textContent('[data-testid=dev-code] b')).trim();
  await page.fill('[data-testid=bind-code]', code); await page.click('[data-testid=bind-verify]');
  await page.waitForSelector('[data-testid=share-password]'); await page.fill('[data-testid=share-password]', '饼干2026');
  await page.click('[data-testid=share-enable]'); await page.waitForSelector('[data-v=ok]'); await page.locator('[data-v=ok]').first().click();
  await page.waitForSelector('[data-testid=share-link]');
  const shareLink = (await page.textContent('[data-testid=share-link]')).trim();
  check('A step 5: share link contains no passcode', !shareLink.includes('饼干2026') && shareLink.includes(`/g/${giftId}`), shareLink);
  check('A step 5: gift message offered', await page.isVisible('[data-testid=gift-message]'));
  await shot(page, 'A-step5-shared', true);
  // recipient (WeChat UA, phone)
  const rc = await newPage({ ...MOBILE, userAgent: WECHAT_UA }, 'recipient');
  await rc.page.goto(`${BASE}/g/${giftId}`); await rc.page.waitForSelector('[data-testid=unlock-password]');
  const body = await rc.page.textContent('body');
  check('recipient cover shows no names / quote before unlock', !body.includes('小满') && !body.includes('阿禾') && !body.includes('饼干'));
  await shot(rc.page, 'R-cover-390');
  await rc.page.fill('[data-testid=unlock-password]', 'wrong'); await rc.page.tap('[data-testid=unlock-submit]');
  await rc.page.waitForSelector('[data-testid=unlock-error]'); check('wrong passcode rejected with a neutral message', (await rc.page.textContent('[data-testid=unlock-error]')).includes('口令不对'));
  await rc.page.fill('[data-testid=unlock-password]', '饼干2026'); await rc.page.tap('[data-testid=unlock-submit]');
  // 解锁后收礼人停在封面上（不再自动弹出播放器），必须自己点「走进这段回忆」才会进游戏
  await rc.page.waitForSelector('[data-testid=gift-start]', { timeout: 20000 });
  check('recipient: no auto-opened player overlay after unlock', (await rc.page.locator('.player iframe').count()) === 0);
  await rc.page.tap('[data-testid=gift-start]'); await waitPlayer(rc.page);
  await firstGive(rc.page, 'R'); const rLetter = await finishGive(rc.page, 'R');
  check('recipient sees the author letter verbatim, literal {小满} braces shown (C07)', rLetter.includes('谢谢你，{小满}，这是只有我们懂的花括号'), rLetter.slice(0, 80));
  m = await apiGet(rc.ctx, `/gifts/${giftId}/manifest`); check('recipient session can read the current manifest', m.status === 200, m.status);
  m = await apiGet(rc.ctx, `/gifts/${giftId}`); check('recipient session cannot read author management (401/404)', [401, 404].includes(m.status), m.status);
  // stop sharing
  await page.click('[data-testid=share-stop]'); await page.waitForSelector('[data-testid=share-enable]');
  const after = await rc.ctx.request.get(url + 'data/story.json', { maxRedirects: 0 });
  check('after the author stops sharing, the old recipient session gets 404', after.status() === 404, after.status());
  await rc.page.goto(`${BASE}/g/${giftId}`); await rc.page.waitForSelector('[data-testid=cover-state]');
  check('old link shows a neutral "not open" page', (await rc.page.textContent('[data-testid=cover-state]')).includes('还没有开放'));
  await shot(rc.page, 'R-after-stop');
  results.gifts.A.shareLink = shareLink;
  for (const c of [ctx, anon, other.ctx, rc.ctx]) await c.close();
}

// ====================================================================== B (phone author, text + photo entry)
if (!ONLY || ONLY === 'B') {
  const { ctx, page } = await newPage({ ...MOBILE }, 'B');
  await page.goto(`${BASE}/`); await page.waitForSelector('[data-testid=cta-create-m]'); await shot(page, 'B-home-390');
  await page.tap('[data-testid=cta-create-m]'); await page.waitForSelector('[data-testid=new-start]');
  await page.tap('details.r4-more summary'); await page.tap('[data-testid=new-text]'); await page.waitForSelector('[data-testid=source-text]', { timeout: 15000 });
  const draftId = page.url().match(/create\/([^/]+)\//)[1];
  await page.fill('[data-testid=name-recipient]', '小夏'); await page.fill('[data-testid=name-sender]', '林一');
  await page.fill('[data-testid=detail]', '那天晚自习下课，你把外套借给了我。'); await page.fill('[data-testid=place]', '操场'); await page.fill('[data-testid=object]', '外套');
  await page.check('[data-testid=confirm-real]');
  await page.fill('[data-testid=source-text]', '2023年10月 那天晚自习下课，我们沿着操场慢慢走了三圈。\n\n后来每次路过操场，我都会想起那件有点大的灰色外套。\n\n小夏：谢谢你在我最累的那个学期，一直陪我走回宿舍。');
  await page.tap('[data-testid=split]'); await page.waitForSelector('[data-testid=para-use-2]');
  await page.selectOption('[data-testid=para-use-2]', 'ending'); await sleep(800);
  check('B: unassigned paragraphs stay visible', (await page.textContent('#paras')).includes('灰色外套'));
  await shot(page, 'B-text-assigned', true);
  await page.tap('[data-testid=tab-photo]'); await page.waitForSelector('[data-testid=photo-input]');
  await page.setInputFiles('[data-testid=photo-input]', path.join(WP, 'tests/fixtures/fake.heic'));
  await page.waitForSelector('#up-err .notice'); check('B: HEIC refused up-front with a clear message (C06)', (await page.textContent('#up-err')).includes('HEIC'));
  await page.setInputFiles('[data-testid=photo-input]', path.join(WP, 'tests/fixtures/photo-park.jpg'));
  await page.waitForSelector('[data-crop] img', { timeout: 30000 });
  await page.fill('[data-caption]', '操场边那张长椅'); await page.selectOption('[data-use]', { index: 1 }); await sleep(900);
  await page.waitForFunction(() => document.querySelector('#save-state')?.textContent.includes('已保存'), null, { timeout: 15000 });
  await shot(page, 'B-photo-ready', true);
  await page.locator('.bottom-cta [data-next]').tap(); await page.waitForSelector('[data-testid=plan-summary]', { timeout: 15000 }); await sleep(800);
  const sum = await page.textContent('[data-testid=plan-summary]');
  check('B step 2: a concrete plan with nothing pending', sum.length > 10 && !sum.includes('还差'), sum);
  await shot(page, 'B-plan', true);
  await page.locator('.bottom-cta [data-confirm]').tap(); await page.waitForSelector('[data-testid=review-plan]', { timeout: 15000 });
  await page.check('[data-testid=ack]'); await page.tap('[data-testid=generate]');
  check('B: generation READY', (await waitJob(page)) === 'READY');
  await page.tap('[data-testid=job-open]'); await page.waitForSelector('[data-testid=play-own]');
  const giftId = page.url().match(/works\/([^/?#]+)/)[1];
  await page.tap('[data-testid=play-own]'); await waitPlayer(page); await waitProbe(page, "P.modal() === 'title'", 25000);
  const f = frame(page);
  await f.locator('[data-testid=btn-open]').tap(); await waitProbe(page, 'P.action() !== null', 10000); await sleep(800);
  await shot(page, 'B-scene');
  // drive whatever the plan chose to the ending, using only the on-screen controls
  for (let i = 0; i < 12 && (await probe(page, 'P.modal()')) !== 'ending'; i++) {
    if ((await probe(page, 'P.modal()')) === 'dialog') { await advanceDialogs(page); continue; }
    if (await f.locator('[data-testid=gh-auto]').isVisible().catch(() => false)) await f.locator('[data-testid=gh-auto]').tap();
    else if (await f.locator('[data-testid=gh-action]').isVisible().catch(() => false)) await f.locator('[data-testid=gh-action]').tap();
    await waitProbe(page, "P.modal() === 'dialog' || P.modal() === 'ending'", 25000);
  }
  check('B: played to the ending with on-screen controls only', (await probe(page, 'P.modal()')) === 'ending');
  await sleep(600); await shot(page, 'B-ending');
  const man = await apiGet(ctx, `/gifts/${giftId}/manifest`); const story = JSON.stringify(man.body?.data?.story ?? {});
  check('B: compiled story keeps the sentence verbatim', story.includes('那天晚自习下课，你把外套借给了我。'));
  check('B: ending paragraph assigned from pasted text is the letter, verbatim', story.includes('谢谢你在我最累的那个学期，一直陪我走回宿舍。'));
  results.gifts.B = { draftId, giftId, photoInStory: story.includes('"theme":"photo"') };
  note(`B: user photo used in compiled story: ${results.gifts.B.photoInStory} (gift-mode free piece; informational)`);
  await ctx.close();
}

results.finishedAt = new Date().toISOString(); results.seconds = Math.round((Date.now() - t0) / 1000);
check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
results.checks = checks; results.pageErrors = errors; results.log = log;
results.ok = checks.every((c) => c.ok);
results.passed = checks.filter((c) => c.ok).length; results.total = checks.length;
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(results, null, 2));
note(`${results.ok ? 'ALL PASSED' : 'FAILED'} — ${results.passed}/${results.total} checks, page errors ${errors.length}`);
await browser.close();
process.exit(results.ok ? 0 : 1);
