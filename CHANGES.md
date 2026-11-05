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
