# DELIVERY_INDEX｜2026-12-08 夜间交付 + 2026-12-09 第 1 轮优化清单

交付文档：`research/线上礼物市场调查/MiniMax M4 夜间交付.md`（先看它）

## 启动命令与端口

```sh
# 一条命令跑完整个验收走查（作者 → 收礼人 A → 收礼人 B → 429 限流实测 → 对比度实测 → 汇总）
# 本机实测 1 分 47 秒；任一步不是 pass 就 exit 1；无论成败都停服务并确认 8790/8791 空闲
sh /home/ubuntu/night-gift/gift/preview/m4-night/accept.sh

# 只起服务（gift 服务 8790 + 手机预览 8791，写 pidfile，打印入口）
sh /home/ubuntu/night-gift/gift/preview/m4-night/start.sh

# 停止：可重复执行，会确认端口空闲
sh /home/ubuntu/night-gift/gift/preview/m4-night/stop.sh

# 要用真手机访问（绑网卡，打印内网地址；本机是开发模式，只在可信网络用）
PREVIEW_HOST=0.0.0.0 sh /home/ubuntu/night-gift/gift/preview/m4-night/start.sh
```

`accept.sh` 每次都用 `/tmp` 下带时间戳的全新 `DATA_DIR` / `RUN_DIR` / `PROFILE`，不需要手工准备；想先看再覆盖证据用 `OUT=/tmp/xxx sh accept.sh`。验收走查的全新数据目录也可以手工指定：

```sh
DATA_DIR=/tmp/gift-m4-accept-data RUN_DIR=/tmp/gift-m4-accept-run sh /home/ubuntu/night-gift/gift/preview/m4-night/start.sh
DATA_DIR=/tmp/gift-m4-accept-data RUN_DIR=/tmp/gift-m4-accept-run sh /home/ubuntu/night-gift/gift/preview/m4-night/stop.sh
```

| 端口 | 服务 | 说明 |
|---|---|---|
| 8790 | gift 站点服务（`apps/api/src/server.mjs`） | 非生产 `MAILER=dev`，邮箱验证码只在本地模拟；`WORKER=1`、`IP_TRIALS_PER_DAY=100` |
| 8791 | 手机预览（`gift/preview/m4-night/serve.mjs`） | 静态预览页 + 把 `/gift/*` 同源代理到 8790 |

入口：`http://127.0.0.1:8791/`（B 版）、`?variant=A`（A 版）、`/gift/sample/free-short/`、`/gift/create`、`/gift/api/v1/catalog`。

**收尾状态**：所有后台服务已停，8790/8791/8792/8793 空闲，无残留 Chrome / node 服务进程。

## 本轮（2026-12-09 第 1 轮优化）改了什么

独立评审第 1 轮打分：M1 82 / M2 78 / M3 78 / M4 66 / M5 87（及格线 90）。逐条改动、原因、证据与预计分数见 `optimize/round-1/FIXLOG.md`；现站源码改动清单见 `gift/CHANGES-night.md`。

- **M1**：解锁后不再自动弹播放器；播放器浮层补 `aria-modal` 与焦点管理；预览底色压深，H1 3.45:1 → 5.72:1；预览页刷新不丢原话。
- **M2**：新增 `accept.sh` 一条命令入口；驱动脚本挪到 `preview/tests/` 并参数化；断言改读 manifest；泄露探针扫完整 JSON；429 实测入档。
- **M3**：15 秒表加「口播」列；镜头 A／C 用现有素材生成静帧，「必须另拍」降到 0；小红书补封面文案；花店话术压到 29／27 字。
- **M4**：漏斗从「只有诊断」变成「已实现」——两个新事件、`variant` 落库、`/ops/events` + `/ops/funnel`、5 个限流 env 开关、17 条新测试；A/B 逐字稿与预览页统一；计时表加 CSV。
- **M5**：启动命令提到最前；遗留阻塞改成 P0／P1／P2 + 决策人 + 解法；文件清单补全。

## 新增文件

### 手机主路径预览（`gift/preview/m4-night/`）
- `gift/preview/m4-night/index.html`（本轮只改 `meta[name=theme-color]`，文案未动）
- `gift/preview/m4-night/css/preview.css`（本轮压深 `--px-p`、页脚改亮字、新增 `.m4-restored`）
- `gift/preview/m4-night/js/preview.js`（本轮加 sessionStorage 草稿镜像）
- `gift/preview/m4-night/js/variant.js`
- `gift/preview/m4-night/serve.mjs`
- `gift/preview/m4-night/start.sh`
- `gift/preview/m4-night/stop.sh`
- `gift/preview/m4-night/INTEGRATION.md`
- `gift/preview/m4-night/tools/make_props.py`
- `gift/preview/m4-night/assets/mailbox.png`
- `gift/preview/m4-night/assets/note.png`
- `gift/preview/m4-night/assets/open_book.png`
- **本轮新增** `gift/preview/m4-night/accept.sh`（一条命令验收入口）
- **本轮新增** `gift/preview/m4-night/tests/lib.mjs`
- **本轮新增** `gift/preview/m4-night/tests/drive-author.mjs`（从 `evidence/m4-night/` 挪来并参数化）
- **本轮新增** `gift/preview/m4-night/tests/drive-recipient.mjs`（同上）
- **本轮新增** `gift/preview/m4-night/tests/collect-result.mjs`（同上）
- **本轮新增** `gift/preview/m4-night/tests/probe-rate-limit.mjs`（429 限流实测）
- **本轮新增** `gift/preview/m4-night/tests/measure-contrast.mjs`（逐元素对比度实测）

### 文档
- `research/线上礼物市场调查/MiniMax M4 夜间交付.md`（交付文档，本轮重写）
- `research/线上礼物市场调查/推广材料.md`（15 秒分秒脚本、小红书草稿、花店话术；本轮加口播列、封面文案、压短话术）
- `research/线上礼物市场调查/实验准备.md`（A/B 首屏、30 人计时表、100 倍漏斗覆盖；本轮 §1 与预览统一、§3 改写为已实现）
- `DELIVERY_INDEX.md`（本文件）
- **本轮新增** `research/线上礼物市场调查/30人计时表.csv`（UTF-8 with BOM，30 行空白）
- **本轮新增** `research/线上礼物市场调查/30人收礼观察表.csv`（UTF-8 with BOM，30 行空白）
- **本轮新增** `research/线上礼物市场调查/推广素材/make_stills.py`（生成镜头 A／C 静帧）
- **本轮新增** `research/线上礼物市场调查/推广素材/A-cookie-pushin-master.png`
- **本轮新增** `research/线上礼物市场调查/推广素材/A-cookie-pushin-start.png`
- **本轮新增** `research/线上礼物市场调查/推广素材/A-cookie-pushin-end.png`
- **本轮新增** `research/线上礼物市场调查/推广素材/C-endcard-bg.png`
- **本轮新增** `research/线上礼物市场调查/推广素材/C-endcard-full.png`

### 现站源码改动清单
- **本轮新增** `gift/CHANGES-night.md`（本轮现站源码改动：文件 | 改动 | 原因）
- **本轮新增** `gift/changes-night/funnel.md`、`gift/changes-night/path.md`（两位队友的原始清单，已合并进上一行）

### 验收证据
`evidence/m4-night/`，37 个文件（27 张截图 + 10 个 JSON/TXT/日志；本轮用 `accept.sh` 整轮重跑重新生成）：
- 作者会话截图：`01-author-first-screen.png` … `14-author-share-enabled.png`（14 张）
- 收礼人 A（开始玩）：`21-recipientA-cover-locked.png` … `29-recipientA-game-ending-letter.png`（9 张）
- 收礼人 B（直接读信）：`51-recipientB-cover-locked.png` … `54-recipientB-direct-letter.png`（4 张）
- 结果与日志：`result.json`（32 步逐条状态）、`run.log`、`author-result.json`、`recipientA-result.json`、`recipientB-result.json`、`recipientA-manifest-check.json`、`recipientB-letter-api.json`
- **本轮新增** `rate-limit-429.json`（429 限流实测）
- **本轮新增** `contrast-report.json`、`contrast-report.txt`（逐元素对比度实测）

`evidence/smoke/`，2 个文件（首轮交付的内部走查示例来源，`实验准备.md` §2.5 引用了它们）：
- `evidence/smoke/api-smoke.json`
- `evidence/smoke/binding-smoke.json`（`ok: false` 是作者会话按进程 cookie jar 隔离所致，不是缺陷）

### 优化轮次产物
- `optimize/round-1/SCORES.md`、`optimize/round-1/SCORES.json`（第 1 轮独立评审分数）
- **本轮新增** `optimize/round-1/FIXLOG.md`（本轮做了什么、预计各模块分数、还剩什么）
- **本轮新增** `optimize/round-1/first-screen.json`、`optimize/round-1/grab-first-screen.mjs`（A/B 首屏逐字抓取与全文比对）

## 修改的文件

### 本轮修改的现站源码（详见 `gift/CHANGES-night.md`）
- `gift/packages/gift-contract/index.mjs`：`EVENT_NAMES` 加 `first_sentence_written`、`share_link_ready`；`EVENT_FIELDS` 加 `variant`、`variantForced`；`SERVER_ONLY_EVENTS` 加 `share_link_ready`。
- `gift/apps/api/src/api.mjs`：5 处限流改读 config；`/events/batch` 规范化 variant；share／publish 服务端写 `share_link_ready`；新增 `GET /ops/events`、`GET /ops/funnel`。
- `gift/apps/api/src/config.mjs`：新增 5 个限流环境变量开关（默认值与今天一致）。
- `gift/apps/api/src/repo/sqlite.mjs`：追加第 4 条迁移（`events.variant`、`events.variant_forced` + 两个索引）；`insertEvent` 写这两列；新增 `giftOwners()`。
- `gift/apps/web/public/js/core.js`：`track()` 给每条事件附加 `variant`。
- `gift/apps/web/public/js/create.js`：`#detail` 首次非空时发 `first_sentence_written`。
- `gift/apps/web/public/js/works.js`：解锁成功分支 `open(nv)` → `if (c.isOwner) open(nv)`。
- `gift/apps/web/public/js/home.js`：`openPlayer()` 加 `aria-modal="true"` 与焦点管理。
- `gift/tests/api/api-suite.mjs`：新增 17 条 `check('funnel', …)`。
- `gift/tests/e2e/web-flow.mjs`、`r04-flow.mjs`、`payment-ui.mjs`：解锁后改为等 `gift-start`、断言无浮层、再点按钮。

### 首轮修改的文档
- `research/线上礼物市场调查/推广材料.md`：主 Agent 修正两处数字（小事上限 600→**500** 字，结尾信上限 3200→**3000** 字，依据 `CAPS.memoryTextChars` / `CAPS.letterChars` 与页面 `maxlength`）。

### 明确没有改的
- `gift/apps/web/public/css/site.css`、`pixel-extra.css`：**没有改**。对比度问题只在预览自己的 `preview.css` 里压深令牌解决，现站浅色档页面的 H1 仍是 3.45:1（见遗留阻塞 P0 第 1 条）。

## 副产物（可删）

- `gift/engine/pixel-letter-studio/tools/art/__pycache__/`：导出信箱/便条精灵时 Python 自动生成的缓存目录（实际文件：`__init__.cpython-310.pyc`、`audio.cpython-310.pyc`、`chars.cpython-310.pyc`、`illus.cpython-310.pyc`、`layouts.cpython-310.pyc`、`lib.cpython-310.pyc`、`props.cpython-310.pyc`）。已在 `gift/.gitignore` 的 `__pycache__/` 与 `*.pyc` 覆盖范围内，没有加入版本管理。
- `logs/run-20261208-2251.log`、`logs/run-20261208-night.log`：`run-night.sh` 的运行日志。

## 遗留阻塞

完整版（含决策人与解法）见交付文档第 10 节，这里只列优先级与标题。

**P0 — 先修**
1. 现站浅色档页面的 H1 对比度仍是 3.45:1（收礼人封面页）；本轮只在预览里压深。决策人：项目负责人。
2. 三个现站 e2e 脚本（`web-flow` / `r04-flow` / `payment-ui`）跑不到收礼人那一步，引用的 testid 在 1.2.0 引擎与当前制作流程里都不存在；本轮之前就过期。决策人：项目负责人。

**P1 — 需要你决定**

3. 线上首页仍写「¥139 一次付清」，与实际开放内容不符；改它需要一次发布。决策人：项目负责人。
4. 七天窗口起点是口径选择（本轮实现为该作品的 `share_link_ready` 时刻）。决策人：项目负责人。
5. 漏斗第 4 步按作品去重，不是「每位新作者首份作品」。决策人：项目负责人。
6. 30 人同网测试仍会被限流（硬编码项改不了）。决策人：项目负责人。
7. 正式计数前要确认线上是否设 `MARK_INTERNAL_TEST`。决策人：项目负责人。

**P2 — 等真人 / 等素材**

8. 真机 / 微信内置浏览器 / Safari 未验证。决策人：项目负责人。
9. 真实邮件未验证（`MAILER=dev`）。决策人：项目负责人。
10. 推广素材里 A 镜头是静帧不是实拍；D／E／G 镜头仍需另拍或不进成片。决策人：项目负责人。
11. 「直接读信」读到的是结尾信（写了就是作者自己的话，没写是默认寄语），回忆原话在场景与相册里；推广文案不能写成「信里就是那句话」。决策人：项目负责人。
12. 未执行：push、部署、对外发布、联系用户或商家、投放、收款。决策人：项目负责人。
