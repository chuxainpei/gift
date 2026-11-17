import type { UI } from './ui';
import { esc, fmt } from '../core/text';

export type EndingChoice = 'album' | 'title' | 'restart';

/**
 * Ending sequence (all 2D):
 *  1) letter on paper, paragraphs fade in;
 *  2) "pixel → soft" transition: a grid of pixel blocks dissolves;
 *  3) soft-cartoon life scenes: pre-rendered smooth PNG layers (tools/art/illus.py) animated with CSS transforms;
 *  4) finale: album recap + confetti + after-ending choices.
 */
export function playEnding(ui: UI, onChoice: (c: EndingChoice) => void): { close: () => void } {
  const s = ui.story, w = ui.world;
  const to = s.characters.find((c) => c.id === s.ending.letterTo)?.name ?? '';
  const paras = fmt(s, s.ending.letter).split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br/>')}</p>`).join('');
  if (import.meta.env.MODE === 'gift') {
    const el = ui.panel('ending', `<div class="end">
      <section class="end-letter" data-testid="end-letter"><div class="letter paper">
        <div class="stamp" aria-hidden="true">♡</div><h2>给 ${esc(to)} 的信</h2>${paras}
        <div class="row wrap">
          <button class="btn" data-testid="end-album">再看看相册</button>
          <button class="btn" data-testid="end-title">返回开头</button>
        </div>
      </div></section></div>`);
    el.dataset.phase = 'letter';
    ui.audio.music('ending');
    el.querySelector('[data-testid=end-album]')!.addEventListener('click', () => onChoice('album'));
    el.querySelector('[data-testid=end-title]')!.addEventListener('click', () => onChoice('title'));
    return { close: () => { ui.close(el, 'ending'); ui.audio.music('theme'); } };
  }
  const el = ui.panel('ending', `<div class="end">
      <section class="end-letter" data-testid="end-letter"><div class="letter paper"><div class="stamp">♡</div><h2>给 ${esc(to)} 的信</h2>${paras}
        <button class="btn primary" data-testid="end-next">继续 ▸</button></div></section>
      <section class="end-toon" data-testid="end-toon" hidden><div class="toon-stage"></div><div class="toon-cap"></div>
        <div class="toon-nav"><span class="toon-dots"></span><button class="btn" data-testid="toon-skip">跳过动画</button><button class="btn primary" data-testid="toon-next">下一幕 ▸</button></div></section>
      <section class="end-final" data-testid="end-final" hidden><div class="confetti"></div><div class="final paper">
        <h2 data-testid="end-finale">${esc(fmt(s, s.ending.finale))}</h2><div class="recap"></div><p class="muted">${esc(fmt(s, s.credits ?? ''))}</p>
        <div class="row wrap"><button class="btn" data-testid="end-album">重新浏览相册</button><button class="btn" data-testid="end-title">返回标题</button><button class="btn primary" data-testid="end-restart">重新开始</button></div></div></section>
      <div class="pixelate" hidden></div></div>`);
  ui.audio.music('ending');
  const letter = el.querySelector('.end-letter') as HTMLElement;
  const toon = el.querySelector('.end-toon') as HTMLElement;
  const fin = el.querySelector('.end-final') as HTMLElement;
  letter.querySelectorAll('p').forEach((p, i) => ((p as HTMLElement).style.animationDelay = `${0.4 + i * 0.9}s`));
  let phase = 'letter', sceneIdx = -1, timer = 0;
  el.dataset.phase = phase;

  const pixelTransition = (then: () => void) => {
    const px = el.querySelector('.pixelate') as HTMLElement;
    px.hidden = false; px.innerHTML = '';
    const cols = 16, rows = 10;
    for (let i = 0; i < cols * rows; i++) {
      const b = document.createElement('i');
      b.style.animationDelay = `${(Math.random() * 0.5).toFixed(2)}s`;
      px.appendChild(b);
    }
    px.style.setProperty('--cols', String(cols));
    setTimeout(then, 650);
    setTimeout(() => { px.hidden = true; }, 1500);
  };
  const showScene = (i: number) => {
    const sc = s.ending.scenes[i];
    const stage = toon.querySelector('.toon-stage') as HTMLElement;
    const layers = sc.layers.map((k, j) => `<img class="toon-l l-${k} pos-${j}-${sc.layers.length}" src="${w.ending[k].file}" alt="" />`).join('');
    stage.innerHTML = `<img class="toon-bg" src="${w.ending[sc.bg].file}" alt="" />${layers}<div class="fx fx-${sc.bg}"></div>`;
    stage.dataset.scene = sc.bg;
    (toon.querySelector('.toon-cap') as HTMLElement).textContent = fmt(s, sc.caption);
    (toon.querySelector('.toon-dots') as HTMLElement).innerHTML = s.ending.scenes.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('');
    el.dataset.scene = String(i);
    clearTimeout(timer);
    timer = window.setTimeout(next, 6500);
  };
  const showFinal = () => {
    phase = 'final'; el.dataset.phase = phase;
    toon.hidden = true; fin.hidden = false;
    (fin.querySelector('.recap') as HTMLElement).innerHTML = s.album.images.map((im) => `<figure><img class="${w.album[im.id].pixel ? 'pix' : ''}" src="${w.album[im.id].file}" alt="" /><figcaption>${esc(fmt(s, im.title))}</figcaption></figure>`).join('');
    const cf = fin.querySelector('.confetti') as HTMLElement;
    cf.innerHTML = Array.from({ length: 60 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${((i * 0.13) % 3).toFixed(2)}s;background:${['#f2b8c4', '#f6dc9a', '#bcd8b0', '#c8b8e4', '#fff6e8'][i % 5]}"></i>`).join('');
    ui.audio.sfx('success');
  };
  function next() {
    ui.audio.sfx('select');
    if (phase === 'letter') {
      phase = 'toon'; el.dataset.phase = phase;
      pixelTransition(() => { letter.hidden = true; toon.hidden = false; sceneIdx = 0; showScene(0); });
    } else if (phase === 'toon') {
      sceneIdx++;
      if (sceneIdx < s.ending.scenes.length) showScene(sceneIdx);
      else { clearTimeout(timer); showFinal(); }
    }
  }
  el.querySelector('[data-testid=end-next]')!.addEventListener('click', next);
  el.querySelector('[data-testid=toon-next]')!.addEventListener('click', next);
  el.querySelector('[data-testid=toon-skip]')!.addEventListener('click', () => { if (phase === 'toon') { clearTimeout(timer); showFinal(); } });
  el.querySelector('[data-testid=end-album]')!.addEventListener('click', () => onChoice('album'));
  el.querySelector('[data-testid=end-title]')!.addEventListener('click', () => onChoice('title'));
  el.querySelector('[data-testid=end-restart]')!.addEventListener('click', () => onChoice('restart'));
  (el as any).__advance = () => { if (phase !== 'final') next(); };
  return { close: () => { clearTimeout(timer); ui.close(el, 'ending'); ui.audio.music('theme'); } };
}
