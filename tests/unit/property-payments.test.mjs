// 属性测试：支付辅助函数（参考码、金额、支付状态）。  node --test tests/unit/property-payments.test.mjs
//
// 钱相关代码的不变量：参考码必须无歧义、分布均匀、长度恒定；金额换算不得丢精度；
// 支付开关的判定必须只取决于「价格 + 二维码 + 运营令牌」三件套。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { paymentState, products, newReference, qrChannels, yuan, ORDER_STATUS, REFUND_STATUS, PAY_CHANNELS } from '../../apps/api/src/payments.mjs';
import { forAll, RUNS } from '../lib/property.mjs';

const mk = (o = {}) => ({ pricePaidGiftFen: 0, payQrDir: fs.mkdtempSync(path.join(os.tmpdir(), 'qr-')), adminToken: 'x', subdomainsLive: false, subdomainBase: 'gift.pkusi.com', publicOrigin: 'https://pkusi.com', basePath: '/gift', paidRetentionDays: 365, ...o });
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

test('属性：newReference 恒为 6 位、只含无歧义字母表字符（不含 0/O/1/I/L）', () => {
  forAll(41, RUNS, (r) => {
    const ref = newReference(() => false);
    if (ref.length !== 6) return false;
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(ref)) return false;
    // 明确排除易混淆字符：这些字符若出现，用户转账备注就可能抄错
    return !/[0O1IL]/.test(ref);
  }, 'newReference 格式');
});

test('属性：newReference 在 taken 恒 false 时永不抛错，且每次都是新值（不依赖调用顺序）', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i += 1) {
    const ref = newReference(() => false);
    assert.equal(ref.length, 6);
    seen.add(ref);
  }
  // 6 位 × 31 字母表 ≈ 8.9 亿空间，500 次碰撞概率可忽略
  assert.ok(seen.size >= 499, `500 次中出现 ${500 - seen.size} 次重复`);
});

test('属性：newReference 遇到碰撞会重试，taken 连续返回 true 达上限时抛错（不静默返回重复码）', () => {
  forAll(42, RUNS, (r) => {
    const limit = r.int(1, 49);
    let calls = 0;
    const ref = newReference(() => { calls += 1; return calls < limit; });
    return calls === limit && ref.length === 6;
  }, 'newReference 重试');
  // 恒 true 必须抛错，绝不能返回一个已被占用的码
  assert.throws(() => newReference(() => true));
});

test('回归属性：newReference 的字符分布必须均匀（拒绝取模偏差）', () => {
  // 历史实现用 `byte % 31` 取模。256 不是 31 的倍数，余数 8 让字母表前 8 个字符
  // 各多一次命中机会，概率比后 23 个高约 12%。参考码是人工抄写的转账备注，
  // 分布不均虽不致命，但属于可测的偏差，用属性锁住。
  const N = 30000;
  const counts = new Map([...ALPHABET].map((c) => [c, 0]));
  for (let i = 0; i < N; i += 1) for (const ch of newReference(() => false)) counts.set(ch, counts.get(ch) + 1);
  const expected = (N * 6) / ALPHABET.length;
  for (const [ch, n] of counts) {
    const ratio = n / expected;
    assert.ok(ratio > 0.9 && ratio < 1.1, `字符 ${ch} 出现 ${n} 次，期望约 ${expected.toFixed(0)}，比值 ${ratio.toFixed(3)}`);
  }
});

test('属性：yuan 换算不丢精度，且恒为 ¥ + 两位小数', () => {
  forAll(43, RUNS, (r) => {
    const fen = r.int(0, 100000);
    const out = yuan(fen);
    if (!/^¥\d+\.\d{2}$/.test(out)) return false;
    // 反算回分必须等于原值
    return Math.round(Number(out.slice(1)) * 100) === fen;
  }, 'yuan 精度');
  assert.equal(yuan(0), '¥0.00');
  assert.equal(yuan(1), '¥0.01');
  assert.equal(yuan(3900), '¥39.00');
  assert.equal(yuan(100), '¥1.00');
});

test('属性：paymentState.enabled 恒等于「价格>0 且 有二维码 且 有运营令牌」', () => {
  forAll(44, RUNS, (r) => {
    const c = mk({ pricePaidGiftFen: r.pick([0, -1, 1, 1990, 3900]), adminToken: r.pick(['', 'x', 'tok']) });
    for (const ch of r.sample(['wechat', 'alipay'], r.int(0, 2))) fs.writeFileSync(path.join(c.payQrDir, `${ch}.png`), 'x');
    const st = paymentState(c);
    const shouldEnable = c.pricePaidGiftFen > 0 && st.channels.length > 0 && !!c.adminToken;
    if (st.enabled !== shouldEnable) return false;
    // 未启用时必须给出原因，启用时 reason 为 null
    if (st.enabled) return st.reason === null;
    return typeof st.reason === 'string' && st.reason.length > 0;
  }, 'paymentState 判定');
});

test('属性：qrChannels 只返回白名单渠道，且与实际存在的二维码文件一致', () => {
  const c = mk();
  // 放一堆不该被识别的文件
  for (const f of ['paypal.png', 'wechat.gif', 'wechat.svg', 'wechat.exe', 'alipay.txt', '.wechat.png']) fs.writeFileSync(path.join(c.payQrDir, f), 'x');
  assert.deepEqual(qrChannels(c), [], '非白名单扩展名一律忽略');
  fs.writeFileSync(path.join(c.payQrDir, 'wechat.jpg'), 'x');
  assert.deepEqual(qrChannels(c), ['wechat']);
  fs.writeFileSync(path.join(c.payQrDir, 'alipay.jpeg'), 'x');
  assert.deepEqual(qrChannels(c), ['wechat', 'alipay']);
});

test('属性：products 恒返回两项，full_gift 恒关闭，付费项价格与开关一致', () => {
  forAll(45, RUNS, (r) => {
    const c = mk({ pricePaidGiftFen: r.pick([0, 1990, 3900]), subdomainsLive: r.bool() });
    if (r.bool()) fs.writeFileSync(path.join(c.payQrDir, 'wechat.png'), 'x');
    const [paid, full] = products(c);
    if (full.enabled !== false) return false;
    if (full.priceMinor !== null) return false;
    if (paid.enabled) return paid.priceMinor === c.pricePaidGiftFen;
    // 未启用时不得泄露价格
    return paid.priceMinor === null && typeof paid.disabledReason === 'string';
  }, 'products 结构');
});

test('回归属性：子域名未就绪时不得对外承诺子域名地址（防虚假承诺）', () => {
  const c = mk({ pricePaidGiftFen: 1990 }); fs.writeFileSync(path.join(c.payQrDir, 'wechat.png'), 'x');
  const off = products({ ...c, subdomainsLive: false })[0];
  assert.ok(!off.includes.some((x) => x.includes('gift.pkusi.com/')), 'wildcard 未上线时不得承诺子域名');
  const on = products({ ...c, subdomainsLive: true })[0];
  assert.ok(on.includes.some((x) => x.includes('.gift.pkusi.com/')), 'wildcard 上线后应承诺子域名');
});

test('属性：状态枚举无重复且非空（避免状态机出现同义状态）', () => {
  for (const list of [ORDER_STATUS, REFUND_STATUS]) {
    assert.ok(list.length > 0);
    assert.equal(new Set(list).size, list.length, `枚举有重复: ${list}`);
  }
  assert.ok(ORDER_STATUS.includes('PAID') && ORDER_STATUS.includes('UNPAID'));
  assert.ok(REFUND_STATUS.includes('NONE'));
});

test('属性：支付渠道白名单的键与中文名一一对应', () => {
  const keys = Object.keys(PAY_CHANNELS);
  assert.ok(keys.length > 0);
  for (const k of keys) {
    assert.match(k, /^[a-z]+$/);
    assert.equal(typeof PAY_CHANNELS[k], 'string');
    assert.ok(PAY_CHANNELS[k].length > 0);
  }
  assert.equal(new Set(keys).size, keys.length);
});
