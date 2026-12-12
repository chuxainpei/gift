# 接入现站需要改的位置（只记录，本次没有改任何现站文件）

预览目录：`gift/preview/m4-night/`。它只用到现站已有的接口（`GET /catalog`、`POST /sessions/anonymous`、`POST /drafts`、`PATCH /drafts/:id` + `If-Match`、`GET /drafts/:id`），服务端不需要改动。

## 线上与本机的差距（先看这条）
- 线上 `https://pkusi.com/gift/` 首屏仍是「按下开始。」、价格行「¥139 一次付清」；本机仓库已经领先（`把记得的小事，做成礼物。`、`免费短篇 ¥0 当场生成`）。**要采用本预览的内容，需要一次发布**，今晚不做。
- 线上真实开放状态（2026-12-08 复核）：`availableRouteIds: ["free_short"]`、`paymentEnabled false`、`photoCharactersEnabled false`、`accountBindingEnabled true (smtp)`、`caps.freeTrialsPerDay 2 / freeActiveGifts 1 / freeRetentionDays 30 / memoryTextChars 500`。预览首屏就是按这些字段写的，取不到才回落到同一组核对值。

## 需要改的文件与键
| 位置 | 现在是什么 | 接入时要做什么 |
|---|---|---|
| `apps/web/public/js/i18n.js` `hero.*`（zh 约 80–88 行，en 约 268–272 行） | `hero.title` / `hero.lead` / `hero.priceLine` / `hero.cta1` / `hero.cta2` | 换成两版首屏主张（B 默认、A 备选）与「写下我的那件小事」「先拆一份样例」；新增首屏条件列表的键 |
| `apps/web/public/js/home.js` 首屏块（约 57–87 行） | 渲染 `t('hero.*')`，价格行用 `cat.catalog.pricing`（`baseMinor 13900`）格式化 | 改成从 `caps` + `capabilities` 写条件（¥0、30 天、2 次/天、1 份、口令 4–32、付费未开放），不再展示未开放的计价器；`openPlayer()`（约 328–363 行）可直接复用为「先拆一份样例」的浮层 |
| `apps/web/public/js/app.js` 路由表（约 15–39 行） | `/create`、`/create/:draftId/capture`、`/create/:draftId/memories` 等 | 为「只问一件事」加一条路由（如 `/create/:draftId/first-question`），交接目标 `/create/:draftId/memories` 已存在 |
| `apps/web/public/js/create.js` `captureView`（约 179–247 行） | 一次问称呼 + 小事 + 物件 + 地点类别，写一张 `source.kind:'manual'`、`confirmed:false` 的记忆卡 | 预览用同样的字段直接 PATCH 草稿，所以这里不用改；要做成正式第一步，只需把称呼/物件/类别挪到后面的步骤。`draftVariant()`（约 17–26 行）与预览的 `js/variant.js` 是同一套规则，接入时应合并成一份 |
| `apps/web/public/js/core.js` | `api()`（CSRF 重试、错误映射、超时）、`ensureSession()`、`catalog()`、`esc()` | 预览自带一个最小 `api()`，接入时改用 `core.js` 的实现 |
| `apps/web/public/css/site.css`、`css/pixel-extra.css` | 预览经同源代理直接引用 | 预览新增的 `.m4-scene` / `.m4-obj` / `.m4-note` / `.m4-acts`（在 `preview/m4-night/css/preview.css`）并入这两份样式 |
| `engine/pixel-letter-studio/tools/art/props.py` | `mailbox()`、`open_book()`、`classmate_note()` | 预览用 `preview/m4-night/tools/make_props.py` 导出 PNG 到自己的 `assets/`；接入时改为由 `apps/web/tools/make_images.py` 产出到 `apps/web/public/img/` |
| `packages/story-compiler/index.mjs` `memoryVariant()`（约 98–107 行） | 决定原话出现在信箱 / 书页 / 跑道便条 | 唯一事实源；预览的 `js/variant.js` 逐字照抄，接入时由前端直接引用编译器的规则或抽成共享模块 |

## 接口层面可选的改动
- 口令长度 4–32 是 `apps/api/src/api.mjs`（约 799、809、884 行）的服务端校验，目录接口不下发；页面若要从服务端读，需把它加进 `caps` 或 `capabilities`。
- 「只问一件事」现在是两次写（`POST /drafts` 再 `PATCH`）；若要变成正式第一步，可以让 `POST /drafts` 一次带上 `memories[0]`。
- 预览把 `/gift/*` 同源代理到 `127.0.0.1:8790`（Cookie `Path=/gift/`、CSRF 因此原样可用）；上站后页面本身就在 `/gift/` 下，不需要代理。
