// ResolvedPlan → engine story (schemaVersion 2, additive visualAction).
// One confirmed plan becomes one scene and two steps. The three action recipes are rendered by the engine,
// not inferred from the author's words. User text is kept verbatim; braces are escaped for the engine.
import crypto from 'node:crypto';
import { escUser, paginate } from './index.mjs';import { ANSWER_COMPILER_VERSION, ANSWER_TEMPLATE_VERSION } from './resolve-plan.mjs';

export const ANSWER_STORY_COMPILER_VERSION = 'answer-story-compiler/1.0.0';

const ENDING_TEXT = {
  frame_thanks: '谢谢你，让这些小事有了位置。',
  frame_like_now: '我喜欢现在的你，也喜欢记得这些事的自己。',
  frame_future: '往后的日子，我们慢慢走。',
  frame_here: '辛苦了，我在。',
  frame_happy: '祝你今天也开心。',
};
const FINALES = {
  frame_birthday: '生日快乐，{recipient}。',
  frame_anniversary: '纪念日快乐，{recipient}。',
  frame_confession: '{recipient}，这些我都想告诉你。',
  frame_reunion: '{recipient}，谢谢你出现在这些日子里。',
  frame_everyday: '给{recipient}，来自{sender}。',
};
// Opening system frame (Q01): the occasion wrapper shown at the start of the story.
const OPENING_PERIODS = {
  frame_birthday: '生日的那天',
  frame_anniversary: '纪念日的那天',
  frame_confession: '想说出口的那天',
  frame_reunion: '重逢的日子',
  frame_everyday: '平常的那天',
};
// Atmosphere (Q10) drives the final picture caption and the world generation input (lighting/overlay/palette).
const ATMOSPHERE = {
  'q10.sunny': { source: 'q10.sunny', caption: '白天的光落在两个人身上。', world: { lighting: 'day', overlay: 'sun_wash', palette: 'daylight', mood: 'bright' } },
  'q10.dusk': { source: 'q10.dusk', caption: '傍晚的光是暖的，影子拉得很长。', world: { lighting: 'dusk', overlay: 'dusk_glow', palette: 'dusk_warm', mood: 'warm' } },
  'q10.night_lights': { source: 'q10.night_lights', caption: '灯一盏一盏亮起来，天已经黑透了。', world: { lighting: 'night', overlay: 'night_lights', palette: 'night_deep', mood: 'dim' } },
  'q10.any_pretty': { source: 'q10.any_pretty', caption: '光线刚刚好，风也刚刚好。', world: { lighting: 'dusk', overlay: 'dusk_glow', palette: 'dusk_warm', mood: 'warm' } },
};
const ATMOSPHERE_DEFAULT = { source: 'default', caption: '晚风把两个人的影子拉得很长。', world: { lighting: 'default', overlay: 'default_glow', palette: 'default_dusk', mood: 'warm' } };
// Resolved lighting (beats[*].lightingId) → final-picture world input (lighting/overlay/palette/mood).
const LIGHTING_WORLD = {
  day: { lighting: 'day', overlay: 'sun_wash', palette: 'daylight', mood: 'bright' },
  dusk: { lighting: 'dusk', overlay: 'dusk_glow', palette: 'dusk_warm', mood: 'warm' },
  night: { lighting: 'night', overlay: 'night_lights', palette: 'night_deep', mood: 'dim' },
};
// Ending interlude art per lighting. The engine endingLayers kit only ships the dusk two-person pair
// (bg_dusk + a_stand/b_wave); dedicated day/night ending art is pending (asset gap, reported as
// unsupported upstream), so those lightings reuse the dusk pair while caption + world carry the real
// lighting/overlay/palette difference.
const ENDING_ART = {
  day: { bg: 'bg_dusk', layers: ['a_stand', 'b_wave'], artPending: true },
  dusk: { bg: 'bg_dusk', layers: ['a_stand', 'b_wave'], artPending: false },
  night: { bg: 'bg_dusk', layers: ['a_stand', 'b_wave'], artPending: true },
  default: { bg: 'bg_dusk', layers: ['a_stand', 'b_wave'], artPending: false },
};
const REVEAL_MODES = ['after_action', 'on_enter', 'on_read'];
const ROLE_SPEAKER = { sender: 'sender', recipient: 'recipient' };
// Every beat of a multi-beat gift plays inside the same `memory_path` scene, so the narration and the
// step hint have to name the beat's own prop: otherwise two handoff beats read back the same sentence
// twice and the player cannot tell which thing they just picked up.
const BEAT_PROP_FALLBACK = { handoff: '那份心意', walk_together: '终点线', keepsake: '信封' };
function beatProp(beat) {
  const raw = String(beat.propLabel ?? '').trim();
  return raw ? escUser(raw) : (BEAT_PROP_FALLBACK[beat.actionId] || '那份心意');
}
// ord = 1-based position among beats that share this actionId; it only kicks in to keep repeats apart.
function beatOpenLine(beat, ord, prop) {
  const warm = /[热暖温烫]/.test(`${beat.propLabel || ''} ${beat.quote || ''}`);
  if (beat.actionId === 'handoff') {
    if (beat.actorRole === 'recipient') {
      if (ord === 1) return warm ? `我像那天一样把${prop}递过去，{sender}接住的时候还热着。` : `我像那天一样把${prop}递过去，{sender}稳稳接住了。`;
      if (ord === 2) return `接着我把${prop}又递过去，{sender}还是那样笑着接住了。`;
      return `再到${prop}的时候，我递过去，{sender}伸手就接住了。`;
    }
    if (ord === 1) return warm ? `我像那天一样从{sender}手里接过${prop}，掌心还是暖的。` : `我像那天一样从{sender}手里接过${prop}，这件小事我一直记得。`;
    if (ord === 2) return `接着是${prop}：{sender}把它递过来，我伸手接住，顺手得像做过很多次。`;
    return `再到${prop}的时候，还是{sender}递过来、我接住。`;
  }
  if (beat.actionId === 'walk_together') {
    if (ord === 1) return `${prop}就在前面，我们像那天一样并肩走了过去，步子谁也没加快。`;
    if (ord === 2) return `接着又走了一段，${prop}还在前面，我们照旧并肩走了过去。`;
    return `再到${prop}的时候，还是并肩走过去。`;
  }
  if (ord === 1) return `长椅旁放着${prop}，边角还是那天的样子。`;
  if (ord === 2) return `接着是${prop}，还放在长椅的同一个位置。`;
  return `再到${prop}的时候，长椅上还是那天留下的顺序。`;
}
// 多幕都发生在同一张 memory_path 上：交接物件按幕各放一处（见 cup_spot_N），所以「再往前走几步」是真的要走；
// 只有当上一幕与本幕指向同一个物件（两幕都是信封 / 终点线）时才说「不用走远」，否则玩家会照提示走开再走回来。
function beatHint(beat, ord, prop, sameSpot = false) {
  if (sameSpot) {
    if (beat.actionId === 'walk_together') return `不用走远：${prop}还在这段路上，接着走完这一小段就行。`;
    return `不用走远：${prop}还在原来那张长椅旁。`;
  }
  if (beat.actionId === 'walk_together') return ord === 1 ? `顺着小路往东走，${prop}就在前面。` : `顺着小路往东走，${prop}还在前面。`;
  if (beat.actionId === 'handoff') return ord === 1 ? `${prop}放在前面的路边，走过去就能拿起来。` : `${prop}在再往前几步的路边，接着走就能拿到。`;
  return ord === 1 ? `${prop}放在前面不远的长椅旁，走过去就能看到。` : `${prop}在再往前几步的长椅旁，接着走就能看到。`;
}

function lookFor(catalog, templateId) {
  return catalog.characterTemplates.find((t) => t.id === templateId)?.look ?? catalog.characterTemplates[0]?.look;
}

/**
 * @param plan ResolvedPlan.plan (READY_TO_CONFIRM)
 * @param opts {catalog, storyId, albumPhoto?:{src,caption}, characters?:{recipient:string,sender:string}}
 */
export function compileAnswerPlan(plan, { catalog, storyId, albumPhoto = null, albumPhotos = {}, characters = {} } = {}) {
  if (!plan || plan.flowVersion !== 'answer_to_game_v1' || ![1, 2].includes(plan.planSchema)) throw Object.assign(new Error('not an answer-to-game plan'), { code: 'PLAN_INVALID' });
  const beat = plan.beats?.[0];
  if (!beat || !beat.recipeId || !beat.sceneId || !beat.actionId) throw Object.assign(new Error('plan has no executable beat'), { code: 'NEEDS_INPUT', fields: ['plan.beats'] });
  const sender = plan.names?.sender?.trim();
  const recipient = plan.names?.recipient?.trim();
  if (!sender || !recipient) throw Object.assign(new Error('plan names are incomplete'), { code: 'NEEDS_INPUT', fields: ['names'] });
  const pickTpl = (role, fb) => (Array.isArray(characters) ? characters.find((c) => c?.role === role)?.templateId : characters?.[role]) ?? fb;
  const rcTpl = pickTpl('recipient', 't_long_bow');
  const scTpl = pickTpl('sender', 't_short_navy');
  const openingFrameId = plan.presentation?.openingFrameId ?? 'frame_everyday';
  const chapterOne = { id: 'c1', period: OPENING_PERIODS[openingFrameId] ?? '那件事', title: beat.propLabel ? escUser(beat.propLabel) : '那天的回忆', goal: '' };
  const chapterTwo = { id: 'c2', period: '写给你', title: '结尾信', goal: '读完{sender}写给你的结尾信。' };
  const diagnostics = { compiler: ANSWER_STORY_COMPILER_VERSION, planCompiler: ANSWER_COMPILER_VERSION, templateVersion: plan.templateVersion ?? ANSWER_TEMPLATE_VERSION,
    planSchema: plan.planSchema, planHash: null, mapping: [], systemText: [], visualAction: beat.recipeId, album: { kind: 'generic-illustration-labelled', count: 0 } };
  const sys = (where, text) => { diagnostics.systemText.push({ where, text }); return text; };
  const user = (where, field, text) => { diagnostics.mapping.push({ where, field }); return escUser(text); };
  const closing = plan.ending?.closingText?.trim();
  const explicitFrameText = plan.ending?.frameId ? ENDING_TEXT[plan.ending.frameId] ?? null : null;
  const letterStepId = plan.beats.length > 1 ? 's_final' : 's02';
  // revealAt moves where the player first sees the author's original words (after the action / on entering / when reading the letter).
  const revealAt = REVEAL_MODES.includes(beat.revealAt) ? beat.revealAt : 'after_action';
  const quoteLanding = revealAt === 'on_read' ? letterStepId : 's01';
  const quote = user(`steps[${quoteLanding}].lines.quote`, 'beats[0].quote', beat.quote);
  const quoteLines = paginate(beat.quote).map((p, i) => ({ speaker: ROLE_SPEAKER.sender, text: user(`steps[${quoteLanding}].lines.quote[${i}]`, 'beats[0].quote', p) }));
  const preQuotes = revealAt === 'on_enter' ? quoteLines : [];
  const postQuotes = revealAt === 'after_action' ? quoteLines : [];
  const readQuotes = revealAt === 'on_read' ? quoteLines : [];
  // Blank closing: the system ending must still identify who it is from/to (the engine replaces
  // {sender}/{recipient}). With author closing text the author's words are shown verbatim, never rewritten.
  const letterBody = closing
    ? user('ending.letter', 'ending.closingText', closing)
    : sys('ending.letter', explicitFrameText ?? '你说的这件小事，我一直记着。');
  const letter = `{recipient}：\n\n${letterBody}\n\n{sender}`;
  // Q01 occasion frame drives the opening period and the closing system frame.
  const finale = sys('ending.finale', FINALES[openingFrameId] ?? '给{recipient}，来自{sender}。');
  // Q28 sign-off frame: used as the letter body when the author wrote none; only when the author explicitly
  // picked Q28 AND wrote closing text does it become the gentle post-letter line.
  const letterDone = closing && explicitFrameText ? [{ speaker: 'sender', text: sys(`steps[${letterStepId}].done`, explicitFrameText) }] : null;
  // Q10 atmosphere: beats[*].lightingId (falling back to presentation) drives the final picture's
  // lighting/overlay/palette and the world generation input; the author's option picks the caption.
  const atmoId = plan.presentation?.atmosphereOptionId ?? null;
  const lightingId = beat.lightingId ?? plan.presentation?.lightingId ?? null;
  const rainFallback = atmoId === 'q10.rainy';
  const worldBase = rainFallback || !lightingId ? ATMOSPHERE_DEFAULT.world : LIGHTING_WORLD[lightingId] ?? ATMOSPHERE_DEFAULT.world;
  const world = { ...worldBase, source: rainFallback ? 'fallback:default_lighting' : atmoId ?? lightingId ?? 'default' };
  const caption = !rainFallback && ATMOSPHERE[atmoId] ? ATMOSPHERE[atmoId].caption : ATMOSPHERE_DEFAULT.caption;
  const endingArt = ENDING_ART[world.lighting] ?? ENDING_ART.default;
  const fromRecipient = beat.actorRole === 'recipient';
  const chapterGoal = sys('chapters[c1].goal', beat.actionId === 'walk_together' ? '走到终点，和{sender}并肩走完这一小段。' : beat.actionId === 'keepsake' ? '打开信封，读一读那件只有你们记得的事。' : fromRecipient ? '把那件东西递给{sender}，重温那天的小事。' : '接过那件东西，听{sender}把那句话说完。');
  chapterOne.goal = chapterGoal;
  const rawPlace = beat.placeLabel?.trim() || '';
  const timeLine = rawPlace
    ? [{ speaker: 'recipient', text: `${sys('steps[s01].lines.placePrefix', '便条角落记着那天的地点：')}${user('steps[s01].lines.place', 'beats[0].placeLabel', rawPlace)}${/[。！？!?…~～.]$/.test(rawPlace) ? '' : sys('steps[s01].lines.placeSuffix', '。')}` }]
    : [];
  const GENERIC_PROP = { 终点线: '并肩走过的那一小段', 饮料杯: '递到手里的一杯', 信封: '留给你的纪念卡' };
  const albumImages = plan.beats.map((b, i) => {
    const photo = albumPhotos[b.memoryId] ?? (plan.beats.length === 1 ? albumPhoto : null);
    const rawProp = b.propLabel?.trim() || '';
    const titleText = GENERIC_PROP[rawProp]
      ? sys(`album.images[${i}].title`, GENERIC_PROP[rawProp])
      : rawProp
        ? user(`album.images[${i}].title`, `beats[${i}].title`, rawProp)
        : sys(`album.images[${i}].title`, `第 ${i + 1} 幕回忆`);
    return photo
      ? { id: `memory_0${i + 1}`, theme: 'photo', title: titleText, caption: user(`album.images[${i}].caption`, `beats[${i}].photoCaption`, photo.caption || b.quote), src: photo.src }
      : { id: `memory_0${i + 1}`, theme: b.actionId === 'walk_together' ? 'track' : 'bench', title: `${titleText}（像素插画）`, caption: user(`album.images[${i}].caption`, `beats[${i}].quote`, b.quote) };
  });
  if (albumPhoto || Object.keys(albumPhotos).length) diagnostics.album = { kind: 'user-photo', count: albumImages.filter((x) => x.theme === 'photo').length };

  let scene;
  let stepOne;
  let chapterOneTitle;
  let multiSteps = null;
  let multiChapters = null;
  let multiStart = null;
  const multiReadQuotes = [];
  if (plan.beats.length > 1) {
    const cnCount = { 2: '两', 3: '三' }[plan.beats.length] ?? String(plan.beats.length);
    const handoffBeats = plan.beats.map((b, i) => ({ b, i })).filter((x) => x.b.actionId === 'handoff');
    const hasHandoff = handoffBeats.length > 0;
    const hasWalk = plan.beats.some((b) => b.actionId === 'walk_together');
    const hasKeepsake = plan.beats.some((b) => b.actionId === 'keepsake');
    // 交接物件按幕拆开：共用一个 drink_cup 时，第 1 幕放手后杯子会复位回同一个 cup_spot，
    // 第 2 幕玩家就站在杯子面前、提示却让人「往前走」，两幕不同名字也只能共用同一只杯子。
    const cupIdOf = new Map(handoffBeats.map(({ i }, n) => [i, `drink_cup_${n + 1}`]));
    const targetAt = (i) => (plan.beats[i].actionId === 'handoff' ? cupIdOf.get(i) : plan.beats[i].actionId === 'walk_together' ? 'finish_line' : 'envelope');
    const senderInitAnchor = hasHandoff && plan.beats[0]?.actionId !== 'walk_together' ? 'beat_receiver' : 'walk_companion';
    chapterOneTitle = `记忆路上的${cnCount}件事`;
    scene = {
      id: 'memory_path', name: chapterOneTitle, layout: 'memory_path', music: 'theme', exits: [],
      interactables: [
        { id: 'sender', kind: 'npc', character: 'sender', anchor: senderInitAnchor, label: '说话', idle: [{ speaker: 'sender', text: sys('sender.idle', '我们一件一件把它们走回来。') }] },
        ...handoffBeats.map(({ b }, n) => ({ id: `drink_cup_${n + 1}`, kind: 'object', anchor: `cup_spot_${n + 1}`, sprite: 'drink_cup', label: b.actorRole === 'recipient' ? '递给' : '接过', before: [{ speaker: 'recipient', text: '先把前一件小事走完，再过来这边吧。' }], idle: [{ speaker: 'recipient', text: sys(`drink_cup_${n + 1}.idle`, b.actorRole === 'recipient' ? '已经递到{sender}手里了。' : '已经好好接过来了。') }] })),
        ...(hasWalk ? [{ id: 'finish_line', kind: 'object', anchor: 'finish_line', sprite: 'finish_tape', label: '走完', before: [{ speaker: 'recipient', text: '先把前一件小事走完，再过来这边吧。' }], idle: [{ speaker: 'recipient', text: sys('finish_line.idle', '终点线就在前面。') }] }] : []),
        ...(hasKeepsake ? [{ id: 'envelope', kind: 'object', anchor: 'keepsake', sprite: 'letter_envelope', label: '打开', before: [{ speaker: 'recipient', text: '先把前一件小事走完，再过来这边吧。' }], idle: [{ speaker: 'recipient', text: sys('envelope.idle', '信封已经打开了。') }] }] : []),
        { id: 'photo_frame', kind: 'object', anchor: 'photo_frame', sprite: 'album_table', label: '看相册', idle: [{ speaker: 'recipient', text: sys('photo_frame.idle', '翻翻路上收好的回忆吧。') }], action: 'album' },
        { id: 'final_letter', kind: 'object', anchor: 'final_letter', sprite: 'letter_table', label: '读信', before: [{ speaker: 'recipient', text: `先把路上这${cnCount}件事都走完，再来读这封信吧。` }], idle: [{ speaker: 'recipient', text: '信纸压在桌角，折得很整齐。' }], action: 'ending' },
      ],
    };
    multiStart = { scene: 'memory_path', spawn: 'start' };
    multiChapters = [
      { id: 'c1', period: `${cnCount}件事`, title: chapterOneTitle, goal: sys('chapters[c1].goal', `沿着这条路，把我们记得的${cnCount}件小事一件件走回来。`) },
      { id: 'c2', period: '写给你', title: '结尾信', goal: '读完{sender}写给你的结尾信。' },
    ];
    const seenActions = new Map();
    const beatOrdinals = plan.beats.map((b) => {
      const n = (seenActions.get(b.actionId) || 0) + 1;
      seenActions.set(b.actionId, n);
      return n;
    });
    multiSteps = plan.beats.map((b, i) => {
      const stepId = `s${i + 1}`;
      const ord = beatOrdinals[i];
      const prop = beatProp(b);
      const bFromRecipient = b.actorRole === 'recipient';
      const bReveal = REVEAL_MODES.includes(b.revealAt) ? b.revealAt : 'after_action';
      const landing = bReveal === 'on_read' ? 's_final' : stepId;
      const qLines = paginate(b.quote).map((p, j) => ({ speaker: ROLE_SPEAKER.sender, text: user(`steps[${landing}].lines.quote[${j}]`, `beats[${i}].quote`, p) }));
      const pre = bReveal === 'on_enter' ? qLines : [];
      const post = bReveal === 'after_action' ? qLines : [];
      if (bReveal === 'on_read') multiReadQuotes.push(...qLines);
      const target = targetAt(i);
      const title = b.actionId === 'handoff'
        ? (bFromRecipient ? `把${prop}递给{sender}` : `接过${prop}`)
        : b.actionId === 'walk_together'
          ? `并肩走过${prop}`
          : `打开长椅旁的${prop}`;
      const openLine = beatOpenLine(b, ord, prop);
      const visualAction = b.actionId === 'handoff'
        ? { type: 'handoff', actor: b.actorRole, target: b.targetRole, prop: target, durationMs: 1500 }
        : b.actionId === 'walk_together'
          ? { type: 'walk_together', actor: b.actorRole === 'recipient' ? 'sender' : b.actorRole, target: b.targetRole === 'sender' ? 'recipient' : b.targetRole, destinationAnchor: 'walk_end', durationMs: 1800 }
          : { type: 'keepsake', prop: 'envelope', durationMs: 800 };
      const hint = beatHint(b, ord, prop, i > 0 && target === targetAt(i - 1));
      return {
        id: stepId, chapter: 'c1', scene: 'memory_path', title, hint,
        trigger: { type: 'interact', target }, visualAction, requires: i ? [`s${i}`] : undefined,
        lines: [...pre, { speaker: 'recipient', text: sys(`steps[${stepId}].lines.open`, openLine) }, ...post],
        reward: i === 0 ? ['note', `memory_0${i + 1}`] : [`memory_0${i + 1}`],
      };
    });
    multiSteps.push({ id: 's_final', chapter: 'c2', scene: 'memory_path', title: '读结尾信', hint: '信在路的尽头，走过去看看。',
      trigger: { type: 'interact', target: 'final_letter' }, requires: [`s${plan.beats.length}`], lines: [{ speaker: 'recipient', text: '信封上写着：给{recipient}。' }, ...multiReadQuotes],
      ...(letterDone ? { done: letterDone } : {}) });
    stepOne = multiSteps[0];
  } else if (beat.actionId === 'handoff') {
    chapterOneTitle = '校园入口 · 校门口';
    const propName = beat.propLabel ? escUser(beat.propLabel) : '这份心意';
    const isWarmProp = /[热暖温烫]/.test(`${beat.propLabel || ''} ${beat.quote || ''}`);
    scene = {
      id: 'campus_entry', name: '校园入口 · 校门口', layout: 'campus', music: 'theme', exits: [],
      interactables: [
        { id: 'sender', kind: 'npc', character: 'sender', anchor: 'entry_giver', label: '说话', idle: [{ speaker: 'sender', text: sys('sender.idle', fromRecipient ? '那天你递给我的时候，我记了很久。' : (isWarmProp ? '趁还暖着，快接过去吧。' : '特意带给你的，快接过去吧。')) }] },
        { id: 'drink_cup', kind: 'object', anchor: 'cup_spot', sprite: 'drink_cup', label: fromRecipient ? '递给' : '接过', idle: [{ speaker: 'recipient', text: sys('drink_cup.idle', fromRecipient ? '已经递到{sender}手里了。' : '已经好好接在手里了。') }] },
        { id: 'final_letter', kind: 'object', anchor: 'entry_walk_end', sprite: 'letter_table', label: '读信', before: [{ speaker: 'recipient', text: fromRecipient ? `先把${propName}递给{sender}吧。` : `先把${propName}接过来吧。` }], idle: [{ speaker: 'recipient', text: '信纸压在桌角，折得很整齐。' }], action: 'ending' },
      ],
    };
    stepOne = {
      id: 's01', chapter: 'c1', scene: 'campus_entry',
      title: fromRecipient ? `把${propName}递给{sender}` : `接过${propName}`,
      hint: fromRecipient ? `就在{sender}身旁，把${propName}递过去就行。` : `就在{sender}身旁，走过去接过${propName}。`,
      trigger: { type: 'interact', target: 'drink_cup' },
      visualAction: { type: 'handoff', actor: beat.actorRole, target: beat.targetRole, prop: 'drink_cup', durationMs: 1500 },
      lines: [...preQuotes, { speaker: 'recipient', text: sys('steps[s01].lines.open', fromRecipient ? `我像那天一样把${propName}递过去，{sender}接住的时候笑了笑。` : (isWarmProp ? `我像那天一样从{sender}手里接过${propName}，掌心还是暖的。` : `我像那天一样从{sender}手里接过${propName}，这件小事我一直记得。`)) }, ...postQuotes, ...timeLine], reward: ['note', 'memory_01'],
    };
  } else if (beat.actionId === 'walk_together') {
    chapterOneTitle = '操场 · 最后一小段';
    const trackProp = beatProp(beat);
    scene = {
      id: 'track', name: '操场 · 最后一小段', layout: 'track', music: 'theme', exits: [],
      interactables: [
        { id: 'sender', kind: 'npc', character: 'sender', anchor: 'walk_companion', label: '说话', idle: [{ speaker: 'sender', text: sys('sender.idle', '再走一小段吧。') }] },
        { id: 'finish_line', kind: 'object', anchor: 'finish_line', sprite: 'finish_tape', label: '走完', idle: [{ speaker: 'recipient', text: sys('finish_line.idle', '终点线就在前面。') }] },
        { id: 'final_letter', kind: 'object', anchor: 'track_letter', sprite: 'letter_table', label: '读信', before: [{ speaker: 'recipient', text: '先一起走完这一小段，再来读这封信吧。' }], idle: [{ speaker: 'recipient', text: '信放在跑道外侧的小桌上。' }], action: 'ending' },
      ],
    };
    stepOne = {
      id: 's01', chapter: 'c1', scene: 'track', title: `并肩走过${trackProp}`, hint: `走到${trackProp}旁，两个人会先靠拢再一起走完这一段。`,
      trigger: { type: 'interact', target: 'finish_line' },
      visualAction: { type: 'walk_together', actor: beat.actorRole === 'recipient' ? 'sender' : beat.actorRole, target: beat.targetRole === 'sender' ? 'recipient' : beat.targetRole, destinationAnchor: 'walk_end', durationMs: 1800 },
      lines: [...preQuotes, { speaker: 'recipient', text: sys('steps[s01].lines.open', `像那天一样，我们沿着跑道慢慢并肩走到了${trackProp}。`) }, ...postQuotes, { speaker: 'recipient', text: sys('steps[s01].lines.close', '脚步声叠在一起的时候，谁也没有先停下来。') }], reward: ['note', 'memory_01'],
    };
  } else if (beat.actionId === 'keepsake') {
    chapterOneTitle = '公园 · 长椅旁的信';
    const keepProp = beatProp(beat);
    scene = {
      id: 'park', name: '公园 · 长椅旁', layout: 'park', music: 'theme', exits: [],
      interactables: [
        { id: 'sender', kind: 'npc', character: 'sender', anchor: 'companion', label: '说话', idle: [{ speaker: 'sender', text: sys('sender.idle', '长椅旁边留了一样东西。') }] },
        { id: 'envelope', kind: 'object', anchor: 'keepsake', sprite: 'letter_envelope', label: '打开', idle: [{ speaker: 'recipient', text: sys('envelope.idle', '信封已经打开了。') }] },
        { id: 'final_letter', kind: 'object', anchor: 'letter_spot', sprite: 'letter_table', label: '读信', before: [{ speaker: 'recipient', text: '先看看长椅旁的信封吧。' }], idle: [{ speaker: 'recipient', text: '信纸叠得整整齐齐。' }], action: 'ending' },
      ],
    };
    stepOne = {
      id: 's01', chapter: 'c1', scene: 'park', title: `打开长椅旁的${keepProp}`, hint: `长椅右边就是${keepProp}，走过去看看。`,
      trigger: { type: 'interact', target: 'envelope' },
      visualAction: { type: 'keepsake', prop: 'envelope', durationMs: 800 },
      lines: [...preQuotes, { speaker: 'recipient', text: sys('steps[s01].lines.open', `长椅旁放着${keepProp}，上面留着那天的字迹。`) }, ...postQuotes, ...timeLine], reward: ['note', 'memory_01'],
    };
  } else {
    throw Object.assign(new Error(`unsupported action ${beat.actionId}`), { code: 'NEEDS_INPUT', fields: ['beat.actionId'] });
  }

  const story = {
    schemaVersion: 2,
    id: storyId,
    title: '给{recipient}的一段回忆',
    subtitle: '我记忆里的可爱的你',
    language: 'zh-CN',
    player: 'recipient',
    credits: '「我记忆里的可爱的你」· 回忆原话来自送礼人',
    start: multiStart ?? { scene: scene.id, spawn: beat.actionId === 'handoff' ? 'entry_start' : beat.actionId === 'walk_together' ? 'walk_start' : 'from_town' },
    characters: [
      { id: 'recipient', name: escUser(recipient), role: 'player', look: lookFor(catalog, rcTpl) },
      { id: 'sender', name: escUser(sender), role: 'companion', look: lookFor(catalog, scTpl) },
    ],
    chapters: multiChapters ?? [
      { id: 'c1', period: chapterOne.period, title: chapterOneTitle, goal: chapterOne.goal },
      chapterTwo,
    ],
    items: [{ id: 'note', name: '那天的便条', icon: 'note', desc: '{sender}留下的便条。' }],
    album: { slots: albumImages.length, images: albumImages },
    scenes: [scene],
    steps: multiSteps ?? [
      stepOne,
      { id: 's02', chapter: 'c2', scene: scene.id, title: '读结尾信', hint: scene.id === 'campus_entry' ? '信在校园入口东边的小桌上。' : scene.id === 'track' ? '信放在跑道外侧的小桌上。' : '信在池塘边的小桌上。',
        trigger: { type: 'interact', target: 'final_letter' }, requires: ['s01'], lines: [{ speaker: 'recipient', text: '信封上写着：给{recipient}。' }, ...readQuotes],
        ...(letterDone ? { done: letterDone } : {}) },
    ],
    minigames: {},
    ending: {
      letterTo: 'recipient', letterFrom: 'sender', letter,
      scenes: [{ bg: endingArt.bg, layers: [...endingArt.layers], caption: sys('ending.scenes[0]', caption) }],
      finale, afterEnding: ['album', 'title', 'restart'],
    },
  };
  // Hash the exact plan that produced this story; the full story digest is returned separately.
  diagnostics.planHash = hashPlan(plan);
  diagnostics.world = world;
  diagnostics.endingArt = { key: world.lighting, bg: endingArt.bg, layers: [...endingArt.layers], artPending: endingArt.artPending, source: world.source };
  // Legacy reveal honesty: on_enter keeps compiling as before (old frozen snapshots must read the same),
  // but the engine plays the visual action BEFORE any step lines, so the quote actually appears after
  // the action animation — never "on entering the scene". New forms no longer offer this option.
  if (plan.beats.some((b) => b.revealAt === 'on_enter')) diagnostics.revealNote = 'on_enter（一进入场景就显示原话）是旧选项：引擎先播动作再显示台词，原话实际在动作动画后出现，没有真正的进场揭示。新表单已移除该选项，旧草稿需改选并重新确认后才能生成新作品。';
  const contentHash = crypto.createHash('sha256').update(JSON.stringify(story)).digest('hex');
  return { story, diagnostics, contentHash, planHash: diagnostics.planHash, world };
}

function hashPlan(plan) {
  const canon = (v) => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(canon).join(',')}]` : `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return crypto.createHash('sha256').update(canon(plan), 'utf8').digest('hex');
}
