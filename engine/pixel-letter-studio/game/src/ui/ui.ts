import type { Chapter, Dir, Line, Story, World } from '../core/types';
import type { GameState } from '../core/state';
import type { AudioManager } from '../core/audio';
import { esc, fmt, pad2 } from '../core/text';

type Modal = 'title' | 'dialog' | 'album' | 'photo' | 'menu' | 'help' | 'confirm' | 'chapter' | 'puzzle' | 'wheel' | 'ending' | 'loading' | null;

export class UI {
  root: HTMLElement;
  hud!: HTMLElement;
  layer!: HTMLElement;
  dialogEl!: HTMLElement;
  toastEl!: HTMLElement;
  isTouch: boolean;
  modalStack: Modal[] = [];
  held: Dir[] = [];
  padDir: Dir | null = null;
  onAction: () => void = () => {};
  onAlbumButton: () => void = () => {};
  onMenuButton: () => void = () => {};
  private dlg: { lines: Line[]; i: number; shown: number; full: string; timer: number; resolve: () => void } | null = null;

  constructor(public story: Story, public world: World, public state: GameState, public audio: AudioManager) {
    this.isTouch = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches === true || navigator.maxTouchPoints > 0);
    document.body.dataset.touch = String(this.isTouch);
    this.root = document.getElementById('ui')!;
    this.root.innerHTML = `
      <div class="hud" data-testid="hud" hidden>
        <div class="hud-tl">
          <div class="chapter-card paper" data-testid="chapter-card"><div class="ch-num"></div><div class="ch-title"></div></div>
          <div class="task-card paper" data-testid="task-card"><div class="task-label">小小指引</div><div class="task-title"></div><div class="task-hint"></div><div class="task-bar"></div></div>
        </div>
        <div class="hud-tr">
          <button class="btn chip" data-testid="btn-album" aria-label="相册"><span class="ico">▣</span><span class="album-count">相册 0/${this.story.album.slots}</span></button>
          <button class="btn chip" data-testid="btn-menu" aria-label="菜单">☰ 菜单</button>
          <div class="save-flag" data-testid="save-flag"${this.state.canPersist ? '' : ' hidden'}>♥ 已自动保存</div>
        </div>
        <div class="pad" data-testid="pad">
          <button class="pad-b up" data-testid="pad-up" data-dir="up" aria-label="上">▲</button>
          <button class="pad-b left" data-testid="pad-left" data-dir="left" aria-label="左">◀</button>
          <button class="pad-b right" data-testid="pad-right" data-dir="right" aria-label="右">▶</button>
          <button class="pad-b down" data-testid="pad-down" data-dir="down" aria-label="下">▼</button>
          <div class="pad-c"></div>
        </div>
        <button class="act" data-testid="btn-e" aria-label="互动"><span class="act-key">E</span><span class="act-label">${this.isTouch ? '走近互动' : ''}</span></button>
        <div class="kbd-hint">WASD / 方向键 移动　·　E 互动　·　B 相册　·　Esc 菜单</div>
      </div>
      <div class="toasts" data-testid="toasts"></div>
      <div class="dialog paper" data-testid="dialog" hidden>
        <img class="portrait" alt="" /><div class="dl-body"><div class="dl-name"></div><div class="dl-text" data-testid="dialog-text"></div></div>
        <div class="dl-next">▼ <span class="dl-page"></span></div>
      </div>
      <div class="layer" data-testid="layer"></div>`;
    this.hud = this.root.querySelector('.hud')!;
    this.layer = this.root.querySelector('.layer')!;
    this.dialogEl = this.root.querySelector('.dialog')!;
    this.toastEl = this.root.querySelector('.toasts')!;
    this.bindPad();
    this.root.querySelector('[data-testid=btn-e]')!.addEventListener('pointerdown', (e) => { e.preventDefault(); this.audio.unlock(); this.onAction(); });
    this.root.querySelector('[data-testid=btn-album]')!.addEventListener('click', () => this.onAlbumButton());
    this.root.querySelector('[data-testid=btn-menu]')!.addEventListener('click', () => this.onMenuButton());
    this.dialogEl.addEventListener('pointerdown', (e) => { e.preventDefault(); this.advance(); });
  }

  // ------------------------------------------------------------- input
  private bindPad(): void {
    const pad = this.root.querySelector('.pad') as HTMLElement;
    const set = (d: Dir | null) => { this.padDir = d; pad.querySelectorAll('.pad-b').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.dir === d)); };
    const at = (x: number, y: number): Dir | null => {
      const el = document.elementFromPoint(x, y) as HTMLElement | null;
      return (el?.closest('.pad-b') as HTMLElement | null)?.dataset.dir as Dir ?? null;
    };
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); this.audio.unlock(); pad.setPointerCapture?.(e.pointerId); set(at(e.clientX, e.clientY)); });
    pad.addEventListener('pointermove', (e) => { if (this.padDir) set(at(e.clientX, e.clientY) ?? this.padDir); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(ev, () => set(null));
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  heldDir(): Dir | null { return this.held[this.held.length - 1] ?? this.padDir; }

  // ------------------------------------------------------------- modal bookkeeping
  modal(): Modal { return this.modalStack[this.modalStack.length - 1] ?? null; }
  blocking(): boolean { return this.modalStack.length > 0; }
  private push(m: Modal) { this.modalStack.push(m); document.body.dataset.modal = String(this.modal()); }
  private pop(m: Modal) { const i = this.modalStack.lastIndexOf(m); if (i >= 0) this.modalStack.splice(i, 1); document.body.dataset.modal = String(this.modal()); }
  showHud(on: boolean) { this.hud.hidden = !on; }

  panel(kind: Modal, html: string, cls = ''): HTMLElement {
    if (kind === 'title' || kind === 'chapter' || kind === 'ending' || kind === 'album' || kind === 'menu' || kind === 'puzzle' || kind === 'wheel' || kind === 'help') this.toastEl.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = `modal modal-${kind} ${cls}`;
    wrap.dataset.testid = `modal-${kind}`;
    wrap.innerHTML = html;
    this.layer.appendChild(wrap);
    this.push(kind);
    return wrap;
  }
  close(el: HTMLElement, kind: Modal) { el.remove(); this.pop(kind); }

  // ------------------------------------------------------------- HUD
  refreshHud(chapter: Chapter | null, chapterIdx: number, title: string, prog: { done: number; total: number; sub?: string }, hint = '') {
    (this.hud.querySelector('.task-hint') as HTMLElement).textContent = hint;
    const n = this.story.chapters.length;
    (this.hud.querySelector('.ch-num') as HTMLElement).textContent = chapter ? `${pad2(chapterIdx + 1)} / ${pad2(n)} · ${chapter.period}` : '';
    (this.hud.querySelector('.ch-title') as HTMLElement).textContent = chapter ? chapter.title : '';
    (this.hud.querySelector('.task-title') as HTMLElement).textContent = title + (prog.sub ? `（${prog.sub}）` : '');
    const bar = this.hud.querySelector('.task-bar') as HTMLElement;
    bar.innerHTML = Array.from({ length: prog.total }, (_, i) => `<i class="${i < prog.done ? 'on' : ''}"></i>`).join('');
    (this.hud.querySelector('.album-count') as HTMLElement).textContent = `相册 ${this.state.albumCount()}/${this.story.album.slots}`;
  }
  setActionLabel(label: string | null, active = false) {
    const el = this.hud.querySelector('.act') as HTMLElement;
    (el.querySelector('.act-label') as HTMLElement).textContent = label ?? (this.isTouch ? '走近互动' : '');
    el.classList.toggle('ready', !!label);
    el.classList.toggle('glow', !!label && active);
  }
  flashSaved() {
    if (!this.state.canPersist) return;
    const f = this.hud.querySelector('.save-flag') as HTMLElement;
    f.hidden = false;
    f.classList.remove('show'); void f.offsetWidth; f.classList.add('show');
  }
  toast(html: string, kind = 'info', ms = 2600) {
    const maxKeep = this.isTouch || window.innerWidth <= 720 ? 1 : 2;
    while (this.toastEl.children.length >= maxKeep) this.toastEl.firstElementChild?.remove();
    const t = document.createElement('div');
    t.className = `toast paper ${kind}`; t.dataset.testid = 'toast'; t.innerHTML = html;
    this.toastEl.appendChild(t);
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 500);
  }

  // ------------------------------------------------------------- dialogue
  /** 小屏：对白框高度随行长变化，把提示条按实测高度抬到它上方（CSS 读 --toast-lift） */
  private liftToasts(): void {
    const open = !this.dialogEl.hidden;
    const h = open ? Math.ceil(this.dialogEl.getBoundingClientRect().height) : 0;
    const lift = h + 24;
    // 抬升设上限：长对白（5–7 行）时提示条会被推到屏幕中部、压住人物与场景动作区，
    // 这种情况改成贴 HUD 下沿显示，短对白仍在原位
    document.body.style.setProperty('--toast-lift', open ? `${Math.min(lift, 220)}px` : '0px');
    document.body.dataset.toastHigh = open && lift > 240 ? '1' : '';
  }
  dialogue(lines: Line[]): Promise<void> {
    if (!lines?.length) return Promise.resolve();
    return new Promise((resolve) => {
      this.dlg = { lines, i: -1, shown: 0, full: '', timer: 0, resolve };
      this.dialogEl.hidden = false; this.push('dialog');
      this.nextLine();
    });
  }
  private nextLine() {
    const d = this.dlg!;
    d.i++;
    if (d.i >= d.lines.length) {
      this.dialogEl.hidden = true; this.pop('dialog');
      this.liftToasts();
      const r = d.resolve; this.dlg = null; r(); return;
    }
    const ln = d.lines[d.i];
    const ch = this.story.characters.find((c) => c.id === ln.speaker);
    const img = this.dialogEl.querySelector('.portrait') as HTMLImageElement;
    const port = this.world.characters[ln.speaker]?.portrait;
    if (port) { img.src = port; img.hidden = false; } else img.hidden = true;
    (this.dialogEl.querySelector('.dl-name') as HTMLElement).textContent = ch?.name ?? '';
    this.dialogEl.dataset.speaker = ln.speaker;
    (this.dialogEl.querySelector('.dl-page') as HTMLElement).textContent = `${d.i + 1}/${d.lines.length}`;
    d.full = fmt(this.story, ln.text); d.shown = 0;
    const txt = this.dialogEl.querySelector('.dl-text') as HTMLElement;
    txt.textContent = d.full;   // 先按最终长度量一次高度，再清空做逐字显示
    this.liftToasts();
    txt.textContent = '';
    this.audio.sfx('blip');
    clearInterval(d.timer);
    d.timer = window.setInterval(() => {
      d.shown = Math.min(d.full.length, d.shown + 2);
      txt.textContent = d.full.slice(0, d.shown);
      if (d.shown >= d.full.length) clearInterval(d.timer);
    }, 30);
  }
  advance() {
    const d = this.dlg; if (!d) return;
    const txt = this.dialogEl.querySelector('.dl-text') as HTMLElement;
    if (d.shown < d.full.length) { clearInterval(d.timer); d.shown = d.full.length; txt.textContent = d.full; return; }
    this.nextLine();
  }

  // ------------------------------------------------------------- chapter card
  chapterCard(ch: Chapter, idx: number): Promise<void> {
    return new Promise((resolve) => {
      const n = this.story.chapters.length;
      const el = this.panel('chapter', `<div class="cc-inner"><div class="cc-num">${pad2(idx + 1)} / ${pad2(n)}</div><div class="cc-period">${esc(fmt(this.story, ch.period))}</div><div class="cc-title">${esc(fmt(this.story, ch.title))}</div><div class="cc-goal">${esc(fmt(this.story, ch.goal))}</div><button class="btn ghost" data-testid="chapter-continue">继续 ▸</button></div>`);
      let done = false;
      const fin = () => { if (done) return; done = true; el.classList.add('out'); setTimeout(() => { this.close(el, 'chapter'); resolve(); }, 350); };
      el.addEventListener('click', fin);
      (el as any).__fin = fin;
      setTimeout(fin, 5200);
    });
  }
  /** E / Space on a chapter card */
  skipChapter() { const el = this.layer.querySelector('.modal-chapter') as any; el?.__fin?.(); }

  // ------------------------------------------------------------- confirm
  confirm(text: string, ok = '确定', cancel = '取消'): Promise<boolean> {
    return new Promise((resolve) => {
      const el = this.panel('confirm', `<div class="sheet paper small"><p>${esc(text)}</p><div class="row"><button class="btn" data-testid="confirm-cancel">${esc(cancel)}</button><button class="btn primary" data-testid="confirm-ok">${esc(ok)}</button></div></div>`);
      let settled = false;
      const finish = (v: boolean) => { if (settled) return; settled = true; this.close(el, 'confirm'); resolve(v); };
      el.querySelector('[data-testid=confirm-ok]')!.addEventListener('click', () => { this.audio.sfx('select'); finish(true); });
      el.querySelector('[data-testid=confirm-cancel]')!.addEventListener('click', () => finish(false));
      (el as any).__close = () => finish(false);
    });
  }

  // ------------------------------------------------------------- album
  openAlbum(onClose?: () => void): void {
    const imgs = this.story.album.images;
    const cells = imgs.map((im, i) => {
      const have = this.state.has(im.id);
      const a = this.world.album[have ? im.id : '_locked'];
      return `<button class="slot ${have ? 'have' : 'locked'}" data-testid="album-slot-${i}" data-id="${im.id}" ${have ? '' : 'aria-disabled="true"'}>
        <img src="${a.file}" class="${a.pixel ? 'pix' : ''}" alt="" /><span class="cap">${have ? esc(fmt(this.story, im.title)) : '还没走到这里'}</span></button>`;
    }).join('');
    const items = this.story.items.filter((it) => this.state.has(it.id)).map((it) =>
      `<div class="keep" title="${esc(fmt(this.story, it.desc))}"><img class="pix" src="${this.world.items[it.icon]}" alt="" /><div><b>${esc(fmt(this.story, it.name))}</b><small>${esc(fmt(this.story, it.desc))}</small></div></div>`).join('');
    const endEl = this.layer.querySelector('.modal-ending') as HTMLElement | null;
    const backLabel = this.modalStack.includes('ending') ? (endEl?.dataset.phase === 'final' ? '返回结局 ▸' : '返回信件 ▸') : this.modalStack.includes('title') ? '返回开头 ▸' : '回到场景 ▸';
    const el = this.panel('album', `<div class="sheet paper album">
        <div class="sheet-head"><h2>回忆相册 <small>${this.state.albumCount()} / ${this.story.album.slots}</small></h2><button class="btn x" data-testid="album-close" aria-label="关闭">×</button></div>
        <div class="grid" data-count="${imgs.length}">${cells}</div>
        <div class="keeps"><h3>留下的便条与小物</h3>${items || '<p class="muted">路上收好的便条会留在这里。</p>'}</div>
        <div class="row"><button class="btn primary" data-testid="album-continue">${backLabel}</button></div></div>`);
    const close = () => { this.audio.sfx('select'); this.close(el, 'album'); onClose?.(); };
    el.querySelector('[data-testid=album-close]')!.addEventListener('click', close);
    el.querySelector('[data-testid=album-continue]')!.addEventListener('click', close);
    (el as any).__close = close;
    el.querySelectorAll('.slot.have').forEach((b) => b.addEventListener('click', () => this.openPhoto((b as HTMLElement).dataset.id!)));
    this.audio.sfx('select');
  }
  openPhoto(id: string): void {
    const imgs = this.story.album.images.filter((i) => this.state.has(i.id));
    let idx = imgs.findIndex((i) => i.id === id);
    const multi = imgs.length > 1;
    const nav = multi ? '<button class="btn" data-testid="photo-prev" aria-label="上一张">◀</button><span class="ph-idx"></span><button class="btn" data-testid="photo-next" aria-label="下一张">▶</button>' : '';
    const el = this.panel('photo', `<div class="sheet paper photo"><div class="ph-frame"><img data-testid="photo-img" alt="" /></div>
      <div class="ph-cap"><b class="ph-title"></b><p class="ph-text" data-testid="photo-caption"></p></div>
      <div class="row">${nav}<button class="btn primary" data-testid="photo-close">返回相册</button></div></div>`);
    const show = () => {
      const im = imgs[idx]; const a = this.world.album[im.id];
      const img = el.querySelector('img')!; img.src = a.file; img.className = a.pixel ? 'pix' : '';
      (el.querySelector('.ph-title') as HTMLElement).textContent = fmt(this.story, im.title);
      (el.querySelector('.ph-text') as HTMLElement).textContent = fmt(this.story, im.caption);
      const idxEl = el.querySelector('.ph-idx') as HTMLElement | null;
      if (idxEl) idxEl.textContent = `${idx + 1} / ${imgs.length}`;
    };
    show();
    if (multi) {
      el.querySelector('[data-testid=photo-prev]')!.addEventListener('click', () => { idx = (idx + imgs.length - 1) % imgs.length; show(); this.audio.sfx('swap'); });
      el.querySelector('[data-testid=photo-next]')!.addEventListener('click', () => { idx = (idx + 1) % imgs.length; show(); this.audio.sfx('swap'); });
    }
    const close = () => this.close(el, 'photo');
    el.querySelector('[data-testid=photo-close]')!.addEventListener('click', close);
    (el as any).__close = close;
  }
  /** Esc: close the top-most closable modal */
  escape(): boolean {
    const top = this.layer.lastElementChild as any;
    if (top?.__close) { top.__close(); return true; }
    return false;
  }

  // ------------------------------------------------------------- help
  helpHtml(): string {
    const saveLine = this.state.canPersist
      ? '<li><b>自动保存</b>　走过的进度会自动留在这台设备上</li>'
      : '<li><b>进度说明</b>　当前窗口内保留进度，关闭页面后会重置</li>';
    if (this.isTouch) {
      return `<ul class="help">
        <li><b>走动</b>　按住左下角方向键走近想去的地方</li>
        <li><b>互动与翻页</b>　走近带「!」提示的位置，点气泡或右下角按钮；对话时轻点对话框继续</li>
        <li><b>相册与声音</b>　右上角可随时翻看相册，或在菜单里开关音乐与音效</li>
        ${saveLine}</ul>`;
    }
    return `<ul class="help">
      <li><b>走动</b>　按键盘方向键 / WASD，或按住左下角方向键走近想去的地方</li>
      <li><b>互动与翻页</b>　走近带「!」提示的位置，点击气泡或按 E / 空格；对话时轻点对话框继续</li>
      <li><b>相册与声音</b>　右上角可随时翻看相册（快捷键 B），或在菜单（Esc）里开关音乐与音效</li>
      ${saveLine}</ul>`;
  }
  openHelp(): void {
    const el = this.panel('help', `<div class="sheet paper"><div class="sheet-head"><h2>操作提示</h2><button class="btn x" data-testid="help-close">×</button></div>${this.helpHtml()}<div class="row"><button class="btn primary" data-testid="help-ok">知道了</button></div></div>`);
    const close = () => this.close(el, 'help');
    el.querySelector('[data-testid=help-close]')!.addEventListener('click', close);
    el.querySelector('[data-testid=help-ok]')!.addEventListener('click', close);
    (el as any).__close = close;
  }
}
