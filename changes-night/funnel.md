# funnel（漏斗口径落地）— 本轮改动清单

格式：`文件 | 改动 | 原因`。只列本轮由 `funnel` 改的文件；`gift/CHANGES-night.md` 由 team-lead 合并。

| 文件 | 改动 | 原因 |
|---|---|---|
| `packages/gift-contract/index.mjs` | `EVENT_NAMES` 增加 `first_sentence_written`、`share_link_ready`；`EVENT_FIELDS` 增加 `variant`、`variantForced`；`SERVER_ONLY_EVENTS` 增加 `share_link_ready`。`CONTRACT_VERSION` 保持 `gift-contract/1.1.0` 不变 | 漏斗第 2 步「写下第一句」与第 3 步「拿到可发送链接」此前没有任何事件；分组必须落库才能按 A/B 拆；`share_link_ready` 只允许服务端写，客户端信标会丢 |
| `apps/api/src/repo/sqlite.mjs` | 追加第 4 条迁移：`events` 增加可空列 `variant`、`variant_forced`，并建 `events(name, occurred_at)`、`events(gift_id)` 索引；`insertEvent` 写入这两列；新增 `giftOwners()`（一次取全部作品的 owner） | 事件表原本没有 variant 列；漏斗要剔除作者自测（`events.actor_id = gifts.owner_id`），逐行单查会把数据库打满 |
| `apps/api/src/config.mjs` | 新增 `num()` 解析器；新增 5 个环境变量开关，默认值与今天完全一致：`OTP_IP_PER_HOUR`=10、`ANON_SESSIONS_PER_IP_HOUR`=60、`UNLOCK_IP_PER_10MIN`=8、`UNLOCK_GIFT_PER_HOUR`=60、`EVENTS_PER_IP_MIN`=120 | 这 5 个限额原来是 `api.mjs` 里的字面量，30 人测试要临时调高时只能改代码 |
| `apps/api/src/api.mjs` | 5 处 `rate(...)` 改读 `config.*`；`POST /events/batch` 规范化 `variant`（单字母转大写，否则置空）与 `variantForced`（布尔）；`POST /gifts/:id/share` 与 `POST /gifts/:id/publish`（仅当 `enableShare === true`）在服务端写 `share_link_ready`；新增 `GET /ops/events` 与 `GET /ops/funnel`（都要运营令牌）以及模块级 `funnel()`、`eventView` | 漏斗第 3 步要可靠（服务端事件）；原始事件此前只能直读数据库；`metrics()` 按会话计数、无作者排除、无首次标记、无 7 天窗口，无法回答「多少份作品被收礼人打开」 |
| `apps/web/public/js/core.js` | `track()` 为每条事件附加 `variant`（读 `localStorage['gift:ab-variant']`，缺失时 50/50 随机一次并持久化；`?variant=A\|B` 强制并额外发 `variantForced: true`） | 实验准备.md §1.5：首次访问随机一次、之后按浏览器稳定；不能从 `actorId` 派生（绑定邮箱会合并身份导致分组翻转） |
| `apps/web/public/js/create.js` | `#detail` 的 `input` 监听里，第一次变为非空时发一条 `first_sentence_written`（`contentKind: 'custom_free'`，页面内只发一次，不带任何原话） | 漏斗第 2 步「写下第一句」此前完全没有事件 |
| `tests/api/api-suite.mjs` | 新增 17 条 `check('funnel', ...)`：第一句事件可经 `/ops/events` 读回、variant 落库与过滤、强制行可区分、`share_link_ready` 服务端写入且伪造副本被丢弃、同一作品多会话只计一次、作者自测被剔除、7 天窗口外不计、`windowDays=0`、导出形状与 limit 上限、5 个限流开关的默认值 | 评审要求「本地实现 + 测试」；`metrics()` 与 `GET /ops/metrics` 完全未改，其余检查保持原样 |

## 口径说明（写进 `/ops/funnel` 的 `notes`）

- 7 天窗口起点 = 该作品自己的 `share_link_ready.occurred_at`（实验准备.md §3.4 建议的口径，需负责人确认；不是「链接实际发出时刻」）。
- 第 4 步按作品去重，只留最早一次 `play_started` / `letter_read_direct`；剔除作者自测、公开样例、内部测试、强制 variant、窗口外、同一作品的后续会话，剔除数量与原因在 `excluded` 里。
- 第 3、4 步按作品分组，分组取该作品最早一条带 `variant` 的非强制客户端事件；服务端事件本身不带 `variant`。
- 事件里没有原话、昵称、链接或口令；导出与漏斗都不返回它们。

## 迁移与兼容

- 第 4 条迁移是纯追加、可空；旧库升级后 `dbSchema` 变 4，历史事件行 `variant` 为 NULL，漏斗里归到 `unassigned`。
- `tests/release/rollback-compat.mjs:31` 断言 `dbSchema === 2`，在本轮之前就已过期（仓库基线为 v3）；本轮没有改它。
