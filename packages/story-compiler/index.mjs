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
const DEFAULT_ENDING_FRAME = '这段回忆，我想好好留给你。';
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
  const shortLabel = objectLabel && cps(objectLabel).length <= 4 && !/[{}]/.test(objectLabel) ? objectLabel : '回忆';
  const memTitle = memory.title?.trim() || '长椅旁的回忆';

  const opening = snap.letters?.opening?.trim();
  const openingLines = opening
    ? [{ speaker: 'recipient', text: sys('steps[s01].lines[0]', '信箱里有一张折好的便条，是{sender}留下的。') },
       ...paginate(opening).map((p, i) => ({ speaker: 'sender', text: user(`steps[s01].lines[${i + 1}]`, 'letters.opening', p) })),
       { speaker: 'recipient', text: sys('steps[s01].lines[end]', '便条最后写着：去东边的公园看看。') }]
    : [{ speaker: 'recipient', text: sys('steps[s01].lines[0]', '信箱里有一张折好的便条，是{sender}留下的。') },
       { speaker: 'sender', text: objectLabel ? `${sys('steps[s01].lines[1]', '去东边公园的长椅那边看看，')}${user('steps[s01].lines[1]', 'memories[0].objectLabel', objectLabel)}在那里等你。` : sys('steps[s01].lines[1]', '去东边公园的长椅那边看看，有一段回忆在那里等你。') }];

  const memoryPages = paginate(memory.originalText);
  const keepsakeLines = [
    { speaker: 'recipient', text: objectLabel ? `${sys('steps[s03].lines[0]', '长椅旁放着——')}${user('steps[s03].lines[0]', 'memories[0].objectLabel', objectLabel)}。` : sys('steps[s03].lines[0]', '长椅旁放着一个小盒子，里面是一张写着字的卡片。') },
    ...memoryPages.map((p, i) => ({ speaker: 'sender', text: user(`steps[s03].lines[${i + 1}]`, 'memories[0].originalText', p) })),
  ];
  if (memory.timeText?.trim()) keepsakeLines.push({ speaker: 'recipient', text: `${sys('steps[s03].lines[time]', '卡片角落写着：')}${user('steps[s03].lines[time]', 'memories[0].timeText', memory.timeText.trim())}` });

  const endingBody = snap.letters?.ending?.trim();
  const letter = `{recipient}：\n\n${endingBody ? user('ending.letter', 'letters.ending', endingBody) : sys('ending.letter', endingFrameFor(snap))}\n\n{sender}`;
  const finale = sys('ending.finale', FINALES[answerValue(snap, 'Q01')] ?? '给{recipient}，来自{sender}。');
  const rainy = answerValue(snap, 'Q10') === 'q10.rainy';
  const cooks = [].concat(answerValue(snap, 'Q17') ?? []).includes('q17.cook_home');
  const endingScenes = [
    rainy ? { bg: 'bg_rain', layers: ['umbrella', 'a_stand', 'b_wave'], caption: sys('ending.scenes[0]', '下雨也没关系，伞够大，路也够长。') }
      : { bg: 'bg_dusk', layers: ['a_stand', 'b_wave'], caption: sys('ending.scenes[0]', '晚风、灯串，还有说不完的话。') },
    ...(cooks ? [{ bg: 'bg_kitchen', layers: ['a_plate', 'b_pan'], caption: sys('ending.scenes[1]', '厨房里有两个人的声音。') }] : []),
  ];

  const albumImage = albumPhoto
    ? { id: 'memory_01', theme: 'photo', title: user('album.images[0].title', 'memories[0].title', memTitle), caption: user('album.images[0].caption', albumPhoto.caption ? 'asset.caption' : 'memories[0].originalText', albumPhoto.caption || memory.originalText), src: albumPhoto.src }
    : { id: 'memory_01', theme: ALBUM_THEME_BY_CATEGORY[memory.sceneCategory] ?? 'bench', title: `${user('album.images[0].title', 'memories[0].title', memTitle)}（布景插图）`, caption: `${sys('album.images[0].caption', '布景插图，不是真实照片。')}${user('album.images[0].caption', 'memories[0].originalText', memory.originalText)}` };
  diagnostics.album = albumPhoto ? { kind: 'user-photo', count: 1 } : { kind: 'generic-illustration-labelled', count: 0 };

  const story = {
    schemaVersion: 2,
    id: storyId,
    title: '给{recipient}的一段回忆',
    subtitle: '我记忆里的可爱的你',
    language: 'zh-CN',
    player: 'recipient',
    credits: '「我记忆里的可爱的你」免费短篇 · 回忆原话来自送礼人，布景与连接句为模板',
    start: { scene: 's01_home', spawn: 'start' },
    characters,
    chapters: [
      { id: 'c1', period: memory.timeText?.trim() ? user('chapters[c1].period', 'memories[0].timeText', cps(memory.timeText.trim()).slice(0, 12).join('')) : '开场', title: '家门口的信箱', goal: sys('chapters[c1].goal', '打开信箱，读一读{sender}留下的便条。') },
      { id: 'c2', period: memory.placeLabel?.trim() ? user('chapters[c2].period', 'memories[0].placeLabel', cps(memory.placeLabel.trim()).slice(0, 12).join('')) : '回忆', title: user('chapters[c2].title', 'memories[0].title', memTitle), goal: sys('chapters[c2].goal', '找到长椅旁的那件纪念物，再读完最后的信。') },
    ],
    items: [{ id: 'note', name: '便条', icon: 'note', desc: '{sender}留在信箱里的便条。' }],
    album: { slots: 1, images: [albumImage] },
    scenes: [
      {
        id: 's01_home', name: '家门口的小路', layout: 'town', music: 'theme',
        exits: [{ id: 'home_to_park', zone: 'east_road', to: 's04_park', spawn: 'from_town', label: '公园', requires: 's01', lockedText: '先看看家门口的信箱吧。' }],
        interactables: [
          { id: 'mailbox', kind: 'object', anchor: 'mailbox', sprite: 'mailbox', label: '查看', idle: [{ speaker: 'recipient', text: '便条已经好好收起来了。' }] },
          { id: 'home_bench', kind: 'object', anchor: 'bench', sprite: 'bench', label: '查看', idle: [{ speaker: 'recipient', text: '一张晒得暖暖的长椅。' }] },
          { id: 'road_sign', kind: 'object', anchor: 'bridge_sign', sprite: 'sign_r', label: '查看', idle: [{ speaker: 'recipient', text: '路牌上写着：东 → 公园 · 过桥直走。' }] },
          { id: 'cat', kind: 'object', anchor: 'cat', sprite: 'cat', label: '摸摸', idle: [{ speaker: 'recipient', text: '小猫眯起眼睛，蹭了蹭手心。' }] },
        ],
      },
      {
        id: 's04_park', name: '公园长椅', layout: 'park', music: 'theme',
        exits: [{ id: 'park_to_home', zone: 'west_path', to: 's01_home', spawn: 'from_campus', label: '回家' }],
        interactables: [
          { id: 'keepsake', kind: 'object', anchor: 'keepsake', sprite: 'gift_a', label: shortLabel, idle: [{ speaker: 'recipient', text: objectLabel ? `${escUser(objectLabel)}还在长椅旁边。` : '小盒子还在长椅旁边。' }] },
          { id: 'sender_park', kind: 'npc', character: 'sender', anchor: 'companion', label: '对话', idle: [{ speaker: 'sender', text: sys('sender_park.idle', '你来啦。长椅旁边有一样东西，信放在池塘边的小桌上。') }] },
          { id: 'final_letter', kind: 'object', anchor: 'letter_spot', sprite: 'letter_table', label: '读信', before: [{ speaker: 'sender', text: '信要最后读哦——先去长椅旁边看看。' }], idle: [{ speaker: 'recipient', text: '信纸叠得整整齐齐。' }], action: 'ending' },
          { id: 'park_sign', kind: 'object', anchor: 'park_sign', sprite: 'sign_l', label: '查看', idle: [{ speaker: 'recipient', text: '路牌：西 ← 回家的小路。' }] },
        ],
      },
    ],
    steps: [
      { id: 's01', chapter: 'c1', scene: 's01_home', title: '看看家门口的信箱', hint: '信箱就在家门口小路的右边，走近按 E 查看。', trigger: { type: 'interact', target: 'mailbox' }, lines: openingLines, reward: ['note'] },
      { id: 's02', chapter: 'c1', scene: 's01_home', title: '沿着东边的小路去公园', hint: '顺着中间的大路一直向东，过桥就是公园。', trigger: { type: 'enter', target: 's04_park' } },
      { id: 's03', chapter: 'c2', scene: 's04_park', title: objectLabel ? `看看长椅旁的${escUser(cps(objectLabel).slice(0, 10).join(''))}` : '看看长椅旁的小盒子', hint: '长椅就在小路左边，靠近后按 E。', trigger: { type: 'interact', target: 'keepsake' }, lines: keepsakeLines, reward: ['memory_01'] },
      { id: 's04', chapter: 'c2', scene: 's04_park', title: '读完最后一封信', hint: '信放在池塘边的小桌上。', trigger: { type: 'interact', target: 'final_letter' }, requires: ['s03'], lines: [{ speaker: 'recipient', text: '信封上写着：给{recipient}。' }] },
    ],
    minigames: {},
    ending: { letterTo: 'recipient', letterFrom: 'sender', letter, scenes: endingScenes, finale, afterEnding: ['album', 'title', 'restart'] },
  };
  const canonical = JSON.stringify(story);
  return { story, diagnostics, contentHash: crypto.createHash('sha256').update(canonical).digest('hex') };
}
