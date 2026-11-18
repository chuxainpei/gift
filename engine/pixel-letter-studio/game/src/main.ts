import Phaser from 'phaser';
import './style.css';
import type { BuildMeta, Dir, Exit, Interactable, Step, Story, World } from './core/types';
import { GameState, storageAvailable } from './core/state';
import { AudioManager } from './core/audio';
import { esc, fmt, pad2 } from './core/text';
import { UI } from './ui/ui';
import { openPuzzle, openWheel } from './ui/minigames';
import { playEnding } from './ui/ending';
import { BootScene, WorldScene, type WorldHost } from './game/WorldScene';

const FONT = 'GamePixel';
const KEYDIR: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };

class Director implements WorldHost {
  font = `${FONT}, "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif`;
  game!: Phaser.Game;
  scene: WorldScene | null = null;
  busy = false;
  transitioning = false;
  quietArrive = false;
  lastPosSave = 0;
  ending: { close: () => void } | null = null;
  focusIt: Interactable | null = null;

  constructor(public story: Story, public world: World, public state: GameState, public ui: UI, public audio: AudioManager, public meta: BuildMeta) {}

  // ------------------------------------------------------------- WorldHost
  get isTouch(): boolean { return this.ui.isTouch; }
  blocked(): boolean { return this.ui.blocking() || this.busy || this.transitioning; }
  heldDir(): Dir | null { return this.ui.heldDir(); }
  isExitLocked(ex: Exit): boolean { return !!ex.requires && !this.state.isDone(ex.requires); }
  isStepDone(stepId: string): boolean { return this.state.isDone(stepId); }
  currentStep(): Step | null { return this.state.current(); }
  isStepTarget(itId: string): boolean {
    const step = this.state.current();
    if (!step || step.scene !== this.scene?.def.id || step.trigger.type === 'enter') return false;
    if (step.trigger.type === 'interact_all') {
      const done = this.state.data.partial[step.id] ?? [];
      return Boolean(step.trigger.targets?.includes(itId) && !done.includes(itId));
    }
    return step.trigger.target === itId;
  }
  isCompletedStepTarget(itId: string): boolean {
    const here = this.scene?.def.id;
    if (!here) return false;
    const hasPending = this.story.steps.some((s) => s.scene === here && !this.state.isDone(s.id) && s.trigger.type !== 'enter' && this.targets(s, itId));
    if (hasPending) return false;
    return this.story.steps.some((s) => s.scene === here && this.state.isDone(s.id) && s.trigger.type !== 'enter' && this.targets(s, itId));
  }
  visualPosition(stepId: string): { x: number; y: number } | null { return this.state.data.visuals?.[stepId] ?? null; }
  saveVisualPosition(stepId: string, x: number, y: number): void { (this.state.data.visuals ??= {})[stepId] = { x, y }; this.state.save(); }
  onFocus(it: Interactable | null, labelOverride?: string, isMainTarget = false): void {
    this.focusIt = it;
    this.ui.setActionLabel(it ? (labelOverride ?? it.label ?? '查看') : null, isMainTarget);
  }
  onTapInteract(): void { this.audio.unlock(); this.action(); }
  onNearTapHint(label?: string): void {
    // 触发动作不都是「查看」（说话 / 递给 / 读信 / 摸摸），所以提示要么跟着按钮上的动词走，要么不指定动词
    this.ui.toast(label ? `走近一点就能${esc(label)}了` : '再走近一点就可以互动了', 'info', 1800);
  }
  onMoved(): void {
    const now = performance.now();
    if (now - this.lastPosSave > 2500) { this.lastPosSave = now; this.savePos(); }
  }
  onReady(sc: WorldScene): void {
    this.scene = sc;
    this.transitioning = false;
    sc.buildExitDecor();
    if (this.ui.modal() !== 'ending') this.audio.music(sc.def.music ?? 'theme');
    this.state.data.scene = sc.def.id;
    this.savePos();
    if (this.quietArrive) this.quietArrive = false;
    else this.ui.toast(`<b>${esc(fmt(this.story, sc.def.name))}</b>`, 'place', 1800);
    void this.afterArrive(sc.def.id);
  }
  private async afterArrive(sceneId: string) {
    const cur = this.state.current();
    if (cur && cur.trigger.type === 'enter' && cur.trigger.target === sceneId) await this.complete(cur);
    else await this.maybeChapterCard();
    this.refreshHud();
  }
  markerTarget(): { kind: 'it' | 'exit'; id: string } | null {
    const step = this.state.current(); const here = this.scene?.def;
    if (!step || !here) return null;
    const goalScene = step.trigger.type === 'enter' ? step.trigger.target! : step.scene;
    if (goalScene !== here.id) {
      const ex = this.routeExit(here.id, goalScene);
      return ex ? { kind: 'exit', id: ex.id } : null;
    }
    if (step.trigger.type === 'interact_all') {
      const done = this.state.data.partial[step.id] ?? [];
      const t = step.trigger.targets!.find((x) => !done.includes(x));
      return t ? { kind: 'it', id: t } : null;
    }
    return step.trigger.target ? { kind: 'it', id: step.trigger.target } : null;
  }
  /** first exit on a shortest path through the scene graph */
  routeExit(from: string, to: string): Exit | null {
    const prev = new Map<string, { scene: string; exit: Exit } | null>([[from, null]]);
    const q = [from];
    while (q.length) {
      const s = q.shift()!;
      if (s === to) break;
      for (const ex of this.story.scenes.find((x) => x.id === s)?.exits ?? []) {
        if (!prev.has(ex.to)) { prev.set(ex.to, { scene: s, exit: ex }); q.push(ex.to); }
      }
    }
    if (!prev.has(to)) return null;
    let cur = to, first: Exit | null = null;
    while (prev.get(cur)) { const p = prev.get(cur)!; first = p.exit; cur = p.scene; }
    return first;
  }
  async onExit(ex: Exit, locked: boolean): Promise<void> {
    if (locked) { this.audio.sfx('locked'); this.ui.toast(esc(fmt(this.story, ex.lockedText ?? '还不能过去。')), 'warn'); return; }
    if (this.transitioning) return;
    this.transitioning = true;
    this.audio.sfx('door');
    this.state.data.scene = ex.to; this.state.data.x = -1; this.state.data.y = -1; this.state.save();
    this.scene?.cameras.main.fadeOut(260, 250, 244, 232);
    await new Promise((r) => setTimeout(r, 280));
    this.startWorld(ex.to, ex.spawn);
  }

  startWorld(sceneId: string, spawn?: string, pos?: { x: number; y: number; facing: Dir }) {
    this.scene = null;
    this.game.scene.stop('World');
    this.game.scene.start('World', { sceneId, spawn, pos, host: this });
  }
  savePos() {
    if (!this.scene?.player) return;
    const p = this.scene.player;
    Object.assign(this.state.data, { scene: this.scene.def.id, x: Math.round(p.x), y: Math.round(p.y), facing: this.scene.facing });
    this.state.save();
  }

  // ------------------------------------------------------------- progress
  chapterOf(step: Step | null) { const i = step ? this.story.chapters.findIndex((c) => c.id === step.chapter) : -1; return { ch: i >= 0 ? this.story.chapters[i] : null, i }; }
  refreshHud() {
    const step = this.state.current();
    if (!step) {
      const last = this.story.chapters.length - 1;
      this.ui.refreshHud(this.story.chapters[last], last, '已经走到最后 · 可随时翻看信与相册', { done: 1, total: 1 });
      return;
    }
    const { ch, i } = this.chapterOf(step);
    const inCh = this.story.steps.filter((s) => s.chapter === step.chapter);
    const done = inCh.filter((s) => this.state.isDone(s.id)).length;
    let sub: string | undefined;
    if (step.trigger.type === 'interact_all') sub = `${(this.state.data.partial[step.id] ?? []).length}/${step.trigger.targets!.length}`;
    this.ui.refreshHud(ch, i, fmt(this.story, step.title), { done, total: inCh.length, sub }, fmt(this.story, step.hint ?? ''));
  }
  async maybeChapterCard() {
    const step = this.state.current();
    if (!step || !this.scene) return;
    const goal = step.trigger.type === 'enter' ? null : step.scene;
    if (step.chapter !== this.state.data.chapterShown && (goal === null || goal === this.scene.def.id)) {
      const { ch, i } = this.chapterOf(step);
      this.state.data.chapterShown = step.chapter; this.state.save();
      this.refreshHud();
      if (ch) await this.ui.chapterCard({ ...ch, title: fmt(this.story, ch.title) }, i);
    }
  }
  async complete(step: Step) {
    const got = this.state.complete(step);
    if (!this.state.isDone(step.id)) return;
    if (step.trigger.type !== 'enter') this.scene?.markCompleted(step.trigger.target);
    this.audio.sfx('item');
    this.refreshHud();
    this.scene?.buildExitDecor();
    if (step.done?.length) await this.ui.dialogue(step.done);
    await this.maybeChapterCard();
    this.refreshHud();
    const nx = this.state.current();
    if (!nx && this.focusIt?.action === 'ending') return;
    const gotItems = got.filter((id) => this.story.items.some((a) => a.id === id));
    const gotImages = got.filter((id) => this.story.album.images.some((a) => a.id === id));
    for (const id of [...gotItems, ...gotImages]) {
      const im = this.story.album.images.find((a) => a.id === id);
      const it = this.story.items.find((a) => a.id === id);
      if (im) this.ui.toast(`<img class="pix" src="${this.world.album[id].file}" alt=""/><span>收进相册 · <b>${esc(fmt(this.story, im.title))}</b>（${this.state.albumCount()}/${this.story.album.slots}）</span>`, 'item', 3000);
      else if (it) this.ui.toast(`<img class="pix" src="${this.world.items[it.icon]}" alt=""/><span>收好了 · <b>${esc(fmt(this.story, it.name))}</b></span>`, 'item', 2600);
    }
    const replayedMemId = !gotImages.length ? (step.reward ?? []).find((r) => !got.includes(r) && this.story.album.images.some((a) => a.id === r)) : undefined;
    if (replayedMemId) {
      const im = this.story.album.images.find((a) => a.id === replayedMemId)!;
      this.ui.toast(`<img class="pix" src="${this.world.album[replayedMemId].file}" alt=""/><span>重温了这段回忆 · <b>${esc(fmt(this.story, im.title))}</b></span>`, 'item', 2800);
    } else if (nx && !got.length) {
      this.ui.toast(`<span>接下来：<b>${esc(fmt(this.story, nx.title))}</b></span>`, 'new', 2400);
    }
    this.ui.flashSaved();
  }
  targets(step: Step, id: string) {
    return step.trigger.type === 'interact_all' ? step.trigger.targets!.includes(id) : step.trigger.target === id;
  }

  // ------------------------------------------------------------- interaction
  action() {
    const m = this.ui.modal();
    if (m === 'title') { (this.ui.layer.querySelector('.modal-title .btn.primary') as HTMLElement | null)?.click(); return; }
    if (m === 'dialog') return this.ui.advance();
    if (m === 'chapter') return this.ui.skipChapter();
    if (m === 'ending') { (this.ui.layer.querySelector('.modal-ending') as any)?.__advance?.(); return; }
    if (m || this.busy || this.transitioning) return;
    if (this.focusIt) void this.interact(this.focusIt);
  }
  async interact(it: Interactable) {
    this.busy = true;
    try {
      this.scene?.faceNpc(it.id);
      const step = this.state.current();
      if (step && step.scene === this.scene?.def.id && this.targets(step, it.id) && step.trigger.type !== 'enter') {
        await this.runStep(step, it);
        return;
      }
      const future = this.story.steps.find((s) => !this.state.isDone(s.id) && this.targets(s, it.id));
      if (future && it.before) { this.audio.sfx('locked'); await this.ui.dialogue(it.before); return; }
      // replays after completion
      if (it.replay && this.state.isDone(this.story.steps.find((s) => s.trigger.via === it.replay)?.id ?? '')) {
        await this.ui.dialogue(it.idle ?? []);
        await this.playMinigame(it.replay); return;
      }
      if (it.action === 'album' && !future) { await this.ui.dialogue(it.idle ?? []); this.ui.openAlbum(); return; }
      if (it.action === 'ending' && this.state.data.ended) { this.startEnding(); return; }
      await this.ui.dialogue(it.idle ?? [{ speaker: this.story.player, text: '……' }]);
    } finally { this.busy = false; }
  }
  async runStep(step: Step, it: Interactable) {
    const t = step.trigger.type;
    if (t === 'interact_all') {
      await this.ui.dialogue(it.trigger ?? it.idle ?? []);
      const n = this.state.markPartial(step, it.id); this.state.save();
      this.refreshHud();
      if (n >= step.trigger.targets!.length) await this.complete(step);
      else { this.audio.sfx('select'); this.ui.toast(`${esc(fmt(this.story, step.title))}（已完成 ${n}/${step.trigger.targets!.length}）`, 'info'); }
      return;
    }
    await this.scene?.playVisualAction(step);
    if (step.visualAction) this.savePos();
    await this.ui.dialogue(step.lines ?? []);
    if (t === 'interact') {
      await this.complete(step);
      if (it.action === 'ending' && !this.state.current()) { this.state.data.ended = true; this.state.save(); this.startEnding(); }
      return;
    }
    if (t === 'minigame') {
      const ok = await this.playMinigame(step.trigger.via!);
      if (ok) await this.complete(step);
      else this.ui.toast('没关系，随时可以回来继续。', 'info');
      return;
    }
    if (t === 'album') {
      await new Promise<void>((r) => this.ui.openAlbum(r));
      await this.complete(step);
    }
  }
  async playMinigame(id: string): Promise<boolean> {
    const def = this.story.minigames[id];
    if (def.type === 'picture_swap') return (await openPuzzle(this.ui, def)).solved;
    const r = await openWheel(this.ui, def, this.state.data.wheel);
    this.state.data.wheel.push(...r.results); this.state.save();
    return r.results.length > 0 || this.state.data.wheel.length > 0;
  }
  openAlbumFromHud() {
    if (this.ui.blocking() || this.busy) return;
    const step = this.state.current();
    if (step?.trigger.type === 'album' && step.scene === this.scene?.def.id) {
      this.busy = true;
      this.ui.openAlbum(() => { void this.complete(step).finally(() => { this.busy = false; }); });
    } else this.ui.openAlbum();
  }

  private effectiveProgress(): { hasStepsOrEnded: boolean; albumCount: number } {
    if (this.state.hasSave()) {
      const tmp = new GameState(this.story, storageAvailable(), this.key());
      if (tmp.load()) {
        return {
          hasStepsOrEnded: tmp.data.ended || tmp.data.done.length > 0,
          albumCount: Math.max(tmp.albumCount(), this.state.albumCount()),
        };
      }
    }
    return {
      hasStepsOrEnded: this.state.data.ended || this.state.data.done.length > 0,
      albumCount: this.state.albumCount(),
    };
  }
  private async confirmRestart(): Promise<boolean> {
    const prog = this.effectiveProgress();
    if (!prog.hasStepsOrEnded) return true;
    const isGift = import.meta.env.MODE === 'gift';
    const msg = isGift
      ? (prog.albumCount > 0 ? '要从头再走一遍这段回忆吗？相册里收好的画面会一直留着。' : '要回到开头重新走起吗？')
      : '要从头再走一遍吗？当前进度与相册记录都会重新开始。';
    return this.ui.confirm(msg, '再走一遍');
  }

  // ------------------------------------------------------------- ending
  startEnding() {
    this.ending?.close();
    this.ending = playEnding(this.ui, async (c) => {
      if (c === 'album') this.ui.openAlbum();
      if (c === 'title') { this.ending?.close(); this.ending = null; this.showTitle(); }
      if (c === 'restart') {
        if (await this.confirmRestart()) { this.ending?.close(); this.ending = null; this.newGame(); }
      }
    });
  }

  // ------------------------------------------------------------- menus
  openMenu() {
    if (this.ui.modal() && this.ui.modal() !== null) return;
    const s = this.state.settings;
    const el = this.ui.panel('menu', `<div class="sheet paper small menu">
      <div class="sheet-head"><h2>菜单</h2><button class="btn x" data-testid="menu-close">×</button></div>
      <button class="btn toggle" data-testid="toggle-music">音乐：<b>${s.music ? '开' : '关'}</b></button>
      <button class="btn toggle" data-testid="toggle-sfx">音效：<b>${s.sfx ? '开' : '关'}</b></button>
      <button class="btn" data-testid="menu-help">操作提示</button>
      <button class="btn" data-testid="menu-title">回到开头</button>
      <button class="btn danger" data-testid="menu-restart">从头走一遍</button>
      <button class="btn primary" data-testid="menu-resume">继续往下走</button></div>`);
    const close = () => this.ui.close(el, 'menu');
    (el as any).__close = close;
    const upd = () => {
      (el.querySelector('[data-testid=toggle-music] b') as HTMLElement).textContent = s.music ? '开' : '关';
      (el.querySelector('[data-testid=toggle-sfx] b') as HTMLElement).textContent = s.sfx ? '开' : '关';
      document.body.dataset.music = String(s.music); document.body.dataset.sfx = String(s.sfx);
    };
    el.querySelector('[data-testid=toggle-music]')!.addEventListener('click', () => { s.music = !s.music; this.state.saveSettings(); this.audio.sync(); upd(); });
    el.querySelector('[data-testid=toggle-sfx]')!.addEventListener('click', () => { s.sfx = !s.sfx; this.state.saveSettings(); this.audio.sfx('select'); upd(); });
    el.querySelector('[data-testid=menu-help]')!.addEventListener('click', () => this.ui.openHelp());
    el.querySelector('[data-testid=menu-close]')!.addEventListener('click', close);
    el.querySelector('[data-testid=menu-resume]')!.addEventListener('click', close);
    el.querySelector('[data-testid=menu-title]')!.addEventListener('click', () => { this.savePos(); close(); this.showTitle(); });
    el.querySelector('[data-testid=menu-restart]')!.addEventListener('click', async () => {
      if (await this.confirmRestart()) { close(); this.newGame(); }
    });
  }

  showTitle() {
    this.game.scene.stop('World'); this.scene = null;
    this.ui.showHud(false);
    this.ui.layer.querySelectorAll('.modal').forEach((m) => m.remove());
    this.ui.modalStack.length = 0;
    let has = this.state.hasSave();
    let ended = false;
    let info = '';
    if (has) {
      const tmp = new GameState(this.story, storageAvailable(), this.key());
      if (tmp.load()) {
        ended = tmp.data.ended;
        const st = tmp.current(); const { ch, i } = this.chapterOf(st);
        info = !ended && ch ? `${pad2(i + 1)} / ${pad2(this.story.chapters.length)} · ${fmt(this.story, ch.period)} · ${fmt(this.story, ch.title)}` : '';
      } else has = false;
    } else if (this.state.hasProgress()) {
      has = true;
      ended = this.state.data.ended;
      const st = this.state.current(); const { ch, i } = this.chapterOf(st);
      info = !ended && ch ? `${pad2(i + 1)} / ${pad2(this.story.chapters.length)} · ${fmt(this.story, ch.period)} · ${fmt(this.story, ch.title)}` : '';
    }
    const map = this.world.ui.keyart ?? this.world.layouts[this.story.scenes[0].layout].bg;
    const pl = this.world.characters[this.story.player].sheet;
    const comp = this.story.characters.find((c) => c.role === 'companion');
    const kicker = comp ? `来自${esc(comp.name)}的一份心意` : '一份写给你的像素心意';
    const isGift = import.meta.env.MODE === 'gift';
    const endedSub = ended ? '<p class="sub" style="margin:-4px 0 12px">这段回忆已经走完 · 可随时重读或翻看</p>' : '';
    const footText = this.state.canPersist
      ? '点开后会有轻柔音乐 · 进度会自动留在这台设备上'
      : '点开后会有轻柔音乐 · 当前浏览模式不保存进度';
    const btnsHtml = !has
      ? `<button class="btn primary big" data-testid="btn-new">打开这段回忆</button>
         <button class="btn big" data-testid="btn-continue" disabled hidden>继续</button>`
      : !ended
        ? `<button class="btn primary big" data-testid="btn-continue">接着往下走${info ? `<small>${esc(info)}</small>` : ''}</button>
           <button class="btn big" data-testid="btn-new">从头走一遍</button>`
        : `<button class="btn primary big" data-testid="btn-reread">重读结尾信</button>
           <button class="btn big" data-testid="btn-new">再走一遍</button>
           <button class="btn big" data-testid="btn-continue">${isGift ? '看看相册' : '回到场景'}</button>`;
    const el = this.ui.panel('title', `<div class="title-bg" style="background-image:url('${map}')"></div>
      <div class="title-card paper">
        <div class="kicker">${kicker}</div>
        <h1 data-testid="title-text">${esc(fmt(this.story, this.story.title))}</h1>
        <p class="sub">${esc(fmt(this.story, this.story.subtitle))}</p>
        <div class="duo"><span class="spr" style="background-image:url('${pl}')"></span>${comp ? `<span class="heart">♡</span><span class="spr" style="background-image:url('${this.world.characters[comp.id].sheet}')"></span>` : ''}</div>
        ${endedSub}
        <div class="col">
          ${btnsHtml}
          <button class="btn" data-testid="btn-help">操作提示</button>
        </div>
        <p class="foot">${footText}</p>
      </div>`, 'title');
    el.querySelector('[data-testid=btn-new]')!.addEventListener('click', async () => {
      this.audio.unlock(); this.audio.sfx('select');
      if (has && !(await this.confirmRestart())) return;
      this.ui.close(el, 'title'); this.newGame();
    });
    el.querySelector('[data-testid=btn-reread]')?.addEventListener('click', () => {
      this.audio.unlock(); this.audio.sfx('select');
      if (!this.state.load() && !this.state.hasProgress()) return;
      this.ui.close(el, 'title');
      this.resume(true);
      this.startEnding();
    });
    el.querySelector('[data-testid=btn-continue]')!.addEventListener('click', () => {
      this.audio.unlock(); this.audio.sfx('select');
      if (!this.state.load() && !this.state.hasProgress()) return;
      if (this.state.data.ended && isGift) {
        this.ui.openAlbum();
        return;
      }
      this.ui.close(el, 'title'); this.resume();
    });
    el.querySelector('[data-testid=btn-help]')!.addEventListener('click', () => { this.audio.unlock(); this.ui.openHelp(); });
  }
  key() { return `pixelletter:${this.story.id}:${this.meta.artifactId}`; }
  newGame() {
    if (import.meta.env.MODE === 'gift') {
      if (!this.state.data.items.length) this.state.load();
      this.state.resetKeepAlbum();
    } else this.state.reset();
    this.state.save();
    this.ui.showHud(true); this.refreshHud();
    this.startWorld(this.story.start.scene, this.story.start.spawn);
  }
  resume(quiet = false) {
    this.quietArrive = quiet;
    this.ui.showHud(true); this.refreshHud();
    const d = this.state.data;
    this.startWorld(d.scene, undefined, d.x >= 0 ? { x: d.x, y: d.y, facing: d.facing } : undefined);
    if (d.ended && !quiet) setTimeout(() => { if (!this.ui.modal()) this.ui.toast('这段路已经走完，可以随时再去读信或翻看相册。', 'info', 3600); }, 600);
  }
}

// ------------------------------------------------------------------ boot
async function boot() {
  const getJson = <T>(u: string) => fetch(u).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<T>; });
  const [story, world, meta] = await Promise.all([
    getJson<Story>('./data/story.json'),
    getJson<World>('./data/world.json'),
    getJson<BuildMeta>('./data/build.json'),
  ]);
  document.title = fmt(story, story.title);
  document.documentElement.lang = story.language;
  try {
    const ff = new FontFace(FONT, 'url(assets/fonts/game.woff2)');
    document.fonts.add(await ff.load());
  } catch (e) { console.warn('pixel font unavailable, using system CJK font', e); }
  const store = storageAvailable();
  const key = `pixelletter:${story.id}:${meta.artifactId}`;
  const state = new GameState(story, store, key);
  const audio = new AudioManager(world, state.settings);
  const ui = new UI(story, world, state, audio);
  const d = new Director(story, world, state, ui, audio, meta);
  document.body.dataset.music = String(state.settings.music); document.body.dataset.sfx = String(state.settings.sfx);
  ui.onAction = () => d.action();
  ui.onAlbumButton = () => d.openAlbumFromHud();
  ui.onMenuButton = () => d.openMenu();

  // keyboard
  window.addEventListener('keydown', (e) => {
    const dir = KEYDIR[e.code];
    if (dir) { e.preventDefault(); if (!ui.held.includes(dir)) ui.held.push(dir); return; }
    if (e.repeat) return;
    if (['KeyE', 'Space', 'Enter'].includes(e.code)) {
      if ((e.target as HTMLElement)?.tagName === 'BUTTON' && e.code !== 'KeyE') return; // let focused buttons click
      e.preventDefault(); audio.unlock(); d.action();
    } else if (e.code === 'Escape') { if (!ui.escape() && !ui.modal()) d.openMenu(); }
    else if (e.code === 'KeyB') { if (ui.modal() === 'album') ui.escape(); else if (!ui.modal()) d.openAlbumFromHud(); }
  });
  window.addEventListener('keyup', (e) => { const dir = KEYDIR[e.code]; if (dir) ui.held = ui.held.filter((x) => x !== dir); });
  window.addEventListener('blur', () => { ui.held = []; ui.padDir = null; });
  const flush = () => { if (d.scene) d.savePos(); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  // Phaser
  await new Promise<void>((resolve) => {
    d.game = new Phaser.Game({
      type: new URLSearchParams(location.search).get('renderer') === 'webgl' ? Phaser.WEBGL : Phaser.CANVAS, parent: 'game', pixelArt: true, roundPixels: true, backgroundColor: '#f6eedc',
      scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
      scene: [new BootScene(world, story, resolve)],
      input: { keyboard: false },
      banner: false,
    });
    d.game.scene.add('World', WorldScene, false);
  });

  // read-only probe for automated acceptance tests (returns copies; cannot change state)
  const probe = {
    version: meta.artifactId,
    snapshot: () => JSON.parse(JSON.stringify({ ...state.data, current: state.current()?.id ?? null, album: state.albumCount(), settings: state.settings })),
    visuals: () => JSON.parse(JSON.stringify(state.data.visuals ?? {})),
    player: () => d.scene?.ready ? d.scene.probePlayer() : null,
    solid: () => d.scene?.probeSolid() ?? [],
    interactables: () => d.scene?.probeInteractables() ?? [],
    exits: () => d.scene?.probeExits() ?? [],
    modal: () => ui.modal(),
    focus: () => d.focusIt?.id ?? null,
    marker: () => d.markerTarget(),
    busy: () => d.busy || d.transitioning,
    audio: () => ({ unlocked: audio.unlocked, musicPlaying: audio.musicPlaying, lastSfx: audio.lastSfx }),
  };
  Object.defineProperty(window, '__PIXELLETTER__', { value: Object.freeze(probe), writable: false });
  document.getElementById('loading')?.remove();
  d.showTitle();
}

boot().catch((e) => {
  const el = document.getElementById('loading');
  if (el) {
    // 「回到封面」只在被父页以 iframe 打开时有意义；重试之外给玩家一个真的能点的退路
    const inFrame = window.parent && window.parent !== window;
    el.innerHTML = `<div class="sheet paper small" style="text-align:center"><h2 style="font-size:20px;margin:0 0 8px;color:var(--ink)">加载失败，信封暂时没能打开</h2><p class="muted" style="margin:0 0 8px">可能是网络刚刚抖了一下，点下面再试一次就好。</p><p class="muted" style="margin:0 0 14px">一直打不开的话，可以回到封面点「直接读信」，也能看到结尾信。</p><div class="row wrap"><button class="btn primary" type="button" id="boot-retry">再试一次</button><button class="btn" type="button" id="boot-close"${inFrame ? '' : ' hidden'}>回到封面</button></div></div>`;
    document.getElementById('boot-retry')?.addEventListener('click', () => location.reload());
    document.getElementById('boot-close')?.addEventListener('click', () => window.parent.postMessage({ type: '__PIXELLETTER__', event: 'close' }, '*'));
  }
  console.error(e);
});
