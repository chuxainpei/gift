#!/bin/sh
# dev server for tests (sandbox): data outside the project dir; pidfile-based restart
cd "$(dirname "$0")/.."
[ -f /tmp/gift-server.pid ] && kill "$(cat /tmp/gift-server.pid)" 2>/dev/null; sleep 0.7
export DATA_DIR=${DATA_DIR:-/tmp/gift-data} LEASE_MS=${LEASE_MS:-8000} ALLOW_FAULT_INJECTION=1 WORKER_CONCURRENCY=${WORKER_CONCURRENCY:-2}
nohup node apps/api/src/server.mjs >> /tmp/gift-server.log 2>&1 &
echo $! > /tmp/gift-server.pid
sleep 1.5; curl -s -o /dev/null -w "health %{http_code}\n" http://127.0.0.1:8790/gift/api/health
