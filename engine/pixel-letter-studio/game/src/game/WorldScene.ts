import Phaser from 'phaser';
import type { Dir, Exit, Interactable, LayoutData, SceneDef, Step, Story, World } from '../core/types';

export interface WorldHost {
  story: Story; world: World;
  isTouch: boolean;
  blocked(): boolean;
  heldDir(): Dir | null;
  isExitLocked(exit: Exit): boolean;
  isStepDone(stepId: string): boolean;
  currentStep(): Step | null;
  isStepTarget(itId: string): boolean;
  isCompletedStepTarget(itId: string): boolean;
  visualPosition(stepId: string): { x: number; y: number } | null;
  saveVisualPosition(stepId: string, x: number, y: number): void;
  onExit(exit: Exit, locked: boolean): void;
  markerTarget(): { kind: 'it' | 'exit'; id: string } | null;
  onFocus(it: Interactable | null, labelOverride?: string, isMainTarget?: boolean): void;
  onTapInteract(): void;
  onNearTapHint(label?: string): void;
  onMoved(): void;
  onReady(sc: WorldScene): void;
  font: string;
}
export interface WorldInit { sceneId: string; spawn?: string; pos?: { x: number; y: number; facing: Dir } }

const T = 16;
const SPEED = 74;
const VEC: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const ROW: Record<Dir, number> = { down: 0, left: 1, right: 2, up: 3 };

interface ItRuntime {
  def: Interactable;
  rect: { x: number; y: number; w: number; h: number };
  top: number;
  sprite?: Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;
  shadow?: Phaser.GameObjects.Image;
  tile?: [number, number];
  footprint?: [number, number];
  orig?: { x: number; y: number; depth: number };
}

export class WorldScene extends Phaser.Scene {
  host!: WorldHost;
  def!: SceneDef;
  layout!: LayoutData;
  player!: Phaser.GameObjects.Sprite;
  shadow!: Phaser.GameObjects.Image;
  facing: Dir = 'down';
  solid: number[][] = [];
  its: ItRuntime[] = [];
  focus: ItRuntime | null = null;
  private lastFocusKey = '';
  private lastCompleted: { id: string; x: number; y: number } | null = null;
  marker!: Phaser.GameObjects.Image;
  prompt!: Phaser.GameObjects.Container;
  promptText!: Phaser.GameObjects.Text;
  exitDecor: Phaser.GameObjects.GameObject[] = [];
  lastExitNote = 0;
  exiting = false;
  ready = false;

  constructor() { super('World'); }

  init(data: WorldInit & { host: WorldHost }): void {
    this.host = data.host;
    this.def = this.host.story.scenes.find((s) => s.id === data.sceneId)!;
    this.layout = this.host.world.layouts[this.def.layout];
    this.initData = data;
    this.exiting = false; this.ready = false; this.focus = null; this.lastFocusKey = ''; this.lastCompleted = null; this.its = []; this.exitDecor = [];
  }
  private initData!: WorldInit;

  create(): void {
    const L = this.layout;
    const W = L.w * T, H = L.h * T;
    this.add.image(0, 0, `map:${L.id}`).setOrigin(0, 0).setDepth(-1e6);
    for (const p of L.props) this.add.image(p.x, p.y, `prop:${p.key}`).setOrigin(0, 0).setDepth(p.depth);
    this.solid = L.solid.map((row) => [...row].map((c) => (c === '1' ? 1 : 0)));
    // interactables
    for (const it of this.def.interactables) {
      const [ax, ay] = L.anchors[it.anchor];
      if (it.kind === 'npc' && it.character) {
        const x = ax * T + 8, y = ay * T + 15;
        const sh = this.add.image(x, y - 1, 'ui:shadow').setDepth(y - 2);
        const s = this.add.sprite(x, y, `char:${it.character}`, 0).setOrigin(0.5, 1).setDepth(y);
        this.solid[ay][ax] = 1;
        this.its.push({ def: it, rect: { x: ax * T, y: ay * T, w: T, h: T }, top: y - 24, sprite: s, shadow: sh, tile: [ax, ay] });
      } else if (it.sprite) {
        const pr = this.host.world.props[it.sprite];
        const [, , fw0, fh0] = pr.footprint; const fw = Math.max(1, fw0), fh = Math.max(1, fh0);
        const bottom = (ay + fh) * T;
        const x = ax * T + Math.floor((fw * T - pr.w) / 2);
        const iy = bottom - pr.h + 2;
        const img = this.add.image(x, iy, `prop:${it.sprite}`).setOrigin(0, 0).setDepth(bottom - 1);
        for (let yy = ay; yy < ay + fh; yy++) for (let xx = ax; xx < ax + fw; xx++) this.solid[yy][xx] = 1;
        this.its.push({ def: it, rect: { x: ax * T, y: ay * T, w: fw * T, h: fh * T }, top: iy, sprite: img, tile: [ax, ay], footprint: [fw, fh], orig: { x, y: iy, depth: bottom - 1 } });
      }
    }
    // player
    const start = this.initData.pos && this.initData.pos.x >= 0 ? this.initData.pos : this.spawnPos(this.initData.spawn);
    this.facing = start.facing;
    this.shadow = this.add.image(start.x, start.y - 1, 'ui:shadow');
    this.player = this.add.sprite(start.x, start.y, `char:${this.host.story.player}`, ROW[this.facing] * 3).setOrigin(0.5, 1);
    // mood overlay
    if (L.mood === 'dim') this.add.rectangle(0, 0, W, H, 0x1c2440, 0.16).setOrigin(0, 0).setDepth(9e5);
    // marker + prompt + exit arrows
    this.marker = this.add.image(0, 0, 'ui:marker').setDepth(1e6 + 2).setVisible(false);
    const bg = this.add.graphics();
    this.promptText = this.add.text(0, 0, '', { fontFamily: this.host.font, fontSize: '12px', color: '#5a4442', resolution: 1 }).setOrigin(0.5, 0.5);
    this.prompt = this.add.container(0, 0, [bg, this.promptText]).setDepth(1e6 + 1).setVisible(false);
    (this.prompt as any).bgGfx = bg;
    this.buildExitDecor();
    // camera
    const cam = this.cameras.main;
    cam.setBounds(0, 0, W, H); cam.setRoundPixels(true);
    cam.startFollow(this.player, true, 0.18, 0.18);
    this.applyZoom();
    this.scale.on('resize', this.applyZoom, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.applyZoom, this));
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.ready || this.exiting || this.host.blocked()) return;
      const wx = pointer.worldX, wy = pointer.worldY;
      if (this.focus) {
        const pw = Math.ceil(this.promptText.width) + 18, ph = 24;
        const hitPrompt = this.prompt.visible && Math.abs(wx - this.prompt.x) <= pw / 2 + 8 && Math.abs(wy - this.prompt.y) <= ph / 2 + 8;
        const r = this.focus.rect;
        const hitObj = wx >= r.x - 10 && wx <= r.x + r.w + 10 && wy >= Math.min(r.y, this.focus.top) - 8 && wy <= r.y + r.h + 10;
        if (hitPrompt || hitObj) { this.host.onTapInteract(); return; }
      }
      for (const it of this.its) {
        const r = it.rect;
        if (wx >= r.x - 6 && wx <= r.x + r.w + 6 && wy >= Math.min(r.y, it.top) - 4 && wy <= r.y + r.h + 6) {
          const act = this.actLabelFor(it);
          if (this.distTo(r) <= 13) {
            this.focus = it;
            const main = this.host.isStepTarget(it.def.id);
            this.lastFocusKey = `${it.def.id}:${act}:${main}`;
            this.host.onFocus(it.def, act, main);
            this.host.onTapInteract();
          } else this.host.onNearTapHint(act);
          return;
        }
      }
    });
    cam.centerOn(this.player.x, this.player.y);
    cam.fadeIn(260, 250, 244, 232);
    this.updateDepth();
    this.applyCompletedVisuals();
    this.ready = true;
    this.host.onReady(this);
  }

  markCompleted(id?: string): void {
    if (id && this.player) this.lastCompleted = { id, x: this.player.x, y: this.player.y };
  }

  private actLabelFor(it: ItRuntime): string {
    const step = this.host.currentStep();
    if (step && this.host.isStepTarget(it.def.id) && step.visualAction?.type === 'handoff') {
      return step.visualAction.actor === this.host.story.player ? '递给' : '接过';
    }
    return it.def.label ?? '查看';
  }

  private actorSprite(id?: string): Phaser.GameObjects.Sprite | null {
    if (!id) return null;
    if (id === this.host.story.player) return this.player;
    return (this.its.find((i) => i.def.character === id)?.sprite ?? null) as Phaser.GameObjects.Sprite | null;
  }
  private objectRuntime(id?: string): ItRuntime | null {
    return this.its.find((i) => i.def.id === id) ?? null;
  }
  private isPropStillWanted(id?: string, exceptStepId?: string): boolean {
    if (!id) return false;
    const stillWanted = (s: Step) =>
      ((s.trigger.type !== 'enter') && (s.trigger.target === id || (s.trigger.targets ?? []).includes(id))) || s.visualAction?.prop === id;
    return this.host.story.steps.some((s) => s.id !== exceptStepId && s.scene === this.def.id && !this.host.isStepDone(s.id) && stillWanted(s));
  }
  private clearPropSolid(it: ItRuntime | null): void {
    if (!it?.tile) return;
    const [ax, ay] = it.tile;
    const [fw, fh] = it.footprint ?? [1, 1];
    for (let yy = ay; yy < ay + fh; yy++) for (let xx = ax; xx < ax + fw; xx++) {
      if (this.solid[yy]?.[xx] !== undefined) this.solid[yy][xx] = 0;
    }
  }
  private relocateNpc(npcIt: ItRuntime, rx: number, ry: number): void {
    const x = Math.round(rx), y = Math.round(ry);
    if (npcIt.tile) {
      const [ox, oy] = npcIt.tile;
      if (this.solid[oy]?.[ox] !== undefined) this.solid[oy][ox] = 0;
    }
    const ntx = Math.floor(x / T), nty = Math.floor((y - 3) / T);
    npcIt.sprite?.setPosition(x, y).setDepth(y);
    npcIt.shadow?.setPosition(x, y - 1).setDepth(y - 2);
    npcIt.tile = [ntx, nty];
    if (this.solid[nty]?.[ntx] !== undefined) this.solid[nty][ntx] = 1;
    npcIt.rect = { x: ntx * T, y: nty * T, w: T, h: T };
    npcIt.top = y - 24;
  }
  private releaseInteractable(id?: string, exceptStepId?: string): void {
    if (!id || this.isPropStillWanted(id, exceptStepId)) return;
    const i = this.its.findIndex((x) => x.def.id === id);
    if (i < 0) return;
    this.its.splice(i, 1);
    if (this.focus && this.focus.def.id === id) { this.focus = null; this.lastFocusKey = ''; this.host.onFocus(null); }
    this.prompt.setVisible(false);
  }
  private tweenP(cfg: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => this.tweens.add({ ...cfg, onComplete: () => resolve() }));
  }
  private setFacing(sprite: Phaser.GameObjects.Sprite, dir: Dir): void {
    if (sprite === this.player) { this.facing = dir; this.player.setFrame(ROW[dir] * 3); return; }
    sprite.setFrame(ROW[dir] * 3);
  }
  private dirBetween(a: { x: number; y: number }, b: { x: number; y: number }): Dir {
    const dx = b.x - a.x, dy = b.y - a.y;
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  }
  private facePair(a: Phaser.GameObjects.Sprite, b: Phaser.GameObjects.Sprite): void {
    this.setFacing(a, this.dirBetween(a, b)); this.setFacing(b, this.dirBetween(b, a));
  }
  private hearts(x: number, y: number): void {
    for (let i = 0; i < 2; i++) {
      const h = this.add.text(x + (i ? 5 : -3), y, '♥', { fontFamily: this.host.font, fontSize: '11px', color: i ? '#e58c9a' : '#f0b6bf', resolution: 1 }).setOrigin(0.5, 1).setDepth(y + 20);
      this.tweens.add({ targets: h, y: y - 18 - i * 3, alpha: 0, duration: 850 + i * 120, ease: 'Sine.easeOut', onComplete: () => h.destroy() });
    }
  }
  private openCard(x: number, y: number, delay = 0): void {
    const targets = [
      this.add.rectangle(x, y - 18, 28, 18, 0xfffaf0).setStrokeStyle(1, 0x8a6a5e).setDepth(y + 2).setAlpha(0),
      this.add.rectangle(x, y - 22, 18, 1, 0xd8a4ac).setDepth(y + 3).setAlpha(0),
      this.add.rectangle(x, y - 18, 14, 1, 0xd8a4ac).setDepth(y + 3).setAlpha(0),
    ];
    this.tweens.add({
      targets, alpha: 1, y: '-=8', duration: 420, delay, ease: 'Sine.easeOut',
      onComplete: () => {
        this.tweens.add({
          targets, alpha: 0, y: '-=4', duration: 280, delay: 700, ease: 'Sine.easeIn',
          onComplete: () => targets.forEach((t) => t.destroy()),
        });
      },
    });
  }
  /** Handoff, walk-together and keepsake are rendered here, not inferred from dialogue. */
  async playVisualAction(step: Step): Promise<void> {
    const va = step.visualAction;
    if (!va) return;
    const dur = Math.max(200, Math.min(6000, va.durationMs ?? 700));
    if (va.type === 'handoff') {
      const cup = this.objectRuntime(va.prop);
      const actor = this.actorSprite(va.actor);
      const target = this.actorSprite(va.target);
      if (!cup?.sprite || !actor || !target) return;
      const otherId = va.actor === this.host.story.player ? va.target : va.actor;
      const otherIt = otherId ? this.its.find((i) => i.def.character === otherId) ?? null : null;
      const otherSpr = actor === this.player ? target : actor;
      if (otherId && Math.hypot(otherSpr.x - this.player.x, otherSpr.y - this.player.y) > 56) {
        const nearX = cup.rect.x + (this.player.x <= cup.rect.x + 8 ? 28 : -12);
        const nearY = Math.round(cup.rect.y + 8);
        if (otherIt?.tile) {
          const [ox, oy] = otherIt.tile;
          if (this.solid[oy]?.[ox] !== undefined) this.solid[oy][ox] = 0;
        }
        const walkDir = this.dirBetween(otherSpr, { x: nearX, y: nearY });
        otherSpr.play(`${otherId}-walk-${walkDir}`, true);
        await this.tweenP({
          targets: otherSpr, x: nearX, y: nearY, duration: 420, ease: 'Sine.easeOut',
          onUpdate: () => { otherSpr.setDepth(otherSpr.y); otherIt?.shadow?.setPosition(otherSpr.x, otherSpr.y - 1).setDepth(otherSpr.y - 2); },
        });
        otherSpr.anims.stop();
        if (otherIt) this.relocateNpc(otherIt, nearX, nearY);
      }
      this.facePair(actor, target);
      const s = cup.sprite;
      const toPlayer = va.target === this.host.story.player;
      const handX = toPlayer ? target.x : target.x + (target.x >= actor.x ? 10 : -10);
      const handY = target.y - 8;
      const midX = (actor.x + handX) / 2;
      const midY = Math.min(actor.y, handY) - 22;
      if (s.originX === 0) s.setPosition(s.x + s.width / 2, s.y + s.height);
      s.setOrigin(0.5, 1).setScale(1.05).setAlpha(1).setVisible(true).setDepth(1e6 - 2);
      if (actor !== this.player) s.setPosition(actor.x, actor.y - 9);
      else await this.tweenP({ targets: s, x: actor.x, y: actor.y - 9, duration: Math.min(340, dur), ease: 'Sine.easeOut' });
      await this.tweenP({ targets: s, x: midX, y: midY, duration: dur * 0.48, ease: 'Sine.easeOut' });
      await this.tweenP({ targets: s, x: handX, y: handY, duration: dur * 0.52, ease: 'Sine.easeInOut' });
      this.hearts(target.x, target.y - 26);
      this.tweens.add({ targets: target, y: target.y - 2, duration: 120, yoyo: true, repeat: 1 });
      if (this.isPropStillWanted(va.prop, step.id)) {
        this.host.saveVisualPosition(step.id, handX, handY);
        if (cup.orig) s.setOrigin(0, 0).setScale(1).setAlpha(1).setVisible(true).setPosition(cup.orig.x, cup.orig.y).setDepth(cup.orig.depth);
        return;
      }
      this.clearPropSolid(cup);
      if (toPlayer) {
        this.host.saveVisualPosition(step.id, handX, handY);
        await this.tweenP({ targets: s, y: target.y - 12, alpha: 0, scaleX: 0.85, scaleY: 0.85, duration: 220, ease: 'Sine.easeIn' });
        s.setVisible(false).setAlpha(1);
      } else {
        const restX = Math.round(target.x + (target.x >= actor.x ? 11 : -11));
        const restY = Math.round(target.y - 1);
        this.host.saveVisualPosition(step.id, restX, restY);
        s.setOrigin(0.5, 1).setScale(0.9).setAlpha(1).setVisible(true).setPosition(restX, restY).setDepth(restY + 1);
      }
      this.releaseInteractable(va.prop, step.id);
      return;
    }
    if (va.type === 'walk_together') {
      const npcIt = this.its.find((i) => i.def.character === va.actor) ?? null;
      const actor = this.actorSprite(va.actor);
      if (!actor) return;
      const anchor = va.destinationAnchor ? this.layout.anchors[va.destinationAnchor] : null;
      if (!anchor) return;
      if (npcIt?.tile) {
        const [ox, oy] = npcIt.tile;
        if (this.solid[oy]?.[ox] !== undefined) this.solid[oy][ox] = 0;
      }
      const syncActor = () => {
        actor.setDepth(actor.y);
        npcIt?.shadow?.setPosition(actor.x, actor.y - 1).setDepth(actor.y - 2);
      };
      const actorId = va.actor!;
      const meetX = this.player.x + (actor.x < this.player.x ? -14 : 14);
      const meetDist = Math.hypot(meetX - actor.x, this.player.y - actor.y);
      if (meetDist > 2) {
        const meetDir = this.dirBetween(actor, { x: meetX, y: this.player.y });
        actor.play(`${actorId}-walk-${meetDir}`, true);
        await this.tweenP({ targets: actor, x: meetX, y: this.player.y, duration: Math.min(520, Math.max(220, Math.round(meetDist * 2.2))), ease: 'Sine.easeOut', onUpdate: syncActor });
        actor.anims.stop();
      }
      this.facePair(actor, this.player);
      const ax = anchor[0] * T + 8, ay = anchor[1] * T + 12;
      const endPlayerX = ax - 8, endActorX = ax + 12;
      const dir = this.dirBetween({ x: this.player.x, y: this.player.y }, { x: ax, y: ay });
      const playerAnim = `${this.host.story.player}-walk-${dir}`;
      const actorAnim = `${actorId}-walk-${dir}`;
      this.player.play(playerAnim, true); actor.play(actorAnim, true);
      const depthTick = () => { this.player.setDepth(this.player.y); this.shadow.setPosition(this.player.x, this.player.y - 1).setDepth(this.player.y - 2); syncActor(); };
      await Promise.all([
        this.tweenP({ targets: this.player, x: endPlayerX, y: ay, duration: Math.max(dur, 720), ease: 'Sine.easeInOut', onUpdate: depthTick }),
        this.tweenP({ targets: actor, x: endActorX, y: ay, duration: Math.max(dur, 720), ease: 'Sine.easeInOut', onUpdate: depthTick }),
      ]);
      this.player.anims.stop(); actor.anims.stop();
      this.player.setPosition(endPlayerX, ay);
      this.updateDepth();
      if (npcIt) this.relocateNpc(npcIt, endActorX, ay);
      else { actor.setPosition(endActorX, ay); syncActor(); }
      this.setFacing(this.player, dir); this.setFacing(actor, dir);
      this.host.saveVisualPosition(step.id, endActorX, ay);
      this.hearts((this.player.x + actor.x) / 2, this.player.y - 28);
      return;
    }
    if (va.type === 'keepsake') {
      const env = this.objectRuntime(va.prop);
      if (!env?.sprite) return;
      const cx = env.rect.x + env.rect.w / 2, cy = env.top + 6;
      await this.tweenP({ targets: env.sprite, scaleX: 1.12, scaleY: 1.12, duration: 220, yoyo: true, ease: 'Sine.easeInOut' });
      this.openCard(cx, cy);
      this.hearts(cx, cy - 14);
      if (!this.isPropStillWanted(va.prop, step.id)) {
        this.clearPropSolid(env);
        await this.tweenP({ targets: env.sprite, alpha: 0, duration: 260, delay: 320, ease: 'Sine.easeIn' });
        env.sprite.setVisible(false).setAlpha(1);
        this.releaseInteractable(va.prop, step.id);
      }
    }
  }
  /** Restore the visible result after resume: the cup stays with its receiver, the walkers stay at the end. */
  private applyCompletedVisuals(): void {
    for (const step of this.def ? this.host.story.steps : []) {
      const va = step.visualAction;
      if (!va || step.scene !== this.def.id || !this.host.isStepDone(step.id)) continue;
      const saved = this.host.visualPosition(step.id);
      if (va.type === 'handoff') {
        if (this.isPropStillWanted(va.prop, step.id)) continue;
        const cup = this.objectRuntime(va.prop);
        const target = this.actorSprite(va.target);
        if (cup?.sprite) {
          this.clearPropSolid(cup);
          if (va.target === this.host.story.player) {
            cup.sprite.setVisible(false);
          } else if (saved || target) {
            const rx = Math.round(saved?.x ?? (target!.x + 11));
            const ry = Math.round(saved?.y ?? (target!.y - 1));
            cup.sprite.setOrigin(0.5, 1).setScale(0.9).setVisible(true).setPosition(rx, ry).setDepth(ry + 1);
          }
          this.releaseInteractable(va.prop, step.id);
        }
      } else if (va.type === 'walk_together') {
        if (saved) {
          const npcIt = this.its.find((i) => i.def.character === va.actor) ?? null;
          if (npcIt) this.relocateNpc(npcIt, saved.x, saved.y);
          else { const actor = this.actorSprite(va.actor); if (actor) actor.setPosition(saved.x, saved.y).setDepth(saved.y); }
        }
      } else if (va.type === 'keepsake') {
        if (this.isPropStillWanted(va.prop, step.id)) continue;
        const env = this.objectRuntime(va.prop);
        if (env?.sprite) {
          this.clearPropSolid(env);
          env.sprite.setVisible(false);
          this.releaseInteractable(va.prop, step.id);
        }
      }
    }
  }

  applyZoom(): void {
    const vw = this.scale.width, vh = this.scale.height;
    const z = Math.max(2, Math.min(5, Math.round(Math.min(vw / 420, vh / 250))));
    const cam = this.cameras.main;
    cam.setZoom(z);
    if (!this.layout) return;
    const W = this.layout.w * T, H = this.layout.h * T;
    const dw = vw / z, dh = vh / z;
    const bx = W < dw ? -Math.round((dw - W) / 2) : 0;
    const bw = W < dw ? Math.ceil(dw) : W;
    let by = 0, bh = H;
    if (vh > vw) {
      const topPad = Math.round(128 / z), bottomPad = Math.round(140 / z);
      by = -topPad;
      bh = Math.max(Math.ceil(dh), H + topPad + bottomPad);
    } else if (H < dh) {
      by = -Math.round((dh - H) * 0.5);
      bh = Math.ceil(dh);
    }
    cam.setBounds(bx, by, bw, bh);
  }

  spawnPos(name?: string): { x: number; y: number; facing: Dir } {
    const sp = this.layout.spawns[name ?? ''] ?? Object.values(this.layout.spawns)[0];
    return { x: sp[0] * T + 8, y: sp[1] * T + 14, facing: sp[2] };
  }

  buildExitDecor(): void {
    for (const g of this.exitDecor) g.destroy();
    this.exitDecor = [];
    for (const ex of this.def.exits) {
      if (this.host.isExitLocked(ex)) continue;
      const z = this.layout.exits[ex.zone];
      const [x, y, w, h] = z.rect; const dir = z.arrow;
      const cx = (x + w / 2) * T, cy = (y + h / 2) * T;
      const ang = { right: 0, down: 90, left: 180, up: -90 }[dir];
      const off = { right: [-10, 0], left: [10, 0], up: [0, 12], down: [0, -12] }[dir];
      const a = this.add.image(cx + off[0], cy + off[1], 'ui:arrow').setAngle(ang).setDepth(1e6 - 1).setAlpha(0.95);
      this.tweens.add({ targets: a, x: a.x + VEC[dir][0] * 3, y: a.y + VEC[dir][1] * 3, duration: 500, yoyo: true, repeat: -1 });
      this.exitDecor.push(a);
      if (ex.label && this.host.markerTarget()?.id === ex.id) {
        const lx = cx + off[0] * 2.4, ly = cy + off[1] * 2.4 - (dir === 'left' || dir === 'right' ? 12 : 0);
        const t = this.add.text(lx, ly, ex.label, { fontFamily: this.host.font, fontSize: '12px', color: '#fffaf0', backgroundColor: '#8a6a5ecc', padding: { x: 3, y: 1 }, resolution: 1 })
          .setOrigin(0.5, 0.5).setDepth(1e6 - 1);
        this.exitDecor.push(t);
      }
    }
  }

  tileSolid(tx: number, ty: number): number | Exit {
    if (tx < 0 || ty < 0 || tx >= this.layout.w || ty >= this.layout.h) return 1;
    for (const ex of this.def.exits) {
      const [x, y, w, h] = this.layout.exits[ex.zone].rect;
      if (tx >= x && tx < x + w && ty >= y && ty < y + h && this.host.isExitLocked(ex)) return ex;
    }
    return this.solid[ty][tx];
  }

  /** feet box: 10 x 6 px above the feet point */
  hit(px: number, py: number): number | Exit {
    const x0 = Math.floor((px - 5) / T), x1 = Math.floor((px + 4) / T);
    const y0 = Math.floor((py - 6) / T), y1 = Math.floor((py - 1) / T);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const s = this.tileSolid(tx, ty);
      if (s) return s;
    }
    return 0;
  }

  update(_t: number, dms: number): void {
    if (!this.ready || this.exiting) return;
    const dt = Math.min(dms, 100) / 1000;
    const dir = this.host.blocked() ? null : this.host.heldDir();
    if (dir) {
      this.facing = dir;
      const [vx, vy] = VEC[dir];
      const step = SPEED * dt;
      const before = { x: this.player.x, y: this.player.y };
      this.tryMove(vx * step, vy * step);
      const anim = `${this.host.story.player}-walk-${dir}`;
      if (this.player.anims.currentAnim?.key !== anim || !this.player.anims.isPlaying) this.player.play(anim);
      if (before.x !== this.player.x || before.y !== this.player.y) this.host.onMoved();
      this.checkExit();
    } else {
      this.player.anims.stop();
      this.player.setFrame(ROW[this.facing] * 3);
    }
    this.updateDepth();
    this.updateFocus();
    this.updateMarker();
  }

  tryMove(dx: number, dy: number): void {
    const p = this.player;
    if (dx) {
      const r = this.hit(p.x + dx, p.y);
      if (!r) p.x += dx;
      else { this.noteBlock(r); this.assist('y', dx); }
    }
    if (dy) {
      const r = this.hit(p.x, p.y + dy);
      if (!r) p.y += dy;
      else { this.noteBlock(r); this.assist('x', dy); }
    }
  }

  /** corner assist: when blocked, slide along the free axis if a lane is within 7 px */
  assist(axis: 'x' | 'y', d: number): void {
    const p = this.player;
    for (let k = 1; k <= 7; k++) {
      for (const s of [1, -1]) {
        const ox = axis === 'x' ? s * k : 0, oy = axis === 'y' ? s * k : 0;
        if (!this.hit(p.x + ox + (axis === 'y' ? d : 0), p.y + oy + (axis === 'x' ? d : 0)) && !this.hit(p.x + Math.sign(ox), p.y + Math.sign(oy))) {
          p.x += Math.sign(ox) * Math.min(1, Math.abs(d) + 0.4); p.y += Math.sign(oy) * Math.min(1, Math.abs(d) + 0.4);
          return;
        }
      }
    }
  }

  noteBlock(r: number | Exit): void {
    if (typeof r === 'object' && this.time.now - this.lastExitNote > 1600) {
      this.lastExitNote = this.time.now;
      this.host.onExit(r, true);
    }
  }

  checkExit(): void {
    const tx = Math.floor(this.player.x / T), ty = Math.floor((this.player.y - 3) / T);
    for (const ex of this.def.exits) {
      const [x, y, w, h] = this.layout.exits[ex.zone].rect;
      if (tx >= x && tx < x + w && ty >= y && ty < y + h && !this.host.isExitLocked(ex)) {
        this.exiting = true;
        this.player.anims.stop();
        this.host.onExit(ex, false);
        return;
      }
    }
  }

  updateDepth(): void {
    this.player.setDepth(this.player.y);
    this.shadow.setPosition(this.player.x, this.player.y - 1).setDepth(this.player.y - 2);
  }

  distTo(r: { x: number; y: number; w: number; h: number }): number {
    const fx = this.player.x, fy = this.player.y - 3;
    const dx = Math.max(r.x - fx, 0, fx - (r.x + r.w));
    const dy = Math.max(r.y - fy, 0, fy - (r.y + r.h));
    return Math.hypot(dx, dy);
  }

  updateFocus(): void {
    if (this.lastCompleted && Math.hypot(this.player.x - this.lastCompleted.x, this.player.y - this.lastCompleted.y) >= 6) {
      this.lastCompleted = null;
    }
    let best: ItRuntime | null = null, bd = 13;
    if (!this.host.blocked()) {
      const mt = this.host.markerTarget();
      const targetIt = mt?.kind === 'it' ? this.its.find((i) => i.def.id === mt.id) : undefined;
      const targetDist = targetIt ? this.distTo(targetIt.rect) : Infinity;
      if (targetIt && targetDist <= 13) best = targetIt;
      if (!best) {
        const targetNear = targetDist <= 28;
        for (const it of this.its) {
          if (this.host.isCompletedStepTarget(it.def.id) && (targetNear || Boolean(this.lastCompleted))) continue;
          const d = this.distTo(it.rect);
          if (d <= bd) { bd = d; best = it; }
        }
      }
    }
    const actText = best ? this.actLabelFor(best) : '';
    const isMain = best ? this.host.isStepTarget(best.def.id) : false;
    const focusKey = best ? `${best.def.id}:${actText}:${isMain}` : '';
    if (best !== this.focus || focusKey !== this.lastFocusKey) {
      this.focus = best;
      this.lastFocusKey = focusKey;
      this.host.onFocus(best ? best.def : null, best ? actText : undefined, isMain);
    }
    if (best) {
      const label = this.host.isTouch ? `点这里·${actText}` : `E ${actText}`;
      if (this.promptText.text !== label) {
        this.promptText.setText(label);
        const g = (this.prompt as any).bgGfx as Phaser.GameObjects.Graphics;
        const w = Math.ceil(this.promptText.width) + (this.host.isTouch ? 12 : 8), h = this.host.isTouch ? 21 : 16;
        (this.prompt as any).boxW = w;
        g.clear(); g.fillStyle(0x6e5450, 1); g.fillRoundedRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2, 4);
        g.fillStyle(0xfdf6e6, 1); g.fillRoundedRect(-w / 2, -h / 2, w, h, 3);
        if (this.host.isTouch) {
          g.fillStyle(0xe58c9a, 1); g.fillRoundedRect(-w / 2 + 3, h / 2 - 2.5, w - 6, 1.5, 1);
          this.promptText.setPosition(0, -1.5);
        } else {
          g.fillStyle(0xe58c9a, 1); g.fillRoundedRect(-w / 2 + 2, -h / 2 + 2, 11, h - 4, 2);
          this.promptText.setPosition(1, 0);
        }
      }
      const w = ((this.prompt as any).boxW as number | undefined) ?? (Math.ceil(this.promptText.width) + (this.host.isTouch ? 12 : 8));
      const halfW = Math.ceil(w / 2) + 6;
      const px = Phaser.Math.Clamp(Math.round(best.rect.x + best.rect.w / 2), halfW, Math.max(halfW, this.layout.w * T - halfW));
      let py = Math.round(Math.min(best.top - 11, this.player.y - 35));
      const cam = this.cameras.main;
      const sx = (px - cam.scrollX - cam.centerX) * cam.zoom + cam.centerX;
      const sy = (py - cam.scrollY - cam.centerY) * cam.zoom + cam.centerY;
      const halfScreenW = (w * cam.zoom) / 2;
      const hitsMobileHudTl = this.scale.width <= 720 && sx - halfScreenW < 224 && sy - 10 * cam.zoom < 220;
      const hitsHudTop = sy - 10 * cam.zoom < 56 && (sx - halfScreenW < 316 || sx + halfScreenW > this.scale.width - 176);
      if (hitsMobileHudTl || hitsHudTop) {
        py = Math.min(this.layout.h * T - 12, Math.round(Math.max(best.rect.y + best.rect.h + 10, this.player.y + 8)));
      }
      this.prompt.setPosition(px, py).setVisible(true);
    } else this.prompt.setVisible(false);
  }

  updateMarker(): void {
    const t = this.host.markerTarget();
    let pos: { x: number; y: number } | null = null;
    if (t?.kind === 'it') {
      const it = this.its.find((i) => i.def.id === t.id);
      if (it) pos = { x: it.rect.x + it.rect.w / 2, y: it.top - 9 };
    } else if (t?.kind === 'exit') {
      const ex = this.def.exits.find((e) => e.id === t.id);
      if (ex) { const [x, y, w] = this.layout.exits[ex.zone].rect; pos = { x: (x + w / 2) * T, y: y * T - 4 }; }
    }
    if (pos && !(this.focus && t?.kind === 'it' && this.focus.def.id === t.id)) {
      this.marker.setVisible(true).setPosition(Math.round(pos.x), Math.round(pos.y + Math.sin(this.time.now / 220) * 2));
    } else this.marker.setVisible(false);
  }

  faceNpc(id: string): void {
    const it = this.its.find((i) => i.def.id === id);
    if (!it?.sprite) return;
    const dx = this.player.x - it.sprite.x, dy = this.player.y - it.sprite.y;
    const d: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    it.sprite.setFrame(ROW[d] * 3);
    const pd: Dir = d === 'left' ? 'right' : d === 'right' ? 'left' : d === 'up' ? 'down' : 'up';
    this.facing = pd; this.player.setFrame(ROW[pd] * 3);
  }

  // ---------------- read-only probe helpers ----------------
  probePlayer() {
    return { x: Math.round(this.player.x * 10) / 10, y: Math.round(this.player.y * 10) / 10, tx: Math.floor(this.player.x / T), ty: Math.floor((this.player.y - 3) / T), facing: this.facing, scene: this.def.id };
  }
  probeSolid(): number[][] {
    return this.solid.map((row, y) => row.map((v, x) => (typeof this.tileSolid(x, y) === 'object' ? 1 : v)));
  }
  probeInteractables() {
    return this.its.map((i) => ({ id: i.def.id, kind: i.def.kind, rect: { ...i.rect }, focused: this.focus === i }));
  }
  probeExits() {
    return this.def.exits.map((e) => ({ id: e.id, to: e.to, rect: [...this.layout.exits[e.zone].rect], locked: this.host.isExitLocked(e) }));
  }
}

export class BootScene extends Phaser.Scene {
  constructor(private world: World, private story: Story, private done: () => void) { super('Boot'); }
  preload(): void {
    const w = this.world;
    for (const L of Object.values(w.layouts)) this.load.image(`map:${L.id}`, L.bg);
    for (const [k, p] of Object.entries(w.props)) this.load.image(`prop:${k}`, p.file);
    for (const [k, c] of Object.entries(w.characters)) this.load.spritesheet(`char:${k}`, c.sheet, { frameWidth: c.frameW, frameHeight: c.frameH });
    this.load.image('ui:marker', w.ui.marker); this.load.image('ui:shadow', w.ui.shadow); this.load.image('ui:arrow', w.ui.arrow);
    this.load.on('loaderror', (f: any) => console.error('asset failed to load: ' + f?.src));
  }
  create(): void {
    for (const c of this.story.characters) {
      (['down', 'left', 'right', 'up'] as Dir[]).forEach((d) => {
        const r = ROW[d] * 3;
        this.anims.create({ key: `${c.id}-walk-${d}`, frames: this.anims.generateFrameNumbers(`char:${c.id}`, { frames: [r + 1, r, r + 2, r] }), frameRate: 8, repeat: -1 });
      });
    }
    this.done();
  }
}
