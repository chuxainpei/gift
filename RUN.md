# RUN · 我记忆里的可爱的你（web + API + worker）

## 结构
```
apps/web/public        静态网站（无构建步骤，ES modules；/sample 虚构样例；img/ 来自真实游戏画面）
apps/web/tools         make_images.py（模板人物/图标/像素字体子集）· build-samples.mjs（用生产线生成虚构样例）
apps/api/src           server.mjs（BASE_PATH 下的网站 + /api/v1 + /g/:id 播放 + /s/:slug 别名 + <slug>.gift.pkusi.com Host 路由）· api.mjs
                       payments.mjs（二维码转账订单 + 地址 slug）· slug.mjs（规则）· smtp.mjs（无依赖 SMTP）· mail-test.mjs（发测试信）· repo/sqlite.mjs
workers/production     pipeline.mjs（compile→validate→assets→font→assemble→verify，无浏览器）· worker.mjs（租约领取/续租/恢复）· image_tool.py
packages/gift-contract 契约 1.1.0：index.mjs · question-bank.json · catalog.json · openapi.yaml · fixtures/
packages/story-compiler 确定性 Draft→Story 编译（S01+S04）
engine/pixel-letter-studio 引擎副本（改动见 CHANGES.md）· engine/bundle/pls-gift-1.0.0 共享播放器
tests/                 unit · api · e2e（Chromium）· release
deploy/                build-release.sh · install.sh · set-smtp.sh · templates/（含 gift-wildcard.nginx.conf）· vendor/（Node 22.23.4 linux-x64 + SHASUMS256）· out/
evidence/              h0 · h1 · deploy
handoff/               WorkBuddy 接入包源文件
```

## 本地开发（Node ≥ 22.5，python3 + Pillow + fontTools + brotli）
```sh
cd web-product
(cd engine/pixel-letter-studio && npm ci)          # 引擎依赖（只在开发/测试时需要构建工具）
node engine/build-bundle.mjs                        # 共享播放器 bundle（每个 templateVersion 一次）
python3 apps/web/tools/make_images.py && node apps/web/tools/build-samples.mjs   # 可选：重做网站图片与样例
DATA_DIR=/tmp/gift-data ALLOW_FAULT_INJECTION=1 node apps/api/src/server.mjs     # http://127.0.0.1:8790/gift/
```
环境变量：`BASE_PATH`(/gift) `PORT`(8790) `HOST`(127.0.0.1) `DATA_DIR` `NODE_ENV` `PUBLIC_ORIGIN` `MAILER`(dev|smtp|disabled，生产强制非 dev)
`ADMIN_TOKEN` `SMTP_HOST` `SMTP_PORT`(465) `SMTP_SECURE`(465→1) `SMTP_USER` `SMTP_PASS` `SMTP_FROM` `SMTP_TIMEOUT_MS`(20000) `ADMIN_NOTIFY_EMAIL` `SUPPORT_CONTACT`
`PRICE_PAID_GIFT_FEN`(未设=付费关闭) `PAYQR_DIR`(DATA_DIR/payqr) `QUOTE_TTL_SEC`(900) `ORDER_UNPAID_TTL_SEC`(1800) `ORDER_REVIEW_TTL_SEC`(259200) `PAID_RETENTION_DAYS`(365) `ORDER_SWEEP_MS`(60000)
`GIFT_SUBDOMAIN_BASE`(gift.pkusi.com) `GIFT_SUBDOMAINS`(0；1=页面展示子域名链接) `WORKER`(1) `WORKER_CONCURRENCY` `LEASE_MS` `IP_TRIALS_PER_DAY`(8) `ALLOW_FAULT_INJECTION`（仅非生产生效）`PYTHON`。

## 测试
```sh
node --test tests/unit/compiler.test.mjs
. engine/env.sh          # 沙箱专用：Chromium 路径与中文字体
IP_TRIALS_PER_DAY=100 sh work/dev-server.sh
node tests/e2e/web-flow.mjs --out evidence/r04/web-flow       # R04 作者流程 写一句→确认动作→看成品→留一句话→准备送出 + 收礼 + 越权 + 停用
node tests/e2e/r04-flow.mjs --out evidence/r04/flow            # 390×844 连续走查（含 01-home-390x844.png）
node tests/api/api-suite.mjs --out evidence/h1/api --restart-cmd "sh work/dev-server.sh"
node tests/e2e/ui-states.mjs --out evidence/h1/ui-states
node tests/e2e/marketing-shots.mjs                            # 重新截取首页图片（需要 Chromium）
node --test tests/unit/*.test.mjs                             # 编译器 + slug + SMTP（本地假 SMTP，openssl 自签证书）+ 付款辅助
node tests/api/payments-suite.mjs --out evidence/h4/payments  # 自己起 :8791 开发 + :8792 生产两台服务：转账全流程、过期、拒绝、重复确认、越权、Host 路由、SMTP
node tests/e2e/payment-ui.mjs --out evidence/h4/payment-ui    # Chromium：下单→扫码页→我已付款→运营确认→设地址→别名/子域名收礼
sh deploy/build-release.sh && node tests/release/release-smoke.mjs deploy/out/gift-site-<ver>.tgz --out evidence/r04/release/release-smoke.json
python3 tests/release/secret-scan.py deploy/out/gift-site-<ver>.tgz --out evidence/r04/release/secret-scan.json   # 不打印任何机密值
node tests/release/rollback-compat.mjs --old <旧版解包>/app --new <新版解包>/app --data <数据目录副本>
```

## 服务器安装（root，Ubuntu 24.04 x86_64）
```sh
# R04 发布：gift-site-20261107-4fd0c4366a.tgz sha256 934b01fde63163c28a1a1ec2c9ba31cd94ebba8044dd43d6137642e81981efc9（命令见 STATUS.md；temp.sh 下载必须 -X POST）
# 上一版：gift-site-20261105-9310a3fe47.tgz  sha256 eccb54d741f45138c52b36b68606a36f273c3e3cda70336208e3cbe8507b713d
curl -fsSL <tarball-url> -o /tmp/gift.tgz && echo '<sha256>  /tmp/gift.tgz' | sha256sum -c && mkdir -p /tmp/gift-rel && tar xzf /tmp/gift.tgz -C /tmp/gift-rel && bash /tmp/gift-rel/install.sh
```
install.sh：校验 SHA256SUMS → 创建 giftsite 用户与 /opt/gift-site/{releases,runtime,data,backups} → 解出自带 Node 22.23.4（不动系统 Node 20）
→ 缺 Pillow/fontTools/brotli 时 apt 安装 python3-pil python3-fonttools python3-brotli → 首次生成 gift-site.env（ADMIN_TOKEN 随机，MAILER=disabled）；
   已有 env 时**不改任何已有值**，只追加缺少的非机密键（GIFT_SUBDOMAIN_BASE、GIFT_SUBDOMAINS=0）和注释提示（PRICE_PAID_GIFT_FEN 等），不打印机密 → 建 data/payqr/
→ 备份上一版与数据库 → 迁移 → 切换 current → systemd gift-site.service 重启（127.0.0.1:8790）
→ 写 /etc/nginx/snippets/gift-site.conf，在 pkusi.com 的 443（以及提供内容的 80）server 块里插入一行 include（已存在则跳过），
   备份站点文件，`nginx -t` 失败自动回滚，成功 `systemctl reload nginx` → 打印健康检查。可重复执行。
### 邮件（Google Workspace，发件人 bran@pkusi.com）
1. 在 bran@pkusi.com 开两步验证 → https://myaccount.google.com/apppasswords 生成应用专用密码（Workspace 管理员需允许）。
2. 在服务器上（密码不进命令行、不进 shell 历史）：
   - 交互：`bash /opt/gift-site/current/deploy/set-smtp.sh --test-to 你的邮箱`（隐藏输入）
   - 或文件：把密码写进 `/root/smtp-pass.txt`（阿里云云助手请用“发送文件”，不要把密码放进命令内容），然后
     `bash /opt/gift-site/current/deploy/set-smtp.sh /root/smtp-pass.txt --test-to 你的邮箱 && shred -u /root/smtp-pass.txt`
   脚本只改 `MAILER`/`SMTP_*` 行（0640 root:giftsite），其余值保留，重启服务并打印 `health mailer`。
3. 单独再测：`cd /opt/gift-site/current && /opt/gift-site/runtime/node/bin/node apps/api/src/mail-test.mjs 你的邮箱` → 只打印 OK/FAILED。
   pkusi.com 已有 SPF（include:_spf.google.com）和 Google DKIM；建议再加 DMARC（`_dmarc` TXT），不是必须。

### 付费版（二维码商户转账，人工确认）
- 没有支付接口：买家扫码转账、备注写订单号、点「我已付款」→ 待核对；**只有运营在 `https://pkusi.com/gift/ops/jobs`（输入 ADMIN_TOKEN）核对收款记录后点「确认到账」才会生效**。任何回调/前端成功都不会自动到账。
- 开启需要三样：`PRICE_PAID_GIFT_FEN=<分>`（写进 gift-site.env 后 `systemctl restart gift-site`）、收款码（运营台上传，或 `install -o giftsite -g giftsite -m 640 wechat.png /opt/gift-site/data/payqr/wechat.png`；支付宝同理 `alipay.png|jpg`）、已有的 `ADMIN_TOKEN`（`grep ^ADMIN_TOKEN /opt/gift-site/gift-site.env`，不要外传）。缺任意一项，付费保持关闭（CAPABILITY_UNAVAILABLE）。
- API 上传收款码：`curl -X PUT -H "Authorization: Bearer $ADMIN_TOKEN" --data-binary @wechat.png https://pkusi.com/gift/api/v1/ops/payqr/wechat`
- 付费版包含（已实现）：独立地址、确认日起保存 365 天、不再占用“免费作品”名额。不包含：四场景完整礼物、照片角色（未完成，不出售）。
- 超时：未付款 30 分钟关闭；已点「我已付款」72 小时未核对显示超时，运营仍可确认。退款：运营在微信/支付宝手动退回后点「标记已退款」（系统不转账；地址释放，保存期恢复）。
- 可选：`ADMIN_NOTIFY_EMAIL=`（买家点「我已付款」时发信，需要 SMTP）、`SUPPORT_CONTACT=`（显示给需要人工处理的买家）。

### 付费作品地址
- 始终可用：`https://pkusi.com/gift/s/<slug>/`（同样的口令规则）。slug 只有在付款确认后才能由作者设置；3–30 位 a-z 0-9 -；删除作品/退款时释放。
- `https://<slug>.gift.pkusi.com/`（外部依赖，默认关闭）：
  1. Cloudflare DNS：`*.gift` → 服务器（代理或仅 DNS）。
  2. 边缘证书：Cloudflare 免费 Universal SSL 只覆盖 `pkusi.com` 与 `*.pkusi.com`，**不覆盖 `*.gift.pkusi.com`** → 需要 Advanced Certificate Manager（或 Total TLS），或改成仅 DNS（灰云）并在服务器上用 Let's Encrypt DNS-01 签 `*.gift.pkusi.com`。
  3. 源站证书放 `/etc/ssl/gift-wildcard/fullchain.pem` + `privkey.pem`（Cloudflare Origin CA 或 LE），然后
     `GIFT_WILDCARD=1 bash /tmp/gift-rel/install.sh`（可用 `GIFT_WILDCARD_CERT=` `GIFT_WILDCARD_KEY=` 指定路径）。脚本写 `/etc/nginx/sites-available/gift-wildcard.conf`（`server_name *.gift.pkusi.com;` → 127.0.0.1:8790，Host 透传），`nginx -t` 失败自动回滚，成功后把 env 里 `GIFT_SUBDOMAINS=1`，页面才开始显示子域名链接。
- Cookie 均为 host-only（不设 Domain），子域名之间、子域名与 pkusi.com 之间不共享会话。
回滚：`bash /opt/gift-site/current/deploy/rollback.sh <旧版本>`（R04 起；先备份 DB）或 `ln -sfn /opt/gift-site/releases/<旧版本> /opt/gift-site/current && systemctl restart gift-site`；数据库备份在 /opt/gift-site/backups/。
卸载 nginx 接入：删除站点文件中带 `# gift-site` 注释的那一行与 snippets/gift-site.conf，`nginx -t && systemctl reload nginx`。
