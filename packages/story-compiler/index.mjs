// Deterministic Draft → engine Story compiler (gift-contract/1.0.0 → story schemaVersion 2).
// Input: an immutable DraftSnapshot (business data) + catalog + template version + resolved assets.
// Output: { story, diagnostics, contentHash }. No timestamps or random values enter the story, so the same
// snapshot + catalog + template always produces byte-identical story JSON (shared/03 §3).
// Rules only — no text model. User text is kept verbatim; braces are escaped with the engine's {lb}/{rb} tokens.
import crypto from 'node:crypto';

export const COMPILER_VERSION = 'story-compiler/1.0.0';

/** escape user text so that only compiler-generated {characterId} tokens are ever substituted */
export const escUser = (t) => String(t ?? '').replace(/[{}]/g, (c) => (c === '{' ? '{lb}' : '{rb}'));
const cps = (s) => [...String(s ?? '')];

/** paginate long user text for the dialogue box at sentence boundaries; never rewrites characters */
export function paginate(text, max = 64) {
  const chars = cps(String(text ?? '').trim());
  const pages = []; let cur = [];
  const breakAt = new Set(['。', '！', '？', '!', '?', '；', ';', '…', '\n']);
  for (let i = 0; i < chars.length; i++) {
    cur.push(chars[i]);
    const atBreak = breakAt.has(chars[i]) && !breakAt.has(chars[i + 1] ?? '') && !['”', '」', '』', '）', ')'].includes(chars[i + 1] ?? '');
    if ((atBreak && cur.length >= max * 0.45) || cur.length >= max) { pages.push(cur.join('').trim()); cur = []; }
  }
  if (cur.join('').trim()) pages.push(cur.join('').trim());
  return pages.filter(Boolean);
}

const ENDING_FRAMES = {
  'q28.thanks': '谢谢你，让这些小事都变得值得记住。',
  'q28.like_you_now': '我喜欢现在的你。',
  'q28.future': '往后的日子，我们慢慢走。',
  'q28.im_here': '辛苦了，我在。',
  'q28.happy_today': '祝你今天开心。',
};
const DEFAULT_ENDING_FRAME = '你说的这件小事，我一直记着。';
const FINALES = {
  'q01.birthday': '生日快乐，{recipient}。',
  'q01.anniversary': '纪念日快乐，{recipient}。',
  'q01.confession': '{recipient}，这些我都想告诉你。',
  'q01.graduation_reunion': '{recipient}，谢谢你出现在这些日子里。',
};
const ALBUM_THEME_BY_CATEGORY = { library: 'library', campus: 'bench', park: 'bench', home: 'breakfast', street: 'bridge', cafe: 'breakfast', online: 'bench', other: 'bench' };

const answerOf = (snap, qid) => (snap.answers ?? []).find((a) => a.questionId === qid && a.state === 'answered');
const answerValue = (snap, qid) => { const a = answerOf(snap, qid); if (!a) return null; return Array.isArray(a.value) ? a.value : a.value?.optionId ?? (typeof a.value === 'string' ? a.value : null); };

export function endingFrameFor(snap) { return ENDING_FRAMES[answerValue(snap, 'Q28')] ?? DEFAULT_ENDING_FRAME; }

/** Business-level readiness check (POST /drafts/:id/validate). Returns missing fields / conflicts; never edits text. */
export function checkDraft(draft, { catalog, target = 'trial', isGeneric }) {
  const missing = [], conflicts = [], warnings = [];
  const n = draft.names ?? {};
  if (!n.recipient?.trim()) missing.push({ field: 'names.recipient', message: '写下对方的称呼' });
  if (!n.sender?.trim()) missing.push({ field: 'names.sender', message: '写下你的称呼' });
  const confirmed = (draft.memories ?? []).filter((m) => m.confirmed && m.originalText?.trim());
  const concrete = confirmed.filter((m) => !isGeneric(m.originalText, [n.recipient, n.sender]));
  if (!confirmed.length) missing.push({ field: 'memories', message: '再写一句你记得的小事，就能放进这张地图。' });
  else if (!concrete.length) missing.push({ field: 'memories', message: '这句话更像一句祝福。再写一个只有你们知道的具体细节（地点、东西或一件小事），就能放进这张地图。', code: 'GENERIC_ONLY' });
  const unconfirmed = (draft.memories ?? []).filter((m) => !m.confirmed && m.originalText?.trim());
  if (unconfirmed.length) warnings.push({ field: 'memories', message: `${unconfirmed.length} 张记忆卡还没确认，不会放进作品。` });
  const route = catalog.routes.find((r) => r.routeId === draft.route?.routeId);
  if (!route) missing.push({ field: 'route.routeId', message: '选择一条路线' });
  else if (route.status !== 'available' || !route.plans.includes(draft.plan)) missing.push({ field: 'route.routeId', message: `「${route.title}」还在准备中，暂不能生成` });
  else if (!draft.route.confirmed) missing.push({ field: 'route.confirmed', message: '确认布景路线' });
  const chars = draft.characters ?? [];
  for (const role of ['recipient', 'sender']) {
    const c = chars.find((x) => x.role === role);
    if (!c) missing.push({ field: `characters.${role}`, message: role === 'recipient' ? '为对方选一个模板人物' : '为你自己选一个模板人物' });
    else if (c.mode !== 'template') missing.push({ field: `characters.${role}.mode`, message: '照片人物能力尚未开放，请选择模板人物' });
    else if (!catalog.characterTemplates.some((t) => t.id === c.templateId)) missing.push({ field: `characters.${role}.templateId`, message: '模板人物不存在' });
  }
  // conflicts between sources: different nicknames recorded for the same role
  for (const c of draft.conflicts ?? []) if (!c.resolved) conflicts.push(c);
  if (target === 'quote') missing.push({ field: 'plan', message: '完整礼物与支付尚未开放' });
  return { ok: !missing.length && !conflicts.length, missingFields: missing, conflicts, warnings, routeSuggestions: suggestRoutes(draft, catalog) };
}

/** Rule-based route recommendation (+4 / +2 / +1 per report), filtered by availability first, stable tie order. */
export function suggestRoutes(draft, catalog) {
  const cats = (draft.memories ?? []).filter((m) => m.confirmed).map((m) => m.sceneCategory);
  const q03 = answerValue(draft, 'Q03'); const q17 = answerValue(draft, 'Q17') ?? [];
  return catalog.routes
    .map((r, order) => {
      let score = 0; const reasons = [];
      if (r.plans.includes(draft.plan)) { score += 4; reasons.push('PLAN_MATCH'); }
      if (cats.some((c) => r.fitsCategories.includes(c))) { score += 2; reasons.push('MEMORY_CATEGORY_FIT'); }
      if ((r.routeId === 'campus' && q03 === 'q03.same_school') || (r.routeId === 'daily' && ['q03.live_together', 'q03.same_city'].includes(q03)) || (r.routeId === 'daily' && [].concat(q17).includes('q17.eat_walk'))) { score += 1; reasons.push('CONTEXT_FIT'); }
      if (r.routeId === 'free_short' && draft.plan === 'free') reasons.unshift('FREE_FIXED_ROUTE');
      return { routeId: r.routeId, available: r.status === 'available' && r.plans.includes(draft.plan), score, reasonCodes: reasons, order };
    })
    .sort((a, b) => Number(b.available) - Number(a.available) || b.score - a.score || a.order - b.order)
    .map(({ order, ...x }) => x);
}

// ---------------------------------------------------------------- scene variants
// The memory's own place decides which scene the recipient walks into, which object they touch and what the
// first action is. Rules only (no text model): keywords + the scene category the author already confirmed.
const TRACK_WORDS = ['操场', '跑道', '田径', '一圈', '跑圈', '球场'];
const LIBRARY_WORDS = ['图书馆', '自习室', '阅览室', '书架', '闭馆'];

/** 'library' | 'track' | 'park' — deterministic for one confirmed memory. */
export function memoryVariant(memory) {
  const hay = [memory?.placeLabel, memory?.title, memory?.originalText].filter(Boolean).join(' ');
  if (TRACK_WORDS.some((k) => hay.includes(k))) return 'track';
  if (memory?.sceneCategory === 'library' || LIBRARY_WORDS.some((k) => hay.includes(k))) return 'library';
  return 'park';
}

export const VARIANT_LABELS = { library: '图书馆 · 靠窗的长桌', track: '操场 · 最后一小段', park: '公园长椅 · 那件纪念物' };

/**
 * Compile a free_short snapshot.
 * @param snap  DraftSnapshot data (names, characters, memories, letters, answers, route)
 * @param opts  { catalog, storyId, albumPhoto: { src, caption } | null }
 */
export function compileStory(snap, { catalog, storyId, albumPhoto = null }) {
  const diagnostics = { compiler: COMPILER_VERSION, catalogVersion: catalog.catalogVersion, templateVersion: catalog.templateVersion, mapping: [], systemText: [] };
  if (snap.route?.routeId !== 'free_short') throw Object.assign(new Error(`route ${snap.route?.routeId} is not compilable in this template version`), { code: 'ROUTE_UNAVAILABLE' });
  const tpl = (id) => catalog.characterTemplates.find((t) => t.id === id)?.look;
  const rc = snap.characters.find((c) => c.role === 'recipient'); const sc = snap.characters.find((c) => c.role === 'sender');
  const memory = [...snap.memories].filter((m) => m.confirmed).sort((a, b) => a.order - b.order)[0];
  if (!memory) throw Object.assign(new Error('no confirmed memory'), { code: 'NEEDS_INPUT', fields: ['memories'] });
  const sys = (where, text) => { diagnostics.systemText.push({ where, text }); return text; };
  const user = (where, field, text) => { diagnostics.mapping.push({ where, field }); return escUser(text); };

  const characters = [
    { id: 'recipient', name: escUser(snap.names.recipient.trim()), role: 'player', look: tpl(rc.templateId) },
    { id: 'sender', name: escUser(snap.names.sender.trim()), role: 'companion', look: tpl(sc.templateId) },
  ];
  diagnostics.mapping.push({ where: 'characters[recipient].name', field: 'names.recipient' }, { where: 'characters[sender].name', field: 'names.sender' });
  const objectLabel = memory.objectLabel?.trim() || '';
  // 用户只填物件名（「耳机」「钥匙」），量词得由编译器补：直接把名字塞进句子会读成「长椅边放着耳机」。
  // 表里没有的物件不加量词（「耳机还在那儿」本身是通的），绝不硬凑一个可能搭配错的量词。
  const OBJ_CLS = {
    耳机: '一副', 钥匙: '一串', 信: '一封', 书: '一本', 照片: '一张', 号码布: '一张', 借书卡: '一张',
    票: '一张', 围巾: '一条', 手链: '一条', 项链: '一条', 帽子: '一顶', 外套: '一件', 杯子: '一个',
    伞: '一把', 花: '一束', 蛋糕: '一块', 饼干: '一块', 糖: '一颗', 笔: '一支', 本子: '一个',
  };
  const objCls = objectLabel ? (OBJ_CLS[objectLabel] ?? '') : '';
  const hasShortObj = Boolean(objectLabel && cps(objectLabel).length <= 4 && !/[{}]/.test(objectLabel));
  const shortLabel = hasShortObj ? objectLabel : '查看';
  const memTitle = memory.title?.trim() || '那天的回忆';
  const variant = memoryVariant(memory);
  diagnostics.variant = variant;

  const openingPages = snap.letters?.opening?.trim() ? paginate(snap.letters.opening.trim()) : [];
  const memoryPages = paginate(memory.originalText);
  const rawTime = memory.timeText?.trim() || '';
  const timeLine = rawTime
    ? [{ speaker: 'recipient', text: `${sys('steps[time].prefix', '便条角落写着：')}${user('steps[time].text', 'memories[0].timeText', rawTime)}${/[。！？!?…~～.]$/.test(rawTime) ? '' : sys('steps[time].suffix', '。')}` }]
    : [];
  const periodText = (fallback) => (memory.timeText?.trim() ? user('chapters.period', 'memories[0].timeText', cps(memory.timeText.trim()).slice(0, 12).join('')) : fallback);
  // 第二张章节卡仍标时间：同一段回忆的两幕发生在同一天，不把「地点」塞进时间字段（那样会和 c1 标题重复）
  const sameDayPeriod = () => (memory.timeText?.trim() ? '同一天' : '那天');
  // the author's original words, kept verbatim, spoken where the memory lives
  const memoryLines = (wherePrefix, speaker) => memoryPages.map((p, i) => ({ speaker, text: user(`${wherePrefix}[${i}]`, 'memories[0].originalText', p) }));
  const openingLines = (wherePrefix, speaker) => openingPages.map((p, i) => ({ speaker, text: user(`${wherePrefix}[${i}]`, 'letters.opening', p) }));

  // ---- variant: library — the open book and small keepsake by the window table
  function libraryRoute() {
    const S = 's02_library';
    const isCookie = /饼干|曲奇/.test(`${memory.originalText || ''} ${objectLabel}`);
    const keepId = isCookie ? 'last_cookie' : 'table_keepsake';
    const keepSprite = isCookie ? 'last_cookie' : (objectLabel ? 'gift_a' : 'letter_envelope');
    const keepLabel = '收好';
    const s02Title = isCookie
      ? '看看书边的那块饼干'
      : objectLabel
        ? `看看书边的${escUser(cps(objectLabel).slice(0, 10).join(''))}`
        : '收好书页边的那张小卡';
    const c2Goal = isCookie
      ? sys('chapters[c2].goal', '带走书边那块饼干，再读一遍结尾信。')
      : objectLabel
        ? sys('chapters[c2].goal', `看看书边的${escUser(cps(objectLabel).slice(0, 10).join(''))}，再读一遍结尾信。`)
        : sys('chapters[c2].goal', '收好书页边的那张小卡，再读一遍结尾信。');
    const lines1 = [
      { speaker: 'recipient', text: sys('steps[s01].lines[0]', '靠窗的长桌上摊着一本书，书页里夹着{sender}留给我的便条。') },
      ...memoryLines('steps[s01].lines.memory', 'sender'),
      ...(openingPages.length ? [{ speaker: 'recipient', text: sys('steps[s01].lines.note', '便条背面还有一段话。') }, ...openingLines('steps[s01].lines.opening', 'sender')] : []),
      ...timeLine,
    ];
    const lines2 = isCookie
      ? [
          { speaker: 'recipient', text: sys('steps[s02].lines[0]', '书边还放着一块饼干，用纸巾包得好好的。') },
          { speaker: 'recipient', text: sys('steps[s02].lines[1]', '我把它放进外套口袋，拉链拉好。') },
        ]
      : objectLabel
        ? [
            { speaker: 'recipient', text: `${sys('steps[s02].lines[0]', '{sender}把')}${user('steps[s02].lines[0].obj', 'memories[0].objectLabel', objectLabel)}${sys('steps[s02].lines[0].end', '留在了桌角，像那天一样。')}` },
            { speaker: 'recipient', text: sys('steps[s02].lines[1]', '我把它收进包里，拉链拉好。') },
          ]
        : [
            { speaker: 'recipient', text: sys('steps[s02].lines[0]', '{sender}把这件小东西留在了桌角，像那天一样。') },
            { speaker: 'recipient', text: sys('steps[s02].lines[1]', '我把它夹回书页里，位置和刚才一样。') },
          ];
    return {
      start: { scene: S, spawn: 'from_classroom' },
      chapters: [
        { id: 'c1', period: periodText('闭馆前'), title: '图书馆靠窗的长桌', goal: sys('chapters[c1].goal', '书页里夹着留给你的便条，走过去看看那本摊开的书。') },
        { id: 'c2', period: sameDayPeriod(), title: user('chapters[c2].title', 'memories[0].title', memTitle), goal: c2Goal },
      ],
      scenes: [{
        id: S, name: '图书馆 · 靠窗的长桌', layout: 'library', music: 'theme', exits: [],
        interactables: [
          { id: 'open_book', kind: 'object', anchor: 'reading_table', sprite: 'open_book', label: '翻开', idle: [{ speaker: 'recipient', text: '书还摊开在那一页。' }] },
          { id: keepId, kind: 'object', anchor: 'cookie_spot', sprite: keepSprite, label: keepLabel, idle: [{ speaker: 'recipient', text: isCookie ? '饼干已经好好收起来了。' : '桌角的小东西已经好好收起来了。' }] },
          { id: 'library_letter', kind: 'object', anchor: 'library_letter', sprite: 'note', label: '读信', before: [{ speaker: 'recipient', text: '先把桌上的东西收好，再读这封信吧。' }], idle: [{ speaker: 'recipient', text: '都已经好好收起来了。' }], action: 'ending' },
        ],
      }],
      steps: [
        { id: 's01', chapter: 'c1', scene: S, title: '看看桌上摊开的书', hint: '顺着过道往前走，靠窗那张长桌边摊开着一本书。', trigger: { type: 'interact', target: 'open_book' }, lines: lines1, reward: ['note'] },
        { id: 's02', chapter: 'c2', scene: S, title: s02Title, hint: '就在摊开的书旁边，走过去看看。', trigger: { type: 'interact', target: keepId }, requires: ['s01'], lines: lines2, reward: ['memory_01'] },
        { id: 's03', chapter: 'c2', scene: S, title: '读结尾信', hint: '长桌另一头还压着一封信，走过去看看。', trigger: { type: 'interact', target: 'library_letter' }, requires: ['s02'], lines: [{ speaker: 'recipient', text: '信封上写着：给{recipient}。' }] },
      ],
      albumTheme: 'library',
      itemDesc: '{sender}夹在书页里的便条。',
    };
  }

  // ---- variant: track — walking the last stretch of one lap, side by side
  function trackRoute() {
    const S = 's03_track';
    const lines1 = [
      { speaker: 'recipient', text: sys('steps[s01].lines[0]', '{sender}已经在北边的跑道旁等我了。') },
      ...memoryLines('steps[s01].lines.memory', 'sender'),
      ...(openingPages.length ? [{ speaker: 'recipient', text: sys('steps[s01].lines.note', '便条上是这样写的。') }, ...openingLines('steps[s01].lines.opening', 'sender')] : []),
      ...timeLine,
    ];
    const lines2 = [
      { speaker: 'recipient', text: sys('steps[s02].lines[0]', '我们沿着最外道，慢慢走完了最后这一小段。') },
      { speaker: 'recipient', text: sys('steps[s02].lines[1]', '两个人的脚步慢慢对上了，谁也没有说话。') },
    ];
    return {
      start: { scene: S, spawn: 'from_gate' },
      chapters: [
        { id: 'c1', period: periodText('最后一圈'), title: '操场边的跑道', goal: sys('chapters[c1].goal', '跑道边有人在等你，走过去说句话。') },
        { id: 'c2', period: sameDayPeriod(), title: user('chapters[c2].title', 'memories[0].title', memTitle), goal: sys('chapters[c2].goal', '走到东边的终点线，再读一遍结尾信。') },
      ],
      scenes: [{
        id: S, name: '操场 · 最后一圈', layout: 'track', music: 'theme', exits: [],
        interactables: [
          { id: 'sender_track', kind: 'npc', character: 'sender', anchor: 'companion', label: '说话', idle: [{ speaker: 'sender', text: sys('sender_track.idle', '再往前走一小段吧，终点线那边留了一封信。') }] },
          { id: 'finish_line', kind: 'object', anchor: 'finish_line', sprite: 'finish_tape', label: '走完', before: [{ speaker: 'recipient', text: '先过去说句话，再一起走完这段。' }], idle: [{ speaker: 'recipient', text: '终点线就在脚边。' }] },
          { id: 'track_letter', kind: 'object', anchor: 'track_letter', sprite: 'letter_table', label: '读信', before: [{ speaker: 'recipient', text: '信留到最后再拆吧，先一起走完这一小段。' }], idle: [{ speaker: 'recipient', text: '信压在桌角，折得很整齐。' }], action: 'ending' },
        ],
      }],
      steps: [
        { id: 's01', chapter: 'c1', scene: S, title: '走过去，和{sender}说句话', hint: '沿着跑道往北走，{sender}就在跑道边等你。', trigger: { type: 'interact', target: 'sender_track' }, lines: lines1, reward: ['note'] },
        { id: 's02', chapter: 'c2', scene: S, title: '走完最后一小段', hint: '终点线在东边的直道上，那面小旗就是。', trigger: { type: 'interact', target: 'finish_line' }, requires: ['s01'], lines: lines2, reward: ['memory_01'] },
        { id: 's03', chapter: 'c2', scene: S, title: '读结尾信', hint: '信在跑道外侧的长椅旁边。', trigger: { type: 'interact', target: 'track_letter' }, requires: ['s02'], lines: [{ speaker: 'recipient', text: '长椅旁的桌上放着一封信，信封上写着：给{recipient}。' }] },
      ],
      albumTheme: 'track',
      itemDesc: '{sender}在跑道边递过来的便条。',
    };
  }

  // ---- variant: park (default, unchanged flow) — the keepsake beside the bench
  function parkRoute() {
    const S1 = 's01_home', S2 = 's04_park';
    const open1 = snap.letters?.opening?.trim()
      ? [{ speaker: 'recipient', text: sys('steps[s01].lines[0]', '信箱里有一张折好的便条，是{sender}留下的。') },
         ...openingLines('steps[s01].lines.opening', 'sender'),
         { speaker: 'recipient', text: sys('steps[s01].lines[end]', '便条最后写着：去东边的公园看看。') }]
      : [{ speaker: 'recipient', text: sys('steps[s01].lines[0]', '信箱里有一张折好的便条，是{sender}留下的。') },
         { speaker: 'sender', text: objectLabel ? `${sys('steps[s01].lines[1]', `去东边公园的长椅那边看看，${objCls}`)}${user('steps[s01].lines[1]', 'memories[0].objectLabel', objectLabel)}${sys('steps[s01].lines[1].end', '还在那儿。')}` : sys('steps[s01].lines[1]', '去东边公园的长椅那边看看，有一段回忆在那里等你。') }];
    const keepsake = [
      { speaker: 'recipient', text: objectLabel ? `${sys('steps[s03].lines[0]', `长椅边放着${objCls}`)}${user('steps[s03].lines[0]', 'memories[0].objectLabel', objectLabel)}${sys('steps[s03].lines[0].end', '，旁边还压着一张写着字的卡片。')}` : sys('steps[s03].lines[0]', '长椅边放着一个小盒子，里面留着一张写满字的卡片。') },
      ...memoryLines('steps[s03].lines.memory', 'sender'),
      ...timeLine,
    ];
    return {
      start: { scene: S1, spawn: 'start' },
      chapters: [
        { id: 'c1', period: periodText('那天之前'), title: '家门口的信箱', goal: sys('chapters[c1].goal', '打开信箱，读一读{sender}留下的便条。') },
        { id: 'c2', period: sameDayPeriod(), title: user('chapters[c2].title', 'memories[0].title', memTitle), goal: sys('chapters[c2].goal', objectLabel && hasShortObj ? `找到长椅旁的${escUser(objectLabel)}，再读一遍结尾信。` : '找到长椅旁的那件纪念物，再读一遍结尾信。') },
      ],
      scenes: [
        {
          id: S1, name: '家门口的小路', layout: 'town', music: 'theme',
          exits: [{ id: 'home_to_park', zone: 'east_road', to: S2, spawn: 'from_town', label: '公园', requires: 's01', lockedText: '先看看家门口的信箱吧。' }],
          interactables: [
            { id: 'mailbox', kind: 'object', anchor: 'mailbox', sprite: 'mailbox', label: '查看', idle: [{ speaker: 'recipient', text: '便条已经好好收起来了。' }] },
            { id: 'home_bench', kind: 'object', anchor: 'bench', sprite: 'bench', label: '查看', idle: [{ speaker: 'recipient', text: '一张晒得暖暖的长椅。' }] },
            { id: 'road_sign', kind: 'object', anchor: 'bridge_sign', sprite: 'sign_r', label: '查看', idle: [{ speaker: 'recipient', text: '路牌上写着：东 → 公园 · 过桥直走。' }] },
            { id: 'cat', kind: 'object', anchor: 'cat', sprite: 'cat', label: '摸摸', idle: [{ speaker: 'recipient', text: '小猫眯起眼睛，蹭了蹭手心。' }] },
          ],
        },
        {
          id: S2, name: '公园长椅', layout: 'park', music: 'theme',
          exits: [{ id: 'park_to_home', zone: 'west_path', to: S1, spawn: 'from_campus', label: '回家' }],
          interactables: [
            { id: 'keepsake', kind: 'object', anchor: 'keepsake', sprite: 'gift_a', label: '查看', idle: [{ speaker: 'recipient', text: objectLabel ? `${objCls}${escUser(objectLabel)}还在长椅旁边。` : '小盒子还在长椅旁边。' }] },
            { id: 'sender_park', kind: 'npc', character: 'sender', anchor: 'companion', label: '说话', idle: [{ speaker: 'sender', text: sys('sender_park.idle', '你来啦。长椅旁边有一样东西，信放在池塘边的小桌上。') }] },
            { id: 'final_letter', kind: 'object', anchor: 'letter_spot', sprite: 'letter_table', label: '读信', before: [{ speaker: 'sender', text: '信留到最后再拆吧，先去长椅那边看看。' }], idle: [{ speaker: 'recipient', text: '信纸叠得整整齐齐。' }], action: 'ending' },
            { id: 'park_sign', kind: 'object', anchor: 'park_sign', sprite: 'sign_l', label: '查看', idle: [{ speaker: 'recipient', text: '路牌：西 ← 回家的小路。' }] },
          ],
        },
      ],
      steps: [
        { id: 's01', chapter: 'c1', scene: S1, title: '看看家门口的信箱', hint: '信箱就在家门口小路的右边，走过去看看。', trigger: { type: 'interact', target: 'mailbox' }, lines: open1, reward: ['note'] },
        { id: 's02', chapter: 'c1', scene: S1, title: '沿着东边的小路去公园', hint: '顺着中间的大路一直向东，过桥就是公园。', trigger: { type: 'enter', target: S2 } },
        { id: 's03', chapter: 'c2', scene: S2, title: objectLabel ? `看看长椅旁的${escUser(cps(objectLabel).slice(0, 10).join(''))}` : '看看长椅旁的小盒子', hint: '长椅就在小路左边，走过去看看。', trigger: { type: 'interact', target: 'keepsake' }, lines: keepsake, reward: ['memory_01'] },
        { id: 's04', chapter: 'c2', scene: S2, title: '读结尾信', hint: '信放在池塘边的小桌上。', trigger: { type: 'interact', target: 'final_letter' }, requires: ['s03'], lines: [{ speaker: 'recipient', text: '信封上写着：给{recipient}。' }] },
      ],
      albumTheme: ALBUM_THEME_BY_CATEGORY[memory.sceneCategory] ?? 'bench',
      itemDesc: '{sender}留在信箱里的便条。',
    };
  }

  const route = ({ library: libraryRoute, track: trackRoute, park: parkRoute })[variant]();

  const endingBody = snap.letters?.ending?.trim();
  const letter = `{recipient}：\n\n${endingBody ? user('ending.letter', 'letters.ending', endingBody) : sys('ending.letter', endingFrameFor(snap))}\n\n{sender}`;
  const finale = sys('ending.finale', FINALES[answerValue(snap, 'Q01')] ?? '给{recipient}，来自{sender}。');
  const rainy = answerValue(snap, 'Q10') === 'q10.rainy';
  const cooks = [].concat(answerValue(snap, 'Q17') ?? []).includes('q17.cook_home');
  const endingScenes = [
    rainy ? { bg: 'bg_rain', layers: ['umbrella', 'a_stand', 'b_wave'], caption: sys('ending.scenes[0]', '伞不大，走过去的时候肩膀湿了一边。') }
      : { bg: 'bg_dusk', layers: ['a_stand', 'b_wave'], caption: sys('ending.scenes[0]', '天暗下来的时候，路灯一盏一盏亮了。') },
    ...(cooks ? [{ bg: 'bg_kitchen', layers: ['a_plate', 'b_pan'], caption: sys('ending.scenes[1]', '厨房里还热着，锅盖边上冒着白气。') }] : []),
  ];

  const albumImage = albumPhoto
    ? { id: 'memory_01', theme: 'photo', title: user('album.images[0].title', 'memories[0].title', memTitle), caption: user('album.images[0].caption', albumPhoto.caption ? 'asset.caption' : 'memories[0].originalText', albumPhoto.caption || memory.originalText), src: albumPhoto.src }
    : { id: 'memory_01', theme: route.albumTheme, title: `${user('album.images[0].title', 'memories[0].title', memTitle)}（像素插画）`, caption: user('album.images[0].caption', 'memories[0].originalText', memory.originalText) };
  diagnostics.album = albumPhoto ? { kind: 'user-photo', count: 1 } : { kind: 'generic-illustration-labelled', count: 0, theme: route.albumTheme };

  const story = {
    schemaVersion: 2,
    id: storyId,
    title: '给{recipient}的一段回忆',
    subtitle: '我记忆里的可爱的你',
    language: 'zh-CN',
    player: 'recipient',
    credits: `「我记忆里的可爱的你」免费短篇 · 回忆原话来自送礼人，布景与连接句为模板（${VARIANT_LABELS[variant]}）`,
    start: route.start,
    characters,
    chapters: route.chapters,
    items: [{ id: 'note', name: '便条', icon: 'note', desc: route.itemDesc }],
    album: { slots: 1, images: [albumImage] },
    scenes: route.scenes,
    steps: route.steps,
    minigames: {},
    ending: { letterTo: 'recipient', letterFrom: 'sender', letter, scenes: endingScenes, finale, afterEnding: ['album', 'title', 'restart'] },
  };
  const canonical = JSON.stringify(story);
  return { story, diagnostics, contentHash: crypto.createHash('sha256').update(canonical).digest('hex') };
}

// gift-plan/1 的计划构建入口。实现一直在 plan.mjs 里，但从未从这里重新导出，
// 导致 tests/unit/plan.test.mjs 在 import 阶段就 SyntaxError、整套无法加载。
// 补上 re-export 后，那 9 条只用 buildPlan/suggestPlan 的断言可以真跑起来。
export { buildPlan, suggestPlan, normalizeChoices, planSummary, firstMemory, PLAN_VERSION, SUPPORTED } from './plan.mjs';
