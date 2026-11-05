// Slug rules + Host parsing (pure functions).   node --test tests/unit/slug.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSlug, slugFromHost, normalizeSlug, RESERVED } from '../../apps/api/src/slug.mjs';

test('valid slugs (3–30, [a-z0-9-], normalised to lower case)', () => {
  for (const s of ['abc', 'xiaoman', 'xiao-man-2026', 'a1b', 'a'.repeat(30), 'mom-and-dad']) assert.equal(validateSlug(s).ok, true, s);
  assert.deepEqual(validateSlug('  XiaoMan  '), { ok: true, slug: 'xiaoman' });
  assert.equal(normalizeSlug(' AB '), 'ab');
});
test('length rule', () => {
  assert.equal(validateSlug('ab').reason, 'length'); assert.equal(validateSlug('a'.repeat(31)).reason, 'length'); assert.equal(validateSlug('').reason, 'length'); assert.equal(validateSlug(null).reason, 'length');
});
test('charset rule: no dots, underscores, spaces, unicode, punycode-looking or all-digit labels', () => {
  for (const s of ['a.b.c', 'a_b', 'a b', '小满啊', 'abc!', 'abc/def']) assert.equal(validateSlug(s).reason, 'charset', s);
  assert.equal(validateSlug('xn--abc').ok, false); assert.equal(validateSlug('20261105').reason, 'reserved');
});
test('hyphen rule', () => { for (const s of ['-abc', 'abc-', 'ab--c']) assert.equal(validateSlug(s).reason, 'hyphen', s); });
test('reserved words (infrastructure + impersonation)', () => {
  for (const s of ['www', 'api', 'admin', 'gift', 'mail', 'static', 'ops', 'pay', 'login', 'wechat', 'alipay', 'pkusi', 'hark', 'support', 'kefu']) assert.equal(validateSlug(s).ok, false, s);
  assert.equal(validateSlug('ad-min').ok, false); // hyphenated reserved word
  assert.ok(RESERVED.has('www') && RESERVED.has('static'));
});
test('minimal profanity / impersonation blocklist (substring)', () => {
  for (const s of ['fuck-you', 'my-shit', 'wechatpay-refund', 'pkusi-official', 'alipay-kefu', 'login-verify']) assert.equal(validateSlug(s).ok, false, s);
  for (const s of ['shark-tale', 'happy-day', 'sunflower']) assert.equal(validateSlug(s).ok, true, s); // no over-blocking on common words
});
test('slugFromHost: exactly one label under the base, port/case/trailing dot ignored', () => {
  const b = 'gift.pkusi.com';
  assert.equal(slugFromHost('xiaoman.gift.pkusi.com', b), 'xiaoman');
  assert.equal(slugFromHost('XiaoMan.Gift.PKUSI.com:443', b), 'xiaoman');
  assert.equal(slugFromHost('xiaoman.gift.pkusi.com.', b), 'xiaoman');
  assert.equal(slugFromHost('gift.pkusi.com', b), null);
  assert.equal(slugFromHost('pkusi.com', b), null);
  assert.equal(slugFromHost('a.b.gift.pkusi.com', b), null);
  assert.equal(slugFromHost('evilgift.pkusi.com', b), null);
  assert.equal(slugFromHost('xiaoman.gift.pkusi.com.evil.test', b), null);
  assert.equal(slugFromHost('127.0.0.1:8790', b), null);
  assert.equal(slugFromHost('[::1]:8790', b), null);
  assert.equal(slugFromHost(undefined, b), null);
});
