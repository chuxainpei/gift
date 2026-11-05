#!/usr/bin/env node
// H1 end-to-end acceptance through the REAL website UI (Chromium, real clicks/typing, no state injection):
//  A  desktop 1440×900 · questions entry · no photo → generate → author-private play to the end → refresh-resume
//     → bind account (dev OTP) → enable protected share → recipient (390×844, WeChat UA) unlocks and plays to the end
//     → unauthorized access blocked → author stops sharing → old recipient session blocked
//  B  mobile 390×844 · text entry (paste + paragraph assignment + date conflict) + photo upload/crop → generate → play to the end
//   node tests/e2e/web-flow.mjs [--base http://127.0.0.1:8790/gift] [--out evidence/h1/web-flow] [--only A|B]
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { chromium } from '../../engine/pixel-letter-studio/node_modules/playwright-core/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const WP = path.resolve(HERE, '../..');
const argv = process.argv.slice(2); const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const BASE = opt('--base', 'http://127.0.0.1:8790/gift'); const OUT = path.resolve(opt('--out', path.join(WP, 'evidence/h1/web-flow'))); const ONLY = opt('--only', '');
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now(); const log = []; const checks = []; const errors = [];
const note = (m) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${m}`; log.push(l); console.log(l); };
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 300) }); note(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + String(detail).slice(0, 160) : ''}`); return ok; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const WECHAT_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.47(0x18002f2c) NetType/WIFI Language/zh_CN';
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
async function newPage(opts, label) {
  const ctx = await browser.newContext(opts); const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[134]|409|422|429/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
  return { ctx, page };
}
let shotN = 0;
async function shot(page, name, full = false) { const f = `${String(++shotN).padStart(2, '0')}-${name}.png`; await page.screenshot({ path: path.join(OUT, f), fullPage: full }); note(`screenshot ${f}`); return f; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitSaved(page) { await page.waitForFunction(() => document.querySelector('#save-state')?.textContent.includes('已保存'), null, { timeout: 15000 }); }
function engineRun(url, statePath, mode, out, extra = []) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(WP, 'engine/pixel-letter-studio/tests/e2e/playthrough.mjs'), '--url', url, '--storage-state', statePath, '--out', out, '--mode', mode, ...extra], { cwd: path.join(WP, 'engine/pixel-letter-studio'), env: process.env });
    let tail = ''; p.stdout.on('data', (d) => { tail = (tail + d).slice(-1500); }); p.stderr.on('data', (d) => { tail = (tail + d).slice(-1500); });
    p.on('close', (code) => { let r = null; try { r = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')); } catch { /* */ } resolve({ code, result: r, tail }); });
  });
}
async function apiGet(ctx, p) { const r = await ctx.request.get(`${BASE}/api/v1${p}`); let j = null; try { j = await r.json(); } catch { /* */ } return { status: r.status(), body: j }; }
const results = { base: BASE, browser: browser.version(), startedAt: new Date().toISOString(), gifts: {} };

async function generate(page, label) {
  await page.click('[data-testid=ack]');
  await shot(page, `${label}-review`, true);
  await page.click('[data-testid=generate]');
  await page.waitForURL(/\/jobs\/job_/, { timeout: 20000 });
  const jobId = page.url().match(/jobs\/(job_[a-z0-9]+)/)[1];
  const tq = Date.now();
  await page.waitForFunction(() => ['READY', 'FAILED', 'NEEDS_INPUT'].includes(document.querySelector('[data-testid=job-state]')?.dataset.state), null, { timeout: 120000 });
  const st = await page.getAttribute('[data-testid=job-state]', 'data-state');
  check(`${label}: production job READY through the real pipeline`, st === 'READY', `${jobId} ${st} in ${((Date.now() - tq) / 1000).toFixed(1)}s`);
  await shot(page, `${label}-job-ready`);
  await page.click('[data-testid=job-open]');
  await page.waitForURL(/\/works\/gift_/);
  const giftId = page.url().match(/works\/(gift_[a-z0-9]+)/)[1];
  await page.waitForSelector('[data-testid=work-state]');
  check(`${label}: work page says private by default`, (await page.textContent('[data-testid=work-state]')).includes('仅你可见'));
  await shot(page, `${label}-work`);
  return { jobId, giftId, generateSeconds: (Date.now() - tq) / 1000 };
}

// ====================================================================== A
if (!ONLY || ONLY === 'A') {
  const { ctx, page } = await newPage({ viewport: { width: 1440, height: 900 } }, 'A');
  await page.goto(`${BASE}/`); await page.waitForSelector('[data-testid=cta-create]');
  await shot(page, 'A-home-1440', true);
  // public sample
  await page.click('[data-testid=cta-sample]'); await page.waitForSelector('[data-testid=sample-start-free-short]');
  await shot(page, 'A-sample');
  await page.click('[data-testid=sample-start-free-short]');
  await page.waitForFunction(() => { const f = document.querySelector('.player iframe'); try { return f && f.contentWindow.__PIXELLETTER__?.modal() === 'title'; } catch { return false; } }, null, { timeout: 25000 });
  const f = page.frameLocator('.player iframe');
  check('A: public sample loads, audio not started before a click', !(await page.evaluate(() => document.querySelector('.player iframe').contentWindow.__PIXELLETTER__.audio().unlocked)));
  await shot(page, 'A-sample-title');
  await f.locator('[data-testid=btn-new]').click(); await sleep(1500); await shot(page, 'A-sample-playing');
  await page.click('.player [data-close]');
  await page.goto(`${BASE}/`);
  // create → questions entry
  await page.click('[data-testid=cta-create]'); await page.waitForSelector('[data-testid=new-questions]');
  await shot(page, 'A-create');
  await page.click('[data-testid=new-questions]'); await page.waitForURL(/capture/);
  const draftId = page.url().match(/(draft_[a-z0-9]+)/)[1];
  await page.fill('[data-testid=name-recipient]', '小满'); await page.fill('[data-testid=name-sender]', '阿禾');
  // generic-only detail is refused (C03)
  await page.fill('[data-testid=detail]', '生日快乐！'); await page.click('[data-testid=add-memory]');
  check('A: generic wish is not accepted as a personal detail (C03)', (await page.textContent('#detail-err')).includes('祝福'));
  await page.fill('[data-testid=detail]', '图书馆快闭馆时，你把最后一块饼干留给了我。'); await page.fill('[data-testid=object]', '饼干'); await page.selectOption('[data-testid=category]', 'library');
  await page.click('[data-testid=add-memory]');
  // quick questions: answer Q01, skip the rest except Q28
  await page.click('[data-opt="q01.birthday"]'); await page.click('[data-testid=q-next]');
  for (let i = 0; i < 5; i++) { await page.click('[data-skip=later]'); await sleep(150); }
  await page.waitForSelector('[data-opt="q28.thanks"]'); await page.click('[data-opt="q28.thanks"]');
  await page.fill('[data-testid=ending-letter]', '那块饼干的甜，我一直记得。谢谢你，{小满}，这是只有我们懂的花括号。');
  await shot(page, 'A-capture-questions', true);
  // switch entries: photo → text → questions on the same draft (C04)
  await page.click('[data-testid=tab-photo]'); await page.waitForSelector('[data-testid=photo-input]'); await shot(page, 'A-capture-photo-tab');
  await page.click('[data-testid=tab-text]'); await page.waitForSelector('[data-testid=source-text]');
  await page.click('[data-testid=tab-questions]');
  await waitSaved(page);
  await page.reload(); await page.waitForSelector('[data-testid=name-recipient]');
  check('A: after reload the same draft keeps names, card and entry (C04)', (await page.inputValue('[data-testid=name-recipient]')) === '小满' && (await page.textContent('#preview')).includes('最后一块饼干') && page.url().includes(draftId));
  check('A: preview shows only user content', (await page.textContent('#preview')).includes('图书馆快闭馆时'));
  // memories
  await page.click('[data-testid=next-memories]'); await page.waitForSelector('[data-testid=confirm-memory-0]');
  await page.click('[data-testid=confirm-memory-0]'); await waitSaved(page);
  check('A: "已收集 1 段回忆，可以试玩" after confirming', (await page.textContent('[data-testid=ready-note]')).includes('已收集 1 段回忆，可以试玩'));
  await shot(page, 'A-memories', true);
  // style
  await page.click('[data-testid=next-style]'); await page.waitForSelector('[data-testid=route-confirm]');
  await page.click('[data-testid=route-confirm]'); await page.click('[data-testid="char-recipient-t_bob_glasses"]'); await page.click('[data-testid="char-sender-t_short_navy"]');
  await waitSaved(page); await shot(page, 'A-style', true);
  await page.click('[data-testid=next-review]'); await page.waitForSelector('[data-testid=generate]');
  const A = await generate(page, 'A'); results.gifts.A = { ...A, draftId };
  // author-private play: engine playthrough through /g/:id/play/ with the author's real session cookie
  const authorState = path.join(OUT, 'A-author.storage.json'); await ctx.storageState({ path: authorState });
  await page.click('[data-testid=play-own]');
  await page.waitForFunction(() => { try { return document.querySelector('.player iframe').contentWindow.__PIXELLETTER__?.modal() === 'title'; } catch { return false; } }, null, { timeout: 20000 });
  await shot(page, 'A-author-player'); await page.click('.player [data-close]');
  const url = `${BASE.replace(/\/$/, '')}/g/${A.giftId}/play/`;
  let r = await engineRun(url, authorState, 'desktop', path.join(OUT, 'A-play-desktop'), ['--video']);
  check('A: author plays the generated gift to the full ending (desktop, real keyboard input)', r.code === 0 && r.result?.ok, `${r.result?.checks?.filter((c) => c.ok).length}/${r.result?.checks?.length} checks, ${r.result?.seconds}s`);
  if (r.code !== 0) note(r.tail);
  r = await engineRun(url, authorState, 'resume', path.join(OUT, 'A-play-resume'));
  check('A: refresh → 继续 restores scene/position/progress (resume run)', r.code === 0 && r.result?.ok, `${r.result?.checks?.filter((c) => c.ok).length}/${r.result?.checks?.length} checks`);
  if (r.code !== 0) note(r.tail);
  // unauthorized access (no cookies, other author)
  const { ctx: anon } = await newPage({}, 'anon');
  for (const p of ['data/story.json', 'data/world.json', 'assets/chars/recipient.png', 'assets/album/memory_01.png']) { const x = await anon.request.get(url + p, { maxRedirects: 0 }); check(`unauthorized: ${p} → ${x.status()}`, x.status() === 404); }
  const idx = await anon.request.get(url, { maxRedirects: 0 }); check('unauthorized: play page redirects to neutral cover', idx.status() === 302);
  let m = await apiGet(anon, `/gifts/${A.giftId}/manifest`); check('unauthorized: manifest → 404', m.status === 404);
  m = await apiGet(anon, `/gifts/${A.giftId}/download`); check('unauthorized: download → 401/404', [401, 404].includes(m.status));
  m = await apiGet(anon, `/gifts/${A.giftId}/cover`); check('cover before sharing is neutral (not_open, no names)', m.body?.data?.state === 'not_open' && !JSON.stringify(m.body).includes('小满'));
  const other = await newPage({}, 'other'); await other.page.goto(`${BASE}/create`); await other.page.waitForSelector('[data-testid=new-questions]');
  m = await apiGet(other.ctx, `/gifts/${A.giftId}`); check('another author session cannot read gift A (404)', m.status === 404);
  m = await apiGet(other.ctx, `/drafts/${draftId}`); check('another author session cannot read draft A (404)', m.status === 404);
  // bind (dev OTP) + share
  await page.goto(`${BASE}/works/${A.giftId}/share`); await page.waitForSelector('[data-testid=bind-email]');
  await shot(page, 'A-share-needs-account');
  await page.fill('[data-testid=bind-email]', 'author-a@example.test'); await page.click('[data-testid=bind-send]');
  await page.waitForSelector('[data-testid=dev-code]');
  const code = (await page.textContent('[data-testid=dev-code] b')).trim();
  check('dev-mode mailer clearly labelled and returns the code on the page', (await page.textContent('[data-testid=dev-code]')).includes('开发模式'));
  await shot(page, 'A-bind-devcode');
  await page.fill('[data-testid=bind-code]', code); await page.click('[data-testid=bind-verify]');
  await page.waitForSelector('[data-testid=share-enable]');
  await page.fill('[data-testid=share-password]', '饼干2026');
  await page.click('[data-testid=share-enable]'); await page.click('.dialog [data-v=ok]');
  await page.waitForSelector('[data-testid=share-link]');
  const shareLink = (await page.textContent('[data-testid=share-link]')).trim();
  check('share link contains no password', !shareLink.includes('饼干2026') && shareLink.endsWith(`/g/${A.giftId}`), shareLink);
  await shot(page, 'A-share-enabled');
  // recipient (WeChat in-app UA, 390×844)
  const rc = await newPage({ ...MOBILE, userAgent: WECHAT_UA }, 'recipient');
  await rc.page.goto(`${BASE}/g/${A.giftId}`); await rc.page.waitForSelector('[data-testid=unlock-password]');
  check('recipient cover shows no names before unlock', !(await rc.page.textContent('body')).includes('小满') && !(await rc.page.textContent('body')).includes('阿禾'));
  await shot(rc.page, 'R-cover-390');
  await rc.page.fill('[data-testid=unlock-password]', 'wrong'); await rc.page.click('[data-testid=unlock-submit]');
  await rc.page.waitForSelector('[data-testid=unlock-error]'); check('wrong password rejected with a neutral message', (await rc.page.textContent('[data-testid=unlock-error]')).includes('口令不对'));
  await shot(rc.page, 'R-wrong-password');
  await rc.page.fill('[data-testid=unlock-password]', '饼干2026'); await rc.page.click('[data-testid=unlock-submit]');
  await rc.page.waitForFunction(() => { try { return document.querySelector('.player iframe').contentWindow.__PIXELLETTER__?.modal() === 'title'; } catch { return false; } }, null, { timeout: 20000 });
  await shot(rc.page, 'R-unlocked-player-390');
  const recState = path.join(OUT, 'R-recipient.storage.json'); await rc.ctx.storageState({ path: recState });
  r = await engineRun(url, recState, 'mobile', path.join(OUT, 'R-play-mobile'));
  check('recipient (no account) plays to the full ending on 390×844 touch', r.code === 0 && r.result?.ok, `${r.result?.checks?.filter((c) => c.ok).length}/${r.result?.checks?.length} checks, ${r.result?.seconds}s`);
  if (r.code !== 0) note(r.tail);
  m = await apiGet(rc.ctx, `/gifts/${A.giftId}/manifest`); check('recipient session can read the manifest of the current version', m.status === 200 && m.body.data.resources.length > 10);
  m = await apiGet(rc.ctx, `/gifts/${A.giftId}`); check('recipient session cannot read author management (401/404)', [401, 404].includes(m.status), m.status);
  // author stops sharing → recipient blocked
  await page.click('[data-testid=share-stop]'); await page.waitForSelector('[data-testid=share-enable]');
  const after = await rc.ctx.request.get(url + 'data/story.json', { maxRedirects: 0 });
  check('after the author stops sharing, the old recipient session gets 404', after.status() === 404);
  await rc.page.goto(`${BASE}/g/${A.giftId}`); await rc.page.waitForSelector('[data-testid=cover-state]');
  check('old link shows a neutral "not open" page', (await rc.page.textContent('[data-testid=cover-state]')).includes('还没有开放'));
  await shot(rc.page, 'R-after-stop');
  results.gifts.A.shareLink = shareLink;
  for (const c of [ctx, anon, other.ctx, rc.ctx]) await c.close();
}

// ====================================================================== B
if (!ONLY || ONLY === 'B') {
  const { ctx, page } = await newPage({ ...MOBILE }, 'B');
  await page.goto(`${BASE}/`); await page.waitForSelector('[data-testid=cta-create]'); await shot(page, 'B-home-390', true);
  await page.click('[data-testid=entry-text]'); await page.waitForSelector('[data-testid=new-text]');
  await page.click('[data-testid=new-text]'); await page.waitForURL(/capture/);
  const draftId = page.url().match(/(draft_[a-z0-9]+)/)[1];
  await page.fill('[data-testid=name-recipient]', '小夏'); await page.fill('[data-testid=name-sender]', '林一');
  await page.fill('[data-testid=source-text]', '2023年10月 那天晚自习下课，我们沿着操场慢慢走了三圈，你把外套借给了我。\n\n后来每次路过操场，我都会想起那件有点大的灰色外套。\n\n小夏：谢谢你在我最累的那个学期，一直陪我走回宿舍。');
  await page.click('[data-testid=split]'); await page.waitForSelector('[data-testid=para-use-2]');
  await page.selectOption('[data-testid=para-use-0]', 'memory'); await sleep(600);
  await page.selectOption('[data-testid=para-use-2]', 'ending'); await sleep(600);
  await waitSaved(page);
  await shot(page, 'B-text-assigned', true);
  check('B: unassigned paragraph stays visible', (await page.textContent('#paras')).includes('灰色外套'));
  // photo
  await page.click('[data-testid=tab-photo]'); await page.waitForSelector('[data-testid=photo-input]');
  await page.setInputFiles('[data-testid=photo-input]', path.join(WP, 'tests/fixtures/fake.heic').replace('.heic', '.heic'));
  await page.waitForSelector('#up-err .notice'); check('B: HEIC is refused up-front with a clear message (C06)', (await page.textContent('#up-err')).includes('HEIC'));
  await page.setInputFiles('[data-testid=photo-input]', path.join(WP, 'tests/fixtures/photo-park.jpg'));
  await page.waitForSelector('[data-crop] img', { timeout: 30000 });
  await page.fill('[data-caption]', '操场边那张长椅'); await page.locator('[data-z]').fill('1.4');
  await page.selectOption('[data-use]', { index: 1 }); await sleep(900); await waitSaved(page);
  await shot(page, 'B-photo-ready', true);
  // memories: add a different time → date conflict → resolve
  await page.goto(`${BASE}/create/${draftId}/memories`); await page.waitForSelector('[data-testid=confirm-memory-0]');
  await page.fill('[data-f=objectLabel]', '外套');
  await page.fill('[data-f=timeText]', '2023年秋天'); await page.locator('[data-f=timeText]').blur(); await page.waitForSelector('[data-conflict]');
  check('B: conflicting dates shown side by side with their sources (C07)', (await page.textContent('[data-conflict]')).includes('2023年10月'));
  await shot(page, 'B-date-conflict', true);
  await page.click('[data-conflict] [data-pick]'); await sleep(300);
  await page.click('[data-testid=confirm-memory-0]'); await waitSaved(page);
  await page.goto(`${BASE}/create/${draftId}/style`); await page.waitForSelector('[data-testid=route-confirm]');
  await page.click('[data-testid=route-confirm]'); await page.click('[data-testid="char-recipient-t_ponytail_pink"]'); await page.click('[data-testid="char-sender-t_short_cap"]');
  await waitSaved(page); await shot(page, 'B-style-390', true);
  await page.goto(`${BASE}/create/${draftId}/review`); await page.waitForSelector('[data-testid=generate]');
  const B = await generate(page, 'B'); results.gifts.B = { ...B, draftId };
  const st = path.join(OUT, 'B-author.storage.json'); await ctx.storageState({ path: st });
  const r = await engineRun(`${BASE.replace(/\/$/, '')}/g/${B.giftId}/play/`, st, 'mobile', path.join(OUT, 'B-play-mobile'));
  check('B: author plays gift B to the full ending on 390×844 touch', r.code === 0 && r.result?.ok, `${r.result?.checks?.filter((c) => c.ok).length}/${r.result?.checks?.length} checks, ${r.result?.seconds}s`);
  if (r.code !== 0) note(r.tail);
  const man = await apiGet(ctx, `/gifts/${B.giftId}/manifest`);
  const story = man.body?.data?.story;
  check('B: compiled story keeps the original paragraph verbatim and uses the user photo', JSON.stringify(story).includes('你把外套借给了我') && story?.album?.images?.[0]?.theme === 'photo');
  results.gifts.B.storyId = story?.id;
  await ctx.close();
}

results.finishedAt = new Date().toISOString(); results.seconds = Math.round((Date.now() - t0) / 1000);
results.checks = checks; results.pageErrors = errors; results.log = log;
results.ok = checks.every((c) => c.ok) && errors.length === 0;
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(results, null, 2));
note(`${results.ok ? 'ALL PASSED' : 'FAILED'} — ${checks.filter((c) => c.ok).length}/${checks.length} checks, page errors ${errors.length}`);
await browser.close();
process.exit(results.ok ? 0 : 1);
