// 与现站同一套「这段回忆走哪条布景」的规则，逐字照抄：
//   packages/story-compiler/index.mjs 的 memoryVariant()
//   apps/web/public/js/create.js 的 draftVariant()
// 只做关键词判断，不理解语义。此刻草稿里 placeLabel / title 还是空的，只有原话参与判断；
// 之后的称呼、物件、地点都在现站流程里由作者自己补，这里不替作者编。
export const TRACK_WORDS = ['操场', '跑道', '田径', '一圈', '跑圈', '球场'];
export const LIBRARY_WORDS = ['图书馆', '自习室', '阅览室', '书架', '闭馆'];

/** 'library' | 'track' | 'park' —— 对同一段原话是确定的。 */
export function memoryVariant(memory) {
  const hay = [memory?.placeLabel, memory?.title, memory?.originalText].filter(Boolean).join(' ');
  if (TRACK_WORDS.some((k) => hay.includes(k))) return 'track';
  if (memory?.sceneCategory === 'library' || LIBRARY_WORDS.some((k) => hay.includes(k))) return 'library';
  return 'park';
}
