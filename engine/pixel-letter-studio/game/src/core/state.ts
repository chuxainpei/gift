import type { Dir, Story, Step } from './types';

export interface SaveData {
  v: 1; scene: string; x: number; y: number; facing: Dir;
  done: string[]; partial: Record<string, string[]>; items: string[];
  wheel: string[]; ended: boolean; chapterShown: string; startedAt: number; savedAt: number;
  visuals?: Record<string, { x: number; y: number }>;
}
export interface Settings { music: boolean; sfx: boolean }

/** Pure progress model: which steps are done, what was collected, where the player stands. */
export class GameState {
  data: SaveData;
  settings: Settings;
  constructor(private story: Story, private store: Storage | null, private key: string) {
    this.data = this.fresh();
    this.settings = { music: true, sfx: true };
    try {
      const s = store?.getItem(`${key}:settings`);
      if (s) this.settings = { ...this.settings, ...JSON.parse(s) };
    } catch { /* ignore */ }
  }
  fresh(): SaveData {
    const st = this.story.start;
    return { v: 1, scene: st.scene, x: -1, y: -1, facing: 'down', done: [], partial: {}, items: [], wheel: [], ended: false, chapterShown: '', startedAt: Date.now(), savedAt: 0, visuals: {} };
  }
  get canPersist(): boolean {
    return this.store !== null;
  }
  hasProgress(): boolean {
    return this.data.ended || this.data.done.length > 0;
  }
  hasSave(): boolean {
    try { return !!this.store?.getItem(this.key); } catch { return false; }
  }
  load(): boolean {
    try {
      const raw = this.store?.getItem(this.key);
      if (!raw) return false;
      const d = JSON.parse(raw) as SaveData;
      if (d.v !== 1 || !this.story.scenes.some((s) => s.id === d.scene)) return false;
      this.data = { ...this.fresh(), ...d };
      return true;
    } catch { return false; }
  }
  save(): void {
    this.data.savedAt = Date.now();
    try { this.store?.setItem(this.key, JSON.stringify(this.data)); } catch { /* storage full / blocked */ }
  }
  saveSettings(): void { try { this.store?.setItem(`${this.key}:settings`, JSON.stringify(this.settings)); } catch { /* */ } }
  reset(): void {
    try { this.store?.removeItem(this.key); } catch { /* */ }
    this.data = this.fresh();
  }
  resetKeepAlbum(): void {
    const kept = this.story.album.images.map((i) => i.id).filter((id) => this.data.items.includes(id));
    try { this.store?.removeItem(this.key); } catch { /* */ }
    this.data = this.fresh();
    this.data.items = kept;
  }
  isDone(id: string): boolean { return this.data.done.includes(id); }
  current(): Step | null { return this.story.steps.find((s) => !this.isDone(s.id)) ?? null; }
  /** a step can only complete when it is the current one and its explicit requirements are done */
  canComplete(step: Step): boolean {
    return this.current()?.id === step.id && (step.requires ?? []).every((r) => this.isDone(r));
  }
  complete(step: Step): string[] {
    if (!this.canComplete(step)) return [];
    this.data.done.push(step.id);
    const got: string[] = [];
    for (const r of step.reward ?? []) if (!this.data.items.includes(r)) { this.data.items.push(r); got.push(r); }
    this.save();
    return got;
  }
  markPartial(step: Step, who: string): number {
    const arr = (this.data.partial[step.id] ||= []);
    if (!arr.includes(who)) arr.push(who);
    return arr.length;
  }
  has(item: string): boolean { return this.data.items.includes(item); }
  albumCount(): number { return this.story.album.images.filter((i) => this.has(i.id)).length; }
}

export function storageAvailable(): Storage | null {
  try {
    const k = '__pl_probe__';
    window.localStorage.setItem(k, '1'); window.localStorage.removeItem(k);
    return window.localStorage;
  } catch { return null; }
}
