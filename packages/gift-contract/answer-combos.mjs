// answer-combos/1 — 已验收的「地点 × 动作 × 道具」组合目录。
// 这是作者网页表单（GET /catalog → answerCombos）与 API 校验（apps/api/src/api.mjs）的唯一取数来源。
// 范围对齐 packages/story-compiler/resolve-plan.mjs 的 RECIPES（drink_handoff / keepsake_card / walk_together），
// 本轮把 walk_together（操场同行）开放到作者网页——引擎已验证可玩。
// 纯数据模块：零依赖、可被浏览器与 Node 同时 import；新增组合只改这里，resolve-plan 的配方是语义真源。

export const ANSWER_COMBOS = [
  {
    sceneId: 'campus_entry', sceneLabel: '校门口',
    actionId: 'handoff', actionLabel: '递上一杯',
    propId: 'drink_cup', propLabel: '饮料杯',
    recipeId: 'drink_handoff', recipeVersion: 1,
    label: '校门口 · 递上一杯 · 饮料杯',
  },
  {
    sceneId: 'neutral_mailbox', sceneLabel: '信箱旁',
    actionId: 'keepsake', actionLabel: '留下纪念卡',
    propId: 'letter_envelope', propLabel: '信封',
    recipeId: 'keepsake_card', recipeVersion: 1,
    label: '信箱旁 · 留下纪念卡 · 信封',
  },
  {
    sceneId: 'campus_track', sceneLabel: '操场跑道',
    actionId: 'walk_together', actionLabel: '操场同行',
    propId: 'finish_flag', propLabel: '终点线',
    recipeId: 'walk_together', recipeVersion: 1,
    label: '操场跑道 · 操场同行 · 终点线',
  },
];

/** 每个地点一条（含中文 sceneLabel），按目录顺序返回。 */
export const SCENES = [...new Map(ANSWER_COMBOS.map((c) => [c.sceneId, { sceneId: c.sceneId, sceneLabel: c.sceneLabel }])).values()];

/**
 * 网页表单消费的嵌套形态（GET /catalog → answerCombos 原样下发）：
 * [{ sceneId, sceneLabel, actions: [{ actionId, actionLabel, props: [{ propId, propLabel }] }] }]
 * 与 apps/web/public/js/answer-to-game.js 的 combosFromCatalog 约定一致。
 */
export const ANSWER_COMBO_TREE = SCENES.map(({ sceneId, sceneLabel }) => ({
  sceneId, sceneLabel,
  actions: actionsFor(sceneId).map((a) => ({
    actionId: a.actionId, actionLabel: a.actionLabel,
    props: propsFor(sceneId, a.actionId).map((p) => ({ propId: p.propId, propLabel: p.propLabel })),
  })),
}));

/** 该地点已验收的动作（去重，含 actionLabel）。 */
export function actionsFor(sceneId) {
  return [...new Map(ANSWER_COMBOS.filter((c) => c.sceneId === sceneId).map((c) => [c.actionId, c])).values()];
}

/** 该地点（可再按动作收窄）已验收的道具（含 propLabel）。 */
export function propsFor(sceneId, actionId = null) {
  return ANSWER_COMBOS.filter((c) => c.sceneId === sceneId && (actionId == null || c.actionId === actionId));
}

/** 地点是否在目录内。 */
export function hasScene(sceneId) {
  return ANSWER_COMBOS.some((c) => c.sceneId === sceneId);
}

/** 动作是否在该地点验收过。 */
export function hasAction(sceneId, actionId) {
  return ANSWER_COMBOS.some((c) => c.sceneId === sceneId && c.actionId === actionId);
}

/** 道具是否与该地点的动作一起验收过。 */
export function hasProp(sceneId, actionId, propId) {
  return ANSWER_COMBOS.some((c) => c.sceneId === sceneId && c.actionId === actionId && c.propId === propId);
}
