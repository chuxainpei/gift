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
const SYSTEM_ENDING_FRAMES = new Set([
  '谢谢你，让这些小事都变得值得记住。',
  '我喜欢现在的你。',
  '往后的日子，我们慢慢走。',
  '辛苦了，我在。',
  '祝你今天开心。',
  '这段回忆，我想好好留给你。',
  '谢谢你，让这些小事有了位置。',
  '我喜欢现在的你，也喜欢记得这些事的自己。',
  '祝你今天也开心。',
]);

export function playEnding(ui: UI, onChoice: (c: EndingChoice) => void): { close: () => void } {
  const s = ui.story, w = ui.world;
  const to = s.characters.find((c) => c.id === s.ending.letterTo)?.name ?? '';
  const from = s.characters.find((c) => c.id === s.ending.letterFrom)?.name ?? '';
  const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const toPat = to ? escRe(to) : '(?!x)x';
  const salPrefixRe = new RegExp(`^((?:亲爱的|致|给|Dear|To)\\s*[^：:,，\\n]{0,20}|${toPat})[：:,，]`, 'i');
  const salLineRe = new RegExp(`^((?:亲爱的|致|给|Dear|To)\\s*[^：:,，\\n]{0,20}|${toPat})[：:,，]$`, 'i');
  const signRe = from ? new RegExp(`^(?:[—\\-─]{1,2}\\s*)?(?:(?:爱你的|你的)\\s*)?${escRe(from)}(?:\\s*(?:留|上|敬上|笔))?$`) : null;
  const rawBlocks = fmt(s, s.ending.letter).trim().split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const midText = rawBlocks.length >= 3 ? rawBlocks.slice(1, -1).join('\n').trim() : '';
  const isSystemFrame = SYSTEM_ENDING_FRAMES.has(midText);
  const blocks = [...rawBlocks];
  const hadWrapper = blocks.length >= 3;
  if (hadWrapper && to && (blocks[0] === `${to}：` || blocks[0] === `${to}:`)) {
    const secFirst = blocks[1].split('\n')[0]?.trim() ?? '';
    if (salPrefixRe.test(secFirst)) blocks.shift();
  }
  if (hadWrapper && blocks.length >= 2 && signRe && blocks[blocks.length - 1] === from) {
    const prevLines = blocks[blocks.length - 2].split('\n').map((l) => l.trim()).filter(Boolean);
    const prevLast = prevLines[prevLines.length - 1] ?? '';
    if (signRe.test(prevLast)) blocks.pop();
  }
  if (blocks.length > 0 && blocks[0].includes('\n')) {
    const lines0 = blocks[0].split('\n');
    if (salLineRe.test(lines0[0].trim())) {
      const rest0 = lines0.slice(1).join('\n').trim();
      if (rest0) blocks.splice(0, 1, lines0[0].trim(), rest0);
    }
  }
  if (blocks.length > 0 && signRe && blocks[blocks.length - 1].includes('\n')) {
    const lastIdx = blocks.length - 1;
    const linesN = blocks[lastIdx].split('\n');
    let k = linesN.length - 1;
    while (k >= 0 && !linesN[k].trim()) k--;
    if (k > 0 && signRe.test(linesN[k].trim())) {
      const restN = linesN.slice(0, k).join('\n').trim();
      if (restN) blocks.splice(lastIdx, 1, restN, linesN[k].trim());
    }
  }
  const firstLine = blocks[0]?.split('\n')[0]?.trim() ?? '';
  const hasSalutation = Boolean(firstLine && (salPrefixRe.test(firstLine) || (to && firstLine.startsWith(to)) || /^[A-Za-z0-9\u4e00-\u9fa5_·\s]{1,24}[：:,，]$/.test(firstLine)));
  const headerHtml = hasSalutation ? '<div class="letter-kicker">写在最后</div>' : `<h2>给 ${esc(to)} 的信</h2>`;
  const paras = blocks.map((p, idx) => {
    const isSignOff = idx === blocks.length - 1 && idx > 0 && Boolean(signRe && signRe.test(p.trim()));
    return `<p${isSignOff ? ' class="letter-signoff"' : ''}>${esc(p).replace(/\n/g, '<br/>')}</p>`;
  }).join('');
  const sysNote = isSystemFrame ? '<div class="letter-sys-note">（默认收尾寄语 · 回忆原话保存在相册里）</div>' : '';
  const openedAt = performance.now();
  const guardChoice = (c: EndingChoice) => { if (performance.now() - openedAt < 450) return; onChoice(c); };
  const bindLetterFastForward = (letterSec: HTMLElement) => {
    const paraEls = Array.from(letterSec.querySelectorAll('.letter-body p')) as HTMLElement[];
    paraEls.forEach((p, i) => { p.style.animationDelay = `${0.25 + i * 0.55}s`; });
    const allShownAt = openedAt + (paraEls.length ? (0.25 + (paraEls.length - 1) * 0.55 + 0.8) * 1000 : 0);
    let revealedAll = paraEls.length <= 1;
    letterSec.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement | null)?.closest('button')) return;
      if (!revealedAll && performance.now() < allShownAt) {
        revealedAll = true;
        paraEls.forEach((p) => { p.style.animation = 'none'; p.style.opacity = '1'; p.style.transform = 'none'; });
      }
    });
  };
  if (import.meta.env.MODE === 'gift') {
    const el = ui.panel('ending', `<div class="end">
      <section class="end-letter" data-testid="end-letter"><div class="letter paper">
        <div class="stamp" aria-hidden="true">♡</div>${headerHtml}<div class="letter-body">${paras}</div>${sysNote}
        <div class="row wrap letter-actions">
          <button class="btn primary" data-testid="end-restart">再走一遍</button>
          <button class="btn" data-testid="end-album">看看相册</button>
          <button class="btn" data-testid="end-title">回到开头</button>
        </div>
      </div></section></div>`);
    el.dataset.phase = 'letter';
    ui.audio.music('ending');
    bindLetterFastForward(el.querySelector('.end-letter') as HTMLElement);
    el.querySelector('[data-testid=end-restart]')!.addEventListener('click', () => guardChoice('restart'));
    el.querySelector('[data-testid=end-album]')!.addEventListener('click', () => guardChoice('album'));
    el.querySelector('[data-testid=end-title]')!.addEventListener('click', () => guardChoice('title'));
    return { close: () => { ui.close(el, 'ending'); ui.audio.music('theme'); } };
  }
  const el = ui.panel('ending', `<div class="end">
      <section class="end-letter" data-testid="end-letter"><div class="letter paper"><div class="stamp" aria-hidden="true">♡</div>${headerHtml}<div class="letter-body">${paras}</div>${sysNote}
        <button class="btn primary" data-testid="end-next">继续 ▸</button></div></section>
      <section class="end-toon" data-testid="end-toon" hidden><div class="toon-stage"></div><div class="toon-cap"></div>
        <div class="toon-nav"><span class="toon-dots"></span><button class="btn" data-testid="toon-skip">跳过动画</button><button class="btn primary" data-testid="toon-next">下一幕 ▸</button></div></section>
      <section class="end-final" data-testid="end-final" hidden><div class="confetti"></div><div class="final paper">
        <h2 data-testid="end-finale">${esc(fmt(s, s.ending.finale))}</h2><div class="recap"></div><p class="muted">${esc(fmt(s, s.credits ?? ''))}</p>
        <div class="row wrap"><button class="btn primary" data-testid="end-restart">再走一遍</button><button class="btn" data-testid="end-album">看看相册</button><button class="btn" data-testid="end-title">回到开头</button></div></div></section>
      <div class="pixelate" hidden></div></div>`);
  ui.audio.music('ending');
  const letter = el.querySelector('.end-letter') as HTMLElement;
  const toon = el.querySelector('.end-toon') as HTMLElement;
  const fin = el.querySelector('.end-final') as HTMLElement;
  bindLetterFastForward(letter);
  let phase = 'letter', sceneIdx = -1, timer = 0, pxTimer1 = 0, pxTimer2 = 0;
  el.dataset.phase = phase;

  const pixelTransition = (then: () => void) => {
    const px = el.querySelector('.pixelate') as HTMLElement;
    px.hidden = false; px.innerHTML = '';
    const portrait = window.innerHeight > window.innerWidth;
    const cols = portrait ? 10 : 16, rows = portrait ? 18 : 10;
    for (let i = 0; i < cols * rows; i++) {
      const b = document.createElement('i');
      b.style.animationDelay = `${(Math.random() * 0.5).toFixed(2)}s`;
      px.appendChild(b);
    }
    px.style.setProperty('--cols', String(cols));
    px.style.setProperty('--rows', String(rows));
    clearTimeout(pxTimer1); clearTimeout(pxTimer2);
    pxTimer1 = window.setTimeout(then, 650);
    pxTimer2 = window.setTimeout(() => { px.hidden = true; }, 1500);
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
      const hasToonAssets = Boolean(w.ending && s.ending.scenes?.length && s.ending.scenes.every((sc) => w.ending[sc.bg] && sc.layers.every((k) => w.ending[k])));
      if (!hasToonAssets) {
        pixelTransition(() => { letter.hidden = true; showFinal(); });
        return;
      }
      phase = 'toon'; el.dataset.phase = phase;
      pixelTransition(() => { letter.hidden = true; toon.hidden = false; sceneIdx = 0; showScene(0); });
    } else if (phase === 'toon') {
      sceneIdx++;
      if (sceneIdx < s.ending.scenes.length) showScene(sceneIdx);
      else { clearTimeout(timer); showFinal(); }
    }
  }
  el.querySelector('[data-testid=end-next]')!.addEventListener('click', () => { if (performance.now() - openedAt < 450) return; next(); });
  el.querySelector('[data-testid=toon-next]')!.addEventListener('click', next);
  el.querySelector('[data-testid=toon-skip]')!.addEventListener('click', () => {
    if (phase === 'toon') {
      clearTimeout(timer); clearTimeout(pxTimer1); clearTimeout(pxTimer2);
      const px = el.querySelector('.pixelate') as HTMLElement | null;
      if (px) px.hidden = true;
      showFinal();
    }
  });
  el.querySelector('[data-testid=end-album]')!.addEventListener('click', () => guardChoice('album'));
  el.querySelector('[data-testid=end-title]')!.addEventListener('click', () => guardChoice('title'));
  el.querySelector('[data-testid=end-restart]')!.addEventListener('click', () => guardChoice('restart'));
  (el as any).__advance = () => { if (performance.now() - openedAt < 450) return; if (phase !== 'final') next(); };
  return { close: () => { clearTimeout(timer); clearTimeout(pxTimer1); clearTimeout(pxTimer2); ui.close(el, 'ending'); ui.audio.music('theme'); } };
}
