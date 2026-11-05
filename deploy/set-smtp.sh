#!/usr/bin/env bash
# Configure outgoing mail (Google Workspace SMTP as bran@pkusi.com) without the password ever appearing on a command line.
#   printf '%s' "$APP_PASSWORD" | sudo bash set-smtp.sh            # password from stdin
#   sudo bash set-smtp.sh /root/smtp-pass.txt                        # password from a file (first line); delete the file afterwards
#   sudo bash set-smtp.sh                                            # interactive: asks without echo
#   sudo bash set-smtp.sh --test-to you@example.com [file]           # also send one test mail after the restart
# Writes/updates MAILER=smtp + SMTP_* in /opt/gift-site/gift-site.env (root:giftsite 0640), keeps every other line, restarts gift-site,
# prints the health "mailer" field. Never prints the password. Overridable: SMTP_HOST SMTP_PORT SMTP_USER SMTP_FROM GIFT_ENV_FILE.
set -Eeuo pipefail
ENVF="${GIFT_ENV_FILE:-/opt/gift-site/gift-site.env}"
HOST="${SMTP_HOST:-smtp.gmail.com}"
PORT="${SMTP_PORT:-465}"
USER_="${SMTP_USER:-bran@pkusi.com}"
FROM="${SMTP_FROM:-我记忆里的可爱的你 <bran@pkusi.com>}"
TEST_TO=""; SRC=""
while [ $# -gt 0 ]; do case "$1" in --test-to) TEST_TO="$2"; shift 2;; -h|--help) sed -n 2,9p "$0"; exit 0;; *) SRC="$1"; shift;; esac; done
[ "$(id -u)" = 0 ] || [ -n "${GIFT_ENV_FILE:-}" ] || { echo "run as root"; exit 1; }
[ -f "$ENVF" ] || { echo "env file $ENVF not found — run install.sh first"; exit 1; }

if [ -n "$SRC" ]; then
  [ -r "$SRC" ] || { echo "cannot read $SRC"; exit 1; }
  IFS= read -r PASS < "$SRC" || true
elif [ ! -t 0 ]; then
  IFS= read -r PASS || true
else
  read -rs -p "App password for $USER_ (input hidden): " PASS; echo
fi
PASS="$(printf '%s' "${PASS:-}" | tr -d ' \t\r\n')"   # Google shows app passwords as "abcd efgh ijkl mnop"
[ -n "$PASS" ] || { echo "no password given — nothing changed"; exit 1; }
# characters that are safe unquoted in a systemd EnvironmentFile and when the file is sourced by bash
if ! printf '%s' "$PASS" | grep -Eq '^[A-Za-z0-9._!@%^*+=:,/-]{8,128}$'; then
  echo "password contains characters this script will not write unquoted (allowed: letters, digits . _ ! @ % ^ * + = : , / -; 8–128 chars) — nothing changed"; exit 1
fi
case "$FROM" in *'"'*|*'\'*|*'$'*|*'`'*) echo "SMTP_FROM must not contain quotes, backslash, \$ or backtick"; exit 1;; esac

TMP="$(mktemp "$(dirname "$ENVF")/.gift-site.env.XXXXXX")"; chmod 600 "$TMP"
trap 'rm -f "$TMP"' EXIT
grep -Ev '^[[:space:]]*(MAILER|SMTP_HOST|SMTP_PORT|SMTP_SECURE|SMTP_USER|SMTP_PASS|SMTP_FROM)=|^# mail \(set by set-smtp.sh' "$ENVF" > "$TMP" || true
{
  echo "# mail (set by set-smtp.sh $(TZ=Asia/Shanghai date +%F))"
  echo "MAILER=smtp"
  echo "SMTP_HOST=$HOST"
  echo "SMTP_PORT=$PORT"
  [ "$PORT" = 465 ] && echo "SMTP_SECURE=1" || echo "SMTP_SECURE=0"
  echo "SMTP_USER=$USER_"
  printf 'SMTP_PASS=%s\n' "$PASS"
  echo "SMTP_FROM=\"$FROM\""
} >> "$TMP"
unset PASS
if getent group giftsite >/dev/null 2>&1 && [ "$(id -u)" = 0 ]; then chown root:giftsite "$TMP"; fi
chmod 640 "$TMP"
mv "$TMP" "$ENVF"; trap - EXIT
echo "updated $ENVF (MAILER=smtp, SMTP_HOST=$HOST:$PORT, SMTP_USER=$USER_; password stored, not shown; mode $(stat -c '%a %U:%G' "$ENVF"))"

if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files gift-site.service >/dev/null 2>&1 && [ -z "${GIFT_NO_RESTART:-}" ]; then
  systemctl restart gift-site.service
  P="$(grep -E '^PORT=' "$ENVF" | tail -n1 | cut -d= -f2)"; P="${P:-8790}"
  for i in $(seq 1 20); do curl -fsS -o /dev/null "http://127.0.0.1:$P/gift/api/health" 2>/dev/null && break; sleep 1; done
  echo "health mailer: $(curl -fsS "http://127.0.0.1:$P/gift/api/health" 2>/dev/null | grep -o '"mailer":"[a-z]*"' || echo 'unknown (service not answering)')"
fi
if [ -n "$TEST_TO" ]; then
  APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  NODE="/opt/gift-site/runtime/node/bin/node"; [ -x "$NODE" ] || NODE="$(command -v node)"
  "$NODE" "$APP/apps/api/src/mail-test.mjs" "$TEST_TO" --env "$ENVF" || true
fi
