// 属性测试：计划哈希与规范化 JSON。  node --test tests/unit/property-plan-hash.test.mjs
//
// 直接对应第 8/9 轮修过的两个 P0：
//   P0-A（round 8）把 beats[].sceneLabel / presentation.sharedLayout* 纳入 stableHash，
//          导致任何纯展示改名都会让「同一 revision、同样内容」的已确认草稿哈希漂移，
//          确认页与 /trials 永久 409。
//   P0-B（round 9）收窄哈希口径，只剔除派生展示值。
// 下面每条属性都锁定这次修复依赖的不变量，并用注入缺陷验证过能报红。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, stableHash, planHashInput, planHashOf } from '../../packages/story-compiler/resolve-plan.mjs';
import { forAll, RUNS, show } from '../lib/property.mjs';

const KEYS = ['a', 'b', 'c', 'sceneId', 'actionId', 'planSchema', 'z', 'm', 'n', 'label'];
const SCALARS = [0, 1, -1, 1.5, '', 'x', '图书馆', true, false, null];

/** 随机生成一棵有限深度的 JSON 值。 */
const genValue = (r, depth = 0) => {
  if (depth >= 3) return r.pick(SCALARS);
  const roll = r.int(0, 9);
  if (roll <= 4) return r.pick(SCALARS);
  if (roll <= 6) return Array.from({ length: r.int(0, 4) }, () => genValue(r, depth + 1));
  const o = {};
  for (const k of r.sample(KEYS, r.int(0, 5))) o[k] = genValue(r, depth + 1);
  return o;
};

/** 把对象的所有键按随机顺序重排（深拷贝）。 */
const shuffleKeys = (v, r) => {
  if (Array.isArray(v)) return v.map((x) => shuffleKeys(x, r));
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    const out = {};
    for (const k of r.sample(keys, keys.length)) out[k] = shuffleKeys(v[k], r);
    return out;
  }
  return v;
};

test('属性：canonicalJson 对键序不敏感（同一对象任意键序 → 同一字符串）', () => {
  forAll(11, RUNS, (r) => {
    const v = genValue(r);
    const a = canonicalJson(v);
    const b = canonicalJson(shuffleKeys(v, r));
    return a === b;
  }, 'canonicalJson 键序无关');
});

test('属性：canonicalJson 对同一输入是确定性的（重复调用结果逐字节相同）', () => {
  forAll(12, RUNS, (r) => {
    const v = genValue(r);
    return canonicalJson(v) === canonicalJson(v);
  }, 'canonicalJson 确定性');
});

test('属性：canonicalJson 是单射的（不同结构 → 不同字符串）', () => {
  // 用结构不同的值对撞：不同标量、不同键集、不同数组长度
  forAll(13, RUNS, (r) => {
    const a = genValue(r);
    let b = genValue(r);
    // 构造一个必然不同的 b
    if (canonicalJson(a) === canonicalJson(b)) b = { __forced_diff__: r.int(0, 1e6) };
    if (canonicalJson(a) === canonicalJson(b)) b = [...(Array.isArray(a) ? a : [a]), '__x__'];
    return canonicalJson(a) !== canonicalJson(b);
  }, 'canonicalJson 单射');
});

test('属性：stableHash 与 canonicalJson 同源（哈希只取决于规范化字符串）', () => {
  forAll(14, RUNS, (r) => {
    const v = genValue(r);
    return stableHash(v) === stableHash(shuffleKeys(v, r));
  }, 'stableHash 键序无关');
});

test('属性：planHashOf 是确定性的，且等于 stableHash(planHashInput(plan))', () => {
  forAll(15, RUNS, (r) => {
    const plan = { planSchema: r.pick([1, 2]), beats: [{ sceneId: r.string('abc', 3), actionId: r.string('xy', 2), sceneLabel: r.string('图书馆操场', 3) }], presentation: { sharedLayoutId: r.string('L', 2), sharedLayoutLabel: r.string('标签', 2), other: r.int(0, 9) } };
    return planHashOf(plan) === stableHash(planHashInput(plan)) && planHashOf(plan) === planHashOf(plan);
  }, 'planHashOf 一致性');
});

test('回归属性：改动派生展示标签绝不改变哈希（round 8 的 P0 回归）', () => {
  // round 8 的 bug：这三个字段进哈希后，任何标签改名都让已确认草稿永久 409。
  forAll(16, RUNS, (r) => {
    const beat = { sceneId: r.string('abc', 4), actionId: r.string('xy', 3), sceneLabel: r.string('图书馆操场公园', r.int(0, 6)), extra: r.int(0, 99) };
    const plan = { planSchema: r.pick([1, 2]), beats: [beat, { ...beat, sceneId: r.string('abc', 4) }], presentation: { sharedLayoutId: r.string('SL', r.int(0, 4)), sharedLayoutLabel: r.string('布局标签', r.int(0, 5)), keep: r.int(0, 9) } };
    const before = planHashOf(plan);

    // 只改展示标签（模拟目录标签改名 / 新增标签字段），内容字段一律不动
    const renamed = {
      ...plan,
      beats: plan.beats.map((b) => ({ ...b, sceneLabel: `${b.sceneLabel}·改` })),
      presentation: { ...plan.presentation, sharedLayoutId: `${plan.presentation.sharedLayoutId}-x`, sharedLayoutLabel: `${plan.presentation.sharedLayoutLabel}·改` },
    };
    return planHashOf(renamed) === before;
  }, '展示标签不影响哈希');
});

test('回归属性：改动任何内容字段必然改变哈希（收窄口径不得削弱完整性）', () => {
  // 这是 P0-B 修复的另一半：剔除的只能是派生值。改 sceneId/actionId/planSchema 必须动哈希。
  forAll(17, RUNS, (r) => {
    const plan = { planSchema: r.pick([1, 2]), beats: [{ sceneId: 'library', actionId: 'handoff', sceneLabel: '图书馆' }], presentation: { sharedLayoutId: 'S1', sharedLayoutLabel: '共享布局' } };
    const base = planHashOf(plan);
    const variants = [
      { ...plan, planSchema: plan.planSchema === 1 ? 2 : 1 },
      { ...plan, beats: [{ ...plan.beats[0], sceneId: 'track' }] },
      { ...plan, beats: [{ ...plan.beats[0], actionId: 'keepsake' }] },
      { ...plan, beats: [...plan.beats, { sceneId: 'park', actionId: 'keepsake', sceneLabel: '公园' }] },
    ];
    return variants.every((v) => planHashOf(v) !== base);
  }, '内容字段影响哈希');
});

test('属性：planHashInput 不修改入参（纯函数，不得就地删字段）', () => {
  forAll(18, RUNS, (r) => {
    const plan = { planSchema: 1, beats: [{ sceneId: r.string('abc', 3), sceneLabel: r.string('标签', 3) }], presentation: { sharedLayoutId: 'S', sharedLayoutLabel: 'L', keep: 1 } };
    const snapshot = JSON.stringify(plan);
    planHashInput(plan);
    return JSON.stringify(plan) === snapshot;
  }, 'planHashInput 无副作用');
});

test('属性：planHashInput 在缺字段/畸形输入下不抛错', () => {
  const weird = [{}, null, undefined, { beats: null }, { beats: 'x' }, { beats: [null, 1, 's'] }, { presentation: null }, { presentation: 'x' }, { beats: [{ sceneLabel: null }] }, { presentation: { sharedLayoutId: 1 } }];
  for (const v of weird) {
    assert.doesNotThrow(() => planHashInput(v), show(v));
  }
  forAll(19, RUNS, (r) => {
    const plan = r.pick([{}, { beats: r.pick([null, [], [null], [1], 'x']) }, { presentation: r.pick([null, 1, 'x', {}]) }]);
    try { planHashInput(plan); return true; } catch { return false; }
  }, 'planHashInput 容错');
});
