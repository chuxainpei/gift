import Phaser from 'phaser';
import type { Dir, Exit, Interactable, LayoutData, SceneDef, Story, World } from '../core/types';

export interface WorldHost {
  story: Story; world: World;
  blocked(): boolean;
  heldDir(): Dir | null;
  isExitLocked(exit: Exit): boolean;
  onExit(exit: Exit, locked: boolean): void;
  markerTarget(): { kind: 'it' | 'exit'; id: string } | null;
  onFocus(it: Interactable | null): void;
  onMoved(): void;
  onReady(sc: WorldScene): void;
  font: string;
}
export interface WorldInit { sceneId: string; spawn?: string; pos?: { x: number; y: number; facing: Dir } }

const T = 16;
const SPEED = 74;
const VEC: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const ROW: Record<Dir, number> = { down: 0, left: 1, right: 2, up: 3 };

interface ItRuntime { def: Interactable; rect: { x: number; y: number; w: number; h: number }; top: number; sprite?: Phaser.GameObjects.Sprite }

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
    this.exiting = false; this.ready = false; this.focus = null; this.its = []; this.exitDecor = [];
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
        this.add.image(x, y - 1, 'ui:shadow').setDepth(y - 2);
        const s = this.add.sprite(x, y, `char:${it.character}`, 0).setOrigin(0.5, 1).setDepth(y);
        this.solid[ay][ax] = 1;
        this.its.push({ def: it, rect: { x: ax * T, y: ay * T, w: T, h: T }, top: y - 24, sprite: s });
      } else if (it.sprite) {
        const pr = this.host.world.props[it.sprite];
        const [, , fw0, fh0] = pr.footprint; const fw = Math.max(1, fw0), fh = Math.max(1, fh0);
        const bottom = (ay + fh) * T;
        const x = ax * T + Math.floor((fw * T - pr.w) / 2);
        this.add.image(x, bottom - pr.h + 2, `prop:${it.sprite}`).setOrigin(0, 0).setDepth(bottom - 1);
        for (let yy = ay; yy < ay + fh; yy++) for (let xx = ax; xx < ax + fw; xx++) this.solid[yy][xx] = 1;
        this.its.push({ def: it, rect: { x: ax * T, y: ay * T, w: fw * T, h: fh * T }, top: bottom - pr.h + 2 });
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
    this.marker = this.add.image(0, 0, 'ui:marker').setDepth(1e6).setVisible(false);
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
    cam.centerOn(this.player.x, this.player.y);
    cam.fadeIn(260, 250, 244, 232);
    this.updateDepth();
    this.ready = true;
    this.host.onReady(this);
  }

  applyZoom(): void {
    const vw = this.scale.width, vh = this.scale.height;
    const z = Math.max(2, Math.min(5, Math.round(Math.min(vw / 420, vh / 250))));
    this.cameras.main.setZoom(z);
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
    let best: ItRuntime | null = null, bd = 13;
    if (!this.host.blocked()) {
      for (const it of this.its) { const d = this.distTo(it.rect); if (d <= bd) { bd = d; best = it; } }
    }
    if (best !== this.focus) { this.focus = best; this.host.onFocus(best ? best.def : null); }
    if (best) {
      const label = `E ${best.def.label ?? '查看'}`;
      if (this.promptText.text !== label) {
        this.promptText.setText(label);
        const g = (this.prompt as any).bgGfx as Phaser.GameObjects.Graphics;
        const w = Math.ceil(this.promptText.width) + 8, h = 15;
        g.clear(); g.fillStyle(0x6e5450, 1); g.fillRoundedRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2, 3);
        g.fillStyle(0xfdf6e6, 1); g.fillRoundedRect(-w / 2, -h / 2, w, h, 3);
        g.fillStyle(0xe58c9a, 1); g.fillRoundedRect(-w / 2 + 2, -h / 2 + 2, 11, h - 4, 2);
        this.promptText.setPosition(1, 0);
      }
      const top = best.top - 10;
      this.prompt.setPosition(Math.round(best.rect.x + best.rect.w / 2), Math.round(Math.min(top, this.player.y - 34))).setVisible(true);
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
