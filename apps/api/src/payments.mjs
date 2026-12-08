// Manual "二维码商户转账" payments + paid-gift address slugs (gift-contract/1.1.0).
//
// There is NO payment API: the buyer transfers the exact amount to a static WeChat Pay / Alipay collection QR and writes the
// order's reference code in the transfer note, then taps 「我已付款」 (→ PENDING_REVIEW). Only a person holding ADMIN_TOKEN can
// move an order to PAID (POST /ops/orders/:id/confirm). Nothing in this file, the worker or any env switch marks an order PAID
// automatically; a client "success" is never trusted. Refunds are recorded by the admin only; no money moves through this system.
//
// What PAID unlocks is only what is actually built (see product `paid_gift` below). Photo characters and the four-scene full
// gift stay closed and labelled.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fail, readJson, readBody, newId } from './http.mjs';
import { validateSlug } from './slug.mjs';

export const ORDER_STATUS = ['UNPAID', 'PENDING_REVIEW', 'PAID', 'REJECTED', 'EXPIRED', 'CANCELED'];
export const REFUND_STATUS = ['NONE', 'REFUND_PENDING', 'REFUNDED', 'REFUND_REJECTED'];
export const PAY_CHANNELS = { wechat: '微信支付', alipay: '支付宝' };
const SHORT = { wechat: '微信', alipay: '支付宝' };
const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
const QR_EXT = ['png', 'jpg', 'jpeg'];
const nowIso = () => new Date().toISOString();
const plusSec = (s) => new Date(Date.now() + s * 1000).toISOString();
export const yuan = (fen) => `¥${(fen / 100).toFixed(2)}`;

export function newReference(taken) {
  // 拒绝采样而非 `byte % 31`：256 不是 31 的倍数，取模会让字母表前 8 个字符
  // 各多一次命中机会（概率比其余高约 12%）。这里先丢弃 >= 248 的字节，
  // 剩下的 248 = 31 × 8 个取值均匀映射到 31 个字符，无偏差。
  const LIMIT = Math.floor(256 / REF_ALPHABET.length) * REF_ALPHABET.length; // 248
  for (let i = 0; i < 50; i++) {
    let ref = '';
    while (ref.length < 6) {
      for (const b of crypto.randomBytes(12)) { if (b < LIMIT) { ref += REF_ALPHABET[b % REF_ALPHABET.length]; if (ref.length === 6) break; } }
    }
    if (!taken(ref)) return ref;
  }
  throw new Error('could not allocate a reference code');
}

export function qrFile(config, channel) {
  if (!PAY_CHANNELS[channel]) return null;
  for (const ext of QR_EXT) { const f = path.join(config.payQrDir, `${channel}.${ext}`); try { if (fs.statSync(f).isFile()) return f; } catch { /* none */ } }
  return null;
}
export const qrChannels = (config) => Object.keys(PAY_CHANNELS).filter((c) => qrFile(config, c));

/** server-side truth for the manual payment path */
export function paymentState(config) {
  const channels = qrChannels(config);
  const reasons = [];
  if (!(config.pricePaidGiftFen > 0)) reasons.push('价格未设置（PRICE_PAID_GIFT_FEN）');
  if (!channels.length) reasons.push('收款二维码未上传');
  if (!config.adminToken) reasons.push('没有运营令牌，无法人工核对到账');
  return { enabled: reasons.length === 0, mode: 'manual_qr', channels, reason: reasons.length ? `付费版暂未开放：${reasons.join('；')}` : null };
}

export function products(config) {
  const st = paymentState(config);
  const sub = config.subdomainsLive ? `，以及 https://你的地址.${config.subdomainBase}/` : '';
  return [
    { productId: 'paid_gift', productVersion: 'paid_gift-1', title: '付费保存版：独立地址 + 保存一年', enabled: st.enabled, priceMinor: st.enabled ? config.pricePaidGiftFen : null, currency: 'CNY',
      retentionDays: config.paidRetentionDays, appliesTo: 'an existing READY free gift you own',
      includes: [`独立地址：${config.publicOrigin || ''}${config.basePath}/s/你的地址/${sub}（付款确认后自己设置）`, `保存期改为确认收款之日起 ${config.paidRetentionDays} 天`,
        '不再占用“同时保留一份免费作品”的名额：之后再做免费短篇不会替换它', '口令分享、停用、文字修订、下载照常可用'],
      excludes: ['不包含四场景完整礼物路线（准备中）', '不包含照片角色生成（未开放）', '不增加记忆卡、照片或场景数量'],
      ...(st.enabled ? {} : { disabledReason: st.reason }) },
    { productId: 'full_gift', productVersion: 'full_gift-0', title: '完整礼物（四场景 + 照片角色）', enabled: false, priceMinor: null, currency: 'CNY', retentionDays: 365,
      disabledReason: '四场景路线与照片角色尚未完成验证，暂不出售' },
  ];
}

export function registerPayments({ on, repo, config, mailer, h }) {
  const { requireActor, requireAccount, ownGift, idempotent, rate, requireAdmin, giftView, effectiveAccess } = h;
  const B = config.basePath;
  const sweep = () => repo.expireOrders(nowIso());
  const isPaid = (g) => !!g.paidOrderId;

  function eligibleGift(g) {
    if (!g.currentVersionId) fail('VALIDATION_FAILED', '作品还没有制作完成');
    if (effectiveAccess(g) !== 'active') fail('GIFT_DISABLED', '作品已停用或过期，不能购买付费版');
    if (isPaid(g)) fail('ORDER_STATE_CONFLICT', '这份作品已经是付费版');
  }
  function requireOpen() {
    const st = paymentState(config);
    if (!st.enabled) fail('CAPABILITY_UNAVAILABLE', '付费版的收款还没有开通，可以先保存草稿', { details: { reason: st.reason } });
    return st;
  }
  function orderView(o, { admin = false } = {}) {
    const st = paymentState(config);
    const open = ['UNPAID', 'PENDING_REVIEW'].includes(o.paymentStatus);
    const claimBtnRefs = st.channels.length ? st.channels.map((c) => `「我已用${SHORT[c]}付款」`).join('或') : '「我已付款」';
    const v = {
      id: o.id, quoteId: o.quoteId, giftId: o.giftId, productId: o.productId, reference: o.reference, amountMinor: o.amountMinor, currency: o.currency, amountText: yuan(o.amountMinor),
      channel: o.channel, paymentStatus: o.paymentStatus, refundStatus: o.refundStatus, claimedChannel: o.claimedChannel, claimedAt: o.claimedAt, paidAt: o.paidAt,
      payExpiresAt: o.payExpiresAt, reviewExpiresAt: o.reviewExpiresAt, reviewedAt: o.reviewedAt, canceledAt: o.canceledAt, refundRequestedAt: o.refundRequestedAt, refundedAt: o.refundedAt, createdAt: o.createdAt,
      reviewNote: ['REJECTED'].includes(o.paymentStatus) || o.refundStatus === 'REFUND_REJECTED' || admin ? o.reviewNote : null,
      manualReview: true,
      notice: `转账后由运营人员人工核对金额与备注订单号，确认后自动生效（通常当天，最长 72 小时）。点${claimBtnRefs}仅提交核对，核对完成才算到账。`,
      channels: open ? st.channels.map((c) => ({ channel: c, label: PAY_CHANNELS[c], shortLabel: SHORT[c], qrUrl: `${B}/api/v1/orders/${o.id}/qr/${c}` })) : [],
      instructions: open ? [`用${st.channels.map((c) => SHORT[c]).join('或')}扫码，金额填写 ${yuan(o.amountMinor)}（必须一致）`, `在转账备注 / 留言里写上订单号 ${o.reference}`, `转账完成后回到本页，点下方${claimBtnRefs}`] : [],
      can: { claim: o.paymentStatus === 'UNPAID', cancel: o.paymentStatus === 'UNPAID', refundRequest: o.paymentStatus === 'PAID' && o.refundStatus === 'NONE' },
    };
    if (admin) { v.ownerId = o.ownerId; v.log = repo.orderLog(o.id); const a = repo.actor(o.ownerId); v.ownerEmail = a?.email ? a.email.replace(/^(.).*?(@.*)$/, '$1***$2') : null; }
    return v;
  }
  const ownOrder = (ctx, id) => { const me = requireActor(ctx); const o = repo.order(id); if (!o || o.ownerId !== me.id) fail('NOT_FOUND', '没有找到这个订单'); return o; };
  const notify = (to, subject, text) => { if (!to || !mailer.enabled || mailer.devMode) return; mailer.send(to, subject, text).catch((e) => console.error(`mail notice failed: ${String(e.message).slice(0, 120)}`)); };

  // ------------------------------------------------------------ quotes
  on('POST', '/quotes', async (ctx) => {
    sweep();
    const st = requireOpen(); void st;
    const me = requireAccount(ctx);
    const b = await readJson(ctx.req);
    const prod = products(config).find((p) => p.productId === (b.productId ?? 'paid_gift'));
    if (!prod) fail('VALIDATION_FAILED', '未知商品', { fieldErrors: [{ field: 'productId', message: 'unknown' }] });
    if (!prod.enabled) fail('CAPABILITY_UNAVAILABLE', prod.disabledReason || '这个商品暂不出售');
    const g = ownGift(ctx, b.giftId); eligibleGift(g);
    rate(`quote:${me.id}`, 3600000, 30);
    const q = { id: newId('quote'), ownerId: me.id, giftId: g.id, draftId: g.draftId, versionId: g.currentVersionId, productId: prod.productId, productVersion: prod.productVersion,
      currency: 'CNY', amountMinor: prod.priceMinor, lineItems: [{ label: prod.title, amountMinor: prod.priceMinor }], expiresAt: plusSec(config.quoteTtlSec) };
    repo.insertQuote(q);
    return { status: 201, data: quoteView(q) };
  });
  const quoteView = (q) => { const prod = products(config).find((p) => p.productId === q.productId); return { ...q, ownerId: undefined, amountText: yuan(q.amountMinor), includes: prod?.includes ?? [], excludes: prod?.excludes ?? [], expired: q.expiresAt < nowIso(), orderId: repo.orderByQuote(q.id)?.id ?? null, manualReview: true }; };
  on('GET', '/quotes/:id', (ctx) => { const me = requireActor(ctx); const q = repo.quote(ctx.params.id); if (!q || q.ownerId !== me.id) fail('NOT_FOUND', '没有找到这个报价'); return { status: 200, data: { ...quoteView(q), paymentEnabled: paymentState(config).enabled } }; });

  // ------------------------------------------------------------ orders (buyer)
  on('POST', '/orders', async (ctx) => {
    sweep();
    const me = requireAccount(ctx);
    const b = await readJson(ctx.req);
    return idempotent(ctx, 'order', { quoteId: b.quoteId }, () => repo.tx(() => {
      const q = repo.quote(b.quoteId);
      if (!q || q.ownerId !== me.id) fail('NOT_FOUND', '没有找到这个报价');
      const prev = repo.orderByQuote(q.id);
      if (prev) return { status: 200, data: orderView(prev) };
      if (q.expiresAt < nowIso()) fail('QUOTE_EXPIRED', '报价已过期，请重新确认价格');
      requireOpen();
      const g = repo.gift(q.giftId);
      if (!g || g.ownerId !== me.id || g.accessState === 'deleted') fail('NOT_FOUND', '没有找到这份作品');
      eligibleGift(g);
      const open = repo.openOrderForGift(g.id);
      if (open) fail('PAYMENT_PENDING', '这份作品已经有一笔待付款或待核对的订单', { details: { orderId: open.id, paymentStatus: open.paymentStatus } });
      const o = { id: newId('ord'), quoteId: q.id, ownerId: me.id, giftId: g.id, productId: q.productId, currency: q.currency, amountMinor: q.amountMinor,
        reference: newReference((r) => repo.referenceTaken(r)), channel: 'manual_qr', paymentStatus: 'UNPAID', payExpiresAt: plusSec(config.orderUnpaidTtlSec) };
      repo.insertOrder(o); repo.logOrder(o.id, 'buyer', null, 'UNPAID');
      return { status: 201, data: orderView(repo.order(o.id)) };
    }));
  });
  on('GET', '/orders', (ctx) => { sweep(); const me = requireActor(ctx); return { status: 200, data: { items: repo.ordersForOwner(me.id).map((o) => orderView(o)) } }; });
  on('GET', '/orders/:id', (ctx) => { sweep(); return { status: 200, data: orderView(ownOrder(ctx, ctx.params.id)) }; });
  on('GET', '/orders/:id/qr/:channel', (ctx) => {
    sweep(); const o = ownOrder(ctx, ctx.params.id);
    if (!['UNPAID', 'PENDING_REVIEW'].includes(o.paymentStatus)) fail('NOT_FOUND', '这个订单不需要再付款');
    const f = qrFile(config, ctx.params.channel); if (!f) fail('NOT_FOUND', '这个收款方式暂不可用');
    return { file: f, private: true };
  });
  on('POST', '/orders/:id/claim', async (ctx) => {
    sweep(); const o = ownOrder(ctx, ctx.params.id); const b = await readJson(ctx.req);
    const channel = PAY_CHANNELS[b.channel] ? b.channel : null;
    if (o.paymentStatus === 'PENDING_REVIEW' || o.paymentStatus === 'PAID') return { status: 200, data: orderView(o) };
    if (o.paymentStatus === 'EXPIRED') fail('ORDER_EXPIRED', '这笔订单已超过付款时间。如果你已经转账，请不要重复付款，联系我们并提供订单号，运营核对后仍可确认。', { details: { reference: o.reference } });
    if (o.paymentStatus !== 'UNPAID') fail('ORDER_STATE_CONFLICT', '这笔订单已经结束，不能再提交付款');
    if (!repo.updateOrderIf(o.id, ['UNPAID'], { payment_status: 'PENDING_REVIEW', claimed_at: nowIso(), claimed_channel: channel, review_expires_at: plusSec(config.orderReviewTtlSec) })) return { status: 200, data: orderView(repo.order(o.id)) };
    repo.logOrder(o.id, 'buyer', 'UNPAID', 'PENDING_REVIEW', channel ? `claimed via ${channel}` : 'claimed');
    notify(config.adminNotifyEmail, `待核对转账 ${o.reference} ${yuan(o.amountMinor)}`, `订单 ${o.id}\n订单号 ${o.reference}\n金额 ${yuan(o.amountMinor)}\n渠道 ${channel ? PAY_CHANNELS[channel] : '未选择'}\n请在运营台核对后确认或拒绝。`);
    return { status: 200, data: orderView(repo.order(o.id)) };
  });
  on('POST', '/orders/:id/cancel', async (ctx) => {
    sweep(); const o = ownOrder(ctx, ctx.params.id);
    if (o.paymentStatus === 'CANCELED') return { status: 200, data: orderView(o) };
    if (o.paymentStatus === 'PENDING_REVIEW') fail('ORDER_STATE_CONFLICT', '你已经提交了付款，正在等待核对，不能直接取消。如需撤回，请联系我们并提供订单号。');
    if (!repo.updateOrderIf(o.id, ['UNPAID'], { payment_status: 'CANCELED', canceled_at: nowIso() })) fail('ORDER_STATE_CONFLICT', '这笔订单当前不能取消');
    repo.logOrder(o.id, 'buyer', 'UNPAID', 'CANCELED');
    return { status: 200, data: orderView(repo.order(o.id)) };
  });
  on('POST', '/orders/:id/refund-request', async (ctx) => {
    const o = ownOrder(ctx, ctx.params.id); const b = await readJson(ctx.req);
    return idempotent(ctx, `refund:${o.id}`, { reasonCode: String(b.reasonCode ?? '') }, () => {
      if (o.paymentStatus !== 'PAID') fail('ORDER_STATE_CONFLICT', '只有已确认收款的订单可以申请退款');
      if (o.refundStatus !== 'NONE') return { status: 200, data: orderView(o) };
      repo.updateOrder(o.id, { refund_status: 'REFUND_PENDING', refund_requested_at: nowIso() });
      repo.logOrder(o.id, 'buyer', 'PAID', 'PAID', `refund requested: ${String(b.reasonCode ?? '').slice(0, 40)}`);
      notify(config.adminNotifyEmail, `退款申请 ${o.reference}`, `订单 ${o.id}（${o.reference}，${yuan(o.amountMinor)}）申请退款。请人工通过原渠道退回后在运营台标记。`);
      return { status: 200, data: { ...orderView(repo.order(o.id)), notice: '已提交退款申请。退款由运营人员通过原转账渠道手动退回，本系统不会自动转账；处理结果会显示在这里。' } };
    });
  });

  // ------------------------------------------------------------ slugs (paid gifts only)
  on('GET', '/slugs/check', (ctx) => {
    requireActor(ctx);
    const v = validateSlug(ctx.url.searchParams.get('slug'));
    if (!v.ok) return { status: 200, data: { slug: v.slug, valid: false, available: false, reason: v.reason, message: v.message } };
    const cur = repo.slug(v.slug); const giftId = ctx.url.searchParams.get('giftId');
    const mine = cur && giftId && cur.giftId === giftId && cur.ownerId === ctx.auth.actor.id;
    return { status: 200, data: { slug: v.slug, valid: true, available: !cur || !!mine, reason: cur && !mine ? 'taken' : null, message: cur && !mine ? '这个地址已经被使用了' : '可以使用' } };
  });
  on('PUT', '/gifts/:id/slug', async (ctx) => {
    const g = ownGift(ctx, ctx.params.id); const me = requireAccount(ctx); const b = await readJson(ctx.req);
    if (!isPaid(g)) fail('CAPABILITY_UNAVAILABLE', '独立地址在付款确认之后才能设置');
    if (g.accessState === 'deleted') fail('NOT_FOUND', '没有找到这份作品');
    const v = validateSlug(b.slug);
    if (!v.ok) fail('SLUG_INVALID', v.message, { fieldErrors: [{ field: 'slug', message: v.message }], details: { reason: v.reason } });
    if (repo.slugForGift(g.id) !== v.slug) rate(`slug:${g.id}`, 86400000, 10, '今天修改地址的次数太多了，明天再试');
    if (!repo.setSlug(g.id, me.id, v.slug)) fail('SLUG_TAKEN', '这个地址已经被使用了，换一个吧', { fieldErrors: [{ field: 'slug', message: 'taken' }] });
    return { status: 200, data: giftView(repo.gift(g.id)) };
  });
  on('DELETE', '/gifts/:id/slug', (ctx) => { const g = ownGift(ctx, ctx.params.id); requireAccount(ctx); repo.releaseSlug(g.id); return { status: 200, data: giftView(repo.gift(g.id)) }; });

  // ------------------------------------------------------------ ops (ADMIN_TOKEN): review, confirm, reject, cancel, refund, QR files
  on('GET', '/ops/orders', (ctx) => {
    requireAdmin(ctx); sweep();
    const sp = ctx.url.searchParams;
    const items = repo.ordersAdmin({ status: sp.get('status') || undefined, reference: sp.get('reference') ? String(sp.get('reference')).toUpperCase() : undefined });
    return { status: 200, data: { items: items.map((o) => orderView(o, { admin: true })), payment: paymentState(config), price: config.pricePaidGiftFen > 0 ? yuan(config.pricePaidGiftFen) : null } };
  }, { csrf: false });
  const adminOrder = (ctx) => { requireAdmin(ctx); sweep(); const o = repo.order(ctx.params.id) || repo.orderByReference(String(ctx.params.id).toUpperCase()); if (!o) fail('NOT_FOUND', '没有这个订单'); return o; };

  on('POST', '/ops/orders/:id/confirm', async (ctx) => {
    const o0 = adminOrder(ctx); const b = await readJson(ctx.req);
    const r = repo.tx(() => {
      const o = repo.order(o0.id);
      if (o.paymentStatus === 'PAID') return { already: true, o };
      const g = repo.gift(o.giftId);
      if (!g || g.accessState === 'deleted') fail('ORDER_STATE_CONFLICT', '这份作品已被删除，不能确认；如果确实收到款项，请拒绝本单并手动退款');
      if (g.paidOrderId && g.paidOrderId !== o.id) fail('ORDER_STATE_CONFLICT', '这份作品已经有另一笔确认过的付款；请拒绝本单并手动退款', { details: { paidOrderId: g.paidOrderId } });
      const t = nowIso();
      if (!repo.updateOrderIf(o.id, ['UNPAID', 'PENDING_REVIEW', 'EXPIRED', 'REJECTED', 'CANCELED'], { payment_status: 'PAID', paid_at: t, reviewed_at: t, review_note: b.note ? String(b.note).slice(0, 300) : null })) return { already: true, o: repo.order(o.id) };
      repo.logOrder(o.id, 'admin', o.paymentStatus, 'PAID', b.note || 'transfer confirmed by admin');
      // entitlements that are actually built: paid address (slug) becomes settable, 1-year retention, no longer counted as the free gift
      const revive = effectiveAccess(g) === 'expired' || (g.accessState === 'disabled' && g.disabledReason === 'replaced');
      repo.updateGift(g.id, { paid_order_id: o.id, unpaid_expires_at: g.expiresAt, expires_at: new Date(Date.now() + config.paidRetentionDays * 86400000).toISOString(), ...(revive ? { access_state: 'active', disabled_reason: null } : {}) });
      repo.insertEvent({ eventId: `srv_${crypto.randomBytes(12).toString('hex')}`, eventName: 'payment_verified', occurredAt: t, actorId: o.ownerId, giftId: g.id, contentKind: 'paid', channel: 'web', source: 'manual_qr', isInternalTest: config.internalTest });
      return { already: false, o: repo.order(o.id) };
    });
    if (!r.already) { const a = repo.actor(r.o.ownerId); notify(a?.email, '「我记忆里的可爱的你」付款已确认', `你的订单 ${r.o.reference}（${yuan(r.o.amountMinor)}）已经确认收款。现在可以在作品管理页设置独立地址，保存期已延长。`); }
    return { status: 200, data: { ...orderView(r.o, { admin: true }), alreadyConfirmed: r.already } };
  }, { csrf: false });

  on('POST', '/ops/orders/:id/reject', async (ctx) => {
    const o = adminOrder(ctx); const b = await readJson(ctx.req);
    if (o.paymentStatus === 'REJECTED') return { status: 200, data: orderView(o, { admin: true }) };
    if (o.paymentStatus === 'PAID') fail('ORDER_STATE_CONFLICT', '已确认收款的订单不能拒绝，请使用退款');
    if (o.paymentStatus === 'CANCELED') fail('ORDER_STATE_CONFLICT', '订单已取消');
    const note = String(b.note ?? '没有查到对应的转账').slice(0, 300);
    if (!repo.updateOrderIf(o.id, ['UNPAID', 'PENDING_REVIEW', 'EXPIRED'], { payment_status: 'REJECTED', reviewed_at: nowIso(), review_note: note })) fail('ORDER_STATE_CONFLICT', '订单状态刚刚变化，请刷新');
    repo.logOrder(o.id, 'admin', o.paymentStatus, 'REJECTED', note);
    return { status: 200, data: orderView(repo.order(o.id), { admin: true }) };
  }, { csrf: false });

  on('POST', '/ops/orders/:id/cancel', async (ctx) => {
    const o = adminOrder(ctx); const b = await readJson(ctx.req);
    if (o.paymentStatus === 'CANCELED') return { status: 200, data: orderView(o, { admin: true }) };
    if (o.paymentStatus === 'PAID') fail('ORDER_STATE_CONFLICT', '已确认收款的订单请使用退款');
    if (!repo.updateOrderIf(o.id, ['UNPAID', 'PENDING_REVIEW', 'EXPIRED', 'REJECTED'], { payment_status: 'CANCELED', canceled_at: nowIso(), review_note: b.note ? String(b.note).slice(0, 300) : null })) fail('ORDER_STATE_CONFLICT', '订单状态刚刚变化，请刷新');
    repo.logOrder(o.id, 'admin', o.paymentStatus, 'CANCELED', b.note || null);
    return { status: 200, data: orderView(repo.order(o.id), { admin: true }) };
  }, { csrf: false });

  on('POST', '/ops/orders/:id/refund', async (ctx) => {
    const o0 = adminOrder(ctx); const b = await readJson(ctx.req);
    const decision = b.decision === 'reject' ? 'reject' : 'refunded';
    const out = repo.tx(() => {
      const o = repo.order(o0.id);
      if (o.paymentStatus !== 'PAID') fail('ORDER_STATE_CONFLICT', '只有已确认收款的订单可以退款');
      if (decision === 'reject') {
        if (o.refundStatus !== 'REFUND_PENDING') fail('ORDER_STATE_CONFLICT', '没有待处理的退款申请');
        repo.updateOrder(o.id, { refund_status: 'REFUND_REJECTED', review_note: String(b.note ?? '').slice(0, 300) || null });
        repo.logOrder(o.id, 'admin', 'PAID', 'PAID', `refund rejected: ${b.note || ''}`);
        return { already: false, o: repo.order(o.id) };
      }
      if (o.refundStatus === 'REFUNDED') return { already: true, o };
      repo.updateOrder(o.id, { refund_status: 'REFUNDED', refunded_at: nowIso(), review_note: String(b.note ?? '').slice(0, 300) || null });
      repo.logOrder(o.id, 'admin', 'PAID', 'PAID', `marked refunded (manual, outside this system): ${b.note || ''}`);
      // entitlements end: address released, retention back to the free period, gift counts as a free gift again
      const g = repo.gift(o.giftId);
      if (g && g.paidOrderId === o.id) {
        repo.releaseSlug(g.id);
        const back = g.unpaidExpiresAt || nowIso();
        repo.updateGift(g.id, { paid_order_id: null, expires_at: back });
        if (back < nowIso() && g.accessState === 'active') { repo.updateGift(g.id, { access_state: 'expired', share_state: 'private' }); repo.revokeGiftSessions(g.id); }
      }
      return { already: false, o: repo.order(o.id) };
    });
    return { status: 200, data: { ...orderView(out.o, { admin: true }), alreadyRefunded: out.already, notice: '只记录了退款状态；钱需要你在微信/支付宝里手动退回，本系统没有转账。' } };
  }, { csrf: false });

  on('GET', '/ops/payqr', (ctx) => {
    requireAdmin(ctx);
    const out = {};
    for (const c of Object.keys(PAY_CHANNELS)) { const f = qrFile(config, c); const st = f && fs.statSync(f); out[c] = f ? { present: true, file: path.basename(f), bytes: st.size, updatedAt: st.mtime.toISOString(), url: `${B}/api/v1/ops/payqr/${c}` } : { present: false }; }
    return { status: 200, data: { channels: out, dir: config.payQrDir, payment: paymentState(config) } };
  }, { csrf: false });
  on('GET', '/ops/payqr/:channel', (ctx) => { requireAdmin(ctx); const f = qrFile(config, ctx.params.channel); if (!f) fail('NOT_FOUND', '没有这个二维码'); return { file: f, private: true }; }, { csrf: false });
  on('PUT', '/ops/payqr/:channel', async (ctx) => {
    requireAdmin(ctx);
    const c = ctx.params.channel; if (!PAY_CHANNELS[c]) fail('VALIDATION_FAILED', 'channel 只能是 wechat 或 alipay');
    const buf = await readBody(ctx.req, 2 * 1024 * 1024);
    const ext = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpg' : buf.subarray(0, 4).toString('hex') === '89504e47' ? 'png' : null;
    if (!ext) fail('UPLOAD_REJECTED', '只接受 PNG 或 JPEG 图片（≤ 2 MB）');
    fs.mkdirSync(config.payQrDir, { recursive: true });
    for (const e of QR_EXT) fs.rmSync(path.join(config.payQrDir, `${c}.${e}`), { force: true });
    const tmp = path.join(config.payQrDir, `.${c}.${ext}.tmp`); fs.writeFileSync(tmp, buf); fs.renameSync(tmp, path.join(config.payQrDir, `${c}.${ext}`));
    return { status: 200, data: { channel: c, bytes: buf.length, payment: paymentState(config) } };
  }, { csrf: false });
  on('DELETE', '/ops/payqr/:channel', (ctx) => {
    requireAdmin(ctx); const c = ctx.params.channel; if (!PAY_CHANNELS[c]) fail('VALIDATION_FAILED', 'unknown channel');
    for (const e of QR_EXT) fs.rmSync(path.join(config.payQrDir, `${c}.${e}`), { force: true });
    return { status: 200, data: { channel: c, removed: true, payment: paymentState(config) } };
  }, { csrf: false });

  return { sweep, paymentState: () => paymentState(config), products: () => products(config), openOrderForGift: (id) => repo.openOrderForGift(id) };
}
