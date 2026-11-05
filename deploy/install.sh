#!/usr/bin/env bash
# 「我记忆里的可爱的你」 gift-site installer — idempotent; run as root from the extracted release directory:
#   bash /tmp/gift-rel/install.sh
# Installs into /opt/gift-site (release dirs + `current` symlink, bundled Node 22 runtime, data dir, env file),
# backs up the previous release and the database, runs migrations, (re)starts gift-site.service on 127.0.0.1:$PORT,
# adds ONE include line for /gift/ to the pkusi.com nginx server block(s) (backup + nginx -t + automatic rollback),
# and prints a health check. Never touches other nginx locations, /var/www/pkusi, cron, or the system Node.
# Optional: GIFT_WILDCARD=1 (default off) also writes a separate nginx server block for *.gift.pkusi.com paid-gift subdomains —
# only when GIFT_WILDCARD_CERT / GIFT_WILDCARD_KEY exist (wildcard DNS + edge TLS are external prerequisites, see RUN.md).
# Existing values in /opt/gift-site/gift-site.env are never changed (missing non-secret keys are appended); secrets are never printed.
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PREFIX=/opt/gift-site
PORT="${GIFT_PORT:-8790}"
SITE_FILE="${GIFT_NGINX_SITE:-/etc/nginx/sites-enabled/pkusi}"
SNIPPET=/etc/nginx/snippets/gift-site.conf
WILDCARD="${GIFT_WILDCARD:-0}"
SUB_BASE="${GIFT_SUBDOMAIN_BASE:-gift.pkusi.com}"
WC_CERT="${GIFT_WILDCARD_CERT:-/etc/ssl/gift-wildcard/fullchain.pem}"
WC_KEY="${GIFT_WILDCARD_KEY:-/etc/ssl/gift-wildcard/privkey.pem}"
WC_CONF=/etc/nginx/sites-available/gift-wildcard.conf
VERSION="$(cat "$HERE/VERSION")"
TS="$(date +%Y%m%d-%H%M%S)"
say() { printf '\n== %s\n' "$*"; }
warn() { printf '!! %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }

say "gift-site $VERSION → $PREFIX (port $PORT)"
( cd "$HERE" && sha256sum -c --quiet SHA256SUMS ) && echo "release files verified (SHA256SUMS)"

# ---------------------------------------------------------------- system user + dirs
id giftsite >/dev/null 2>&1 || useradd --system --home-dir "$PREFIX" --shell /usr/sbin/nologin giftsite
mkdir -p "$PREFIX/releases" "$PREFIX/runtime" "$PREFIX/data" "$PREFIX/backups" "$PREFIX/data/payqr"
chown giftsite:giftsite "$PREFIX/data" "$PREFIX/data/payqr"; chmod 750 "$PREFIX/data" "$PREFIX/data/payqr"

# ---------------------------------------------------------------- Node 22 runtime (bundled, pinned; system node untouched)
NODE_DIR="$PREFIX/runtime/$(basename "$HERE/runtime/"node-*.tar.xz .tar.xz)"
if [ ! -x "$NODE_DIR/bin/node" ]; then
  say "installing bundled $(basename "$NODE_DIR")"
  tar -xJf "$HERE"/runtime/node-*.tar.xz -C "$PREFIX/runtime"
fi
ln -sfn "$NODE_DIR" "$PREFIX/runtime/node"
echo "node $("$PREFIX/runtime/node/bin/node" -v) (system node: $(command -v node >/dev/null && node -v || echo none) — unchanged)"

# ---------------------------------------------------------------- Python imaging deps for the production worker (no browser needed)
if python3 -c 'import PIL, fontTools, brotli' 2>/dev/null; then echo "python3 Pillow/fontTools/brotli present"
else
  say "installing python3-pil python3-fonttools python3-brotli (apt)"
  export DEBIAN_FRONTEND=noninteractive
  for i in 1 2 3; do
    if timeout 240 apt-get -qq -o DPkg::Lock::Timeout=60 update >/dev/null 2>&1 && timeout 240 apt-get -qq -o DPkg::Lock::Timeout=60 install -y --no-install-recommends python3-pil python3-fonttools python3-brotli >/dev/null 2>&1; then break; fi
    warn "apt attempt $i failed, retrying in 10 s"; sleep 10
  done
  python3 -c 'import PIL, fontTools, brotli' 2>/dev/null && echo "python deps ok" || warn "python deps missing: the site will serve, but gift production and photo uploads report FAILED until they are installed"
fi

# ---------------------------------------------------------------- env file (created once; secrets generated locally, never printed)
ENVF="$PREFIX/gift-site.env"
if [ ! -f "$ENVF" ]; then
  umask 077
  cat > "$ENVF" <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=$PORT
BASE_PATH=/gift
PUBLIC_ORIGIN=https://pkusi.com
DATA_DIR=$PREFIX/data
PYTHON=/usr/bin/python3
WORKER=1
WORKER_CONCURRENCY=1
COOKIE_SECURE=1
TRUST_PROXY=1
ADMIN_TOKEN=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
# mail (account binding codes, order notices): disabled until configured with
#   printf '%s' "<google app password>" | bash /opt/gift-site/current/deploy/set-smtp.sh
MAILER=disabled
EOF
  chown root:giftsite "$ENVF"; chmod 640 "$ENVF"; umask 022
  echo "created $ENVF (ADMIN_TOKEN inside; not printed)"
else
  sed -i "s/^PORT=.*/PORT=$PORT/" "$ENVF"; echo "kept existing $ENVF (values unchanged)"
fi
# non-secret keys added in later releases: appended only when missing, existing values are kept as they are
ensure_key() { grep -Eq "^[[:space:]]*$1=" "$ENVF" || { printf '%s=%s\n' "$1" "$2" >> "$ENVF"; echo "env: added $1"; }; }
ensure_hint() { grep -Eq "^[[:space:]]*#?[[:space:]]*$1=" "$ENVF" || printf '# %s\n# %s=%s\n' "$3" "$1" "$2" >> "$ENVF"; }
ensure_key GIFT_SUBDOMAIN_BASE "$SUB_BASE"
ensure_key GIFT_SUBDOMAINS 0
ensure_hint PRICE_PAID_GIFT_FEN 3900 "paid version price in fen (3900 = ¥39.00); while unset the paid checkout stays closed"
ensure_hint ADMIN_NOTIFY_EMAIL ops@example.com "optional: who gets a mail when a buyer taps 我已付款 (needs MAILER=smtp)"
ensure_hint SUPPORT_CONTACT bran@pkusi.com "optional: contact shown to buyers whose transfer needs a human"
ensure_hint ORDER_UNPAID_TTL_SEC 1800 "unpaid orders close after this many seconds"
ensure_hint ORDER_REVIEW_TTL_SEC 259200 "claimed transfers not reviewed in time show EXPIRED (admin can still confirm)"
chown root:giftsite "$ENVF"; chmod 640 "$ENVF"
WC_READY=0
if [ "$WILDCARD" = 1 ]; then
  if [ -s "$WC_CERT" ] && [ -s "$WC_KEY" ]; then WC_READY=1; sed -i "s/^GIFT_SUBDOMAINS=.*/GIFT_SUBDOMAINS=1/" "$ENVF"
  else warn "GIFT_WILDCARD=1 but $WC_CERT / $WC_KEY missing — wildcard subdomains NOT enabled (alias /gift/s/<slug>/ still works)"; sed -i "s/^GIFT_SUBDOMAINS=.*/GIFT_SUBDOMAINS=0/" "$ENVF"; fi
fi

# ---------------------------------------------------------------- release + backups
REL="$PREFIX/releases/$VERSION"
PREV="$(readlink -f "$PREFIX/current" 2>/dev/null || true)"
if [ -n "$PREV" ] && [ -d "$PREV" ] && [ "$PREV" != "$REL" ]; then
  tar -czf "$PREFIX/backups/release-$(basename "$PREV")-$TS.tgz" -C "$PREFIX/releases" "$(basename "$PREV")" && echo "backed up previous release $(basename "$PREV")"
fi
if [ -f "$PREFIX/data/gift.db" ]; then
  "$PREFIX/runtime/node/bin/node" --disable-warning=ExperimentalWarning "${PREV:-$HERE/app}/apps/api/src/migrate.mjs" --backup "$PREFIX/backups/gift-db-$TS.db" >/dev/null 2>&1 \
    && echo "database backed up → backups/gift-db-$TS.db" || { cp -a "$PREFIX/data/gift.db" "$PREFIX/backups/gift-db-$TS.raw.db"; echo "database copied (raw) → backups/gift-db-$TS.raw.db"; }
fi
chown -R giftsite:giftsite "$PREFIX/data"
rm -rf "$REL.tmp"; cp -a "$HERE/app" "$REL.tmp"; rm -rf "$REL"; mv "$REL.tmp" "$REL"
chown -R root:root "$REL"; chmod -R go-w "$REL"
{ ls -1dt "$PREFIX"/backups/release-* 2>/dev/null || true; } | tail -n +6 | xargs -r rm -f
{ ls -1dt "$PREFIX"/backups/gift-db-* 2>/dev/null || true; } | tail -n +11 | xargs -r rm -f

# ---------------------------------------------------------------- migrations (as the service user), then switch + restart
say "migrations"
sudo_u() { if command -v runuser >/dev/null; then runuser -u giftsite -- "$@"; else su -s /bin/sh giftsite -c "$*"; fi; }
( set -a; . "$ENVF"; set +a; cd "$REL" && sudo_u env NODE_ENV=production DATA_DIR="$PREFIX/data" "$PREFIX/runtime/node/bin/node" --disable-warning=ExperimentalWarning apps/api/src/migrate.mjs )
ln -sfn "$REL" "$PREFIX/current"
sed "s/__PORT__/$PORT/g" "$HERE/deploy/gift-site.service" > /etc/systemd/system/gift-site.service
systemctl daemon-reload
systemctl enable gift-site.service >/dev/null 2>&1 || true
systemctl restart gift-site.service
for i in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT/gift/api/health" 2>/dev/null && break; sleep 1; done

# ---------------------------------------------------------------- nginx: snippet + one include in the pkusi.com server block(s)
say "nginx /gift/ location"
mkdir -p /etc/nginx/snippets
sed "s/__PORT__/$PORT/g" "$HERE/deploy/gift-site.nginx.conf" > "$SNIPPET.new"
TARGET="$(readlink -f "$SITE_FILE")"
cp -a "$TARGET" "$PREFIX/backups/nginx-$(basename "$TARGET")-$TS"
[ -f "$SNIPPET" ] && cp -a "$SNIPPET" "$PREFIX/backups/gift-site.conf-$TS"
mv "$SNIPPET.new" "$SNIPPET"
set +e
INC="$(python3 "$HERE/deploy/nginx_include.py" "$TARGET")"; RC=$?
set -e
echo "$INC"
if [ $RC -ne 0 ]; then
  warn "could not find the pkusi.com server block in $TARGET — nginx NOT changed. Add manually inside it:  include $SNIPPET;"
elif nginx -t >/tmp/gift-nginx-test.log 2>&1; then
  systemctl reload nginx && echo "nginx -t ok, reloaded"
else
  warn "nginx -t FAILED — rolling back"; tail -n 5 /tmp/gift-nginx-test.log
  cp -a "$PREFIX/backups/nginx-$(basename "$TARGET")-$TS" "$TARGET"
  if [ -f "$PREFIX/backups/gift-site.conf-$TS" ]; then cp -a "$PREFIX/backups/gift-site.conf-$TS" "$SNIPPET"; else rm -f "$SNIPPET"; fi
  nginx -t >/dev/null 2>&1 && echo "rollback ok (nginx config restored and valid)" || warn "nginx still invalid after rollback — check manually"
fi

# ---------------------------------------------------------------- optional: *.gift.pkusi.com wildcard server block (GIFT_WILDCARD=1 only)
if [ "$WC_READY" = 1 ]; then
  say "nginx wildcard server block for *.$SUB_BASE"
  WC_BAK=""; [ -f "$WC_CONF" ] && { WC_BAK="$PREFIX/backups/gift-wildcard.conf-$TS"; cp -a "$WC_CONF" "$WC_BAK"; }
  sed -e "s/__PORT__/$PORT/g" -e "s#__BASE__#$SUB_BASE#g" -e "s#__CERT__#$WC_CERT#g" -e "s#__KEY__#$WC_KEY#g" "$HERE/deploy/gift-wildcard.nginx.conf" > "$WC_CONF"
  if [ -d /etc/nginx/sites-enabled ]; then ln -sfn "$WC_CONF" /etc/nginx/sites-enabled/gift-wildcard.conf; WC_LINK=/etc/nginx/sites-enabled/gift-wildcard.conf
  else ln -sfn "$WC_CONF" /etc/nginx/conf.d/gift-wildcard.conf; WC_LINK=/etc/nginx/conf.d/gift-wildcard.conf; fi
  if nginx -t >/tmp/gift-nginx-wc.log 2>&1; then systemctl reload nginx && echo "wildcard server block active (server_name *.$SUB_BASE → 127.0.0.1:$PORT)"
  else
    warn "nginx -t FAILED with the wildcard block — rolling it back"; tail -n 5 /tmp/gift-nginx-wc.log
    rm -f "$WC_LINK"; if [ -n "$WC_BAK" ]; then cp -a "$WC_BAK" "$WC_CONF"; else rm -f "$WC_CONF"; fi
    sed -i "s/^GIFT_SUBDOMAINS=.*/GIFT_SUBDOMAINS=0/" "$ENVF"; systemctl restart gift-site.service
    nginx -t >/dev/null 2>&1 && echo "rollback ok" || warn "nginx still invalid — check manually"
  fi
elif [ -f "$WC_CONF" ]; then echo "note: $WC_CONF exists from an earlier run and was left unchanged (GIFT_WILDCARD not set)"
else echo "wildcard subdomains: off (default). Paid gifts use https://pkusi.com/gift/s/<slug>/ — see RUN.md to enable *.${SUB_BASE}"; fi

# ---------------------------------------------------------------- health check
say "health"
systemctl is-active gift-site.service || true
H="$(curl -sS -m 10 "http://127.0.0.1:$PORT/gift/api/health" || true)"; echo "local api: ${H:0:600}"
echo "local web /gift/: $(curl -s -o /dev/null -m 10 -w '%{http_code}' "http://127.0.0.1:$PORT/gift/")"
CAPS="$(curl -sS -m 10 "http://127.0.0.1:$PORT/gift/api/v1/catalog" 2>/dev/null | grep -o '"paymentEnabled":[a-z]*\|"accountBindingMode":"[a-z]*"\|"subdomainsEnabled":[a-z]*' | tr '\n' ' ' || true)"
echo "capabilities: ${CAPS:-unknown}"
[ "$WC_READY" = 1 ] && echo "nginx https Host <probe>.$SUB_BASE: $(curl -sk -o /dev/null -m 10 -w '%{http_code}' --resolve "probe-check.$SUB_BASE:443:127.0.0.1" "https://probe-check.$SUB_BASE/") (404 expected: no such slug)"
echo "nginx https Host pkusi.com /gift/: $(curl -sk -o /dev/null -m 10 -w '%{http_code}' -H 'Host: pkusi.com' https://127.0.0.1/gift/)"
echo "nginx https SNI pkusi.com /gift/api/health: $(curl -sk -o /dev/null -m 10 -w '%{http_code}' --resolve pkusi.com:443:127.0.0.1 https://pkusi.com/gift/api/health)"
echo "nginx root / (unchanged site): $(curl -sk -o /dev/null -m 10 -w '%{http_code}' --resolve pkusi.com:443:127.0.0.1 https://pkusi.com/)"
journalctl -u gift-site.service -n 8 --no-pager 2>/dev/null | cut -c1-220 || true
echo "done: $VERSION · data $PREFIX/data · env $ENVF · logs: journalctl -u gift-site"
