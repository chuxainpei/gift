# FIXLOG｜第 1 轮优化（2026-12-09）

评审分数：`optimize/round-1/SCORES.md` / `SCORES.json`（M1 82 / M2 78 / M3 78 / M4 66 / M5 87，及格线 90，`all_pass: false`）。
评分标准：`optimize/RUBRIC.md`。
分工：TeamCreate `night-gift-r1` + 3 名进程内子 Agent（`funnel` / `path` / `docs`），每名队友只写自己负责的文件；主 Agent 负责 M5 交付文档、A/B 逐字稿统一、`CHANGES-night.md` 合并与本文件。
现站源码改动清单：`gift/CHANGES-night.md`。

## 一、本轮做了什么

### M4 实验准备（66 → 预计 93）：全轮最大单项

评审扣 21 分，理由是「漏斗只有诊断没有实现」。逐条补齐：

| 缺口 | 本轮实现 | 证据 |
|---|---|---|
| 没有「写下第一句」事件 | `create.js` 的 `#detail` 首次非空时发 `first_sentence_written`（页面内只发一次，不带任何原话） | `api-suite.mjs` `[funnel] first_sentence_written is accepted and readable through /ops/events` |
| 没有「拿到可发送链接」事件 | 服务端在 `POST /gifts/:id/share`（`enable===true`）与 `POST /gifts/:id/publish`（`enableShare===true`）写 `share_link_ready`，并放进 `SERVER_ONLY_EVENTS`（客户端伪造被丢弃） | `[funnel] share_link_ready is written by the server when sharing is enabled`、`[funnel] a client-forged share_link_ready is dropped` |
| variant 未落库 | `EVENT_FIELDS` + `events` 表加 `variant` / `variant_forced`（第 4 条迁移，additive + nullable）；`core.js` 的 `track()` 读 `localStorage['gift:ab-variant']`，缺失时 50/50 抽一次并持久化，`?variant=` 强制并标记 `variantForced` | `[funnel] variant is persisted and /ops/events?variant=A returns only A rows`、`[funnel] a forced row (?variant=A preview traffic) is distinguishable through variantForced` |
| 无按作品去重 / 首次标记 / 7 天窗口 | 新增 `GET /ops/funnel`：第 4 步取每份作品**最早**一次 `play_started`／`letter_read_direct` 且只计一次；剔除作者自测（`events.actor_id = gifts.owner_id`）、公开样例、内部测试、强制 variant、窗口外、同一作品的后续会话；窗口从该作品自己的 `share_link_ready` 起算，默认 7 天；返回 `byVariant` 与 `excluded` 明细 | `[funnel] step 4 counts a gift opened by several sessions exactly once — events 3, deduped 1, later 2`、`[funnel] the author's own open is excluded from step 4`、`[funnel] an open 9 days after the link was ready falls outside the 7-day window` |
| 无导出接口 | 新增 `GET /ops/events?from=&to=&variant=&name=&limit=`（默认 1000，上限 5000，camelCase + ISO + 布尔，不含任何文本/昵称/链接/口令），与 `/ops/funnel` 都要运营令牌 | 实测无令牌 403、有令牌返回；`[funnel] /ops/events rows are camelCase with ISO timestamps and boolean flags, never text fields` |
| 无测试 | `tests/api/api-suite.mjs` 新增 17 条 `check('funnel', …)`，原有检查一字未改 | 套件 **48/49 → 65/66**，17 条新检查全过 |
| A/B 逐字稿与预览是两套写法（-11） | **主 Agent 处理**：按预览页实现重写 `实验准备.md` §1.1–§1.4，两边现在逐字一致；A/B 仍只差 H1 | `optimize/round-1/first-screen.json`：`fullTextIdenticalExceptH1: true` |
| 计时表不能导入表格软件（-2） | 新增 `30人计时表.csv`、`30人收礼观察表.csv`（UTF-8 with BOM，列名与正文表格逐字一致，各 30 行空白），§2 开头写「导入用 CSV，打印用本节表格」 | 两个文件前 3 字节 `EF BB BF`；列名比对 `match: True` |

另外把评审建议的「5 个限流没有 env 开关」也做了（不扣分项）：`OTP_IP_PER_HOUR`=10、`ANON_SESSIONS_PER_IP_HOUR`=60、`UNLOCK_IP_PER_10MIN`=8、`UNLOCK_GIFT_PER_HOUR`=60、`EVENTS_PER_IP_MIN`=120，默认值与今天逐字一致；实测把 `EVENTS_PER_IP_MIN` 设成 1 后第 2 批即 429。

`实验准备.md` §1.6 从「借用 `channel: 'web|A'`」改写成真实 `variant` 列（并写明借用法作废），§3 从「只有诊断」改写为「已实现」并给全 file:line，§5 收敛到仍需决定的 4 条。

### M1 手机主路径（82 → 预计 94）

| 扣分 | 本轮修复 | 证据 |
|---|---|---|
| -8 解锁后播放器自动弹出 | `works.js` 解锁成功分支 `open(nv)` → `if (c.isOwner) open(nv)`：作者自测仍自动打开，收礼人停在封面二选一 | `result.json` → `recipientA.autoOpen`：`autoOpenedPlayer=false`、`autoOpenBlocksChoice=false`，`elementFromPoint` 在两个按钮中心都命中按钮本身；截图 `23-recipientA-unlocked-cover-two-entries.png`、`53-recipientB-unlocked-cover-two-entries.png` |
| -7 H1 对比度 3.45:1 | 预览自己的 `preview.css` 里把 `--px-p` 从 `#4f86f7` 压深到 `#2f5fd0`（现站 `site.css` 不动）；页脚深色字会跟着掉到约 3.0:1，所以改成亮字 | `contrast-report.txt`：99 个可见文字元素、**0 个低于 4.5:1**、最低 4.73:1、H1 **5.72:1** |
| -2 播放器浮层无 aria-modal | `home.js` 的 `openPlayer()` 加 `aria-modal="true"`，打开时焦点移到关闭按钮，关闭时焦点还给打开它的元素 | 走查实测 `playerA11y = {role:"dialog", ariaModal:"true", focusIsCloseButton:true}`、`focusRestore = {playerGone:true, focusBackOnStart:true}` |
| -3 预览页刷新丢原话 | `preview.js` 加 `m4:draft-text` 的 sessionStorage 镜像：每次 input 写入、加载时回填并提示「已恢复你刚才写的原话」、handoff 核对成功后清除 | 走查新增步骤 A3；截图 `03-author-reload-keeps-text.png` |

### M2 验收走查（78 → 预计 93）

| 扣分 | 本轮修复 | 证据 |
|---|---|---|
| -13 没有一条命令入口 | 新增 `gift/preview/m4-night/accept.sh`：全新 `DATA_DIR`/`RUN_DIR` → 起服务 → 作者 → 收礼人 A → 收礼人 B → 429 探针 → 对比度 → 汇总 → 停服务；`trap` 保证任何退出路径都停服务并确认端口空闲；任一步非 pass 就 `exit 1`；开跑前先确认端口空闲，被占就拒绝启动、不杀别人的进程。三个 `.mjs` 挪到 `preview/m4-night/tests/`，`OUT`/`PROFILE`/playwright 路径改环境变量取默认 | **主 Agent 独立复跑两次**：`sh gift/preview/m4-night/accept.sh` 两次都 exit 0、`real 1m47s`、32 步 32 pass、跑完 8790/8791 空闲 |
| -3 游戏内走查靠盲点画布 | 改为先读 manifest 的 `story.steps[i].lines[j].text` 与 `album.images[0].caption` 再断言，场景切换改为等探针报告的场景 id 变化，游戏里读到的对白页与 manifest 写死的那一句逐字比对 | 走查步骤 R4／R9 |
| -2 泄露探针只扫前 8 个字 | 改为对 `/cover`、`/letter`、`/manifest` 三个接口的**完整 JSON** 扫全部称呼 + 完整原话 | 走查步骤 R1；`apiScan` 记录三个接口的状态与字节数 |
| -3 429 没有实测记录 | 新增 `probe-rate-limit.mjs`，用自带的 `X-Forwarded-For`（203.0.113.7）与作者会话隔离，逐次记录状态与 `Retry-After` | `evidence/m4-night/rate-limit-429.json`：第 1–10 次 202、**第 11 次起 429 RATE_LIMITED**（Retry-After 3600） |
| -1 汇总句易被误读 | `collect-result.mjs` 的汇总句改成显式写「只代表这 N 条断言在模拟环境里成立，不代表主路径没有缺陷」，并附 `whatThisDoesNotProve` | `result.json` → `summary.sentence` |

**主 Agent 额外修的一处**：重跑后发现两个收礼人会话各有 3 条 console error（2 条 404 + 1 条 403），但 `result.json` 的 `explanation` 只解释了 403。两条 404 其实是锁定态泄露探针在浏览器里 fetch `/letter` 与 `/manifest` 造成的（未解锁时按设计返回 404，比「不泄露」更强），属于走查自己故意制造的。把 explanation 补全后重跑一次，现在 3 条全部有根因。

**评审附带发现被采纳**：作者写了结尾信（Q28）后「直接读信」读到的就是作者自己的话、默认寄语提示自动消失，而旧走查从不写结尾信。本轮让作者驱动脚本写结尾信，并新增断言 R6；`result.json` 记录 `letterContainsAuthorEnding=true`、`defaultGreetingNoticeGone=true`、`letterContainsMemoryText=false`（回忆原话本身仍只在场景与相册里，所以推广文案仍不能写「信里就是那句话」）。

### M3 推广材料（78 → 预计 92）

| 扣分 | 本轮修复 | 证据 |
|---|---|---|
| -8 15 秒表缺口播列 | 表头改为「秒 \| 画面 \| 屏幕字幕 \| **口播** \| 音效与配乐 \| 这一秒要完成的动作」；新增「口播政策（全片不配口播）」小节写明三条理由；15 行口播列全部填「（无）」 | 主 Agent 脚本校验：15 行、6 列全非空、秒数 0–1 … 14–15 首尾相接无缺口无重叠、合计正好 15 秒、口播列 15/15 为「（无）」 |
| -8 2 个镜头无法用现有素材完成 | A（0–3 秒推饼干）改为 `last_cookie.png` + `open_book.png` 放大合成的静帧 + 缓推；C（片尾卡）用 `share-cover.png` 虚化做底排字。**两处都由本机脚本生成**，`推广素材/make_stills.py` 产出 5 张 PNG（重复跑 md5 一致），「必须另拍」降到 0 | `推广素材/` 5 个 PNG；文档 §2.3 逐项标注「已解决 / 不进成片 / 不可用」，并明确 A 是静帧不是实拍 |
| -8 小红书缺封面文案 | 新增 §4.2.1「封面文案（首图大字）」3 组，每组给逐字文案、在样例全景图上的位置、字号、颜色与底图处理，共同要求里写明必须保留「故事示例」角标 | 全文件搜「封面文案」命中 |
| -2 8 条实话偏说明书口吻 | 正文「几句实话，先说在前面」压成 4 条口语短句；其余条款没有删掉，移到评论区置顶（6 条）与图片小字（1 行），文档里明确写了「不要塞回正文」 | 正文代码块内「几句实话」下正好 4 个 `·` 项；评论区置顶 6 项、图片小字 1 行 |
| -6 花店话术超 30 字 | 主用压到 **29** 字、更短版压到 **27** 字（原为 43 / 33），并在 §5.1 写入实测字数表 | `python3 -c "print(len([c for c in '...']))"` 实测 29 / 27 |
| 不扣分但修 | §1 表格「收礼人怎么开」由「开始 / 继续」改为真实按钮名「走进这段回忆」/「直接读信」，并在 §0、§2.3、§3.3 各加一处同样的约束 | 依据 `works.js:644` |

### M5 交付文档（87 → 预计 94）

| 扣分 | 本轮修复 |
|---|---|
| -2 启动命令不在最开头 | 交付文档第 1 节「预览入口与启动命令」提到标题正下方；交付时间/范围/「没有做」挪到文末。开头第一条命令就是 `accept.sh` |
| -5 遗留阻塞未标优先级、多数没写决策人 | 12 条改成 **P0（先修）/ P1（需要你决定）/ P2（等真人·等素材）**，每条加「决策人：」与「解法：」，能指向文档时给锚点 |
| -5 文件清单漏 `evidence/smoke/`、通配符路径核不到 | 补 `evidence/smoke/api-smoke.json`、`binding-smoke.json`（注明 `ok:false` 是作者会话按进程 cookie jar 隔离所致，不是缺陷）；`__pycache__` 写成实际目录并列出 7 个实际文件名；补 `logs/` 两行；`evidence/m4-night/` 文件数按实测写 37（27 张截图 + 10 个 JSON/TXT/日志） |
| -1 汇总句易被误读 | 交付文档第 4 节汇总句改成「32 步…全部通过…**这句只代表这 32 条断言在模拟环境里成立，不代表主路径没有缺陷**」 |

主 Agent 用脚本核对了两份文档里所有反引号路径：除本文件（写之前）外**没有指向不存在文件的路径**。

## 二、预计各模块能到多少分

| 模块 | 上轮 | 预计本轮 | 依据 |
|---|---|---|---|
| M1 手机主路径 | 82 | **94** | -8 自动弹窗、-7 对比度、-2 aria-modal、-3 刷新丢原话全部修掉并有实测证据（+20）；仍留 6 分：现站浅色档封面页 H1 未改（不在本轮范围）、真机未验 |
| M2 验收走查 | 78 | **93** | -13 一条命令、-3 manifest 断言、-2 全字段泄露扫描、-3 429 实测、-1 汇总句全部修掉（+22），并额外补齐了 2 条 404 的根因；仍留 7 分：三个现站 e2e 脚本本轮之前就过期、跑不到收礼人那一步（本轮只把「解锁后」写法改对） |
| M3 推广材料 | 78 | **92** | -8 口播列、-8 A／C 镜头、-8 封面文案、-2 实话压缩、-6 话术字数全部修掉（+32）；仍留 8 分：A 是静帧不是实拍、小红书首图只给规格没有排版出图 |
| M4 实验准备 | 66 | **93** | -21 漏斗实现（事件 / variant / 去重 / 首次 / 7 天窗口 / 导出 / 测试）、-11 A/B 逐字稿统一、-2 CSV 全部修掉（+34）；仍留 7 分：第 4 步按作品而非作者首份作品去重、`share_link_ready` 不带 variant 会产生 `unassigned`、无渠道归因、无同口径历史 |
| M5 交付文档 | 87 | **94** | -2 开头命令、-5 优先级与决策人、-5 文件清单、-1 汇总句全部修掉（+13）；仍留 6 分：真机/真实邮件等受阻项无法在本机消除 |

预计 `all_pass: true`（五个模块均 ≥90）。这是**预计**，不是自评——最终分数由下一轮独立评审按 `optimize/RUBRIC.md` 重新实测给出。

## 三、还剩什么

**P0 — 先修（本轮未做）**
1. **现站浅色档页面的 H1 对比度仍是 3.45:1**（收礼人封面页）。本轮只在预览自己的 `preview.css` 里压深令牌，现站 `site.css` 一行未动。改现站需要把全站浅色档每一页都用 `measure-contrast.mjs` 的同样手法量一遍（页脚深色字会跟着掉到约 3.0:1）。
2. **三个现站 e2e 脚本（`web-flow.mjs` / `r04-flow.mjs` / `payment-ui.mjs`）跑不到收礼人那一步**。它们引用的 `new-start` / `plan-summary` / `plan-confirm` / `review-plan` / `cta-create-m` / `gh-action` / `btn-open` / `gift-cover` / `keep-quote` / `end-next` 在当前 `apps/web/public/js/` 与 `engine/bundle/pls-gift-1.2.0/` 里都不存在。`path` 队友做了对照实验：**恢复原始 `works.js` 与原始测试文件后失败在完全相同的行**，所以这是本轮之前就有的过期，不是本轮引入。本轮只把「解锁后」的写法改对。

**P1 — 需要项目负责人决定**
3. 线上首页仍写「¥139 一次付清」，改它需要一次发布。
4. 七天窗口起点是口径选择（本轮实现为该作品自己的 `share_link_ready` 时刻，不是链接实际发出时刻）。
5. 漏斗第 4 步按作品去重，不是「每位新作者首份作品」。
6. 30 人同网测试仍会被限流：5 个限额已加 env 开关，但硬编码项（每邮箱 1 分钟 1 次验证码、每作品每天 5 次修订、同时只保留一份）改不了。
7. 正式计数前要确认线上是否设了 `MARK_INTERNAL_TEST`（开发环境下所有事件 `is_internal=1`，漏斗必须带 `includeInternal=1` 才有数）。

**P2 — 等真人 / 等素材**
8. 真机、微信内置浏览器、Safari 未验证（本机无真机、无桌面浏览器）。
9. 真实 SMTP 发信未验证（本机只有 dev 模拟）。
10. 推广素材 A 镜头是静帧不是实拍；D（作者写下原话）、E（收礼人输口令解锁）、G（真实收礼人反应）仍需另拍或不进 15 秒成片；小红书首图大字只给了文案、位置与字号，没有排版出图。
11. 「直接读信」读到的是结尾信（作者写了就是自己的话，没写是默认寄语），回忆原话在场景与相册里——推广文案不能写成「信里就是那句话」。
12. 未执行：push、部署、对外发布、联系用户或商家、投放、收款。

## 四、测试与收尾

**测试（保持原有测试通过）**
- 单元 `node --test tests/unit/*.test.mjs`：**93 tests / 91 pass / 0 fail / 2 skipped**，改动前后完全一致。
- API `node tests/api/api-suite.mjs`：**48/49 → 65/66**。新增 17 条 `funnel` 检查全过；唯一失败项改前改后都是同一条既有失败 `[C09] outputs isolated: different story ids, A text only in A, B text only in B`（与本轮无关）。
- 验收走查 `sh gift/preview/m4-night/accept.sh`：主 Agent 独立复跑 **2 次**，两次都 exit 0、32 步 32 pass、`real 1m47s`、跑完 8790/8791 空闲。
- 迁移兼容：把库降级回 v3 再起服务 → `dbSchema: 4`，旧事件行可读、`variant` 为 NULL（归 `unassigned`）。

**版本管理**：`node_modules/` 与构建产物没有加入版本管理；`gift/.gitignore` 已覆盖 `node_modules/`、`__pycache__/`、`*.pyc`、`engine/pixel-letter-studio/out/*/dist/`。本轮新增的 `gift/engine/pixel-letter-studio/tools/art/__pycache__/*.pyc` 属于已被忽略的缓存。

**收尾**：所有后台服务已停，`ss -ltn` 确认 **8790 / 8791 / 8792 / 8793 全部空闲**，无残留 Chrome / node 服务进程（唯一 node 进程是 CodeBuddy CLI 自身）。三名队友均未使用 `pkill`，各自用 pidfile 清理自己起的进程。

**禁止项**：本轮没有 push 到任何仓库、没有部署到生产、没有对外发布、没有联系用户或商家、没有投放、没有收款；只在 `/home/ubuntu/night-gift` 与 `/tmp` 写文件。
