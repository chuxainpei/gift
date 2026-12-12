#!/bin/sh
# 停掉 start.sh 起的两个服务并确认端口空闲。可重复执行。
#   sh /home/ubuntu/night-gift/gift/preview/m4-night/stop.sh
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
GIFT_PORT=${GIFT_PORT:-8790}
PREVIEW_PORT=${PREVIEW_PORT:-8791}
RUN_DIR=${RUN_DIR:-/tmp/gift-m4-preview-run}

stop_one() {
  name=$1
  pidfile="$RUN_DIR/$name.pid"
  if [ ! -f "$pidfile" ]; then echo "$name：没有 pidfile（$pidfile）"; return 0; fi
  pid=$(cat "$pidfile" 2>/dev/null || true)
  if [ -z "$pid" ] || ! kill -0 "$pid" 2>/dev/null; then echo "$name：pid $pid 已不在运行"; rm -f "$pidfile"; return 0; fi
  kill "$pid" 2>/dev/null || true
  i=0
  while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 40 ]; do i=$((i + 1)); sleep 0.25; done
  if kill -0 "$pid" 2>/dev/null; then echo "$name：pid $pid 没有响应 SIGTERM，改用 SIGKILL"; kill -9 "$pid" 2>/dev/null || true; sleep 0.5; fi
  rm -f "$pidfile"
  echo "$name 已停止（pid $pid）"
}

stop_one preview
stop_one gift

echo
for port in "$PREVIEW_PORT" "$GIFT_PORT"; do
  if ss -ltn 2>/dev/null | grep -q ":$port "; then echo "端口 $port 仍被占用："; ss -ltnp 2>/dev/null | grep ":$port " || true; else echo "端口 $port 空闲"; fi
done
echo "日志保留在 $RUN_DIR（gift.log / preview.log），数据保留在 ${DATA_DIR:-/tmp/gift-m4-preview-data}"
