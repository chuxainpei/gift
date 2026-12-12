// gift-contract/1.1.0 — the single shared business contract between the Hark API/web and the WorkBuddy mini-program.
// Plain ESM, zero dependencies, Node 22 (browsers/mini-program read the same data through GET /api/v1/catalog). Hark maintains the only copy.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONTRACT_VERSION = 'gift-contract/1.1.0';
// 1.1.0 (2026-11-05, additive): manual QR-transfer orders (quotes/orders/claim/cancel/refund-request + /ops/orders/* + /ops/payqr/*),
//   paid-gift address slugs (PUT/DELETE /gifts/{id}/slug, GET /slugs/check, {BASE}/s/<slug>/, <slug>.gift.pkusi.com),
//   new paymentStatus values, new error codes, new capability fields. Nothing from 1.0.0 was removed or renamed.
export const QUESTION_BANK = JSON.parse(readFileSync(path.join(HERE, 'question-bank.json'), 'utf8'));
export const CATALOG = JSON.parse(readFileSync(path.join(HERE, 'catalog.json'), 'utf8'));

export const ENUMS = {
  plan: ['free', 'full'],
  captureMode: ['questions', 'photo', 'text', 'mixed'],
  answerState: ['answered', 'skipped', 'default'],
  sourceKind: ['manual', 'question', 'text', 'photo_caption'],
  routeId: ['free_short', 'campus', 'daily'],
  jobState: ['QUEUED', 'GENERATING', 'ASSEMBLING', 'NEEDS_INPUT', 'VERIFYING', 'READY', 'FAILED'],
  // PENDING kept for 1.0.0 compatibility (never emitted); manual QR flow: UNPAID → PENDING_REVIEW → PAID | REJECTED, UNPAID/PENDING_REVIEW → EXPIRED, UNPAID → CANCELED
  paymentStatus: ['UNPAID', 'PENDING', 'PENDING_REVIEW', 'PAID', 'REJECTED', 'EXPIRED', 'CANCELED'],
  paymentMode: ['none', 'manual_qr'],
  payChannel: ['wechat', 'alipay'],
  refundStatus: ['NONE', 'REFUND_PENDING', 'REFUNDED', 'REFUND_REJECTED'],
  accessState: ['active', 'expired', 'disabled', 'deleted'],
  shareState: ['private', 'enabled'],
  assetPurpose: ['character_reference', 'memory_photo', 'place_reference'],
  assetState: ['uploading', 'processing', 'ready', 'rejected'],
  versionState: ['building', 'verified', 'current', 'archived'],
  sceneCategory: ['library', 'campus', 'park', 'home', 'street', 'cafe', 'online', 'other'],
  interaction: ['find_object', 'read'],
  paragraphUse: ['memory', 'opening', 'ending', 'unused'],
};

export const CAPS = {
  nicknameChars: 20, titleChars: 40, memoryTextChars: 500, captionChars: 200, letterChars: 3000, sourceTextChars: 8000,
  uploadMaxBytes: 10 * 1024 * 1024, imageLongEdgePx: 1600, imageMaxPixels: 40_000_000,
  freeUserPhotos: 1, fullUserPhotos: 6, freeCharacterReferences: 2, maxMemories: 12, objectLabelChars: 12,
  freeTrialsPerDay: 2, freeActiveGifts: 1, freeRetentionDays: 30, fullRetentionDays: 365,
};

// error code → default HTTP status (shared/04 §1)
export const ERRORS = {
  AUTH_REQUIRED: 401, FORBIDDEN: 403, NOT_FOUND: 404, REVISION_CONFLICT: 409, IDEMPOTENCY_CONFLICT: 409,
  VALIDATION_FAILED: 422, UPLOAD_REJECTED: 422, QUOTA_EXCEEDED: 429, RATE_LIMITED: 429, QUOTE_EXPIRED: 409,
  PAYMENT_PENDING: 409, CAPABILITY_UNAVAILABLE: 403, JOB_FAILED: 409, GIFT_NOT_OPEN: 403, GIFT_EXPIRED: 410,
  GIFT_DISABLED: 403, INTERNAL_ERROR: 500,
  // additions (compatible, documented in handoff/接口变更.md)
  CSRF_FAILED: 403, PAYLOAD_TOO_LARGE: 413, CONFIRMATION_REQUIRED: 409, PASSWORD_INVALID: 403, CODE_INVALID: 422,
  // 1.1.0
  ORDER_EXPIRED: 409, ORDER_STATE_CONFLICT: 409, SLUG_INVALID: 422, SLUG_TAKEN: 409,
};

export const EVENT_NAMES = ['landing_view', 'capture_start', 'capture_mode_selected', 'memory_card_confirmed', 'trial_generation_started', 'trial_ready',
  'play_started', 'meaningful_interaction', 'play_completed', 'upgrade_viewed', 'checkout_created', 'payment_verified', 'gift_ready', 'generation_failed',
  'revision_requested', 'play_foreground_tick', 'play_paused', 'play_resumed', 'share_enabled',
  // 1.1.0 addition (2026-11-06): opening the ending letter without playing — counted separately from a play
  'letter_read_direct',
  // funnel additions (2026-12-09): step 2 「写下第一句」 and step 3 「拿到可发送链接」 of 实验准备.md §3.1
  'first_sentence_written', 'share_link_ready'];
export const EVENT_FIELDS = ['eventId', 'eventName', 'occurredAt', 'sessionId', 'actorId', 'giftId', 'versionId', 'templateVersion', 'source', 'channel',
  'deviceClass', 'contentKind', 'isInternalTest', 'foregroundMs',
  // A/B group of the landing page (实验准备.md §1.5): 'A' | 'B'; variantForced marks traffic that came in with ?variant=
  'variant', 'variantForced'];
// events only the server may emit (client copies are dropped)
export const SERVER_ONLY_EVENTS = ['payment_verified', 'gift_ready', 'trial_ready', 'generation_failed', 'share_link_ready'];

/** Unicode code-point length (caps are counted in code points, shared/03 §1). */
export const cpLen = (s) => [...String(s ?? '')].length;

// Generic wishes that are not a personal detail (C03). Rule based, no text AI.
const GENERIC = ['生日快乐', '纪念日快乐', '节日快乐', '我爱你', '爱你', '喜欢你', '想你', '永远在一起', '一直在一起', '谢谢你', '新年快乐', '开心', '快乐', '幸福', '情人节快乐', '520', '1314'];
/** true when the text is only a generic wish / name / punctuation and carries no concrete detail. */
export function isGenericText(text, names = []) {
  let t = String(text ?? '').trim();
  if (!t) return true;
  for (const n of names.filter(Boolean)) t = t.split(n).join('');
  t = t.replace(/[\s\p{P}\p{S}]/gu, '');
  for (const g of GENERIC.sort((a, b) => b.length - a.length)) t = t.split(g).join('');
  t = t.replace(/[啊呀呢吧哦噢哈嘿的了我你]/g, '');
  return cpLen(t) < 4;
}

/** Split pasted / TXT / MD source text by blank lines (rule based). Markdown is kept as plain text; no HTML, no remote images. */
export function splitParagraphs(source) {
  const text = String(source ?? '').replace(/\r\n?/g, '\n');
  const paras = text.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
  const dateRe = /((?:19|20)\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?|((?:19|20)\d{2})\s*年\s*(\d{1,2})\s*月|((?:19|20)\d{2})\s*年(?:的)?(春天|夏天|秋天|冬天)?/;
  return paras.map((p, i) => {
    const m = p.match(dateRe);
    return { index: i, text: p, dateText: m ? m[0].trim() : null };
  });
}

export function apiOk(data, requestId) { return { data, requestId, contractVersion: CONTRACT_VERSION }; }
export function apiErr(code, message, requestId, extra = {}) {
  const retryable = extra.retryable ?? ['RATE_LIMITED', 'INTERNAL_ERROR', 'QUOTA_EXCEEDED'].includes(code);
  return { error: { code, message, retryable, ...(extra.fieldErrors ? { fieldErrors: extra.fieldErrors } : {}), ...(extra.details ? { details: extra.details } : {}) }, requestId, contractVersion: CONTRACT_VERSION };
}
