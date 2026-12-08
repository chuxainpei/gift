// 属性测试：slug 校验与 Host 解析。  node --test tests/unit/property-slug.test.mjs
//
// 每个属性都对应一条真实约束。带「回归」标注的属性对应历史上修过的 bug 或已知攻击面，
// 样例测试（tests/unit/slug.test.mjs）覆盖不到随机组合出来的变体。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSlug, slugFromHost, normalizeSlug, RESERVED, BLOCKED_SUBSTRINGS, SLUG_MIN, SLUG_MAX } from '../../apps/api/src/slug.mjs';
import { rng, forAll, RUNS, show } from '../lib/property.mjs';

const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGIT = '0123456789';
const HYPHEN = '-';
const ALNUM = LOWER + DIGIT;
const NASTY = ' !"#$%&\'()*+,./:;<=>?@[\\]^_`{|}~小满啊ＡＢＣé中';
const HOST_CHARS = ALNUM + '-.';

test('属性：validateSlug 永不抛错，且返回结构恒定（任意输入，含 null/undefined/对象/数字）', () => {
  const inputs = [null, undefined, '', 0, -1, NaN, Infinity, true, false, {}, [], [1, 2], () => {}, Symbol.iterator, 1n];
  for (const v of inputs) {
    const r = validateSlug(v);
    assert.equal(typeof r.ok, 'boolean', show(v));
    assert.equal(typeof r.slug, 'string', show(v));
    if (r.ok) assert.equal(r.message, undefined, show(v));
    else { assert.equal(typeof r.reason, 'string', show(v)); assert.equal(typeof r.message, 'string', show(v)); }
  }
  forAll(1, RUNS, (r) => {
    const v = r.pick([r.string(ALNUM + HYPHEN + NASTY, r.int(0, 40)), r.string(NASTY, r.int(0, 40)), r.int(-100, 100), null, undefined]);
    const out = validateSlug(v);
    return typeof out.ok === 'boolean' && typeof out.slug === 'string' && (out.ok || (typeof out.reason === 'string' && typeof out.message === 'string'));
  }, 'validateSlug 结构恒定');
});

test('属性：ok 的 slug 一定满足全部硬约束（长度/字符集/连字符/非保留/非屏蔽词）', () => {
  forAll(2, RUNS, (r) => {
    const input = r.string(ALNUM + HYPHEN, r.int(0, 45));
    const out = validateSlug(input);
    if (!out.ok) return true; // 只约束通过的那一侧
    const s = out.slug;
    if (s.length < SLUG_MIN || s.length > SLUG_MAX) return false;
    if (!/^[a-z0-9-]+$/.test(s)) return false;
    if (s.startsWith('-') || s.endsWith('-') || s.includes('--')) return false;
    if (/^xn-/.test(s) || /^\d+$/.test(s)) return false;
    if (RESERVED.has(s)) return false;
    const flat = s.replace(/-/g, '');
    if (RESERVED.has(flat) && flat.length > 3) return false;
    if (BLOCKED_SUBSTRINGS.some((w) => flat.includes(w))) return false;
    return true;
  }, 'ok slug 满足全部约束');
});

test('属性：normalizeSlug 是幂等的，且不引入新字符（normalize(normalize(x)) === normalize(x)）', () => {
  forAll(3, RUNS, (r) => {
    const x = r.string(ALNUM + HYPHEN + NASTY, r.int(0, 40));
    const once = normalizeSlug(x);
    if (normalizeSlug(once) !== once) return false;
    // trim + toLowerCase 只会删首尾空白和降大小写，不会凭空造字符
    const stripped = x.trim();
    return once.length <= stripped.length;
  }, 'normalizeSlug 幂等');
});

test('属性：大小写与首尾空白不影响判定结果（判定只取决于归一化后的值）', () => {
  forAll(4, RUNS, (r) => {
    const base = r.string(ALNUM + HYPHEN, r.int(0, 35));
    const a = validateSlug(base);
    const b = validateSlug(`  ${base.toUpperCase()}  `);
    return a.ok === b.ok && a.slug === b.slug;
  }, '大小写/空白不影响判定');
});

test('回归属性：任何 RESERVED 词的连字符变体都不得通过（防 ad-min 这类绕过）', () => {
  // 历史上 reserved 只做全等匹配，`ad-min` 可绕过并抢占基础设施子域名
  const reserved = [...RESERVED];
  forAll(5, RUNS, (r) => {
    const word = r.pick(reserved);
    if (word.length <= 3) return true; // 短词允许（flat.length > 3 才拦，避免误伤 ab-cd 这类）
    const positions = r.sample([...Array(word.length - 1).keys()], r.int(1, Math.min(3, word.length - 1)));
    const variant = positions.reduce((acc, i) => acc.slice(0, i + 1) + '-' + acc.slice(i + 1), word);
    if (variant.length > SLUG_MAX) return true;
    return validateSlug(variant).ok === false;
  }, 'RESERVED 连字符变体被拦');
});

test('回归属性：屏蔽词出现在任意位置（含跨连字符）都不得通过', () => {
  forAll(6, RUNS, (r) => {
    const word = r.pick(BLOCKED_SUBSTRINGS);
    const pre = r.string(ALNUM, r.int(0, 6));
    const post = r.string(ALNUM, r.int(0, 6));
    const sep = r.pick(['', '-', '--']);
    const s = `${pre}${sep}${word}${sep}${post}`.slice(0, SLUG_MAX);
    if (s.length < SLUG_MIN) return true;
    // 切片可能把屏蔽词截断，截断后不保证仍被拦
    if (!s.replace(/-/g, '').includes(word)) return true;
    return validateSlug(s).ok === false;
  }, '屏蔽词任意位置被拦');
});

test('属性：slugFromHost 只在「恰好一层标签」时返回标签，其余一律 null（防多级子域与后缀伪造）', () => {
  const base = 'gift.pkusi.com';
  forAll(7, RUNS, (r) => {
    const host = r.string(HOST_CHARS, r.int(0, 30));
    const out = slugFromHost(host, base);
    if (out === null) return true;
    // 返回值必须是恰好一层、不含点、且原 host 以 ".<label>.<base>" 结尾
    if (out.includes('.')) return false;
    if (host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '') !== `${out}.${base}`) return false;
    return true;
  }, 'slugFromHost 恰好一层');
});

test('回归属性：伪造后缀不得解析出 slug（evilgift.pkusi.com / x.gift.pkusi.com.evil.test）', () => {
  const base = 'gift.pkusi.com';
  forAll(8, RUNS, (r) => {
    const label = r.string(ALNUM + HYPHEN, r.int(1, 12));
    const suffix = r.string(LOWER + '.', r.int(1, 14));
    // 攻击形态：把 base 放在中间或前面，再接自己的后缀；或让标签直接粘在 base 前面
    const evil = [`${label}${base}`, `${label}.${base}.${suffix}`, `${suffix}.${label}.${base}`, `${base}.${suffix}`, `${label}${base}.${suffix}`];
    for (const h of evil) {
      const out = slugFromHost(h, base);
      // 关键：解析出的标签必须恰好等于 host 在 base 之前的那一段完整标签。
      // 若实现退化成 endsWith(base)，`evilgift.pkusi.com` 会解析出被截断的 `evi`，这里立刻报红。
      if (out === null) continue;
      const expected = h.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
      if (expected !== `${out}.${base}`) return false;
      if (out.includes('.')) return false;
    }
    return true;
  }, '伪造后缀不解析');
});

test('属性：slugFromHost 结果若被 validateSlug 拒绝，则不构成合法入口（解析与校验不矛盾）', () => {
  const base = 'gift.pkusi.com';
  forAll(9, RUNS, (r) => {
    const label = r.string(ALNUM + HYPHEN, r.int(1, 20));
    const out = slugFromHost(`${label}.${base}`, base);
    if (out === null) return true;
    // 解析器不做业务校验（保留词等），但它返回的必须等于原标签
    return out === label;
  }, '解析与校验一致');
});

test('回归属性：xn-- 前缀与全数字标签一律被拒（防 IDN 欺骗与纯数字抢注）', () => {
  forAll(10, RUNS, (r) => {
    // 全数字：长度必须落在合法区间内才轮到 reserved 判定，否则先被 length 拦下（同样不算通过）
    const digits = r.string(DIGIT, r.int(SLUG_MIN, SLUG_MAX));
    if (validateSlug(digits).ok) return false;
    // xn-- 前缀（punycode 形式），后面跟合法字符
    const tail = r.string(ALNUM + HYPHEN, r.int(1, 20));
    const puny = `xn--${tail}`.slice(0, SLUG_MAX);
    if (puny.length >= SLUG_MIN && validateSlug(puny).ok) return false;
    // 上面两条只要求「不通过」；再确认拒绝理由确实是 reserved 而不是别的
    if (digits.length >= SLUG_MIN && digits.length <= SLUG_MAX && validateSlug(digits).reason !== 'reserved') return false;
    return true;
  }, 'xn-- 与全数字被拒');
});
