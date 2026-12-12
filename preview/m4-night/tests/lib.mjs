// 验收走查共用的小工具：路径、浏览器、截图、步骤记录。
// 三个驱动脚本（drive-author / drive-recipient / collect-result）与两个探针都从这里取默认值，
// 这样 accept.sh 只需要改环境变量，不需要改脚本里的硬编码。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PREVIEW_DIR = path.resolve(HERE, '..');
export const GIFT_ROOT = path.resolve(PREVIEW_DIR, '../..');
export const WORKSPACE = path.resolve(GIFT_ROOT, '..');

/** 证据目录：默认写回 evidence/m4-night/，accept.sh 会用 OUT= 覆盖成临时目录再拷回去 */
export const OUT = path.resolve(process.env.OUT || path.join(WORKSPACE, 'evidence/m4-night'));
/** 预览入口（同源代理 /gift/*） */
export const ORIGIN = process.env.ORIGIN || `http://127.0.0.1:${process.env.PREVIEW_PORT || 8791}`;
/** gift 服务直连地址（只给不需要同源 Cookie 的探针用） */
export const GIFT_ORIGIN = process.env.GIFT_ORIGIN || `http://127.0.0.1:${process.env.GIFT_PORT || 8790}`;
/** Chrome user-data-dir 的父目录；每个会话用自己的子目录，保证收礼人没有作者 Cookie */
export const PROFILE_ROOT = process.env.PROFILE || '/tmp/gift-m4-accept-chrome';
/** playwright-core 已经装在引擎目录里，不要另装 */
export const PLAYWRIGHT = process.env.PLAYWRIGHT || path.join(GIFT_ROOT, 'engine/pixel-letter-studio/node_modules/playwright-core/index.mjs');
export const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
/** gift 服务的数据目录（dev 模式邮箱验证码写在这里） */
export const DATA_DIR = process.env.DATA_DIR || '/tmp/gift-m4-accept-data';

export const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
export const VIEWPORT = { width: 390, height: 844 };

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function loadChromium() {
  const mod = await import(pathToFileURL(PLAYWRIGHT).href);
  return mod.chromium;
}

export function makeRecorder() {
  const t0 = Date.now();
  const log = [];
  const steps = [];
  const errors = [];
  const note = (m) => { const l = `[${new Date().toISOString()}] [+${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`; log.push(l); console.log(l); };
  const record = (id, title, status, noteText, evidence = []) => {
    steps.push({ id, title, status, note: noteText, evidence });
    note(`${status.toUpperCase()} ${id} ${title} — ${noteText}${evidence.length ? ` [${evidence.join(', ')}]` : ''}`);
  };
  let shotN = 0;
  let shotTag = '';
  const setShotBase = (n, tag = '') => { shotN = n; shotTag = tag; };
  async function shot(page, name) {
    const f = `${String(++shotN).padStart(2, '0')}-${shotTag}${name}.png`;
    await page.screenshot({ path: path.join(OUT, f) });
    note(`screenshot ${f}`);
    return f;
  }
  const finish = (file, result) => {
    result.errors = errors;
    result.steps = steps;
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, file), JSON.stringify(result, null, 1) + '\n');
    fs.appendFileSync(path.join(OUT, 'run.log'), log.join('\n') + '\n');
  };
  return { t0, log, steps, errors, note, record, shot, setShotBase, finish };
}

export async function launch(chromium, profileDir) {
  fs.rmSync(profileDir, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profileDir, {
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
    viewport: VIEWPORT, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA,
  });
  const page = ctx.pages()[0] ?? await ctx.newPage();
  page.setDefaultTimeout(30000);
  return { ctx, page };
}
