# 域名与平台需求

| 项 | 值 | 状态 |
|---|---|---|
| 网站 | `https://pkusi.com/gift/`（base path `/gift/`） | 部署包就绪；上线以 install.sh 实际执行结果为准 |
| API | `https://pkusi.com/gift/api/v1` | 同上 |
| 收礼链接 | `https://pkusi.com/gift/g/:giftId`（口令另告） | 同上 |
| 播放资源 | `https://pkusi.com/gift/g/:giftId/play/…`（Cookie 授权）或 `GET /gifts/:id/resources/:rid` | 同上 |
| 付费作品地址 | `https://pkusi.com/gift/s/<slug>/` | 已实现，无需额外 DNS |
| 独立子域名 | `https://<slug>.gift.pkusi.com/`（Host 路由已实现） | **外部依赖未就绪**：需要 `*.gift.pkusi.com` DNS + 边缘证书（Cloudflare 免费 Universal SSL 不覆盖二级通配，需 Advanced Certificate Manager，或改灰云 + Let's Encrypt 通配证书）+ 源站证书；之后 `GIFT_WILDCARD=1` 重新运行 install.sh。`subdomainsEnabled=false` 前小程序不要使用 |

小程序需要在微信后台配置（由 WorkBuddy 核对，Hark 不代为声称完成）：
- request 合法域名：`https://pkusi.com`
- uploadFile 合法域名：`https://pkusi.com`（上传走 `PUT /assets/:id/content`，若改用 wx.uploadFile 需服务端加 multipart 入口——见接口变更.md“待定”）
- downloadFile 合法域名：`https://pkusi.com`
- web-view 业务域名：如果选 web-view 播放，需在 `pkusi.com` 根目录放校验文件（**会触及 /var/www/pkusi，需站长同意**）；当前 `webViewEnabled=false`
- 服务器经 Cloudflare：确保微信回调/请求不被 Cloudflare 质询拦截
