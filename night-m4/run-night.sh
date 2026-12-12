#!/bin/bash
# 夜间任务启动器：minimax-m4 / effort=max / 上下文 1M / 多智能体（TeamCreate，不开 --swarm 独立进程）
export PATH=$HOME/.local/bin:/home/ubuntu/dsh-feishu/runtime/node24/bin:$PATH
cd /home/ubuntu/night-gift || exit 1
mkdir -p logs evidence
LOG="logs/run-$(date +%Y%m%d-%H%M).log"
{
  echo "=== START $(date -Is) ==="
  echo "model=minimax-m4 effort=max autocompact=1m"
  echo "node=$(command -v node) $(node -v) cli=$(codebuddy --version 2>/dev/null | tail -1)"
  free -m | head -3
} | tee -a "$LOG"

codebuddy -p "$(cat PROMPT.md)" \
  --model minimax-m4 \
  --effort max \
  --autocompact 1m \
  --permission-mode bypassPermissions \
  --subagent-permission-mode bypassPermissions \
  -y \
  2>&1 | tee -a "$LOG"

echo "=== END $(date -Is) exit=${PIPESTATUS[0]} ===" | tee -a "$LOG"
