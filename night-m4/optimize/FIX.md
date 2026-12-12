# 优化任务（第 $ROUND 轮）

工作区 /home/ubuntu/night-gift。独立评审刚给出本轮分数：/home/ubuntu/night-gift/optimize/round-$ROUND/SCORES.md 和 SCORES.json。评分标准：optimize/RUBRIC.md。目标是每个模块都达到 90 分以上。

## 多智能体分工
用 TeamCreate 建团队，按低于 90 分的模块分给互不冲突的队友，每个队友只写自己负责的文件。机器内存约 3.6 GB：同时最多 3 名队友，用进程内子 Agent，不要开独立进程式 swarm。需要起服务时用 tmux 或后台进程，做完马上关。

## 规则
- 先修扣分最多、收益最大的点。每个修改都要用证据证明分数会涨（重跑走查、截图、测试、接口返回）。
- 可以修改本地快照 gift/ 下的现站源码（apps / packages / workers / tests / engine），但必须：保持原有测试通过（npm test 或 RUN.md 里写的测试命令）；把每处源码改动写进 gift/CHANGES-night.md（文件、改动、原因）；不要把 node_modules 或构建产物加入版本管理。
- 已知遗留可优先处理：直接读信读不到作者原话；解锁后播放器自动弹出一次；收礼人页 console 403；预览首屏与实验准备.md 写法不一致；漏斗第 2、3 步无事件、无 variant、无去重/首次/7 天窗口/导出；30 人同网测试限流；推广材料与代码数字核对。
- 推广材料和实验准备要写到能直接拿去用的程度，样例标为虚构故事。
- 结束时更新交付文档 research/线上礼物市场调查/MiniMax M4 夜间交付.md 和 DELIVERY_INDEX.md（标注本轮改了什么、状态），并在 optimize/round-$ROUND/FIXLOG.md 写本轮做了什么、预计各模块能到多少分、还剩什么。
- 收尾：所有后台服务关掉，端口 8790/8791 释放，无残留 chrome/node。

禁止：push 到任何 GitHub 仓库、部署到生产、对外发布、联系用户或商家、投放、收款。只在本工作区写文件。
