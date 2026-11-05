# 错误码（gift-contract/1.0.0）

响应信封：`{ "error": { "code", "message", "retryable", "fieldErrors"?, "details"? }, "requestId", "contractVersion" }`。
`message` 是给用户看的中文短句；排查用 `requestId`（服务端日志只记 requestId、路由、状态和耗时，不记正文、口令或文件名）。

| code | HTTP | retryable | 什么时候 | 客户端动作 |
|---|---|---|---|---|
| AUTH_REQUIRED | 401 | 否 | 没有作者会话；分享前需要账户（`details.needsAccount`） | 建匿名会话或引导绑定 |
| FORBIDDEN | 403 | 否 | 有会话但不允许（例：完整草稿走免费生成） | 显示 message |
| NOT_FOUND | 404 | 否 | 不存在**或不属于你**（不区分，防枚举） | 中性提示 |
| REVISION_CONFLICT | 409 | 否 | `If-Match` 过期；`details.current` 带服务器最新草稿 | 并排比较，让用户选，绝不静默覆盖 |
| IDEMPOTENCY_CONFLICT | 409 | 否 | 同一 Idempotency-Key 换了参数 | 换新 key |
| CONFIRMATION_REQUIRED | 409 | 否 | 已有进行中的任务（`details.activeJobId`）或需要确认替换旧免费作品（`details.needsReplaceConfirmation`） | 跳到进行中的任务 / 弹二次确认后带 `confirmReplace:true` 重发 |
| VALIDATION_FAILED | 422 | 否 | 字段超长、枚举不对、草稿未就绪；`fieldErrors[]` 指到字段 | 定位到字段 |
| UPLOAD_REJECTED | 422 | 否 | 类型/大小/HEIC/假图片/超出照片额度 | 显示原因，其它内容保留 |
| CODE_INVALID | 422 | 否 | 邮箱验证码错误或过期 | 重新输入 / 重发 |
| QUOTA_EXCEEDED | 429 | 否 | 免费生成当日已用完；`Retry-After` 秒数到北京时间次日 0 点 | 显示可再试时间 |
| RATE_LIMITED | 429 | 是 | 频率限制（口令猜测、发码、IP 日上限） | 按 Retry-After 等待 |
| CAPABILITY_UNAVAILABLE | 403 | 否 | 能力未开通：支付、照片角色、微信登录、邮件服务未配置 | 显示“准备中”，不得模拟 |
| PASSWORD_INVALID | 403 | 否 | 收礼口令错 | 中性提示 |
| GIFT_NOT_OPEN | 403 | 否 | 作品存在但未开启分享 | 中性封面 |
| GIFT_DISABLED | 403 | 否 | 停用 / 被新免费作品替换 | 中性封面 |
| GIFT_EXPIRED | 410 | 否 | 过保存期 | 中性封面 |
| JOB_FAILED | 409 | 视情况 | 预留 | — |
| QUOTE_EXPIRED | 409 | 否 | 报价过期（默认 15 分钟） | 重新 POST /quotes |
| PAYMENT_PENDING | 409 | 否 | 这份作品已有待付款/待核对订单；`details.orderId` | 跳到那笔订单 |
| ORDER_EXPIRED | 409 | 否 | 订单已超时，不能再提交「我已付款」 | 提示：已转账请联系运营，勿重复付款 |
| ORDER_STATE_CONFLICT | 409 | 否 | 订单/作品状态不允许（已付款、已提交不能取消等） | 刷新订单 |
| SLUG_INVALID | 422 | 否 | 地址不合规（长度/字符/保留词/屏蔽词）；`details.reason` | 显示 message |
| SLUG_TAKEN | 409 | 否 | 地址已被别的作品使用 | 换一个 |
| CSRF_FAILED | 403 | 否 | 网页写请求缺 `X-CSRF-Token`（小程序会话不走 Cookie 时不适用） | 重新取 /session |
| PAYLOAD_TOO_LARGE | 413 | 否 | JSON 超 256 KB / 图片超 10 MB | — |
| INTERNAL_ERROR | 500 | 是 | 未预期错误（不含堆栈） | 稍后重试，报 requestId |

任务失败不是 HTTP 错误：`GET /jobs/:id` 返回 `state:"FAILED"`、`stage`（失败阶段）、`errorCode`、`errorMessage`、`retryable`。系统失败不消耗免费次数。
