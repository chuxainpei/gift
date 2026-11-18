// Answer-to-game plan resolver.
// Pure, deterministic and deliberately small: only author-confirmed facts choose a recipe.
// Question answers may change framing, atmosphere, candidates or the ending, never a private fact.
import { createHash } from 'node:crypto';
import { QUESTION_BANK, isGenericText } from '../gift-contract/index.mjs';
import { SCENES as COMBO_SCENES } from '../gift-contract/answer-combos.mjs';

export const PLAN_SCHEMA = 1;
export const ANSWER_MAPPING_VERSION = 'answer-map/1';
export const ANSWER_COMPILER_VERSION = 'answer-compiler/1';
export const ANSWER_TEMPLATE_VERSION = 'pls-gift-1.1.0';
export const ANSWER_FLOW_VERSION = 'answer_to_game_v1';
export const QUICK_QUESTION_IDS = ['Q01', 'Q10', 'Q16', 'Q28'];
// Questions whose preferences have no implemented game effect: answered ones are reported as
// unsupported (with a capability reason), never packaged as applied.
export const UNIMPLEMENTED_EFFECT_QUESTIONS = ['Q07', 'Q09', 'Q11', 'Q15', 'Q18', 'Q19', 'Q20', 'Q22', 'Q26', 'Q30'];

const ROLES = ['sender', 'recipient'];
const LIGHTING = {
  'q10.sunny': { id: 'day', label: '晴天白昼', applied: true },
  'q10.dusk': { id: 'dusk', label: '傍晚', applied: true },
  'q10.night_lights': { id: 'night', label: '夜晚灯光', applied: true },
  'q10.rainy': { id: 'dusk', label: '默认光照（雨景未就绪）', applied: false, fallback: 'default_lighting' },
  'q10.any_pretty': { id: 'dusk', label: '系统选择的好看光线', applied: true },
};
const OPENING_FRAMES = {
  'q01.birthday': { id: 'frame_birthday', label: '生日封套' },
  'q01.anniversary': { id: 'frame_anniversary', label: '纪念日封套' },
  'q01.confession': { id: 'frame_confession', label: '表白封套' },
  'q01.graduation_reunion': { id: 'frame_reunion', label: '重逢或毕业的通用封套' },
  'q01.no_reason': { id: 'frame_everyday', label: '没有特别原因的平常封套' },
};
const ENDING_FRAMES = {
  'q28.thanks': { id: 'frame_thanks', text: '谢谢你，让这些小事有了位置。' },
  'q28.like_you_now': { id: 'frame_like_now', text: '我喜欢现在的你，也喜欢记得这些事的自己。' },
  'q28.future': { id: 'frame_future', text: '往后的日子，我们慢慢走。' },
  'q28.im_here': { id: 'frame_here', text: '辛苦了，我在。' },
  'q28.happy_today': { id: 'frame_happy', text: '祝你今天也开心。' },
};
const PROP_CATEGORY = { drink_cup: 'q16.snack' };
const RECIPES = {
  campus_entry: {
    handoff: {
      recipeId: 'drink_handoff', recipeVersion: 1, sceneId: 'campus_entry', actionId: 'handoff',
      props: ['drink_cup'], supportsRain: false,
    },
  },
  neutral_mailbox: {
    keepsake: {
      recipeId: 'keepsake_card', recipeVersion: 1, sceneId: 'neutral_mailbox', actionId: 'keepsake',
      props: ['letter_envelope'], supportsRain: true,
    },
  },
  campus_track: {
    walk_together: {
      recipeId: 'walk_together', recipeVersion: 1, sceneId: 'campus_track', actionId: 'walk_together',
      props: ['finish_flag'], supportsRain: true,
    },
  },
};
const PROP_LABELS = { drink_cup: '饮料杯', letter_envelope: '信封', finish_flag: '终点线' };
// Author-confirmed memory location labels (facts[].sceneId / fact.sceneId): shown per beat on the
// review page next to the raw id. Labels come from the same combo catalog the form dropdowns use
// (packages/gift-contract/answer-combos.mjs), so form and review page never disagree.
const SCENE_LABELS = Object.fromEntries(COMBO_SCENES.map((s) => [s.sceneId, s.sceneLabel]));
// The stage the compiled gift actually uses (compile-answer-plan.mjs): a multi-beat plan always shares
// ONE memory_path layout no matter which locations each beat confirmed; a single beat maps by action.
const sharedLayoutMulti = (cn) => ({ id: 'memory_path', label: `记忆路上的${cn}件事` });
const SINGLE_LAYOUT = {
  handoff: { id: 'campus_entry', label: '校园入口 · 宿舍门口' },
  walk_together: { id: 'track', label: '操场 · 最后一小段' },
  keepsake: { id: 'park', label: '公园 · 长椅旁' },
};
// Only reveal modes the engine can actually deliver. on_enter stays readable for already-produced
// gifts (compile keeps its legacy branch) but is no longer selectable: main.ts plays the visual action
// BEFORE any step lines, so "quote on entering the scene" has no trigger and can never happen.
const REVEAL_DELIVERABLE = ['after_action', 'on_read'];

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}
export function stableHash(value) {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

/**
 * The hash input of a plan: a shallow copy with the three PURE DISPLAY labels removed.
 *
 * Why this does not weaken integrity:
 * - `beats[].sceneLabel` is only `SCENE_LABELS[sceneId]` (a lookup table in answer-combos.mjs),
 *   `presentation.sharedLayoutId/Label` are only a function of `multi` and `beats[0].actionId`.
 * - All three are therefore derivable from fields that DO stay in the hash (`sceneId`, `actionId`,
 *   `multi` via `planSchema`). Any real content change still moves the hash through those fields:
 *   change the location and `sceneId` changes, change the action and `actionId` changes, change the
 *   number of beats and `planSchema`/`beats` change.
 * - What is excluded is labelled display text (a rename of a catalog label, or adding a label field
 *   like round 8 did), never content. Round 8 added exactly these three labels to `stableHash(plan)`,
 *   which silently invalidated every plan confirmed on round 7 (same revision, same content, new hash),
 *   so the review page and `/trials` both answered 409 forever. Hashing the derived-only fields would
 *   keep re-breaking every confirmed draft on any cosmetic label change.
 * - The plan object returned by `resolveAnswerPlan` is still COMPLETE (labels included) so the review
 *   page can render them; only the hash input is narrowed.
 */
export function planHashInput(plan) {
  const out = { ...plan };
  if (out.presentation && typeof out.presentation === 'object') {
    const { sharedLayoutId, sharedLayoutLabel, ...presentation } = out.presentation;
    out.presentation = presentation;
  }
  if (Array.isArray(out.beats)) out.beats = out.beats.map((beat) => {
    if (!beat || typeof beat !== 'object') return beat;
    const { sceneLabel, ...rest } = beat;
    return rest;
  });
  return out;
}

export function planHashOf(plan) {
  return stableHash(planHashInput(plan));
}

function answerMap(draft) {
  const map = new Map();
  for (const a of Array.isArray(draft.answers) ? draft.answers : []) map.set(a.questionId, a);
  return map;
}
function singleOption(answer) {
  if (!answer || answer.state !== 'answered') return null;
  if (typeof answer.value === 'string') return answer.value;
  if (answer.value && typeof answer.value === 'object' && typeof answer.value.optionId === 'string') return answer.value.optionId;
  return Array.isArray(answer.value) && answer.value.length === 1 ? answer.value[0] : null;
}
function multiOptions(answer) {
  if (!answer || answer.state !== 'answered') return [];
  const raw = Array.isArray(answer.value) ? answer.value : answer.value != null ? [answer.value] : [];
  return raw.map((v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.optionId ?? '') : '')).filter(Boolean);
}
function confirmedOptionIds(draft, opts) {
  const list = [...(Array.isArray(draft.exclusionConfirmations) ? draft.exclusionConfirmations : []),
    ...(Array.isArray(opts.exclusionConfirmations) ? opts.exclusionConfirmations : [])];
  return new Set(list.map((v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.optionId ?? '') : '')).filter(Boolean));
}
function effect(questionId, optionId, status, target, reasonCode, memoryId = null, extra = {}) {
  return { questionId, optionIds: optionId ? [optionId] : [], status, target, reasonCode, memoryId, ...extra };
}
function blocker(code, field, message, { alternatives = [], memoryId = 'm01' } = {}) {
  return { code, field, message, memoryId, alternatives };
}

/**
 * Resolve one or more author-confirmed scenes.
 * @param {object} draft persisted draft (flowVersion must be answer_to_game_v1)
 * @param {{questionBank?:object}} [opts]
 */
export function resolveAnswerPlan(draft, opts = {}) {
  const questionBank = opts.questionBank ?? QUESTION_BANK;
  const answers = answerMap(draft);
  const names = draft.names ?? {};
  const rawFacts = Array.isArray(draft.facts) && draft.facts.length ? draft.facts.slice(0, 3) : [draft.fact && typeof draft.fact === 'object' ? draft.fact : {}];
  const multi = rawFacts.length > 1;
  const cnCount = { 2: '两', 3: '三' }[rawFacts.length] ?? String(rawFacts.length);
  const effects = [];
  const blockers = [];
  const authorChecks = [];
  const allFallbacks = [];
  const optionsById = new Map();
  for (const q of questionBank.questions) for (const o of q.options) optionsById.set(o.id, { q, o });

  for (const qid of QUICK_QUESTION_IDS) {
    const a = answers.get(qid);
    const oid = singleOption(a);
    if (!oid) {
      // Optional fast-track questions never block: skipped/unanswered is advisory only.
      effects.push(effect(qid, null, 'advisory', `answers.${qid}`, 'OPTIONAL_QUESTION_SKIPPED'));
      continue;
    }
    const found = optionsById.get(oid);
    if (!found || found.q.id !== qid) {
      effects.push(effect(qid, oid, 'excluded', `answers.${qid}`, 'OPTION_NOT_IN_QUESTION'));
      blockers.push(blocker('ANSWER_INVALID', `answers.${qid}`, '这个选项不属于该题，请重新选择。'));
    }
  }

  const q01 = singleOption(answers.get('Q01'));
  const q10 = singleOption(answers.get('Q10'));
  const q16 = singleOption(answers.get('Q16'));
  const q28 = singleOption(answers.get('Q28'));
  const opening = OPENING_FRAMES[q01];
  const endingFrame = ENDING_FRAMES[q28];
  const light = LIGHTING[q10];

  if (q01 && !opening) blockers.push(blocker('ANSWER_INVALID', 'answers.Q01', '开场封套选项不可用。'));
  if (q28 && !endingFrame) blockers.push(blocker('ANSWER_INVALID', 'answers.Q28', '结尾意图选项不可用。'));
  if (q01 && opening) {
    // Q01 honestly reports ONLY where it really lands in the compiled story. Single-beat stories use it
    // for the opening chapter period and the closing finale; multi-beat stories keep a fixed first
    // chapter (「记忆路上的三件事」) so there Q01 reaches the ending finale alone.
    if (multi) {
      effects.push(effect('Q01', q01, 'applied', 'ending.finale', 'SYSTEM_FRAME_ONLY', null, {
        storyTarget: 'story.ending.finale', scope: 'ending_only',
        capabilityReason: `多幕成品的首章固定是「记忆路上的${cnCount}件事」，Q01 只改变结尾落款句；开场与首章不受影响。`,
      }));
    } else {
      effects.push(effect('Q01', q01, 'applied', 'presentation.openingFrameId', 'SYSTEM_FRAME_ONLY', null, { storyTarget: 'story.chapters[0].period+story.ending.finale', scope: 'opening+ending' }));
    }
  }
  if (q28 && endingFrame) effects.push(effect('Q28', q28, 'applied', 'ending.frameId', 'ENDING_FRAME_ONLY', null, { storyTarget: 'story.ending.letter+story.steps[letterStep].done' }));

  let lightingId = null;
  let lightingLabel = null;
  if (q10 && light) {
    const acceptedEverywhere = !light.fallback || rawFacts.every((fact, i) => {
      const mid = String(fact.memoryId ?? `m0${i + 1}`);
      return (fact.acceptedFallbacks ?? []).some((f) => f.code === 'ATMOSPHERE_UNSUPPORTED' && f.choice === light.fallback && String(f.memoryId ?? mid) === mid);
    });
    if (light.fallback && !acceptedEverywhere) {
      // Selected but unimplemented: say so honestly instead of pretending it is applied.
      effects.push(effect('Q10', q10, 'unsupported', 'beats[*].lightingId', 'ATMOSPHERE_FALLBACK_REQUIRED', multi ? null : 'm01', {
        capabilityReason: '雨景素材还没有通过验收，雨景画面暂不支持；改用默认光照需要你逐幕明确接受。',
      }));
      blockers.push(blocker('ATMOSPHERE_FALLBACK_REQUIRED', multi ? 'facts[].acceptedFallbacks' : 'fact.acceptedFallbacks', '雨景还没有通过验收的素材。可以改用默认光照，但需要每幕明确接受；不会自动加伞。', {
        alternatives: [{ value: 'default_lighting', label: '改用默认光照，不添加雨或伞' }],
      }));
    } else {
      lightingId = light.id;
      lightingLabel = light.label;
      if (light.applied === false) {
        effects.push(effect('Q10', q10, 'unsupported', 'beats[*].lightingId', 'FALLBACK_ACCEPTED_DEFAULT_LIGHTING', multi ? null : 'm01', {
          capabilityReason: '雨景素材还没有通过验收，雨景画面暂不支持；已按你接受的替代改用默认光照。',
          storyTarget: 'story.ending.scenes[0].caption+world',
        }));
      } else {
        effects.push(effect('Q10', q10, 'applied', 'beats[*].lightingId', light.fallback ? 'FALLBACK_ACCEPTED_DEFAULT_LIGHTING' : 'VERIFIED_LIGHTING', multi ? null : 'm01', {
          storyTarget: 'story.ending.scenes[0].caption+world',
        }));
      }
    }
  }

  if (!names.sender || !String(names.sender).trim()) blockers.push(blocker('SENDER_REQUIRED', 'names.sender', '请填写你的称呼。'));
  if (!names.recipient || !String(names.recipient).trim()) blockers.push(blocker('RECIPIENT_REQUIRED', 'names.recipient', '请填写收礼人的称呼。'));

  // Q29 exclusions are hard constraints the machine cannot verify: they become required author checks.
  // Until the author confirms each item one by one the plan is NOT READY_TO_CONFIRM — confirm/publish is
  // refused, and the gate consumes result.authorChecks / result.constraints (for r07-auth-idem's publish
  // threshold). Only per-item confirmations count (draft.exclusionConfirmations / opts.exclusionConfirmations,
  // optionIds); a blanket acknowledgement never substitutes for the per-item records.
  const q29Ids = multiOptions(answers.get('Q29'));
  if (q29Ids.length) {
    const confirmedIds = confirmedOptionIds(draft, opts);
    for (const oid of q29Ids) {
      const found = optionsById.get(oid);
      if (!found || found.q.id !== 'Q29') {
        effects.push(effect('Q29', oid, 'excluded', 'answers.Q29', 'OPTION_NOT_IN_QUESTION'));
        blockers.push(blocker('ANSWER_INVALID', 'answers.Q29', '这个排除选项不属于该题，请重新选择。'));
        continue;
      }
      const label = String(found.o.label ?? oid);
      const ok = confirmedIds.has(oid);
      authorChecks.push({
        checkId: oid,
        questionId: 'Q29',
        optionId: oid,
        label,
        kind: 'exclusion',
        required: true,
        machineVerified: false,
        verification: 'author_only',
        reasonCode: 'MACHINE_VERIFICATION_UNAVAILABLE',
        capabilityReason: `机器不能自动识别「${label}」是否出现在原话、照片或署名里，需要你逐项核对确认。`,
        status: ok ? 'confirmed' : 'pending_author',
        confirmed: ok,
        confirmedBy: ok ? 'items' : null,
        field: `exclusionConfirmations[${oid}]`,
      });
      effects.push(effect('Q29', oid, ok ? 'excluded' : 'pending_author', `authorChecks[${oid}]`, ok ? 'EXCLUSION_CONFIRMED_BY_AUTHOR' : 'EXCLUSION_AUTHOR_CHECK_REQUIRED', null, {
        capabilityReason: `「${label}」只能由你本人核对确认，系统不会假装已自动识别。`,
      }));
      if (!ok) blockers.push(blocker('AUTHOR_CHECK_REQUIRED', `exclusionConfirmations[${oid}]`, `「${label}」需要你逐项核对确认：确认内容里没有出现后，计划才能确认和发布。机器不能自动识别这一项。`, { memoryId: null }));
    }
  }

  const beats = rawFacts.map((fact, i) => {
    const memoryId = String(fact.memoryId ?? `m0${i + 1}`);
    // Shortest path: names + one confirmed private detail is enough for the neutral keepsake card.
    // When the author picked no scene/action at all, the system fills the keepsake recipe explicitly (never silently rewrites a chosen combination).
    const shortPath = !String(fact.sceneId ?? '').trim() && !String(fact.actionId ?? '').trim();
    const sceneId = shortPath ? 'neutral_mailbox' : String(fact.sceneId ?? '');
    const actionId = shortPath ? 'keepsake' : String(fact.actionId ?? '');
    const recipe = RECIPES[sceneId]?.[actionId];
    const propId = String(fact.propId ?? '').trim() || (shortPath ? 'letter_envelope' : '');
    const propLabel = String(fact.propLabel ?? '').trim() || PROP_LABELS[propId] || '';
    const quote = String(fact.quote ?? '');
    const revealAt = String(fact.revealAt ?? 'after_action');
    const fallbackList = Array.isArray(fact.acceptedFallbacks) ? fact.acceptedFallbacks : [];
    const fieldRoot = multi ? `facts[${i}]` : 'fact';
    for (const f of fallbackList) allFallbacks.push({ ...f, memoryId: String(f.memoryId ?? memoryId) });

    if (!REVEAL_DELIVERABLE.includes(revealAt)) {
      // 「一进入场景就显示原话」(on_enter) has no engine trigger: main.ts plays the visual action before
      // any step lines. Old drafts carrying it must re-pick a deliverable mode and re-confirm before any
      // new generation; already-produced gifts keep their existing read behaviour (compile keeps the
      // legacy on_enter branch for old frozen snapshots).
      effects.push(effect('M', revealAt, 'unsupported', `${fieldRoot}.revealAt`, 'REVEAL_UNAVAILABLE', memoryId, {
        capabilityReason: '「一进入场景就显示原话」当前引擎没有对应触发（互动流程先播动作再显示台词）。请改选「动作之后显示原话」或「读信时才显示原话」，重新确认后再生成；已生成成品的读取不受影响。',
      }));
      blockers.push(blocker('REVEAL_UNAVAILABLE', `${fieldRoot}.revealAt`, '「一进入场景就显示原话」当前引擎无对应触发，改选并重新确认前不能生成。请改选「动作之后显示原话」或「读信时才显示原话」。', {
        memoryId,
        alternatives: [{ value: 'after_action', label: '动作之后显示原话' }, { value: 'on_read', label: '读信时才显示原话' }],
      }));
    }

    if (!quote.trim()) blockers.push(blocker('QUOTE_REQUIRED', `${fieldRoot}.quote`, `第 ${i + 1} 幕还缺原话。`, { memoryId }));
    else if (isGenericText(quote, [names.sender, names.recipient])) blockers.push(blocker('PRIVATE_DETAIL_REQUIRED', `${fieldRoot}.quote`, `第 ${i + 1} 幕还需要一件只有你们记得的具体细节。`, { memoryId }));

    // Handoff/walk direction needs explicit roles; the neutral keepsake card only shows the confirmed quote.
    const rolesOptional = recipe?.actionId === 'keepsake';
    const actorOk = ROLES.includes(fact.actorRole);
    const targetOk = ROLES.includes(fact.targetRole);
    if (!rolesOptional && !actorOk) blockers.push(blocker('ACTOR_REQUIRED', `${fieldRoot}.actorRole`, `请选择第 ${i + 1} 幕是谁做了这个动作。`, { memoryId }));
    if (!rolesOptional && !targetOk) blockers.push(blocker('TARGET_REQUIRED', `${fieldRoot}.targetRole`, `请选择第 ${i + 1} 幕动作交到谁那里。`, { memoryId }));
    if (actorOk && targetOk && fact.actorRole === fact.targetRole) blockers.push(blocker('ROLE_CONFLICT', `${fieldRoot}.targetRole`, `第 ${i + 1} 幕发起者和接受者不能是同一个人。`, { memoryId }));
    if (fact.approvedForGift !== true) blockers.push(blocker('CONFIRMATION_REQUIRED', `${fieldRoot}.approvedForGift`, `请确认第 ${i + 1} 幕这件事真的发生过并允许放进礼物。`, { memoryId }));

    if (shortPath) effects.push(effect('M', null, 'applied', `beats[${i}].recipeId`, 'KEEPSAKE_SHORT_PATH', memoryId, { storyTarget: `beats[${i}].recipeId` }));
    if (!recipe) {
      effects.push(effect('M', null, 'unsupported', `beats[${i}].recipeId`, 'UNSUPPORTED_COMBINATION', memoryId));
      blockers.push(blocker('UNSUPPORTED_COMBINATION', `${fieldRoot}.sceneId`, `第 ${i + 1} 幕地点和动作还没有经过验收。可以换成中性的信件纪念卡。`, {
        memoryId,
        alternatives: [{ sceneId: 'neutral_mailbox', actionId: 'keepsake', propId: 'letter_envelope', label: '改用纪念卡，只展示确认过的原话' }],
      }));
    } else if (!recipe.props.includes(propId)) {
      effects.push(effect('M', null, 'unsupported', `beats[${i}].propId`, 'PROP_NOT_SUPPORTED', memoryId));
      blockers.push(blocker('PROP_NOT_SUPPORTED', `${fieldRoot}.propId`, `第 ${i + 1} 幕道具还没有和该动作一起验收。`, {
        memoryId,
        alternatives: recipe.props.map((id) => ({ propId: id, label: PROP_LABELS[id] })),
      }));
    }

    if (q16) {
      if (recipe && PROP_CATEGORY[propId] && PROP_CATEGORY[propId] === q16) effects.push(effect('Q16', q16, 'applied', `beats[${i}].propId`, 'PROP_CATEGORY_MATCH', memoryId, { storyTarget: `story.scenes.interactables(${propId})` }));
      else if (recipe && PROP_CATEGORY[propId]) effects.push(effect('Q16', q16, 'advisory', `beats[${i}].propId`, 'AUTHOR_CONFIRMED_PROP_WINS', memoryId, { capabilityReason: '你确认的道具优先于题目建议，故事按你确认的道具呈现。' }));
      else effects.push(effect('Q16', q16, 'unsupported', `beats[${i}].propId`, 'PROP_CATEGORY_NOT_IMPLEMENTED', memoryId, { capabilityReason: '这类道具的专属玩法还没有实现，只按你确认的道具呈现，不会编造新效果。' }));
    }

    return {
      memoryId,
      sourceRef: { kind: 'author_form', field: multi ? `facts[${i}].quote` : 'fact.quote' },
      factType: 'author_confirmed_memory',
      quote,
      recipeId: recipe?.recipeId ?? null,
      recipeVersion: recipe?.recipeVersion ?? null,
      sceneId: sceneId || null,
      actionId: actionId || null,
      actorRole: ROLES.includes(fact.actorRole) ? fact.actorRole : null,
      targetRole: ROLES.includes(fact.targetRole) ? fact.targetRole : null,
      propId: propId || null,
      propLabel,
      sceneLabel: SCENE_LABELS[sceneId] || '',
      lightingId: lightingId ?? null,
      revealAt,
      photoAssetId: fact.photoAssetId || null,
    };
  });

  // Effects for additional answers are explicit, never silently dropped.
  for (const [qid, a] of answers) {
    if (QUICK_QUESTION_IDS.includes(qid) || qid === 'Q29') continue;
    const oid = singleOption(a);
    if (UNIMPLEMENTED_EFFECT_QUESTIONS.includes(qid) && oid) {
      // Selected but unimplemented: report it honestly instead of packaging it as applied.
      effects.push(effect(qid, oid, 'unsupported', `answers.${qid}`, 'EFFECT_NOT_IMPLEMENTED', a.memoryId || null, {
        capabilityReason: '这道题的偏好暂没有对应的游戏效果，如实标为暂不支持，不会包装成已应用。',
      }));
      continue;
    }
    effects.push(effect(qid, oid, 'advisory', multi ? 'draft.answers' : 'unused.one_scene_flow', multi ? 'NOT_APPLIED_IN_MULTI_BEAT_SCHEMA1' : 'NOT_APPLIED_IN_ONE_SCENE_FLOW', a.memoryId || null, {
      capabilityReason: '这道题的答案暂时只做建议展示，还没有对应的游戏效果。',
    }));
  }

  const closingText = String(rawFacts.at(-1)?.closingText ?? '');
  // The compiled stage is NOT the author-confirmed per-beat location: multi-beat stories share one
  // memory_path layout, single-beat stories map by action. Exposed on the review page as 成品布景.
  const sharedLayout = multi ? sharedLayoutMulti(cnCount) : SINGLE_LAYOUT[beats[0]?.actionId] ?? SINGLE_LAYOUT.keepsake;
  const plan = {
    planSchema: multi ? 2 : PLAN_SCHEMA,
    flowVersion: ANSWER_FLOW_VERSION,
    draftRevision: Number(draft.revision ?? 0),
    answerMappingVersion: multi ? 'answer-map/2' : ANSWER_MAPPING_VERSION,
    questionBankVersion: questionBank.bankVersion,
    catalogVersion: String(opts.catalogVersion ?? draft.route?.catalogVersion ?? ''),
    compilerVersion: ANSWER_COMPILER_VERSION,
    templateVersion: draft.answerTemplateVersion ?? ANSWER_TEMPLATE_VERSION,
    buildState: 'plan_only',
    names: { sender: String(names.sender ?? ''), recipient: String(names.recipient ?? '') },
    presentation: {
      openingFrameId: opening?.id ?? null,
      openingFrameLabel: opening?.label ?? null,
      lightingId: lightingId ?? null,
      lightingLabel: lightingLabel ?? null,
      atmosphereOptionId: q10 ?? null,
      sharedLayoutId: sharedLayout.id,
      sharedLayoutLabel: sharedLayout.label,
    },
    beats,
    ending: {
      frameId: endingFrame?.id ?? null,
      systemText: endingFrame?.text ?? null,
      closingText,
    },
    delivery: { mode: 'author_manual', automaticSend: false },
    assetRefs: beats.filter((b) => b.photoAssetId).map((b) => ({ assetId: b.photoAssetId, memoryId: b.memoryId, purpose: 'memory_photo' })),
    acceptedFallbacks: allFallbacks,
  };

  return {
    status: blockers.length ? 'NEEDS_INPUT' : 'READY_TO_CONFIRM',
    plan,
    planHash: planHashOf(plan),
    answerEffects: effects,
    authorChecks,
    // Machine-readable gate for the API confirm/publish threshold (r07-auth-idem): every exclusion
    // must be author-confirmed one by one before the plan may be confirmed or published.
    constraints: {
      exclusions: q29Ids,
      requiredAuthorChecks: authorChecks.map((c) => c.checkId),
      unconfirmed: authorChecks.filter((c) => !c.confirmed).map((c) => c.checkId),
      allConfirmed: authorChecks.every((c) => c.confirmed),
      machineVerified: false,
    },
    blockers,
  };
}

export function isAnswerToGameDraft(draft) {
  return draft?.flowVersion === ANSWER_FLOW_VERSION;
}
