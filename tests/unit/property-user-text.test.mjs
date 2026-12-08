// 属性测试：用户文本保真与转义。  node --test tests/unit/property-user-text.test.mjs
//
// 产品硬约束：用户写的原文必须逐字进入游戏，编译器只能分页、不能改写。
// 「把最后一块饼干留给了我」被改成「一块雨伞」这类事故，就是这条约束被破坏的表现。
// 下面每条属性都锁定这条约束的一个切面。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escUser, paginate } from '../../packages/story-compiler/index.mjs';
import { splitParagraphs, isGenericText } from '../../packages/gift-contract/index.mjs';
import { forAll, RUNS, show } from '../lib/property.mjs';

// 用户可能写的字符：汉字、标点、换行、空白、emoji（代理对）、花括号、模板记号、罕见符号
const CJK = '图书馆操场公园食堂饼干雨伞外套奶茶电影';
const PUNCT = '，。！？；：、…—～·“”‘’「」『』（）()《》,.!?;:';
const BREAKS = ['。', '！', '？', '!', '?', '；', ';', '…', '\n'];
const CLOSERS = ['”', '」', '』', '）', ')'];
const BRACES = ['{', '}', '{sender}', '{recipient}', '{x}', '{}', '{{', '}}'];
const EMOJI = ['🙂', '🎂', '👨‍👩‍👧', '🇨🇳'];
const SPACE = [' ', '　', '\t', '\r', '\r\n', '\n', '\n\n'];
// 词级 token：单字随机几乎凑不出连续的两个字，而「把饼干改成雨伞」这类事故正是词级改写。
// 把真实词组放进生成器，才能让「不得改写字符」的属性真正覆盖到词级改写。
const WORDS = ['饼干', '雨伞', '外套', '奶茶', '图书馆', '操场', '公园', '食堂', '电影', '小满', '阿禾',
  '最后一块', '快闭馆时', '下课后', '绕着', '走了三圈', '占了座', '留给了我', '借给了我', '带了一杯',
  '我们', '你', '我', '那天', '一直记得', '生日快乐', '我爱你', '天天开心'];

const genText = (r, maxLen = 120) => {
  const pool = [CJK, PUNCT, BREAKS, CLOSERS, BRACES, EMOJI, SPACE, WORDS];
  let s = '';
  const len = r.int(0, maxLen);
  for (let i = 0; i < len; i += 1) s += r.pick(r.pick(pool));
  return s;
};

test('属性：escUser 之后只剩 {lb}/{rb} 两种花括号记号（用户无法注入 {sender} 之类的模板记号）', () => {
  forAll(21, RUNS, (r) => {
    const t = genText(r);
    const escaped = escUser(t);
    // 除 {lb} 与 {rb} 外不得出现任何 {…} 形式
    const stripped = escaped.replace(/\{lb\}|\{rb\}/g, '');
    return !/[{}]/.test(stripped);
  }, 'escUser 无残留花括号');
});

test('属性：escUser 是可逆的（去掉 {lb}/{rb} 的转义后还原原文）', () => {
  forAll(22, RUNS, (r) => {
    const t = genText(r);
    const back = escUser(t).replace(/\{lb\}/g, '{').replace(/\{rb\}/g, '}');
    return back === t;
  }, 'escUser 可逆');
});

test('属性：escUser 对非花括号字符逐字保留', () => {
  forAll(23, RUNS, (r) => {
    const t = genText(r).replace(/[{}]/g, '');
    return escUser(t) === t;
  }, 'escUser 保留非花括号字符');
});

test('属性：escUser 对任意输入不抛错且返回字符串', () => {
  for (const v of [null, undefined, 0, -1, NaN, true, false, {}, [], [1], () => {}, 1n]) {
    assert.equal(typeof escUser(v), 'string', show(v));
  }
});

test('属性：paginate 不改写字符——拼接所有分页后与原文去空白后完全一致', () => {
  forAll(24, RUNS, (r) => {
    const t = genText(r, 200);
    const pages = paginate(t, r.pick([16, 32, 64, 128]));
    const joined = pages.join('');
    // paginate 允许 trim 掉首尾空白，但不得增删任何非空白字符
    return joined.replace(/\s/g, '') === t.replace(/\s/g, '');
  }, 'paginate 不改写字符');
});

test('属性：paginate 的每一页都不超过 max（分页上限生效）', () => {
  forAll(25, RUNS, (r) => {
    const max = r.pick([16, 32, 64, 128]);
    const t = genText(r, 300);
    const pages = paginate(t, max);
    // 单页可能因末尾闭合引号等略超，但不得超过 max + 2（标点附着）
    return pages.every((p) => [...p].length <= max + 2);
  }, 'paginate 分页上限');
});

test('属性：paginate 不产生空页', () => {
  forAll(26, RUNS, (r) => {
    const pages = paginate(genText(r, 150), r.pick([16, 64]));
    return pages.every((p) => p.trim().length > 0);
  }, 'paginate 无空页');
});

test('属性：paginate 对同一输入是确定性的（同样输入 → 同样分页）', () => {
  forAll(27, RUNS, (r) => {
    const t = genText(r, 150);
    const max = r.pick([16, 64]);
    return JSON.stringify(paginate(t, max)) === JSON.stringify(paginate(t, max));
  }, 'paginate 确定性');
});

test('属性：paginate 对空输入返回空数组，对任意畸形输入不抛错', () => {
  assert.deepEqual(paginate(''), []);
  assert.deepEqual(paginate(null), []);
  assert.deepEqual(paginate(undefined), []);
  for (const v of [0, -1, NaN, true, {}, [], () => {}, 1n]) assert.doesNotThrow(() => paginate(v), show(v));
});

test('属性：splitParagraphs 不丢段落（每段原文都能在输出里找到，CRLF 归一化后比对）', () => {
  forAll(28, RUNS, (r) => {
    const t = genText(r, 200);
    const paras = splitParagraphs(t);
    // 实现会把 \r\n / \r 归一化成 \n（有意为之），所以按归一化后的原文比对
    const normalized = t.replace(/\r\n?/g, '\n');
    return paras.every((p) => normalized.includes(p.text)) && paras.every((p) => typeof p.index === 'number');
  }, 'splitParagraphs 不丢段落');
});

test('属性：splitParagraphs 的 index 连续且从 0 开始', () => {
  forAll(29, RUNS, (r) => {
    const paras = splitParagraphs(genText(r, 200));
    return paras.every((p, i) => p.index === i);
  }, 'splitParagraphs index 连续');
});

test('回归属性：splitParagraphs 不得丢弃任何非空段落（覆盖性）', () => {
  // 「每段都在原文里」只能证明没凭空造段，证明不了没丢段。
  // 这条反过来要求：原文按空行切出的每个非空段，都必须出现在输出里。
  // 历史上「丢首段 / 丢末段」这类截断会直接吞掉用户的整段回忆。
  forAll(32, RUNS, (r) => {
    const t = genText(r, 200);
    const expected = t.replace(/\r\n?/g, '\n').split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
    const actual = splitParagraphs(t).map((p) => p.text);
    if (actual.length !== expected.length) return false;
    return expected.every((p, i) => actual[i] === p);
  }, 'splitParagraphs 覆盖性');
});

test('属性：splitParagraphs 的 dateText 要么是 null，要么确实出现在该段文本里', () => {
  forAll(30, RUNS, (r) => {
    const paras = splitParagraphs(genText(r, 200));
    return paras.every((p) => p.dateText === null || p.text.includes(p.dateText));
  }, 'dateText 源于原文');
});

test('属性：splitParagraphs 对任意输入不抛错且返回数组', () => {
  for (const v of [null, undefined, 0, -1, NaN, true, {}, [], () => {}, 1n]) {
    assert.ok(Array.isArray(splitParagraphs(v)), show(v));
  }
});

test('回归属性：isGenericText 不会把含具体细节的句子判成通用祝福（防误杀真实回忆）', () => {
  // 误杀真实回忆的代价远高于漏判通用祝福：用户的原文会被当成"没写具体的事"而要求重写。
  // 具体细节必须一律判为「非通用」。
  const concrete = ['你把最后一块饼干留给了我', '晚自习下课后我们绕着操场走了三圈', '图书馆快闭馆时你帮我占了座', '那天你在食堂给我带了一杯奶茶'];
  for (const s of concrete) assert.equal(isGenericText(s, ['小满']), false, s);
  // 明确的通用祝福必须被判为通用（这是该函数存在的意义）。
  // 注意：词表是产品选择，「万事如意」这类不在表内属正常，不在此断言。
  const generic = ['生日快乐！', '小满，我爱你', '天天开心', '生日快乐'];
  for (const s of generic) assert.equal(isGenericText(s, ['小满']), true, s);
});

test('属性：isGenericText 对任意输入不抛错且返回布尔', () => {
  for (const v of [null, undefined, 0, -1, NaN, true, {}, [], () => {}, 1n]) {
    assert.equal(typeof isGenericText(v, ['小满']), 'boolean', show(v));
  }
  forAll(31, RUNS, (r) => {
    const out = isGenericText(genText(r), r.pick([[], ['小满'], ['小满', '阿禾']]));
    return typeof out === 'boolean';
  }, 'isGenericText 返回布尔');
});
