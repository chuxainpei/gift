#!/bin/sh
# 启动本机 gift 服务 + 手机预览服务（8791），写 pidfile，打印入口。
#   sh /home/ubuntu/night-gift/gift/preview/m4-night/start.sh
# 手机上打开需要把预览绑到网卡：PREVIEW_HOST=0.0.0.0 sh start.sh
#   （注意：gift 服务此时是开发模式——邮件验证码只在本地模拟、运营台用开发口令；只在你信任的网络里这么做）
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
GIFT_ROOT=$(cd "$DIR/../.." && pwd)
NODE=${NODE:-/home/ubuntu/dsh-feishu/runtime/node24/bin/node}
[ -x "$NODE" ] || NODE=$(command -v node)   # 需要 Node ≥ 22.5（node:sqlite）；本机验证用的是 Node 24
GIFT_PORT=${GIFT_PORT:-8790}
PREVIEW_PORT=${PREVIEW_PORT:-8791}
PREVIEW_HOST=${PREVIEW_HOST:-127.0.0.1}
DATA_DIR=${DATA_DIR:-/tmp/gift-m4-preview-data}
RUN_DIR=${RUN_DIR:-/tmp/gift-m4-preview-run}

mkdir -p "$RUN_DIR" "$DATA_DIR"

# 后台进程自己写 pidfile 再 exec，pid 与 pidfile 一致；setsid 让它不随启动它的 shell 退出
start_bg() {
  name=$1; shift
  pidfile="$RUN_DIR/$name.pid"
  log="$RUN_DIR/$name.log"
  if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    echo "$name 已在运行（pid $(cat "$pidfile")）"
    return 0
  fi
  rm -f "$pidfile"
  setsid sh -c 'echo $$ > "$1"; shift; exec "$@"' sh "$pidfile" "$@" >> "$log" 2>&1 &
  i=0
  while [ ! -s "$pidfile" ] && [ "$i" -lt 50 ]; do i=$((i + 1)); sleep 0.1; done
  echo "$name 已启动（pid $(cat "$pidfile" 2>/dev/null || echo '?')，日志 $log）"
}

wait_http() {
  url=$1; name=$2; i=0
  while [ "$i" -lt 60 ]; do
    if curl -fsS -o /dev/null "$url" 2>/dev/null; then echo "$name 就绪：$url"; return 0; fi
    i=$((i + 1)); sleep 0.5
  done
  echo "$name 没有在 30 秒内就绪：$url"; return 1
}

start_bg gift env DATA_DIR="$DATA_DIR" PORT="$GIFT_PORT" WORKER=1 IP_TRIALS_PER_DAY=100 \
  "$NODE" "$GIFT_ROOT/apps/api/src/server.mjs"
wait_http "http://127.0.0.1:$GIFT_PORT/gift/api/v1/health" "gift 服务"

start_bg preview env PREVIEW_PORT="$PREVIEW_PORT" PREVIEW_HOST="$PREVIEW_HOST" GIFT_PORT="$GIFT_PORT" \
  "$NODE" "$DIR/serve.mjs"
wait_http "http://127.0.0.1:$PREVIEW_PORT/" "预览服务"

echo
echo "手机预览入口（390×844 视口）  http://127.0.0.1:$PREVIEW_PORT/"
echo "首屏 A 版文案                http://127.0.0.1:$PREVIEW_PORT/?variant=A"
echo "首屏 B 版文案（默认）        http://127.0.0.1:$PREVIEW_PORT/?variant=B"
echo "公开虚构样例（经代理）       http://127.0.0.1:$PREVIEW_PORT/gift/sample/free-short/"
echo "现站制作流程（经代理）       http://127.0.0.1:$PREVIEW_PORT/gift/create"
echo "商品目录（经代理）           http://127.0.0.1:$PREVIEW_PORT/gift/api/v1/catalog"
if [ "$PREVIEW_HOST" = "0.0.0.0" ]; then
  echo
  echo "已绑定到所有网卡，手机可访问："
  for ip in $(hostname -I 2>/dev/null || true); do echo "  http://$ip:$PREVIEW_PORT/"; done
fi
echo
echo "停止：sh $DIR/stop.sh    （pidfile 与日志在 $RUN_DIR，数据在 $DATA_DIR）"
