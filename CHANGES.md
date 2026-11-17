# 相对交接包的改动

## 引擎副本 engine/pixel-letter-studio（只改副本，P/studio 与 P/input 未动）
| 文件 | 改动 | 原因 |
|---|---|---|
| game/src/core/text.ts, tools/validate.mjs, tests/e2e/playthrough.mjs | `{lb}`/`{rb}` 转义记号；校验器保留 lb/rb | 用户原话里的花括号不能被当成称呼变量（C07） |
| game/src/ui/ui.ts, main.ts, ui/ending.ts | 章节时间、相册标题、物品名、地点名、照片标题统一经过 fmt() | 转义记号在所有显示位置都还原 |
| game/src/ui/ui.ts | HUD 相册计数初值用真实槽位数 | 1 个槽位的短篇显示 0/1 |
| game/src/style.css | 结尾层建立独立层叠上下文；结尾后打开的相册/照片/帮助在其上 | 1 槽位相册较小时关闭按钮被结尾面板挡住（真实点击失败） |
| tools/art/layouts.py | 新增 `park` 布局（S04），锚点 keepsake/companion/letter_spot/park_sign/walker | 免费路线第二场景 |
| tools/make_font.py | 调用 `python -m fontTools.subset` | 服务器没有 pyftsubset 命令 |
| tests/e2e/playthrough.mjs | 字体检查用 document.title；新增 `--url/--storage-state`（读带授权的作品）；resume 模式适配 4 步短篇 | 让同一个通关脚本验证用户作品 |

## 产品取舍
- 首页 h1 桌面 48px（规格 52px）：5:7 栅格 1200px 容器下 52px 会把“你”单独折行。
- HEIC 不做服务端转换：服务器未安装 HEIF 解码，首版在上传前明确拒绝并给出替代方法。
- 免费短篇只用第 1 张确认的记忆卡；其余卡片保留在草稿中供完整礼物使用（页面有说明）。
- 用户写“图书馆”时地图仍是公园布景（图书馆属于完整礼物路线），原话与章节名保留“图书馆”，选择布景页明确告知。

## 2026-11-05 第二轮（gift-contract 1.1.0，DB schema v2）— 用户决定的三件事
| 范围 | 改动 | 原因 |
|---|---|---|
| 付费地址 | `slug.mjs`（3–30 a-z0-9-、保留词、最小屏蔽词、Host 解析）；`server.mjs` Host `<slug>.gift.pkusi.com` 路由（只给该作品的封面/播放器/收礼 API，双向校验）+ `/gift/s/<slug>/` 别名；`PUT/DELETE /gifts/:id/slug`、`GET /slugs/check`；删除/退款释放 | 用户：付费作品子域名放在 gift 域名下，同时要有不依赖泛域名的路径 |
| nginx | `deploy/templates/gift-wildcard.nginx.conf`，install.sh 仅在 `GIFT_WILDCARD=1` 且证书存在时写入，`nginx -t` 失败回滚 | Cloudflare 免费证书不覆盖 `*.gift.pkusi.com`，默认关闭 |
| 邮件 | `smtp.mjs` 重写（隐式 TLS/STARTTLS、AUTH PLAIN/LOGIN、RFC 2047、text+html、超时、错误不含密码）；`mail-test.mjs` CLI；`deploy/set-smtp.sh`（密码只走 stdin/文件/隐藏输入） | 用户：bran@pkusi.com 经 Google Workspace SMTP 发信 |
| 付款 | `payments.mjs`：报价 → 6 位订单号 + 准确金额 → 二维码页 → 「我已付款」→ PENDING_REVIEW → 运营确认/拒绝/取消/标记退款；未付 30 分钟、待核对 72 小时过期；收款码文件或上传；渠道回调仍关闭；唯一置 PAID 的语句在 ADMIN_TOKEN 路由里 | 用户：二维码商户转账，没有支付 API，绝不自动到账 |
| 商品 | 新商品 `paid_gift`（现有免费作品升级：独立地址 + 365 天 + 不占免费名额）；`full_gift` 继续关闭 | 规格里的完整礼物（四场景 + 照片角色）没有做完，不能卖；规格未给这个商品定价 → `PRICE_PAID_GIFT_FEN`，未设时关闭 |
| 网页 | 作品页付费区（报价、包含/不包含、人工确认说明、地址设置）、`/checkout/:id`、`/orders/:id`（金额、订单号、二维码、我已付款、取消、退款申请）、运营台（待核对订单、输入订单号才能确认、收款码管理）；别名/子域名页只渲染封面 | 同上 |
| worker | 替换旧免费作品时跳过已付款作品 | 付费作品不能被免费短篇替换 |
| 契约 | 1.1.0：新增路径、`paymentStatus` 新值、4 个错误码、capabilities 字段；修复 1.0.0 openapi.yaml 的 YAML 语法错误（`GiftVersion[]`） | WorkBuddy 联调 |
| 测试 | `tests/unit/{slug,smtp,payments}.test.mjs`、`tests/lib/fake-smtp.mjs`、`tests/api/payments-suite.mjs`、`tests/e2e/payment-ui.mjs`、release-smoke 新增 6 项 | — |

## 2026-11-07 R04（release 20261107-4fd0c4366a，templateVersion pls-gift-1.1.0，contract gift-contract/1.1.0 additive，DB schema v2 不变）
| 范围 | 改动 | 原因 |
|---|---|---|
| 计划 | `packages/story-compiler/plan.mjs`（gift-plan/1）：`buildPlan()` 把原话 + 作者选择解析成 recipe（give_item / walk_together / keepsake_card）、物件、方向、场景，输出 `planHash`；关键词只做候选；否定、异地、多地点、互相、泛祝福给提示或纪念卡；`compileGift()` | C01：不编造经历、不错配物件（“最后一块雨伞”类错误） |
| 引擎 | gift 模式：信封封面（无“按 E”）、点物件/主按钮、give/walk/open 动作、对方反应、纪念卡（存 PNG、重播不清进度）、直接读信、防误触；布局 library_gift / track / path_gift；物件贴图 | C02/C03/C05/C06 |
| 模板版本 | 新播放器 `pls-gift-1.1.0`；旧 `pls-gift-1.0.0` bundle 从线上包恢复并继续打包；服务端按版本的 templateVersion 选 bundle | 旧作品不换播放器 |
| API | 草稿可编辑 `storyPlan`；`draftView.resolvedPlan`；`catalog.storyPlan.supported`；确认时校验 `planHash`（改过需重新确认）；版本带 planHash；已分享作品的新版本保持 `pendingVersionId`，作者点「换成这一版」(`/restore`) 才替换；`/g/:id/play/v/<ver>/` 作者预览；字节范围请求（视频） | C04 |
| 网页 | 新首页（真实作品画面 + 一句价值 + 制作入口同屏）；作者流程 写一句 → 确认动作 → 看成品 → 留一句话 → 准备送出；照片 / 长文 / 题库折叠为选填；删除 create.js 固定公园描述（预览、确认、生成同一计划）；送礼卡、口令、保存期、修改说明 | H3 |
| 测试 | `tests/unit/plan.test.mjs`；`tests/e2e/r04-flow.mjs`；`tests/e2e/web-flow.mjs` 改写为新流程（A 桌面作者 + 微信 UA 收礼人 + B 手机长文/照片）；`tests/release/release-smoke.mjs` +6 项（两个 bundle、rollback.sh、R04 计划作品 READY、无 DB/env/key 文件）；新增 `tests/release/rollback-compat.mjs`、`tests/release/secret-scan.py` | 发布验证 |
| 部署 | 新增 `deploy/rollback.sh`（列出/切回已装版本，先 VACUUM 备份 DB，可选 `--restore-db`），打包进 `deploy/` 与 `app/deploy/`；`deploy/out/gift-r04-install.sh` 引导脚本（POST 下载 + sha256 + install.sh） | 阿里云控制台单行安装与回滚 |

上一版一行安装命令（RUN.md）：`curl -fsSL <tarball-url> -o /tmp/gift.tgz && echo '<sha256>  /tmp/gift.tgz' | sha256sum -c && mkdir -p /tmp/gift-rel && tar xzf /tmp/gift.tgz -C /tmp/gift-rel && bash /tmp/gift-rel/install.sh`。本轮改为 temp.sh 需要的 `-X POST`，校验行用单空格（GNU sha256sum 接受），避免控制台吞掉双空格与引号。
已知限制：回滚到 20261105-9310a3fe47 后，R04 生成的作品会用旧 1.0.0 播放器打开，give/walk 动作不可用（数据库层兼容已测）。`RELEASE.json.builtAt` 在沙箱里是人类可读格式（沙箱 `date` 包装），不影响安装。
