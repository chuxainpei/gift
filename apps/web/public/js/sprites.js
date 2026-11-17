// 像素精灵：与 BENIBIX «Pixel» 相同的实现手法——用 <rect> 逐格绘制，
// 由 CSS 变量 --px 控制像素大小，shape-rendering: crispEdges 保证边缘不糊。
// 所有函数返回可直接插入 innerHTML 的 SVG 字符串。
//
// 调色板映射（CSS 类，定义见 css/pixel-extra.css）：
//   .pk = 描边（--px-line）  .pg = 亮黄（--px-g）     .pb = 砖红（--px-b）
//   .pd = 黄的暗部（--px-dg） .pa = 强调（--px-a）     .pn = 草绿（--px-grass）
//   .pw = 高光/云（--px-on-p）
//
// 约定：所有图形都以 .pk 包一圈硬边，内部用纯色块；不用圆角、不用渐变、不用滤镜。

const PALETTE = { k: 'pk', g: 'pg', b: 'pb', d: 'pd', a: 'pa', n: 'pn', w: 'pw', '.': null };

/**
 * 把字符网格转成 SVG。
 * 同一行连续同色格会合并成一个 <rect>，减少节点数（不影响像素对齐）。
 * @param {string[]} grid 每行等长，字符取自 PALETTE，'.' 为透明
 * @param {{cls?: string, px?: number, title?: string}} [opt]
 * @returns {string} 可直接插入 innerHTML 的 <svg>
 */
export function grid(grid, { cls = '', px = 6, title = '' } = {}) {
  if (!Array.isArray(grid) || !grid.length || !grid[0]) return '';

  const h = grid.length;
  const w = Math.max(...grid.map((r) => r.length));
  const size = typeof px === 'number' ? `${px}px` : String(px);
  const rects = [];

  for (let y = 0; y < h; y++) {
    const row = grid[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      const fill = PALETTE[ch];
      if (!fill) { x++; continue; }
      let run = 1;
      while (x + run < row.length && row[x + run] === ch) run++;
      rects.push(`<rect x="${x}" y="${y}" width="${run}" height="1" class="${fill}"/>`);
      x += run;
    }
  }

  const label = title ? `<title>${title}</title>` : '';
  const pxNum = typeof px === 'number' ? px : parseFloat(px) || 6;
  // width/height 只是 CSS 失效时的兜底；正常由 .px-sprite 用 --sw/--sh/--px 计算
  return `<svg class="px-sprite ${cls}" viewBox="0 0 ${w} ${h}" width="${w * pxNum}" height="${h * pxNum}"`
    + ` style="--sw:${w};--sh:${h};--px:${size}" shape-rendering="crispEdges"`
    + ` aria-hidden="true" focusable="false">${label}${rects.join('')}</svg>`;
}

// ---------------------------------------------------------------- 图形

/** 金币：左下亮、右下暗，纯方块 */
export const COIN = [
  '.kkkkkk.',
  'kggggggk',
  'kgwggggk',
  'kgwggggk',
  'kggggdgk',
  'kggggdgk',
  'kggggggk',
  '.kkkkkk.',
];

/** 云：BENIBIX 那种一层层堆上去的方块云，四级台阶 + 平底 */
export const CLOUD = [
  '.....kkkkkk.....',
  '...kkwwwwwwkk...',
  '..kwwwwwwwwwwk..',
  '.kwwwwwwwwwwwwk.',
  'kwwwwwwwwwwwwwwk',
  'kkkkkkkkkkkkkkkk',
];

/** 心：三颗连排在评价区 */
export const HEART = [
  '.kk.kk.',
  'kawkaak',
  'kaaaaak',
  '.kaaak.',
  '..kak..',
  '...k...',
];

/* 特性图标：面板底是深色 --px-panel，所以图标主体用白（--px-on-p），
   细节用深色（--px-line）挖出来——比"深色描边 + 彩色块"在深底上可读得多。
   8×8 画不出可辨认的轮廓，统一改成 12×12（默认 4px 一格 = 48px）。 */

/** 特性图标 · 人物（头 + 肩，双眼挖空） */
export const ICON_USER = [
  '....kkkk....',
  '...kwwwwk...',
  '..kwwwwwwk..',
  '..kwwwwwwk..',
  '..kwwwwwwk..',
  '...kwwwwk...',
  '..kkkkkkkk..',
  '.kwwwwwwwwk.',
  'kwwwwwwwwwwk',
  'kwwwwwwwwwwk',
  'kwwwwwwwwwwk',
  '.kkkkkkkkkk.',
];

/** 特性图标 · 信封（对角线封口 + 左右折角） */
export const ICON_LETTER = [
  '............',
  '.kkkkkkkkkk.',
  '.kggggggggk.',
  '.kgkkkkkkgk.',
  '.kggkkkkggk.',
  '.kgggkkgggk.',
  '.kggggggggk.',
  '.kggggggggk.',
  '.kggggggggk.',
  '.kkkkkkkkkk.',
  '............',
  '............',
];

/** 特性图标 · 相册（深色画心 + 强调色照片 + 白色高光） */
export const ICON_ALBUM = [
  '.kkkkkkkkkk.',
  '.kwwwwwwwwk.',
  '.kwkkkkkkwk.',
  '.kwkaakkkwk.',
  '.kwkaakkkwk.',
  '.kwkkkkkkwk.',
  '.kwkkwwkkwk.',
  '.kwkkkkkkwk.',
  '.kwwwwwwwwk.',
  '.kkkkkkkkkk.',
  '............',
  '............',
];

/** 特性图标 · 小径（三块踏步自左下走向右上） */
export const ICON_ROUTE = [
  '............',
  '.........kkk',
  '.........kbk',
  '.........kkk',
  '............',
  '......kkk...',
  '......kbk...',
  '......kkk...',
  '............',
  '...kkk......',
  '...kbk......',
  '...kkk......',
];

// ---------------------------------------------------------------- 导出

/** 顶栏 / 页脚的小金币（默认 3px 一格） */
export const logoCoin = (px = 3) => grid(COIN, { cls: 'px-logo-coin', px });

/** 场景里漂浮的金币（默认 5px 一格） */
export const coin = (px = 5) => grid(COIN, { cls: 'px-coin-s', px });

/** 云（默认 7px 一格） */
export const cloud = (px = 7) => grid(CLOUD, { cls: 'px-cloud-s', px });

/** 心形（评价区，默认 4px 一格） */
export const heart = (px = 4) => grid(HEART, { cls: 'px-heart', px });

/** 特性图标：user | letter | album | route（12×12，默认 4px 一格 = 48px） */
export function featIcon(kind, px = 4) {
  const shapes = { user: ICON_USER, letter: ICON_LETTER, album: ICON_ALBUM, route: ICON_ROUTE };
  return grid(shapes[kind] || ICON_LETTER, { cls: `px-feat-s px-feat-${kind}`, px });
}
