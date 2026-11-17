import type { Settings } from './state';
import type { World } from './types';

/** Music + SFX via HTMLAudioElement. Nothing plays until unlock() is called from a user gesture. */
export class AudioManager {
  private tracks: Record<string, HTMLAudioElement> = {};
  private sfxEls: Record<string, HTMLAudioElement[]> = {};
  private want = 'theme';
  unlocked = false;
  lastSfx = '';
  constructor(world: World, private settings: Settings) {
    for (const [k, src] of Object.entries({ theme: world.audio.theme, ending: world.audio.ending })) {
      const a = new Audio(src); a.loop = true; a.volume = 0.42; a.preload = k === 'theme' ? 'auto' : 'none'; this.tracks[k] = a;
    }
    for (const [k, src] of Object.entries(world.audio.sfx)) {
      this.sfxEls[k] = [0, 1, 2].map(() => { const a = new Audio(src); a.volume = 0.5; a.preload = 'auto'; return a; });
    }
  }
  unlock(): void { if (!this.unlocked) { this.unlocked = true; this.sync(); } }
  music(name: string): void { this.want = name; this.sync(); }
  sync(): void {
    for (const [k, a] of Object.entries(this.tracks)) {
      const on = this.unlocked && this.settings.music && k === this.want;
      if (on && a.paused) a.play().catch(() => { /* blocked until the next gesture */ });
      if (!on && !a.paused) a.pause();
    }
  }
  sfx(name: string): void {
    this.lastSfx = name;
    if (!this.unlocked || !this.settings.sfx) return;
    const pool = this.sfxEls[name];
    if (!pool) return;
    const a = pool.find((x) => x.paused || x.ended) ?? pool[0];
    try { a.currentTime = 0; } catch { /* */ }
    a.play().catch(() => { /* */ });
  }
  get musicPlaying(): boolean { return Object.values(this.tracks).some((a) => !a.paused); }
}
