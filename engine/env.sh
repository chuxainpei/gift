# dev/CI browser environment for this sandbox (aarch64, no root): @sparticuz/chromium headless shell + Noto Sans SC
# (re)creates /tmp/chromium from /workspace/work/chr if the sandbox /tmp was wiped
if [ ! -x /tmp/chromium ] && [ -d /workspace/work/chr ]; then (cd /workspace/work/chr && node -e "import('@sparticuz/chromium').then(m=>m.default.executablePath('/workspace/work/chr/arm'))" >/dev/null 2>&1); fi
mkdir -p /tmp/fonts/cjk && [ -f /tmp/fonts/cjk/NotoSansSC-Regular.otf ] || cp /workspace/work/chr/fonts/*.otf /tmp/fonts/cjk/ 2>/dev/null
export CHROMIUM=${CHROMIUM:-/tmp/chromium}
export FONTCONFIG_FILE=${FONTCONFIG_FILE:-/tmp/fonts/fonts.conf}
