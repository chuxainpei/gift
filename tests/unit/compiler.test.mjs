// node --test tests/unit/   — story compiler + contract rules (no server, no browser)
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import os from 'node:os';
import { compileStory, checkDraft, escUser, paginate, suggestRoutes } from '../../packages/story-compiler/index.mjs';
import { CATALOG, isGenericText, splitParagraphs, QUESTION_BANK } from '../../packages/gift-contract/index.mjs';
const WP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const fx = (n) => { const d = JSON.parse(fs.readFileSync(path.join(WP, `packages/gift-contract/fixtures/${n}.json`), 'utf8')).data; d.characters = [{ id: 'recipient', role: 'recipient', mode: 'template', templateId: 't_bob_glasses' }, { id: 'sender', role: 'sender', mode: 'template', templateId: 't_short_navy' }]; return d; };
const validate = (story) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'st-')), 'story.json'); fs.writeFileSync(f, JSON.stringify(story)); return execFileSync(process.execPath, [path.join(WP, 'engine/pixel-letter-studio/tools/validate.mjs'), f], { encoding: 'utf8' }); };
test('deterministic: same snapshot → byte-identical story + same content hash', () => {
  const a = compileStory(fx('free-draft-a'), { catalog: CATALOG, storyId: 'gift-x' }); const b = compileStory(fx('free-draft-a'), { catalog: CATALOG, storyId: 'gift-x' });
  assert.equal(JSON.stringify(a.story), JSON.stringify(b.story)); assert.equal(a.contentHash, b.contentHash);
});
test('fixture A and B compile and pass the engine validator (reachability + main-line simulation)', () => {
  for (const n of ['free-draft-a', 'free-draft-b']) { const d = fx(n); d.memories = d.memories.map((m) => ({ ...m, confirmed: true })); const r = compileStory(d, { catalog: CATALOG, storyId: `gift-${n}` }); assert.match(validate(r.story), /✓/); }
});
test('user original text is kept verbatim (paginated, never rewritten)', () => {
  const d = fx('free-draft-a'); const r = compileStory(d, { catalog: CATALOG, storyId: 'gift-x' });
  // 不硬编码 step 编号：原文落在哪个 step 由 route/sceneCategory 决定（library 分支在 s01）。
  // 真正的约束是「sender 的台词拼起来逐字等于原文」，且恰好出现在一个 step 里。
  const hits = r.story.steps.filter((s) => s.lines.filter((l) => l.speaker === 'sender').map((l) => l.text).join('') === d.memories[0].originalText);
  assert.equal(hits.length, 1, `原文应恰好出现在一个 step 里，实际 ${hits.length} 个`);
});
test('braces are escaped with {lb}/{rb}; only compiler tokens remain', () => {
  assert.equal(escUser('{sender}说'), '{lb}sender{rb}说');
  const d = fx('free-draft-a'); d.memories[0].originalText = '你说{sender}和{recipient}都是{好人}'; d.names.recipient = '{x}';
  const r = compileStory(d, { catalog: CATALOG, storyId: 'gift-x' }); const txt = JSON.stringify(r.story);
  assert.ok(!/\{(?!lb\}|rb\}|recipient\}|sender\})[a-z0-9_]+\}/i.test(txt)); assert.match(validate(r.story), /✓/);
});
test('no photo → album uses a labelled generic illustration, never called a photo', () => {
  const r = compileStory(fx('free-draft-a'), { catalog: CATALOG, storyId: 'gift-x' });
  assert.match(r.story.album.images[0].title, /像素插画/); assert.ok(!/照片/.test(r.story.album.images[0].title)); assert.equal(r.diagnostics.album.count, 0);
});
test('missing ending letter → labelled system frame from Q28, not invented private text', () => {
  const d = fx('free-draft-a'); d.letters.ending = ''; d.answers.push({ questionId: 'Q28', value: 'q28.future', state: 'answered' });
  const r = compileStory(d, { catalog: CATALOG, storyId: 'gift-x' }); assert.match(r.story.ending.letter, /往后的日子，我们慢慢走。/);
  assert.ok(r.diagnostics.systemText.some((s) => s.where === 'ending.letter'));
});
test('C03: generic wishes are not personal details', () => {
  assert.ok(isGenericText('生日快乐！', ['小满'])); assert.ok(isGenericText('小满，我爱你', ['小满'])); assert.ok(!isGenericText('你把最后一块饼干留给了我', ['小满']));
});
test('checkDraft: unavailable routes and photo characters are refused', () => {
  const d = fx('free-draft-a'); d.route.routeId = 'campus'; assert.ok(checkDraft(d, { catalog: CATALOG, isGeneric: isGenericText }).missingFields.some((m) => m.field === 'route.routeId'));
  const e = fx('free-draft-a'); e.characters[0].mode = 'photo'; assert.ok(checkDraft(e, { catalog: CATALOG, isGeneric: isGenericText }).missingFields.some((m) => m.field.includes('mode')));
});
test('route suggestions filter availability first, stable order', () => { const s = suggestRoutes(fx('free-draft-a'), CATALOG); assert.equal(s[0].routeId, 'free_short'); assert.ok(s[0].available && !s[1].available); });
test('text split by blank lines with explicit dates only', () => { const p = splitParagraphs('2023年10月 一\n\n二\n\n\n三 2024年春天'); assert.equal(p.length, 3); assert.equal(p[0].dateText, '2023年10月'); assert.equal(p[1].dateText, null); });
test('paginate never drops characters', () => { const t = '一'.repeat(130) + '。二三。'; assert.equal(paginate(t).join(''), t); });
test('question bank: 30 questions, stable option ids, 8 core', () => { assert.equal(QUESTION_BANK.questions.length, 30); assert.equal(QUESTION_BANK.coreQuestionIds.length, 8); for (const q of QUESTION_BANK.questions) for (const o of q.options) assert.match(o.id, /^q\d\d\.[a-z0-9_]+$/); });
