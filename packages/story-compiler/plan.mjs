// Shared parsed story plan (R04, "gift-plan/1").
// One plan is the single input of the author confirmation page, the preview/product compile and the version record.
//   suggestPlan(text, memory)  → keyword CANDIDATES only (never decides on its own)
//   buildPlan(draft)           → candidates merged with the author's explicit choices (draft.storyPlan), pending choices,
//                                field sources, a content hash and a status ('needs_choice' | 'ready_to_confirm' | 'confirmed' | 'legacy')
// No input-specific branches: the 12 R04 acceptance inputs run through exactly this code.
import crypto from 'node:crypto';

export const PLAN_VERSION = 'gift-plan/1';

// ---------------------------------------------------------------- supported catalogue (place × action × prop)
export const SCENES = {
  library: { id: 'library', layout: 'library_gift', label: '图书馆的书桌', note: '模板布景：一张书桌，两个人在两端' },
  track: { id: 'track', layout: 'track', label: '操场跑道', note: '模板布景：一段直跑道和终点线' },
  path: { id: 'path', layout: 'path_gift', label: '回去的小路', note: '模板布景：路灯小路，尽头是一扇门' },
};
export const ITEMS = {
  cookie: { id: 'cookie', prop: 'item_cookie', name: '饼干', words: ['饼干', '曲奇', '小饼干'] },
  umbrella: { id: 'umbrella', prop: 'item_umbrella', name: '雨伞', words: ['雨伞', '伞'] },
  water: { id: 'water', prop: 'item_water', name: '一瓶水', words: ['矿泉水', '一瓶水', '瓶水', '水'] },
  cup: { id: 'cup', prop: 'item_cup', name: '热饮', words: ['豆浆', '奶茶', '咖啡', '热饮', '牛奶', '热水'] },
  note: { id: 'note', prop: 'item_note', name: '纸条', words: ['纸条', '便签', '便条', '小卡片', '卡片', '信'] },
  notebook: { id: 'notebook', prop: 'item_notebook', name: '笔记', words: ['笔记本', '笔记', '课本', '书'] },
  flower: { id: 'flower', prop: 'item_flower', name: '花', words: ['花束', '鲜花', '花'] },
  gift: { id: 'gift', prop: 'item_gift', name: '小礼物', words: ['礼物', '盒子'] },
};
export const RECIPES = {
  give_item: { id: 'give_item', version: 1, label: '把一件东西留给/递给对方', scenes: ['library', 'track', 'path'], needsItem: true },
  walk_together: { id: 'walk_together', version: 1, label: '陪对方走完一小段', scenes: ['track', 'path'], needsItem: false },
  keepsake_card: { id: 'keepsake_card', version: 1, label: '打开一张纪念卡（不还原现场）', scenes: ['library', 'path'], needsItem: false },
};
/** capability list: the combinations that really render (GET /catalog → storyPlan.supported) */
export const SUPPORTED = Object.values(RECIPES).map((r) => ({ recipeId: r.id, recipeVersion: r.version, label: r.label, scenes: r.scenes.map((s) => ({ sceneId: s, label: SCENES[s].label })), items: r.needsItem ? Object.values(ITEMS).map((i) => ({ itemId: i.id, name: i.name })) : [] }));

// ---------------------------------------------------------------- keyword candidates
const PLACES = [
  { key: 'library', words: ['图书馆', '自习室', '阅览室'], scene: 'library' },
  { key: 'track', words: ['操场', '跑道', '运动会', '体育场'], scene: 'track' },
  { key: 'path', words: ['回宿舍的路', '回家的路', '小路', '路上', '宿舍门口', '宿舍'], scene: 'path' },
  { key: 'canteen', words: ['食堂', '饭堂', '餐厅'], scene: null, label: '食堂' },
  { key: 'gate', words: ['校门口', '校门'], scene: null, label: '校门口' },
  { key: 'remote', words: ['视频电话', '视频', '屏幕', '电话', '异地'], scene: null, label: '隔着屏幕', remote: true },
];
const SCENE_WORDS = Object.fromEntries(['library', 'track', 'path'].map((sc) => [sc, PLACES.filter((p) => p.scene === sc).flatMap((p) => p.words)]));
const GIVE_RE = /(留给|递给|递了|递来|塞进|塞给|送来|送给|送伞|送了|交给|分给|带给|推给|给了我|给我)/;
const EXCHANGE_RE = /(互相|交换)/;
const WALK_RE = /(陪我走|陪着我走|陪我到|陪我回|送我回|放慢脚步|一起走|并肩|走完)/;
const NEG_RE = /(不是|没有|并没有|没|不在|并非|并不)[^，。！？；,.!?;]{0,1}$/;
const GENERIC_RE = /^(谢谢|生日快乐|纪念日快乐|爱|喜欢|想|新年快乐|一直|陪着|陪伴|在一起|永远|开心|快乐|幸福|[\s\p{P}\p{S}])+$/u;

const cpsLen = (s) => [...String(s ?? '')].length;
const clauseOf = (text, idx) => { const before = text.slice(0, idx); const m = before.match(/[^，。！？；,.!?;\n]*$/); return m ? m[0] : before; };
/** every occurrence of every word, longest words first, non-overlapping; marks negated hits */
function findTerms(text, groups) {
  const hits = []; const used = new Array(text.length).fill(false);
  const words = groups.flatMap((g) => g.words.map((w) => ({ g, w }))).sort((a, b) => b.w.length - a.w.length);
  for (const { g, w } of words) {
    let i = text.indexOf(w);
    while (i >= 0) {
      if (!used.slice(i, i + w.length).some(Boolean)) {
        for (let k = i; k < i + w.length; k++) used[k] = true;
        hits.push({ key: g.key ?? g.id, word: w, index: i, negated: NEG_RE.test(clauseOf(text, i)) });
      }
      i = text.indexOf(w, i + 1);
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

/** keyword candidates for ONE memory sentence. Result is advisory: the author confirms or changes every field. */
export function suggestPlan(text, memory = {}) {
  const t = String(text ?? '').trim();
  const notes = [];
  let placeHits = findTerms(t, PLACES);
  // the author's own place field counts only when the sentence names no place itself
  const placeField = String(memory.placeLabel ?? '').trim();
  const fromField = !placeHits.some((h) => !h.negated) && placeField ? findTerms(placeField, PLACES).filter((h) => !h.negated).map((h) => ({ ...h, index: -1, field: true })) : [];
  const places = []; for (const h of [...placeHits, ...fromField]) if (!h.negated && !places.includes(h.key)) places.push(h.key);
  const negatedPlaces = [...new Set(placeHits.filter((h) => h.negated).map((h) => h.word))];
  // remove place words before looking for props ("图书馆" must not count as "书")
  let rest = t; for (const h of [...placeHits].sort((a, b) => b.index - a.index)) rest = rest.slice(0, h.index) + '　'.repeat(h.word.length) + rest.slice(h.index + h.word.length);
  const itemHits = findTerms(rest, Object.values(ITEMS));
  const items = []; for (const h of itemHits) if (!h.negated && !items.includes(h.key)) items.push(h.key);
  const negatedItems = [...new Set(itemHits.filter((h) => h.negated).map((h) => h.word))];
  const label = String(memory.objectLabel ?? '').trim();
  if (label) { const lh = findTerms(label, Object.values(ITEMS)).filter((h) => !h.negated); if (lh.length && !items.includes(lh[0].key)) items.unshift(lh[0].key); }
  const remote = places.includes('remote') || /隔着屏幕|异地/.test(t);
  const give = GIVE_RE.test(rest); const exchange = EXCHANGE_RE.test(rest); const walk = WALK_RE.test(rest);
  // a wish/thanks without any place, prop or action is a short note, not a scene
  const generic = GENERIC_RE.test(t.replace(/[你我他她]/g, '')) || (!placeHits.length && !itemHits.length && !give && !exchange && !walk && cpsLen(t) <= 16);
  // direction: who did it in the remembered moment ("你" = the recipient, "我" = the author)
  let actor = null;
  if (exchange) actor = 'mutual';
  else if (/你[^。！？；]*?(给了?我|留给了?我|塞进我|塞给我|递给了?我|送我|陪我|陪着我)/.test(t) || /给我/.test(t)) actor = 'recipient';
  else if (/我[^。！？；]*?(给了?你|留给了?你|递给了?你|送你|陪你|陪着你)/.test(t)) actor = 'sender';
  const recipes = [];
  if (!remote && walk) recipes.push('walk_together');
  if (!remote && (give || exchange) && items.length) recipes.push('give_item');
  recipes.push('keepsake_card');
  const scenes = places.map((p) => PLACES.find((x) => x.key === p).scene).filter(Boolean);
  if (remote) notes.push({ code: 'REMOTE_NOT_COPRESENT', message: '原话写的是隔着屏幕，不能做成两人同在现场的动作；建议做纪念卡。' });
  if (places.length > 1) notes.push({ code: 'MULTI_PLACE', message: `原话里有不止一个地点（${places.map((p) => PLACES.find((x) => x.key === p).words[0]).join('、')}），请自己选布景。` });
  for (const p of places) { const d = PLACES.find((x) => x.key === p); if (!d.scene && !d.remote) notes.push({ code: 'PLACE_UNSUPPORTED', message: `“${d.label}”还没有对应的布景，可以选一个相近的模板布景，或者做纪念卡。` }); }
  if (negatedPlaces.length || negatedItems.length) notes.push({ code: 'NEGATION_IGNORED', message: `原话里否定的内容（${[...negatedPlaces, ...negatedItems].join('、')}）不会被用来选布景或物件。` });
  if (exchange) notes.push({ code: 'MUTUAL', message: '原话是互相交换，动画只能表现一个方向：请选由谁递给谁。' });
  if (generic) notes.push({ code: 'GENERIC_SHORT_NOTE', message: '这句更像一句心里话。可以先做成短笺纪念卡；想要互动版，再补一件具体的小事（地点、东西或动作）。' });
  if ((give || exchange) && !items.length && !remote) notes.push({ code: 'ITEM_UNSUPPORTED', message: '没找到能画出来的物件。可以选一个支持的物件，或者做纪念卡。' });
  return {
    recipeCandidates: generic ? ['keepsake_card'] : recipes.slice(0, 3),
    sceneCandidates: [...new Set(scenes)], itemCandidates: items, actor, remote, generic,
    places, negated: [...negatedPlaces, ...negatedItems], notes,
  };
}

// ---------------------------------------------------------------- plan resolution
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const cps = (s) => [...String(s ?? '')];
export const firstMemory = (d) => [...(d.memories ?? [])].filter((m) => m.originalText?.trim()).sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || a.order - b.order)[0] ?? null;

/** choices the author may set (PATCH storyPlan); anything else is ignored */
export function normalizeChoices(c) {
  if (!c || typeof c !== 'object') return null;
  const s = (v, max) => (typeof v === 'string' ? cps(v.trim()).slice(0, max).join('') : null);
  return {
    memoryId: s(c.memoryId, 40),
    recipeId: RECIPES[c.recipeId] ? c.recipeId : null,
    sceneId: SCENES[c.sceneId] ? c.sceneId : null,
    itemId: ITEMS[c.itemId] ? c.itemId : null,
    itemLabel: s(c.itemLabel, 12) || null,
    actor: ['recipient', 'sender'].includes(c.actor) ? c.actor : null,
    tense: ['past_reenact', 'present_gesture'].includes(c.tense) ? c.tense : null,
    confirmedHash: typeof c.confirmedHash === 'string' && /^[a-f0-9]{64}$/.test(c.confirmedHash) ? c.confirmedHash : null,
  };
}

/**
 * @param d draft or snapshot data ({ names, memories, storyPlan, letters, revision })
 * @returns plan (always; status tells whether it can be compiled)
 */
export function buildPlan(d) {
  const mem = firstMemory(d);
  const choices = normalizeChoices(d.storyPlan);
  if (!choices) {
    // legacy drafts (clients before R04): honest description of the old fixed route; compiled by compileStory()
    return { planVersion: PLAN_VERSION, status: 'legacy', recipeId: 'legacy_keepsake', recipeVersion: 0, memoryId: mem?.id ?? null, quote: mem?.originalText ?? '',
      sceneLabel: '家门口的小路与信箱 → 公园长椅（模板布景）', summary: '回忆会作为长椅旁的纪念物出现（旧版固定路线）。', pending: [], sources: {}, suggestion: mem ? suggestPlan(mem.originalText, mem) : null, planHash: null, draftRevision: d.revision ?? null };
  }
  const sug = mem ? suggestPlan(mem.originalText, mem) : null;
  const own = choices.memoryId && mem && choices.memoryId === mem.id ? choices : { ...choices, recipeId: choices.memoryId ? null : choices.recipeId, sceneId: choices.memoryId ? null : choices.sceneId, itemId: choices.memoryId ? null : choices.itemId, itemLabel: choices.memoryId ? null : choices.itemLabel, actor: choices.memoryId ? null : choices.actor };
  const sources = {}; const pending = [];
  const pick = (field, chosen, suggested) => { if (chosen) { sources[field] = 'user_choice'; return chosen; } if (suggested) { sources[field] = 'suggested'; return suggested; } return null; };
  if (!mem) pending.push({ field: 'memory', message: '先写一件具体的小事。' });
  let recipeId = pick('recipeId', own.recipeId, sug?.recipeCandidates[0] === 'keepsake_card' && sug.recipeCandidates.length > 1 ? null : sug?.recipeCandidates[0]);
  if (!recipeId && mem) { recipeId = null; pending.push({ field: 'recipeId', message: '选一种表达方式：有动作的重演，或者一张纪念卡。', options: sug.recipeCandidates }); }
  const R = recipeId ? RECIPES[recipeId] : null;
  let sceneId = null, itemId = null, itemLabel = null, actor = null;
  if (R) {
    const sugScene = sug.sceneCandidates.length === 1 && R.scenes.includes(sug.sceneCandidates[0]) && sug.places.length === 1 ? sug.sceneCandidates[0] : null;
    // keepsake cards default to the neutral path scene (never to a place the sentence negates)
    const neutral = recipeId === 'keepsake_card' ? R.scenes.find((x) => x === 'path' && !sug.negated.some((w) => (SCENE_WORDS[x] ?? []).includes(w))) ?? null : null;
    sceneId = pick('sceneId', own.sceneId && R.scenes.includes(own.sceneId) ? own.sceneId : null, sugScene ?? neutral);
    if (recipeId === 'keepsake_card' && !own.sceneId) sources.sceneId = 'template';
    if (!sceneId) pending.push({ field: 'sceneId', message: '选一个布景（模板布景，不是真实地点的还原）。', options: R.scenes });
    if (R.needsItem) {
      itemId = pick('itemId', own.itemId, sug.itemCandidates[0]);
      if (!itemId) pending.push({ field: 'itemId', message: '选一件能画出来的东西。', options: Object.keys(ITEMS) });
    } else if (recipeId === 'keepsake_card') { itemId = 'note'; sources.itemId = 'template'; }
    if (itemId) {
      const memLabel = String(mem.objectLabel ?? '').trim();
      itemLabel = own.itemLabel ? (sources.itemLabel = 'user_choice', own.itemLabel) : memLabel && R.needsItem ? (sources.itemLabel = 'user_text', memLabel) : (sources.itemLabel = 'template', ITEMS[itemId].name);
      // the shown name must never contradict the drawn prop (no "雨伞" text on a cookie)
      const other = findTerms(itemLabel, Object.values(ITEMS)).filter((h) => !h.negated && h.key !== itemId);
      if (R.needsItem && other.length && !findTerms(itemLabel, [ITEMS[itemId]]).length) pending.push({ field: 'itemLabel', message: `物件名“${itemLabel}”和画出来的“${ITEMS[itemId].name}”不一致，请改名或换物件。` });
      if (cps(itemLabel).length > 8) sources.itemLabelDisplay = 'truncated_in_world';
    }
    if (recipeId !== 'keepsake_card') {
      actor = pick('actor', own.actor, sug.actor === 'mutual' ? null : sug.actor);
      if (!actor) pending.push({ field: 'actor', message: sug.actor === 'mutual' ? '原话是互相的，请选动画里由谁做这个动作。' : '请选在这段回忆里是谁做的。', options: ['recipient', 'sender'] });
    }
  }
  const tense = own.tense ?? 'past_reenact'; sources.tense = own.tense ? 'user_choice' : 'template';
  const names = { recipient: d.names?.recipient?.trim() ?? '', sender: d.names?.sender?.trim() ?? '' };
  const core = { planVersion: PLAN_VERSION, memoryId: mem?.id ?? null, quote: mem?.originalText ?? '', timeText: mem?.timeText ?? '', recipeId, recipeVersion: R?.version ?? null, sceneId, itemId, itemLabel, actor, tense, names, letter: d.letters?.ending?.trim() ?? '' };
  const planHash = sha(JSON.stringify(core));
  const status = pending.length ? 'needs_choice' : choices.confirmedHash === planHash ? 'confirmed' : 'ready_to_confirm';
  return { ...core, status, pending, sources, notes: sug?.notes ?? [], suggestion: sug, planHash, draftRevision: d.revision ?? null,
    scene: sceneId ? SCENES[sceneId] : null, item: itemId ? { ...ITEMS[itemId], label: itemLabel } : null, summary: planSummary({ ...core }) };
}

const who = (role, n) => (role === 'recipient' ? (n.recipient || '对方') : (n.sender || '你'));
/** plain-language description shared by the confirmation page and the work page */
export function planSummary(p) {
  if (!p.recipeId) return '还没选好表达方式。';
  const n = p.names ?? {};
  const scene = p.sceneId ? SCENES[p.sceneId].label : '（待选布景）';
  if (p.recipeId === 'give_item') {
    if (!p.actor || !p.itemId) return `在${scene}，把一件东西交给对方（待选）。`;
    const giver = who(p.actor, n), taker = who(p.actor === 'recipient' ? 'sender' : 'recipient', n);
    return `在${scene}：${giver}把「${p.itemLabel}」交到${taker}那边，物件会真的移过去，${taker}会有反应；然后出现你的原话。收礼的人亲手点一下完成这个动作。`;
  }
  if (p.recipeId === 'walk_together') {
    if (!p.actor) return `在${scene}，两个人一起走一段（待选方向）。`;
    const slow = who(p.actor, n), other = who(p.actor === 'recipient' ? 'sender' : 'recipient', n);
    return `在${scene}：${slow}放慢脚步，和${other}并肩走到终点；按住一起走，松手停下，也可以轻触自动走完。到终点后出现你的原话。`;
  }
  return `在${scene}打开一张纪念卡，上面是你的原话。这是为这段回忆做的纪念卡，不表示还原了当时的场景。`;
}
