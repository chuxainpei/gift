// 属性测试的最小工具：可复现的伪随机生成器 + 常用组合子。零依赖。
//
// 每个属性测试都用固定种子，失败时打印种子与最小反例，可原样复现。
// 用法：node --test tests/unit/property-*.test.mjs

/** mulberry32：32 位可复现 PRNG，同一种子必得同一序列。 */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)); // 闭区间
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.bool = (p = 0.5) => next() < p;
  next.chance = (p) => next() < p;
  /** 从字符集生成 len 长度的串 */
  next.string = (chars, len) => { let s = ''; for (let i = 0; i < len; i += 1) s += chars[Math.floor(next() * chars.length)]; return s; };
  /** 从数组里取 n 个不重复元素（n 超过长度时取全部） */
  next.sample = (arr, n) => { const a = arr.slice(); const out = []; while (out.length < n && a.length) out.push(a.splice(Math.floor(next() * a.length), 1)[0]); return out; };
  return next;
}

/** 每次属性测试的默认迭代数；可用 PROPERTY_RUNS 环境变量放大做压测。 */
export const RUNS = Number(process.env.PROPERTY_RUNS || 200);

/**
 * 跑一个属性。prop 收到 rng，返回 falsy 或抛错即判定失败。
 * 失败时抛出带种子与反例的错误，便于原样复现。
 */
export function forAll(seed, runs, prop, label) {
  const r = rng(seed);
  for (let i = 0; i < runs; i += 1) {
    let result;
    try { result = prop(r, i); } catch (e) {
      const err = new Error(`[${label}] 第 ${i} 次迭代（seed=${seed}）抛出: ${e.message}`);
      err.cause = e; err.seed = seed; err.iteration = i;
      throw err;
    }
    if (!result) {
      const err = new Error(`[${label}] 第 ${i} 次迭代（seed=${seed}）属性不成立`);
      err.seed = seed; err.iteration = i;
      throw err;
    }
  }
  return runs;
}

/** 把一次生成的具体输入格式化成可读字符串，用于失败信息。 */
export const show = (v) => {
  try { return typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v); } catch { return String(v); }
};
