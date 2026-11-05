# 路线目录与编译映射

| routeId | 场景 | 状态 | 方案 |
|---|---|---|---|
| free_short | S01 家门口（town 布局，信箱）→ S04 公园长椅（新增 `park` 布局） | **available**，已通过引擎校验器 + 浏览器完整通关 | free |
| campus | S01 → S02 校园长廊 → S03 图书馆 → S06 庆祝房间 | preparing（无生成按钮） | full |
| daily | S01 → S04 → S05 傍晚花园 → S06 | preparing（S05 布景未制作） | full |

## free_short 编译（packages/story-compiler，确定性，无 AI）
输入：已确认快照（两称呼、第 1 张确认的记忆卡、可选 1 张回忆照片、两个模板人物、可选开场/结尾信、Q28 答案）。输出 `story.json`（engine schema v1）：
- 2 章 / 2 场景 / 4 步：s01 读信箱便条（原话的引子）→ s02 走到公园（出口锁定直到 s01 完成）→ s03 在长椅旁找到“物件”（原话逐字分页，回忆进相册）→ s04 与对方对话 → 结尾信。
- 用户文本：原样保留，只做 `{`/`}` 转义为 `{lb}`/`{rb}`，超长按标点分页（不丢字）；标签（交互名）≤4 字。
- 系统文本：中性引导语，均登记在 `meta/compile-diagnostics.json → systemText`；无结尾信时使用标注“系统结尾框架”的 Q28 句式。
- 没有照片：相册用“布景插图（不是真实照片）”像素画；有照片：按用户裁切进入相册，`theme:"photo"`。
- 人物：两位模板人物（catalog.characterTemplates[].look → 引擎 chars.py），不调用照片 AI。
- 相同快照 + 相同 templateVersion → 字节相同的 story.json 与 contentHash（单元测试覆盖）。

## 版本策略
- `contractVersion` = gift-contract/1.0.0（破坏性变更才升主版本）。
- `templateVersion` = pls-gift-1.0.0：共享引擎 bundle（一次构建，所有作品共用；作品只含 data/ + assets/）。
- 每个作品版本记录 templateVersion、storySchemaVersion、artifactId、assetManifestHash；旧版本按原 templateVersion 播放，不被新引擎静默改动。
