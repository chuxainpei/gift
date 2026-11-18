import type { PuzzleDef, WheelDef } from '../core/types';
import type { UI } from './ui';
import { esc, fmt } from '../core/text';

export interface PuzzleResult { solved: boolean; moves: number }

function shuffled(n: number): number[] {
  // random permutation with no piece in place (derangement) so the board never starts solved
  for (;;) {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (a.every((v, i) => v !== i)) return a;
  }
}

/** 3x2 picture-swap puzzle: tap two pieces to swap them. No failure state; reset any time. */
export function openPuzzle(ui: UI, def: PuzzleDef): Promise<PuzzleResult> {
  return new Promise((resolve) => {
    const n = def.cols * def.rows;
    const img = ui.world.album[def.image];
    let board = shuffled(n);
    let sel = -1, moves = 0, solved = false;
    const el = ui.panel('puzzle', `<div class="sheet paper puzzle">
      <div class="sheet-head"><h2>${esc(def.title)}</h2><button class="btn x" data-testid="puzzle-close" aria-label="关闭">×</button></div>
      <p class="muted">${esc(fmt(ui.story, def.help))}</p>
      <div class="pz-wrap"><div class="pz" data-testid="puzzle-board" style="--c:${def.cols};--r:${def.rows}"></div></div>
      <img class="pz-ghost pix" src="${img.file}" alt="" hidden />
      <div class="pz-status" data-testid="puzzle-status">步数 0</div>
      <div class="row"><button class="btn" data-testid="puzzle-hint">看看原图</button><button class="btn" data-testid="puzzle-reset">重置</button><button class="btn primary" data-testid="puzzle-done" hidden>收下这张照片 ▸</button></div></div>`);
    const boardEl = el.querySelector('.pz') as HTMLElement;
    const status = el.querySelector('[data-testid=puzzle-status]') as HTMLElement;
    const render = () => {
      boardEl.innerHTML = board.map((piece, pos) => {
        const cx = piece % def.cols, cy = Math.floor(piece / def.cols);
        const bx = def.cols > 1 ? (cx / (def.cols - 1)) * 100 : 0, by = def.rows > 1 ? (cy / (def.rows - 1)) * 100 : 0;
        return `<button class="pz-piece ${img.pixel ? 'pix' : ''} ${pos === sel ? 'sel' : ''} ${piece === pos ? 'ok' : ''}" data-testid="piece-${pos}" data-pos="${pos}" data-piece="${piece}"
          style="background-image:url('${img.file}');background-size:${def.cols * 100}% ${def.rows * 100}%;background-position:${bx}% ${by}%"><span class="pz-n">${piece + 1}</span></button>`;
      }).join('');
      boardEl.querySelectorAll('.pz-piece').forEach((b) => b.addEventListener('click', () => tap(Number((b as HTMLElement).dataset.pos))));
      const right = board.filter((p, i) => p === i).length;
      status.textContent = solved ? `${fmt(ui.story, (def as PuzzleDef).success)}（${moves} 步）` : `步数 ${moves} · 已归位 ${right}/${n}`;
      el.dataset.solved = String(solved);
    };
    const tap = (pos: number) => {
      if (solved) return;
      if (sel < 0) { sel = pos; ui.audio.sfx('blip'); render(); return; }
      if (sel === pos) { sel = -1; render(); return; }
      [board[sel], board[pos]] = [board[pos], board[sel]];
      sel = -1; moves++; ui.audio.sfx('swap');
      if (board.every((p, i) => p === i)) {
        solved = true; ui.audio.sfx('success');
        el.classList.add('win'); el.classList.remove('hint');
        (el.querySelector('.pz-ghost') as HTMLElement).hidden = true;
        (el.querySelector('[data-testid=puzzle-done]') as HTMLElement).hidden = false;
        (el.querySelector('[data-testid=puzzle-reset]') as HTMLElement).hidden = true;
        (el.querySelector('[data-testid=puzzle-hint]') as HTMLElement).hidden = true;
      }
      render();
    };
    const hintBtn = el.querySelector('[data-testid=puzzle-hint]') as HTMLButtonElement;
    el.querySelector('[data-testid=puzzle-reset]')!.addEventListener('click', () => { board = shuffled(n); sel = -1; moves = 0; render(); ui.audio.sfx('select'); });
    hintBtn.addEventListener('click', () => {
      const on = el.classList.toggle('hint');
      (el.querySelector('.pz-ghost') as HTMLElement).hidden = !on;
      hintBtn.textContent = on ? '收起原图' : '看看原图';
      ui.audio.sfx('select');
    });
    const finish = () => { ui.close(el, 'puzzle'); resolve({ solved, moves }); };
    el.querySelector('[data-testid=puzzle-done]')!.addEventListener('click', finish);
    el.querySelector('[data-testid=puzzle-close]')!.addEventListener('click', finish);
    (el as any).__close = finish;
    render();
  });
}

export interface WheelResult { results: string[] }

const SEG_COLORS = ['#f6d2da', '#f3e4b8', '#d6e6cc', '#dcd0ec', '#f8dccc', '#cfe2ee'];
const SEG_ICONS = ['♡', '☀', '☂', '♨', '♪', '★'];

/** Fortune wheel: the prize shown is computed from where the animated wheel actually stops. */
export function openWheel(ui: UI, def: WheelDef, already: string[]): Promise<WheelResult> {
  return new Promise((resolve) => {
    const N = def.prizes.length, seg = 360 / N;
    let angle = 0, spinning = false, left = def.spins;
    const results: string[] = [];
    const legend = def.prizes.map((p, i) => `<li><span class="sw" style="background:${SEG_COLORS[i % 6]}">${SEG_ICONS[i % 6]}</span>${esc(fmt(ui.story, p))}</li>`).join('');
    const el = ui.panel('wheel', `<div class="sheet paper wheel">
      <div class="sheet-head"><h2>${esc(def.title)}</h2><button class="btn x" data-testid="wheel-close" aria-label="关闭">×</button></div>
      <p class="muted">${esc(fmt(ui.story, def.help))}</p>
      <div class="wh-body"><div class="wh-stage"><div class="wh-pointer"></div><canvas width="280" height="280" data-testid="wheel-canvas"></canvas></div><ol class="wh-legend">${legend}</ol></div>
      <div class="wh-result" data-testid="wheel-result">${already.length ? `上次的祝福：${esc(already[already.length - 1])}` : '点下方按钮转一次看看'}</div>
      <div class="row"><button class="btn primary" data-testid="wheel-spin">转一次（剩 ${left} 次）</button><button class="btn" data-testid="wheel-done" ${already.length ? '' : 'disabled'}>收下祝福 ▸</button></div></div>`);
    const cv = el.querySelector('canvas') as HTMLCanvasElement;
    const ctx = cv.getContext('2d')!;
    const font = getComputedStyle(document.body).fontFamily;
    const draw = () => {
      const R = 132, c = 140;
      ctx.clearRect(0, 0, 280, 280);
      ctx.save(); ctx.translate(c, c); ctx.rotate((angle * Math.PI) / 180);
      ctx.fillStyle = '#c99a62'; ctx.beginPath(); ctx.arc(0, 0, R + 6, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < N; i++) {
        const a0 = ((i * seg - 90) * Math.PI) / 180, a1 = (((i + 1) * seg - 90) * Math.PI) / 180;
        ctx.fillStyle = SEG_COLORS[i % 6]; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#fffaf0'; ctx.lineWidth = 3; ctx.stroke();
        ctx.save(); ctx.rotate(((i + 0.5) * seg * Math.PI) / 180);
        ctx.fillStyle = '#7a5a54'; ctx.textAlign = 'center'; ctx.font = `28px ${font}`; ctx.fillText(SEG_ICONS[i % 6], 0, -R * 0.62);
        ctx.font = `20px ${font}`; ctx.fillText(String(i + 1), 0, -R * 0.36);
        ctx.restore();
      }
      ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e58c9a'; ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
    /** segment under the top pointer for the current angle */
    const pick = () => { const a = ((360 - (angle % 360)) % 360 + 360) % 360; return Math.floor(a / seg) % N; };
    const spinBtn = el.querySelector('[data-testid=wheel-spin]') as HTMLButtonElement;
    const doneBtn = el.querySelector('[data-testid=wheel-done]') as HTMLButtonElement;
    const closeBtn = el.querySelector('[data-testid=wheel-close]') as HTMLButtonElement;
    const resEl = el.querySelector('[data-testid=wheel-result]') as HTMLElement;
    spinBtn.addEventListener('click', () => {
      if (spinning || left <= 0) return;
      spinning = true; left--; spinBtn.disabled = true; doneBtn.disabled = true; closeBtn.disabled = true;
      el.dataset.spinning = 'true'; resEl.textContent = '指针正在转动…';
      const start = angle, total = 360 * 5 + Math.random() * 360, dur = 3200, t0 = performance.now();
      let lastSeg = pick();
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
        angle = start + total * e; draw();
        const s = pick(); if (s !== lastSeg) { lastSeg = s; ui.audio.sfx('tick'); }
        if (t < 1) { requestAnimationFrame(tick); return; }
        spinning = false; el.dataset.spinning = 'false';
        const prize = fmt(ui.story, def.prizes[pick()]);
        results.push(prize); el.dataset.result = prize; el.dataset.index = String(pick());
        resEl.innerHTML = `<b>第 ${pick() + 1} 格 · ${esc(prize)}</b>`;
        ui.audio.sfx('success');
        spinBtn.textContent = left > 0 ? `再转一次（剩 ${left} 次）` : `已经转完 ${def.spins} 次`;
        spinBtn.disabled = left <= 0; doneBtn.disabled = false; closeBtn.disabled = false;
      };
      requestAnimationFrame(tick);
    });
    const finish = () => { if (spinning) return; ui.close(el, 'wheel'); resolve({ results }); };
    doneBtn.addEventListener('click', finish);
    closeBtn.addEventListener('click', finish);
    (el as any).__close = finish;
    draw();
  });
}
