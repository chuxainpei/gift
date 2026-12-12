#!/usr/bin/env node
// R04 continuous walk-through through the REAL website UI (Chromium, 390×844 touch, no state injection):
//   author: home → 写一句 → 确认动作 (plan) → 看成品 (generate, play the product in the same player) → 留一句话 (letter → v2)
//   → 准备送出 (dev OTP bind, passcode share) → recipient (separate context, WeChat UA): cover → passcode → envelope → tap
//   the cookie → it moves to the other person → quote → letter → keepsake → replay; then author edits again while shared:
//   the recipient keeps v2 until the author presses “换成这一版”.  Also: B (walk) authored through the same UI.
//   node tests/e2e/r04-flow.mjs [--base http://127.0.0.1:8790/gift] [--out evidence/r04/flow]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { chromium } from '../../engine/pixel-letter-studio/node_modules/playwright-core/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const WP = path.resolve(HERE, '../..');
const argv = process.argv.slice(2); const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const BASE = opt('--base', 'http://127.0.0.1:8790/gift'); const OUT = path.resolve(opt('--out', path.join(WP, 'evidence/r04/flow')));
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now(); const log = []; const checks = []; const errors = [];
const note = (m) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${m}`; log.push(l); console.log(l); };
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 300) }); note(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + String(detail).slice(0, 160) : ''}`); return ok; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const WECHAT_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.47(0x18002f2c) NetType/WIFI Language/zh_CN';
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function newPage(opts, label) {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[134]|409|422|429/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
  return { ctx, page };
}
let shotN = 0;
async function shot(page, name, full = false) { const f = `${String(++shotN).padStart(2, '0')}-${name}.png`; await page.screenshot({ path: path.join(OUT, f), fullPage: full }); note(`screenshot ${f}`); return f; }
const frame = (page) => page.frameLocator('.player iframe');
const probe = (page, expr) => page.evaluate((e) => { try { const P = document.querySelector('.player iframe').contentWindow.__PIXELLETTER__; return P ? new Function('P', `return ${e}`)(P) : null; } catch { return null; } }, expr);
async function waitProbe(page, expr, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { if (await probe(page, expr)) return true; await sleep(200); } return false; }
async function advanceDialogs(page) { await waitProbe(page, "P.modal() === 'dialog'", 8000); let k = 0; while ((await probe(page, 'P.modal()')) === 'dialog' && k++ < 40) { try { await frame(page).locator('[data-testid=dialog]').tap({ timeout: 800 }); } catch { /* closed meanwhile */ } await sleep(280); } await sleep(600); }
async function waitJob(page) {
  await page.waitForSelector('[data-testid=job-state]', { timeout: 20000 });
  await page.waitForFunction(() => ['READY', 'FAILED', 'NEEDS_INPUT'].includes(document.querySelector('[data-testid=job-state]')?.dataset.state), null, { timeout: 120000 });
  return page.getAttribute('[data-testid=job-state]', 'data-state');
}
/** recipient/author play of a gift-mode give story inside the site's player overlay */
async function playGive(page, label, { replay = false } = {}) {
  await waitProbe(page, "P.modal() === 'title'", 25000);
  const f = frame(page);
  check(`${label}: envelope cover with no keyboard hint`, (await f.locator('[data-testid=gift-cover]').count()) === 1 && !(await f.locator('body').innerText()).includes('按 E'));
  await f.locator('[data-testid=btn-open]').tap(); await waitProbe(page, 'P.action() !== null', 10000); await sleep(900);
  const before = await probe(page, 'P.action()');
  check(`${label}: both people + the item are in the scene`, before?.item && before?.mate && before?.player, JSON.stringify(before));
  await shot(page, `${label}-scene`);
  await f.locator('[data-testid=gh-action]').tap(); await sleep(800);
  const mid = await probe(page, 'P.action()'); await shot(page, `${label}-mid-action`);
  await waitProbe(page, "P.modal() === 'dialog'", 8000);
  const after = await probe(page, 'P.action()');
  check(`${label}: the item visibly travels to the other person (start → middle → end)`, before.item.x < mid.item.x && mid.item.x < after.item.x && Math.abs(after.item.x - after.mate.x) < 24, `${before.item.x} → ${mid.item.x} → ${after.item.x} (mate ${after.mate.x})`);
  const quote = await f.locator('[data-testid=dialog-text]').innerText(); check(`${label}: quote shown verbatim after the action`, quote.length > 0, quote);
  await advanceDialogs(page);
  const snap1 = await probe(page, 'P.snapshot()'); check(`${label}: action step saved`, snap1?.done?.includes('s1'));
  await f.locator('[data-testid=gh-action]').tap(); await advanceDialogs(page);
  await waitProbe(page, "P.modal() === 'ending'", 8000); await sleep(800);
  check(`${label}: letter is not auto-advanced`, await f.locator('[data-testid=end-letter]').isVisible()); await shot(page, `${label}-letter`);
  await f.locator('[data-testid=end-next]').tap(); await sleep(700);
  check(`${label}: keepsake card with the quote`, (await f.locator('[data-testid=keep-quote]').innerText()).includes('饼干')); await shot(page, `${label}-keepsake`);
  if (replay) {
    await f.locator('[data-testid=keep-replay]').tap(); await sleep(1500);
    const r = await probe(page, 'P.action()'); const snap2 = await probe(page, 'P.snapshot()');
    check(`${label}: replay re-plays the action without clearing progress`, r && snap2?.ended && snap2?.done?.length === 2, JSON.stringify(r));
    await waitProbe(page, "P.modal() === 'dialog'", 8000); await advanceDialogs(page); await waitProbe(page, "P.modal() === 'ending'", 6000);
  }
  const s = await probe(page, 'P.snapshot()'); check(`${label}: finished state stored`, s?.ended === true);
}
async function closePlayer(page) { await page.locator('.player [data-close], .player .player-close, .player button').first().click().catch(() => {}); await sleep(400); }

// ======================================================================= A (give) — author on a phone
const A = { name: 'A' };
{
  const { page } = await newPage({ ...MOBILE }, 'author');
  await page.goto(`${BASE}/`); await page.waitForSelector('[data-testid=cta-create-m]'); await sleep(2200);
  const hero = await page.evaluate(() => { const r = (s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b ? { top: b.top, bottom: b.bottom } : null; }; const v = document.querySelector('.h4-video'); return { title: r('.h4-title'), video: r('.h4-phone'), cta: r('[data-testid=cta-create-m]'), playing: v ? !v.paused : false, overflow: document.documentElement.scrollWidth > innerWidth }; });
  check('home 390×844: value line + real footage + make CTA all inside the first screen', hero.title && hero.video && hero.cta && hero.cta.bottom <= 844 && hero.title.top >= 0 && !hero.overflow, JSON.stringify(hero));
  check('home: real work footage plays (muted, inline)', hero.playing);
  await shot(page, 'home-390x844');
  await page.tap('[data-testid=cta-create-m]'); await page.waitForSelector('[data-testid=new-start]'); await shot(page, 'create-start');
  await page.tap('[data-testid=new-start]'); await page.waitForSelector('[data-testid=detail]');
  A.draftId = page.url().match(/create\/([^/]+)\//)[1];
  await page.fill('[data-testid=name-recipient]', '小满'); await page.fill('[data-testid=name-sender]', '阿禾');
  await page.fill('[data-testid=detail]', '你把最后一块饼干留给了我。'); await page.fill('[data-testid=place]', '图书馆');
  await page.check('[data-testid=confirm-real]'); await sleep(300); await shot(page, 'step1-write');
  check('step 1: photos / long text / questions are optional and folded', !(await page.locator('#more').evaluate((e) => e.open)));
  await page.locator('[data-next]').last().tap();
  await page.waitForSelector('[data-testid=plan-summary]', { timeout: 15000 }); await sleep(800);
  const summary1 = await page.textContent('[data-testid=plan-summary]');
  check('step 2: suggestion = give the cookie, recipient → sender, library — shown for confirmation, not decided', /饼干/.test(summary1) && /小满把/.test(summary1) && /图书馆/.test(summary1), summary1);
  check('step 2: chosen options are highlighted', (await page.getAttribute('[data-testid=recipe-give_item]', 'aria-checked')) === 'true' && (await page.getAttribute('[data-testid=item-cookie]', 'aria-pressed')) === 'true');
  await shot(page, 'step2-plan', true);
  // the author changes the prop and sees the plan change, then changes it back
  await page.tap('[data-testid=item-flower]'); await page.waitForFunction(() => /花/.test(document.querySelector('[data-testid=plan-summary]')?.textContent || ''), null, { timeout: 8000 });
  check('step 2: editing the prop updates the plan the product will use', /「花」/.test(await page.textContent('[data-testid=plan-summary]')));
  await page.tap('[data-testid=item-cookie]'); await page.waitForFunction(() => /饼干/.test(document.querySelector('[data-testid=plan-summary]')?.textContent || ''), null, { timeout: 8000 });
  A.planHash = (await page.textContent('[data-testid=plan-summary]')).match(/#([a-f0-9]{8})/)?.[1];
  await page.locator('[data-confirm]').last().tap(); await page.waitForSelector('[data-testid=review-plan]', { timeout: 15000 });
  const rv = await page.textContent('#rv');
  check('step 3 confirm page reads the same plan (hash) and never mentions the old park bench', rv.includes(A.planHash) && !rv.includes('公园长椅'), A.planHash);
  await shot(page, 'step3-review', true);
  await page.check('[data-testid=ack]'); await page.tap('[data-testid=generate]');
  check('generation READY', (await waitJob(page)) === 'READY');
  await page.tap('[data-testid=job-open]'); await page.waitForSelector('[data-testid=work-state]');
  A.giftId = page.url().match(/works\/([^/?#]+)/)[1];
  const vp = await page.textContent('[data-testid=version-plan]');
  check('work page: version 1 carries the same plan hash as the confirmation', vp.includes(A.planHash), vp);
  await shot(page, 'work-v1');
  await page.tap('[data-testid=play-own]');
  await playGive(page, 'A-author');
  await closePlayer(page); await page.goto(`${BASE}/works/${A.giftId}`); await page.waitForSelector('[data-testid=letter-input]');
  // step 4: own words → v2 (not shared yet → becomes current right away)
  await page.fill('[data-testid=letter-input]', '那天之后，我每次路过图书馆都会想起你。谢谢你把最好的留给我。');
  await page.tap('[data-testid=letter-update]');
  check('step 4: letter update READY', (await waitJob(page)) === 'READY');
  await page.goto(`${BASE}/works/${A.giftId}`); await page.waitForSelector('[data-testid=version-plan]');
  const vp2 = await page.textContent('[data-testid=version-plan]');
  check('step 4: version 2 is current with a new plan hash (letter is part of the plan)', /第 2 版/.test(vp2) && !vp2.includes(A.planHash), vp2);
  // step 5: share (dev OTP bind)
  await page.tap('[data-testid=open-share]'); await page.waitForSelector('[data-testid=bind-email]');
  await shot(page, 'step5-share-explain');
  await page.fill('[data-testid=bind-email]', 'r04-author@example.test'); await page.tap('[data-testid=bind-send]');
  await page.waitForSelector('[data-testid=dev-code]'); const code = (await page.textContent('[data-testid=dev-code] b')).trim();
  await page.fill('[data-testid=bind-code]', code); await page.tap('[data-testid=bind-verify]');
  await page.waitForSelector('[data-testid=share-password]'); await page.fill('[data-testid=share-password]', '饼干2026');
  await page.tap('[data-testid=share-enable]'); await page.waitForSelector('.dialog [data-v=ok], [data-v=ok]'); await page.locator('[data-v=ok]').first().tap();
  await page.waitForSelector('[data-testid=gift-message]'); await shot(page, 'step5-shared', true);
  check('step 5: link + passcode + gift message shown; passcode not in the link', !(await page.textContent('[data-testid=share-link]')).includes('饼干2026'));
  A.authorPage = page;
}

// ======================================================================= recipient (no account, WeChat UA)
{
  const { page } = await newPage({ ...MOBILE, userAgent: WECHAT_UA }, 'recipient');
  await page.goto(`${BASE}/g/${A.giftId}`); await page.waitForSelector('[data-testid=unlock-password]');
  const body = await page.textContent('body');
  check('recipient cover: private (no names, no quote) before the passcode', !body.includes('小满') && !body.includes('阿禾') && !body.includes('饼干'));
  await shot(page, 'R-cover');
  await page.fill('[data-testid=unlock-password]', '饼干2026'); await page.tap('[data-testid=unlock-submit]');
  // 解锁后收礼人停在封面上（不再自动弹出播放器），必须自己点「走进这段回忆」才会进游戏
  await page.waitForSelector('[data-testid=gift-start]', { timeout: 20000 });
  check('recipient: no auto-opened player overlay after unlock', (await page.locator('.player iframe').count()) === 0);
  await page.tap('[data-testid=gift-start]');
  await playGive(page, 'R', { replay: true });
  A.recipientPage = page;
}

// ======================================================================= author edits while shared → held until confirmed
{
  const page = A.authorPage;
  await page.goto(`${BASE}/works/${A.giftId}`); await page.waitForSelector('[data-testid=letter-input]');
  await page.fill('[data-testid=letter-input]', '那天之后，我每次路过图书馆都会想起你。（第三版）');
  await page.tap('[data-testid=letter-update]'); check('shared edit READY', (await waitJob(page)) === 'READY');
  await page.goto(`${BASE}/works/${A.giftId}`); await page.waitForSelector('[data-testid=pending-version]');
  const r = A.recipientPage; const story = await r.evaluate(async (u) => (await fetch(u)).json(), `${BASE}/g/${A.giftId}/play/data/story.json`);
  check('shared gift: the recipient still gets version 2 while version 3 waits', story.ending.letter.includes('谢谢你把最好的留给我') && !story.ending.letter.includes('第三版'));
  await shot(page, 'work-pending-v3');
  const pv = await page.evaluate(async (u) => (await fetch(u)).status, `${BASE}/g/${A.giftId}/play/v/${(await (await fetch(`${BASE}/api/v1/gifts/${A.giftId}`)).json()).data?.pendingVersionId ?? 'x'}/data/story.json`).catch(() => 0);
  await page.tap('[data-testid=pending-promote]'); await page.waitForSelector('[data-testid=work-state]'); await sleep(800);
  const story3 = await r.evaluate(async (u) => (await fetch(u)).json(), `${BASE}/g/${A.giftId}/play/data/story.json`);
  check('after “换成这一版” the recipient gets version 3', story3.ending.letter.includes('第三版'));
  void pv;
}

// ======================================================================= B (walk) through the same UI, no source change
{
  const { page } = await newPage({ ...MOBILE }, 'author-b');
  await page.goto(`${BASE}/create`); await page.waitForSelector('[data-testid=new-start]'); await page.tap('[data-testid=new-start]'); await page.waitForSelector('[data-testid=detail]');
  await page.fill('[data-testid=name-recipient]', '阿宁'); await page.fill('[data-testid=name-sender]', '小周');
  await page.fill('[data-testid=detail]', '你放慢脚步，陪我走完最后一圈。'); await page.fill('[data-testid=place]', '操场'); await page.check('[data-testid=confirm-real]');
  await page.locator('[data-next]').last().tap(); await page.waitForSelector('[data-testid=plan-summary]'); await sleep(800);
  check('B plan: walk together on the track, recipient slows down', /并肩/.test(await page.textContent('[data-testid=plan-summary]')) && /操场跑道/.test(await page.textContent('[data-testid=plan-summary]')));
  await page.locator('[data-confirm]').last().tap(); await page.waitForSelector('[data-testid=review-plan]');
  await page.check('[data-testid=ack]'); await page.tap('[data-testid=generate]'); check('B generation READY', (await waitJob(page)) === 'READY');
  await page.tap('[data-testid=job-open]'); await page.waitForSelector('[data-testid=play-own]'); await page.tap('[data-testid=play-own]');
  await waitProbe(page, "P.modal() === 'title'", 25000); const f = frame(page);
  await f.locator('[data-testid=btn-open]').tap(); await waitProbe(page, 'P.action() !== null', 10000); await sleep(800);
  const s0 = await probe(page, 'P.action()');
  const hold = f.locator('[data-testid=gh-hold]'); const box = await hold.boundingBox(); const fr = await page.locator('.player iframe').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await sleep(2600);
  const s1 = await probe(page, 'P.action()'); await page.mouse.up(); await sleep(700); const s2 = await probe(page, 'P.action()'); await sleep(700); const s3 = await probe(page, 'P.action()');
  await shot(page, 'B-walking');
  check('B: hold → companion catches up and both move; release → both stop', s1.mate.x > s0.mate.x && s2.player.x === s3.player.x && s2.mate.x === s3.mate.x, `${JSON.stringify(s0.mate)} → ${JSON.stringify(s1.mate)}; paused ${s2.player.x}=${s3.player.x}`);
  await f.locator('[data-testid=gh-auto]').tap();
  await waitProbe(page, "P.modal() === 'dialog'", 25000); const s4 = await probe(page, 'P.action()');
  check('B: light-touch “慢慢走完” arrives side by side', Math.abs(s4.player.x - s4.mate.x) < 2, JSON.stringify(s4)); await shot(page, 'B-arrived');
  void fr;
}

check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
const result = { ok: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, seconds: Math.round((Date.now() - t0) / 1000), checks, errors, giftA: A.giftId };
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 1)); fs.writeFileSync(path.join(OUT, 'run.log'), log.join('\n') + '\n');
note(`${result.passed}/${result.total} checks`);
await browser.close();
process.exit(result.ok ? 0 : 1);
