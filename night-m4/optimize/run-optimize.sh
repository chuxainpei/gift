#!/bin/bash
# 评分-优化循环：独立评审打分 -> 低于 90 的模块优化 -> 再评，最多 5 轮
export PATH=$HOME/.local/bin:/home/ubuntu/dsh-feishu/runtime/node24/bin:/home/ubuntu/dsh-feishu/runtime/node-v24.22.3-linux-x64/bin:$PATH
cd /home/ubuntu/night-gift || exit 1
O=/home/ubuntu/night-gift/optimize
LOG=$O/loop.log
MAX=${MAX_ROUNDS:-5}
START=${START_ROUND:-1}
cb() { codebuddy -p "$1" --model minimax-m4 --effort max --autocompact 1m \
  --permission-mode bypassPermissions --subagent-permission-mode bypassPermissions -y; }
cleanup() { sh /home/ubuntu/night-gift/gift/preview/m4-night/stop.sh >/dev/null 2>&1; pkill -u ubuntu -f 'chrome.*gift-m4' 2>/dev/null; }
echo "=== LOOP START $(date -Is) rounds=$START..$MAX ===" | tee -a $LOG
for R in $(seq $START $MAX); do
  mkdir -p $O/round-$R
  echo "--- round $R judge start $(date -Is) ---" | tee -a $LOG
  cb "$(sed "s/\$ROUND/$R/g" $O/JUDGE.md)" > $O/round-$R/judge.out 2>&1
  echo "--- round $R judge end $(date -Is) exit=$? ---" | tee -a $LOG
  cleanup
  if grep -q '"all_pass": *true' $O/round-$R/SCORES.json 2>/dev/null; then
    echo "=== ALL PASS at round $R $(date -Is) ===" | tee -a $LOG; echo "ALL_PASS $R" > $O/STATE; exit 0
  fi
  echo "--- round $R fix start $(date -Is) ---" | tee -a $LOG
  cb "$(sed "s/\$ROUND/$R/g" $O/FIX.md)" > $O/round-$R/fix.out 2>&1
  echo "--- round $R fix end $(date -Is) exit=$? ---" | tee -a $LOG
  cleanup
  echo "FIXED $R" > $O/STATE
done
R=$((MAX+1)); mkdir -p $O/round-$R
echo "--- final judge $(date -Is) ---" | tee -a $LOG
cb "$(sed "s/\$ROUND/$R/g" $O/JUDGE.md)" > $O/round-$R/judge.out 2>&1
cleanup
echo "=== LOOP END $(date -Is) ===" | tee -a $LOG; echo "DONE $R" > $O/STATE
