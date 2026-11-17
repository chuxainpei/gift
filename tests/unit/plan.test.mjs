// R04 shared story plan (gift-plan/1): suggestions are candidates only; the author confirms; compile reads the confirmed plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, suggestPlan, compileGift, compileAny, checkDraft } from '../../packages/story-compiler/index.mjs';
import { CATALOG, isGenericText } from '../../packages/gift-contract/index.mjs';

const draft = (text, extra = {}, choices = {}) => ({ revision: 2, names: { recipient: '小满', sender: '阿禾' },
  characters: [{ id: 'recipient', role: 'recipient', mode: 'template', templateId: CATALOG.characterTemplates[0].id }, { id: 'sender', role: 'sender', mode: 'template', templateId: CATALOG.characterTemplates[1].id }],
  memories: [{ id: 'mem_t1', originalText: text, objectLabel: '', placeLabel: '', confirmed: true, order: 0, timeText: '', ...extra }], letters: { opening: '', ending: '' }, answers: [],
  route: { routeId: 'free_short', confirmed: true }, plan: 'free', storyPlan: { memoryId: 'mem_t1', ...choices } });
const confirm = (d) => { d.storyPlan.confirmedHash = buildPlan(d).planHash; return d; };

test('umbrella is never drawn or named as a cookie; no "一块雨伞"', () => {
  const p = buildPlan(draft('下雨那天，你到图书馆门口给我送伞。'));
  assert.equal(p.itemId, 'umbrella'); assert.equal(p.recipeId, 'give_item'); assert.equal(p.actor, 'recipient');
  const c = compileGift(confirm(draft('下雨那天，你到图书馆门口给我送伞。')), { catalog: CATALOG, storyId: 'gift-t1' });
  const txt = JSON.stringify(c.story);
  assert.ok(!/饼干/.test(txt)); assert.ok(!/一块/.test(txt)); assert.equal(c.story.steps[0].action.item, 'item_umbrella');
});
test('negation: "不是图书馆，也没有饼干" never selects library or cookie', () => {
  const s = suggestPlan('不是图书馆，也没有饼干。那天你在食堂帮我占了座。');
  assert.ok(s.negated.includes('图书馆') && s.negated.includes('饼干'));
  const p = buildPlan(draft('不是图书馆，也没有饼干。那天你在食堂帮我占了座。'));
  assert.notEqual(p.sceneId, 'library'); assert.notEqual(p.itemId, 'cookie'); assert.equal(p.recipeId, 'keepsake_card');
});
test('a place word is not mistaken for a prop ("图书馆" is not "书")', () => {
  assert.deepEqual(suggestPlan('我们在图书馆坐了一下午。').itemCandidates, []);
});
test('keywords only suggest: nothing compiles before the author confirms, and any edit invalidates the confirmation', () => {
  const d = draft('你把最后一块饼干留给了我。', { placeLabel: '图书馆' });
  assert.equal(buildPlan(d).status, 'ready_to_confirm');
  assert.throws(() => compileGift(d, { catalog: CATALOG, storyId: 'gift-t2' }), /not confirmed/);
  confirm(d); assert.equal(buildPlan(d).status, 'confirmed');
  d.memories[0].originalText = '你把最后一块饼干留给了我，还笑了。';
  assert.equal(buildPlan(d).status, 'ready_to_confirm');
});
test('mutual exchange asks who gives to whom; multi-place asks for a scene', () => {
  const p = buildPlan(draft('我们从图书馆出来，在食堂交换了写给对方的纸条。'));
  assert.deepEqual(p.pending.map((x) => x.field).sort(), ['actor', 'sceneId']);
});
test('remote memories are not staged as being together', () => {
  assert.equal(buildPlan(draft('异地那天，你隔着屏幕陪我吹灭生日蜡烛。')).recipeId, 'keepsake_card');
});
test('a wish without details becomes a short keepsake note and is allowed to generate', () => {
  const d = confirm(draft('谢谢你一直陪着我。'));
  const p = buildPlan(d); assert.equal(p.recipeId, 'keepsake_card');
  const chk = checkDraft(d, { catalog: CATALOG, target: 'trial', isGeneric: isGenericText });
  assert.ok(!chk.missingFields.some((m) => m.code === 'GENERIC_ONLY'), JSON.stringify(chk.missingFields));
});
test('walk works without a sports keyword when the author picks it', () => {
  const p = buildPlan(draft('我走不动时，你放慢脚步陪我到宿舍门口。'));
  assert.equal(p.recipeId, 'walk_together'); assert.equal(p.actor, 'recipient');
});
test('item label that contradicts the prop is held for a choice', () => {
  const p = buildPlan(draft('你把最后一块饼干留给了我。', { placeLabel: '图书馆' }, { itemId: 'cookie', itemLabel: '雨伞' }));
  assert.ok(p.pending.some((x) => x.field === 'itemLabel'));
});
test('direction comes from the sentence: "我…递给你" makes the author the giver', () => {
  assert.equal(buildPlan(draft('那天我在操场把一瓶水递给了你。')).actor, 'sender');
});
test('the same confirmed plan always compiles to the same story (hash recorded)', () => {
  const a = compileGift(confirm(draft('你把最后一块饼干留给了我。', { placeLabel: '图书馆' })), { catalog: CATALOG, storyId: 'gift-t3' });
  const b = compileGift(confirm(draft('你把最后一块饼干留给了我。', { placeLabel: '图书馆' })), { catalog: CATALOG, storyId: 'gift-t3' });
  assert.equal(a.contentHash, b.contentHash); assert.equal(a.diagnostics.planHash, a.plan.planHash);
});
test('legacy drafts without a plan still compile through the old route', () => {
  const d = draft('你把最后一块饼干留给了我。'); delete d.storyPlan;
  assert.equal(buildPlan(d).status, 'legacy');
  assert.equal(compileAny(d, { catalog: CATALOG, storyId: 'gift-t4' }).story.scenes[0].layout, 'town');
});
