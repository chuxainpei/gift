#!/bin/sh
# =============================================================================
# 一条命令跑完整个验收走查（作者 → 收礼人 A → 收礼人 B → 限流探针 → 对比度 → 汇总）
#
#   sh /home/ubuntu/night-gift/gift/preview/m4-night/accept.sh
#
# 做什么：
#   1. 用 /tmp 下的全新 DATA_DIR / RUN_DIR 起 gift 服务（8790）+ 手机预览（8791）
#   2. drive-author.mjs      作者：预览首屏 → 写原话 → 刷新不丢 → 信箱 → 现站流程 → 写结尾信 → 生成 → 绑邮箱 → 开启分享
#   3. drive-recipient.mjs A 收礼人 A：锁定态零泄露 → 错口令被拒 → 解锁后两个入口立即可点 → 游戏里逐字出现原话
#   4. drive-recipient.mjs B 收礼人 B：解锁 → 直接读信 → 与 GET /gifts/:id/letter 交叉核对（作者写的结尾信）
#   5. probe-rate-limit.mjs  429 限流实测（第 1–N 次 202，第 N+1 次起 429 RATE_LIMITED）
#   6. measure-contrast.mjs  390×844 下逐元素实测对比度
#   7. collect-result.mjs    汇总成 result.json
#   8. 无论成败都用 trap 停掉两个服务并确认 8790/8791 空闲；任一步不是 pass 就 exit 1
#
# 产物：默认写回 <workspace>/evidence/m4-night/（截图、result.json、run.log、探针 JSON）。
#       想先看再覆盖：OUT=/tmp/path-out/accept sh accept.sh
#
# 可覆盖的环境变量：OUT PROFILE DATA_DIR RUN_DIR GIFT_PORT PREVIEW_PORT NODE CHROME PLAYWRIGHT
# 耗时：本机实测约 4–6 分钟（生成免费短篇那一步最慢）。
# =============================================================================
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
WORKSPACE=$(cd "$DIR/../../.." && pwd)
NODE=${NODE:-/home/ubuntu/dsh-feishu/runtime/node24/bin/node}
[ -x "$NODE" ] || NODE=$(command -v node)
GIFT_PORT=${GIFT_PORT:-8790}
PREVIEW_PORT=${PREVIEW_PORT:-8791}
# 每次都用全新目录：免费生成额度、限流计数、匿名会话都是干净的
STAMP=$(date +%Y%m%d-%H%M%S)
DATA_DIR=${DATA_DIR:-/tmp/gift-m4-accept-data-$STAMP}
RUN_DIR=${RUN_DIR:-/tmp/gift-m4-accept-run-$STAMP}
PROFILE=${PROFILE:-/tmp/gift-m4-accept-chrome-$STAMP}
OUT=${OUT:-$WORKSPACE/evidence/m4-night}

export OUT PROFILE DATA_DIR RUN_DIR GIFT_PORT PREVIEW_PORT ORIGIN="http://127.0.0.1:$PREVIEW_PORT" GIFT_ORIGIN="http://127.0.0.1:$GIFT_PORT"
export CHROME=${CHROME:-/usr/bin/google-chrome}
export PLAYWRIGHT=${PLAYWRIGHT:-$WORKSPACE/gift/engine/pixel-letter-studio/node_modules/playwright-core/index.mjs}

mkdir -p "$OUT"
LOG="$OUT/run.log"
: > "$LOG"
say() { printf '%s\n' "$*" | tee -a "$LOG"; }

# ---- 端口必须先空着：不能踩到别人的服务（8793 是另一位同事的）
for p in "$GIFT_PORT" "$PREVIEW_PORT"; do
  if ss -ltn 2>/dev/null | grep -q ":$p "; then
    say "端口 $p 已被占用，先停掉占用它的进程再跑（本脚本不会杀任何不是自己起的进程）"
    ss -ltnp 2>/dev/null | grep ":$p " || true
    exit 1
  fi
done

say "== accept.sh 开始 $(date -Is)"
say "   OUT=$OUT"
say "   DATA_DIR=$DATA_DIR"
say "   RUN_DIR=$RUN_DIR"
say "   PROFILE=$PROFILE"

# ---- 无论怎么退出都要停服务
stop_services() {
  sh "$DIR/stop.sh" >> "$LOG" 2>&1 || true
  # 再确认一次：只按 pidfile 里的 pid 补杀，绝不 pkill
  for name in preview gift; do
    pf="$RUN_DIR/$name.pid"
    [ -f "$pf" ] || continue
    pid=$(cat "$pf" 2>/dev/null || true)
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null || true; sleep 0.5; fi
    rm -f "$pf"
  done
  for p in "$PREVIEW_PORT" "$GIFT_PORT"; do
    if ss -ltn 2>/dev/null | grep -q ":$p "; then say "警告：端口 $p 仍被占用"; ss -ltnp 2>/dev/null | grep ":$p " || true; else say "端口 $p 空闲"; fi
  done
}
trap 'stop_services' EXIT
trap 'exit 130' INT TERM

# ---- 1. 起服务
say "-- 起服务"
sh "$DIR/start.sh" >> "$LOG" 2>&1

# ---- 2..6. 逐步跑，任一步失败就记下来，最后统一 exit 1
FAILED=""
step() {
  name=$1; shift
  say "-- $name"
  if "$@" >> "$LOG" 2>&1; then
    say "   $name: 通过"
  else
    say "   $name: 未通过（exit $?）"
    FAILED="$FAILED $name"
  fi
}

step "作者会话"            "$NODE" "$DIR/tests/drive-author.mjs"
step "收礼人会话 A（开始玩）" "$NODE" "$DIR/tests/drive-recipient.mjs" A
step "收礼人会话 B（直接读信）" "$NODE" "$DIR/tests/drive-recipient.mjs" B
step "429 限流实测"        "$NODE" "$DIR/tests/probe-rate-limit.mjs"
step "对比度实测"          "$NODE" "$DIR/tests/measure-contrast.mjs"

# ---- 7. 汇总（即使前面有失败也要生成 result.json，方便看是哪一步）
say "-- 汇总"
if "$NODE" "$DIR/tests/collect-result.mjs" >> "$LOG" 2>&1; then
  say "   汇总: 通过"
else
  say "   汇总: 未通过"
  FAILED="$FAILED collect"
fi

say "== accept.sh 结束 $(date -Is)"
if [ -n "$FAILED" ]; then
  say "未通过的步骤：$FAILED"
  say "看 $OUT/result.json 与 $OUT/run.log"
  exit 1
fi
say "全部通过。结果：$OUT/result.json"
exit 0
