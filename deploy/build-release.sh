#!/bin/sh
# Build the self-contained release tarball (no build step on the server):
#   sh deploy/build-release.sh  →  deploy/out/gift-site-<version>.tgz (+ .sha256)
# Contents: install.sh · VERSION · SHA256SUMS · deploy/ templates · runtime/ pinned Node 22 linux-x64 · app/ (prebuilt web,
# API, worker, contract, compiler, shared engine bundle, engine production tools + pure-JS ajv deps).
set -eu
WP="$(cd "$(dirname "$0")/.." && pwd)"; cd "$WP"
NODE_TXZ=deploy/vendor/node-v22.23.4-linux-x64.tar.xz
[ -f "$NODE_TXZ" ] || { echo "missing $NODE_TXZ (download https://nodejs.org/dist/v22.23.4/node-v22.23.4-linux-x64.tar.xz)"; exit 1; }
( cd deploy/vendor && grep " node-v22.23.4-linux-x64.tar.xz\$" SHASUMS256.txt | sha256sum -c --quiet ) && echo "node tarball sha256 ok"
node engine/build-bundle.mjs
TV=$(node -e "console.log(JSON.parse(require('fs').readFileSync('packages/gift-contract/catalog.json','utf8')).templateVersion)")
STAGE=deploy/out/stage; rm -rf "$STAGE"; mkdir -p "$STAGE/app" "$STAGE/runtime" "$STAGE/deploy"
cp_tree() { mkdir -p "$STAGE/app/$1"; (cd "$1" && tar cf - --exclude=__pycache__ --exclude='*.pyc' --exclude=out --exclude=node_modules .) | (cd "$STAGE/app/$1" && tar xf - 2>/dev/null); }
cp_tree apps/api; cp_tree apps/web/public; cp_tree workers/production; cp_tree packages/gift-contract; cp_tree packages/story-compiler
cp_tree "engine/bundle/$TV"
E=engine/pixel-letter-studio; mkdir -p "$STAGE/app/$E/node_modules"
for d in tools schema vendor game; do cp_tree "$E/$d"; done  # game/ sources are read by make_font.py for UI glyphs
cp "$E/THIRD_PARTY_NOTICES.md" "$E/package.json" "$E/package-lock.json" "$STAGE/app/$E/"
for m in ajv fast-deep-equal fast-uri json-schema-traverse require-from-string; do cp -R "$E/node_modules/$m" "$STAGE/app/$E/node_modules/"; done
cp package.json package-lock.json "$STAGE/app/"
cp deploy/install.sh "$STAGE/install.sh"; chmod +x "$STAGE/install.sh"
cp deploy/templates/gift-site.service deploy/templates/gift-site.nginx.conf deploy/templates/nginx_include.py deploy/templates/gift-wildcard.nginx.conf deploy/set-smtp.sh "$STAGE/deploy/"
mkdir -p "$STAGE/app/deploy" && cp deploy/set-smtp.sh "$STAGE/app/deploy/set-smtp.sh" && chmod +x "$STAGE/app/deploy/set-smtp.sh"  # → /opt/gift-site/current/deploy/set-smtp.sh
cp "$NODE_TXZ" "$STAGE/runtime/"
HASH=$(cd "$STAGE/app" && find . -type f | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-10)
CV=$(node -e "import('./packages/gift-contract/index.mjs').then(m=>console.log(m.CONTRACT_VERSION))")
VER="$(TZ=Asia/Shanghai date +%Y%m%d)-$HASH"; echo "$VER" > "$STAGE/VERSION"
printf '{"version":"%s","templateVersion":"%s","contractVersion":"%s","node":"v22.23.4 linux-x64 (bundled)","builtAt":"%s"}\n' "$VER" "$TV" "$CV" "$(date -u +%FT%TZ)" > "$STAGE/app/RELEASE.json"
(cd "$STAGE" && find . -type f ! -name SHA256SUMS | LC_ALL=C sort | xargs sha256sum > SHA256SUMS)
OUT="deploy/out/gift-site-$VER.tgz"
(cd "$STAGE" && tar --owner=0 --group=0 -czf "../gift-site-$VER.tgz" .)
(cd deploy/out && sha256sum "gift-site-$VER.tgz" > "gift-site-$VER.tgz.sha256")
rm -rf "$STAGE"
echo "release: $OUT ($(du -h "$OUT" | cut -f1))"; cat "$OUT.sha256"
