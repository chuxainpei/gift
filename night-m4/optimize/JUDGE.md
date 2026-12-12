# 评审员任务（只评分，不改任何代码或文档）

你是严格的独立评审。工作区 /home/ubuntu/night-gift。评分标准见 /home/ubuntu/night-gift/optimize/RUBRIC.md，必须逐项打分。

做法：
1. 读 DELIVERY_INDEX.md、research/线上礼物市场调查/ 下的交付文档、推广材料.md、实验准备.md，以及 optimize/ 下历轮的 SCORES 和 FIXLOG（如有）。
2. 亲自验证：用 gift/preview/m4-night/start.sh 起服务（内存只有约 3.6 GB，别同时开多个重服务），跑现有验收脚本或自己写的最小检查，看截图（evidence/ 下的 png 可用图片读取能力看）。结束时用 stop.sh 关掉所有服务、释放 8790/8791、杀掉残留 chrome/node。
3. 把结果写到 /home/ubuntu/night-gift/optimize/round-$ROUND/SCORES.json，格式：
{"round": N, "modules": {"M1": {"score": 0-100, "items": [{"name": "...", "max": 20, "got": 15, "evidence": "文件或命令", "gap": "差在哪，怎么补"}]}, "M2": {...}, "M3": {...}, "M4": {...}, "M5": {...}}, "all_pass": true/false}
4. 同时写一份中文的 optimize/round-$ROUND/SCORES.md：一张表（模块 / 分数 / 最主要的扣分点），每个模块下列出要修的点，按收益排序。

禁止：push 到任何仓库、部署到生产、对外发布、联系任何人、收款。不要修改 optimize/ 之外的任何文件。
