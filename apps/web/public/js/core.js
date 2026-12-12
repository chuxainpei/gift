// Shared client core: base path, API client (CSRF + error mapping), router, safe HTML, toasts, dialogs, events.
import { detectLocale, applyLocale, stripLocale, localePath, applyShell, isBilingualPath, t } from './i18n.js';

export const BASE = (document.querySelector('meta[name=gift-base]')?.content ?? '').replace(/\/$/, '');
export const API = `${BASE}/api/v1`;

// 语言先于任何渲染确定：<html lang> 与词典都按 URL 前缀就位
applyLocale(detectLocale());
// 页面壳文案（顶栏/页脚/语言切换）就位后再渲染视图
try { applyShell(); } catch { /* 词典缺失不应阻断渲染 */ }

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** escape any user/server text before it touches innerHTML */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const cp = (s) => [...String(s ?? '')].length;
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

// ------------------------------------------------------------ session + API
let csrf = null; let sessionInfo = null; let catalogCache = null;
export class ApiFail extends Error { constructor(status, err, requestId) { super(err?.message || '网络好像断开了'); this.status = status; this.code = err?.code || (status === 0 ? 'NETWORK' : 'INTERNAL_ERROR'); this.fieldErrors = err?.fieldErrors || []; this.details = err?.details; this.retryable = err?.retryable ?? status === 0; this.requestId = requestId; } }
export async function api(method, path, body, { headers = {}, raw = false, timeoutMs = 20000 } = {}) {
  const h = { ...headers };
  if (body !== undefined && !(body instanceof Blob)) h['content-type'] = 'application/json';
  if (method !== 'GET' && csrf) h['x-csrf-token'] = csrf;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  let r;
  try { r = await fetch(API + path, { method, headers: h, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body), credentials: 'same-origin', signal: ctl.signal }); }
  catch { clearTimeout(t); throw new ApiFail(0, { message: '网络好像断开了，内容还在这台设备上，可以稍后重试' }); }
  clearTimeout(t);
  if (raw) return r;
  let j = null; try { j = await r.json(); } catch { /* non-json */ }
  if (!r.ok) {
    if (r.status === 403 && j?.error?.code === 'CSRF_FAILED' && !headers['x-retried']) { await ensureSession(true); return api(method, path, body, { headers: { ...headers, 'x-retried': '1' }, timeoutMs }); }
    throw new ApiFail(r.status, j?.error ?? { message: `服务暂时不可用（${r.status}）` }, j?.requestId);
  }
  return j.data;
}
export async function ensureSession(force = false) {
  if (sessionInfo && !force) return sessionInfo;
  const s = await api('GET', '/session');
  if (s.authenticated) { csrf = s.csrfToken; sessionInfo = s; return s; }
  const n = await api('POST', '/sessions/anonymous', {});
  csrf = n.csrfToken; sessionInfo = { authenticated: true, actorId: n.actorId, kind: n.kind, email: null };
  return sessionInfo;
}
export const session = () => sessionInfo;
export const csrfToken = () => csrf;
export async function catalog() { if (!catalogCache) catalogCache = await api('GET', '/catalog'); return catalogCache; }

// ------------------------------------------------------------ router
const routes = [];
export function route(pattern, view) { routes.push({ re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}/?$`), view }); }
export function href(p) { return `${BASE}${localePath(p.startsWith('/') ? p : '/' + p)}`; }
export function go(p, { replace = false } = {}) { const u = href(p); if (replace) history.replaceState({}, '', u); else history.pushState({}, '', u); render(); }
let cleanup = [];
export function onLeave(fn) { cleanup.push(fn); }
export async function render() {
  for (const fn of cleanup.splice(0)) { try { await fn(); } catch { /* ignore */ } }
  const rawSub = location.pathname.slice(BASE.length) || '/';
  let p = stripLocale(rawSub);
  if (!p.startsWith('/')) p = '/' + p;
  if (/^\/en(\/|$)/.test(rawSub) && !isBilingualPath() && routes.some((r) => r.re.test(p))) {
    history.replaceState({}, '', `${BASE}${p}${location.search}${location.hash}`);
  }
  applyLocale(detectLocale());
  document.title = t('brand');
  const main = $('#main');
  try { applyShell(); } catch { /* ignore */ }
  for (const r of routes) {
    const m = r.re.exec(p);
    if (!m) continue;
    document.querySelectorAll('.nav a, #topbar nav a, #foot nav a').forEach((a) => a.removeAttribute('aria-current'));
    try { await r.view(main, m.groups ?? {}); }
    catch (e) { main.innerHTML = errorBlock(e); bindRetry(main); }
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); else window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
    return;
  }
  main.innerHTML = `<div class="wrap app" style="max-width:520px"><div class="card empty"><h1 style="color:var(--px-k);text-shadow:none;font-size:28px">没有找到这个页面</h1><p class="muted" style="margin:12px 0 20px">链接可能不完整，或者页面已经移走。</p><a class="btn primary" href="${href('/')}" data-link>回到首页</a></div></div>`;
}
export function errorBlock(e) {
  return `<div class="wrap app"><div class="notice error" role="alert"><b>${esc(e.message || '出了点问题')}</b>${e.requestId ? `<div class="muted">编号 ${esc(e.requestId)}</div>` : ''}</div>
    <div class="btn-row"><button class="btn primary" data-retry>重试</button><a class="btn" href="${href('/')}" data-link>回到首页</a></div></div>`;
}
function bindRetry(el) { el.querySelector('[data-retry]')?.addEventListener('click', () => render()); }
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith(BASE + '/') && u.pathname !== BASE) return;
  e.preventDefault();
  const samePage = stripLocale(u.pathname.slice(BASE.length) || '/') === stripLocale(location.pathname.slice(BASE.length) || '/') && detectLocale(u.pathname) === detectLocale(location.pathname);
  if (samePage && u.hash) { history.replaceState({}, '', location.pathname + location.search + u.hash); document.getElementById(u.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }); return; }
  history.pushState({}, '', u.pathname + u.search + u.hash); render();
});
window.addEventListener('popstate', () => render());

// ------------------------------------------------------------ toasts & dialogs (toast never the only feedback for saves)
export function toast(msg, { action, onAction, ms = 4200 } = {}) {
  const area = $('#toast');
  if (!area) return;
  if (!action) {
    area.querySelectorAll('.toast:not([data-has-action])').forEach((x) => x.remove());
  }
  const el = document.createElement('div'); el.className = 'toast';
  if (action) el.dataset.hasAction = '1';
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  area.append(el);
  const kill = () => el.remove();
  if (action) el.querySelector('button').addEventListener('click', () => { kill(); onAction?.(); });
  setTimeout(kill, ms);
}
export function dialog(html, { onOpen } = {}) {
  return new Promise((resolve) => {
    const back = document.createElement('div'); back.className = 'dialog-back';
    back.innerHTML = `<div class="dialog" role="dialog" aria-modal="true">${html}</div>`;
    document.body.append(back);
    const close = (v) => { back.remove(); resolve(v); };
    back.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) close(b.dataset.v); else if (e.target === back) close(null); });
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(null); });
    (back.querySelector('[autofocus]') || back.querySelector('button'))?.focus();
    onOpen?.(back, close);
  });
}
export const confirmDialog = (title, text, ok = '确定', cancel = '取消') => dialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="btn-row"><button class="btn primary" data-v="ok">${esc(ok)}</button><button class="btn" data-v="cancel">${esc(cancel)}</button></div>`).then((v) => v === 'ok');

/** copy with a real result: never claims success when the clipboard refused */
export async function copyText(text, fallbackEl) {
  try { await navigator.clipboard.writeText(text); toast('已复制'); return true; }
  catch { if (fallbackEl) { fallbackEl.hidden = false; const r = document.createRange(); r.selectNodeContents(fallbackEl); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } toast('浏览器不允许自动复制，请长按或手动复制下面的文字'); return false; }
}

// ------------------------------------------------------------ events (no original text, names, URLs or passwords)
const SID_KEY = 'gift:sid';
const sid = sessionStorage.getItem(SID_KEY) || (() => { const v = uuid().replace(/-/g, ''); sessionStorage.setItem(SID_KEY, v); return v; })();
// A/B group of the landing page (实验准备.md §1.5): one 50/50 draw per browser, then stable.
// Never derived from actorId: binding an email can merge this actor into an existing account and would flip the group.
const VARIANT_KEY = 'gift:ab-variant';
const variantState = (() => {
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: keep it in memory for this page */ } } };
  const asked = new URLSearchParams(location.search).get('variant');
  const forced = /^[ab]$/i.test(asked ?? ''); // ?variant=A|B is for manual checking only; real traffic carrying it is marked and excluded
  let v = forced ? asked.toUpperCase() : store.get(VARIANT_KEY);
  if (v !== 'A' && v !== 'B') v = Math.random() < 0.5 ? 'A' : 'B';
  store.set(VARIANT_KEY, v);
  return { variant: v, forced };
})();
let queue = [];
export function track(eventName, f = {}) {
  queue.push({ eventId: uuid().replace(/-/g, ''), eventName, occurredAt: new Date().toISOString(), sessionId: sid, channel: 'web', deviceClass: matchMedia('(max-width: 767px)').matches ? 'mobile' : 'desktop', source: /MicroMessenger/i.test(navigator.userAgent) ? 'wechat_inapp' : 'browser',
    variant: variantState.variant, ...(variantState.forced ? { variantForced: true } : {}), ...f });
  if (queue.length >= 10) flush();
}
export function flush() {
  if (!queue.length) return;
  const events = queue.splice(0);
  const body = JSON.stringify({ events });
  if (navigator.sendBeacon) navigator.sendBeacon(`${API}/events/batch`, new Blob([body], { type: 'application/json' }));
  else fetch(`${API}/events/batch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
}
setInterval(flush, 8000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

export const fmtDate = (iso) => { if (!iso) return ''; const d = new Date(iso); return d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
export const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric' }) : '');
