# CHANGES-night｜2026-12-09 夜间优化（第 1 轮）改动清单

本文件只记录**本轮对 `gift/` 现站源码的改动**（文件 | 改动 | 原因）。格式与 `gift/CHANGES.md` 一致。
未列入本文件的现站文件本轮没有动过。`node_modules/` 与构建产物没有加入版本管理（`.gitignore` 已覆盖 `node_modules/`、`__pycache__/`、`*.pyc`、`engine/pixel-letter-studio/out/*/dist/`）。

本轮两位队友各写了一份原始清单，合并在此：
- `gift/changes-night/funnel.md`（漏斗口径落地）
- `gift/changes-night/path.md`（收礼人侧缺陷修复 + 一条命令验收走查）

---

## 一、漏斗口径落地（`funnel`）

评审扣分：M4「漏斗只有诊断没有实现」-21。rubric 要求「『写下第一句』『拿到可发送链接』『收礼人首次开始玩/直接读信』都有事件；带 variant；按作品去重、首次标记、7 天窗口；有导出方式（本地实现 + 测试）」。

| 文件 | 改动 | 原因 |
|---|---|---|
| `packages/gift-contract/index.mjs` | `EVENT_NAMES` 增加 `first_sentence_written`、`share_link_ready`；`EVENT_FIELDS` 增加 `variant`、`variantForced`；`SERVER_ONLY_EVENTS` 增加 `share_link_ready`。`CONTRACT_VERSION` 保持 `gift-contract/1.1.0` 不变 | 漏斗第 2 步「写下第一句」与第 3 步「拿到可发送链接」此前没有任何事件；分组必须落库才能按 A/B 拆；`share_link_ready` 只允许服务端写，客户端信标会丢 |
| `apps/api/src/repo/sqlite.mjs` | 追加第 4 条迁移：`events` 增加可空列 `variant`、`variant_forced`，并建 `events(name, occurred_at)`、`events(gift_id)` 索引；`insertEvent` 写入这两列；新增 `giftOwners()`（一次取全部作品的 owner） | 事件表原本没有 variant 列；漏斗要剔除作者自测（`events.actor_id = gifts.owner_id`），逐行单查会把数据库打满 |
| `apps/api/src/config.mjs` | 新增 `num()` 解析器；新增 5 个环境变量开关，默认值与今天完全一致：`OTP_IP_PER_HOUR`=10、`ANON_SESSIONS_PER_IP_HOUR`=60、`UNLOCK_IP_PER_10MIN`=8、`UNLOCK_GIFT_PER_HOUR`=60、`EVENTS_PER_IP_MIN`=120 | 这 5 个限额原来是 `api.mjs` 里的字面量，30 人测试要临时调高时只能改代码 |
| `apps/api/src/api.mjs` | 5 处 `rate(...)` 改读 `config.*`；`POST /events/batch` 规范化 `variant`（单字母转大写，否则置空）与 `variantForced`（布尔）；`POST /gifts/:id/share` 与 `POST /gifts/:id/publish`（仅当 `enableShare === true`）在服务端写 `share_link_ready`；新增 `GET /ops/events` 与 `GET /ops/funnel`（都要运营令牌）以及模块级 `funnel()`、`eventView` | 漏斗第 3 步要可靠（服务端事件）；原始事件此前只能直读数据库；`metrics()` 按会话计数、无作者排除、无首次标记、无 7 天窗口，无法回答「多少份作品被收礼人打开」。`metrics()` 与 `GET /ops/metrics` 一行未改 |
| `apps/web/public/js/core.js` | `track()` 为每条事件附加 `variant`（读 `localStorage['gift:ab-variant']`，缺失时 50/50 随机一次并持久化；`?variant=A\|B` 强制并额外发 `variantForced: true`） | 实验准备.md §1.5：首次访问随机一次、之后按浏览器稳定；不能从 `actorId` 派生（绑定邮箱会合并身份导致分组翻转） |
| `apps/web/public/js/create.js` | `#detail` 的 `input` 监听里，第一次变为非空时发一条 `first_sentence_written`（`contentKind: 'custom_free'`，页面内只发一次，不带任何原话） | 漏斗第 2 步「写下第一句」此前完全没有事件 |
| `tests/api/api-suite.mjs` | 新增 17 条 `check('funnel', ...)`：第一句事件可经 `/ops/events` 读回、variant 落库与过滤、强制行可区分、`share_link_ready` 服务端写入且伪造副本被丢弃、同一作品多会话只计一次、作者自测被剔除、7 天窗口外不计、`windowDays=0`、导出形状与 limit 上限、5 个限流开关的默认值。原有检查一字未改 | 评审要求「本地实现 + 测试」 |

### 口径说明（写进 `/ops/funnel` 的 `notes`）

- 7 天窗口起点 = 该作品自己的 `share_link_ready.occurred_at`（实验准备.md §3.4 建议的口径，需负责人确认；不是「链接实际发出时刻」）。
- 第 4 步按作品去重，只留最早一次 `play_started` / `letter_read_direct`；剔除作者自测、公开样例、内部测试、强制 variant、窗口外、同一作品的后续会话，剔除数量与原因在 `excluded` 里。
- 第 3、4 步按作品分组，分组取该作品最早一条带 `variant` 的非强制客户端事件；服务端事件本身不带 `variant`。
- 事件里没有原话、昵称、链接或口令；导出与漏斗都不返回它们。

### 迁移与兼容

- 第 4 条迁移是纯追加、可空；旧库升级后 `dbSchema` 变 4，历史事件行 `variant` 为 NULL，漏斗里归到 `unassigned`。
- `tests/release/rollback-compat.mjs:31` 断言 `dbSchema === 2`，在本轮之前就已过期（仓库基线为 v3）；本轮没有改它。

---

## 二、收礼人侧缺陷修复 + 一条命令验收走查（`path`）

评审扣分：M1「解锁后播放器自动弹出」-8、「H1 对比度仅 3.45:1」-7、「播放器浮层无 aria-modal」-2、「预览页刷新丢原话」-3；M2「没有一条命令入口」-13、「游戏内走查靠盲点画布」-3、「泄露探针只扫前 8 个字」-2、「429 无限流实测记录」-3、「汇总句易被误读」-1。

### 源码

| 文件 | 改动 | 原因 |
|---|---|---|
| `apps/web/public/js/works.js` | `#unlock` 提交成功分支由 `open(nv)` 改成 `if (c.isOwner) open(nv)` | 评审实测 `autoOpenedPlayer=true`、`autoOpenBlocksChoice=true`：收礼人解锁后整屏被播放器盖住，必须先手动关掉才能在「走进这段回忆」和「直接读信」之间选，rubric 明文禁止。作者自己解锁时仍然自动打开预览，行为不变 |
| `apps/web/public/js/home.js` | `openPlayer()`：浮层加 `aria-modal="true"`；打开后把焦点移到「关闭」按钮；`close()` 里把焦点还给打开它的那个元素（元素已不在文档里就跳过） | 整屏浮层是模态的，但此前只有 `role="dialog"` + `aria-label`，键盘与读屏用户感知不到自己被挡住，焦点也会掉回 `body` |
| `preview/m4-night/css/preview.css` | 新增 `:root[data-palette="light"] { --px-p: #2f5fd0 }`；`.m4-foot p` 由 `var(--px-k)` 改成 `var(--px-on-p)`；新增 `.m4-restored` 样式 | 现站浅色档页面底色 `#4f86f7` 上放白字只有 3.45:1，H1 与步骤标题都压在页面底色上。只在预览自己的样式表里压深（现站 `site.css` 不动），白字升到 5.72:1；页脚原本是深色字压在底色上，底色压深后会掉到约 3.0:1，所以跟着换成亮字 |
| `preview/m4-night/js/preview.js` | 新增 `m4:draft-text` 的 sessionStorage 镜像：每次 `input` 写入、加载时原样回填并插入提示「已恢复你刚才写的原话」、handoff 核对成功后清除 | 评审实测 `previewReloadKeepsText=false`：作者写了原话还没点「带这句原话继续做」就刷新，整段丢失且无任何提示。首屏文案（H1、条件列表、两个按钮、subnote）一个字都没动 |
| `preview/m4-night/index.html` | `meta[name=theme-color]` 由 `#4f86f7` 改成 `#2f5fd0` | 与预览里压深后的页面底色保持一致（浏览器地址栏/状态栏颜色），不改任何文案 |

### 验收走查

| 文件 | 改动 | 原因 |
|---|---|---|
| `preview/m4-night/accept.sh` | 新增：一条命令跑完 start（全新 `DATA_DIR`/`RUN_DIR`）→ 作者 → 收礼人 A → 收礼人 B → 429 探针 → 对比度 → 汇总 → stop；`trap` 保证任何退出路径都停服务并确认 8790/8791 空闲；任一步不是 pass 就 `exit 1`；开跑前先确认两个端口空闲，端口被占就拒绝启动、不杀任何不是自己起的进程 | 评审最大扣分项（-13）：三个脚本散在 `evidence/` 下、硬编码路径、必须手工串四步，文档里也没写怎么跑 |
| `preview/m4-night/tests/lib.mjs` | 新增：共用的 `OUT`/`ORIGIN`/`PROFILE`/`PLAYWRIGHT`/`CHROME`/`DATA_DIR` 环境变量与默认值、截图、步骤记录、浏览器启动 | 三个脚本原本各自硬编码证据目录、user-data-dir 和 playwright 路径 |
| `preview/m4-night/tests/drive-author.mjs` | 从 `evidence/m4-night/` 挪过来并参数化；新增 A3「写完没点继续就刷新，原话还在」、A7「作者自己写结尾信（Q28 `#ending`）」、A10 里核对确认页结尾信标记为「你写的」；任一步非 pass 则 `exit 1` | 评审发现作者写了结尾信后「直接读信」就是作者自己的话、默认寄语提示消失，而旧走查从不写结尾信；刷新丢原话与 aria-modal 也需要走查里有对应断言 |
| `preview/m4-night/tests/drive-recipient.mjs` | 从 `evidence/m4-night/` 挪过来并参数化；锁定态泄露探针改为对 `/cover`、`/letter`、`/manifest` 三个接口的**完整 JSON** 扫全部称呼 + 完整原话（原来是 `MEMORY.slice(0,8)`）；新增 R3 的 `autoOpenedPlayer` / `autoOpenBlocksChoice` / `elementFromPoint` 实测、R5 的 `role`/`aria-modal`/焦点实测、R12 的关闭后焦点还原实测；R4 改为先读 manifest 的 `story.steps[i].lines[j].text` 与 `album.images[0].caption` 再断言，R9 拿游戏里读到的对白页与 manifest 写死的那一句逐字比对，R9 的场景切换改为等探针报告的场景 id 变化；B 会话新增 R6「直接读信读到的是作者自己写的结尾信、默认寄语提示消失」 | 评审三项：泄露探针只扫前 8 个字（-2）；游戏内走查靠盲点画布、对时序敏感（-3）；解锁后自动弹窗与 aria-modal 需要实测证据而不是叙述 |
| `preview/m4-night/tests/collect-result.mjs` | 从 `evidence/m4-night/` 挪过来并参数化；汇总句不再写「N 步全部通过，0 失败 0 受阻」，改成显式写出「只代表这 N 条断言在模拟环境里成立，不代表主路径没有缺陷」并附 `whatThisDoesNotProve`；任一步非 pass 则 `exit 1` | 评审指出「全部通过」与同表「真机受阻」并列时容易被读成「主路径无缺陷」（-1） |
| `preview/m4-night/tests/probe-rate-limit.mjs` | 新增：同一来源连续请求 `POST /auth/email/start`，逐次记录 HTTP 状态、错误码与 `Retry-After`；用自带 `X-Forwarded-For`（203.0.113.7）与作者会话的来源隔离，每次换邮箱以只测 `otp-ip` 这一条 | 评审复现流程时真实撞上 429，但验收证据里只有预告没有实测记录（-3） |
| `preview/m4-night/tests/measure-contrast.mjs` | 新增：390×844 下遍历每个可见文字节点，向上找到第一个不透明背景算出实际前景/背景与 WCAG 对比度，输出逐元素表格 | 评审要求「提高 H1 与步骤标题对比度且不让页面上任何其他文字掉到 4.5:1 以下」并给出实测证据，而不是人工推算 |
| `evidence/m4-night/` | 删除旧的 25 张截图、7 个结果 JSON、`run.log` 和三个已挪走的 `.mjs`，用 `accept.sh` 整轮重跑重新生成（27 张截图 + 8 个 JSON/TXT + `run.log`） | 证据必须与修好的代码一致；旧的「解锁后自动弹出播放器」截图已经不能代表现状 |

### 现有 e2e（原本依赖自动弹出行为）

| 文件 | 改动 | 原因 |
|---|---|---|
| `tests/e2e/web-flow.mjs` | 收礼人解锁后先等 `[data-testid=gift-start]`，断言没有 `.player iframe`，再点「走进这段回忆」然后才 `waitPlayer` | 自动弹出行为改掉后，原来的「解锁即等播放器」会一直等不到元素 |
| `tests/e2e/r04-flow.mjs` | 同上：解锁后等 `gift-start`、断言无浮层、点按钮，再进 `playGive` | 同上 |
| `tests/e2e/payment-ui.mjs` | 同上：解锁后等 `gift-start`、断言无浮层、点按钮，再等 `.player iframe` | 同上 |

> 这三个脚本在本机**改动前后都跑不到收礼人那一步**：它们引用的 `new-start` / `plan-summary` / `plan-confirm` / `review-plan` / `cta-create-m` / `gh-action` / `btn-open` / `gift-cover` / `keep-quote` / `end-next` 在当前 `apps/web/public/js/` 与 `engine/bundle/pls-gift-1.2.0/` 里都不存在（对应的是旧的制作流程与 `pls-gift-1.1.0` 播放器）。这是本轮之前就有的过期，不是本轮引入的；本轮只把它们「解锁后」的写法改对，没有、也无法在本机把它们跑绿。

---

## 三、没有改、但需要知道的事

- `apps/web/public/css/site.css`、`pixel-extra.css`：**没有改**。对比度问题只在预览自己的 `preview.css` 里压深令牌解决，现站浅色档页面的 H1 仍是 3.45:1。改现站需要全站浅色档逐页复核对比度，本轮没有做。
- `tests/release/rollback-compat.mjs:31` 断言 `dbSchema === 2`，在本轮之前就已过期（基线 v3，现在 v4）。
- 本轮所有改动**没有 push、没有部署、没有对外发布**。
