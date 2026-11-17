#!/usr/bin/env node
// Real-browser acceptance run on a BUILT dist (Chromium via playwright-core):
//   node tests/e2e/playthrough.mjs --dist out/xiaoman/dist --out out/xiaoman/evidence/desktop --mode desktop|mobile|resume [--video] [--prefix /sub/path/]
//
// The run is driven by the story file shipped in the dist, so it works for any valid story (e.g. the variant build).
// Input is ONLY real browser input: held keyboard keys / key presses (desktop) or CDP touch events on the on-screen
// D-pad and E button (mobile), and clicks/taps on visible UI. window.__PIXELLETTER__ is a frozen read-only probe used
// to observe state and plan paths; this script never writes game state or localStorage (no state injection, no skipping).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const URLARG = opt('--url'); // gift add-on: play an already-served build (e.g. /gift/g/<id>/play/) instead of serving --dist
const STATE = opt('--storage-state'); // optional Playwright storageState (cookies of an unlocked recipient / author session)
const DIST = URLARG ? null : path.resolve(opt('--dist'));
const OUT = path.resolve(opt('--out'));
const MODE = opt('--mode', 'desktop');
const VIDEO = argv.includes('--video');
const PREFIX = URLARG ? new URL(URLARG).pathname : opt('--prefix', MODE === 'mobile' ? '/deploy/sub/path/' : '/');
const touch = MODE === 'mobile';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
let story = URLARG ? null : JSON.parse(fs.readFileSync(path.join(DIST, 'data/story.json'), 'utf8'));
const nm = (t) => String(t).replace(/\{([a-z0-9_]+)\}/gi, (m, id) => (id === 'lb' ? '{' : id === 'rb' ? '}' : story.characters.find((c) => c.id === id)?.name ?? m));

const log = [], checks = [], shots = []; const t0 = Date.now(); let shotN = 0;
const note = (m) => { const l = `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${m}`; log.push(l); console.log(l); };
function check(name, cond, detail = '') { checks.push({ name, ok: !!cond, detail }); note(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!cond) throw new Error(`check failed: ${name} ${detail}`); }

const srv = URLARG ? { port: new URL(URLARG).port, close: async () => {} } : await serve(DIST, { prefix: PREFIX });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--disable-gpu'] });
const ctxOpts = touch
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
  : { viewport: { width: 1280, height: 720 } };
const context = await browser.newContext({ ...ctxOpts, ...(STATE ? { storageState: STATE } : {}) });
const page = await context.newPage();
const errors = [], requests = [], failed = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
page.on('request', (r) => requests.push(r.url()));
const aborted = [];
page.on('requestfailed', (r) => { const t = r.failure()?.errorText ?? ''; if (/ERR_ABORTED/.test(t)) aborted.push(r.url()); else failed.push(`${r.url()} ${t}`); });
page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.url()} HTTP ${r.status()}`); });
const cdp = await context.newCDPSession(page);
const BASE = URLARG || `http://127.0.0.1:${srv.port}${PREFIX}`;
if (URLARG) { const r = await context.request.get(BASE + 'data/story.json'); if (!r.ok()) { console.error(`cannot read story from ${BASE} (HTTP ${r.status()})`); process.exit(3); } story = await r.json(); }

// ------------------------------------------------------------- video (CDP screencast → ffmpeg)
const frames = [];
let recording = false;
const FR = path.join(OUT, '.frames');
if (VIDEO) {
  fs.mkdirSync(FR, { recursive: true });
  cdp.on('Page.screencastFrame', async (f) => {
    if (!recording) return;
    const file = path.join(FR, `f${String(frames.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
    frames.push({ file, ts: f.metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
}
async function startVideo() { if (VIDEO) { recording = true; await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: 1280, maxHeight: 720, everyNthFrame: 2 }); } }
async function stopVideo() {
  if (!VIDEO || !frames.length) return null;
  recording = false;
  await cdp.send('Page.stopScreencast').catch(() => {});
  await wait(300);
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.02, Math.min(2.5, ((frames[i + 1]?.ts ?? f.ts + 0.5) - f.ts))).toFixed(3)}`).join('\n') + `\nfile '${frames[frames.length - 1].file}'\n`;
  fs.writeFileSync(path.join(FR, 'list.txt'), list);
  const mp4 = path.join(OUT, 'playthrough.mp4');
  // encode on the local tmp filesystem (the faststart trailer rewrite failed with EIO on the workspace mount), then copy
  const tmpMp4 = path.join(os.tmpdir(), `playthrough-${process.pid}.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(FR, 'list.txt'), '-vf', 'fps=25,scale=1280:-2,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-threads', '2', '-movflags', '+faststart', tmpMp4]);
  fs.copyFileSync(tmpMp4, mp4); fs.rmSync(tmpMp4, { force: true });
  fs.rmSync(FR, { recursive: true, force: true });
  return mp4;
}

// ------------------------------------------------------------- probe (read-only) + waits
const P = (fn, arg) => page.evaluate(fn, arg);
const snap = () => P(() => window.__PIXELLETTER__.snapshot());
const pos = () => P(() => window.__PIXELLETTER__.player());
const modal = () => P(() => window.__PIXELLETTER__.modal());
const wait = (ms) => page.waitForTimeout(ms);
async function waitFor(fn, arg, timeout = 15000, what = 'condition') {
  try { await page.waitForFunction(fn, arg, { timeout, polling: 100 }); }
  catch (e) { await shot(`timeout-${what.replace(/\W+/g, '_')}`); throw new Error(`timeout waiting for ${what}`); }
}
async function shot(name) { const f = `${String(++shotN).padStart(2, '0')}-${name}.png`; await page.screenshot({ path: path.join(OUT, f) }); shots.push(f); note(`screenshot ${f}`); return f; }

// ------------------------------------------------------------- real input primitives
async function center(sel) { const b = await page.locator(sel).first().boundingBox(); if (!b) throw new Error(`no box for ${sel}`); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
async function tapXY(x, y) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await wait(50); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
async function press(sel) { if (touch) { const c = await center(sel); await tapXY(c.x, c.y); } else await page.click(sel); await wait(160); }
async function actionKey() { if (touch) { const c = await center('[data-testid=btn-e]'); await tapXY(c.x, c.y); } else await page.keyboard.press(Math.random() < 0.8 ? 'e' : 'Space'); await wait(140); }
const KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const WASD = { up: 'w', down: 's', left: 'a', right: 'd' };
let flip = 0;
async function hold(dir) {
  if (touch) { const c = await center(`[data-testid=pad-${dir}]`); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] }); }
  else await page.keyboard.down((flip++ % 3 === 2 ? WASD : KEYS)[dir]);
}
async function release(dir) {
  if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  else { await page.keyboard.up(KEYS[dir]); await page.keyboard.up(WASD[dir]); }
}

/** settle modal interruptions that come from the story (dialogue, chapter cards) with real input */
async function settle(maxMs = 30000) {
  const end = Date.now() + maxMs;
  for (;;) {
    const m = await modal();
    if (m === 'dialog') { await actionKey(); continue; }
    if (m === 'chapter') {
      await wait(500); if (await modal() !== 'chapter') continue;
      if (!shots.some((s) => s.includes('chapter-card'))) await shot('chapter-card');
      if (touch) await press('[data-testid=chapter-continue]'); else await actionKey();
      await wait(450); continue;
    }
    const busy = await P(() => window.__PIXELLETTER__.busy());
    if (!m && !busy) return;
    if (m && m !== 'dialog' && m !== 'chapter') return;
    if (Date.now() > end) throw new Error(`settle timeout (modal=${m})`);
    await wait(120);
  }
}

let lag = 3;
// Raised when the player crosses an exit zone while still walking (e.g. the zone touches the path): the coordinates
// being walked belong to the previous scene, so continuing would steer the player in the new scene by old targets.
class SceneChanged extends Error {}
async function moveAxis(axis, target) {
  const scene = (await pos()).scene;
  for (let attempt = 0; attempt < 8; attempt++) {
    const p = await pos(); if (!p || p.scene !== scene) throw new SceneChanged(`${scene} → ${p?.scene ?? '(transition)'}`);
    const err = target - p[axis];
    if (Math.abs(err) <= 3) return;
    const dir = axis === 'x' ? (err > 0 ? 'right' : 'left') : (err > 0 ? 'down' : 'up');
    const sign = Math.sign(err); const early = Math.max(0, Math.min(lag, Math.abs(err) - 1));
    await hold(dir);
    const r = await page.waitForFunction(({ axis, target, sign, early, scene }) => {
      const q = window.__PIXELLETTER__.player(); if (!q) return false;
      if (q.scene !== scene) { window.__mv = null; return 'scene'; }
      const w = (window.__mv ||= { v: q[axis], t: performance.now() });
      if (Math.abs(q[axis] - w.v) > 0.2) { w.v = q[axis]; w.t = performance.now(); }
      if ((target - q[axis]) * sign <= early) { window.__mv = null; return 'ok'; }
      if (performance.now() - w.t > 700) { window.__mv = null; return 'stuck'; }
      if (window.__PIXELLETTER__.modal()) { window.__mv = null; return 'modal'; }
      return false;
    }, { axis, target, sign, early, scene }, { polling: 'raf', timeout: 12000 }).then((h) => h.jsonValue()).catch(() => 'timeout');
    await release(dir); await wait(70);
    if (r === 'ok') { const res = (target - (await pos())[axis]) * sign; lag = Math.max(0, Math.min(14, lag - res * 0.6)); continue; }
    if (r === 'modal') { await settle(); continue; }
    if (r === 'scene') throw new SceneChanged(`${scene} → ${(await pos())?.scene ?? '(transition)'}`);
    throw new Error(`stuck moving ${dir} (${r}) at ${JSON.stringify(await pos())} → ${axis}=${target}`);
  }
}
async function bfs(goals) {
  const { solid, me } = await P(() => ({ solid: window.__PIXELLETTER__.solid(), me: window.__PIXELLETTER__.player() }));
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
  // compress into straight runs; move along x/y to tile centres (feet point)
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
    const it = (await P(() => window.__PIXELLETTER__.interactables())).find((i) => i.id === id);
    if (!it) throw new Error(`interactable ${id} not in scene`);
    const r = it.rect, x0 = r.x / 16, y0 = r.y / 16, w = r.w / 16, h = r.h / 16;
    const goals = [];
    for (let x = x0; x < x0 + w; x++) { goals.push([x, y0 + h], [x, y0 - 1]); }
    for (let y = y0; y < y0 + h; y++) { goals.push([x0 - 1, y], [x0 + w, y]); }
    await walkPath(await bfs(goals));
    await wait(120);
    if (await P(() => window.__PIXELLETTER__.focus()) === id) return;
    note(`focus not on ${id} (focus=${await P(() => window.__PIXELLETTER__.focus())}), re-walking`);
  }
  throw new Error(`could not focus ${id}`);
}
async function walkThroughExit(exitId) {
  const ex = (await P(() => window.__PIXELLETTER__.exits())).find((e) => e.id === exitId);
  const [x, y, w, h] = ex.rect;
  const from = (await pos()).scene;
  const goals = []; for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) goals.push([xx, yy]);
  const pth = await bfs(goals);
  let early = false;
  try { await walkPath(pth.slice(0, -1)); } catch (e) { if (!(e instanceof SceneChanged)) throw e; early = true; note(`entered exit ${exitId} early (${e.message})`); }
  if (!early) {
  // last step into the zone with a held direction until the scene changes
  const last = pth[pth.length - 1], prev = pth[pth.length - 2] ?? last;
  const dir = last[0] > prev[0] ? 'right' : last[0] < prev[0] ? 'left' : last[1] > prev[1] ? 'down' : 'up';
  await hold(dir);
  await page.waitForFunction((s) => { const p = window.__PIXELLETTER__.player(); return !p || p.scene !== s; }, from, { timeout: 8000, polling: 50 }).catch(() => {});
  await release(dir);
  }
  await waitFor((s) => { const p = window.__PIXELLETTER__.player(); return p && p.scene !== s && !window.__PIXELLETTER__.busy(); }, from, 15000, `leave ${from}`);
  await wait(400);
}
async function gotoScene(target) {
  for (let hops = 0; hops < 8; hops++) {
    const here = (await pos()).scene; if (here === target) return;
    const m = await P(() => window.__PIXELLETTER__.marker());
    const exits = await P(() => window.__PIXELLETTER__.exits());
    const ex = m?.kind === 'exit' ? exits.find((e) => e.id === m.id) : exits.find((e) => e.to === target && !e.locked);
    if (!ex) throw new Error(`no route from ${here} to ${target}`);
    note(`→ exit ${ex.id} (${here} → ${ex.to})`);
    await walkThroughExit(ex.id);
    await settle();
    const sc = (await pos()).scene;
    if (!seenScenes.has(sc)) { seenScenes.add(sc); await shot(`scene-${sc}`); }
  }
  throw new Error(`could not reach ${target}`);
}
const seenScenes = new Set();
const sceneOfIt = (id) => story.scenes.find((s) => s.interactables.some((i) => i.id === id))?.id;
async function interact(id) {
  await walkToInteractable(id);
  await actionKey();
  await wait(200);
}

// ------------------------------------------------------------- mini-games via real clicks/taps
async function solvePuzzle() {
  await waitFor(() => window.__PIXELLETTER__.modal() === 'puzzle', null, 8000, 'puzzle open');
  await shot('puzzle-start');
  // try the reset + hint buttons once (real UI), then solve by swapping tiles (reading the visible board)
  await press('[data-testid=puzzle-hint]'); await press('[data-testid=puzzle-hint]');
  for (let i = 0; i < 12; i++) {
    const board = await page.$$eval('[data-testid=puzzle-board] .pz-piece', (els) => els.map((e) => Number(e.dataset.piece)));
    const pos_ = board.findIndex((p, k) => p !== k);
    if (pos_ < 0) break;
    const j = board.indexOf(pos_);
    await press(`[data-testid=piece-${pos_}]`); await press(`[data-testid=piece-${j}]`);
    if (i === 1) await shot('puzzle-midway');
  }
  check('puzzle solved via real taps', await page.$eval('.modal-puzzle', (e) => e.dataset.solved === 'true'));
  await shot('puzzle-solved');
  await press('[data-testid=puzzle-done]');
}
async function spinWheel(times = 2) {
  await waitFor(() => window.__PIXELLETTER__.modal() === 'wheel', null, 8000, 'wheel open');
  const prizes = story.minigames[story.steps.find((s) => s.trigger.type === 'minigame' && story.minigames[s.trigger.via].type === 'fortune_spin').trigger.via].prizes;
  for (let k = 0; k < times; k++) {
    await press('[data-testid=wheel-spin]');
    if (k === 0) { await wait(900); await shot('wheel-spinning'); check('wheel close disabled while spinning', await page.$eval('[data-testid=wheel-close]', (b) => b.disabled)); }
    await waitFor(() => document.querySelector('.modal-wheel')?.dataset.spinning === 'false', null, 10000, 'wheel stop');
    const { idx, result, text } = await page.$eval('.modal-wheel', (e) => ({ idx: Number(e.dataset.index), result: e.dataset.result, text: e.querySelector('[data-testid=wheel-result]').textContent }));
    check(`wheel spin ${k + 1}: shown result matches the segment under the pointer`, text.includes(result) && result === prizes[idx].replace(/\{([a-z0-9_]+)\}/g, (m, id) => (id === 'lb' ? '{' : id === 'rb' ? '}' : story.characters.find((c) => c.id === id)?.name ?? m)), `#${idx + 1} ${result}`);
  }
  await shot('wheel-result');
  await press('[data-testid=wheel-done]');
}
async function browseAlbum(expectFull) {
  await waitFor(() => window.__PIXELLETTER__.modal() === 'album', null, 8000, 'album open');
  const n = await page.$$eval('.slot.have', (e) => e.length);
  if (expectFull) check(`album shows ${story.album.slots}/${story.album.slots} filled slots`, n === story.album.slots, `${n}`);
  await shot('album');
  await press('[data-testid=album-slot-0]');
  await waitFor(() => window.__PIXELLETTER__.modal() === 'photo', null, 5000, 'photo open');
  const cap0 = await page.textContent('[data-testid=photo-caption]');
  await shot('album-photo');
  await press('[data-testid=photo-next]');
  const cap1 = await page.textContent('[data-testid=photo-caption]');
  check('photo viewer shows captions and next works', cap0 && cap1 && cap0 !== cap1, `${cap0} → ${cap1}`);
  await press('[data-testid=photo-close]');
  await press('[data-testid=album-continue]');
  await waitFor(() => window.__PIXELLETTER__.modal() !== 'album', null, 5000, 'album closed');
}

async function playEnding() {
  await waitFor(() => window.__PIXELLETTER__.modal() === 'ending', null, 10000, 'ending');
  await wait(2600); await shot('ending-letter');
  const letter = await page.textContent('[data-testid=end-letter]');
  check('ending letter shows the story letter text', letter.includes(story.ending.letter.split('\n').find((l) => l.trim().length > 6).replace(/\{([a-z0-9_]+)\}/g, (m, id) => (id === 'lb' ? '{' : id === 'rb' ? '}' : story.characters.find((c) => c.id === id)?.name ?? m)).slice(0, 10)));
  await press('[data-testid=end-next]');
  await wait(400); await shot('ending-pixel-transition');
  for (let i = 0; i < story.ending.scenes.length; i++) {
    await waitFor((k) => document.querySelector('.modal-ending')?.dataset.scene === String(k), i, 9000, `toon scene ${i}`);
    await wait(1300); await shot(`ending-toon-${i + 1}`);
    await press('[data-testid=toon-next]');
  }
  await waitFor(() => document.querySelector('.modal-ending')?.dataset.phase === 'final', null, 8000, 'ending final');
  await wait(1200); await shot('ending-final');
  check('ending reached with finale + after-ending buttons', await page.isVisible('[data-testid=end-restart]') && await page.isVisible('[data-testid=end-album]'));
  const s = await snap(); check('state marked ended and every step done', s.ended && s.done.length === story.steps.length, `${s.done.length}/${story.steps.length}`);
}

// ------------------------------------------------------------- main line, step by step from the story
async function runStep(st, opts) {
  const t = st.trigger;
  const goal = t.type === 'enter' ? t.target : st.scene;
  await gotoScene(goal);
  await settle();
  if (t.type === 'enter') {
    await waitFor((id) => window.__PIXELLETTER__.snapshot().done.includes(id), st.id, 8000, `enter step ${st.id}`);
  } else if (t.type === 'interact_all') {
    const done = (await snap()).partial[st.id] ?? [];
    for (const id of t.targets) {
      if (done.includes(id)) continue;
      await interact(id);
      if (!opts.dialogShot) { opts.dialogShot = true; await wait(600); await shot('dialogue'); }
      await settle();
      if (opts.stopAfterPartial) return 'paused';
    }
  } else {
    await interact(t.target);
    await settle();
    if (t.type === 'minigame') {
      const def = story.minigames[t.via];
      if (def.type === 'picture_swap') await solvePuzzle(); else await spinWheel(opts.mobile ? 1 : 2);
      await settle();
    } else if (t.type === 'album') {
      await browseAlbum(true);
      await settle();
    }
  }
  const it = story.scenes.flatMap((s) => s.interactables).find((i) => i.id === t.target);
  if (it?.action === 'ending') { await playEnding(); return 'ended'; }
  await waitFor((id) => window.__PIXELLETTER__.snapshot().done.includes(id), st.id, 10000, `step ${st.id} done`);
  await settle();
  const s = await snap();
  note(`✓ ${st.id} ${nm(st.title)}  (scene=${(await pos()).scene}, album ${s.album}/${story.album.slots}, items ${s.items.length})`);
  return 'ok';
}

/** prerequisites cannot be skipped: interacting with a later target first gives its "before" dialogue and no progress */
async function prereqCheck() {
  const s = await snap();
  const cur = story.steps.findIndex((x) => x.id === s.current);
  const here = (await pos()).scene;
  const later = story.steps.slice(cur + 1).find((x) => x.scene === here && x.trigger.target && story.scenes.find((sc) => sc.id === here).interactables.find((i) => i.id === x.trigger.target)?.before);
  if (!later) return false;
  const it = story.scenes.find((sc) => sc.id === here).interactables.find((i) => i.id === later.trigger.target);
  await interact(it.id);
  const txt = await page.textContent('[data-testid=dialog-text]');
  await wait(400); await actionKey();
  const shown = await page.textContent('[data-testid=dialog-text]');
  await shot('prereq-blocked');
  await settle();
  const after = await snap();
  check(`prerequisite enforced: "${nm(later.title)}" not completable before "${nm(story.steps[cur].title)}"`, !after.done.includes(later.id) && after.current === s.current, `dialog: ${(shown || txt || '').slice(0, 24)}…`);
  return true;
}
async function lockedExitCheck() {
  const exits = await P(() => window.__PIXELLETTER__.exits());
  const ex = exits.find((e) => e.locked);
  if (!ex) return false;
  const [x, y, w, h] = ex.rect;
  const goals = []; for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) goals.push([xx, yy]);
  // path to the zone ignoring the lock: compute from solid with the zone opened
  const scene = (await pos()).scene;
  const nb = []; for (const [gx, gy] of goals) nb.push([gx - 1, gy], [gx + 1, gy], [gx, gy - 1], [gx, gy + 1]);
  const pth = await bfs(nb);
  await walkPath(pth);
  const me = await pos();
  const g = goals.find(([gx, gy]) => Math.abs(gx - me.tx) + Math.abs(gy - me.ty) === 1) ?? goals[0];
  const dir = g[0] > me.tx ? 'right' : g[0] < me.tx ? 'left' : g[1] > me.ty ? 'down' : 'up';
  const toasts0 = await page.$$eval('[data-testid=toast]', (e) => e.length);
  await hold(dir); await wait(700); await release(dir);
  const toast = await page.$$eval('[data-testid=toast]', (e) => e.map((x) => x.textContent).join(' | '));
  await shot('locked-exit');
  const after = await pos();
  check(`locked exit "${ex.id}" blocks until its step is done`, after.scene === scene && toast.length > 0 && (await page.$$eval('[data-testid=toast]', (e) => e.length)) >= toasts0, toast.slice(-40));
  return true;
}

async function openTitle() {
  await page.goto(BASE, { waitUntil: 'load' });
  await waitFor(() => window.__PIXELLETTER__ && window.__PIXELLETTER__.modal() === 'title', null, 20000, 'title screen');
  await wait(400);
}
async function checkFont() {
  return P(() => document.fonts.check('16px GamePixel', document.title || '像素来信'));
}

// =============================================================== modes
let result = 'unknown';
try {
  await startVideo();
  await openTitle();
  await shot('title');
  check('title shows story title', (await page.textContent('[data-testid=title-text]')).length > 2);
  check('pixel CJK font loaded (no tofu fallback needed)', await checkFont());
  check('audio not started before first interaction', !(await P(() => window.__PIXELLETTER__.audio().unlocked)));
  if (MODE !== 'resume') {
    await press('[data-testid=btn-help]'); await wait(300); await shot('help'); await press('[data-testid=help-ok]');
  }
  await press('[data-testid=btn-new]');
  await waitFor(() => window.__PIXELLETTER__.player() !== null, null, 15000, 'world ready');
  const au = await P(() => window.__PIXELLETTER__.audio());
  check('audio unlocked by the first click and music playing', au.unlocked && au.musicPlaying, JSON.stringify(au));
  await wait(700);
  await settle();
  seenScenes.add((await pos()).scene); await shot(`scene-${(await pos()).scene}`);

  if (MODE === 'desktop' || MODE === 'mobile') {
    const opts = { mobile: MODE === 'mobile' };
    if (MODE === 'desktop') { await prereqCheck(); await lockedExitCheck(); }
    for (const [i, st] of story.steps.entries()) {
      if (MODE === 'desktop' && i === 1) {
        // album button + menu during play (real clicks)
        await press('[data-testid=btn-album]'); await waitFor(() => window.__PIXELLETTER__.modal() === 'album', null, 4000, 'album via HUD');
        await shot('album-early'); await press('[data-testid=album-close]');
      }
      if (MODE === 'desktop' && st.scene === 'library' && !opts.libPrereq) { opts.libPrereq = true; await gotoScene('library'); await settle(); await prereqCheck(); }
      const r = await runStep(st, opts);
      if (r === 'ended') break;
    }
    // after-ending flows
    await press('[data-testid=end-album]'); await waitFor(() => window.__PIXELLETTER__.modal() === 'album', null, 4000, 'album after ending');
    await shot('ending-album-revisit'); await press('[data-testid=album-close]');
    await press('[data-testid=end-restart]'); await waitFor(() => window.__PIXELLETTER__.modal() === 'confirm', null, 4000, 'confirm');
    await shot('ending-restart-confirm'); await press('[data-testid=confirm-cancel]');
    check('restart cancelled keeps the finished save', (await snap()).ended === true);
    if (MODE === 'mobile') {
      await press('[data-testid=end-title]');
      await waitFor(() => window.__PIXELLETTER__.modal() === 'title', null, 5000, 'back to title');
      check('title offers 继续 for the finished journey', await page.isEnabled('[data-testid=btn-continue]'));
      await shot('title-after-ending');
    } else {
      await press('[data-testid=end-restart]'); await press('[data-testid=confirm-ok]');
      await waitFor(() => window.__PIXELLETTER__.player() !== null && window.__PIXELLETTER__.snapshot().done.length === 0, null, 8000, 'restarted');
      const s = await snap(); check('confirmed restart resets progress, album and position', s.done.length === 0 && s.items.length === 0 && !s.ended && s.scene === story.start.scene);
      await settle(); await shot('after-restart');
    }
    result = 'completed';
  }

  if (MODE === 'resume') {
    // play until the first multi-target step is partly done (or half the steps)
    const opts = { stopAfterPartial: true };
    const half = Math.max(1, Math.floor(story.steps.length / 2)); let n = 0;
    for (const st of story.steps) {
      const r = await runStep(st, opts);
      if (r === 'paused' || ++n >= half) break; // gift add-on: stories without multi-target steps stop at half
    }
    // walk a few tiles so the saved position is not a spawn point
    const p0 = await pos();
    await moveAxis('x', p0.x + (p0.tx < 8 ? 24 : -24)).catch(() => {});
    await wait(2800); // autosave throttle is 2.5 s
    const before = await snap(); const pb = await pos();
    await shot('resume-before-reload');
    note(`before reload: scene=${pb.scene} pos=${pb.x},${pb.y} done=${before.done.length} partial=${JSON.stringify(before.partial)} items=${before.items.join(',')}`);
    await page.reload({ waitUntil: 'load' });
    await waitFor(() => window.__PIXELLETTER__ && window.__PIXELLETTER__.modal() === 'title', null, 20000, 'title after reload');
    check('after reload: 继续 enabled and shows chapter', await page.isEnabled('[data-testid=btn-continue]'), (await page.textContent('[data-testid=btn-continue]')).trim());
    await shot('resume-title');
    await press('[data-testid=btn-continue]');
    await waitFor(() => window.__PIXELLETTER__.player() !== null, null, 15000, 'resumed world');
    await wait(600); await settle();
    const after = await snap(); const pa = await pos();
    await shot('resume-after-continue');
    check('resume restores scene', pa.scene === pb.scene, `${pb.scene} → ${pa.scene}`);
    check('resume restores position (±2px)', Math.abs(pa.x - pb.x) <= 2 && Math.abs(pa.y - pb.y) <= 2, `${pb.x},${pb.y} → ${pa.x},${pa.y}`);
    check('resume restores completed steps, items and partial progress', JSON.stringify([after.done, after.items, after.partial]) === JSON.stringify([before.done, before.items, before.partial]));
    // continue playing two more steps after resuming
    const idx = story.steps.findIndex((s) => s.id === after.current);
    // gift add-on: short stories keep the final (ending) step out of the resume run so the menu checks stay in the world
    const more = Math.max(1, Math.min(2, story.steps.length - before.done.length - 1));
    for (const st of story.steps.slice(idx, idx + more)) await runStep(st, {});
    check(`progress continues after resume (+${more} step${more > 1 ? 's' : ''})`, (await snap()).done.length >= before.done.length + more);
    // music toggle via menu
    await (touch ? press('[data-testid=btn-menu]') : page.keyboard.press('Escape')); await wait(200);
    await waitFor(() => window.__PIXELLETTER__.modal() === 'menu', null, 4000, 'menu');
    await press('[data-testid=toggle-music]'); await wait(300);
    const off = await P(() => window.__PIXELLETTER__.audio());
    await shot('menu-music-off');
    await press('[data-testid=toggle-music]'); await wait(400);
    const on = await P(() => window.__PIXELLETTER__.audio());
    check('music toggle stops and restarts the music', !off.musicPlaying && on.musicPlaying);
    await press('[data-testid=toggle-sfx]'); await press('[data-testid=toggle-sfx]');
    // confirmed restart from the menu
    await press('[data-testid=menu-restart]');
    await waitFor(() => window.__PIXELLETTER__.modal() === 'confirm', null, 4000, 'restart confirm');
    await shot('restart-confirm');
    await press('[data-testid=confirm-cancel]');
    check('restart needs confirmation (cancel keeps progress)', (await snap()).done.length > 0);
    await press('[data-testid=menu-restart]'); await press('[data-testid=confirm-ok]');
    await waitFor(() => window.__PIXELLETTER__.player() !== null && window.__PIXELLETTER__.snapshot().done.length === 0, null, 8000, 'restarted');
    await settle();
    const r = await snap(); check('confirmed restart resets progress', r.done.length === 0 && r.items.length === 0 && r.scene === story.start.scene);
    await page.reload({ waitUntil: 'load' });
    await waitFor(() => window.__PIXELLETTER__ && window.__PIXELLETTER__.modal() === 'title', null, 20000, 'title after restart reload');
    await press('[data-testid=btn-continue]'); await waitFor(() => window.__PIXELLETTER__.player() !== null, null, 15000, 'continue after restart');
    check('after restart + reload the fresh save is what continues', (await snap()).done.length === 0);
    result = 'completed';
  }
} catch (e) {
  result = 'failed';
  note(`ERROR ${e.stack || e}`);
  await shot('failure').catch(() => {});
}
const mp4 = await stopVideo().catch((e) => { note(`video error ${e}`); return null; });
const ORIGIN_PREFIX = URLARG ? new URL(URLARG).origin + PREFIX : `http://127.0.0.1:${srv.port}${PREFIX}`;
const sameOrigin = requests.every((u) => u.startsWith(ORIGIN_PREFIX) || u.startsWith('data:') || u.startsWith('blob:'));
const benign = errors.filter((e) => !/GL Driver|GPU stall/.test(e));
if (VIDEO) checks.push({ name: 'playthrough video recorded', ok: !!mp4, detail: mp4 ? path.basename(mp4) : 'encoding failed' });
checks.push({ name: 'no console errors / page errors', ok: benign.length === 0, detail: benign.slice(0, 5).join(' | ') });
checks.push({ name: 'no failed or 4xx/5xx requests', ok: failed.length === 0, detail: failed.slice(0, 5).join(' | ') });
checks.push({ name: `all ${requests.length} requests same-origin under ${PREFIX}`, ok: sameOrigin, detail: '' });
const allOk = result === 'completed' && checks.every((c) => c.ok);
const out = { mode: MODE, prefix: PREFIX, viewport: ctxOpts.viewport, touch, browser: `chromium ${browser.version()}`, renderer: 'Phaser CANVAS (default build setting)',
  result, ok: allOk, seconds: Math.round((Date.now() - t0) / 1000), scenesVisited: [...seenScenes], checks, consoleErrors: benign, failedRequests: failed, abortedByNavigation: aborted,
  requestCount: requests.length, screenshots: shots, video: mp4 ? path.basename(mp4) : null, log };
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(out, null, 2) + '\n');
note(`${allOk ? 'ALL PASSED' : 'FAILED'} — ${checks.filter((c) => c.ok).length}/${checks.length} checks, scenes ${[...seenScenes].join(' → ')}${mp4 ? `, video ${path.basename(mp4)}` : ''}`);
await browser.close(); await srv.close();
process.exit(allOk ? 0 : 1);
