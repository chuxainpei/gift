// Draft autosave: debounce 800 ms, immediate flush when leaving a step, server confirmation before "已保存",
// local pending queue when offline (text only — photos are never claimed as saved before the server says ready),
// 409 conflicts shown to the user instead of overwriting.
import { api, ApiFail, esc, dialog, toast } from './core.js';

const LKEY = (id) => `gift:pending:${id}`;
export class DraftStore {
  constructor(draft, statusEl) {
    this.draft = draft; this.pending = {}; this.timer = null; this.saving = null; this.statusEl = statusEl; this.listeners = [];
    const local = localStorage.getItem(LKEY(draft.id));
    if (local) { try { const p = JSON.parse(local); if (p && p.fields) { this.pending = p.fields; this.state('pending'); this.schedule(50); } } catch { /* ignore */ } }
    else this.state('saved');
    this.onOnline = () => { if (Object.keys(this.pending).length) this.save(); };
    window.addEventListener('online', this.onOnline);
  }
  onChange(fn) { this.listeners.push(fn); }
  get view() { return { ...this.draft, ...this.pending }; }
  set(fields) {
    Object.assign(this.pending, structuredClone(fields));
    localStorage.setItem(LKEY(this.draft.id), JSON.stringify({ baseRevision: this.draft.revision, fields: this.pending }));
    this.state('dirty'); this.schedule(800);
    for (const fn of this.listeners) fn(this.view);
  }
  schedule(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.save(), ms); }
  state(s, msg) {
    this.status = s;
    if (!this.statusEl) return;
    const t = { saved: '已保存（自动同步）', dirty: '有修改，稍后自动保存', saving: '保存中…', pending: '本地待同步', error: msg || '保存失败' }[s];
    this.statusEl.className = `save-state ${s === 'saved' ? 'ok' : s === 'error' || s === 'pending' ? 'err' : ''}`;
    this.statusEl.innerHTML = `${esc(t)}${s === 'error' || s === 'pending' ? ' <button class="btn small" type="button" data-save-retry>重试保存</button>' : ''}`;
    this.statusEl.querySelector('[data-save-retry]')?.addEventListener('click', () => this.save());
  }
  async flush() { clearTimeout(this.timer); if (this.saving) await this.saving; if (Object.keys(this.pending).length) await this.save(); return this.status === 'saved'; }
  async save() {
    clearTimeout(this.timer);
    if (this.saving) { await this.saving; if (!Object.keys(this.pending).length) return; }
    const fields = this.pending; if (!Object.keys(fields).length) { this.state('saved'); return; }
    this.pending = {};
    const restore = () => { this.pending = { ...fields, ...this.pending }; localStorage.setItem(LKEY(this.draft.id), JSON.stringify({ baseRevision: this.draft.revision, fields: this.pending })); };
    this.state('saving');
    this.saving = (async () => {
      try {
        const d = await api('PATCH', `/drafts/${this.draft.id}`, fields, { headers: { 'if-match': String(this.draft.revision) } });
        this.draft = d;
        if (!Object.keys(this.pending).length) localStorage.removeItem(LKEY(this.draft.id)); else localStorage.setItem(LKEY(this.draft.id), JSON.stringify({ baseRevision: d.revision, fields: this.pending }));
        this.state(Object.keys(this.pending).length ? 'dirty' : 'saved');
        for (const fn of this.listeners) fn(this.view, { saved: true });
      } catch (e) {
        restore();
        if (e instanceof ApiFail && e.code === 'REVISION_CONFLICT') return this.conflict(e, this.pending);
        if (e instanceof ApiFail && e.code === 'VALIDATION_FAILED') { this.state('error', e.fieldErrors?.[0] ? `没保存：${e.fieldErrors[0].message}` : e.message); this.fieldErrors = e.fieldErrors; for (const fn of this.listeners) fn(this.view, { errors: e.fieldErrors }); return; }
        this.state(e.status === 0 ? 'pending' : 'error', e.status === 0 ? undefined : e.message);
        if (e.status === 0) setTimeout(() => this.save(), 8000);
      } finally { this.saving = null; }
    })();
    return this.saving;
  }
  async conflict(e, fields) {
    const server = e.details?.current;
    const rows = Object.keys(fields).map((k) => `<tr><th style="text-align:left;padding:6px">${esc(label(k))}</th><td style="padding:6px">${esc(summary(server?.[k]))}</td><td style="padding:6px">${esc(summary(fields[k]))}</td></tr>`).join('');
    const v = await dialog(`<h2>这份草稿在别处被改过</h2><p class="muted">可能是在另一台设备或另一个窗口。请选择保留哪一份，没有选择前不会覆盖。</p>
      <div style="overflow:auto"><table style="border-collapse:collapse;font-size:14px;width:100%"><thead><tr><th></th><th style="text-align:left;padding:6px">另一处保存的</th><th style="text-align:left;padding:6px">这里刚改的</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="btn-row" style="margin-top:16px"><button class="btn primary" data-v="mine" data-testid="conflict-keep-mine">保留这里的修改</button><button class="btn" data-v="theirs" data-testid="conflict-use-theirs">使用另一处的版本</button></div>`);
    if (!server) { this.state('error', '无法比较，请刷新页面'); return; }
    this.draft = server;
    if (v === 'mine') { this.state('dirty'); return this.save(); }
    this.pending = {}; localStorage.removeItem(LKEY(this.draft.id)); this.state('saved'); toast('已换成另一处保存的版本');
    for (const fn of this.listeners) fn(this.view, { replaced: true });
  }
  destroy() { window.removeEventListener('online', this.onOnline); clearTimeout(this.timer); }
}
const label = (k) => ({ names: '称呼', memories: '记忆卡', answers: '问题回答', letters: '信', characters: '人物', route: '路线', sourceTexts: '粘贴的文字', captureMode: '入口' }[k] || k);
function summary(v) {
  if (v == null) return '（空）';
  if (Array.isArray(v)) return v.map((x) => x.originalText || x.text?.slice?.(0, 40) || x.questionId || x.templateId || '').filter(Boolean).join(' / ').slice(0, 160) || `${v.length} 项`;
  if (typeof v === 'object') return Object.values(v).filter((x) => typeof x === 'string').join(' / ').slice(0, 160) || JSON.stringify(v).slice(0, 80);
  return String(v);
}
