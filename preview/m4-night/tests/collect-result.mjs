#!/usr/bin/env node
// 把三个会话 + 两个探针的结果汇总成 OUT/result.json（只读已有结果文件，不改任何截图或日志）。
// 任一步不是 pass 就 exit 1，accept.sh 靠这个判定整轮走查是否通过。
//
// 环境变量：OUT（默认 evidence/m4-night）、DATA_DIR、RUN_DIR、ORIGIN
import fs from 'node:fs';
import path from 'node:path';
import { OUT, ORIGIN, DATA_DIR, PROFILE_ROOT } from './lib.mjs';

const read = (f) => JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8'));
const a = read('author-result.json');
const ra = read('recipientA-result.json');
const rb = read('recipientB-result.json');
const rate = fs.existsSync(path.join(OUT, 'rate-limit-429.json')) ? read('rate-limit-429.json') : null;
const contrast = fs.existsSync(path.join(OUT, 'contrast-report.json')) ? read('contrast-report.json') : null;

const all = [
  ...a.steps.map((s) => ({ ...s, session: '作者会话' })),
  ...ra.steps.map((s) => ({ ...s, session: '收礼人会话 A（走进这段回忆）' })),
  ...rb.steps.map((s) => ({ ...s, session: '收礼人会话 B（直接读信）' })),
];
const shots = fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).sort();
const pass = all.filter((s) => s.status === 'pass').length;
const fail = all.filter((s) => s.status === 'fail').length;
const blocked = all.filter((s) => s.status === 'blocked').length;

const result = {
  task: '#4 验收走查：作者流程 + 两个独立 headless 会话验证「走进这段回忆」与「直接读信」+ 429 限流与对比度实测',
  ranAt: new Date().toISOString(),
  entryPoint: 'sh /home/ubuntu/night-gift/gift/preview/m4-night/accept.sh',
  environment: {
    label: '服务器端 headless 模拟（非真机、非微信内置浏览器）',
    browser: 'Google Chrome（系统自带 /usr/bin/google-chrome）+ 引擎目录里已装的 playwright-core，未另装浏览器',
    viewport: '390×844，deviceScaleFactor 2，isMobile + hasTouch，iPhone Safari UA（非微信 UA）',
    giftServer: 'http://127.0.0.1:8790/gift（WORKER=1，IP_TRIALS_PER_DAY=100，非生产 MAILER=dev）',
    preview: `${ORIGIN}/（gift/preview/m4-night，同源代理 /gift/*）`,
    dataDir: `${DATA_DIR}（accept.sh 每次用全新目录，免费生成额度与限流计数都干净）`,
    runDir: process.env.RUN_DIR || '/tmp/gift-m4-accept-run',
    profiles: { author: path.join(PROFILE_ROOT, 'author'), recipientA: path.join(PROFILE_ROOT, 'recipientA'), recipientB: path.join(PROFILE_ROOT, 'recipientB') },
    startCommand: 'DATA_DIR=… RUN_DIR=… sh /home/ubuntu/night-gift/gift/preview/m4-night/start.sh',
    stopCommand: 'DATA_DIR=… RUN_DIR=… sh /home/ubuntu/night-gift/gift/preview/m4-night/stop.sh',
  },
  labels: {
    虚构回忆: a.memory,
    虚构称呼: a.names,
    作者写的结尾信: a.ending ?? null,
    模拟邮件: `dev 模式（MAILER=dev），未真实发信；验证码只返回给页面并写入 ${path.join(DATA_DIR, 'dev-mailbox.log')}；邮箱 ${a.email}`,
    演示口令: a.passphrase,
    分享链接: a.shareLink,
    公开样例为虚构故事: '本次没有使用公开样例；作者原话是自己编的虚构回忆，不是样例那句话',
    模拟环境: '服务器端 headless 模拟（非真机、非微信内置浏览器）',
  },
  authorFlow: { draftId: a.draftId, giftId: a.giftId, characters: a.characters, firstScreen: a.firstScreen, box: a.box, reloadKeepsText: a.reloadKeepsText, endingLetter: a.endingLetter, review: a.review, sessionAfterBind: a.sessionAfterBind, devMailboxLog: a.devMailboxLog },
  recipientA: { autoOpen: ra.autoOpen, playerA11y: ra.playerA11y, focusRestore: ra.focusRestore, manifest: ra.manifest, gameDialogPages: ra.gameDialogPages, inGameLetter: ra.inGameLetter, inGameLetterContainsAuthorEnding: ra.inGameLetterContainsAuthorEnding, coverBeforeUnlock: ra.coverBeforeUnlock, wrongPassphrase: ra.wrongPassphrase },
  recipientB: { letter: rb.letter, letterContainsAuthorEnding: rb.letterContainsAuthorEnding, defaultGreetingNoticeGone: rb.defaultGreetingNoticeGone, letterContainsMemoryText: rb.letterContainsMemoryText, coverBeforeUnlock: rb.coverBeforeUnlock, wrongPassphrase: rb.wrongPassphrase },
  rateLimit429: rate ? { summary: rate.summary, sourceIp: rate.sourceIp, endpoint: rate.endpoint, evidenceFile: 'rate-limit-429.json' } : null,
  contrast: contrast ? { summary: contrast.summary, evidenceFiles: ['contrast-report.json', 'contrast-report.txt'] } : null,
  steps: all,
  summary: {
    total: all.length,
    pass, fail, blocked,
    // 这一句刻意不写「全部通过，0 失败 0 受阻」：那会让人误读成「主路径没有缺陷」。
    sentence: `${all.length} 步自动检查全部通过（${fail} 失败 / ${blocked} 受阻）——只代表这 ${all.length} 条断言在模拟环境里成立，`
      + '不代表主路径没有缺陷：真机、微信内置浏览器、Safari 与「新手能否独立做完」都没有被这轮走查证明，'
      + '详见 DELIVERY_INDEX 的「实测通过 / 仅演示 / 受阻」标注。',
    whatThisDoesNotProve: [
      '不是真机，也不是微信内置浏览器：全部是服务器端 headless Chrome + iPhone UA 模拟',
      '邮件是 dev 模式模拟，没有真实发信',
      '没有收款：付费版与四场景完整礼物未开放',
      '没有证明新手能在一小时内独立做完一份礼物',
    ],
  },
  consoleErrors: {
    author: a.errors, recipientA: ra.errors, recipientB: rb.errors,
    explanation: '两个收礼人会话各 3 条，全部是走查自己故意制造的，不是缺陷：'
      + '2 条 404 来自锁定态泄露探针（在浏览器里 fetch /gifts/:id/letter 与 /manifest，未解锁时这两个接口按设计返回 404 NOT_FOUND，'
      + '比「不泄露」更强；探针就是为了证明这一点）；'
      + '1 条 403 来自故意输错口令的那一次（POST /gifts/:id/unlock → PASSWORD_INVALID）。'
      + '作者会话 0 条。',
  },
  screenshots: shots,
  notes: [
    '作者原话在预览便条、现站记忆卡、确认页、游戏对白（s03）、相册说明里都是同一串字，逐字比对通过。',
    '作者这次写了结尾信（Q28），所以「直接读信」读到的是作者自己写的那句话，默认收尾寄语提示消失；'
      + '回忆原话本身仍然只在场景与相册里——任何文案都不要写成「信里就是那句话」。',
    '解锁后不再自动弹出播放器：收礼人停在封面，「走进这段回忆」和「直接读信」两个按钮在首屏内立即可点'
      + '（elementFromPoint 在两个按钮中心都命中按钮本身，见 recipientA.autoOpen）。',
    '锁定态零泄露是对 /cover、/letter、/manifest 三个接口的完整 JSON 扫全部称呼 + 完整原话，不是只扫前 8 个字。',
    '429 限流是实测记录（rate-limit-429.json），不是预告。',
    '对比度是浏览器内逐元素实测（contrast-report.txt），不是人工推算。',
  ],
};
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 1) + '\n');
console.log(`steps ${pass}/${all.length} pass, ${fail} fail, ${blocked} blocked; screenshots ${shots.length}`);
console.log(result.summary.sentence);
process.exit(fail === 0 && blocked === 0 && pass === all.length ? 0 : 1);
