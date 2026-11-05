# 能力开关（`GET /catalog` → `capabilities`，以运行时返回为准）

| 开关 | 当前 | 说明 |
|---|---|---|
| trialEnabled | true | 免费短篇生成（S01+S04，模板人物，无照片 AI、无文字 AI） |
| availableRouteIds | `["free_short"]` | campus / daily 路线“准备中”，编译与通关检查未完成 |
| photoCharactersEnabled | false | 照片角色生成未接入；`characters[].mode=photo` 被拒绝 |
| paymentEnabled / paymentMode / paymentChannels | 默认 false / `none` / `[]` | 1.1.0：服务端设置 `PRICE_PAID_GIFT_FEN`、上传收款码（微信/支付宝）且有 ADMIN_TOKEN 时为 true / `manual_qr`。人工核对转账，只有运营确认才 PAID；渠道回调 notify 仍关闭 |
| paidAddressEnabled | 同 paymentEnabled | 已付款作品可设 `/gift/s/<slug>/` 地址 |
| sharingEnabled | true | 口令分享（需账户） |
| accountBindingEnabled / accountBindingMode | 开发 true/`dev`；生产未配 SMTP 时 false/`disabled` | 见 AUTH-BINDING.md |
| downloadsEnabled | true | 作者下载静态 ZIP（需本地 HTTP 打开） |
| textFileImportEnabled | true | TXT/MD 在浏览器端按 UTF-8 读入后走 sourceTexts |
| webViewEnabled / miniGameEnabled | false | 由 WorkBuddy 选定播放路径后再开 |
| subdomainsEnabled / subdomainBase | false / `gift.pkusi.com` | `<slug>.gift.pkusi.com` 的路由已实现，但只有服务器开通泛域名 DNS + 证书（install.sh `GIFT_WILDCARD=1`）后才为 true |
| dataMode | live | 真实数据（不是 fixture 演示） |

免费规则（服务端强制）：每位作者每天 2 次（Asia/Shanghai 自然日），同时 1 个进行中任务、1 份有效免费作品；替换需显式确认，新作品 READY 时旧作品原子停用并关闭分享。IP 每日上限默认 8 次。
