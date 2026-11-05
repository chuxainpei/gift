# 小程序最小接入流程

```text
1  GET  /catalog                         → capabilities / questionBank / routes / characterTemplates
2  POST /sessions/wechat {code}          → (未开通前：联调用网页匿名会话或测试 token)
3  POST /drafts {plan:"free", captureMode}
4  PATCH /drafts/:id  If-Match: rev      → names / answers / memories / characters / route / letters / sourceTexts
   409 REVISION_CONFLICT → 用 details.current 并排比较
5  (可选) POST /assets/uploads → PUT uploadTarget → POST /assets/:id/complete（purpose 先选；免费 1 张回忆照片）
6  POST /drafts/:id/validate            → missingFields 指到字段
7  POST /drafts/:id/confirm {revision, confirmedMemoryIds, exclusionAcknowledged:true} → snapshotId
8  POST /trials {snapshotId} + Idempotency-Key
   409 CONFIRMATION_REQUIRED.needsReplaceConfirmation → 二次确认后 confirmReplace:true
   429 QUOTA_EXCEEDED → Retry-After
9  GET  /jobs/:id  每 3 秒（前台），READY → giftId
10 播放：web-view 打开 /gift/g/:id/play/（未开 web-view 前不可用），或原生读取 GET /gifts/:id/manifest + resources
11 分享：需账户 → POST /gifts/:id/share {enable:true, password}；收礼端 POST /gifts/:id/unlock
```

## 验收边界
- 网站与 API 的验收证据在 `evidence/`（Chromium 桌面/390px 手机/微信 UA）；**不代表小程序真机通过**。
- 小程序真机、微信登录、支付、web-view 业务域名由 WorkBuddy 验证并回填。
- fixtures/ 里的两份草稿与样例 manifest 都是虚构数据。
