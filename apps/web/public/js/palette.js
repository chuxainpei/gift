// 配色切换：与 BENIBIX «Pixel» 顶栏的 Colours 开关同构。
// 浅色档为默认（2026-11-11 起），深色档保留同一套 token 的推导结果。
//
// 只做四件事，且全部"原子"完成，不改任何布局属性，因此不会引起重排、不会闪白：
//   1) 切 <html data-palette="dark|light">
//   2) 同步 <meta name="theme-color">
//   3) 同步两个 <button> 的 aria-pressed
//   4) 记住选择（localStorage，隐私模式下静默失败）
//
// 顶栏可能在本脚本之后才渲染，所以挂了 MutationObserver 兜底；挂上即 disconnect。

const KEY = 'gift:palette';
const MODES = ['dark', 'light'];
const DEFAULT = 'light';
const THEME = { dark: '#0b1030', light: '#4f86f7' };
const root = document.documentElement;

function readStored() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

function writeStored(mode) {
  try { localStorage.setItem(KEY, mode); } catch { /* 隐私模式：忽略 */ }
}

function normalize(mode) {
  return MODES.includes(mode) ? mode : DEFAULT;
}

/** 立即应用调色板；persist=true 时同时写入 localStorage */
export function setPalette(mode, { persist = false } = {}) {
  const m = normalize(mode);

  if (root.getAttribute('data-palette') !== m) root.setAttribute('data-palette', m);
  // 让原生控件（滚动条、表单控件）跟着走，避免深色底配浅色滚动条
  if (root.style.colorScheme !== m) root.style.colorScheme = m;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && meta.getAttribute('content') !== THEME[m]) meta.setAttribute('content', THEME[m]);

  document.querySelectorAll('[data-palette-btn]').forEach((b) => {
    const on = b.dataset.paletteBtn === m;
    if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
  });

  if (persist) writeStored(m);
  return m;
}

/** 两档互换 */
export function togglePalette() {
  const next = root.getAttribute('data-palette') === 'light' ? 'dark' : 'light';
  return setPalette(next, { persist: true });
}

// ------------------------------------------------------------------ 挂载

let mounted = false;

const observer = new MutationObserver(() => {
  if (mount()) observer.disconnect();
});

function mount() {
  if (mounted) return true;

  const host = document.querySelector('.px-bar-in') || document.querySelector('.bar');
  if (!host) return false;

  // 顶栏里已经有开关（服务端注入 / 上次挂过）就不再重复挂
  if (host.querySelector('[data-palette-btn]')) {
    mounted = true;
    observer.disconnect();
    return true;
  }

  const box = document.createElement('div');
  box.className = 'px-col';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', '配色');
  box.innerHTML = MODES
    .map((m) => `<button type="button" class="px-col-btn" data-palette-btn="${m}" aria-pressed="false"`
      + ` title="${m === 'dark' ? '深色配色' : '浅色配色'}">${m === 'dark' ? '深色' : '浅色'}</button>`)
    .join('');

  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-palette-btn]');
    if (!btn) return;
    setPalette(btn.dataset.paletteBtn, { persist: true });
  });

  host.append(box);
  setPalette(root.getAttribute('data-palette') || readStored() || DEFAULT);

  mounted = true;
  observer.disconnect();
  return true;
}

// 首屏：先把档位定下来（此步在任何 DOM 查询前完成，避免浅色闪一下）
setPalette(readStored() || root.getAttribute('data-palette') || DEFAULT);

if (!mount() && document.body) {
  observer.observe(document.body, { childList: true, subtree: true });
  // 兜底：8 秒内没等到顶栏就放弃监听，不长期挂着 observer
  setTimeout(() => observer.disconnect(), 8000);
}

// 多标签页同步
window.addEventListener('storage', (e) => {
  if (e.key === KEY && MODES.includes(e.newValue)) setPalette(e.newValue);
});
