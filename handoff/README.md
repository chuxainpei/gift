# WorkBuddy 接入包 · gift-contract/1.1.0

Hark 负责共享后端（草稿、文件、故事编译、生产任务、作者管理、收礼访问）和网页游戏。WorkBuddy 的小程序**只调用这套 API**，不另建后台。

| 文件 | 内容 |
|---|---|
| `contract/` | `index.mjs`（版本、枚举、长度上限、错误码、事件白名单，零依赖 ESM）、`question-bank.json`（30 题，选项 id 稳定）、`catalog.json`（路线、模板人物、商品占位）、`openapi.yaml` |
| `ERROR-CODES.md` | 错误码、HTTP 状态、是否可重试、客户端该怎么做 |
| `AUTH-BINDING.md` | 会话、CSRF、邮箱验证码绑定、收礼人口令、微信登录预留 |
| `DOMAIN-REQUIREMENTS.md` | 合法域名、HTTPS、Cookie 与 base path、需要你方核对的微信平台项 |
| `ROUTE-CATALOG.md` | 路线与场景目录、编译映射、版本策略 |
| `CAPABILITIES.md` | 当前能力开关的真实值和含义 |
| `fixtures/` | 两份虚构草稿（A、B）+ 由真实生产线生成的样例 manifest（story/world），可直接做离线播放器开发 |
| `接口变更.md` | 相对包内 `contract/openapi.md` 的补充与改动（全部向后兼容） |
| `WORKBUDDY-GUIDE.md` | 小程序最小接入流程（伪代码）与验收边界 |

不含任何私密测试凭据：测试用账号/口令由运行时注入（见 AUTH-BINDING.md 末节），不入包。
服务地址：生产目标 `https://pkusi.com/gift/api/v1`（部署包已就绪，**是否上线以服务器实际执行 install.sh 为准**）；本地 `http://127.0.0.1:8790/gift/api/v1`。
