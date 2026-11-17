import { route, render, ensureSession, BASE } from './core.js';
import { homeView, sampleView } from './home.js';
import { legalView } from './legal.js';
import { createView, captureView, memoriesView, styleView, reviewView, upgradeView } from './create.js';
import { answerToGameView, answerMultiView, answerPlanView } from './answer-to-game.js';
import { jobView, worksView, workView, shareView, giftCoverView, checkoutView, orderView, opsView } from './works.js';

// paid-gift alias ({BASE}/s/<slug>/) or subdomain (<slug>.gift.pkusi.com/): the server injects the gift id; this page is only the cover
const aliasMeta = document.querySelector('meta[name=gift-alias]');
if (aliasMeta) {
  let here = location.pathname.slice(BASE.length) || '/'; if (!here.startsWith('/')) here = '/' + here;
  const p = here.replace(/\/+$/, '') || '/';
  route(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), (main) => giftCoverView(main, { giftId: aliasMeta.content || '' }));
}
route('/', homeView);
route('/sample', sampleView);
route('/terms', legalView('terms'));
route('/privacy', legalView('privacy'));
route('/refund', legalView('refund'));
route('/create', createView);
route('/create/answer-to-game', answerToGameView);
route('/create/answer-to-game/multi', answerMultiView);
route('/create/answer-to-game/multi/:draftId', answerMultiView);
route('/create/answer-to-game/:draftId', answerToGameView);
route('/create/answer-to-game/:draftId/plan', answerPlanView);
route('/create/:draftId/capture', captureView);
route('/create/:draftId/memories', memoriesView);
route('/create/:draftId/style', styleView);
route('/create/:draftId/review', reviewView);
route('/create/:draftId/upgrade', upgradeView);
route('/jobs/:jobId', jobView);
route('/works', worksView);
route('/works/:giftId', workView);
route('/works/:giftId/share', shareView);
route('/works/:giftId/versions', workView);
route('/g/:giftId', giftCoverView);
route('/checkout/:quoteId', checkoutView);
route('/orders/:orderId', orderView);
route('/ops/jobs', opsView);

// the recipient cover must not create an author session just by being opened
if (!aliasMeta && !/\/g\/[a-z0-9_]+\/?$/.test(location.pathname)) ensureSession().catch(() => {});
render();
