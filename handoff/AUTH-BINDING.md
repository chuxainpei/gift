# 认证与绑定

## 网页（已实现）
- **作者会话**：`POST /sessions/anonymous` 下发 HttpOnly Cookie `gs_sid`（Path=/gift/，生产 Secure，SameSite=Lax，30 天）。`GET /session` 返回 `csrfToken`，所有写请求带 `X-CSRF-Token`。服务端还校验 Origin 请求头（生产要求 `https://pkusi.com`）。
- **邮箱验证码绑定**：`POST /auth/email/start {email}` → 6 位码（10 分钟，5 次尝试；1 次/分钟/邮箱，10 次/小时/IP）；`POST /auth/email/verify {email, code}` → 当前匿名身份升级为账户；若该邮箱已有账户，草稿/作品/任务合并到已有账户并换发新会话（防会话固定）。
  - 开发模式 `MAILER=dev`：不发信，验证码直接返回给页面并明确标“开发模式”。**`NODE_ENV=production` 时强制关闭**。
  - 生产 `MAILER=smtp`（需配置 SMTP_*）；未配置时 `accountBindingEnabled=false`，`/auth/email/start` 返回 `CAPABILITY_UNAVAILABLE`，分享不可用但试玩不受影响。
- **收礼人**：`POST /gifts/:id/unlock {password}` 下发 `gr_<giftId>` HttpOnly Cookie（7 天），只授予该作品当前 accessRevision 的只读权；改口令、停用、替换、删除时 accessRevision+1，旧会话立即失效。口令只存 scrypt 哈希，不进 URL、日志、事件。

## 小程序（预留，未开通）
- `POST /sessions/wechat {code}`：服务端 code2Session，返回不透明会话 token（小程序不用 Cookie，用 `Authorization: Bearer <token>`）。**需要 AppID/AppSecret 后才开通**，现在返回 `CAPABILITY_UNAVAILABLE`。
- `POST /sessions/link`：网页账户与微信身份合并（同邮箱验证码流程），同上未开通。
- 小程序端收礼：同样用 `unlock`，拿到的会话 token 访问 `GET /gifts/:id/manifest` 和 `GET /gifts/:id/resources/:rid`（每次请求都校验权限，`Cache-Control: private, no-store`）。

## 私密测试凭据
不入包。联调时由 Hark 在服务器 `/opt/gift-site/gift-site.env` 中配置（如 ADMIN_TOKEN），通过安全渠道单独交付；测试作品口令按需临时设置后告知。
